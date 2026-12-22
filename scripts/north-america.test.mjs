import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {northAmericaJobs} from './north-america.mjs';
const data=()=>JSON.parse(fs.readFileSync(new URL('../fair-data-v2.json',import.meta.url)));
const days={US:'2026-12-22',CA:'2026-12-23'};
const fresh=job=>({...structuredClone(job.p),checkedAt:'2026-12-21',reviewBy:job.day});
const job=name=>northAmericaJobs(data(),days).find(j=>j.p.name===name);

test('North America accepts only reviewed URLs and complete named tariffs',()=>{
 const d=data(),jobs=northAmericaJobs(d,days);
 assert.equal(jobs.length,8);
 assert.equal(new Set(jobs.map(j=>j.urls[0])).size,8);
 for(const j of jobs){
   assert.equal(j.day,days[j.code]);
   assert.deepEqual(j.urls,[j.p.source]);
   assert(j.html);
   const p=fresh(j),prior=structuredClone(p);
   assert.throws(()=>j.apply(p,['<h1>$25 per month</h1>']));
   assert.deepEqual(prior,p);
 }
 jobs[0].p.source='https://example.org/';
 assert.throws(()=>northAmericaJobs(d,days));
});
test('Visible uses all regular FCC rates and rejects contradictory or introductory prices',()=>{
 const j=job('Visible'),p=fresh(j);
 const rows=['Visible','Visible+','Visible+ Pro'].map((n,i)=>
   'Visible '+n+' Plan Mobile Broadband Consumer Disclosure Monthly Price $'+[26,35,45][i]+' This Monthly Price is not an introductory rate. This Monthly Price does not require a contract.');
 const source='Today only $10/mo '+rows.join(' ');
 assert.throws(()=>j.apply(p,[source.replace('is not','is')]));
 assert.throws(()=>j.apply(p,[source.replace('$26','$56')]));
 assert.throws(()=>j.apply(p,[source+' '+rows[1].replace('$35','$36')]));
 assert.throws(()=>j.apply(p,[source.replace('Visible+ Pro','Other')]));
 assert.deepEqual(p,fresh(j));
 j.apply(p,[source]);
 assert.deepEqual(p.plans.map(v=>v.monthlyPrice),[26,35,45]);
 assert.equal(p.checkedAt,days.US);assert.equal(p.reviewBy,'2027-01-21');
});
test('T-Mobile compares single-line FCC pricing with the AutoPay offer',()=>{
 const j=job('T-Mobile'),p=fresh(j);
 const text=p.plans.map(({name,monthlyPrice:m})=>name+' $'+(m-5)+'/mo. for 1 line with AutoPay $'+m+' for the first month + taxes Mobile Broadband Consumer Disclosure T-Mobile '+name+' Monthly Price 1 line $'+m+' 2 lines $80 3 lines $110 4 lines $140 5 lines $170 This monthly price is not an introductory rate').join(' ');
 assert.throws(()=>j.apply(p,[text.replace('1 line $45','1 line $48')]));
 assert.throws(()=>j.apply(p,[text.replace('1 line with AutoPay','2 lines with AutoPay')]));
 j.apply(p,[text]);assert.equal(p.checkedAt,days.US);
});
test('chatr requires exact bonus data, monthly billing and all four bands',()=>{
 const j=job('chatr'),p=fresh(j);
 const text=[[25,5,1],[30,15,5],[35,30,5],[40,50,10]].map(([rate,gb,bonus])=>
   '$ '+rate+' .00 /mo. '+gb+' GB Includes: '+bonus+' GB Auto-pay bonus Unlimited Canada-wide talk Unlimited Canada, US and international text Voicemail').join(' ');
 assert.throws(()=>j.apply(p,[text.replace('1 GB','2 GB')]));
 assert.throws(()=>j.apply(p,[text.replace('/mo.','/6 mo.')]));
 j.apply(p,[text]);assert.equal(p.checkedAt,days.CA);
});
test('live North American telecom offers',{skip:process.env.FAIR_LIVE_TELECOM!=='1'},async()=>{
 await Promise.all(northAmericaJobs(data(),days).map(async j=>{
   const p=fresh(j);
   const response=await fetch(j.urls[0],{headers:{accept:'text/html'},signal:AbortSignal.timeout(15000)});
   assert(response.ok,j.p.name);assert.equal(new URL(response.url).host,new URL(j.urls[0]).host);
   j.apply(p,[await response.text()]);assert.equal(p.checkedAt,j.day);
 }));
});
