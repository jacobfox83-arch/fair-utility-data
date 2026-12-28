import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {canadaJobs,canadaEnergyJobs,handleCanadaExamples} from './canada.mjs';
import {sourceJobs} from './publish-rates.mjs';
import {validateContentData} from './client-contract.mjs';
import {sourceFailure} from './refresh.mjs';

const data=()=>JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
test('Alberta renews only fixed one-year supply offers after matching terms and known fees',()=>{
 const d=data(),jobs=canadaEnergyJobs(d,()=> '2027-01-11');
 const text='Fixed electricity Provided by Encor by EPCOR 7.29¢ per kWh* Choose 1-year fixed '+
   'Fixed natural gas Provided by Encor by EPCOR $3.59 per GJ* Choose 1-year fixed '+
   'Plus the daily administration fee of 32¢ per site.';
 for(const j of jobs.filter(j=>j.p.name.includes('EPCOR'))){
  const p=j.p,old=structuredClone(p);
  for(const broken of [text.replace('32¢','31¢'),text.replaceAll('1-year','2-year'),text+text,text.replace('7.29','9.99').replace('3.59','6.49')]){
   assert.throws(()=>j.apply(p,[broken]));assert.deepEqual(p,old);
  }
  j.apply(p,[text]);assert.equal(p.reviewBy,'2027-02-10');
  assert.equal(p.plans[0].unitRate,j.service==='gas'?3.59/25.5:7.29/100);
 }
});
test('Nova Scotia checks all components and the example total against the correct month',()=>{
 const j=canadaEnergyJobs(data(),()=> '2027-01-02').find(j=>j.p.name==='Eastward Energy');
 const text='Average Residential Rates as of January 1, 2027. Charge Type Monthly Rate Example Charge 1 (for 7GJ) '+
  'Fixed Delivery Charge per month $29.00 $29.00 Variable Charge per GJ $12.00 $84.00 '+
  'Commodity Charge per GJ $13.00 $91.00 Other Fees $2.40 $16.80 Total Monthly Charge 2 - $220.80 end';
 const orig=structuredClone(j.p);
 for(const bad of [text.replace('January','December'),text.replace('84.00','83.95'),text.replace('220.80','225.80')]){
  assert.throws(()=>j.apply(j.p,[bad]));assert.deepEqual(j.p,orig);
 }
 j.apply(j.p,[text]);assert.equal(j.p.plans[0].unitRate,27.4/25.5);
 assert.equal(j.p.reviewBy,'2027-02-15');assert.match(j.p.plans[0].name,/Jan 2027/);
});
const mobile=day=>{
 const d=data();
 const provider=d.providers.CA.mobile.find(p=>p.name==='Freedom Mobile');
 provider.regions=['Ontario','British Columbia','Alberta','Manitoba'];
 provider.checkedAt='2026-12-27';provider.reviewBy='2026-12-29';
 return canadaJobs(d,day)[0];
};
const byop='BOXING WEEK 2026 OFFERS ON NOW. Skip Navigation AB BC MB ON Find a Store '+
 'Bring your phone and save. $35/mo.<sup>3</sup> for 1 0 G B $40/mo. 3 for 70GB $45/mo. 3 for 125GB '+
 'Get plans to use coast-to-coast across Canada, and in the U.S.-Mexico, plus roaming in 120+ global destinations 8. '+
 'Prices include Digital Discount 3. Shop all plans. For students $15. Eligible to receive the $5/month Digital Discount '+
 'sign up for Auto Pay and redeem the Digital Discount promo code.';
test('Canada BYOP verifies a limited window and never applies TV, student or extra-line offers',()=>{
 const j=mobile('2026-12-30');
 j.apply(j.p,[byop]);
 assert.equal(j.p.reviewBy,'2026-12-31');
 assert.equal(j.p.checkedAt,'2026-12-30');
 assert.deepEqual(j.p.plans.map(x=>x.monthlyPrice),[35,40]);
});
test('Canada BYOP rejects changed terms, conflicting prices, subscription areas and old campaigns',()=>{
 const j=mobile('2026-12-28'),orig=structuredClone(j.p);
 const input=byop;
 for(const html of [input.replace('Auto Pay','Auto'),input.replace('1 0 G B','20GB'),input.replace('35/mo','15/mo'),
  input.replace('AB BC MB ON','AB QC ON'),input+input,input.replace('$5/month','$2/month')]){
  assert.throws(()=>j.apply(j.p,[html]));
  assert.deepEqual(j.p,orig);
 }
 const later=mobile('2027-01-01');
 assert.throws(()=>later.apply(later.p,[input]),/post-Boxing/);
});
test('Canadian gas defaults to December examples only until actual new rates are published',()=>{
 const d=data(),date='2027-01-02';
 const jobs=sourceJobs(d,date,date).filter(j=>j.code==='CA'&&j.service==='gas');
 assert.equal(jobs.length,2);
 handleCanadaExamples(jobs);
 for(const j of jobs){
  const p=j.p,bc=p.name==='FortisBC Energy',region=bc?'BC':'NB';
  p.nextRates??=[{startsAt:'2027-01-01',reviewBy:'2027-01-14',source:p.source,checkedAt:p.checkedAt,
   tagline:'Historical December example only.',plans:[{...p.plans[0],name:'Dec 2026 · '+region+' example'}]}];
  const orig=structuredClone(p);
  const fresh=bc?
   'Mainland and Vancouver Island (Effective January 1, 2027) Basic charge per day $0.4216 Delivery charge per GJ $8.5 Storage and transport charge per GJ $2.3 Cost of gas per GJ $1.7':
   'Effective January 1, 2027 , the Liberty Utility Gas (LUG) price is $10.00 per GJ. $11.00 x 1 GJ for the cost of distribution. Total cost for January 2027 is $21.00 per GJ for residential customers. Excludes monthly customer charge of $22.50.';
  assert.throws(()=>j.apply(p,[fresh.replaceAll('January','December').replaceAll('2027','2026')]));
  assert.deepEqual(p,orig);
  assert.equal(sourceFailure(j,null,new Error('HTTP 503')).state,'review');
  j.apply(p,[fresh]);assert(!p.nextRates);assert.equal(p.checkedAt,date);
  assert.equal(p.reviewBy,bc?'2027-03-31':'2027-01-31');
  assert.equal(p.plans[0].unitRate,(bc?12.5:21)/25.5);
 }
 const check=validateContentData(d);assert(check.valid,check.errors.join(', '));
});
