import assert from 'node:assert/strict';
import {directDebitRate} from './octopus.mjs';

const areas={'London':'C','South East':'J','South West':'L','West Midlands':'E','East Midlands':'B',
 'North West':'G','North East':'F',Yorkshire:'M','East of England':'A',Scotland:'N',Wales:'K'};

export function eonJobs(d,day){
 const jobs=[];
 for(const service of ['electricity','gas']){
  for(const [region,area] of Object.entries(areas)){
   const name='E.ON Next · '+({Scotland:'South Scotland',Wales:'South Wales'}[region]||region);
   const p=d.providers.UK[service].find(r=>r.name===name);
   assert(p&&p.regions.length===1&&p.regions[0]===region&&p.supplies.length===1&&p.supplies[0]===service);
   const tariff=(service==='gas'?'G':'E')+'-1R-NEXT_FLEX-'+area;
   const base='https://api.eonnext-kraken.energy/v1/products/NEXT_FLEX/'+service+'-tariffs/'+tariff+'/';
   const urls=['standing-charges','standard-unit-rates'].map(k=>base+k+'/?page_size=14');
   const planName='Next Flex · standard '+service;
   jobs.push({code:'UK',service,day,p,urls,apply(copy,values){
    assert.equal(copy.name,name);
    assert.deepEqual(copy.regions,[region]);
    assert.deepEqual(copy.supplies,[service]);
    for(const r of [copy,...(copy.nextRates||[])]){
     assert.equal(r.source,urls[1]);
     assert.equal(r.plans[0].name,planName);
    }
    directDebitRate(copy,day,values.map(v=>v.results),planName);
   }});
  }
 }
 return jobs;
}
