import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {maintenance,forecastRisks,forecastHtml} from './maintenance.mjs';
import {annualGas,monthlyPower,usGroups,validateReferences} from './us-references.mjs';
import {parseFixed,fixedGroups} from './uk-fixed.mjs';
import {eonJobs} from './eon.mjs';
import {inherit,digest,eiaTables} from './refresh.mjs';
const data=()=>JSON.parse(fs.readFileSync('fair-data-v2.json'));

test('31-day preview sees temporary gaps, excludes existing gaps and counts each area once',()=>{
 const risks=forecastRisks({'US/A':[1,0,3],'CA/B':[1,1,1]},['gas','water','mobile'],n=>({
   when:'day '+n,counts:{'US/A':[n===2?0:1,0,2],'CA/B':[1,n>4?0:1,n===31?0:1]}
 }));
 assert.deepEqual(risks.map(x=>[x.region,x.service,x.when]),[['A','gas','day 2'],['B','water','day 5'],['B','mobile','day 31']]);
});
test('source list escapes supplier names and rejects non-HTTPS links',()=>{
 const html=forecastHtml({deadlines:[['2027-01-01','a <b>','https://example.org/?a=1&b=2']]});
 assert(html.includes('a &lt;b&gt;')&&html.includes('?a=1&amp;b=2'));
 assert.throws(()=>forecastHtml({deadlines:[['2027-01-01','a','javascript:void(0)']]}));
});

test('live EIA calculator downloads validate all 102 state references',{skip:process.env.FAIR_LIVE_EIA!=='1'},async()=>{
 const d=data();
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
 const before=structuredClone(d.benchmarks);
 for(const g of usGroups(d,day)){
  const tables=await eiaTables(g);
  g.parse(g.records,day,...tables);
  assert.equal(g.records.length,51);
 }
 validateReferences(before,d.benchmarks);
});

