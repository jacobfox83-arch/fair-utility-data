import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {sourceJobs,approvedChanges,validateTransition} from './publish-rates.mjs';

const root='https://jacobfox83-arch.github.io/fair-utility-data/';
const feed='fair-data-v2.json';
const local=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const base=local(feed);
const d=structuredClone(base);
const api=process.argv.includes('--refresh');
const now=new Date();
const dayIn=timeZone=>new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now);
const today=dayIn('Pacific/Auckland');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const results=[], issues=[];
const directory='site';
fs.mkdirSync(directory,{recursive:true});
const write=(file,obj)=>fs.writeFileSync(directory+'/'+file,JSON.stringify(obj,null,2)+'\n');
const read=async(url,headers={},html=false)=>{
 const res=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{accept:html?'text/html':'application/json',...headers},redirect:html?'follow':'error'});
 assert.equal(new URL(url).host,new URL(res.url).host);
 if(!res.ok)throw Error('HTTP '+res.status);
 const text=await res.text();assert(text.length<6000000,'response size');
 return html?text:JSON.parse(text);
};
const get=path=>read(root+path+'?fair_refresh='+Date.now());
const live=await get(feed);
fs.writeFileSync('prior-deployment.json',JSON.stringify(live));
assert.equal(live.schemaVersion,2);
assert(Number.isFinite(Date.parse(live.updatedAt))&&Date.parse(live.updatedAt)<=Date.now()+86400000);
const oldState=live.updatedAt==='2026-12-22T20:29:37.911Z'||process.argv.includes('--bootstrap')?null:await get('rate-state.json');
if(oldState)assert.equal(oldState.output,digest(live),'Wait for Pages to finish serving the previous deployment');
const changes=approvedChanges(d,local('scripts/approved-rates.json'),dayIn('America/Toronto'));
results.push(...changes.map(n=>n+' scheduled rate'));
const state={input:digest(base),sources:{}};
const queue=sourceJobs(d,dayIn('Australia/Sydney'),dayIn('Europe/London'),{
 'FortisBC Energy':dayIn('America/Vancouver'),'Liberty New Brunswick':dayIn('America/Moncton')},today);
assert(queue.length>=136);
const total=queue.length;
let verified=0,retained=0;
async function update(job){
 const {code,service,p,day}=job;
 const id=[code,service,p.name].join('/');
 const initial=digest(p);
 state.sources[id]=initial;
 const prev=live.providers[code][service].find(x=>x.name===p.name);
 // Only reuse an earlier result while the exact source listing in main is unchanged.
 if(oldState?.sources?.[id]===initial&&prev){
   Object.assign(p,structuredClone(prev));retained++;
 }
 if(!api)return;
 const copy=structuredClone(p);
 try{
  const data=[];
  for(const url of job.urls){
    let v;
    for(let n=0;n<2;n++){
      try{v=await read(url,code==='AU'?{'x-v':'3'}:{},job.html);break;}
      catch(e){if(n)throw e;await delay(1500);}
    }
    data.push(v);
  }
  job.apply(copy,data);
  if(!isDeepStrictEqual(copy,p)){
   Object.assign(p,copy);
   results.push(id+' as of '+day);
  }
  verified++;
 }catch(e){
  const warning=id+' — '+e.message.split('\n')[0].slice(0,100);
  console.warn('::warning::'+warning);
  issues.push(warning);
 }
 await delay(1000);
}
for(const j of queue)await update(j);
validateTransition(base,d);
const same=isDeepStrictEqual({...d,updatedAt:live.updatedAt},live);
if(same)d.updatedAt=live.updatedAt;
else if(!isDeepStrictEqual(d,base)||Date.parse(base.updatedAt)<=Date.parse(live.updatedAt)){
 d.updatedAt=new Date(Math.max(Date.now(),Date.parse(live.updatedAt)+1)).toISOString();
}
assert(Date.parse(d.updatedAt)>=Date.parse(live.updatedAt));
state.output=digest(d);
write(feed,d);write('rate-state.json',state);
// All other public assets remain byte-for-byte as committed.
for(const file of ['privacy-policy.html','app-ads.txt','sponsor.json','fair-data.json'])fs.copyFileSync(file,directory+'/'+file);
const summary=['### FAIR price publication · '+today,
 api?verified+'/'+total+' supplier records verified.':retained+' previous API results preserved.',
 'Feed '+d.updatedAt, ...results.map(x=>'- Updated '+x),...issues.map(x=>'- Needs review '+x)].join('\n')+'\n';
console.log(summary);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'issues='+issues.length+'\n');
