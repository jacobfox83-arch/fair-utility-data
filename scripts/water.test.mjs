import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {waterJobs} from './water.mjs';

const data=()=>JSON.parse(fs.readFileSync(new URL('../fair-data-v2.json',import.meta.url)));
const samples={
 'Yorkshire Water':'Charges for 2026-27 Water Charge per cubic metre used Yorkshire (excluding York Waterworks) 218.38p York Waterworks 123.70p Standing charges Fixed charge per year Water £54.10 Sewerage £33.85 *Charges apply for the 1st April 2026*',
 'Northumbrian Water':'These charges apply from 1 April 2026. Our 2026/27 charges scheme will be available to download below. Water Fixed charge + Price per cubic metre &pound;61.16 + £1.6169 Sewerage Fixed charge + Price per cubic metre £123.75* + £1.6121 *This charge is reduced to £45.05',
 'Whangārei District Council':'Our fees and charges for the 2026-27 financial year are provided below. All fees are stated as GST inclusive. Volumetric consumption charge &ndash; per m 3 (standard domestic charge) $4.38 per m 3 ',
 'Waikato District Council · IAWAI':'A fixed targeted rate of $594.02 for 2026/27 A fee per cubic metre used, those with water meters is $2.74 per cubic metre of water for 2026/27 rating year.',
 'Christchurch City Council':'Our rates for 2026/2027 are shown in the table below. average house with a capital value (CV) of $845,000. Water Connected 0.073559 cents per $ CV $621.57 Water not Connected '
};
const last={UK:'2027-03-31',NZ:'2027-06-30'};
const next={UK:'2027-04-01',NZ:'2027-07-01'};
test('five household water charges match the reviewed amounts and expire at year end',()=>{
 const d=data(),jobs=waterJobs(d,last);
 assert.equal(jobs.length,5);
 for(const {apply,p,code} of jobs){
  const source=samples[p.name],old=structuredClone((p.detailedRates??p).plans[0]);
  apply(p,[source]);
  const actual=p.detailedRates??p;
  assert.equal(actual.reviewBy,last[code]);
  for(const key of ['monthlyPrice','monthlyFee','unitRate','dailyCharge']){
   if(key in old)assert(Math.abs(old[key]-actual.plans[0][key])<1e-7,p.name);
  }
 }
 for(const {p,apply} of waterJobs(d,next)){
  const copy=structuredClone(p);
  assert.throws(()=>apply(p,[samples[p.name]]));
  assert.deepEqual(p,copy);
 }
});
test('new tariff requires coherent year, unique rates and bounded price changes',()=>{
 const j=waterJobs(data(),next).find(j=>j.p.name.startsWith('Waikato'));
 const html=samples[j.p.name].replaceAll('2026/27','2027/28').replace('2.74','2.91');
 const before=structuredClone(j.p);
 for(const bad of [html+html,html.replace('2027/28','2026/27'),html.replace('2.91','291.00'),'<script>'+html+'</script>']){
  assert.throws(()=>j.apply(j.p,[bad]));
  assert.deepEqual(j.p,before);
 }
 j.apply(j.p,[html]);
 assert.equal(j.p.plans[0].unitRate,2.91);
 assert.equal(j.p.reviewBy,'2028-06-30');
});
