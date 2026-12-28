import assert from 'node:assert/strict';

const byop='https://www.freedommobile.ca/en-CA/special-offers/boxing-week';
const areas=['Ontario','British Columbia','Alberta','Manitoba'];
const plus=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
const energy=[
 ['EPCOR','electricity','https://www.epcor.com/ca/en/ab/other/start-services/home/compare-electricity-rates/encor-electricity-plans.html'],
 ['Encor by EPCOR','gas','https://www.epcor.com/ca/en/ab/other/start-services/home/encor-natural-gas-plans.html'],
 ['Eastward Energy','gas','https://eastwardenergy.com/for-home/rates/']
];
function single(text,pattern){
 const hits=[...text.matchAll(pattern)];
 assert.equal(hits.length,1,'Expected one matching residential rate');
 return hits[0].slice(1);
}
export function canadaEnergyJobs(data,dayIn){
 return energy.map(([name,service,url])=>{
  const p=data.providers.CA[service].find(x=>x.name===name);
  const east=name==='Eastward Energy',gas=service==='gas';
  const day=dayIn(east?'America/Halifax':'America/Edmonton');
  assert.equal(p?.source,url);
  return {p,day,code:'CA',service,urls:[url],html:true,apply(copy,[html]){
   assert(copy.source===url&&copy.name===name&&copy.checkedAt<=day&&!copy.nextRates&&copy.plans.length===1);
   const text=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<!--[^]*?-->/g,' ')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
   const plan=structuredClone(copy.plans[0]);
   assert.equal(plan.unit,gas?'m³':'kWh');assert.equal(plan.dailyCharge,0);
   let until,tagline=copy.tagline;
   if(east){
    const [month,year,volume,fixed,second,variable,vTotal,commodity,cTotal,other,oTotal,total]=single(text,
     /Average Residential Rates as of ([A-Za-z]+) 1, (\d{4})\. Charge Type Monthly Rate Example Charge 1 \(for (\d+)GJ\) Fixed Delivery Charge per month \$([\d.]+) \$([\d.]+) Variable Charge per GJ \$([\d.]+) \$([\d.]+) Commodity Charge per GJ \$([\d.]+) \$([\d.]+) Other Fees \$([\d.]+) \$([\d.]+) Total Monthly Charge 2 - \$([\d.]+) /g);
    const date=new Date(day+'T12:00:00Z');
    assert.equal(year,day.slice(0,4));assert.equal(month,date.toLocaleString('en-CA',{month:'long',timeZone:'UTC'}));
    assert(+fixed===+second&&+fixed===plan.monthlyFee&&+volume>0);
    for(const [unit,amount] of [[variable,vTotal],[commodity,cTotal],[other,oTotal]]){
     assert(+unit>0&&Math.abs(+unit*volume-amount)<0.001,'Example component mismatch');
    }
    const gj=Number((+variable+Number(commodity)+Number(other)).toFixed(4));
    assert(Math.abs(gj*volume+Number(fixed)-total)<0.005,'Example bill mismatch');
    plan.unitRate=gj/25.5;
    plan.name='Residential example · '+month.slice(0,3)+' '+year;
    plan.features=['$'+gj+' per GJ. Uses approximately 25.5 m³/GJ. Check your bill for the exact conversion.'];
    tagline=month+' example before special fees and tax.';
    until=new Date(Date.UTC(+year,date.getUTCMonth()+1,15)).toISOString().slice(0,10);
   }else{
    assert.equal(plan.monthlyFee,0);assert(plan.name.includes('1 year supply only')||plan.name.includes('1 year fixed · supply only'));
    const [unit]=single(text,gas?/Fixed natural gas Provided by Encor by EPCOR \$(\d+\.\d+) per GJ\* Choose 1-year fixed/g:
      /Fixed electricity Provided by Encor by EPCOR (\d+\.\d+)¢ per kWh\* Choose 1-year fixed/g);
    const fees=[...text.matchAll(/Plus the daily administration fee of (\d+)¢ per site\./g)];
    assert(fees.length&&fees.every(r=>r[1]==='32'),'Confirm administration charges');
    plan.unitRate=gas?Number(unit)/25.5:Number(unit)/100;
    plan.features=['Supply only. Add $0.32 per day for administration, plus delivery, fees and taxes.',
     gas?'Fixed energy rate $'+unit+'/GJ. Approx. 25.5 m³/GJ. Check your bill for the exact conversion.':'Confirm availability at your address with Encor by EPCOR.'];
    until=plus(day,30);
   }
   assert(plan.unitRate>0&&Math.abs(plan.unitRate/copy.plans[0].unitRate-1)<=.2,'Unexpected Canadian energy price');
   if(JSON.stringify(plan)!==JSON.stringify(copy.plans[0])||copy.reviewBy<=plus(day,7)||tagline!==copy.tagline){
    Object.assign(copy,{plans:[plan],tagline,checkedAt:day,reviewBy:until});
   }
  }};
 });
}

