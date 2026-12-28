import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {matchesDocument,corroborate} from './secondary.mjs';
const data=JSON.parse(fs.readFileSync(new URL('../fair-data-v2.json',import.meta.url)));
const c=data.providers.NZ.water.find(p=>p.name==='Christchurch City Council'),d=data.providers.AU.internet.find(p=>p.name==='Dodo');
const day='2026-12-28',ccc='NZ/water/'+c.name,dd='AU/internet/Dodo';
const rate='In 2026/27, the targeted rate for water supply is 0.073559 cents per dollar of capital value (full charge)';
test('official full charge must match year, property value and water amount without changing expiry',async()=>{
 const before=structuredClone(c);
 assert(matchesDocument(ccc,c,day,rate));
 for(const s of [rate+rate,rate.replace('2026','2027'),rate.replace('073559','073579'),rate.replace('full','half')])assert(!matchesDocument(ccc,c,day,s));
 const ok=()=>Promise.resolve(new Response(rate));
 assert(await corroborate(ccc,c,day,Error('HTTP 403'),()=>{},ok));
 assert.equal(await corroborate(ccc,c,day,Error('Unexpected water price change'),()=>{},ok),null);
 assert.equal(await corroborate(ccc,c,day,Error('HTTP 403'),()=>{},()=>Promise.resolve(new Response('',{status:403}))),null);
 assert.equal(await corroborate(ccc,c,'2027-07-01',Error('HTTP 403'),()=>{},ok),null);
 assert.deepEqual(c,before);
});
test('Dodo summary requires the exact tiers and matching regular monthly and BYO prices',()=>{
 const fees='$66.99 $73.99 $87.99 $92.99 $92.99 $99.99 $109.99 ';
 const table='Everyday NBN25 Value NBN50/ Fixed Wireless Plus Fast NBN100 Fast Plus NBN500 Superfast NBN750 Ultrafast NBN1000 Available technologies All Pre-paid Monthly Access Fee '+fees+'Min Cost – 1 mth term 2 with BYO Modem '+fees+'Optional Modem TP';
 assert(matchesDocument(dd,d,day,table));
 for(const s of [table+table,table.replace('73.99','71.99'),table.replaceAll('73.99','70.99'),table.replace('NBN25','NBN15')])assert(!matchesDocument(dd,d,day,s));
});
test('an unreviewed document cannot confirm Whangārei',()=>{
 const p=data.providers.NZ.water.find(p=>p.name==='Whangārei District Council');
 assert(!matchesDocument('NZ/water/'+p.name,p,day,Buffer.from('unreviewed file')));
});
