import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validateContentData} from './client-contract.mjs';
import {assets,sponsorFile} from './public-files.mjs';

const source=JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
test('the editable directory matches the installed app',()=>{
 const result=validateContentData(source);
 assert(result.valid,result.errors.join(' '));
});
for(const [name,mutate] of Object.entries({
 'wrong metered gas unit':d=>{d.providers.CA.gas.find(p=>p.detailedRates).detailedRates.plans[0].unit='therms';},
 'overlapping reference':d=>d.benchmarks.push(d.benchmarks[0]),
 'insecure website':d=>{d.providers.UK.gas[0].website='http://example.org/';},
 'same-day overlap':d=>{
  const p=d.providers.UK.gas[0];
  const {plans,tagline,source,checkedAt,reviewBy}=p;
  p.nextRates=[{plans,tagline,source,checkedAt,reviewBy,startsAt:reviewBy}];
 },
 'untrusted sample source':d=>{Object.values(d.comparisonExtras.samples)[0].source='https://example.org/';}
}))test('reject '+name,()=>{
 const copy=structuredClone(source);
 mutate(copy);
 assert.equal(validateContentData(copy).valid,false);
});
const example={enabled:true,name:'Example',message:'Test',url:'https://example.org/',country:'NZ',logo:'logo.png'};
const file=extra=>JSON.stringify({...example,...extra});
test('sponsor settings validate schedules, destinations and files',()=>{
 assert.equal(sponsorFile(file({enabled:false})),null);
 assert.equal(sponsorFile(file({startsAt:'2027-01-02T00:00:00Z'})),'logo.png');
 for(const entry of [{url:'http://example.org'},{url:'https://user@example.org/'},{logo:'../icon.png'},{logo:'file.svg'},{country:'GB'},{startsAt:'2027-02-01T00:00:00Z',endsAt:'2027-01-01T00:00:00Z'}])
  assert.throws(()=>sponsorFile(file(entry)));
});
test('publish only the chosen logo and refuse a missing or mislabelled image',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fair-files-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const n of ['app-ads.txt','privacy-policy.html','fair-data.json'])fs.copyFileSync(n,path.join(root,n));
 const put=(name,data)=>fs.writeFileSync(path.join(root,name),data);
 put('sponsor.json',file({}));
 put('other.png','unrelated');
 assert.throws(()=>assets(root));
 put('logo.png','<html>fake</html>');
 assert.throws(()=>assets(root));
 put('logo.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
 assert(assets(root).has('logo.png'));
 assert(!assets(root).has('other.png'));
 put('app-ads.txt','');
 assert.throws(()=>assets(root));
});
