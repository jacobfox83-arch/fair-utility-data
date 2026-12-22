import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {calculate} from './au-prices.mjs';

const datePlus=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const keyDay=(t,zone)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(new Date(t));
const first=(a,b)=>a<b?a:b;
const gbAreas={'London':'C','South East':'J','South West':'L','West Midlands':'E','East Midlands':'B',
 'North West':'G','North East':'F',Yorkshire:'M','East of England':'A',Scotland:'N',Wales:'K'};

// Accept only numeric prices from known tariff APIs. Never copy supplier text,
// links, ads, provider identities or eligibility from a network response.
function verifyChange(old,next){
 assert.equal(old.unit,next.unit);
 assert.equal(old.monthlyFee,next.monthlyFee);
 assert.deepEqual((old.bands||[]).map(b=>b.above),(next.bands||[]).map(b=>b.above),'tiers changed');
 const amounts=x=>[x.dailyCharge,x.unitRate,...(x.bands||[]).map(b=>b.unitRate)];
 const previous=amounts(old);
 amounts(next).forEach((n,i)=>{
  assert(Number.isFinite(n)&&n>0&&n>=previous[i]*0.8&&n<=previous[i]*1.2,'unusual rate change');
 });
}
export function ausRate(p,service,raw,day){
 const r=p.detailedRates??p;
 assert.equal(r.plans.length,1);
 const plan=r.plans[0];
 const {charges,discount}=calculate(raw,p.aer,service,day);
 const published=plan.features.join(' ').match(/([\d.]+)% guaranteed discount/);
 assert(Math.abs(Number(published?.[1]||0)/100-discount)<1e-7,'discount changed');
 verifyChange(plan,charges);
 const limit=raw.effectiveTo?datePlus(raw.effectiveTo.slice(0,10),-1):null;
 const until=limit?first(limit,datePlus(day,30)):datePlus(day,30);
 assert(until>=day,'expired');
 const changed=Object.entries(charges).some(([k,v])=>!isDeepStrictEqual(plan[k],v));
 if(changed||r.reviewBy<=datePlus(day,7)||limit&&r.reviewBy>limit){
  Object.assign(plan,charges);
  r.checkedAt=day;
  r.reviewBy=until;
 }
}
export function gbRate(p,day,parts){
 const r=p.nextRates?.find(x=>x.startsAt<=day&&x.reviewBy>=day)??p;
 assert(day<=r.reviewBy||!p.nextRates?.length,'new tariff period needs review');
 const plan=r.plans[0];
 assert.equal(plan.name,'Flexible Octopus');
 const match=arr=>{
  const rows=arr.filter(x=>x.payment_method==='DIRECT_DEBIT'&&keyDay(x.valid_from,'Europe/London')<=day&&
    (!x.valid_to||day<keyDay(x.valid_to,'Europe/London')));
  assert.equal(rows.length,1,'expected one current Direct Debit price');
  const x=rows[0];
  assert(typeof x.value_inc_vat==='number'&&x.value_inc_vat>0);
  return x;
 };
 const [standing,unit]=parts.map(match);
 const asGBP=x=>Number((x.value_inc_vat/100).toFixed(9));
 const charges={...plan,dailyCharge:asGBP(standing),unitRate:asGBP(unit)};
 verifyChange(plan,charges);
 const end=[standing,unit].filter(x=>x.valid_to).map(x=>datePlus(keyDay(x.valid_to,'Europe/London'),-1)).sort()[0];
 if(!isDeepStrictEqual(charges,plan)||end&&r.reviewBy>end){
  Object.assign(plan,charges);r.checkedAt=day;
  if(end)r.reviewBy=first(r.reviewBy,end);
 }
}
export function canadaGas(p,html,day){
 const text=html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
 const plan=p.plans[0];
 assert(p.plans.length===1&&plan.unit==='m³');
 const liberty=p.name==='Liberty New Brunswick';
 const row=liberty?text.match(/Effective ([A-Za-z]+) 1, (\d{4}) ,? ?the Liberty Utility Gas \(LUG\) price is \$([\d.]+) per GJ/i):
   text.match(/Mainland and Vancouver Island[^()]{0,120}\(Effective ([A-Za-z]+) 1, (\d{4})\) Basic charge per day \$([\d.]+) Delivery charge per (?:gigajoule \(GJ\)|GJ) \$([\d.]+) Storage and transport charge per GJ \$([\d.]+) Cost of gas per GJ \$([\d.]+)/i);
 assert(row,'unrecognized residential tariff');
 const [,month,year]=row;
 const months='January February March April May June July August September October November December'.split(' ');
 const ix=months.indexOf(month);assert(ix>=0);
 const from=year+'-'+String(ix+1).padStart(2,'0')+'-01';
 assert(from<=day,'tariff not yet effective');
 const next={...plan};
 let total,until;
 if(liberty){
  assert.equal(day.slice(0,7),from.slice(0,7),'no new monthly supply price yet');
  const bill=text.match(/total cost for ([a-z]+) (\d{4}) is \$([\d.]+) per GJ for residential customers/i);
  assert(bill&&bill[1]===month&&bill[2]===year);
  total=+bill[3];
  const delivery=Number(text.match(/\$([\d.]+) x [\d.]+ GJ for the cost of distribution/i)?.[1]);
  assert(Math.abs(+row[3]+delivery-total)<0.001&&delivery>0&&+row[3]>0,'charges do not reconcile');
  assert(text.includes('monthly customer charge of $'+plan.monthlyFee.toFixed(2)));
  until=new Date(Date.UTC(+year,ix+1,0)).toISOString().slice(0,10);
  next.name='Residential · '+month;
  next.features=['Gas $'+row[3]+'/GJ plus delivery $'+delivery.toFixed(2)+'/GJ and the $'+plan.monthlyFee.toFixed(2)+' monthly charge. Approx. 25.5 m³/GJ. Check the conversion on your bill.'];
 }else{
  assert(p.name==='FortisBC Energy'&&row.slice(3).every(x=>Number(x)>0));
  next.dailyCharge=+row[3];total=+row[4]+Number(row[5])+Number(row[6]);
  next.features=['$'+total.toFixed(3)+'/GJ for gas, delivery, storage and transport plus a daily charge. Approx. 25.5 m³/GJ. Check the conversion on your bill.'];
  until=datePlus(day,30);
  if(from<p.checkedAt&&p.reviewBy<day)throw Error('new period needs confirmation');
 }
 next.unitRate=Number(total.toFixed(4))/25.5;
 assert(Math.abs(next.unitRate/plan.unitRate-1)<=0.20&&next.monthlyFee===plan.monthlyFee);
 assert(next.dailyCharge===plan.dailyCharge||Math.abs(next.dailyCharge/plan.dailyCharge-1)<=0.20);
 if(from>p.checkedAt){
  p.checkedAt=day;p.reviewBy=until;
  p.plans=[next];
  if(liberty)p.tagline='Liberty Utility Gas '+month+' example, before taxes.';
 }else assert(Math.abs(next.unitRate-plan.unitRate)<1e-8&&next.dailyCharge===plan.dailyCharge,'unexpected revision');
}
export function nzSubscription(p,html,day){
 const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
 const price=rx=>{
  const values=new Set([...text.matchAll(rx)].map(m=>Number(m[1])));
  assert.equal(values.size,1,'Missing or inconsistent regular price');
  return [...values][0];
 };
 assert.equal(p.plans.length,3);
 const updated=structuredClone(p.plans);
 for(const plan of updated){
  const old=plan.monthlyPrice;
  if(p.name==='Skinny'){
   const volume=plan.name.split(' · ')[0].replace(' ','');
   assert(['60GB','300GB','Unlimited'].includes(volume)&&plan.connType==='wireless');
   const charge=price(new RegExp('(?:^| )'+volume+' [$] [0-9]+ /30 days Usually [$]([0-9]+)(?![.0-9])','g'));
   plan.monthlyPrice=Number((charge*365/360).toFixed(2));
   plan.name=plan.name.split(' · ')[0]+' · $'+charge+'/30 days';
  }else{
   assert.equal(p.name,'Rocket Mobile');
   const label=plan.name.split(' · ')[0];
   const speed={'Rocket':'10Mbps','Rocket Plus':'40Mbps','Rocket Max':'Max Speed'}[label];
   assert(speed);
   plan.monthlyPrice=price(new RegExp(label+' Plan - [^$]{1,65}(?:[$][0-9]+ /mth for [0-9]+ mths[*] LIMITED TIME OFFER (?:RECOMMENDED )?)?[$]([0-9]+) /mth Upfront monthly.{0,180}?Unlimited Data at '+speed,'g'));
  }
  assert(old>0&&Math.abs(plan.monthlyPrice/old-1)<=0.20,'Unexpected subscription change');
 }
 if(!isDeepStrictEqual(p.plans,updated)||p.reviewBy<=datePlus(day,7)){
  p.plans=updated;p.checkedAt=day;p.reviewBy=datePlus(day,30);
 }
}
export function sourceJobs(d,auDay,ukDay,caDays={},nzDay=auDay){
 const jobs=[];
 for(const service of ['electricity','gas']){
  for(const p of d.providers.AU[service].filter(p=>p.aer)){
   const {brand,planId}=p.aer;
   assert(/^[a-z0-9-]+$/.test(brand)&&/^[A-Z0-9]+@(EME|VEC)$/.test(planId));
   jobs.push({code:'AU',service,p,day:auDay,urls:['https://cdr.energymadeeasy.gov.au/'+brand+'/cds-au/v1/energy/plans/'+planId],
    apply:(target,values)=>ausRate(target,service,values[0].data,auDay)});
  }
  for(const p of d.providers.UK[service].filter(p=>p.name.startsWith('Octopus Energy · '))){
   const area=gbAreas[p.regions[0]];
   assert(area&&p.regions.length===1);
   const tariff=(service==='gas'?'G':'E')+'-1R-VAR-22-11-01-'+area;
   assert(p.plans[0].features.join(' ').includes(tariff));
   const root='https://api.oegb-kraken.energy/v1/products/VAR-22-11-01/'+service+'-tariffs/'+tariff+'/';
   jobs.push({code:'UK',service,p,day:ukDay,urls:['standing-charges','standard-unit-rates'].map(k=>root+k+'/?page_size=14'),
     apply:(target,values)=>gbRate(target,ukDay,values.map(x=>x.results))});
  }
 }
 const sources={'FortisBC Energy':'https://www.fortisbc.com/accounts/billing-rates/natural-gas-rates/residential-rates',
  'Liberty New Brunswick':'https://naturalgasnb.com/en/for-home/accounts-billing/gas-price-update'};
 for(const [name,url] of Object.entries(sources)){
  const p=d.providers.CA.gas.find(x=>x.name===name);
  assert(p?.source===url);
  const day=caDays[name]??ukDay;
  jobs.push({code:'CA',service:'gas',p,day,urls:[url],html:true,apply:(target,values)=>canadaGas(target,values[0],day)});
 }
 for(const [service,name,url] of [
  ['mobile','Rocket Mobile','https://rocketmobile.co.nz/mobile-plans/unlimited-monthly/'],
  ['internet','Skinny','https://www.skinny.co.nz/broadband/']]){
  const p=d.providers.NZ[service].find(p=>p.name===name);
  assert.equal(p.source,url);
  jobs.push({code:'NZ',p,day:nzDay,service,urls:[url],html:true,apply:(target,values)=>nzSubscription(target,values[0],nzDay)});
 }
 return jobs;
}

