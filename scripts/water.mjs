import assert from 'node:assert/strict';

// Only the metered services and council examples already shown by FAIR.
// The year is mandatory. No assumed carry-forward into another billing year.
function values(t,pattern) {
 const rows=[...t.matchAll(pattern)];
 assert.equal(rows.length,1,'Missing or ambiguous official water charges');
 return rows[0].slice(1).map(Number);
}
function safe(old,n){
 assert(Number.isFinite(n)&&n>0&&old>0&&Math.abs(n/old-1)<=.20,'Unexpected water price change');
 return Math.abs(old-n)<1e-8?old:n;
}
function meter(plan,name,unit,fixed=0) {
 assert(plan.name===name&&plan.unit==='m³'&&plan.dailyCharge===0&&!plan.bands&&!plan.maxUsage);
 plan.unitRate=safe(plan.unitRate,unit);
 if(fixed)plan.monthlyFee=safe(plan.monthlyFee,fixed/12);
 else assert.equal(plan.monthlyFee,0,'Missing fixed water charge');
}
const sources=[
 ['UK','Yorkshire Water','https://www.yorkshirewater.com/bill-account/how-we-work-out-your-bill/customers-with-a-meter/',(t,y,s,p)=>{
   const section=t.split('Charges for '+y+'-'+s+' Water Charge per cubic metre used ');
   assert.equal(section.length,2);
   const body=section[1].split('Charges for ')[0];
   assert(body.includes('Charges apply for the 1st April '+y+'*'));
   const [unit]=values(body,/^Yorkshire \(excluding York Waterworks\) (\d+\.\d\d)p York Waterworks /g);
   const [fee]=values(body,/Standing charges Fixed charge per year Water £(\d+\.\d\d) Sewerage £/g);
   meter(p,'Water supply only',unit/100,fee);
   p.features=['Includes the annual water standing charge of £'+fee.toFixed(2)+' spread over 12 months. Check your supply zone.'];
 }],
 ['UK','Northumbrian Water','https://www.nwl.co.uk/myaccount/charges/',(t,y,s,p)=>{
   const marker='These charges apply from 1 April '+y+'. Our '+y+'/'+s+' charges scheme will be available to download below. Water Fixed charge + Price per cubic metre ';
   const section=t.split(marker);
   assert.equal(section.length,2);
   const [a,b,c,d]=values(section[1],/^£(\d+\.\d\d) \+ £(\d+\.\d{4}) Sewerage Fixed charge \+ Price per cubic metre £(\d+\.\d\d)\* \+ £(\d+\.\d{4}) \*This charge is reduced to £/g);
   assert(a>0&&b>0&&c>0&&d>0);
   meter(p,'Metered water and sewerage',Number((b+d).toFixed(4)),a+c);
 }],
 ['NZ','Christchurch City Council','https://ccc.govt.nz/services/rates-and-valuations/setting-rates-and-valuations/this-years-rates',(t,y,s,p)=>{
   const table=t.split('Our rates for '+y+'/'+(y+1)+' are shown in the table below.');
   assert.equal(table.length,2,'Missing or ambiguous Christchurch annual charges table');
   t=table[1].slice(0,2500);
   assert(t.includes('average house with a capital value (CV) of $845,000.'));
   const [rate,total]=values(t,/ Water Connected (\d+\.\d+) cents per \$ CV \$(\d+\.\d\d) Water not Connected /g);
   assert(Math.abs(rate*8450-total)<.01&&p.name.endsWith(' · Council example'));
   p.monthlyPrice=safe(p.monthlyPrice,total/12);
   p.name=y+'/'+s+' · Council example';
   p.features=['The full water charge is $'+total.toFixed(2)+' a year for this example property. Other property values change the charge. Excludes wastewater and excess use.'];
 }],
 ['NZ','Whangārei District Council','https://www.wdc.govt.nz/Council/Council-documents/Fees-and-Charges/Water-Fees',(t,y,s,p)=>{
   const table=t.split('Our fees and charges for the '+y+'-'+s+' financial year are provided below. All fees are stated as GST inclusive');
   assert.equal(table.length,2);
   t=table[1];
   const [unit]=values(t,/Volumetric consumption charge &ndash; per m 3 \(standard domestic charge\) \$(\d+\.\d\d) per m 3 /g);
   meter(p,'Water usage only',unit);
 }],
 ['NZ','Waikato District Council · IAWAI','https://www.waikatodistrict.govt.nz/services-facilities/water/water-supply/water-meters/how-much-am-i-charged-for-water',(t,y,s,p)=>{
   const [fee,year,end,unit,y2,e2]=values(t,/A fixed targeted rate of \$(\d+\.\d\d) for (\d{4})\/(\d\d) A fee per cubic metre used, those with water meters is \$(\d+\.\d\d) per cubic metre of water for (\d{4})\/(\d\d) rating year\./g);
   assert(year===y&&end===+s&&y2===y&&e2===+s&&fee>0);
   meter(p,'Metered water supply',unit,fee);
   p.features=['Includes the annual connected rate of $'+fee.toFixed(2)+' spread over 12 months.'];
 }]
];
export function waterJobs(d,days){
 return sources.map(([code,name,url,parse])=>{
  const p=d.providers[code].water.find(r=>r.name===name);
  assert.equal((p.detailedRates??p).source,url);
  const day=days[code],uk=code==='UK',cut=uk?'04-01':'07-01';
  assert.equal(new Date(day).toISOString().slice(0,10),day);
  const year=+day.slice(0,4)-(day.slice(5)<cut?1:0);
  return {p,day,service:'water',code,urls:[url],html:true,apply(copy,[html]){
   const r=structuredClone(copy.detailedRates??copy);
   assert(copy.name===name&&r.source===url&&day>=r.checkedAt&&!copy.nextRates&&r.plans.length===1);
   const text=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>/gi,' ')
     .replace(/&pound;/g,'£').replace(/&nbsp;|&#160;|\s/g,' ').replace(/ +/g,' ');
   parse(text,year,String(year+1).slice(-2),r.plans[0],r);
   const last=(year+1)+(uk?'-03-31':'-06-30');
   assert(last>=day);
   if(r.reviewBy!==last||JSON.stringify(r.plans)!==JSON.stringify((copy.detailedRates??copy).plans)){
    r.checkedAt=day;r.reviewBy=last;
    if(copy.detailedRates)copy.detailedRates=r;
    else Object.assign(copy,r);
   }
  }};
 });
}
