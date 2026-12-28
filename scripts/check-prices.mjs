import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { calculate } from './au-prices.mjs';
import {report,forecastRisks} from './maintenance.mjs';
import {validateContentData} from './client-contract.mjs';
import {approvedChanges} from './publish-rates.mjs';

const gate=process.argv.includes('--gate');
const monitor=process.argv.includes('--monitor');
const scheduled=monitor?JSON.parse(fs.readFileSync('scripts/approved-rates.json')):[];
const directory=JSON.parse(fs.readFileSync((process.argv.includes('--built')?'site/':'')+'fair-data-v2.json','utf8'));
if(process.argv.includes('--built')){
 const client=validateContentData(directory);
 assert(client.valid,'Incompatible with FAIR 1.0.10: '+client.errors.join(', '));
}
const services=['electricity','gas','water','internet','mobile'];
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Pacific/Auckland'}).format(new Date());
const after=(date,days)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
const validDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&after(d,0)===d;
const active=(x,day)=>x&&x.checkedAt<=day&&(!x.startsAt||x.startsAt<=day)&&day<=x.reviewBy;
const activeProvider=(p,day)=>p.detailedRates??p.nextRates?.find(x=>active(x,day))??p;
const priced=(p,day)=>active(p,day)&&p.plans.some(plan=>!plan.quoteOnly&&(plan.unitRate>0||plan.monthlyPrice>0));
const due=[],problems=[],deadlines=[];
function requireRate(r,key){
  assert(r.source?.startsWith('https://')&&new URL(r.source).hostname,key+' must have an HTTPS source');
  assert(validDate(r.checkedAt)&&validDate(r.reviewBy)&&r.checkedAt<=r.reviewBy,key+' review dates');
  if(r.startsAt)assert(validDate(r.startsAt)&&r.startsAt<=r.reviewBy,key+' start date');
}
function review(r,key,successors=[]){
  requireRate(r,key);
  if(successors.some(x=>x.startsAt===after(r.reviewBy,1)))return;
  if(r.reviewBy<today)problems.push(key+' expired '+r.reviewBy);
  else if(r.reviewBy<=after(today,14))due.push(r.reviewBy+' '+key);
  if(r.reviewBy>=today&&r.reviewBy<=after(today,31))deadlines.push([r.reviewBy,key,r.source]);
}
function checkListing(p,service,areas,key){
  assert(p.name&&p.tagline&&p.website&&p.regions.length&&p.regions.every(r=>areas.includes(r)),key);
  let last;
  for(const r of [p,...(p.nextRates||[]),...(p.detailedRates?[p.detailedRates]:[])]){
    assert(r.plans.length&&new Set(r.plans.map(t=>t.name)).size===r.plans.length,key);
    if(r.plans[0].quoteOnly){
      assert(r===p&&!p.source&&r.plans.length===1&&!r.plans[0].unitRate&&!r.plans[0].monthlyPrice,key);
      continue;
    }
    if(last)assert(r.startsAt>last,key+' periods overlap');
    last=r.reviewBy;
    const queued=scheduled.filter(c=>key===c.code+' '+c.service+' '+c.name&&JSON.stringify(c.before)===JSON.stringify(r));
    review(r,key,[...(p.nextRates??[]),...queued.map(c=>c.replacement)]);
    for(const plan of r.plans) {
      assert(plan.name&&Array.isArray(plan.features)&&!plan.quoteOnly,key);
      if(plan.monthlyPrice!==undefined)assert(Number.isFinite(plan.monthlyPrice)&&plan.monthlyPrice>0&&['water','internet','mobile'].includes(service),key);
      else{
        assert(['electricity','gas','water'].includes(service)&&plan.unit&&Number.isFinite(plan.unitRate)&&plan.unitRate>0,key);
        assert([plan.dailyCharge,plan.monthlyFee].every(x=>Number.isFinite(x)&&x>=0),key);
        let from=0;
        for(const b of plan.bands??[]){
          assert(Number.isFinite(b.above)&&b.above>from&&Number.isFinite(b.unitRate)&&b.unitRate>0,key);
          from=b.above;
        }
      }
    }
  }
  for(const m of p.meterRates??[]){
    review(m,key+' '+m.network+' '+m.category);
    assert(m.monthlyRates.length===12&&m.monthlyRates.every(x=>Number.isFinite(x)&&x>0),key);
  }
}
function coverage(data,day,details){
  const map={};
  for(const {code,regions} of Object.values(data.countries)){
    for(const region of regions) {
      map[code+'/'+region]=services.map(service=>{
        const list=data.providers[code][service].filter(p=>p.regions.includes(region));
        assert(list.length,code+'/'+region+'/'+service+' has no listings');
        const sample=code==='NZ'&&service==='electricity'?data.comparisonExtras?.samples?.[region]:null;
        const count=list.filter(p=>{
          const entry=activeProvider(p,day);
          const example=!entry.checkedAt && active(sample,day) && sample.rows[p.name]?.annual>0;
          const amount=priced(entry,day)?entry.plans.length:example?1:0;
          if(details)details.set(JSON.stringify([code,service,p.name,region]),amount);
          return amount>0;
        }).length;
        return count;
      });
    }
  }
  return map;
}
function compare(expected,actual){
  const errors=[];
  for(const [key,counts] of Object.entries(expected)){
    if(!actual[key]){errors.push('Lost area '+key);continue}
    for(let i=0;i<services.length;i++){
      if(actual[key][i]<counts[i])errors.push(key+'/'+services[i]+': '+actual[key][i]+' priced providers, expected at least '+counts[i]);
    }
  }
  return errors;
}
assert.equal(directory.schemaVersion,2);
assert(Number.isFinite(Date.parse(directory.updatedAt))&&Date.parse(directory.updatedAt)<=Date.now()+86400000);
assert.deepEqual(Object.values(directory.countries).map(c=>c.code).sort(),['AU','CA','NZ','UK','US']);
for(const {code,regions} of Object.values(directory.countries)){
  assert.equal(new Set(regions).size,regions.length);
  for(const service of services){
    const list=directory.providers[code][service];
    assert.equal(new Set(list.map(x=>x.name)).size,list.length,code+' duplicate provider in '+service);
    for(const p of list)checkListing(p,service,regions,code+' '+service+' '+p.name);
  }
}
for(const [key,r] of Object.entries(directory.comparisonExtras?.samples||{}))review(r,'NZ power '+key);
for(const r of directory.comparisonExtras?.offers??[])review(r,'NZ '+r.provider+' offer');
if(directory.comparisonExtras?.gasReference)review(directory.comparisonExtras.gasReference,'NZ gas reference');
for(const ref of directory.benchmarks)review(ref,ref.country+' '+ref.regions[0]+' '+ref.utility+' reference',
 directory.benchmarks.filter(r=>r.country===ref.country&&r.utility===ref.utility&&ref.regions.every(region=>r.regions.includes(region))));
