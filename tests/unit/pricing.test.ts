// Money: rental tiers, 24h billing, LAK conversion, deposit per unit, coupons, discounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getRateForDays, getEffectiveRate, getMinPrice, billableDaysFromMs, toLak, depositPercentFor,
  depositForLine, priceLine, couponPercentFor, orderDiscount, type PricedProduct,
  MIN_PRICE_PER_DAY_USD, raiseToMinimum, tierProblems,
  LAK_ROUND_STEP, roundLakUp, rentalForLine, rentalCapNote, rentalCapPctOf, DEFAULT_RENTAL_CAP_PCT,
} from '../../functions/src/shared/pricing';

const H = 3_600_000;
const P: PricedProduct = { pricePerDay: 10, price3to6: 8, price7to13: 6, price14to29: 5, price30plus: 4, deposit: 50 };
const CFG = { depositPercentByType: { business: 100, resident: 50, residentPlatinum: 25, tourist: 100 } };

test('tier rate by duration (1–2 / 3–6 / 7–13 / 14–29 / 30+)', () => {
  assert.deepEqual([1, 2, 3, 6, 7, 13, 14, 29, 30, 90].map(d => getRateForDays(P, d)), [10, 10, 8, 8, 6, 6, 5, 5, 4, 4]);
});

test('effective rate falls back to the next lower priced tier; unpriced = null', () => {
  const gaps = { ...P, price7to13: 0, price14to29: 0 };
  assert.equal(getEffectiveRate(gaps, 20), 8);
  assert.equal(getEffectiveRate({ ...P, pricePerDay: 0, price3to6: 0, price7to13: 0, price14to29: 0, price30plus: 0 }, 5), null);
  assert.equal(getMinPrice(P), 4);
});

test('24h-block billing: exact day = 1, one minute over = 2, never 0', () => {
  assert.equal(billableDaysFromMs(0, 24 * H), 1);
  assert.equal(billableDaysFromMs(0, 24 * H + 60_000), 2);
  assert.equal(billableDaysFromMs(0, H), 1);
  assert.equal(billableDaysFromMs(0, 0), 1);
});

test('USD → LAK rounded UP to the nearest 5,000', () => {
  assert.equal(LAK_ROUND_STEP, 5000);
  assert.equal(toLak(10, 21_650), 220_000);   // 216,500 → 220,000
  assert.equal(toLak(1, 21_000), 25_000);     // 21,000 → 25,000
  assert.equal(toLak(1, 20_000), 20_000);     // already a multiple: unchanged
  assert.equal(toLak(0.1 + 0.2, 100_000), 30_000, 'float noise never adds a step');
  assert.equal(roundLakUp(0), 0);
});

test('deposit % by customer type and platinum residents; missing config = 100%', () => {
  assert.equal(depositPercentFor('resident', 'gold', CFG), 50);
  assert.equal(depositPercentFor('resident', 'platinum', CFG), 25);
  assert.equal(depositPercentFor('business', 'platinum', CFG), 100);
  assert.equal(depositPercentFor(undefined, undefined, CFG), 100);
  assert.equal(depositPercentFor('resident', 'gold', null), 100);
});

test('deposit is PER UNIT, rounded first, then × quantity', () => {
  const d = depositForLine(33, 21_650, 50, 3);
  assert.equal(d.depositPerUnit, 360_000); // 33 × 50% × 21,650 = 357,225 → rounded UP once: 360,000
  assert.equal(d.deposit, d.depositPerUnit * 3);
  assert.equal(depositForLine(33, 21_650, 50, 0).deposit, d.depositPerUnit); // quantity ≥ 1
});

test('priceLine freezes days, LAK daily rate, subtotal and the per-unit deposit', () => {
  const line = priceLine({ product: P, pickupAtMs: 0, returnAtMs: 3 * 24 * H, quantity: 2, exchangeRate: 20_000, depositPercent: 100 })!;
  assert.deepEqual(line, { durationDays: 3, pricePerDay: 160_000, subtotal: 960_000, depositPerUnit: 1_000_000, deposit: 2_000_000, rentalCapped: false, rentalCapPct: 60 });
});

