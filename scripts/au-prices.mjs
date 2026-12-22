import assert from 'node:assert/strict';

const round = n => Number(n.toFixed(9));

// Australian Energy Regulator product reference data uses dollars before GST.
// Only handle the metering and discount types FAIR can calculate from usage.
export function calculate(data, key, service, day) {
  const {brand, planId, network, postcode} = key;
  assert.equal(data.brand, brand);
  assert.equal(data.planId, planId);
  assert.equal(data.customerType, 'RESIDENTIAL');
  assert.equal(data.fuelType, service.toUpperCase());
  assert(data.geography.includedPostcodes.includes(postcode));
  assert(data.geography.distributors.includes(network));
  assert(data.effectiveFrom.slice(0,10) <= day);
  if (data.effectiveTo) assert(day < data.effectiveTo.slice(0,10));
  const tariff = data[service+'Contract'];
  assert.equal(tariff.pricingModel,'SINGLE_RATE');
  assert(!tariff.controlledLoad?.length && !tariff.demandCharges?.length);
  const period = tariff.tariffPeriod[0];
  for (const other of tariff.tariffPeriod.slice(1)) {
    assert.equal(other.dailySupplyCharge,period.dailySupplyCharge);
    assert.equal(other.singleRate.period,period.singleRate.period);
    assert.deepEqual(other.singleRate.rates,period.singleRate.rates);
  }
  assert.equal(period.rateBlockUType,'singleRate');
  assert.equal(period.dailySupplyChargeType,'SINGLE');
  assert(+period.dailySupplyCharge > 0);
  const discounts = (tariff.discounts || []).filter(d=>d.type!=='CONDITIONAL');
  assert(discounts.length<=1);
  let discount = 0;
  if (discounts.length) {
    const d = discounts[0];
    assert.equal(d.type,'GUARANTEED');
    assert.equal(d.methodUType,'percentOfBill');
    discount = Number(d.percentOfBill.rate);
    assert(discount>0 && discount<1);
  }
  const withTax = n=>round(Number(n)*1.1*(1-discount));
  const {rates,period:duration} = period.singleRate;
  assert(rates.length && rates.every(x=>+x.unitPrice>0));
  const answer = {unit:service==='gas'?'MJ':'kWh',dailyCharge:withTax(period.dailySupplyCharge),
    monthlyFee:0,unitRate:withTax(rates[0].unitPrice)};
  // Each volume is the size of the next block. Normalise to a 30-day period
  // with uniform usage. A two-month allowance is split across two months.
  if (rates.some(r=>+r.unitPrice!==+rates[0].unitPrice)) {
    assert(service==='gas' && ['P1D','P2M'].includes(duration));
    let threshold=0;
    answer.bands=[];
    for (let i=1;i<rates.length;i++) {
      assert(+rates[i-1].volume>0);
      threshold+=Number(rates[i-1].volume)*(duration==='P1D'?30:0.5);
      if (+rates[i].unitPrice!==+rates[i-1].unitPrice)
        answer.bands.push({above:round(threshold),unitRate:withTax(rates[i].unitPrice)});
    }
  }
  return {charges:answer,discount, duration};
}
