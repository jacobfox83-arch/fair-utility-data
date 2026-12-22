import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

const plus=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
function applyRecord(p,day,html,read){
 assert(day>=p.checkedAt && !p.nextRates && !p.startsAt && plus(day,0)===day);
 const text=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<!--[\s\S]*?-->/g,' ')
   .replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
 const get=pattern=>{
   const rx=typeof pattern==='string'?new RegExp(pattern,'g'):pattern;
   const rows=[...text.matchAll(rx)].map(m=>m.slice(1).map(Number));
   assert(rows.length && rows.every(v=>isDeepStrictEqual(v,rows[0])),'Missing or conflicting '+rx.source.slice(0,49));
   return rows[0];
 };
 const pending=structuredClone(p.plans), seen=new Set();
 const set=(name,price,label=name)=>{
   const row=pending.find(q=>q.name===name);
   assert(row && !seen.has(name) && row.monthlyPrice>0,'Unexpected plan '+name);
   assert(price>0 && Math.abs(price/row.monthlyPrice-1)<=.20,'Unexpected price change');
   row.name=label;row.monthlyPrice=price;seen.add(name);
 };
 read(get,set,p.plans);
 assert(seen.size && seen.size===pending.length,'Incomplete supplier');
 if(!isDeepStrictEqual(pending,p.plans)||p.reviewBy<=plus(day,7)){
   p.plans=pending;p.checkedAt=day;p.reviewBy=plus(day,30);
 }
}
const jobs=[
 ['US','mobile','Visible','www.visible.com/still-25',(get,set)=>{
   for(const name of ['Visible','Visible+','Visible+ Pro']){
     const [fee]=get('Visible '+name.replace('+','[+]')+' Plan Mobile Broadband Consumer Disclosure Monthly Price [$]([0-9]+) This Monthly Price is not an introductory rate[.] This Monthly Price does not require a contract[.]');
     set(name,fee);
   }
 }],
 ['US','mobile','T-Mobile','prepaid.t-mobile.com/prepaid-plans',(get,set)=>{
   for(const name of ['Starter Monthly','Unlimited Monthly','Unlimited Plus Monthly']){
     const [fee]=get('Mobile Broadband Consumer Disclosure T-Mobile '+name+' Monthly Price 1 line [$]([0-9]+) 2 lines [$][0-9]+ 3 lines [$][0-9]+ 4 lines [$][0-9]+ 5 lines [$][0-9]+ This monthly price is not an introductory rate');
     const [auto,initial]=get(name+' [$]([0-9]+)/mo[.] for 1 line with AutoPay [$]([0-9]+) for the first month [+] taxes');
     assert(fee===initial && fee===auto+5,'AutoPay terms changed');
     set(name,fee);
   }
 }],
 ['US','mobile','Google Fi Wireless','fi.google.com/about/plans/unlimited-standard',(get,set)=>{
   // The Pixel discount is a separate offer. Require the next tier to follow
   // directly or after that exact badge, never a new conditional price.
   const [fee]=get(/How many people are on your Unlimited Standard plan\? 1 2 3 4 5 6 \$(\d+) per month for 1 line (?:Get 50% off for 12 months when you bring a Pixel phone )?\$\d+ per month for 2 lines /g);
   get(/Taxes and government surcharges vary per state/g);
   set('Unlimited Standard',fee);
 }],
 ['US','mobile','Boost Mobile','help.boostmobile.com/docs/unlimited-premium-terms',(get,set)=>{
   const [fee]=get(/Unlimited Premium includes unlimited talk, text and data, North America and Global Talk &amp; Text, 50 GB high-speed data, hotspot, and special discounted financing offers, all for just \$(\d+)\/mo\. \(with autopay\)\./g);
   set('Unlimited Premium',fee);
 }],
 ['US','internet','Xfinity','www.xfinity.com/support/articles/comcast-broadband-opportunity-program',(get,set)=>{
   get(/eligible for public assistance programs/g);
   const [normal,plus]=get(/Internet Essentials : 75\/10 Mbps internet service for just \$(\d+\.\d\d) a month\. Internet Essentials Plus : 100\/20 Mbps internet service for just \$(\d+\.\d\d) a month\./g);
   set('Internet Essentials · 75/10 Mbps',normal);set('Essentials Plus · 100/20 Mbps',plus);
 }],
 ['CA','internet','Rogers','www.rogers.com/internet/plans/',(get,set)=>{
   for(const [label,speed] of [['Starter','150 Mbps'],['Popular','500 Mbps'],['Premier','2 Gigabit']]){
     const [fee]=get(label+' '+speed+' [$] [0-9]+ [.]00 /mo [0-9] for 24-mo term[.] Price without time-limited savings and [$]5 Auto-Pay Discount [0-9] : [$]([0-9]+)/mo[.] Unlimited Rogers Xfinity Internet');
     set(label+' · '+speed.replace('Gigabit','Gbps'),fee);
   }
 }],
 ['CA','mobile','chatr','www.chatrwireless.com/plans?type=all',(get,set)=>{
   for(const [gb,bonus] of [[5,1],[15,5],[30,5],[50,10]]){
     const [fee]=get('[$] ([0-9]+) [.]00 /mo[.] '+gb+' GB Includes: '+bonus+' GB Auto-pay bonus Unlimited Canada-wide talk Unlimited Canada, US and international text Voicemail');
     set(gb+' GB with auto-pay',fee);
   }
 }],
 ['CA','mobile','Koodo Mobile','www.koodomobile.com/en/prepaid-plans',(get,set,plans)=>{
   get(/4G Base Plans 365 Day Plans Prepaid Add-Ons/g);
   for(const [gb,bonus] of [[0,0],[4,5],[10,15],[25,30]]){
     const label=gb?gb+' GB':'Talk and text';
     const name=plans.find(x=>x.name.startsWith(label+' · C$')&&x.name.endsWith('/30 days'))?.name;
     const details=gb?bonus+' GB at 4G speed with Automatic Top-Up '+gb+' GB at 4G speed without Automatic Top-Up':'Bonus 500 MB per month with Automatic Top-up!';
     const [fee]=get('[$] ([0-9]+) per 30 days Unlimited Canada-wide Calling '+details);
     set(name,Number((fee*365/360).toFixed(2)),label+' · C$'+fee+'/30 days');
   }
 }]
];
export function northAmericaJobs(d,days){
 return jobs.map(([code,service,name,hostPath,parse])=>{
   const day=days[code],p=d.providers[code][service].find(v=>v.name===name),url='https://'+hostPath;
   assert.equal(p?.source,url);
   return {p,code,service,day,urls:[url],html:true,apply(copy,[html]){
     assert.equal(copy.name,name);assert.equal(copy.source,url);
     applyRecord(copy,day,html,parse);
   }};
 });
}