// No fixed end date was published for the BYOP offers. Check the exact two
// tiers daily. A TV bundle's end date and device/extra-line prices do not apply.
export function canadaJobs(data,day){
 const p=data.providers.CA.mobile.find(x=>x.name==='Freedom Mobile');
 if(!p||p.source!==byop)return [];
 return [{code:'CA',service:'mobile',p,day,urls:[byop],html:true,apply(copy,[html]){
  assert.equal(copy.name,'Freedom Mobile');
  assert.equal(copy.source,byop);
  assert.deepEqual(copy.regions,areas);
  assert.deepEqual(copy.plans.map(x=>x.name),['10 GB','70 GB']);
  assert(!copy.nextRates&&day>=copy.checkedAt&&day===plus(day,0));
  assert(day>='2026-12-27'&&day<='2026-12-31','Review the post-Boxing Week plans');
  const text=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
   .replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,'');
  assert(text.includes('BOXINGWEEK2026OFFERSONNOW.')||text.includes('BoxingWeek2026DealsonPhonesandPlans'));
  assert(text.includes('SkipNavigationABBCMBONFindaStore'),'Check the subscription areas');
  assert(text.includes('toreceivethe$5/monthDigitalDiscount')&&text.includes('signupforAutoPay')&&
   /redeemthe.{0,8}DigitalDiscount.{0,8}promocode/.test(text),'Check the discount terms');
  const blocks=[...text.matchAll(/Bringyourphoneandsave\.(.{1,360}?)Shopallplans/g)];
  assert.equal(blocks.length,1,'BYOP terms missing or ambiguous');
  const tiers=blocks[0][1].match(/^\$(\d+)\/mo\.3for10GB\$(\d+)\/mo\.3for70GB\$\d+\/mo\.3for125GBGetplanstousecoast-to-coastacrossCanada,andintheU\.S\.-Mexico,plusroamingin120\+globaldestinations8\.PricesincludeDigitalDiscount3\.$/);
  assert(tiers,'Check mobile terms or plan allowances');
  const prices=tiers.slice(1).map(Number);
  assert(prices.every((x,i)=>x>0&&Math.abs(x/copy.plans[i].monthlyPrice-1)<=0.2)&&prices[0]<prices[1],'Unexpected price change');
  const reviewBy=plus(day,2)<'2026-12-31'?plus(day,2):'2026-12-31';
  if(reviewBy>copy.reviewBy||prices.some((x,i)=>x!==copy.plans[i].monthlyPrice)){
   copy.checkedAt=day;copy.reviewBy=reviewBy;
   prices.forEach((x,i)=>{copy.plans[i].monthlyPrice=x});
  }
 }}];
}

// The December examples cover only a short publication gap. Keep alerting
// on missing January source data. Remove only our specifically dated example
// when a verified tariff covering January or later replaces the December row.
export function handleCanadaExamples(jobs){
 for(const job of jobs){
  if(job.code!=='CA'||job.service!=='gas')continue;
  const region={'FortisBC Energy':'BC','Liberty New Brunswick':'NB'}[job.p.name];
  if(!region)continue;
  const apply=job.apply;
  job.apply=(copy,values)=>{
   const row=copy.nextRates?.[0];
   if(!row||row.startsAt!=='2027-01-01'||row.plans?.[0]?.name!=='Dec 2026 · '+region+' example')return apply(copy,values);
   const incoming=structuredClone(copy);
   apply(incoming,values);
   if(job.day<'2027-01-01')return;
   assert(incoming.reviewBy>=job.day&&incoming.checkedAt>='2027-01-01','New gas tariff not published');
   incoming.nextRates.shift();
   if(!incoming.nextRates.length)delete incoming.nextRates;
   else assert(incoming.nextRates[0].startsAt>incoming.reviewBy,'Overlapping gas tariffs');
   delete copy.nextRates;Object.assign(copy,incoming);
  };
 }
}
