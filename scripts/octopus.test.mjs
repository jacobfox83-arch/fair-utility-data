import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gbRate} from './octopus.mjs';

// API uses an exclusive end, whereas FAIR stores the last valid local date.
const winter='2027-01-01T00:00:00Z',spring='2027-03-31T23:00:00Z',
  summer='2027-06-30T23:00:00Z', autumn='2027-09-30T23:00:00Z',
  newYear='2028-01-01T00:00:00Z', nextSpring='2028-03-31T23:00:00Z';
const record=(valid_from,valid_to,value_inc_vat)=>({
  valid_from,valid_to,value_inc_vat,payment_method:'DIRECT_DEBIT'
});
const provider=()=>({
  name:'Octopus Energy · London',regions:['London'],supplies:['gas'],
  website:'https://octopus.energy/quote/',source:'https://octopus.energy/quote/all-current-and-historical-energy-tariffs/',
  checkedAt:'2027-01-02',reviewBy:'2027-03-21',tagline:'London tariff area · Direct Debit.',
  plans:[{name:'Flexible Octopus',unit:'kWh',unitRate:0.1113735,dailyCharge:0.29226435,
    monthlyFee:0,features:['Tariff G-1R-VAR-22-11-01-C.']}]
});
const two=()=>[
  [record(spring,null,30),record(winter,spring,29.226435)],
  [record(winter,spring,11.13735),record(spring,null,10)]
];
function rejects(p,day,parts) {
  const before=structuredClone(p);
  assert.throws(()=>gbRate(p,day,parts));
  assert.deepEqual(p,before,'a failed update must leave the entire provider unchanged');
}

test('Octopus stages a complete new quarter without overwriting today, then promotes it once',()=>{
  const p=provider(),parts=two();
  parts[0].push({...record(spring,null,999),payment_method:'NON_DIRECT_DEBIT'});
  Object.assign(parts[1][1],{source:'https://invalid.example/',name:'Replacement',unit:'USD',value_exc_vat:1});
  gbRate(p,'2027-03-22',parts);
  assert.equal(p.reviewBy,'2027-03-31');
  assert.equal(p.plans[0].unitRate,0.1113735);
  const future=p.nextRates[0];
  assert.equal(future.startsAt,'2027-04-01');
  assert.equal(future.reviewBy,'2027-06-30');
  assert.equal(future.checkedAt,'2027-03-22');
  assert.equal(future.source,provider().source);
  assert.deepEqual(future.plans,[{...provider().plans[0],unitRate:0.1,dailyCharge:0.3}]);
  const scheduled=structuredClone(p);
  gbRate(p,'2027-03-31',parts);
  assert.deepEqual(p,scheduled);
  gbRate(p,'2027-04-01',parts);
  assert.equal(p.startsAt,'2027-04-01');
  assert.equal(p.reviewBy,'2027-06-30');
  assert.deepEqual(p.plans,future.plans);
  assert(!('nextRates' in p));
  const active=structuredClone(p);
  gbRate(p,'2027-06-30',parts);
  assert.deepEqual(p,active);
  rejects(p,'2027-03-31',parts);
  rejects(p,'2027-07-01',parts); // A stale open-ended price must expire.
});

test('a previously reviewed large move is checked against its own period',()=>{
  const p=provider();
  const old='2026-09-30T23:00:00Z';
  p.checkedAt='2026-12-22';
  p.nextRates=[{startsAt:'2027-01-01',tagline:p.tagline,checkedAt:p.checkedAt,
    reviewBy:p.reviewBy,plans:structuredClone(p.plans),source:p.source}];
  p.plans[0].unitRate=0.08146215;
  p.plans[0].dailyCharge=0.2924082;
  p.reviewBy='2026-12-31';
  const data=[[record(old,winter,29.24082),record(winter,null,29.226435)],
    [record(old,winter,8.146215),record(winter,null,11.13735)]];
  gbRate(p,'2026-12-23',data);
  assert.equal(p.nextRates[0].reviewBy,'2027-03-31');
  rejects(p,'2026-12-24',data.map(a=>a.slice(0,1)));
  gbRate(p,'2027-01-07',data);
  assert.equal(p.plans[0].unitRate,0.1113735);
  assert(!p.nextRates);
});

test('every component and interval must validate before a correction is committed',()=>{
  for(const alter of [
    x=>x[0].shift(), x=>x[1].push(x[1][1]),
    x=>x[1][0].payment_method='NON_DIRECT_DEBIT',
    x=>x[1][1].valid_from='2027-04-01T00:00:00Z',
    x=>x[1][1].valid_from='2027-03-31T23:00:01Z',
    x=>x[1][1].valid_from='2027-03-31',
    x=>x[1][1].valid_from='2027-02-30T00:00:00Z',
    x=>x[0][0].valid_to=summer, x=>x[0][1].valid_to=null,
    x=>x[1][1].valid_to='2027-05-31T23:00:00Z',
    x=>delete x[1][1].valid_to,
    x=>x[1][1].value_inc_vat='10', x=>x[0][0].value_inc_vat=NaN,
    x=>x[1][1].value_inc_vat=0, x=>x[1][1].value_inc_vat=14,
    x=>x[0][0].value_inc_vat=20,
  ]) {
    const parts=two();
    parts[0][1].value_inc_vat=30; // valid current correction plus a bad second charge
    alter(parts);
    rejects(provider(),'2027-03-20',parts);
  }
  rejects(provider(),'2027-02-29',two());
  rejects(provider(),'2027-01-01',two());
  rejects(provider(),'2027-01-02',two().slice(0,1));
});

test('an unattended feed crosses both DST changes, the year boundary and leap day',()=>{
  const p=provider();
  const dates=[winter,spring,summer,autumn,newYear,nextSpring];
  const ends=['2027-03-31','2027-06-30','2027-09-30','2027-12-31','2028-03-31','2028-06-30'];
  const runDays=['2027-01-15','2027-04-01','2027-07-01','2027-10-01','2028-02-29','2028-04-03'];
  for(let i=0;i<dates.length;i++){
    const parts=[30,11].map(base=>dates.slice(0,i+1).map((stamp,k)=>
      record(stamp,k===i ? null : dates[k+1],base+k)));
    gbRate(p,runDays[i],parts);
    assert.equal(p.checkedAt,runDays[i]);
    assert.equal(p.reviewBy,ends[i]);
    assert.equal(p.plans[0].unitRate,(11+i)/100);
    assert.equal(p.plans[0].dailyCharge,(30+i)/100);
    assert(!p.nextRates);
  }
});
