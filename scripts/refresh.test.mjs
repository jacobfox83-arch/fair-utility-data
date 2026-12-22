import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkpoint} from './price-history.mjs';
import {digest,readDeployment,inherit,replaceRecord,updateTelecom,reconcileEia} from './refresh.mjs';

const data=()=>JSON.parse(fs.readFileSync('fair-data-v2.json'));
const state=feed=>({input:digest(feed),output:digest(feed),sources:{}});
test('an inconsistent Pages rollout is retried and never mixed with an older state',async()=>{
 const feed=data(),meta=state(feed);
 let attempt=0;
 const result=await readDeployment(async key=>key==='rate-state.json'?(attempt?meta:{output:'different'}):feed,async()=>attempt++);
 assert.equal(result.live,feed);assert.equal(attempt,1);
 await assert.rejects(readDeployment(async()=>{throw Error('offline');},async()=>{}));
});
test('a removed future rate stays removed when the next build starts from main',()=>{
 const d=data(),live=structuredClone(d),oldState=state(d);
 const p=d.providers.UK.gas.find(r=>r.name.startsWith('Octopus Energy · '));
 const id='UK/gas/'+p.name;
 oldState.sources[id]=digest(p);
 const newer=live.providers.UK.gas.find(r=>r.name===p.name);
 delete newer.nextRates;
 const job={code:'UK',service:'gas',p};
 assert(inherit(job,live,oldState,state(d)).reused);
 assert(!('nextRates' in p));
 replaceRecord(p,{...p,tagline:'User correction'});
 assert(!inherit(job,live,oldState,state(d)).reused);
 assert.equal(p.tagline,'User correction');
});
test('holiday plan expires without breaking recurring price updates before or after it',()=>{
 const p=data().providers.NZ.mobile.find(p=>p.name==='2degrees');
 if(!p.nextRates?.some(r=>r.startsAt==='2027-01-11')){
   assert(!p.plans.some(v=>v.name==='$26 Monthly · Boxing Day'));return;
 }
 const job={code:'NZ',service:'mobile',apply(copy){
   assert.equal(copy.plans.length,8);
   assert(!copy.nextRates);
   copy.checkedAt=job.day;copy.reviewBy='2027-08-01';
 }};
 job.day='2027-01-09';updateTelecom(job,p,[]);
 assert.equal(p.reviewBy,'2027-01-10');
 assert.equal(p.plans.length,9);assert.equal(p.nextRates[0].plans.length,8);
 job.day='2027-06-23';updateTelecom(job,p,[]);
 assert.equal(p.plans.length,8);assert.equal(p.reviewBy,'2027-08-01');
 assert(!p.nextRates);
});
test('US annual source checks reconcile all identities or leave all review dates alone',()=>{
 const d=data(),rows=['electricity','gas'].flatMap(service=>d.providers.US[service].filter(p=>p.eia).map(p=>({p,service})));
 const providers=rows.map(({service,p})=>({service,name:p.name,id:p.eia.id,state:p.eia.state}));
 const baseline=structuredClone(rows);
 const bad=structuredClone(providers);bad.at(-1).id='wrong';
 assert.throws(()=>reconcileEia(rows,{year:2025,providers:bad},'2027-03-01'));
 assert.deepEqual(rows,baseline);
 for(const day of ['2027-03-01','2027-05-15'])reconcileEia(rows,{year:2025,providers},day);
 rows.forEach(({p},i)=>{
  assert(p.reviewBy>'2027-06-23');
  assert.deepEqual(p.plans,baseline[i].p.plans);
 });
 assert.throws(()=>reconcileEia(rows,{year:2025,providers},'2027-09-01'));
});
test('history takes monthly and changed snapshots and rejects stale or inconsistent data',()=>{
 const d=data(),m=state(d);
 const first=checkpoint(d,m,d,null,'2026-12-22','run');
 assert.equal(first.regions,100);
 assert.equal(checkpoint(d,m,d,first,'2026-12-25','run'),null);
 assert(checkpoint(d,m,d,first,'2027-01-01','run'));
 const updated={...d,updatedAt:'2027-01-02T00:00:00Z'};
 assert.throws(()=>checkpoint(updated,m,d,first,'2027-01-02','run'));
 assert.throws(()=>checkpoint(d,m,d,{...first,feedUpdatedAt:updated.updatedAt},'2027-01-03','run'));
});