const cards=new Map();
const found=coverage(directory,today,cards);
// Expiry on an installed phone happens even if no deployment runs. Keep
// reporting it, but don't let an unrelated expiration block valid updates.
const priorCards=new Map();
const prior=gate?JSON.parse(fs.readFileSync('prior-deployment.json','utf8')):null;
if(gate){
  coverage(prior,today,priorCards);
  // One migration from the previous all-state catalogue. Only the unsupported
  // regions of the two assistance-only listings may be removed. The corrected
  // coverage and per-provider floors still apply to every supported region.
  const allStateImport=createHash('sha256').update(JSON.stringify(prior)).digest('hex')===
    '5733106c7376d37443904b963395c0c9b6f5e23b254057a18d219ba382c640e6';
  const retired=new Set();
  if(allStateImport){
    const omitted={Xfinity:['Alaska','Hawaii','Montana','Nebraska','Nevada','North Dakota','Oklahoma','South Dakota','Wyoming'],
       Spectrum:['Alaska','Delaware','District of Columbia','North Dakota','South Dakota','Utah']};
    for(const [name,regions] of Object.entries(omitted)){
      const listing=directory.providers.US.internet.find(p=>p.name===name);
      for(const region of regions){
        if(listing && !listing.regions.includes(region))retired.add(JSON.stringify(['US','internet',name,region]));
      }
    }
  }
  for(const [key,amount] of priorCards){
    if(retired.has(key)) continue;
    if(amount>0)assert((cards.get(key)??0)>=amount,'Lost an active price: '+key);
  }
  assert(Date.parse(directory.updatedAt)>=Date.parse(prior.updatedAt),'stale timestamp');
}
const named=JSON.parse(fs.readFileSync('scripts/providers.json','utf8'));
for(const [code,service,name,baseline,regions,change] of named){
  if(change)assert(validDate(change.after)&&Number.isInteger(change.minimum)&&change.minimum>0);
  const minimum=change&&today>change.after?change.minimum:baseline;
  for(const region of regions){
    const count=cards.get(JSON.stringify([code,service,name,region]))??0;
    if(count<minimum){
      if(gate){
        const p=directory.providers[code][service].find(x=>x.name===name&&x.regions.includes(region));
        const rate=p&&activeProvider(p,today);
        const oldSample=code==='NZ'&&service==='electricity'&&directory.comparisonExtras?.samples?.[region]?.rows?.[name]?.annual>0;
        assert(rate&&(oldSample||(!rate.plans[0].quoteOnly&&rate.plans.length>=minimum&&rate.reviewBy<today)),
          'Unverified change to a protected provider: '+[code,region,service,name].join('/'));
      }
      problems.push([code,region,service,name].join('/')+' lost prices. Found '+count+', expected at least '+minimum);
    }
  }
}
const quotes=new Map();
for(const [key,n] of cards)if(!n){
  const [country,service,provider,region]=JSON.parse(key);
  const label=country+' · '+service+' · '+provider;
  if(!quotes.has(label))quotes.set(label,[]);
  quotes.get(label).push(region);
}
const emptyCards=[...quotes.values()].reduce((n,v)=>n+v.length,0);
console.log([...cards.values()].reduce((a,b)=>a+b,0),'priced cards,',emptyCards,'without a direct price across all selections');
for(const service of ['electricity','gas']){
  const ids=new Set();
  for(const p of directory.providers.US[service]){
    if(!p.eia)continue;
    const {id,state,year,service:kind,thermsPerMcf,sales,revenue}=p.eia;
    const key=state+'/'+id;
    assert(!ids.has(key)&&p.regions.length===1&&sales>0&&revenue>0,key);
    ids.add(key);
    const power=service==='electricity';
    assert.equal(kind,power?'Bundled':'1010');
    if(!power)assert(thermsPerMcf>8&&thermsPerMcf<12,key);
    const plan=p.plans[0];
    assert(plan.name.includes(String(year))&&plan.name.includes('average'),key+' needs an average label and year');
    const rate=revenue/sales/(power?1000:thermsPerMcf);
    assert(Math.abs(rate-plan.unitRate)<0.0000001&&plan.dailyCharge===0&&plan.monthlyFee===0,key+' sales average differs');
  }
}
const floor=JSON.parse(fs.readFileSync('scripts/coverage.json','utf8'));
problems.push(...compare(floor,found));
// Protect the calculator as well as provider cards. A quote cannot replace
// a regional estimate, and a regional estimate cannot replace a provider.
const references=new Set();
for(const r of directory.benchmarks){
  assert(Number.isFinite(r.unitRate)&&r.unitRate>0&&r.label&&r.unit,'Invalid benchmark');
  if(active(r,today))for(const region of r.regions)references.add([r.country,region,r.utility].join('/'));
}
const gas=directory.comparisonExtras?.gasReference;
if(active(gas,today))for(const [region,[area,daily,unit]] of Object.entries(gas.areas)){
  assert(area&&daily>=0&&unit>0,'Invalid NZ gas reference');
  references.add('NZ/'+region+'/gas');
}
const expectedRefs=JSON.parse(fs.readFileSync('scripts/references.json','utf8'));
for(const key of expectedRefs)if(!references.has(key))problems.push('Missing current reference '+key);
const meters=directory.providers.NZ.electricity.flatMap(p=>p.meterRates??[]).filter(r=>active(r,today));
if(meters.length<82)problems.push('Fewer than 82 current NZ meter schedules');
for(const [key,rows] of Object.entries(found)){
  if(key.startsWith('AU/')&&rows[0]===0)problems.push(key+' has no electricity price');
}
function forecast(n){
  const when=after(today,n),f=structuredClone(directory);
  approvedChanges(f,scheduled,when);
  return compare(floor,coverage(f,when));
}
const upcoming=forecast(14);
// A scheduled check turns urgent warnings into failures while the published
// price is still valid, so there is time to check and replace it.
if(monitor||process.env.GITHUB_EVENT_NAME==='schedule'){
  const urgent=forecast(3);
  for(const line of urgent)problems.push('Due within 3 days: '+line);
}
console.log(today,Object.keys(found).length,'regions checked in',services.length,'services');
const missing=Object.entries(found).flatMap(([k,counts])=>counts.flatMap((n,i)=>n?[]:[k+'/'+services[i]]));
const unpriced=missing.filter(key=>!references.has(key));
const referenceOnly=missing.filter(key=>references.has(key));
for(const key of unpriced){
  if(!['AU/Northern Territory/gas','UK/Northern Ireland/water'].includes(key))problems.push('No price or reference: '+key);
}
console.log('Calculator reference only:',referenceOnly.length,'No published price:',unpriced.length);
for(const line of [...due.sort(),...upcoming])console.warn('::warning::'+line);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  ['## FAIR price coverage · '+today,'','### Review in the next 14 days',...due.sort().map(x=>'- '+x),
  '','### At risk within 14 days',...upcoming.map(x=>'- '+x),'','### No published price',...unpriced.map(x=>'- '+x),
  '','### Calculator reference only',...referenceOnly.map(x=>'- '+x),
  '','### Cards without a direct price ('+emptyCards+')',
  ...[...quotes].map(([label,areas])=>'- '+label+' — '+areas.join(', ')),''].join('\n'));
