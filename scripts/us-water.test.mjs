import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {usWaterJobs} from './us-water.mjs';

const data=()=>JSON.parse(readFileSync(new URL('../fair-data-v2.json',import.meta.url)));
const dates='February 1, 2024 '+[2024,2025,2026,2027,2028].map(y=>'July 1, '+y).join(' ');
const series=v=>'$1.00 $1.00 $1.00 $'+v+' $1.00 $1.00';
const fixtures=[
 ['Hawaii',57.18,'2027-06-30','7.51',
  'Customer Charge Meter Size '+dates+' 5/8" or 3/4" '+series('17.30')+' 1,000 gallons (k-gal) '+
  'Residential/Usage Type '+dates+' Single Family Residential (Monthly per dwelling unit) '+
  'Tier 1: Household (First 2,000 gallons) '+series('4.92')+' Tier 2: 2,001 - 6,000 gallons '+series('7.51')+' Tier 3:'],
 ['Wisconsin',54.23,'2027-04-30','7.71',
  'Residential rates (for single-family homes) Water Base Charge: $14.00 Water Usage Charge (per 1,000 gallons): '+
  'First 3,000 gallons: $5.70 Next 3,000 gallons: $7.71 Next 3,000 gallons: $0.00 Current water rates went into effect on 5/1/26 '],
 ['District of Columbia',73.79,'2027-09-30','8.40',
  'FY 2027 and FY 2028 Approved Rates Fig. 1 1 Ccf = 748 gallons FY 2026 Current FY 2027 (Effective 10/2/2026) '+
  'Approved FY 2028 (Effective 10/1/2027) Rate Class '+'Ccf 1,000 Gallons '.repeat(3)+
  'Water Rate Residential - 0 - 4 Ccf 1.00 2.00 6.49 3.00 4.00 5.00 Residential - greater than 4 Ccf 2.00 3.00 8.40 4.00 5.00 6.00 Multi-Family '+
  'Customer Metering Fee By Meter Size Residential ** 1.00 7.75 2.00 Multi-family Water System Replacement Fee By Meter Size Residential ** 1.00 6.30 2.00 Multi-family ** For 5/8" meter size ']
];
function jobs(d,day){return usWaterJobs(d,()=>day);}
for(const [region,amount,end,rate,html] of fixtures){
 const job=(d,day='2027-01-15')=>jobs(d,day).find(j=>j.p.regions[0]===region);
 test(region+' verifies only the correct residential water schedule',()=>{
  const d=data(),j=job(d);
  j.apply(j.p,[html]);
  const verified=structuredClone(j.p),r=verified.detailedRates;
  assert.equal(r.source,j.urls[0]);
  assert.equal(r.plans[0].monthlyPrice,amount);
  assert.equal(r.checkedAt,'2027-01-15');
  assert.equal(r.reviewBy,'2027-03-16');
  job(d,'2027-01-16').apply(j.p,[html]);
  assert.deepEqual(j.p,verified);
  const final=job(d,end);
  final.apply(j.p,[html]);
  assert.equal(j.p.detailedRates.reviewBy,end);
  assert.throws(()=>job(d,'2027-10-01').apply(j.p,[html]));
 });
 test(region+' rejects changes, missing or duplicate data and cross-utility sources',()=>{
  const d=data(),j=job(d);
  for(const raw of [html.replace(rate,'9.98'),html+' '+html,html.replaceAll('2026','2025').replaceAll('5/1/26','5/1/25'),'<script>'+html+'</script>']){
   const copy=structuredClone(j.p);
   assert.throws(()=>j.apply(copy,[raw]));
   assert.deepEqual(copy,j.p);
  }
  for(const other of jobs(d,'2027-01-15'))if(other.p!==j.p)
   assert.throws(()=>j.apply(structuredClone(other.p),[html]));
 });
}
test('live US public water tariff examples',{skip:process.env.FAIR_LIVE_US_WATER!=='1'},async()=>{
 const dayIn=timeZone=>new Intl.DateTimeFormat('sv-SE',{timeZone}).format(new Date());
 const jobs=usWaterJobs(data(),dayIn);
 assert.equal(jobs.length,3);
 await Promise.all(jobs.map(async j=>{
  const [url]=j.urls;
  const res=await fetch(url,{headers:{accept:'text/html'},signal:AbortSignal.timeout(15000),redirect:'error'});
  assert(res.ok,j.p.name+' '+res.status);
  j.apply(j.p,[await res.text()]);
  assert.equal(j.p.detailedRates.source,url);
 }));
});
