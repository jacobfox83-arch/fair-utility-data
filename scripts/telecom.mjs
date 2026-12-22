import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// Explicit product signatures, never a search for the first or the lowest dollar amount.
const addDays=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
function match(text,pattern) {
 const found=[...text.matchAll(pattern)].map(m=>m.slice(1));
 assert(found.length && found.every(v=>isDeepStrictEqual(v,found[0])),'Missing or inconsistent '+pattern.source.slice(0,55));
 return found[0].map(Number);
}
function update(p,html,day,read) {
 assert.equal(addDays(day,0),day);
 assert(day>=p.checkedAt && (!p.startsAt || p.startsAt<=day) && !p.nextRates,'Unexpected tariff dates');
 const text=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<!--[\s\S]*?-->/g,' ')
   .replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
 const plans=structuredClone(p.plans);
 const seen=new Set();
 const set=(name,price,kind,newName=name)=>{
   const plan=plans.find(v=>v.name===name);
   assert(plan && plan.connType===kind && !seen.has(name),'Unknown plan '+name);
   assert(price>0 && plan.monthlyPrice>0 && Math.abs(price/plan.monthlyPrice-1)<=0.20,'Unexpected subscription change');
   plan.monthlyPrice=price;plan.name=newName;seen.add(name);
 };
 read(text,set,plans);
 assert(seen.size && seen.size===plans.length,'Incomplete tariff');
 if(!isDeepStrictEqual(p.plans,plans)||p.reviewBy<=addDays(day,7)){
   p.plans=plans;p.checkedAt=day;p.reviewBy=addDays(day,30);
 }
}
function skinny(text,set,plans){
 const cards=[...text.matchAll(/\b(250MB|[1-4]GB Rollover|Endless|Unlimited) Data \$ (\d+) 4-week \$(\d+\.\d\d) average monthly price\b/g)];
 assert.equal(cards.length,8);
 const keys=['250MB','1GB Rollover','2GB Rollover','3GB Rollover','4GB Rollover','Endless','Endless','Unlimited'];
 for(const [i,card] of cards.entries()){
   const [,kind,charge,average]=card;
   assert.equal(kind,keys[i]);
   const label=['250 MB','1 GB','2 GB','3 GB','4 GB','Endless','Endless','Unlimited'][i];
   const old=plans[i].name;
   assert(old.startsWith(label+' · $') && old.endsWith('/28 days'));
   if(kind==='Endless'){
     const block=text.slice(card.index,cards[i+1].index);
     assert(block.includes('excluded. '+(i===5?'10':'40')+'GB NZ Data ') && block.includes('Endless NZ Data at reduced speeds'));
   }
   assert(Math.abs(Number(average)-charge*365/336)<=0.006,'Inconsistent four-week price');
   set(old,Number(average),undefined,label+' · $'+charge+'/28 days');
 }
}
function prepay(text,set){
 assert(text.includes('$85 Unlimited plan'));
 for(const amount of [8,15,20,25,35,45,60,85]){
   const plan='$'+amount+' Monthly Plan';
   assert(text.includes('add the '+plan+' onto this SIM.') && text.includes('add the '+plan+' to your current SIM card'),'Missing monthly plan '+amount);
   set('$'+amount+(amount===85?' Unlimited':'')+' Monthly',amount);
 }
}
function mercury(text,set){
 assert(text.includes('Standard Broadband Charges')&&text.includes('FibreLite is only available on an open term plan for customers with an active Mercury electricity service.'));
 for(const name of ['FibreLite','FibreClassic','FibreMax','Wireless 120 GB','Wireless 300 GB urban','Wireless 300 GB rural','Wireless 1000 GB']){
   const key=name.replace(' GB','GB');
   const head=name==='FibreLite'?'FibreLite[*][*]':key+' STANDARD';
   const [rate]=match(text,new RegExp(head+' MONTHLY CHARGE: [$]([0-9]+(?:[.][0-9]{2})?)'+(name==='FibreLite'?'':' per month')+'[*] DATA ALLOWANCE: Unlimited\\b','gi'));
   set(name,rate,name.startsWith('Fibre')?'fibre':'wireless');
 }
}
function one(text,set){
 const [a,b]=match(text,/\$(\d+) Endless Plus plan or \$\d+ each per month to your \$(\d+) One Plan™\./g);
 const prices=match(text,/\$(\d+) and \$(\d+) Pay Monthly mobile plan/g);
 assert.deepEqual(prices,[a,b]);set('Endless Plus',a);set('One Plan',b);
}
function kiwi(text,set){
 assert(text.includes('Choice As') && text.includes('unlimited max speed data for $2.22 per day'));
 const [fee]=match(text,/All the max speed data you want for \$(\d+) a month\./g);
 assert.equal(fee,Math.round(2.22*365/12));set('Choice As',fee);
}
function sling(text,set){
 for(const [suffix,speed] of [['','519/111'],[' Gigantic','878/499']]){
   const [rate,discounted,off]=match(text,new RegExp('Unlimited'+suffix+' from [$]([0-9]+[.]00) [$]([0-9]+[.]00) /month [^$]{1,155}[$]([0-9]+) broadband discount for 12 months Unlimited broadband data Peak time average speeds '+speed+'Mbps[*] Modem not included. Either BYO, or rent one for just [$]5/month. 12 month term available','g'));
   assert.equal(discounted+off,rate);set('Unlimited fibre · '+speed.split('/')[0]+' Mbps',rate,'fibre');
 }
}
function telstra(text,set){
 const charges=match(text,/Minimum cost Minimum cost Basic Essential Premium \$(\d+) per month \$(\d+) per month \$(\d+) per month Monthly data allowance Monthly data allowance Basic Essential Premium 50GB 180GB 300GB Network access Network access Telstra Mobile Network Minimum term Minimum term 1 month/g);
 const repeated=match(text,/Minimum cost \$(\d+) per month \$(\d+) per month \$(\d+) per month Maximum cost Monthly data allowance 50GB 180GB 300GB/g);
 assert.deepEqual(charges,repeated);
 ['Basic · 50 GB','Essential · 180 GB','Premium · 300 GB'].forEach((n,i)=>set(n,charges[i]));
}
function dodo(text,set){
 for(const [label,speed] of [['Everyday','25/10'],['Value','50/20'],['Fast','100/20'],['Fast Plus','500/50'],['Superfast','750/50'],['Ultrafast','1000/100']]){
   const [off,normal,whole,cents]=match(text,new RegExp('[$]([0-9]+) MTH OFF FOR [0-9]+ MONTHS '+label.toUpperCase()+' NBN'+speed+' [$]([0-9]+[.][0-9]{2}) [$]([0-9]+) [.] ([0-9]{2}) /mth Plan price may change [^$]{1,320}Includes Unlimited data No lock-in contract','g'));
   assert.equal(Math.round(normal*100),(off+whole)*100+cents);
   set(label+' · nbn '+speed,normal,'nbn');
 }
}
function aussie(text,set){
 for(const [label,speed] of [['Basic Plus','25/10'],['Value','50/20'],['Fast Fibre','500/50'],['Ultrafast Fibre','1000/100'],['Hyperfast','2000/200']]){
   const promo='[$]([0-9]+) /month first [0-9]+ months[*] Save [$]([0-9]+)/month with code [A-Z0-9]+[*] [$]([0-9]+)/month after promo period[.]';
   const flat='[$]([0-9]+) /month';
   const [intro,off,normal,regular]=match(text,new RegExp(label+' '+speed+' (?:Popular )?(?:'+promo+'|'+flat+') Typical evening speed [^$]{1,280}No lock-in contract Unlimited Data','g'));
   if(Number.isFinite(intro))assert.equal(intro+off,normal);
   set(label+' · '+speed,Number.isFinite(regular)?regular:normal,'nbn');
 }
}
function superloop(text,set){
 const [fee,intro,standard,saving]=match(text,/Ultra Lightspeed [^$]{1,120}Download 1000 Mbps Upload 100 Mbps \$(\d+) \$(\d+) \/mth For the first 6 months then \$(\d+)\/mth\. Save \$(\d+) over 6 months\. Typical evening speed 860\/85 Mbps/g);
 assert.equal(fee,standard);assert.equal((fee-intro)*6,saving);
 set('nbn 1000/100',fee,'nbn');
}
const listings=[
 ['NZ','mobile','2degrees','www.2degrees.nz/mobile-plans/prepay?tab-select=monthlyplans',prepay],
 ['NZ','mobile','Skinny Mobile','www.skinny.co.nz/pricing/plans/',skinny],
 ['NZ','mobile','One NZ','one.nz/pay-monthly/',one],
 ['NZ','mobile','Electric Kiwi Mobile','www.electrickiwi.co.nz/mobile/how-it-works-as',kiwi],
 ['NZ','internet','Mercury','www.mercury.co.nz/product-description/open-term-description',mercury],
 ['NZ','internet','Slingshot','www.slingshot.co.nz/fibre-broadband-plans/',sling],
 ['AU','mobile','Telstra','www.telstra.com.au/help/critical-information-summaries/personal/mobile/mobile-plans/telstra-new-upfront-mobile-plans',telstra],
 ['AU','internet','Dodo','www.dodo.com/nbn',dodo],
 ['AU','internet','Aussie Broadband','www.aussiebroadband.com.au/internet/nbn-plans/',aussie],
 ['AU','internet','Superloop','site-prod.superloop.com/internet/nbn-1000-plans/',superloop]
];
export function telecomJobs(d,days){
 return listings.map(([code,service,name,path,parse])=>{
   const day=days[code],p=d.providers[code][service].find(v=>v.name===name);
   const url='https://'+path;
   assert.equal(p?.source,url);
   return {p,code,service,day,urls:[url],html:true,apply(copy,[html]){
     assert.equal(copy.name,name);assert.equal(copy.source,url);
     update(copy,html,day,parse);
   }};
 });
}