if(process.argv.includes('--published')){
  const url='https://jacobfox83-arch.github.io/fair-utility-data/fair-data-v2.json?fair_refresh='+Date.now();
  const res=await fetch(url,{signal:AbortSignal.timeout(20000)});
  assert(res.ok&&res.headers.get('access-control-allow-origin')==='*','Pages not accessible to the app');
  const live=await res.json();
  if(process.argv.includes('--built')||live.updatedAt===directory.updatedAt){
    assert.equal(live.updatedAt,directory.updatedAt,'Deployment timestamp differs');
    assert.deepEqual(live,directory,'Published feed differs from validated data');
  }else{
    const meta=await (await fetch(url.replace('fair-data-v2','rate-state'),{signal:AbortSignal.timeout(20000)})).json();
    const digest=d=>createHash('sha256').update(JSON.stringify(d)).digest('hex');
    assert.equal(meta.input,digest(directory),'Unpublished source change');
    assert.equal(meta.output,digest(live),'Unrecognized deployment');
  }
}
if(process.argv.includes('--aer')){
 const seen=new Set();
 for(const service of ['electricity','gas'])for(const p of directory.providers.AU[service]){
  if(!p.aer)continue;
  const {brand,planId}=p.aer;
  assert(/^[a-z0-9-]+$/.test(brand)&&/^[A-Z0-9]+@(EME|VEC)$/.test(planId));
  assert(!seen.has(planId));seen.add(planId);
  const url='https://cdr.energymadeeasy.gov.au/'+brand+'/cds-au/v1/energy/plans/'+planId;
  try{
    let result;
    for(let i=0;i<3;i++){
      try{
        const res=await fetch(url,{headers:{'x-v':'3',accept:'application/json'},signal:AbortSignal.timeout(12000),redirect:'error'});
        if(!res.ok)throw Error('AER status '+res.status);
        result=(await res.json()).data;
        break;
      }catch(e){if(i===2)throw e;await delay(2000*(i+1))}
    }
    const {charges}=calculate(result,p.aer,service,today);
    const plan=activeProvider(p,today).plans[0];
    const actual={...plan};delete actual.name;delete actual.features;
    assert.deepEqual(actual,charges,'Supply, discount, unit price or bands changed');
  }catch(e){problems.push(p.name+' '+planId+' '+e.message.slice(0,150))}
  await delay(1000);
 }
 console.log('Australian reference records checked:',seen.size);
 assert(seen.size>=110,'Fewer Australian records than expected');
}
if(gate){
  for(const key of expectedRefs){
    if(!references.has(key)){
      const [c,r,s]=key.split('/');
      assert(directory.benchmarks.some(b=>b.country===c&&b.regions.includes(r)&&b.utility===s&&b.reviewBy<today)||
       (c==='NZ'&&s==='gas'&&gas?.areas?.[r]&&gas.reviewBy<today),'Removed reference '+key);
    }
  }
  assert(directory.providers.NZ.electricity.flatMap(p=>p.meterRates??[]).length>=82);
}
for(const line of problems)console.error((gate||monitor?'::warning::':'::error::')+line);
if(monitor){
 assert(process.argv.includes('--built')&&(gate||process.argv.includes('--published')));
 const risks=gate?forecastRisks(found,services,n=>{
   const when=after(today,n),f=structuredClone(directory);
   approvedChanges(f,scheduled,when);
   return {when,counts:coverage(f,when)};
 }):[];
 report({gate,problems,today,due,stats:{risks,deadlines,priced:[...cards.values()].reduce((s,n)=>s+n,0),empty:emptyCards}});
}else if(problems.length&&!gate)process.exitCode=1;