test('new, changed and recurring issues notify, identical retries do not',()=>{
 const err={state:'review',attempt:'2026-12-22',reason:'invalid annual table'};
 const s={checks:{supplier:err},additional:{}};
 const a=maintenance(s,{},'2026-12-23',[]);
 assert.equal(a.notify.length,1);
 const prev={maintenance:a};
 assert.equal(maintenance(s,prev,'2026-12-29',[]).notify.length,0);
 assert.equal(maintenance(s,prev,'2026-12-30',[]).notify.length,1);
 assert.equal(maintenance(s,prev,'2026-12-24',['Lost a provider']).notify.length,1);
 const cleared=maintenance({checks:{}},prev,'2026-12-24',[]);
 assert.equal(maintenance(s,{maintenance:cleared},'2026-12-25',[]).notify.length,1);
 assert.equal(maintenance(s,s,'2026-12-23',[]).notify.length,0);
 const changed=structuredClone(s);changed.checks.supplier.reason='Different problem';
 assert.equal(maintenance(changed,s,'2026-12-23',[]).notify.length,1);
 assert.equal(maintenance({checks:{},lastRefresh:'2026-12-22T01:01:00Z'},prev,'2026-12-28',[]).notify.length,1);
});
test('a blocked supplier is listed, widespread outages escalate',()=>{
 const checks=Object.fromEntries(Array.from({length:100},(_,i)=>[i,{state:i?'verified':'retry'}]));
 const first=maintenance({checks},{},'2026-12-23',[]);
 assert.equal(first.notify.length,0);assert.equal(first.waiting.length,1);
 for(let i=1;i<6;i++)checks[i].state='retry';
 assert.equal(maintenance({checks},{},'2026-12-23',[]).notify.length,1);
});
test('NZ household samples persist only for an unchanged manual input',()=>{
 const d=data(),live=structuredClone(d),sampleRegion='Auckland';
 const p=d.comparisonExtras.samples[sampleRegion];
 const job={sampleRegion,p},id='NZ/sample/'+sampleRegion;
 const old={extras:{[id]:digest(p)}};
 live.comparisonExtras.samples.Auckland.checkedAt='2027-01-02';
 assert(inherit(job,live,old,{extras:{}}).reused);
 assert.equal(p.checkedAt,'2027-01-02');
 p.kwh++;
 assert(!inherit(job,live,old,{extras:{}}).reused);
});
test('US prices require a single full EIA residential table with correct year, columns and units',()=>{
 const rows=usGroups(data(),'2026-12-23')[0].records;
 rows.forEach(b=>{b.unitRate=.2;b.checkedAt='2026-12-20';b.label='EIA average residential price, Sep 2026.';});
 const header='Table 5.6.A. Average Price of Electricity to Ultimate Customers by End-Use Sector, by State, October 2026 and 2025 (Cents per Kilowatthour) Residential Commercial Industrial Transportation All Sectors Census Division and State '+'October 2026 October 2025 '.repeat(5);
 const sample=rows.map(b=>'<tr><td>'+b.regions[0]+'</td><td>21.01</td>'+'<td>99.99</td>'.repeat(9)+'</tr>').join('');
 const page=header+sample;
 const updated=structuredClone(rows);
 monthlyPower(updated,'2026-12-22',page);
 assert(updated.every(b=>b.unitRate===.2101&&b.label.includes('Oct 2026')));
 validateReferences(rows,updated);
 updated[0].monthlyFee=19;
 assert.throws(()=>validateReferences(rows,updated));
 for(const bad of [page.replace('Residential Commercial','Commercial Residential'),page.replace('Cents','Dollars'),page.replace('Alabama','Alaska'),page+sample,page.replace('21.01','39.56')]){
  assert.throws(()=>monthlyPower(structuredClone(rows),'2026-12-22',bad));
 }
 assert.throws(()=>monthlyPower(rows,'2027-05-01',page));
});
test('annual gas needs complete heat content and rates for the same year',()=>{
 const rows=usGroups(data(),'2026-12-23')[1].records;
 rows.forEach(b=>{b.unitRate=1.4;b.checkedAt='2026-12-20';b.label='Region · 2025 EIA residential average';});
 const sheet=(title,value)=>title+'<th class="Series5">2024</th><th class="Series5">2025</th>'+
  rows.map(b=>'<tr class="DataRow"><td class="DataStub1">'+b.regions[0]+'</td><td class="DataB">99.99</td><td class="Current2">'+value+'</td></tr>').join('');
 const gas=sheet('Average Residential Price (Dollars per Thousand Cubic Feet, except where noted)','15.00');
 const heat=sheet('Heat Content of Natural Gas Delivered to Consumers (Btu per Cubic Foot)','1,000');
 annualGas(rows,'2026-12-22',gas,heat);
 assert(rows.every(b=>b.unitRate===1.5));
 assert.throws(()=>annualGas(rows,'2026-12-22',gas,heat.replace('Alabama','Alaska')));
 assert.throws(()=>annualGas(rows,'2026-12-22',gas,heat.replace('2025','2026')));
});
test('fixed dual fuel tariffs reject incomplete regions, duplicate tables and changed exit conditions',()=>{
 const regions=['East Midlands','Eastern England','London','Merseyside and North Wales','North East England','North Scotland','North West England','South East England','South Scotland','South Wales','South West England','Southern England','West Midlands','Yorkshire'];
 const html='Green Fixed: 13 months Fixed energy tariff from ScottishPower £50 exit fee per fuel Gas and electricity by monthly Direct Debit 2,500 kWh of electricity and 9,500 kWh of gas a year. On sale at this price since 15 December. Monthly Direct Debit only. Paperless bills. Updated on 15 Dec 2026 Prices where you live Region Typical £/year Electric p/kWh Standing p/day Gas p/kWh Standing p/day '+
   regions.map(x=>x+' 2,042 32.00 50.00 10.00 30.00 ').join('')+'Economy 7 rates';
 const run=t=>parseFixed(t,false,'2026-12-22');
 assert.equal(run(html).byRegion.size,11);
 for(const bad of [html+html,html.replace('£50','£90'),html.replace('32.00','29.00'),html.replace('London','Wales')])assert.throws(()=>run(bad));
 assert.throws(()=>parseFixed(html,false,'2027-03-22'));
 assert.equal(fixedGroups(data(),'2026-12-22').flatMap(g=>g.records).length,44);
});
test('E.ON tariff identities, regional areas and quarterly terms must match',()=>{
 const jobs=eonJobs(data(),'2026-12-22');
 assert.equal(new Set(jobs.flatMap(j=>j.urls)).size,44);
 for(const j of jobs){
  assert(j.urls.every(url=>url.startsWith('https://api.eonnext-kraken.energy/')));
  assert.equal(j.p.source,j.urls[1]);
  const copy=structuredClone(j.p);
  assert.throws(()=>j.apply(copy,[{results:[]},{results:[]}]));
  assert.deepEqual(copy,j.p);
 }
});
