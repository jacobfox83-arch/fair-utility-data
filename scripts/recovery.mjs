import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const repo='jacobfox83-arch/fair-utility-data';
const shaPattern=/^[a-f0-9]{40}$/;
const isDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const isDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&
 Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;

// Coverage is evaluated again by the normal gate. Here also check each
// country's date, so a recovery cannot hide prices across a date boundary.
function retainCurrent(live,candidate,now){
 const zones={NZ:'Pacific/Auckland',AU:'Australia/Sydney',UK:'Europe/London',
  US:'America/New_York',CA:'America/Toronto'};
 for(const [code,services] of Object.entries(live.providers)){
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:zones[code]}).format(now);
  const active=r=>r&&r.checkedAt<=day&&(!r.startsAt||r.startsAt<=day)&&day<=r.reviewBy;
  const priced=p=>{
   const r=p.detailedRates??p.nextRates?.find(active)??p;
   return active(r)&&!r.plans[0].quoteOnly?r.plans.length:0;
  };
  for(const [type,list] of Object.entries(services)){
   const byName=new Map(candidate.providers[code][type].map(p=>[p.name,p]));
   for(const row of list){
    const next=byName.get(row.name);
    assert(next&&priced(next)>=priced(row),'Archive loses current '+code+' '+type+' '+row.name);
   }
  }
  for(const r of live.benchmarks.filter(x=>x.country===code&&active(x))){
   assert(r.regions.every(region=>candidate.benchmarks.some(x=>x.country===code&&
     x.utility===r.utility&&x.regions.includes(region)&&active(x))),'Archive loses a current reference');
  }
 }
}

async function getJson(url){
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(18000),
  headers:{Accept:'application/json','User-Agent':'FAIR-public-price-recovery'}});
 assert(response.ok,'Public price history HTTP '+response.status);
 const body=await response.text();
 assert(body.length>0&&body.length<6000000,'Unexpected price history file size');
 return JSON.parse(body);
}

function verifyPair(feed,state,validate,now){
 assert.equal(feed.schemaVersion,2,'Expected a schema v2 directory');
 const result=validate(feed);
 assert(result.valid,'Incompatible with FAIR 1.0.10: '+result.errors.slice(0,2).join(', '));
 assert(Date.parse(feed.updatedAt)<=now,'Future price history timestamp');
 assert(state&&isDigest(state.input)&&state.output===digest(feed),'Invalid price history digest');
 for(const field of ['sources','extras']){
  const values=field==='sources'?state[field]:state[field]??{};
  assert(values&&typeof values==='object'&&!Array.isArray(values)&&
   Object.values(values).every(isDigest),'Invalid source fingerprints');
 }
 assert(Object.keys(state.sources).length>0);
}

async function archived(sha,read){
 const comparison=await read('https://api.github.com/repos/'+repo+'/compare/'+sha+'...price-history?per_page=1');
 assert(['ahead','identical'].includes(comparison.status)&&comparison.base_commit?.sha===sha&&
  comparison.merge_base_commit?.sha===sha,'Commit is not on the price-history branch');
 const prefix='https://raw.githubusercontent.com/'+repo+'/'+sha+'/';
 const [record,state,feed]=await Promise.all(['verification.json','rate-state.json','fair-data-v2.json'].map(f=>read(prefix+f)));
 assert(record.input===state.input&&record.output===state.output&&record.feedUpdatedAt===feed.updatedAt,
   'Archive verification record does not match');
 assert.equal(record.regions,Object.values(feed.countries).reduce((n,c)=>n+c.regions.length,0));
 assert.equal(record.monitoredListings,Object.keys(state.sources).length);
 const run='https://github.com/'+repo+'/actions/runs/';
 assert(record.verificationRun.startsWith(run)&&/^\d+$/.test(record.verificationRun.slice(run.length))&&
   (!state.publication||run+state.publication===record.verificationRun),'Invalid archive verification run');
 return {feed,state,record};
}

// Returning null means ordinary publication. A hold always reuses the live
// recovered directory, so pushes to sponsor or policy files still work.
export async function recoveryPlan({base,live,oldState,validateContentData,validateTransition,
 env=process.env,now=Date.now(),read=getJson}){
 const recover=env.FAIR_RECOVER_SHA||'',resume=env.FAIR_RESUME_SHA||'',held=oldState?.recovery;
 if(!recover&&!resume&&!held)return null;
 if(recover||resume){
  assert(env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF==='refs/heads/main'&&
    env.GITHUB_REPOSITORY===repo,'Price recovery requires manual dispatch on main');
  assert(!(recover&&resume)&&shaPattern.test(recover||resume),'Specify one full lowercase price-history commit SHA');
 }
 assert(/^\d+$/.test(env.GITHUB_RUN_ID),'Missing publication ID');
 verifyPair(live,oldState,validateContentData,now);
 assert(validateContentData(base).valid&&Date.parse(base.updatedAt)<=now,'Invalid editable feed');
 const input=digest(base);
 if(held){
  assert(shaPattern.test(held.sha)&&isDigest(held.archivedOutput)&&held.restoredOutput===oldState.output&&
    held.restoredAt===live.updatedAt,'Damaged recovery hold');
 }
 if(resume){
  assert(held&&held.sha===resume,'Resume must acknowledge the active recovery commit');
  return null;
 }
 assert.equal(input,oldState.input,'Reviewed input differs from current deployment');
 validateTransition(base,live);
 let feed,state;
 if(recover){
  const snapshot=await archived(recover,read);
  verifyPair(snapshot.feed,snapshot.state,validateContentData,now);
  const {observed}=snapshot.record;
  const today=new Date(now).toISOString().slice(0,10);
  assert(isDate(observed)&&observed<=today&&snapshot.feed.updatedAt.slice(0,10)<=observed,
    'Incorrect archive observation date');
  validateTransition(base,snapshot.feed);
  assert.equal(snapshot.state.input,input,'Snapshot uses different reviewed source data');
  retainCurrent(live,snapshot.feed,now);
  const stamp=Math.max(now,Date.parse(live.updatedAt)+1,Date.parse(base.updatedAt)+1,Date.parse(snapshot.feed.updatedAt)+1);
  feed={...snapshot.feed,updatedAt:new Date(stamp).toISOString()};
  state={...snapshot.state,output:digest(feed),recovery:{sha:recover,
   archivedOutput:snapshot.state.output,restoredOutput:digest(feed),restoredAt:feed.updatedAt}};
 }else{
  feed=structuredClone(live);
  state=structuredClone(oldState);
 }
 assert(validateContentData(feed).valid,'Recovery incompatible with installed app');
 state.publication=env.GITHUB_RUN_ID;
 state.additional={...state.additional,'FAIR/price recovery':{state:'review',lastRead:null,
  attempt:state.recovery.restoredAt.slice(0,10),reason:'Supplier automation paused. Resume with '+state.recovery.sha}};
 delete state.maintenance; // The normal --built --gate --monitor check regenerates it.
 return {feed,state};
}
