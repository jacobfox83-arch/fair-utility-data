import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {verifyAssets} from './public-files.mjs';
import {validateContentData} from './client-contract.mjs';
import {setTimeout as sleep} from 'node:timers/promises';

const origin='https://jacobfox83-arch.github.io/fair-utility-data/';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const input=JSON.parse(fs.readFileSync('fair-data-v2.json'));
async function fetchFile(file){
 const res=await fetch(origin+file+'?fair_refresh='+Date.now(),{signal:AbortSignal.timeout(12000)});
 assert(res.ok&&res.headers.get('access-control-allow-origin')==='*',file+' unavailable to FAIR');
 return file.endsWith('.html')?res.text():res.json();
}
for(let n=0;n<12;n++){
 try {
  const [state,output]=await Promise.all(['rate-state.json','fair-data-v2.json'].map(fetchFile));
  assert.equal(state.input,digest(input));
  assert.equal(state.output,digest(output));
  const client=validateContentData(output);
  assert(client.valid,'Incompatible public feed: '+client.errors.join(', '));
  if(process.env.GITHUB_RUN_ID)assert.equal(state.publication,process.env.GITHUB_RUN_ID,'Stale publication');
  assert(state.maintenance?.page,'Missing monitoring report');
  const status=await fetchFile('status.html');
  assert.equal(state.maintenance.page,createHash('sha256').update(status).digest('hex'),'Stale status report');
  await verifyAssets(origin);
  fs.mkdirSync('site',{recursive:true});
  fs.writeFileSync('site/status.html',status);
  fs.writeFileSync('site/fair-data-v2.json',JSON.stringify(output,null,2)+'\n');
  fs.writeFileSync('site/rate-state.json',JSON.stringify(state,null,2)+'\n');
  console.log('Published feed verified at '+output.updatedAt);
  break;
 }catch(e){
  if(n===11)throw e;
  await sleep(8000);
 }
}
