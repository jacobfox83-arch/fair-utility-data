// A missing page warrants a review. It is never proof of a business closure.
import fs from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
const feed=JSON.parse(fs.readFileSync('fair-data-v2.json'));
const entries=new Map(), hosts=new Map();
for(const [code,services] of Object.entries(feed.providers)){
 for(const [service,list] of Object.entries(services))for(const p of list){
  for(const s of [p.website,p.aer?null:(p.detailedRates||p).source,...(p.nextRates||[]).map(n=>n.source)]){
   if(!s||s.startsWith('N/A'))continue;
   const u=new URL(s.includes('://')?s:'https://'+s);
   u.hash='';
   // Only public hostname links in the committed catalogue. No credentials,
   // custom ports, literal IPs, response bodies or redirect following.
   if(u.protocol!=='https:'||u.port||u.username||u.password||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname))continue;
   if(!entries.has(u.href)){
    entries.set(u.href,new Set());
    if(!hosts.has(u.hostname))hosts.set(u.hostname,[]);
    hosts.get(u.hostname).push(u.href);
   }
   entries.get(u.href).add([code,service,p.name].join(' / '));
  }
 }
}
const failed=[],unconfirmed=[];
const jobs=[...hosts.values()].sort((a,b)=>b.length-a.length);
async function worker(){
 while(jobs.length){
  const links=jobs.shift();
  for(const url of links){
   let status;
   try{
    const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(10000),
     headers:{'user-agent':'FAIR public price directory link checker/1.0'}});
    status=res.status;
    await res.body?.cancel();
   }catch{status='unreachable';}
   const label=[...entries.get(url)].join(', ')+' · '+status+' · '+url;
   if(status===404||status===410)failed.push(label);
   else if(typeof status!=='number'||status<200||status>=300)unconfirmed.push(label);
   if(links.length>1)await pause(600);
  }
 }
}
await Promise.all(Array.from({length:6},worker));
const lines=['## Public links in all five services',
 entries.size+' distinct links checked. '+failed.length+' reported missing. '+unconfirmed.length+' require manual confirmation, including redirects and access restrictions.',
 'Link status alone cannot verify business operations, eligibility or tariff amounts.',
 '### Missing pages',...failed.map(x=>'- '+x),'### Unconfirmed',...unconfirmed.map(x=>'- '+x)];
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
console.log(lines.slice(0,3).join('\n'));
for(const f of failed)console.error(f);
if(failed.length)process.exitCode=1;
