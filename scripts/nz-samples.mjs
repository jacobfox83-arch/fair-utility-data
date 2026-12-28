import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// Selectra's household comparator. IDs are the local network selected in the
// site's town picker. Preserve FAIR's example address area and usage exactly.
const areas={
 'Auckland':[4032,'Auckland',6800,'Vector (Auckland)','Vector'],
 'Wellington':[4035,'Wellington',6900,'Wellington Electricity'],
 'Canterbury':[4023,'Christchurch',8100,'Orion'],
 'Waikato':[4034,'Hamilton',6700,'WEL Networks'],
 'Bay of Plenty':[13200,'Tauranga',6800,'Powerco (Tauranga)','Powerco'],
 'Manawatū-Whanganui':[13202,'Whanganui',6400,'Powerco (Whanganui)','Powerco'],
 'Otago':[4008,'Dunedin',7800,'Aurora Energy (Dunedin)','Aurora Energy'],
 "Hawke's Bay":[4031,'Napier',7000,"Unison (Hawke's Bay)"],
 'Northland':[4022,'Whangārei',7000,'Northpower'],
 'Taranaki':[4025,'New Plymouth',7000,'Powerco (Taranaki)'],
 'Southland':[4014,'Invercargill',7000,'Electricity Invercargill'],
 'Nelson-Marlborough':[4019,'Nelson Central',7000,'Nelson Electricity'],
 'West Coast':[4036,'Greymouth',7000,'Westpower'],
 'Gisborne':[4015,'Gisborne',7000,'Firstlight Network']
};
const suppliers={
 'Mercury':'mercury','Genesis Energy':'genesis','Contact Energy':'contact',
 'Electric Kiwi':'electric-kiwi','Nova Energy':'nova-energy',
 'Powershop':'powershop','Meridian Energy':'meridian',
 'Slingshot':'slingshot','2degrees':'2degrees','Pulse Energy':'pulse-energy'
};
const plus=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
const validDay=day=>typeof day==='string'&&Number.isFinite(Date.parse(day))&&plus(day,0)===day;
const amount=val=>Number.isFinite(val)&&val>0;

