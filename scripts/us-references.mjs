import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

export const power='https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_a';
export const gas='https://www.eia.gov/dnav/ng/ng_pri_sum_a_epg0_prs_dmcf_a.htm';
export const heat='https://www.eia.gov/dnav/ng/ng_cons_heat_a_epg0_vgth_btucf_a.htm';
const months='January February March April May June July August September October November December'.split(' ');
const date=ms=>new Date(ms).toISOString().slice(0,10);
const plus=(day,n)=>date(Date.parse(day)+n*86400000);
function period(month,year){
 const index=months.findIndex(x=>x===month||x.slice(0,3)===month);
 assert(index>=0&&/^\d{4}$/.test(year));
 return date(Date.UTC(+year,index,1));
}
function update(b,day,label,value,end){
 assert(b.checkedAt<=day&&b.startsAt<=day&&b.unitRate>0&&b.dailyCharge===0&&b.monthlyFee===0);
 assert(value>0&&Math.abs(value/b.unitRate-1)<=0.25,'Unusual change in '+b.regions[0]+' '+b.utility);
 assert(end>=day,'No current publication');
 if(b.label!==label||value!==b.unitRate||b.reviewBy<=plus(day,21)||b.reviewBy>end){
  Object.assign(b,{label,unitRate:value,checkedAt:day,reviewBy:end});
 }
}
export function monthlyPower(rows,day,html){
 const text=html.replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ');
 const headers=[...text.matchAll(/Table 5\.6\.A\. Average Price of Electricity to Ultimate Customers by End-Use Sector, by State, (\w+) (20\d\d) and (20\d\d) \(Cents per Kilowatthour\) Residential Commercial Industrial Transportation All Sectors Census Division and State /g)];
 assert.equal(headers.length,1,'EIA electricity table or units changed');
 const [,month,year,prior]=headers[0],start=period(month,year);
 assert(+year===+prior+1&&start<=day&&day<=plus(start,150),'EIA electricity period out of range');
 const headings=text.slice(headers[0].index+headers[0][0].length);
 assert(headings.startsWith((month+' '+year+' '+month+' '+prior+' ').repeat(5)),'Residential column moved');
 const values=new Map();
 for(const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cells=[...tr[1].matchAll(/<td\b[^>]*>([^<>]*)<\/td>/gi)].map(m=>m[1].trim());
  if(cells.length!==11||!rows.some(r=>r.regions[0]===cells[0]))continue;
  const [name,current]=cells;
  assert(!values.has(name)&&/^\d{1,3}\.\d\d$/.test(current),'Duplicate or invalid residential row');
  values.set(name,Number(current));
 }
 assert(rows.length===51&&values.size===51,'Incomplete US electricity data');
 for(const b of rows){
  const name=b.regions[0],amount=values.get(name);
  assert(b.source===power&&b.utility==='electricity'&&b.unit==='kWh'&&values.delete(name));
  const old=b.label.match(/EIA average residential price, (\w+) (20\d\d)\./);
  assert(old&&start>=period(old[1],old[2]),'Older EIA month');
  const label=name+' · EIA average residential price, '+month.slice(0,3)+' '+year+'. Actual charges vary by utility.';
  update(b,day,label,+(amount/100).toFixed(6),[plus(start,150),plus(day,90)].sort()[0]);
 }
}
function stateSeries(html,isHeat){
 const years=[...html.matchAll(/<th class="Series5">(\d{4})<\/th>/g)].map(m=>m[1]);
 assert(years.length>=2&&new Set(years).size===years.length);
 assert(html.includes(isHeat?'(Btu per Cubic Foot)':'(Dollars per Thousand Cubic Feet, except where noted)'));
 assert(html.includes(isHeat?'Heat Content of Natural Gas Delivered to Consumers':'Average Residential Price'));
 const values=new Map();
 for(const row of html.split('<tr class="DataRow">').slice(1)){
  const name=row.match(/class="DataStub1">([^<]+)<\/td>/)?.[1].trim();
  if(!name)continue;
  const cells=[...row.matchAll(/class="(?:DataB|Current2)">([^<]*)<\/td>/g)].map(m=>m[1].trim());
  assert(!values.has(name)&&cells.length===years.length,'Mismatched state fields');
  values.set(name,cells);
 }
 assert.equal(values.size,51);
 return {values,years};
}
export function annualGas(rows,day,html,heatHtml){
 const p=stateSeries(html,false),h=stateSeries(heatHtml,true);
 const year=p.years.filter(y=>h.years.includes(y)&&y<day.slice(0,4)).sort().at(-1);
 const limit=(+year+2)+'-08-31';
 assert(year&&day<=limit&&rows.length===51,'US gas year or state coverage');
 for(const b of rows){
  const name=b.regions[0];
  const cost=p.values.get(name)?.[p.years.indexOf(year)],btu=h.values.get(name)?.[h.years.indexOf(year)];
  assert(/^\d{1,3}\.\d{2}$/.test(cost)&&/^(?:\d{3}|1,\d{3})$/.test(btu),'Incomplete gas figures for '+name);
  assert(b.source===gas&&b.utility==='gas'&&b.unit==='therms'&&p.values.delete(name)&&h.values.delete(name));
  const therms=Number(btu.replace(',',''))/100;
  assert(therms>=8&&therms<12&&year>=b.label.match(/· (20\d\d) EIA residential average/)?.[1]);
  const label=name+' · '+year+' EIA residential average, $'+cost+' per thousand cubic feet. Approx. '+therms.toFixed(2)+' therms per Mcf. Actual bills vary.';
  update(b,day,label,+(+cost/therms).toFixed(8),[limit,plus(day,90)].sort()[0]);
 }
}

export function usGroups(d,day){
 return ['electricity','gas'].map(utility=>{
  const records=d.benchmarks.filter(r=>r.country==='US'&&r.utility===utility);
  assert.equal(records.length,51);
  return {utility,records,day,urls:utility==='electricity'?[power]:[gas,heat],
    parse:utility==='electricity'?monthlyPower:annualGas};
 });
}
export function validateReferences(before,after){
 assert.equal(before.length,after.length);
 for(const [i,b] of before.entries()){
  const n=after[i];
  if(isDeepStrictEqual(n,b))continue;
  assert(b.country==='US'&&b.regions.length===1&&[power,gas].includes(b.source));
  const {checkedAt,reviewBy,label,unitRate}=n;
  assert.deepEqual(n,{...b,checkedAt,reviewBy,label,unitRate});
  assert(checkedAt>=b.checkedAt&&reviewBy>=checkedAt&&label.startsWith(b.regions[0]+' · ')&&unitRate>0);
 }
}
