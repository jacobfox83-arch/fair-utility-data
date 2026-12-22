import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sourceJobs,ausRate,gbRate,canadaGas,nzSubscription,approvedChanges,validateTransition} from './publish-rates.mjs';

const data=()=>JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
const changes=()=>JSON.parse(fs.readFileSync('scripts/approved-rates.json','utf8'));
test('only the reviewed public sources can supply automatic prices',()=>{
 const jobs=sourceJobs(data(),'2026-12-23','2026-12-22');
 assert.equal(jobs.length,136);
 for(const j of jobs)for(const url of j.urls){
  assert(['cdr.energymadeeasy.gov.au','api.oegb-kraken.energy','naturalgasnb.com','www.fortisbc.com','rocketmobile.co.nz','www.skinny.co.nz'].includes(new URL(url).hostname));
  assert(url.startsWith('https://'));
 }
});
test('only regular mobile fees apply and a changed speed cannot substitute for a plan',()=>{
 const p=data().providers.NZ.mobile.find(p=>p.name==='Rocket Mobile');
 const html='Rocket Plan - HD $30 /mth for 6 mths* LIMITED TIME OFFER $42 /mth Upfront monthly Unlimited Data at 10Mbps Rocket Plus Plan - H $45 /mth Upfront monthly Unlimited Data at 40Mbps Rocket Max Plan - M $75 /mth Upfront monthly Unlimited Data at Max Speed';
 nzSubscription(p,html,'2026-12-23');
 assert.equal(p.plans[0].monthlyPrice,42);
 assert.throws(()=>nzSubscription(p,html.replace('40Mbps','20Mbps'),'2026-12-23'));
});
test('Skinny uses a 30-day billing cycle and ignores bundle discounts',()=>{
 const p=data().providers.NZ.internet.find(p=>p.name==='Skinny');
 const html='60GB $ 30 /30 days Usually $46 300GB $ 40 /30 days Usually $50 Unlimited $ 45 /30 days Usually $55';
 nzSubscription(p,html,'2026-12-23');
 assert.equal(p.plans[0].monthlyPrice,46.64);
 assert.match(p.plans[0].name,/\$46/);
 assert.throws(()=>nzSubscription(p,html+' 60GB $ 20 /30 days Usually $48','2026-12-23'));
});
test('automatic prices cannot change regions or unrelated content',()=>{
 const d=data(),copy=structuredClone(d);
 copy.providers.NZ.gas[0].regions.pop();
 assert.throws(()=>validateTransition(d,copy));
 const other=structuredClone(d);other.sponsor={enabled:true};
 assert.throws(()=>validateTransition(d,other));
});
test('AER bill arithmetic rejects a changed plan or implausible price',()=>{
 const p={aer:{brand:'agl',planId:'AGL1@EME',postcode:'2000',network:'Ausgrid'},reviewBy:'2027-02-15',
  plans:[{unit:'kWh',monthlyFee:0,unitRate:0.33,dailyCharge:1.1,features:[]}]};
 const raw={...p.aer,customerType:'RESIDENTIAL',fuelType:'ELECTRICITY',geography:{includedPostcodes:['2000'],distributors:['Ausgrid']},
 effectiveFrom:'2026-10-01',electricityContract:{pricingModel:'SINGLE_RATE',tariffPeriod:[{dailySupplyCharge:'1',dailySupplyChargeType:'SINGLE',rateBlockUType:'singleRate',singleRate:{rates:[{unitPrice:'.31'}]}}]}};
 const use=()=>ausRate(p,'electricity',raw,'2026-12-22');
 use();assert.equal(p.plans[0].unitRate,0.341);
 const before=structuredClone(p);
 raw.electricityContract.tariffPeriod[0].singleRate.rates[0].unitPrice='31';
 assert.throws(use);assert.deepEqual(p,before);
 raw.planId='WRONG';assert.throws(use);assert.deepEqual(p,before);
});
test('UK tariff requires a single active direct debit price including VAT',()=>{
 const p={reviewBy:'2026-12-31',plans:[{name:'Flexible Octopus',unit:'kWh',dailyCharge:.3,unitRate:.08,monthlyFee:0}]};
 const make=value_inc_vat=>({valid_from:'2026-09-30T23:00:00Z',valid_to:'2027-01-01T00:00:00Z',payment_method:'DIRECT_DEBIT',value_inc_vat});
 const use=x=>gbRate(p,'2026-12-22',[[make(31)],x]);
 use([make(8.1)]);assert.equal(p.plans[0].unitRate,0.081);
 assert.throws(()=>use([make(8),make(8.1)]));
 assert.throws(()=>use([{...make(8),payment_method:'OTHER'}]));
 assert.throws(()=>use([{...make(8),valid_from:'2027-01-01T00:00:00Z'}]));
});
test('Canadian gas rejects stale or inconsistent monthly charges',()=>{
 const p={name:'Liberty New Brunswick',checkedAt:'2026-12-01',plans:[{unit:'m³',unitRate:.8,dailyCharge:0,monthlyFee:22.50}]};
 const html='Effective January 1, 2027 , the Liberty Utility Gas (LUG) price is $9.00 per GJ. $11.00 x 7 GJ for the cost of distribution. Total cost for January 2027 is $20.00 per GJ for residential customers. Excludes monthly customer charge of $22.50.';
 const run=(source,day)=>canadaGas(p,source,day);
 assert.throws(()=>run(html,'2026-12-22'));
 assert.throws(()=>run(html.replace('$20.00','$21.00'),'2027-01-05'));
 assert.throws(()=>run(html,'2027-02-01'));
 run(html,'2027-01-04');assert.equal(p.plans[0].unitRate,20/25.5);
 assert.equal(p.reviewBy,'2027-01-31');
});
test('BC gas keeps fixed and volumetric charges separate',()=>{
 const p={name:'FortisBC Energy',checkedAt:'2026-12-15',plans:[{unit:'m³',unitRate:.5,dailyCharge:.4,monthlyFee:0}]};
 const html='Mainland and Vancouver Island (Effective January 1, 2027) Basic charge per day $0.4216 Delivery charge per gigajoule (GJ) $8.469 Storage and transport charge per GJ $2.472 Cost of gas per GJ $1.660';
 canadaGas(p,html,'2027-01-02');
 assert.equal(p.plans[0].dailyCharge,.4216);
 assert.equal(p.plans[0].unitRate,12.601/25.5);
 assert.throws(()=>canadaGas(p,html.replace('Mainland and Vancouver Island','Fort Nelson'),'2027-01-02'));
});
test('January water change applies once, on the effective day and only to the reviewed predecessor',()=>{
 const change=changes().find(r=>r.name==='Ville de Québec');
 const p={name:change.name,detailedRates:structuredClone(change.before)}, d={providers:{CA:{water:[p]}}};
 assert.deepEqual(approvedChanges(d,[change],'2026-12-31'),[]);
 assert.equal(p.detailedRates.plans[0].monthlyPrice,386/12);
 assert.deepEqual(approvedChanges(d,[change],'2027-01-01'),[change.name]);
 assert.equal(p.detailedRates.plans[0].monthlyPrice,398/12);
 assert.deepEqual(approvedChanges(d,[change],'2027-01-02'),[]);
 p.detailedRates={...change.before,reviewBy:'2027-03-01'};
 assert.deepEqual(approvedChanges(d,[change],'2027-01-02'),[]);
});
