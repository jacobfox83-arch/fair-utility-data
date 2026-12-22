import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isDeepStrictEqual} from 'node:util';

export const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
// Leave time for validation and publication even during an upstream outage.
// A single host has one worker. Unread records still pass through inherit().
export function requestWindow(now=Date.now){
 const end=now()+15*60*1000;
 return ()=>{
  if(now()>=end)throw Error('Supplier request budget exhausted');
 };
}
const plus=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
// An unavailable source can be retried briefly. Treat a changed or unreadable
// tariff as an immediate problem. Nothing here advances an app review date.
export function sourceFailure(job,prior,err){
 const rate=job.p.detailedRates??job.p,day=job.day;
 const lastRead=prior?.lastRead??rate.checkedAt;
 const recent=typeof lastRead==='string'&&lastRead<=day&&lastRead>=plus(day,-7);
 const transient=err.name==='TimeoutError'||err.message==='fetch failed'||
   /^(HTTP (403|408|429|5\d\d)|Source requests human verification)$/.test(err.message);
 const retry=!!(transient&&recent&&rate.checkedAt<=day&&rate.reviewBy>plus(day,14));
 return {state:retry?'retry':'review',lastRead,attempt:day,
   reason:transient?err.message:'Source or tariff validation failed'};
}
export function replaceRecord(target,next) {
 const copy=structuredClone(next);
 for(const key of Object.keys(target))delete target[key];
 Object.assign(target,copy);
}

export function inherit(job,live,oldState,state){
 const {code,service,p}=job;
 const id=job.sampleRegion?'NZ/sample/'+job.sampleRegion:[code,service,p.name].join('/');
 const where=job.sampleRegion?'extras':'sources';
 assert(!Object.hasOwn(state[where],id),'Duplicate updater for '+id);
 const initial=digest(p);
 state[where][id]=initial;
 const previous=job.sampleRegion?live.comparisonExtras?.samples?.[job.sampleRegion]:
    live.providers[code][service].find(x=>x.name===p.name);
 const reused=previous&&oldState?.[where]?.[id]===initial;
 if(reused) replaceRecord(p,previous);
 return {id,reused};
}

// A promotion runs alongside regular offers only during its verified dates.
// Check the eight standard offers as one set. Never extend the promo window.
export function updateTelecom(job,copy,values){
 if(job.code!=='NZ'||job.service!=='mobile'||copy.name!=='2degrees'||!copy.nextRates)
   return job.apply(copy,values);
 const {day}=job;
 const [next]=copy.nextRates;
 assert.equal(copy.nextRates.length,1);
 assert.equal(copy.reviewBy,'2027-01-10');
 assert.equal(next.startsAt,'2027-01-11');
 assert.equal(next.plans.length,8);
 const normal={...structuredClone(copy),...structuredClone(next)};
 delete normal.nextRates;
 delete normal.startsAt;
 job.apply(normal,values);
 assert.equal(normal.plans.length,8);
 if(day>=next.startsAt){
  // Keep the dated schedule so phones still in the previous time zone
  // can finish the promotion, and so the normal offer can be renewed.
  Object.assign(next,{plans:normal.plans,reviewBy:normal.reviewBy});
  if(normal.checkedAt!==next.checkedAt){
    // nextRates requires checkedAt <= startsAt. Promote the verified rate
    // once a new check takes place after the original transition.
    if(normal.checkedAt>next.startsAt)replaceRecord(copy,normal);
    else next.checkedAt=normal.checkedAt;
  }
  return;
 }
 if(!isDeepStrictEqual(normal.plans,next.plans)){
  const promo=copy.plans.find(p=>p.name==='$26 Monthly · Boxing Day');
  assert(promo);
  copy.plans=[...normal.plans];copy.plans.splice(4,0,promo);
  copy.checkedAt=day;next.checkedAt=day;next.plans=normal.plans;
 }
}

export function reconcileEia(records,evidence,day){
 assert.equal(evidence.year,2025);
 assert.equal(records.length,172);
 assert.equal(evidence.providers.length,records.length);
 const key=({service,name,id,state})=>JSON.stringify([service,name,id,state]);
 const verified=new Set(evidence.providers.map(key));
 // Allow the current annual dataset only until the following reporting season.
 assert(day<='2027-08-31','Check next EIA release before using another annual dataset');
 for(const {p,service} of records){
  assert.equal(p.eia.year,evidence.year);
  assert(verified.delete(key({service,name:p.name,id:p.eia.id,state:p.eia.state})),p.name+' is not verified');
  assert(p.plans[0].name.includes('2025 average')&&p.checkedAt<=day);
 }
 assert(!verified.size);
 let changed=0;
 for(const {p} of records)if(p.reviewBy<=plus(day,30)){
   p.checkedAt=day;p.reviewBy=[plus(day,90),'2027-08-31'].sort()[0];changed++;
 }
 return changed;
}
export async function verifyEia(records,day){
 const python=process.platform==='win32'?'python':'python3';
 const {stdout}=await promisify(execFile)(python,['scripts/eia.py','fair-data-v2.json'],
  {timeout:240000,windowsHide:true,maxBuffer:200000});
 return reconcileEia(records,JSON.parse(stdout),day);
}

export async function eiaTables(group){
 assert(['electricity','gas'].includes(group.utility));
 const python=process.platform==='win32'?'python':'python3';
 const {stdout}=await promisify(execFile)(python,['scripts/eia.py','--references',group.utility],
   {timeout:100000,windowsHide:true,maxBuffer:6000000});
 const {urls,tables}=JSON.parse(stdout);
 assert.deepEqual(urls,group.urls);
 assert(tables.length===urls.length&&tables.every(t=>typeof t==='string'&&t.length));
 return tables;
}

export async function readDeployment(read,retry){
 let error;
 for(let n=0;n<4;n++){
  try{
   const [feed,state]=await Promise.all(['fair-data-v2.json','rate-state.json'].map(path=>read(path)));
   assert.equal(feed.schemaVersion,2);
   assert(Number.isFinite(Date.parse(feed.updatedAt))&&Date.parse(feed.updatedAt)<=Date.now()+86400000);
   assert.equal(state.output,digest(feed),'Pages is still rolling out');
   return {live:feed,oldState:state};
  }catch(e){error=e;if(n<3)await retry(2000*2**n);}
 }
 throw error;
}
