import assert from 'node:assert/strict';

// Independently reproduce fixed 6,000 US gallon examples from the utilities'
// own schedules. Never renew other utilities on the strength of this check.
const dollars='(\\d+\\.\\d{2})';
const read=(text,pattern)=>{
 const matches=[...text.matchAll(pattern)];
 assert.equal(matches.length,1,'Missing or ambiguous water tariff');
 return matches[0].slice(1).map(Number);
};
const plus=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const sources=[
 {
  id:'HI0000331',name:'Honolulu Board of Water Supply',region:'Hawaii',zone:'Pacific/Honolulu',
  url:'https://www.boardofwatersupply.com/rates/fy2024-to-fy2029',amount:57.18,
  from:'2026-07-01',until:'2027-06-30',city:'Honolulu, HI',
  note:'Single-family water only, 5/8- or 3/4-inch meter. Includes the customer charge.',
  calculate(t){
   const dates='February 1, 2024 July 1, 2024 July 1, 2025 July 1, 2026 July 1, 2027 July 1, 2028';
   const row=label=>read(t,new RegExp(label+'(?: \\$\\d+\\.\\d{2}){3} \\$'+dollars+'(?: \\$\\d+\\.\\d{2}){2}(?! \\$)','g'))[0];
   const fee=row('Customer Charge Meter Size '+dates+' 5/8" or 3/4"');
   assert(t.includes('1,000 gallons (k-gal)'));
   const part=t.split('Residential/Usage Type '+dates+' Single Family Residential (Monthly per dwelling unit) ');
   assert.equal(part.length,2);
   t=part[1].split('Tier 3:')[0];
   const first=row('^Tier 1: [^$]{1,40}\\(First 2,000 gallons\\)');
   const second=row('Tier 2: 2,001 - 6,000 gallons');
   return fee+2*first+4*second;
  }
 },
 {
  id:'WI1130224',name:'Madison Water Utility',region:'Wisconsin',zone:'America/Chicago',
  url:'https://www.cityofmadison.com/water/billing-rates/view-current-rates-fees',amount:54.23,
  from:'2026-05-01',until:'2027-04-30',city:'Madison, WI',
  note:'Single-family water only, including the base charge. Excludes other municipal services.',
  calculate(t){
   assert(t.includes('Residential rates (for single-family homes)'));
   assert(t.includes('Current water rates went into effect on 5/1/26 '));
   const [fee,first,next]=read(t,/Water Base Charge: \$(\d+\.\d\d) (?:New )?Water Usage Charge \(per 1,000 gallons\): First 3,000 gallons: \$(\d+\.\d\d) Next 3,000 gallons: \$(\d+\.\d\d) Next 3,000 gallons:/g);
   return fee+3*first+3*next;
  }
 },
 {
  id:'DC0000002',name:'DC Water',region:'District of Columbia',zone:'America/New_York',
  url:'https://www.dcwater.com/fy-2027-and-fy-2028-rates',amount:73.79,
  from:'2026-10-02',until:'2027-09-30',city:'Washington, DC',
  note:'Water only with 5/8-inch meter and system fees. Excludes pass-through fees, sewer and stormwater.',
  calculate(t){
   const part=t.split('FY 2027 and FY 2028 Approved Rates Fig. 1');
   assert.equal(part.length,2);
   t=part[1].split('Fig. 2')[0];
   assert(t.includes('1 Ccf = 748 gallons FY 2026 Current FY 2027 (Effective 10/2/2026) Approved FY 2028 (Effective 10/1/2027)'));
   assert(t.includes('Rate Class '+'Ccf 1,000 Gallons '.repeat(3)+'Water Rate Residential'));
   assert(t.includes('** For 5/8" meter size '));
   const [first,second]=read(t,/Water Rate Residential - 0 - 4 Ccf (?:\d+\.\d\d ){2}(\d+\.\d\d) (?:\d+\.\d\d ){3}Residential - greater than 4 Ccf (?:\d+\.\d\d ){2}(\d+\.\d\d) (?:\d+\.\d\d ){3}Multi-Family/g);
   const fee=label=>read(t,new RegExp(label+' By Meter Size Residential \\*\\* \\d+\\.\\d{2} '+dollars+' \\d+\\.\\d{2} Multi-family','g'))[0];
   return 4*first+(6000/748-4)*second+fee('Customer Metering Fee')+fee('Water System Replacement Fee');
  }
 }
];

export function usWaterJobs(d,dayIn){
 return sources.map(s=>{
  const rows=d.providers.US.water.filter(p=>p.name===s.name);
  assert.equal(rows.length,1);
  const p=rows[0],day=dayIn(s.zone);
  return {p,day,service:'water',code:'US',urls:[s.url],html:true,apply(copy,[html]){
   const r=copy.detailedRates;
   assert.equal(copy.name,s.name);
   assert.deepEqual(copy.regions,[s.region]);
   assert.deepEqual(copy.supplies,['water']);
   assert(!copy.nextRates&&r.plans.length===1&&r.checkedAt<=day);
   assert(r.source===s.url||r.source==='https://whatwatercosts.org/utility/'+s.id);
   assert(plus(day,0)===day&&s.from<=day&&day<=s.until,'Outside reviewed water schedule');
   const [plan]=r.plans;
   assert.deepEqual(Object.keys(plan).sort(),['features','monthlyPrice','name']);
   assert.equal(plan.name,'Example · 6,000 US gal');
   assert.equal(plan.monthlyPrice,s.amount);
   const text=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>/gi,' ')
      .replace(/&nbsp;|&#160;|\s/g,' ').replace(/ +/g,' ');
   const amount=Number(s.calculate(text).toFixed(2));
   assert.equal(amount,s.amount,'Changed water example requires review');
   const end=[plus(day,60),s.until].sort()[0];
   // Keep the existing record stable between checks. Hard stop at the
   // fiscal transition or the first anniversary of the reviewed schedule.
   if(r.source!==s.url||r.reviewBy>s.until||(r.reviewBy<=plus(day,21)&&end>r.reviewBy)){
    Object.assign(r,{source:s.url,checkedAt:day,reviewBy:end,
      tagline:s.city+' · Household water example at 6,000 US gal/month.',
      plans:[{name:plan.name,monthlyPrice:amount,features:[
       'Fixed monthly example for about 22.7 m³. Rates effective '+s.from+'.',s.note
      ]}]});
   }
  }};
 });
}