test('rental cap: never more than 60% of the value × quantity (Bosch tool set, baby bed set, 30 days)', () => {
  assert.equal(DEFAULT_RENTAL_CAP_PCT, 60);
  const RATE = 21_000;
  // Bosch 108-piece set: 30+ tier 3.11 USD, value 65.96 USD.
  const bosch: PricedProduct = { pricePerDay: 5.5, price3to6: 4.95, price7to13: 3.93, price14to29: 3.53, price30plus: 3.11, deposit: 65.96, retailPrice: 65.96 };
  const b = rentalForLine({ product: bosch, days: 30, quantity: 1, exchangeRate: RATE, capPct: 60 })!;
  assert.equal(b.pricePerDay, 70_000);              // 3.11 × 21,000 = 65,310 → 70,000
  assert.equal(b.uncappedSubtotal, 2_100_000);
  assert.equal(b.subtotal, 835_000);                // 60% × 65.96 = 39.576 USD = 831,096 → 835,000
  assert.equal(b.capped, true);
  assert.equal(rentalForLine({ product: bosch, days: 30, quantity: 2, exchangeRate: RATE, capPct: 60 })!.subtotal, 1_670_000, '× quantity');
  // Travel baby bed set (sum of its 3 items): 30+ = 7.37 USD/day, value 225.36 USD.
  const bed: PricedProduct = { pricePerDay: 13, price3to6: 11.48, price7to13: 9.28, price14to29: 8.35, price30plus: 7.37, deposit: 225.36, retailPrice: 225.36 };
  const k = rentalForLine({ product: bed, days: 30, quantity: 1, exchangeRate: RATE, capPct: 60 })!;
  assert.equal(k.uncappedSubtotal, 155_000 * 30);
  assert.equal(k.subtotal, 2_840_000);              // 135.216 USD = 2,839,536 → 2,840,000
  // A short rental is far below the cap; no value = no cap.
  assert.equal(rentalForLine({ product: bed, days: 3, quantity: 1, exchangeRate: RATE, capPct: 60 })!.capped, false);
  assert.equal(rentalForLine({ product: { ...bosch, retailPrice: null }, days: 30, quantity: 1, exchangeRate: RATE, capPct: 60 })!.capped, false);
  // priceLine (createReservations) freezes the capped figures.
  const line = priceLine({ product: bosch, pickupAtMs: 0, returnAtMs: 30 * 24 * H, quantity: 1, exchangeRate: RATE, depositPercent: 100, capPct: 60 })!;
  assert.deepEqual([line.subtotal, line.rentalCapped, line.rentalCapPct, line.pricePerDay], [835_000, true, 60, 70_000]);
  assert.equal(rentalCapNote(60), "Capped at 60% of the item's value");
  assert.equal(rentalCapPctOf({ rentalCapPct: 50 }), 50);
  assert.equal(rentalCapPctOf({ rentalCapPct: 0 }), 60, 'invalid → default');
  assert.equal(rentalCapPctOf(null), 60);
});

test('coupon % comes from config by tier only; invalid = 0', () => {
  const cfg = { couponPercentByTier: { silver: 5, gold: 10, platinum: 150 } };
  assert.equal(couponPercentFor('gold', cfg), 10);
  assert.equal(couponPercentFor('platinum', cfg), 0); // > 100 refused
  assert.equal(couponPercentFor('bronze', cfg), 0);
  assert.equal(couponPercentFor(null, cfg), 0);
});

test('order discount is prorated and sums exactly', () => {
  const d = orderDiscount([100_000, 200_000, 33_000], 10);
  assert.equal(d.total, 33_300);
  assert.equal(d.perLine.reduce((a, b) => a + b, 0), d.total);
  assert.deepEqual(orderDiscount([100_000], 0), { total: 0, perLine: [0] });
});

test('minimum 1 USD a day: raising keeps the tiers non-increasing', () => {
  assert.equal(MIN_PRICE_PER_DAY_USD, 1);
  const r = raiseToMinimum([1.1, 0.94, 0.79, 0.71, 0.63]);
  assert.deepEqual(r.tiers, [1.1, 1, 1, 1, 1]);
  assert.deepEqual(r.raised.map(x => x.label), ['3–6 days', '7–13 days', '14–29 days', '30+ days']);
  assert.ok(r.tiers.every((t, i) => i === 0 || t <= r.tiers[i - 1]));
  assert.deepEqual(raiseToMinimum([2, 1.5, 1, 1, 1]).raised, []);
});

test('tier problems: below the minimum, higher than a shorter tier, empty allowed (not 1–2 days)', () => {
  assert.deepEqual(tierProblems([10, 8, 6, 5, 4]), [null, null, null, null, null]);
  assert.deepEqual(tierProblems([10, 0, 0, 0, 0]), [null, null, null, null, null], 'empty = use the shorter tier');
  assert.equal(tierProblems([0, 0, 0, 0, 0])[0], 'Enter a price for 1–2 days.');
  assert.equal(tierProblems([0.5, 0, 0, 0, 0])[0], 'Minimum 1 USD per day.');
  assert.equal(tierProblems([10, 8, 0, 9, 0])[3], 'Must not be higher than the 3–6 days price.');
  assert.equal(tierProblems([10, 8, 6, 5, 0.9])[4], 'Minimum 1 USD per day.');
});

test('a price below the minimum in the database is never charged below 1 USD a day', () => {
  const cheap: PricedProduct = { pricePerDay: 0.33, price3to6: 0.28, price7to13: 0.24, price14to29: 0.22, price30plus: 0.19, deposit: 4 };
  assert.equal(getEffectiveRate(cheap, 1), 1);
  assert.equal(getEffectiveRate(cheap, 30), 1);
  assert.equal(getMinPrice(cheap), 1);
  const line = priceLine({ product: cheap, pickupAtMs: 0, returnAtMs: 3 * 24 * H, quantity: 1, exchangeRate: 20_000, depositPercent: 100 })!;
  assert.equal(line.pricePerDay, 20_000, '1 USD, not 0.28 USD');
  assert.equal(line.subtotal, 60_000);
});
