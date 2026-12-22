// A separate job receives a repository token after Pages serves the verified
// result. Never run code from the archive, or modify the editable main branch.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const repo='jacobfox83-arch/fair-utility-data';
const branch='price-history';
const root='https://api.github.com/repos/'+repo;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');

export function checkpoint(feed,meta,base,previous,today,run){
 assert.equal(meta.input,hash(base),'different input revision');
 assert.equal(meta.output,hash(feed),'feed differs from published record');
 assert.equal(feed.schemaVersion,2);
 assert(Number.isFinite(Date.parse(feed.updatedAt)));
 if(previous){
  assert(Date.parse(previous.feedUpdatedAt)<=Date.parse(feed.updatedAt),'archive is newer');
  if(previous.output===meta.output&&previous.input===meta.input&&previous.observed.slice(0,7)===today.slice(0,7))return null;
 }
 return {observed:today,feedUpdatedAt:feed.updatedAt,input:meta.input,output:meta.output,
  regions:Object.values(feed.countries).reduce((sum,c)=>sum+c.regions.length,0),
  monitoredListings:Object.keys(meta.sources).length,verificationRun:run};
}
async function api(suffix,body,canBeMissing=false){
 const res=await fetch(root+suffix,{redirect:'error',signal:AbortSignal.timeout(30000),
  method:body?(suffix.startsWith('/git/refs/')?'PATCH':'POST'):'GET',
  headers:{Accept:'application/vnd.github+json','Content-Type':'application/json',
   Authorization:'Bearer '+process.env.GH_TOKEN,'User-Agent':'FAIR-price-history'},
  body:body?JSON.stringify(body):undefined});
 if(canBeMissing&&res.status===404)return null;
 if(!res.ok)throw Error('Price history HTTP '+res.status+' for '+suffix.split('?')[0]);
 return res.json();
}
async function archive(){
 assert.equal(process.env.GITHUB_REPOSITORY,repo);
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert(['workflow_dispatch','schedule','push'].includes(process.env.GITHUB_EVENT_NAME));
 assert(process.env.GH_TOKEN);
 const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
 const feed=read('site/fair-data-v2.json'),state=read('site/rate-state.json');
 const head=await api('/git/ref/heads/'+branch,null,true);
 const prev=head?await api('/contents/verification.json?ref='+head.object.sha):null;
 const day=new Date().toISOString().slice(0,10);
 const report=checkpoint(feed,state,read('fair-data-v2.json'),prev?JSON.parse(Buffer.from(prev.content,'base64')):null,
   day,'https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID);
 if(!report){console.log('Current verified copy is already archived.');return;}
 const tree=[];
 for(const [path,data] of [['fair-data-v2.json',feed],['rate-state.json',state],['verification.json',report]]){
  const {sha}=await api('/git/blobs',{encoding:'utf-8',content:JSON.stringify(data,null,2)+'\n'});
  tree.push({path,mode:'100644',type:'blob',sha});
 }
 const t=await api('/git/trees',{tree});
 const c=await api('/git/commits',{tree:t.sha,parents:head?[head.object.sha]:[],message:'Archive verified FAIR prices and source checks for '+day});
 if(head)await api('/git/refs/heads/'+branch,{sha:c.sha,force:false});
 else await api('/git/refs',{ref:'refs/heads/'+branch,sha:c.sha});
 console.log('Price history saved at '+c.sha);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await archive();
