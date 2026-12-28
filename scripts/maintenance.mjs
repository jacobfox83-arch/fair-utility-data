import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const hash=t=>createHash('sha256').update(t).digest('hex');
const age=(today,date)=>(Date.parse(today)-Date.parse(date))/86400000;
const root='https://github.com/jacobfox83-arch/fair-utility-data/actions';
const link='https://jacobfox83-arch.github.io/fair-utility-data/status.html';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const sorted=a=>[...new Set(a)].sort();

// Hold a reminder only while its cause is still present. A new issue or a
// change in severity reports immediately. A recovery removes its prior key.
export function maintenance(state,prior,day,problems){
 const checks={...state.checks,...state.additional};
 const waiting=Object.entries(checks).filter(([,c])=>c.state==='retry');
 const review=Object.entries(checks).filter(([,c])=>c.state==='review');
 const alerts={},notify=[];
 function add(label,alreadyReported){
  const key=hash(label);
  const previous=prior.maintenance?.alerts?.[key]??alreadyReported;
  if(previous&&age(day,previous)>=0&&age(day,previous)<7)alerts[key]=previous;
  else{alerts[key]=day;notify.push(label);}
 }
 for(const [id,c] of review){
   // One-time migration from the previous workflow, which already reported
   // every review failure. Never treat a prior retry as a reported incident.
   const old=prior.checks?.[id];
   const reported=!prior.maintenance&&old?.state==='review'&&old.reason===c.reason?old.attempt:null;
   add(id+' — '+c.reason,reported);
 }
 if(waiting.length>Object.keys(checks).length*.05)add('More than 5% of checks are waiting for a retry');
 for(const line of sorted(problems))add(line);
 if(state.lastRefresh&&age(day,state.lastRefresh.slice(0,10))>3)add('The supplier refresh is overdue');
 return {day,alerts,notify,problems:sorted(problems),waiting,review};
}
// Compare each day with today's coverage. A later replacement must not
// hide an intervening gap. Count each region and service just once.
export function forecastRisks(found,services,dayAt){
 const first=new Map();
 for(let offset=1;offset<=31;offset++){
  const {when,counts}=dayAt(offset);
  for(const [key,rows] of Object.entries(found))rows.forEach((count,i)=>{
   const id=key+'/'+services[i];
   if(count>0&&counts[key][i]===0&&!first.has(id)){
    const [country,...parts]=key.split('/');
    first.set(id,{country,service:services[i],region:parts.join('/'),when});
   }
  });
 }
 return [...first.values()];
}
export function forecastHtml({risks=[],deadlines=[]}){
 const grouped=new Map();
 for(const r of risks){
  const key=r.when+' · '+r.country+' '+r.service;
  if(!grouped.has(key))grouped.set(key,[]);
  grouped.get(key).push(r.region);
 }
 const summary=[...grouped].map(([k,names])=>'<li><b>'+esc(k)+'</b> · '+names.length+' '+(names.length===1?'region':'regions')+'<br>'+esc(names.sort().join(', '))+'</li>').join('');
 const links=[...deadlines].sort(([a,x],[b,y])=>a.localeCompare(b)||x.localeCompare(y)).map(([date,name,url])=>{
   assert(new URL(url).protocol==='https:');
   return '<li>'+esc(date)+' · <a rel="noreferrer" href="'+esc(url)+'">'+esc(name)+'</a></li>';
 }).join('');
 return '<section><h2>Next 31 days</h2><p>If no new rates arrive, <b>'+risks.length+'</b> currently priced region and service combinations could lose their last provider price. Scheduled replacements are included. Automatic checks may prevent these gaps.</p>'+
  (summary?'<details><summary>First day without a provider price</summary><ul>'+summary+'</ul></details>':'')+
  (links?'<details><summary>Source links by review date · '+deadlines.length+'</summary><p>Each date is the last day of a price, reference or offer unless it is renewed.</p><ul>'+links+'</ul></details>':'')+'</section>';
}
function displayStatus(state,m,stats,due){
 const text=lines=>lines.length?'<ul>'+lines.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>':'<p>None</p>';
 const details=list=>text(list.map(([id,c])=>id+' — '+c.reason+(c.lastRead?' · last verified '+c.lastRead:'')));
 const rows=Object.values(state.checks);
 const secondary=Object.entries(state.checks).filter(([,c])=>c.state==='verified'&&c.secondary);
 const summary=[['Supplier checks passed',rows.filter(c=>c.state==='verified').length+' / '+(Object.keys(state.sources).length-172)],
   ['Cards with an amount',stats.priced.toLocaleString('en-US')],['Retrying',m.waiting.length],['Needs review',m.review.length]];
 const when=state.lastRefresh?state.lastRefresh.slice(0,16).replace('T',' ')+' UTC':'Awaiting first supplier refresh';
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
 '<title>FAIR · Price checks</title><style>*{box-sizing:border-box}body{margin:0;background:#f4f5f6;color:#20232a;font:16px/1.5 system-ui}header{background:#15161a;color:white;padding:18px 5vw;font-weight:700}header b{font-size:25px;margin-right:18px}header span{color:#ffbd26}main{max-width:990px;margin:auto;padding:20px 5vw 60px}h1{letter-spacing:-1px;line-height:1.13;margin:12px 0}p{color:#49535f}section,details{border:1px solid #e1e3e6;border-radius:14px;padding:15px 18px;background:white;margin:14px 0;overflow-wrap:anywhere}section h2{font-size:18px;margin:0}summary{font-weight:650;cursor:pointer}li{margin:8px 0}ul{padding-left:18px}.numbers{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.numbers div{border-top:4px solid #ffbf22;padding:10px 4px;font-size:14px}.numbers strong{display:block;font-size:clamp(20px,3.4vw,29px)}a{color:#075493}#late{background:#fff0ca;border-radius:9px;padding:10px}@media(max-width:660px){.numbers{grid-template-columns:repeat(2,1fr)}body{font-size:15px}}</style>'+
 '<header><b>FAIR<span>.</span></b> Price checks</header><main><h1>Price updates</h1><p>Last supplier run · '+esc(when)+'</p><p id="late" hidden>Supplier checks are more than 48 hours old. Check the latest GitHub run.</p>'+
 '<div class="numbers">'+summary.map(([name,n])=>'<div><strong>'+esc(n)+'</strong>'+esc(name)+'</div>').join('')+'</div>'+
 '<p>Prices include estimates. Each plan counts once per region where it appears. '+stats.empty+' cards have no direct price.</p>'+
 '<section><h2>Supplier checks to review</h2>'+details(m.review)+'</section>'+
 '<section><h2>Automatic retries</h2>'+details(m.waiting)+'<p>FAIR keeps the previous verified prices until their original deadlines. A failed check never renews a price.</p></section>'+
 (secondary.length?'<section><h2>Confirmed by other official documents</h2>'+text(secondary.map(([id,c])=>id+' · '+c.lastRead+' · '+c.secondary))+'<p>The primary page was unavailable. This check confirms the amount without changing the original deadline.</p></section>':'')+
 forecastHtml(stats)+
 '<details '+(m.problems.length?'open':'')+'><summary>Coverage alerts · '+m.problems.length+'</summary>'+text(m.problems)+'</details>'+
 '<details><summary>Reviews due within 14 days · '+due.length+'</summary><p>Dates are the last day of each price. Confirmed scheduled replacements are excluded.</p>'+text(sorted(due))+'</details>'+
 '<details><summary>Regional and historical checks</summary>'+text(Object.entries(state.additional).map(([id,c])=>id+' · '+c.state+(c.lastRead?' · '+c.lastRead:'')))+'</details>'+
 '<p><a href="'+root+'/workflows/check-prices.yml">View GitHub runs</a> · <a href="rate-state.json">Verification records</a></p>'+
 '<script>if(Date.now()-'+(Date.parse(state.lastRefresh)||0)+'>172800000)document.getElementById("late").hidden=false</script></main></html>\n';
}
export function report({gate,problems,today,due,stats}){
 const state=JSON.parse(fs.readFileSync('site/rate-state.json'));
 if(gate){
   const prior=JSON.parse(fs.readFileSync('prior-state.json'));
   const m=maintenance(state,prior,today,problems);
   const html=displayStatus(state,m,stats,due);
   state.maintenance={day:today,alerts:m.alerts,notify:m.notify,problems:m.problems,page:hash(html)};
   fs.writeFileSync('site/status.html',html);
   fs.writeFileSync('site/rate-state.json',JSON.stringify(state,null,2)+'\n');
   console.log(m.notify.length+' new or persistent alerts. '+m.waiting.length+' retries. '+m.review.length+' source reviews.');
 }else{
   // Recalculate against the public feed. Any previously unseen integrity
   // error, changed output or failed fetch still fails the live job directly.
   const m=state.maintenance;
   assert.deepEqual(sorted(problems),m.problems,'Published coverage differs from the checked report');
   if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'alerts='+m.notify.length+'\n');
   if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '\n[FAIR price status]('+link+')\n\n'+m.notify.map(line=>'- '+line).join('\n')+'\n');
   for(const line of m.notify)console.log('Pricing alert — '+line);
 }
}
