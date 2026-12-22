import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {calculate} from './au-prices.mjs';

const key={brand:'agl',planId:'AGL1055859MRE4@EME',network:'Ausgrid',postcode:'2000'};
const fixture=()=>({brand:key.brand,planId:key.planId,customerType:'RESIDENTIAL',fuelType:'ELECTRICITY',
  geography:{distributors:['Ausgrid'],includedPostcodes:['2000']},effectiveFrom:'2026-12-09',
  electricityContract:{pricingModel:'SINGLE_RATE',tariffPeriod:[{
    dailySupplyChargeType:'SINGLE',dailySupplyCharge:'1.3597',rateBlockUType:'singleRate',
    singleRate:{period:'P1Y',rates:[{unitPrice:'0.2711',volume:3900},{unitPrice:'0.2711'}]}
  }]}});
const run=d=>calculate(d,key,'electricity','2026-12-22').charges;

test('single rate includes GST once and handles identical bands',()=>{
 const r=run(fixture());
 assert.equal(r.dailyCharge,1.49567);
 assert.equal(r.unitRate,0.29821);
 assert.equal((r.dailyCharge*30+r.unitRate*600).toFixed(2),'223.80');
});
test('discounts and tier thresholds apply to a 30-day bill',()=>{
 const d=fixture();d.fuelType='GAS';d.gasContract=d.electricityContract;
 d.gasContract.discounts=[{type:'GUARANTEED',methodUType:'percentOfBill',percentOfBill:{rate:0.2}}];
 d.gasContract.tariffPeriod[0].singleRate={period:'P1D',rates:[{volume:10,unitPrice:0.05},{volume:20,unitPrice:0.04},{unitPrice:0.03}]};
 const r=calculate(d,key,'gas','2026-12-22').charges;
 assert.equal(r.unitRate,0.044);
 assert.deepEqual(r.bands,[{above:300,unitRate:0.0352},{above:900,unitRate:0.0264}]);
});
test('reject an incorrect network, expired tariff or unsupported calculation',()=>{
 for(const modify of [x=>x.geography.distributors=['Other'],x=>x.effectiveTo='2026-12-22',
   x=>x.electricityContract.pricingModel='TIME_OF_USE',
   x=>x.electricityContract.tariffPeriod[0].singleRate.rates[1].unitPrice='0.32']){
  const d=fixture();modify(d);assert.throws(()=>run(d));
 }
});
function checkDamagedFeed(d,pattern){
 const file=fileURLToPath(new URL('./check-prices.mjs',import.meta.url));
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'fair-check-'));
 try {
  fs.mkdirSync(path.join(tmp,'scripts'));
  for(const f of ['coverage','references','providers'])fs.copyFileSync('scripts/'+f+'.json',path.join(tmp,'scripts/'+f+'.json'));
  fs.writeFileSync(path.join(tmp,'fair-data-v2.json'),JSON.stringify(d));
  const check=spawnSync(process.execPath,[file],{cwd:tmp,encoding:'utf8',env:{...process.env,GITHUB_STEP_SUMMARY:''}});
  assert.equal(check.status,1);
  assert.match(check.stderr,pattern);
 }finally{
  for(const f of ['scripts/coverage.json','scripts/references.json','scripts/providers.json','fair-data-v2.json'])fs.rmSync(path.join(tmp,f),{force:true});
  fs.rmdirSync(path.join(tmp,'scripts'));fs.rmdirSync(tmp);
 }
}
test('a state with named retailers but no prices must fail',()=>{
 const d=JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
 for(const p of d.providers.AU.electricity.filter(x=>x.regions.includes('New South Wales'))){
  delete p.source;delete p.checkedAt;delete p.reviewBy;delete p.detailedRates;
  p.plans=[{name:'Ask for a quote',quoteOnly:true,features:[]}];
 }
 checkDamagedFeed(d,/New South Wales has no electricity price/);
});
test('calculator estimates cannot silently disappear',()=>{
 const d=JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
 d.benchmarks=d.benchmarks.filter(r=>r.country!=='US'||r.utility!=='gas');
 checkDamagedFeed(d,/Missing current reference US\/Alabama\/gas/);
});
test('another priced provider cannot mask the loss of one retailer',()=>{
 const d=JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
 d.providers.AU.internet.find(p=>p.name==='Starlink').name='Different ISP';
 checkDamagedFeed(d,/AU\/Victoria\/internet\/Starlink lost prices/);
});
test('a provider losing one of several priced plans is detected',()=>{
 const d=JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
 d.providers.AU.internet.find(p=>p.name==='Starlink').plans.pop();
 checkDamagedFeed(d,/AU\/Victoria\/internet\/Starlink lost prices/);
});
test('US provider averages must reconcile with their source',()=>{
 const d=JSON.parse(fs.readFileSync('fair-data-v2.json','utf8'));
 d.providers.US.gas.find(p=>p.eia).plans[0].unitRate*=10;
 checkDamagedFeed(d,/sales average differs/);
});
