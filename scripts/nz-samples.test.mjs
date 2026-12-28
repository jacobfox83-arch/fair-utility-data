import {test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {sampleJobs,validateSamples} from './nz-samples.mjs';

const file=new URL('../fair-data-v2.json',import.meta.url);
const data=()=>JSON.parse(fs.readFileSync(file));
const day='2026-12-28';
const providers=['Meridian Energy','Mercury','Genesis Energy','Powershop','Contact Energy','Nova Energy','Electric Kiwi','2degrees','Slingshot','Pulse Energy'];
const slugs=['meridian','mercury','genesis','powershop','contact','nova-energy','electric-kiwi','2degrees','slingshot','pulse-energy'];
const shares=[2,1,1,4,1,1,1,1].map(n=>n/12);
const months=['December–January','February','March','April–July','August','September','October','November'];
function fixture() {
 const d=data(),job=sampleJobs(d,day).find(j=>j.sampleRegion==='Auckland');
 const sample=job.p;
 const body={success:true,network:{id:4032,name:'Vector (Auckland)'},segment:'home',tax_included:true,kva:null,consumption:6800,
 data:providers.map((name,i)=>{
   const row=sample.rows[name],seasonal=i===3;
   const levy=i===4||i===5?{name:'EA Levy',share:1,kwh:6800,rate:.002,total:13.6}:null;
   const variable=row.annual-730-(levy?.total??0);
   return {name:row.plan,provider:{name:i===1?'Mercury Energy':name,slug:slugs[i]},certified:'2026-12-01',
    meter:'Uncontrolled',user_type:i===6?null:'low',dynamic:false,tax_included:true,
    condition:name==='Slingshot'?'Sold only bundled with an eligible Slingshot broadband plan.':null,solar:null,
    benefit:i===6?'Not counted in this price: optional bonus':null,
    tariff:seasonal?'Monthly anytime':'Anytime',bands:seasonal?'tou':'anytime',total:row.annual,
    fixed:[{name:'Daily Charge',per_day:2,year:730}],levy,
    usage:(seasonal?shares:[1]).map((share,i)=>({name:seasonal?'kWh price '+months[i]:'kWh price',
      kwh:Math.round(6800*share),share,rate:variable/6800,total:variable*share}))};
 })};
 return {d,job,body,sample};
}
test('matches the exact flat tariff alongside a cheaper plan with the same name',()=>{
 const {d,job,body,sample}=fixture();
 const before=structuredClone(d.comparisonExtras);
 const actual=body.data[1];
 body.data.unshift({...actual,tariff:'Night Boost',bands:'tou',total:1499});
 job.apply(sample,[body]);assert.deepEqual(d.comparisonExtras,before);
 actual.fixed[0]={name:'Daily Charge',per_day:2.1,year:766.5};
 actual.total+=36.5;
 job.apply(sample,[body]);
 assert.equal(sample.rows.Mercury.annual,Math.round(actual.total));
 assert.equal(sample.reviewBy,'2027-01-27');
 validateSamples(before,d.comparisonExtras);
});
test('unverified components never change an area or extend its dates',()=>{
 const {job,body,sample}=fixture();
 sample.reviewBy=day;
 const copy=structuredClone(sample);
 for(const change of [
   b=>b.network.id++,b=>b.network.name='Vector (Northern / Waitemata)',b=>b.consumption++,
   b=>b.tax_included=false,b=>b.segment='business',b=>b.data.push({...b.data[0]}),
   b=>b.data.pop(),b=>b.data[3].usage.reverse(),b=>b.data[3].usage[0].kwh+=100,
   b=>b.data[2].certified='2026-01-01',b=>b.data[2].certified='2026-12-29',
   b=>b.data[8].condition=null,
   b=>b.data[5].total+=1,b=>b.data[0].provider.slug='other',b=>b.data[1].name+=' new',
   b=>b.data[5].levy=null,b=>b.data[4].condition='bundle',b=>b.data[4].meter='Controlled',
   b=>b.data[6].usage[0].rate*=1.1,b=>b.data[1].dynamic=true,
   b=>{b.data[0].fixed[0]={year:1825,per_day:5};b.data[0].total+=1095;}
 ]){
   const changed=structuredClone(body);change(changed);
   assert.throws(()=>job.apply(sample,[changed]));
   assert.deepEqual(sample,copy);
 }
 job.apply(sample,[body]);
 assert.equal(sample.checkedAt,day);
 assert.deepEqual(sample.rows,copy.rows);
});
test('locks sources, supplier names, plans, and every comparison outside the annual samples',()=>{
 const {d}=fixture(),before=d.comparisonExtras;
 validateSamples(before,before);
 for(const change of [v=>v.samples.Otago.kwh++,v=>v.samples.Auckland.rows.Mercury.plan='different',
    v=>v.samples.Auckland.source='https://example.org/',v=>v.samples.Auckland.rows.Mercury.annual=0,
    v=>v.samples.Auckland.reviewBy='2030-01-01',v=>v.offers.pop(),v=>v.gasReference=null]){
   const after=structuredClone(before);change(after);
   assert.throws(()=>validateSamples(before,after));
 }
});
test('live NZ household comparison sources',{skip:process.env.FAIR_LIVE_NZ!=='1'},async()=>{
 const d=data(),today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Pacific/Auckland'}).format(new Date());
 const jobs=sampleJobs(d,today);
 assert.equal(jobs.length,14);
 let count=0;
 for(const job of jobs){
   const r=await fetch(job.urls[0],{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
   assert(r.ok,job.sampleRegion+' HTTP '+r.status);
   const prior=structuredClone(job.p.rows);
   job.p.reviewBy=today;
   job.apply(job.p,[await r.json()]);
   assert.equal(job.p.checkedAt,today);
   for(const [name,row] of Object.entries(job.p.rows)){
     if(row.annual!==prior[name].annual)console.log(job.sampleRegion,name,prior[name].annual,'->',row.annual);
     count++;
   }
   await wait(450);
 }
 assert.equal(count,129);
});