// These fixed and stepped prices cannot use nextRates on 1.0.10. Only
// activate a reviewed replacement if the exact preceding tariff still exists.
export function approvedChanges(d,changes,day){
 const applied=[];
 for(const item of changes){
  const {code,service,name,before,replacement}=item;
  if(day<replacement.startsAt)continue;
  const p=d.providers[code][service].find(p=>p.name===name);
  if(!p||!isDeepStrictEqual(p.detailedRates,before))continue;
  assert.equal(datePlus(before.reviewBy,1),replacement.startsAt);
  assert(replacement.source.startsWith('https://')&&replacement.checkedAt<=replacement.startsAt);
  p.detailedRates=structuredClone(replacement);p.website=replacement.source;
  applied.push(name);
 }
 return applied;
}
export function validateTransition(base,d){
 assert.deepEqual(Object.keys(base),Object.keys(d));
 for(const k of Object.keys(base))if(k!=='providers'&&k!=='updatedAt')assert.deepEqual(d[k],base[k],k);
 for(const [code,services] of Object.entries(base.providers)){
  for(const [service,rows] of Object.entries(services)){
   const signatures=list=>list.map(p=>[p.name,p.regions,p.supplies,p.plans.length]);
   assert.deepEqual(signatures(d.providers[code][service]),signatures(rows));
  }
 }
}
