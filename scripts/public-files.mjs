import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const hash=x=>createHash('sha256').update(x).digest('hex');
const clean=(s,n)=>typeof s==='string'&&s.trim().length&&s.length<=n&&!/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const utc=v=>{
 if(v===''||v===undefined)return null;
 assert(typeof v==='string'&&new Date(v).toISOString()===v.slice(0,-1)+'.000Z'&&v.endsWith('Z'),'Invalid UTC sponsor date');
 return Date.parse(v);
};
export function sponsorFile(input){
 assert(input.length<=4096,'Sponsor settings exceed the app limit');
 const ad=JSON.parse(input);
 assert(typeof ad?.enabled==='boolean','Missing sponsor enabled switch');
 if(!ad.enabled)return null;
 assert(clean(ad.name,32)&&clean(ad.message,64),'Invalid sponsor copy');
 assert([undefined,'','AU','NZ','US','UK','CA'].includes(ad.country),'Invalid sponsor market');
 assert(clean(ad.url,1024)&&/^https:\/\/[^/\s?#@\\]+(?:[/?#]|$)/i.test(ad.url)&&!/[\s\\]/.test(ad.url),'Use a public HTTPS sponsor URL');
 const {hostname,username,password,port}=new URL(ad.url);
 assert(!username&&!password&&!port&&!hostname.endsWith('.local')&&
   /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(hostname),'Invalid sponsor destination');
 const first=utc(ad.startsAt),last=utc(ad.endsAt);
 assert(first===null||last===null||first<last,'Invalid sponsor window');
 if(ad.logo===''||ad.logo===undefined)return null;
 assert(typeof ad.logo==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}\.(png|jpe?g|webp)$/i.test(ad.logo),'Expected a local sponsor image filename');
 return ad.logo;
}
function imageFormat(name,b){
 const ext=path.extname(name).toLowerCase();
 const header=b.subarray(0,12).toString('hex');
 if(ext==='.png')return header.startsWith('89504e470d0a1a0a')&&b.toString('ascii',12,16)==='IHDR'&&b.length>40;
 if(ext==='.webp')return header.startsWith('52494646')&&header.endsWith('57454250')&&b.length>20;
 return header.startsWith('ffd8ff')&&b.length>20&&b.subarray(-2).toString('hex')==='ffd9';
}
// Always copy the current sponsor and policy separately from pricing, even
// when recovering a historical directory. Never publish unrelated files.
export function assets(root='.'){
 const read=name=>{
  const file=path.join(root,name);
  assert(fs.lstatSync(file).isFile(),'Expected a regular file: '+name);
  return fs.readFileSync(file);
 };
 const files=new Map(['privacy-policy.html','app-ads.txt','sponsor.json','fair-data.json'].map(n=>[n,read(n)]));
 const logo=sponsorFile(files.get('sponsor.json').toString('utf8'));
 if(logo){
  const body=read(logo);
  assert(imageFormat(logo,body),'Sponsor image type does not match filename');
  files.set(logo,body);
 }
 assert.equal(files.get('app-ads.txt').toString().trim(),'google.com, pub-9167340092192850, DIRECT, f08c47fec0942fa0','Unexpected Google seller record');
 const privacy=files.get('privacy-policy.html').toString();
 assert(/FAIR Privacy Policy/i.test(privacy)&&/mailto:/i.test(privacy)&&/AdMob/i.test(privacy),'Incomplete privacy policy');
 assert(JSON.parse(files.get('fair-data.json')).providers,'Invalid legacy directory');
 return files;
}
export function stageAssets(directory){
 const files=assets();
 for(const [name,body] of files)fs.writeFileSync(path.join(directory,name),body);
}
export async function verifyAssets(origin){
 const files=assets();
 await Promise.all([...files].map(async ([name,body])=>{
  const res=await fetch(new URL(name+'?fair_refresh='+Date.now(),origin),{redirect:'error',signal:AbortSignal.timeout(15000)});
  assert(res.ok,'Public file unavailable: '+name);
  if(name==='sponsor.json')assert.equal(res.headers.get('access-control-allow-origin'),'*');
  const live=Buffer.from(await res.arrayBuffer());
  // Git checkouts on Windows can convert newline characters in text files.
  const normal=b=>/\.(json|html|txt)$/.test(name)?b.toString('utf8').replaceAll('\r\n','\n'):b;
  assert.equal(hash(normal(live)),hash(normal(body)),'Published file differs: '+name);
 }));
}
