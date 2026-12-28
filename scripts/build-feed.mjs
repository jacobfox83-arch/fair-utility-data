import fs from 'node:fs';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {sourceJobs,approvedChanges,validateTransition} from './publish-rates.mjs';
import {telecomJobs} from './telecom.mjs';
import {northAmericaJobs} from './north-america.mjs';
import {canadaJobs,canadaEnergyJobs,handleCanadaExamples} from './canada.mjs';
import {waterJobs} from './water.mjs';
import {usWaterJobs} from './us-water.mjs';
import {corroborate} from './secondary.mjs';
import {eonJobs} from './eon.mjs';
import {sampleJobs} from './nz-samples.mjs';
import {fixedGroups} from './uk-fixed.mjs';
import {usGroups} from './us-references.mjs';
import {stageAssets} from './public-files.mjs';
import {validateContentData} from './client-contract.mjs';
import {recoveryPlan} from './recovery.mjs';
import {digest,readDeployment,inherit,replaceRecord,updateTelecom,verifyEia,eiaTables,sourceFailure,requestWindow} from './refresh.mjs';

const root='https://jacobfox83-arch.github.io/fair-utility-data/';
const feed='fair-data-v2.json';
const local=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const base=local(feed);
const compatible=data=>{
 const check=validateContentData(data);
 assert(check.valid,'FAIR 1.0.10 compatibility: '+check.errors.join(', '));
};
compatible(base);
const d=structuredClone(base);
const api=process.argv.includes('--refresh');
const retryOnly=!api&&process.argv.includes('--retry');
const now=new Date();
const dayIn=timeZone=>new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now);
const today=dayIn('Pacific/Auckland');
const results=[], issues=[], retries=[];
const directory='site';
fs.mkdirSync(directory,{recursive:true});
const write=(file,obj)=>fs.writeFileSync(directory+'/'+file,JSON.stringify(obj,null,2)+'\n');
const read=async(url,headers={},html=false)=>{
 const res=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{accept:html?'text/html':'application/json',...headers},redirect:html?'follow':'error'});
 assert.equal(new URL(url).host,new URL(res.url).host,'Unexpected redirect to a different site');
 if(!res.ok)throw Error('HTTP '+res.status);
 const text=await res.text();assert(text.length<6000000,'response size');
 if(html&&/<title[^>]*>\s*(?:Just a moment\.{3}|Access Denied|Human Verification|Attention Required! \| Cloudflare)\s*<\/title>/i.test(text))
   throw Error('Source requests human verification');
 return html?text:JSON.parse(text);
};
const get=path=>read(root+path+'?fair_refresh='+Date.now());
const {live,oldState}=await readDeployment(get,delay);
fs.writeFileSync('prior-deployment.json',JSON.stringify(live));
fs.writeFileSync('prior-state.json',JSON.stringify(oldState));
stageAssets(directory);
const candidate=await recoveryPlan({base,live,oldState,validateContentData,validateTransition});
if(candidate){
 compatible(candidate.feed);
 write(feed,candidate.feed);
 write('rate-state.json',candidate.state);
 const note='FAIR price recovery hold at '+candidate.state.recovery.sha+'. Supplier updates are paused until manual resume. Review dates still apply.';
 console.warn('::warning::'+note);
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,note+'\n');
}else{
const changes=approvedChanges(d,local('scripts/approved-rates.json'),dayIn('America/Toronto'));
results.push(...changes.map(n=>n+' scheduled rate'));
const state={input:digest(base),sources:{},extras:{},checks:{},additional:{},
 lastRefresh:api?now.toISOString():oldState.lastRefresh??null,
 publication:process.env.GITHUB_RUN_ID??'local'};
const queue=sourceJobs(d,dayIn('Australia/Sydney'),dayIn('Europe/London'),{
 'FortisBC Energy':dayIn('America/Vancouver'),'Liberty New Brunswick':dayIn('America/Moncton')},today);
handleCanadaExamples(queue);
queue.push(...canadaJobs(d,dayIn('America/Toronto')));
queue.push(...canadaEnergyJobs(d,dayIn));
queue.push(...telecomJobs(d,{AU:dayIn('Australia/Sydney'),NZ:today}));
queue.push(...northAmericaJobs(d,{US:dayIn('America/New_York'),CA:dayIn('America/Toronto')}));
queue.push(...waterJobs(d,{UK:dayIn('Europe/London'),NZ:today}));
queue.push(...usWaterJobs(d,dayIn));
queue.push(...eonJobs(d,dayIn('Europe/London')),...sampleJobs(d,today));
for(const g of fixedGroups(d,dayIn('Europe/London'))){
 queue.push({day:g.day,urls:[g.url],html:true,members:g.records,apply:(copies,[html])=>g.apply(copies,html)});
}
const total=queue.reduce((n,j)=>n+(j.sampleRegion?0:j.members?.length??1),0);
assert(total>=225);
const checkBudget=requestWindow();
let verified=0,retained=0;
async function update(job){
 const {day}=job;
 const checks=job.sampleRegion?state.additional:state.checks;
 const members=(job.members??[job]).map(m=>{
   const {id,reused}=inherit(m,live,oldState,state);
   if(reused)retained++;
   const prior=reused?(job.sampleRegion?oldState.additional:oldState.checks)?.[id]:undefined;
   if(prior)checks[id]=prior;
   return {id,prior,p:m.p,copy:structuredClone(m.p)};
 });
 // Verify new and edited monitored records on publication, as well as prior failures.
 if(!api&&!(retryOnly&&members.some(m=>m.prior?.state!=='verified')))return;
 try{
  const data=[];
  for(const url of job.urls){
    let v;
    for(let n=0;n<2;n++){
      checkBudget();
      try{v=await read(url,job.p?.aer?{'x-v':'3'}:{},job.html);break;}
      catch(e){if(n)throw e;await delay(1500);}
    }
    data.push(v);
  }
  if(job.members)job.apply(members.map(m=>m.copy),data);
  else if(job.service==='internet'||job.service==='mobile')updateTelecom(job,members[0].copy,data);
  else job.apply(members[0].copy,data);
  for(const {id,p,copy} of members){
   if(!isDeepStrictEqual(copy,p)){
    replaceRecord(p,copy);
    results.push(id+' as of '+day);
   }
   checks[id]={state:'verified',lastRead:day};
   if(!job.sampleRegion)verified++;
  }
 }catch(e){
  for(const {id,prior,p} of members){
   // An independent public document can confirm an unchanged amount. It
   // cannot override a conflict or change any rate or its review date.
   const confirmed=await corroborate(id,p,day,e,checkBudget);
   if(confirmed){
    checks[id]={state:'verified',lastRead:day,secondary:confirmed,primaryIssue:e.message.slice(0,100)};
    verified++;
    results.push(id+' matched the independent rate document '+confirmed+' (primary check unavailable)');
    continue;
   }
   const check=checks[id]=sourceFailure({day,p},prior,e);
   const warning=id+' — '+e.message.split('\n')[0].slice(0,100)+' (last verified '+check.lastRead+')';
   console.warn('::warning::'+warning);
   (check.state==='retry'?retries:issues).push(warning);
  }
  if(e.message==='Supplier request budget exhausted')return;
 }
 await delay(1000);
}
const eia=['electricity','gas'].flatMap(service=>d.providers.US[service].filter(p=>p.eia)
 .map(p=>({p,service,code:'US'})));
assert.equal(eia.length,172);
for(const entry of eia){
 const prev=structuredClone(entry.p);
 if(inherit(entry,live,oldState,state).reused){
  const {checkedAt,reviewBy}=entry.p;
  assert.deepEqual(entry.p,{...prev,checkedAt,reviewBy},'EIA example changed outside the reviewed baseline');
  retained++;
 }
}
const usDay=dayIn('America/New_York');
const annualKey='US/energy/2025 EIA household averages';
const previousAnnual=oldState.additional?.[annualKey];
if(previousAnnual)state.additional[annualKey]=previousAnnual;
const checkAnnual=(retryOnly&&previousAnnual?.state==='review')||api&&(process.env.GITHUB_EVENT_NAME!=='schedule'||previousAnnual?.state!=='verified'||
 previousAnnual.lastRead.slice(0,7)!==usDay.slice(0,7)||
 eia.some(({p})=>Date.parse(p.reviewBy)-Date.parse(usDay)<28*86400000));
const annual=async()=>{
 if(!checkAnnual)return;
 try{
  const count=await verifyEia(eia,usDay);
  state.additional[annualKey]={state:'verified',lastRead:usDay};
  results.push('Checked '+eia.length+' historical US electricity and gas examples against EIA. Renewed '+count+'.');
 }catch(e){
  state.additional[annualKey]={state:'review',lastRead:previousAnnual?.lastRead??null,attempt:usDay,reason:'EIA annual check incomplete'};
  const warning='US EIA check failed. Kept previous dates. '+e.message.split('\n').slice(0,2).join(' ').slice(0,180);
  issues.push(warning);console.warn('::warning::'+warning);
 }
};
async function refreshReferences(){
 for(const group of usGroups(d,usDay)){
  const id='US/reference/'+group.utility,hash=digest(group.records);
  state.extras[id]=hash;
  if(oldState.extras?.[id]===hash){
   const previous=live.benchmarks.filter(b=>b.country==='US'&&b.utility===group.utility);
   assert.equal(previous.length,group.records.length);
   group.records.forEach((r,i)=>replaceRecord(r,previous[i]));
   if(oldState.additional?.[id])state.additional[id]=oldState.additional[id];
  }
  const last=state.additional[id];
  if(!api&&!(retryOnly&&last?.state==='review'))continue;
  const frequency=group.utility==='electricity'?6:28;
  if(process.env.GITHUB_EVENT_NAME==='schedule'&&last?.state==='verified'&&
     Date.parse(usDay)-Date.parse(last.lastRead)<frequency*86400000&&
     group.records.every(r=>Date.parse(r.reviewBy)-Date.parse(usDay)>7*86400000))continue;
  try{
   const data=await eiaTables(group);
   const copies=structuredClone(group.records);
   group.parse(copies,usDay,...data);
   const count=copies.filter((b,i)=>!isDeepStrictEqual(b,group.records[i])).length;
   group.records.forEach((r,i)=>replaceRecord(r,copies[i]));
   state.additional[id]={state:'verified',lastRead:usDay};
   results.push('Verified 51 US '+group.utility+' references. Updated '+count+'.');
  }catch(e){
   state.additional[id]={state:'review',lastRead:last?.lastRead??null,attempt:usDay,reason:'EIA state table unavailable or inconsistent'};
   issues.push(id+' — '+e.message.split('\n')[0].slice(0,100));
  }
 }
}
// Different hosts can run concurrently. Rate-limit each source independently.
const byHost=new Map();
for(const job of queue){
 const host=new URL(job.urls[0]).hostname;
 if(!byHost.has(host))byHost.set(host,[]);
 byHost.get(host).push(job);
}
const groups=[...byHost.values()].sort((a,b)=>b.length-a.length);
async function worker(){while(groups.length)for(const job of groups.shift())await update(job);}
await Promise.all([annual().then(refreshReferences),worker(),worker(),worker(),worker()]);
if(retries.length>total*.05)issues.push('More than 5% of supplier checks are unavailable');
validateTransition(base,d);
const same=isDeepStrictEqual({...d,updatedAt:live.updatedAt},live);
if(same)d.updatedAt=live.updatedAt;
else if(!isDeepStrictEqual(d,base)||Date.parse(base.updatedAt)<=Date.parse(live.updatedAt)){
 d.updatedAt=new Date(Math.max(Date.now(),Date.parse(live.updatedAt)+1)).toISOString();
}
assert(Date.parse(d.updatedAt)>=Date.parse(live.updatedAt));
compatible(d);
state.output=digest(d);
write(feed,d);write('rate-state.json',state);
const summary=['### FAIR price publication · '+today,
 api?verified+'/'+total+' supplier records verified.':retained+' previous source results retained. '+verified+' supplier records recovered.',
 'Feed '+d.updatedAt, ...results.map(x=>'- '+x),...retries.map(x=>'- Retained dated prices, retry next run '+x),
 ...issues.map(x=>'- Needs review '+x)].join('\n')+'\n';
console.log(summary);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
}
