import {createHash} from 'node:crypto';
const pages=new Map([
 ['AU/internet/Dodo','https://www.dodo.com/plan-summaries/nbn-cis'],
 ['NZ/water/Christchurch City Council','https://ccc.govt.nz/services/rates-and-valuations/setting-rates-and-valuations/setting-rates'],
 ['NZ/water/Whangārei District Council','https://www.wdc.govt.nz/files/assets/public/v/11/documents/services/property/rates/rates-assessment-sheet.pdf']
]);
const digest='1ed54060e5ed9b0860b72a4b12b2ad869ea170493febb20f5c2367a0fceff0ad';
const labels=['Everyday · nbn 25/10','Value · nbn 50/20','Fast · nbn 100/20','Fast Plus · nbn 500/50','Superfast · nbn 750/50','Ultrafast · nbn 1000/100'];
export function matchesDocument(id,p,day,bytes){
 const r=p.detailedRates??p;
 if(!pages.has(id)||!id.endsWith('/'+p.name)||day>r.reviewBy||day<r.checkedAt||p.nextRates?.length)return false;
 const plan=r.plans[0];
 if(p.name==='Whangārei District Council'){
  // Reviewed official 2026–27 assessment sheet, page 2. Any replacement
  // file needs a fresh human review, even when the URL stays the same.
  return day<='2027-06-30'&&day>='2026-07-01'&&plan.name==='Water usage only'&&
   plan.unit==='m³'&&plan.unitRate===4.38&&plan.monthlyFee===0&&plan.dailyCharge===0&&
   r.plans.length===1&&createHash('sha256').update(bytes).digest('hex')===digest;
 }
 const text=Buffer.from(bytes).toString('utf8').replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>/gi,' ')
   .replace(/&nbsp;|&#160;|\s/g,' ').replace(/ +/g,' ');
 if(p.name==='Christchurch City Council'){
  const rows=[...text.matchAll(/In 2026\/27, the targeted rate for water supply is ([\d.]+) cents per dollar of capital value \(full charge\)/g)];
  return rows.length===1&&day>='2026-07-01'&&day<='2027-06-30'&&r.plans.length===1&&
   r.tagline.includes('$845,000')&&plan.name==='2026/27 · Council example'&&
   Math.round(Number(rows[0][1])*845000)===Math.round(plan.monthlyPrice*1200);
 }
 const table=text.split('Everyday NBN25 Value NBN50/ Fixed Wireless Plus Fast NBN100 Fast Plus NBN500 Superfast NBN750 Ultrafast NBN1000 ');
 if(table.length!==2||r.plans.length!==labels.length)return false;
 const match=table[1].match(/^[^$]{1,250}Pre-paid Monthly Access Fee ((?:\$\d+\.\d\d ){7})Min Cost . 1 mth term 2 with BYO Modem ((?:\$\d+\.\d\d ){7})Optional Modem /);
 if(!match||match[1]!==match[2])return false;
 const prices=match[1].trim().split(' ').slice(1).map(x=>Number(x.slice(1)));
 return labels.every((name,i)=>r.plans[i].name===name&&prices[i]===r.plans[i].monthlyPrice);
}
export async function corroborate(id,p,day,error,budget,read=fetch){
 const url=pages.get(id);
 if(!url)return null;
 const unavailable=/^HTTP (403|404|50[0234])$|^Source requests human verification$/.test(error.message);
 const movedTable=id==='NZ/water/Christchurch City Council'&&error.message.startsWith('Missing or ambiguous Christchurch annual charges table');
 if(!unavailable&&!movedTable)return null;
 try{
  budget();
  const r=await read(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!r.ok||Number(r.headers.get('content-length'))>2500000)return null;
  const b=await r.arrayBuffer();
  if(b.byteLength<=2500000&&matchesDocument(id,p,day,b))return url;
 }catch{ /* Keep the primary failure in the published review queue. */ }
 return null;
}
