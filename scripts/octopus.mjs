import assert from 'node:assert/strict';

const london = new Intl.DateTimeFormat('en-GB', {
  timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
});
const dateKey = ms => new Date(ms).toISOString().slice(0,10);
function quarter(day, offset=0) {
  assert(typeof day==='string' && /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && dateKey(Date.parse(day))===day, 'invalid UK calendar day');
  const year=Number(day.slice(0,4)), month=Number(day.slice(5,7));
  const first=3*(Math.floor((month-1)/3)+offset);
  return {start:dateKey(Date.UTC(year,first,1)), end:dateKey(Date.UTC(year,first+3,0)),
    until:dateKey(Date.UTC(year,first+3,1))};
}

// The API uses UTC instants. Midnight in Britain is 23:00Z on the previous
// date in summer, and 00:00Z in winter. Reject rounded or ambiguous stamps.
function boundary(stamp) {
  assert(typeof stamp==='string' && /^\d{4}-\d\d-\d\dT\d\d:00:00(?:\.0{1,6})?Z$/.test(stamp),
    'expected a UTC tariff boundary');
  const time=new Date(stamp);
  assert(Number.isFinite(time.valueOf()) && time.toISOString().slice(0,19)===stamp.slice(0,19),
    'invalid tariff timestamp');
  const t=Object.fromEntries(london.formatToParts(time).map(x=>[x.type,x.value]));
  assert(t.hour==='00' && t.minute==='00' && t.second==='00','expected London midnight');
  return [t.year,t.month,t.day].join('-');
}

function periods(rows, current) {
  assert(Array.isArray(rows),'missing UK price list');
  const result=new Map();
  for(const row of rows) {
    if(row.payment_method!=='DIRECT_DEBIT') continue;
    const start=boundary(row.valid_from);
    const until=row.valid_to===null ? null : boundary(row.valid_to);
    assert(!until || start<until,'empty tariff period');
    if(until && until<=current.start) continue;
    const q=quarter(start);
    assert(start===q.start && (!until || until===q.until), 'expected a complete calendar quarter');
    assert(start>=current.start, 'stale open-ended tariff');
    assert(!result.has(start),'duplicate Direct Debit price');
    const value=row.value_inc_vat;
    assert(Number.isFinite(value) && value>0,'invalid VAT-inclusive price');
    result.set(start, {until, amount:Number((value/100).toFixed(9))});
  }
  return result;
}

function rateFor(q, table, baseline, day, planName) {
  const [standing,unit]=table.map(map=>map.get(q.start));
  assert(standing && unit,'need both Direct Debit charges for '+q.start);
  assert.equal(standing.until,unit.until,'mismatched tariff boundaries');
  const old=baseline.plans[0];
  assert(baseline.plans.length===1 && old.name===planName && old.unit==='kWh' &&
    old.monthlyFee===0 && !old.bands && !old.quoteOnly, 'unexpected UK tariff');
  const prices={dailyCharge:standing.amount,unitRate:unit.amount};
  for(const [key,amount] of Object.entries(prices)) {
    const prior=old[key];
    assert(Number.isFinite(prior) && prior>0 && amount>0 &&
      amount>=prior*0.8-1e-12 && amount<=prior*1.2+1e-12, 'unusual UK '+key+' change');
  }
  const unchanged=old.dailyCharge===prices.dailyCharge && old.unitRate===prices.unitRate &&
    baseline.reviewBy===q.end && baseline.checkedAt;
  // An API null end date is not evidence for another quarter.
  return {startsAt:q.start,checkedAt:unchanged ? baseline.checkedAt : day,
    reviewBy:q.end, source:baseline.source, tagline:baseline.tagline, plans:[{...old,...prices}]};
}

// parts = [standing-charges.results, standard-unit-rates.results], both
// fetched from the same allowlisted region, fuel and tariff by sourceJobs.
// Stage all validated future periods but promote only on UK calendar dates.
export function gbRate(p, day, parts) {
  return directDebitRate(p,day,parts,'Flexible Octopus');
}

export function directDebitRate(p, day, parts, planName) {
  assert(Array.isArray(parts) && parts.length===2,'expected two UK price lists');
  const current=quarter(day);
  const table=parts.map(rows=>periods(rows,current));
  const keys=[...table[0].keys()].sort();
  assert.deepEqual(keys,[...table[1].keys()].sort(),'incomplete UK quarter');
  assert(keys.length && keys[0]===current.start,'missing current UK quarter');
  const prior=[p,...(p.nextRates||[])];
  for(const r of prior) {
    assert(!r.checkedAt || r.checkedAt<=day,'cannot roll back a newer verification');
    if(r.startsAt && r.startsAt>day)
      assert(keys.includes(r.startsAt),'published future rate missing from API');
  }
  assert(!p.startsAt || p.startsAt<=day,'cannot roll back an active quarter');
  const anchor=prior.filter(r=>!r.startsAt || r.startsAt<=day).at(-1);
  const verified=[];
  for(const [i,start] of keys.entries()) {
    const q=quarter(day,i);
    assert.equal(start,q.start,'gap in UK quarters');
    if(i>0) assert(table[0].get(keys[i-1]).until===start,'overlapping UK quarters');
    // A manually checked change may exceed 20% between quarters. Check a
    // correction against that exact period; a new period against its predecessor.
    const previous=prior.find(r=>r.startsAt===start) || verified.at(-1) || anchor;
    verified.push(rateFor(q,table,previous,day,planName));
  }
  const [now,...next]=verified;
  // Retain the original undated base shape when refreshing the same quarter.
  if(!p.startsAt && p.reviewBy>=current.start && p.reviewBy<=current.end) delete now.startsAt;
  Object.assign(p,now);
  if(next.length) p.nextRates=next;
  else delete p.nextRates;
}
