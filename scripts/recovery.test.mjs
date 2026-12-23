import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {recoveryPlan} from './recovery.mjs';

const sha='a'.repeat(40),repo='jacobfox83-arch/fair-utility-data';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function fixture(){
 const row={name:'Supplier',checkedAt:'2026-12-01',reviewBy:'2027-01-31',plans:[{unitRate:.3}]};
 const base={schemaVersion:2,updatedAt:'2026-12-01T00:00:00.000Z',
   countries:{UK:{regions:['London']}},providers:{UK:{gas:[row]}},benchmarks:[]};
 const feeds=structuredClone(base);
 const state={input:hash(base),output:hash(feeds),sources:{a:hash(row)},publication:'42'};
 const verification={feedUpdatedAt:feeds.updatedAt,observed:'2026-12-11',
   input:state.input,output:state.output,regions:1,monitoredListings:1,
   verificationRun:'https://github.com/'+repo+'/actions/runs/42'};
 const files={'fair-data-v2.json':feeds,'rate-state.json':state,'verification.json':verification};
 const metadata={status:'ahead',base_commit:{sha},merge_base_commit:{sha}};
 let reads=0;
 const read=async url=>{
  reads++;
  if(url==='https://api.github.com/repos/'+repo+'/compare/'+sha+'...price-history?per_page=1')return metadata;
  assert(url.startsWith('https://raw.githubusercontent.com/'+repo+'/'+sha+'/'));
  const item=files[url.split('/').at(-1)];
  assert(item);
  return structuredClone(item);
 };
 const live=structuredClone(base);
 live.providers.UK.gas[0].plans[0].unitRate=.32;
 live.updatedAt='2026-12-21T12:01:02.003Z';
 const oldState={...state,output:hash(live)};
 const env={GITHUB_REPOSITORY:repo,GITHUB_RUN_ID:'54',GITHUB_REF:'refs/heads/main',
   GITHUB_EVENT_NAME:'workflow_dispatch',FAIR_RECOVER_SHA:sha};
 const opts={base,live,oldState,read,env,now:Date.parse('2026-12-22T09:00:00.000Z'),
   validateContentData:d=>({valid:d.schemaVersion===2&&!d.invalid,errors:[]}),
   validateTransition:(a,b)=>assert.deepEqual(a.countries,b.countries)};
 const resign=()=>{state.output=verification.output=hash(feeds);verification.feedUpdatedAt=feeds.updatedAt;};
 return {opts,metadata,files,verification,feeds,state,resign,reads:()=>reads};
}
test('pin verified snapshot and restore without extending the old service dates',async()=>{
 const {opts,feeds,reads}=fixture();
 const {feed,state}=await recoveryPlan(opts);
 assert.equal(reads(),4);
 assert.equal(feed.providers.UK.gas[0].plans[0].unitRate,.3);
 assert.deepEqual(feed.providers,feeds.providers);
 assert(Date.parse(feed.updatedAt)>Date.parse(opts.live.updatedAt));
 assert.equal(state.output,hash(feed));
 assert.equal(state.input,hash(opts.base));
 assert.equal(state.publication,'54');
 assert.equal(state.additional['FAIR/price recovery'].state,'review');
 assert.equal(state.recovery.sha,sha);
 assert.equal(opts.live.providers.UK.gas[0].plans[0].unitRate,.32);
 assert.equal(opts.oldState.recovery,undefined);
});
test('scheduled and static builds hold the recovery until manual resume of the exact SHA',async()=>{
 const {opts,reads}=fixture();
 const {feed,state}=await recoveryPlan(opts);
 Object.assign(opts,{live:feed,oldState:state});
 const env=opts.env;
 for(const event of ['schedule','push','pull_request']){
  const held=await recoveryPlan({...opts,env:{...env,GITHUB_EVENT_NAME:event,FAIR_RECOVER_SHA:'',GITHUB_RUN_ID:'55'}});
  assert.deepEqual(held.feed,feed);
  assert.equal(held.state.publication,'55');
  assert.deepEqual(held.state.recovery,state.recovery);
 }
 const resume={...env,FAIR_RESUME_SHA:sha,FAIR_RECOVER_SHA:''};
 await assert.rejects(recoveryPlan({...opts,env:{...resume,FAIR_RESUME_SHA:'f'.repeat(40)}}),/active recovery/);
 await assert.rejects(recoveryPlan({...opts,env:{...resume,GITHUB_EVENT_NAME:'push'}}),/manual/);
 assert.equal(await recoveryPlan({...opts,env:resume}),null);
 assert.equal(reads(),4);
});
test('recovery rejects invalid source data, stale coverage, mixed archives and wrong input',async()=>{
 for(const alter of [
  f=>f.opts.oldState.output='0'.repeat(64),f=>f.opts.oldState.input='1'.repeat(64),
  f=>f.metadata.status='diverged',f=>f.metadata.merge_base_commit.sha='b'.repeat(40),
  f=>f.verification.observed='2027-12-01',f=>f.verification.regions=0,
  f=>f.verification.output='3'.repeat(64),f=>f.verification.feedUpdatedAt='2026-12-01',
  f=>f.feeds.updatedAt='2026-12-12T12:00:00.000Z',
  f=>f.state.input=f.verification.input='a'.repeat(64),
  f=>{f.feeds.invalid=true;f.resign()},
  f=>{f.feeds.providers.UK.gas[0].reviewBy='2026-12-15';f.resign()},
  f=>{f.feeds.providers.UK.gas[0].plans[0].unitRate=10},
  f=>{f.feeds.updatedAt='2027-01-01T00:00:00.000Z';f.resign()},
  f=>{f.feeds.updatedAt='2026-12-20T00:00:00.000Z';f.resign()},
 ]){
   const f=fixture();alter(f);
   await assert.rejects(recoveryPlan(f.opts));
 }
});
test('no operation outside an explicit manual recovery, no unpinned references',async()=>{
 const {opts,reads}=fixture();
 for(const env of [
  {GITHUB_REPOSITORY:'another/repo'},{GITHUB_REF:'refs/heads/test'},
  {GITHUB_EVENT_NAME:'schedule'},{FAIR_RECOVER_SHA:'price-history'},
  {FAIR_RECOVER_SHA:'abcde'},{FAIR_RESUME_SHA:sha}]){
  await assert.rejects(recoveryPlan({...opts,env:{...opts.env,...env}}));
 }
 assert.equal(await recoveryPlan({...opts,env:{}}),null);
 assert.equal(reads(),0);
});