function identity(region,sample) {
 const [id,city,kwh,network,label=network]=areas[region];
 const source=kwh===7000?'https://selectra.nz/energy/electricity-prices/compare-electricity-prices-nz#compare':
   'https://selectra.nz/energy/power-companies/'+city.toLowerCase();
 assert(sample.city===city&&sample.network===label&&sample.kwh===kwh&&sample.source===source,'Changed NZ household example: '+region);
 const expected=Object.keys(suppliers).filter(n=>n==='Nova Energy'?[4032,4034,4031,4025].includes(id):
    n!=='Pulse Energy'||id!==4022);
 assert.deepEqual(Object.keys(sample.rows).sort(),expected.sort(),'Unexpected providers for '+region);
 assert(validDay(sample.checkedAt)&&validDay(sample.reviewBy)&&sample.checkedAt<=sample.reviewBy,'Invalid NZ review dates');
 return {id,network,kwh};
}
const seasons=['December–January','February','March','April–July','August','September','October','November'];
function price(body,name,old,day) {
 const ps=name==='Powershop';
 const provider=name==='Mercury'?'Mercury Energy':name;
 const user=old.plan.endsWith('(Low User)')?'low':old.plan.endsWith('(Standard User)')?'standard':null;
 assert(Object.hasOwn(suppliers,name));
 // Several time-of-use and flat plans have exactly the same provider and name.
 // Powershop's monthly seasonal tariff is labelled "tou" even on an anytime meter.
 const matches=body.data.filter(r=>r.provider?.name===provider&&r.provider.slug===suppliers[name]&&
   r.name===old.plan&&r.meter==='Uncontrolled'&&r.user_type===user&&
   r.tariff===(ps?'Monthly anytime':'Anytime')&&r.bands===(ps?'tou':'anytime'));
 assert(matches.length===1,'Missing or ambiguous flat plan for '+name);
 const r=matches[0];
 const condition=name==='Slingshot'?'Sold only bundled with an eligible Slingshot broadband plan.':null;
 assert(r.tax_included===true&&r.dynamic===false&&r.condition===condition&&r.solar===null,'Plan basis changed for '+name);
 assert(name==='Electric Kiwi'?r.benefit?.includes('Not counted in this price:'):r.benefit===null,'Included benefits changed for '+name);
 // A live response alone does not prove that a supplier was recently reviewed.
 assert(validDay(r.certified)&&r.certified<=day&&r.certified>=plus(day,-180),'Check certification for '+name);
 assert(r.fixed.length===1&&r.usage.length===(ps?8:1),'Tariff structure changed for '+name);
 const fixed=r.fixed[0];
 assert(amount(fixed.per_day)&&amount(fixed.year)&&Math.abs(fixed.per_day*365-fixed.year)<0.05,'Daily charge mismatch for '+name);
 let total=fixed.year;
 const expectLevy=name==='Nova Energy'||name==='Contact Energy';
 assert(expectLevy?r.levy?.name==='EA Levy':r.levy===null,'Levy changed for '+name);
 for(const [i,x] of [...r.usage,...(expectLevy?[r.levy]:[])].entries()){
   const share=ps?[2,1,1,4,1,1,1,1][i]/12:1;
   if(i<r.usage.length)assert.equal(x.name,ps?'kWh price '+seasons[i]:'kWh price','Unexpected tariff period');
   assert(amount(x.share)&&Math.abs(x.share-share)<0.00005&&Number.isInteger(x.kwh)&&Math.abs(x.kwh-share*body.consumption)<=0.51,'Unexpected usage for '+name);
   // Per-unit amounts in the public results may be rounded to four decimals.
   assert(amount(x.total)&&amount(x.rate)&&Math.abs(x.total-x.rate*body.consumption*share)<=0.01+0.00005*body.consumption*share,'Inconsistent usage price for '+name);
   total+=x.total;
 }
 assert(amount(r.total)&&Math.abs(r.total-total)<=0.06,'Annual price disagrees with components for '+name);
 const annual=Math.round(r.total);
 assert(amount(old.annual)&&Math.abs(annual/old.annual-1)<=0.20,'Large change for '+name);
 return annual;
}
function refresh(region,sample,body,day) {
 const {id,network,kwh}=identity(region,sample);
 assert(validDay(day)&&day>=sample.checkedAt);
 assert(body.success===true&&body.segment==='home'&&body.tax_included===true&&body.kva===null&&body.consumption===kwh&&
   body.network?.id===id&&body.network.name===network&&Array.isArray(body.data),'Wrong network or usage for '+region);
 const rows=structuredClone(sample.rows);
 for(const [provider,row] of Object.entries(rows))row.annual=price(body,provider,row,day);
 // Renew as one atomic group, only with a complete result for the area.
 if(!isDeepStrictEqual(rows,sample.rows)||sample.reviewBy<=plus(day,14)){
   sample.rows=rows;sample.checkedAt=day;sample.reviewBy=plus(day,30);
 }
}
export function sampleJobs(d,day) {
 const samples=d.comparisonExtras.samples;
 assert.equal(Object.keys(samples).length,14);
 return Object.keys(areas).map(region=>{
   const p=samples[region],{id,kwh}=identity(region,p);
   const url='https://selectra.nz/api/power-plans?distributor_id='+id+'&consumption='+kwh;
   return {code:'NZ',service:'electricity',sampleRegion:region,p,day,urls:[url],apply(copy,[json]){refresh(region,copy,json,day);}};
 });
}

// Call with the two comparisonExtras objects from validateTransition. Only dates
// and annual numbers on the same plans can change. All other fields are locked.
export function validateSamples(before,after) {
 const expected=structuredClone(before);
 for(const region of Object.keys(areas)){
   const a=expected.samples[region],b=after.samples[region];
   identity(region,a);identity(region,b);
   assert(b.checkedAt>=a.checkedAt,'Reversed NZ check date');
   if(!isDeepStrictEqual(a,b)){
     assert.equal(b.reviewBy,plus(b.checkedAt,30),'Unexpected NZ review horizon');
     a.checkedAt=b.checkedAt;a.reviewBy=b.reviewBy;
     for(const [provider,row] of Object.entries(a.rows)){
       const annual=b.rows[provider]?.annual;
       assert(Number.isSafeInteger(annual)&&annual>0&&Math.abs(annual/row.annual-1)<=.20,'Unreviewed NZ price change');
       row.annual=annual;
     }
   }
 }
 assert.deepEqual(after,expected,'Unexpected change to comparison data');
}
