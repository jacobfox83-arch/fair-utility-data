import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {telecomJobs} from './telecom.mjs';

const data=()=>JSON.parse(fs.readFileSync(new URL('../fair-data-v2.json',import.meta.url)));
const days={AU:'2026-12-24',NZ:'2026-12-25'};
function normal(job){
 const p=structuredClone(job.p);
 if(p.name==='2degrees'){
   p.plans=p.plans.filter(plan=>!plan.name.startsWith('$26 '));
   delete p.nextRates;
 }
 p.checkedAt='2026-12-21';p.reviewBy=job.day;
 return p;
}
function fixture(name){
 const job=telecomJobs(data(),days).find(j=>j.p.name===name);
 const target=normal(job);
 return {target,apply:html=>job.apply(target,[html])};
}
test('only reviewed sources, no partial updates or duplicate jobs',()=>{
 const d=data(),jobs=telecomJobs(d,days);
 assert.equal(jobs.length,10);
 assert.equal(new Set(jobs.map(j=>j.urls[0])).size,10);
 for(const j of jobs){
   assert.equal(j.day,days[j.code]);
   assert.deepEqual(j.urls,[j.p.source]);
   assert(j.html);
   const p=normal(j),before=structuredClone(p);
   assert.throws(()=>j.apply(p,['<script>ad</script>Available from $40 per month']));
   assert.deepEqual(before,p);
 }
 jobs[0].p.source='https://example.org/';
 assert.throws(()=>telecomJobs(d,days));
});
test('2degrees matches eight named SIM plans separately from Boxing Day',()=>{
 const {target,apply}=fixture('2degrees');
 const page='$85 Unlimited plan '+[8,15,20,25,26,35,45,60,85].map(n=>
   'add the $'+n+' Monthly Plan onto this SIM. add the $'+n+' Monthly Plan to your current SIM card').join(' ');
 assert.throws(()=>apply(page.replace('$35 Monthly','$35 Weekly')));
 apply(page);
 assert.equal(target.checkedAt,days.NZ);
 assert.deepEqual(target.plans.map(v=>v.monthlyPrice),[8,15,20,25,35,45,60,85]);
});
test('Skinny uses posted four-week monthly equivalents and verifies both Endless allowances',()=>{
 const {target,apply}=fixture('Skinny Mobile');
 const page=['250MB','1GB Rollover','2GB Rollover','3GB Rollover','4GB Rollover','Endless','Endless','Unlimited'].map((k,i)=>{
   const price=[8,13,17,22,28,40,50,75][i];
   return k+' Data $ '+price+' 4-week $'+(365*price/336).toFixed(2)+' average monthly price excluded. '+(i===5?10:40)+'GB NZ Data Endless NZ Data at reduced speeds';
 }).join(' ');
 assert.throws(()=>apply(page.replace('10GB NZ','15GB NZ')));
 assert.throws(()=>apply(page.replace('4-week','monthly')));
 assert.throws(()=>apply(page.replace('8.69','8.00')));
 apply(page);
 assert.equal(target.plans[4].name,'4 GB · $28/28 days');
 assert.equal(target.plans[4].monthlyPrice,30.42);
});
test('Superloop uses regular amount and rejects revised speeds or inconsistent promotional arithmetic',()=>{
 const {target,apply}=fixture('Superloop');
 const row='Ultra Lightspeed Plan Download 1000 Mbps Upload 100 Mbps $115 $85 /mth For the first 6 months then $115/mth. Save $180 over 6 months. Typical evening speed 860/85 Mbps';
 assert.throws(()=>apply(row.replace('860/85','780/85')));
 assert.throws(()=>apply(row.replace('$85','$84')));
 assert.throws(()=>apply(row+' '+row.replaceAll('$115','$114')));
 assert.throws(()=>apply(row.replaceAll('$115','$155').replace('$85','$125')));
 apply(row);assert.equal(target.plans[0].monthlyPrice,115);
 assert.equal(target.checkedAt,days.AU);
 assert.equal(target.reviewBy,'2027-01-23');
});
test('live telecom sources', {skip:process.env.FAIR_LIVE_TELECOM!=='1'}, async()=>{
 for(const j of telecomJobs(data(),days)){
   const p=normal(j);
   const res=await fetch(j.urls[0],{headers:{accept:'text/html',...(j.code==='AU'?{'x-v':'3'}:{})},signal:AbortSignal.timeout(15000)});
   assert.equal(new URL(res.url).host,new URL(j.urls[0]).host);
   assert(res.ok,j.p.name);
   j.apply(p,[await res.text()]);
   assert.equal(p.checkedAt,j.day);
 }
});
