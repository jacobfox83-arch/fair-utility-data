import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

const places={'East Midlands':'East Midlands','Eastern England':'East of England',London:'London',
 'Merseyside and North Wales':null,'North East England':'North East','North Scotland':null,
 'North West England':'North West','South East England':'South East','South Scotland':'Scotland',
 'South Wales':'Wales','South West England':'South West','Southern England':null,
 'West Midlands':'West Midlands',Yorkshire:'Yorkshire'};
const months='January February March April May June July August September October November December'.split(' ');
const plus=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);
const date=(d,m,y)=>{
 const iso=y+'-'+String(1+months.findIndex(name=>name===m||name.slice(0,3)===m)).padStart(2,'0')+'-'+d.padStart(2,'0');
 assert.equal(plus(iso,0),iso);
 return iso;
};
const short=day=>+day.slice(-2)+' '+months[+day.slice(5,7)-1].slice(0,3)+' '+day.slice(0,4);
export const suppliers=[
 ['OVO Energy','ovo-energy/tariffs/fixed','1 Year Fixed',12],
 ['Scottish Power','scottish-power/tariffs/green-fixed','Green Fixed',13]
];
function unique(t,rx){
 const rows=[...t.matchAll(rx)];
 assert.equal(rows.length,1,'Missing or ambiguous UK fixed product terms');
 return rows[0].slice(1);
}
// Require the whole regional table and independently recompute the bill
// using the site's published dual-fuel consumption and both standing charges.
export function parseFixed(html,ovo,day){
 const t=html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>/gi,' ')
   .replace(/&#163;|&pound;/g,'£').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
 assert(t.includes('Gas and electricity by monthly Direct Debit')&&
   t.includes('2,500 kWh of electricity and 9,500 kWh of gas a year.')&&
   t.includes('Monthly Direct Debit only.')&&/paperless bills/i.test(t),'Billing terms changed');
 const updated=date(...unique(t,/Updated on (\d{1,2}) ([A-Z][a-z]{2}) (20\d\d)\b/g));
 assert(updated<=day&&updated>=plus(day,-45),'Fixed price source too old');
 let version=updated;
 if(ovo){
   version=date(...unique(t,/Exit fee per fuel 12 months 1 Year Fixed (\d{1,2}) ([A-Za-z]+) (20\d\d) [\d,]+ [\d,]+ to [\d,]+ £50 24 months 2 Year Fixed/g));
   assert(t.includes('OVO Energy Fixed')&&version<=updated&&version>=plus(updated,-7));
 }else{
   assert(t.includes('Green Fixed: 13 months Fixed energy tariff from ScottishPower')&&t.includes('£50 exit fee per fuel'));
   assert(t.includes('On sale at this price since '+Number(updated.slice(-2))+' '+months[Number(updated.slice(5,7))-1]+'.'));
 }
 const prices='Electric p/kWh Standing p/day Gas p/kWh Standing p/day ';
 const split=t.split((ovo?'12 months: unit rates and standing charges Region ':'Prices where you live Region Typical £/year ')+prices);
 assert.equal(split.length,2,'Missing or ambiguous tariff table');
 let rates=split[1],totals=ovo?split[0].split('Prices where you live £/year at typical use 12 months 24 months ')[1]:'';
 const byRegion=new Map();
 for(const [label,region] of Object.entries(places)){
   assert(rates.startsWith(label+' '),'Region missing or out of order: '+label);
   rates=rates.slice(label.length+1);
   let bill;
   if(ovo){
    assert(totals?.startsWith(label+' '));
    totals=totals.slice(label.length+1);
    const row=totals.match(/^([\d,]+) [\d,]+ /);
    assert(row);totals=totals.slice(row[0].length);bill=row[1];
   }else{
    const row=rates.match(/^([\d,]+) /);
    assert(row);rates=rates.slice(row[0].length);bill=row[1];
   }
   const row=rates.match(/^(\d+\.\d\d) (\d+\.\d\d) (\d+\.\d\d) (\d+\.\d\d) /);
   assert(row);rates=rates.slice(row[0].length);
   const [kwh,eDay,gas,gDay]=row.slice(1).map(v=>Number(v)/100);
   const annual=2500*kwh+9500*gas+365*(eDay+gDay);
   assert(Math.abs(annual-Number(bill.replace(',','')))<1.25,'Unit and annual totals disagree');
   if(region)byRegion.set(region,{electricity:[kwh,eDay],gas:[gas,gDay]});
 }
 assert(rates.startsWith(ovo?'24 months: unit rates':'Economy 7 rates'));
 assert.equal(byRegion.size,11);
 return {version,byRegion,updated};
}

export function fixedGroups(d,day){
 return suppliers.map(([supplier,path,title,term],i)=>{
   const url='https://www.energyplus.co.uk/suppliers/'+path;
   const records=['electricity','gas'].flatMap(service=>d.providers.UK[service].filter(p=>p.name.startsWith(supplier+' · '))
     .map(p=>({code:'UK',service,p})));
   assert.equal(records.length,22);
   return {name:supplier,records,day,url,apply(copies,html){
     const {version,byRegion,updated}=parseFixed(html,i===0,day);
     const unique=new Set();
     for(const [n,p] of copies.entries()){
       const {service}=records[n],key=service+'/'+p.regions[0];
       assert(p.regions.length===1&&byRegion.has(p.regions[0])&&!unique.has(key));unique.add(key);
       assert(p.source===url&&p.plans.length===1&&!p.nextRates&&p.checkedAt<=day);
       const plan=p.plans[0];
       assert(plan.name.startsWith(title+' · ')&&plan.unit==='kWh'&&plan.monthlyFee===0&&
        plan.features[0].startsWith(term+' months, paperless. £50 exit fee per fuel.'));
       const old=plan.name.slice(title.length+3).split(' ');
       assert(old.length===3&&version>=date(...old),'Previous fixed product returned');
       const [unitRate,dailyCharge]=byRegion.get(p.regions[0])[service];
       for(const [a,b] of [[unitRate,plan.unitRate],[dailyCharge,plan.dailyCharge]])
        assert(a>0&&b>0&&Math.abs(a/b-1)<=0.2,'Unexpected fixed price movement');
       const next={...plan,name:title+' · '+short(version),unitRate:+unitRate.toFixed(4),dailyCharge:+dailyCharge.toFixed(4)};
       if(next.name===plan.name)assert(isDeepStrictEqual(next,plan),'Price changed within the same fixed product');
       const limit=[plus(day,14),plus(updated,45)].sort()[0];
       if(next.name!==plan.name||p.reviewBy<=plus(day,7)||p.reviewBy>limit){
         assert(limit>=day);
         p.plans=[next];p.checkedAt=day;p.reviewBy=limit;
       }
     }
   }};
 });
}
