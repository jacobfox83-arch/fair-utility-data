// FAIR 1.0.10 (build 11) wire format. A single incompatible record makes
// deployed clients ignore the whole update, even in an unrelated country.
import assert from 'node:assert/strict';
const types=['gas','water','electricity','internet','mobile'];
const list=v=>Array.isArray(v)&&v.length>0;
const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=v=>typeof v==='string'&&!!v.trim();
const label=v=>text(v)&&v.length<=200;
const money=v=>Number.isFinite(v)&&v>=0;
const positive=v=>money(v)&&v>0;
const sample=v=>positive(v)&&v<1e7;
const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
const only=(v,keys)=>Object.keys(v).every(k=>keys.includes(k));
const without=(v,keys)=>keys.every(k=>!Object.hasOwn(v,k));
function website(link,host){
 if(!text(link)||/[\s\\]/.test(link))return false;
 const u=new URL(link.startsWith('https://')?link:'https://'+link);
 return !u.port&&!u.username&&!u.password&&(!host||host===u.hostname)&&
   /^(?:https:\/\/)?[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+(?:[/?#].*)?$/i.test(link);
}
const https=(url,host)=>text(url)&&url.startsWith('https://')&&website(url,host);
function provenance(row,host){
 assert(https(row.source,host)&&day(row.checkedAt)&&day(row.reviewBy)&&row.checkedAt<=row.reviewBy,'source or review dates');
 if('startsAt' in row)assert(day(row.startsAt)&&row.startsAt<=row.reviewBy,'start date');
}
function charge(p,c,t,detailed=false){
 const stepped=['bands','dailyMinimum'];
 if(!without(p,stepped)){
  assert(detailed&&without(p,['billItems','monthlyPrice','maxUsage']),'unexpected tier structure');
  if('dailyMinimum' in p)assert(positive(p.dailyMinimum));
  if('bands' in p)assert(list(p.bands)&&p.bands.every((b,i)=>positive(b.unitRate)&&money(b.above)&&(!i||b.above>p.bands[i-1].above)));
 }
 if(t==='mobile'||t==='internet'||(detailed&&t==='water'&&'monthlyPrice' in p)){
  assert(positive(p.monthlyPrice)&&without(p,['dailyCharge','monthlyFee','unit','unitRate','maxUsage','billItems']),'flat price');
  return;
 }
 const expected=t==='water'?'m³':t==='gas'?({AU:'MJ',US:'therms',CA:'m³'}[c]??'kWh'):'kWh';
 assert(p.unit===expected&&money(p.dailyCharge)&&money(p.monthlyFee)&&positive(p.unitRate)&&
   !('monthlyPrice' in p)&&(!('maxUsage' in p)||positive(p.maxUsage)),'meter units or charges');
 if('billItems' in p){
  assert(t==='water'&&p.dailyCharge===0&&Array.isArray(p.billItems)&&p.billItems.length>=2);
  for(const k of ['unitRate','monthlyFee']){
   assert(p.billItems.every(b=>text(b.name)&&money(b[k])));
   assert(Math.abs(p.billItems.reduce((v,b)=>v+b[k],0)-p[k])<1e-8,'water total');
  }
 }
}
function terms(row,c,t,detailed=false,base=false){
 assert(text(row.tagline)&&list(row.plans)&&new Set(row.plans.map(p=>p.name)).size===row.plans.length);
 if(!base)assert(only(row,['source','startsAt','checkedAt','reviewBy','tagline','plans']),'extra tariff fields');
 const quote=row.plans[0].quoteOnly===true;
 if(quote)assert(base&&row.plans.length===1&&!('source' in row));
 else provenance(row);
 for(const p of row.plans){
  assert(text(p.name)&&Array.isArray(p.features)&&p.features.every(text)&&without(p,['rating','kwhRate']));
  for(const k of ['unit','connType','data','speed'])assert(p[k]==null||typeof p[k]==='string');
  if(quote)assert(without(p,['monthlyPrice','dailyCharge','monthlyFee','unit','unitRate','billItems','maxUsage','bands','dailyMinimum']));
  else {assert(!('quoteOnly' in p));charge(p,c,t,detailed);}
 }
 return quote;
}
function listing(p,c,t,regions){
 assert(text(p.name)&&Array.isArray(p.supplies)&&p.supplies.every(x=>types.includes(x)));
 assert(without(p,['personal','priceHistory','allServices'])&&list(p.regions)&&p.regions.every(r=>regions.has(r)));
 assert(text(p.website)&&(/^N\/A\b/i.test(p.website)||website(p.website)),'invalid provider website');
 const quote=terms(p,c,t,false,true);
 if('nextRates' in p){
  assert(!quote&&list(p.nextRates));
  let end=p.reviewBy;
  for(const r of p.nextRates){
   terms(r,c,t);
   assert(day(r.startsAt)&&r.startsAt>end&&r.checkedAt<=r.startsAt,'unverified or overlapping future tariff');
   end=r.reviewBy;
  }
 }
 if('detailedRates' in p){
  assert(quote&&['water','gas','electricity'].includes(t)&&!('meterRates' in p));
  terms(p.detailedRates,c,t,true);
 }
 if('meterRates' in p){
  assert(quote&&c==='NZ'&&t==='electricity'&&p.name==='Powershop'&&list(p.meterRates));
  const seen=new Set();
  for(const m of p.meterRates){
   provenance(m,'www.powershop.co.nz');
   const parts=[m.network,m.category,m.meter],key=JSON.stringify(parts);
   assert(parts.every(text)&&!seen.has(key)&&day(m.startsAt)&&money(m.dailyCharge));
   assert(list(m.regions)&&m.regions.every(r=>p.regions.includes(r))&&list(m.monthlyRates)&&m.monthlyRates.length===12&&m.monthlyRates.every(positive));
   seen.add(key);
  }
 }
}
function extraData(x){
 if(x==null)return;
 assert(obj(x)&&only(x,['samples','offers','electricityHistory','gasHistory','gasReference']));
 const points=v=>list(v)&&v.length>=2&&v.length<=12&&v.every((p,i)=>Array.isArray(p)&&p.length===2&&
   Number.isInteger(p[0])&&p[0]>=2000&&p[0]<=2100&&(!i||p[0]>v[i-1][0])&&sample(p[1]));
 if('samples' in x){
  assert(obj(x.samples));
  for(const s of Object.values(x.samples)){
   provenance(s,'selectra.nz');
   assert(label(s.city)&&label(s.network)&&sample(s.kwh)&&obj(s.rows)&&Object.keys(s.rows).length);
   for(const row of Object.values(s.rows))assert(label(row.plan)&&sample(row.annual));
  }
 }
 if('offers' in x){
  assert(Array.isArray(x.offers));
  for(const o of x.offers){provenance(o);assert([o.provider,o.title,o.terms].every(label));}
 }
 if('electricityHistory' in x){
  const h=x.electricityHistory;
  assert(https(h.source,'figure.nz')&&obj(h.series)&&Object.values(h.series).every(s=>label(s.town)&&points(s.values)));
 }
 if('gasHistory' in x)assert(https(x.gasHistory.source,'figure.nz')&&points(x.gasHistory.values));
 if('gasReference' in x){
  const r=x.gasReference;
  provenance(r,'github.com');
  assert(label(r.vintage)&&obj(r.areas)&&Object.values(r.areas).every(v=>list(v)&&v.length===3&&label(v[0])&&sample(v[1])&&sample(v[2])));
 }
}
function ratings(xs,areas){
 if(xs==null)return;
 const small=v=>text(v)&&v.length<=80;
 assert(Array.isArray(xs)&&xs.length<=200);
 for(const s of xs){
  provenance(s);
  assert(areas.has(s.code)&&types.includes(s.utility)&&small(s.publisher)&&small(s.category)&&
    Number.isInteger(s.year)&&s.year>=2000&&s.year<=+s.checkedAt.slice(0,4));
  if('regions' in s)assert(list(s.regions)&&s.regions.every(small));
  if('connection' in s)assert(s.utility==='internet'&&small(s.connection));
  if(s.utility==='mobile'||'planSources' in s)assert(obj(s.planSources));
  assert(obj(s.scores)&&Object.keys(s.scores).length);
  for(const [name,n] of Object.entries(s.scores)){
   assert(small(name)&&n>=1&&n<=5&&Math.round(n*10)/10===n);
   if(s.planSources)assert(Object.hasOwn(s.planSources,name)&&https(s.planSources[name]));
  }
 }
}
export function validateContentData(d){
 let where='directory';
 try{
  assert(d.schemaVersion===2&&typeof d.updatedAt==='string'&&day(d.updatedAt.slice(0,10))&&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(d.updatedAt)&&Number.isFinite(Date.parse(d.updatedAt)));
  assert(obj(d.countries)&&obj(d.providers)&&Object.keys(d.countries).length===5);
  const areas=new Map();
  for(const c of Object.values(d.countries)){
   assert([c.code,c.currency,c.currencyCode].every(text)&&list(c.regions)&&c.regions.every(text)&&!areas.has(c.code));
   if(c.flag!=null)assert(text(c.flag));
   areas.set(c.code,new Set(c.regions));
  }
  assert(Object.keys(d.providers).length===5);
  for(const [code,regions] of areas){
   assert(only(d.providers[code],types));
   for(const service of types){
    const ps=d.providers[code][service];
    assert(list(ps)&&new Set(ps.map(p=>p.name)).size===ps.length);
    for(const p of ps){
     where=[code,service,p.name].join('/');
     listing(p,code,service,regions);
    }
    for(const region of regions)assert(ps.some(p=>p.regions.includes(region)),'missing area '+region);
   }
  }
  where='benchmarks';
  const seen=new Map();
  assert(Array.isArray(d.benchmarks));
  for(const b of d.benchmarks){
   assert(text(b.label)&&['gas','electricity'].includes(b.utility)&&list(b.regions)&&day(b.startsAt)&&!('quoteOnly' in b));
   provenance(b);charge(b,b.country,b.utility);
   for(const name of b.regions){
    assert(areas.get(b.country)?.has(name));
    const key=[b.country,b.utility,name].join('/'),prev=seen.get(key)||[];
    assert(prev.every(p=>b.reviewBy<p.startsAt||b.startsAt>p.reviewBy),'overlapping reference '+key);
    prev.push(b);seen.set(key,prev);
   }
  }
  where='comparison extras';extraData(d.comparisonExtras);
  where='ratings';ratings(d.providerRatings,areas);
  return {valid:true,errors:[]};
 }catch(e){return {valid:false,errors:[where+' — '+e.message.split('\n')[0].slice(0,140)]};}
}
