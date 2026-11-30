// Money: rental tiers, 24h billing, LAK conversion, deposit per unit, coupons, discounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getRateForDays, getEffectiveRate, getMinPrice, billableDaysFromMs, toLak, depositPercentFor,
  depositForLine, priceLine, couponPercentFor, orderDiscount, type PricedProduct,
  MIN_PRICE_PER_DAY_USD, MIN_PRICE_LONG_TIERS_USD, DEFAULT_MIN_PRICE_PER_WEEK_USD, PRICE_TIERS, raiseToMinimum, tierProblems,
  tierUsd, rentalModeOf, isWholeWeeks, minPricePerWeekOf, displayPrice, dailyEquivalentUsd, boundaryTotalsUsd,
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
  assert.deepEqual(line, {
    durationDays: 3, pricePerDay: 160_000, subtotal: 960_000, depositPerUnit: 1_000_000, deposit: 2_000_000,
    rentalCapped: false, rentalCapPct: 60, rentalMode: 'daily', pricePerWeek: null, durationWeeks: null,
  });
});

test('rental cap: never more than 60% of the value × quantity (Bosch tool set, baby bed set, 30 days)', () => {
  assert.equal(DEFAULT_RENTAL_CAP_PCT, 60);
  const RATE = 21_000;
  // Bosch 108-piece set: 30+ tier 3.11 USD, value 65.96 USD.
  const bosch: PricedProduct = { pricePerDay: 5.5, price3to6: 4.95, price7to13: 3.93, price14to29: 3.53, price30plus: 3.11, deposit: 65.96, retailPrice: 65.96 };
  const b = rentalForLine({ product: bosch, days: 30, quantity: 1, exchangeRate: RATE, capPct: 60 })!;
  assert.equal(b.pricePerDay, 70_000);              // 3.11 × 21,000 = 65,310 → 70,000
  assert.equal(b.uncappedSubtotal, 75_000 * 29, 'guard: 30 days never cost less than 29 days at 3.53 USD (75,000 × 29)');
  assert.equal(b.subtotal, 835_000);                // 60% × 65.96 = 39.576 USD = 831,096 → 835,000
  assert.equal(b.capped, true);
  assert.equal(rentalForLine({ product: bosch, days: 30, quantity: 2, exchangeRate: RATE, capPct: 60 })!.subtotal, 1_670_000, '× quantity');
  // Travel baby bed set (sum of its 3 items): 30+ = 7.37 USD/day, value 225.36 USD.
  const bed: PricedProduct = { pricePerDay: 13, price3to6: 11.48, price7to13: 9.28, price14to29: 8.35, price30plus: 7.37, deposit: 225.36, retailPrice: 225.36 };
  const k = rentalForLine({ product: bed, days: 30, quantity: 1, exchangeRate: RATE, capPct: 60 })!;
  assert.equal(k.uncappedSubtotal, 180_000 * 29, 'guard: 29 days at 8.35 USD (180,000) beat 30 × 155,000');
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

test('floors per tier: 2 USD a day for 1–2 days, 1 USD for longer tiers; raising keeps tiers non-increasing', () => {
  assert.equal(MIN_PRICE_PER_DAY_USD, 2);
  assert.equal(MIN_PRICE_LONG_TIERS_USD, 1);
  const r = raiseToMinimum([1.1, 0.94, 0.79, 0.71, 0.63]);
  assert.deepEqual(r.tiers, [2, 1, 1, 1, 1]);
  assert.deepEqual(r.raised.map(x => `${x.label} ${x.from}→${x.to}`), ['1–2 days 1.1→2', '3–6 days 0.94→1', '7–13 days 0.79→1', '14–29 days 0.71→1', '30+ days 0.63→1']);
  assert.ok(r.tiers.every((t, i) => i === 0 || t <= r.tiers[i - 1]));
  assert.deepEqual(raiseToMinimum([2, 1.5, 1, 1, 1]).raised, []);
  assert.deepEqual(raiseToMinimum([1.93, 1.64, 1.38, 1.24, 1.09]).raised.map(x => x.label), ['1–2 days'], 'dartboard: only the 1–2 day tier');
  const dart: PricedProduct = { pricePerDay: 1.93, price3to6: 1.64, price7to13: 1.38, price14to29: 1.24, price30plus: 1.09, deposit: 23 };
  assert.deepEqual(PRICE_TIERS.map(t => tierUsd(dart, t.field)), [2, 1.64, 1.38, 1.24, 1.09]);
  assert.equal(tierUsd({ ...dart, price3to6: 0 }, 'price3to6'), 0, 'empty stays empty');
});

test('tier problems: each tier against its own floor, higher than a shorter tier, empty allowed (not 1–2 days)', () => {
  assert.deepEqual(tierProblems([10, 8, 6, 5, 4]), [null, null, null, null, null]);
  assert.deepEqual(tierProblems([10, 0, 0, 0, 0]), [null, null, null, null, null], 'empty = use the shorter tier');
  assert.equal(tierProblems([0, 0, 0, 0, 0])[0], 'Enter a price for 1–2 days.');
  assert.equal(tierProblems([1.5, 0, 0, 0, 0])[0], 'Minimum 2 USD per day.');
  assert.deepEqual(tierProblems([2, 1, 1, 1, 1]), [null, null, null, null, null], '1 USD allowed on longer tiers');
  assert.equal(tierProblems([10, 8, 0, 9, 0])[3], 'Must not be higher than the 3–6 days price.');
  assert.equal(tierProblems([10, 8, 6, 5, 0.9])[4], 'Minimum 1 USD per day.');
});

test('a price below the floors in the database is never charged below them', () => {
  const cheap: PricedProduct = { pricePerDay: 0.33, price3to6: 0.28, price7to13: 0.24, price14to29: 0.22, price30plus: 0.19, deposit: 4 };
  assert.equal(getEffectiveRate(cheap, 1), 2);
  assert.equal(getEffectiveRate(cheap, 3), 1);
  assert.equal(getEffectiveRate(cheap, 30), 1);
  assert.equal(getMinPrice(cheap), 1, '"from" = the lowest floored tier');
  assert.equal(getEffectiveRate({ ...cheap, price3to6: 0, price7to13: 0, price14to29: 0, price30plus: 0 }, 30), 2, 'falling back to 1–2 days keeps its 2 USD floor');
  const line = priceLine({ product: cheap, pickupAtMs: 0, returnAtMs: 3 * 24 * H, quantity: 1, exchangeRate: 20_000, depositPercent: 100 })!;
  assert.equal(line.pricePerDay, 20_000, '3–6 days: 1 USD floor, not 0.28');
  assert.equal(line.subtotal, 80_000, '3 days never cost less than 2 days at 2 USD (4 USD)');
});

// 1 USD = 5,000 LAK exactly → every amount below is an exact USD figure × 5,000.
const U = 5_000;
const total = (p: PricedProduct, days: number, qty = 1) =>
  rentalForLine({ product: p, days, quantity: qty, exchangeRate: U, capPct: 60 })!.subtotal / U;

test('a longer rental never costs less — totals at the tier boundaries (Risk at 1 USD on every tier)', () => {
  const risk: PricedProduct = { pricePerDay: 1, price3to6: 1, price7to13: 1, price14to29: 1, price30plus: 1, deposit: 10.54 };
  const days = [2, 3, 6, 7, 13, 14, 29, 30];
  assert.deepEqual(days.map(d => total(risk, d)), [4, 4, 6, 7, 13, 14, 29, 30]);
  assert.equal(rentalForLine({ product: risk, days: 3, quantity: 1, exchangeRate: U, capPct: 60 })!.floorApplied, true);
  assert.equal(rentalForLine({ product: risk, days: 6, quantity: 1, exchangeRate: U, capPct: 60 })!.floorApplied, false);
  assert.deepEqual(boundaryTotalsUsd(risk), [
    { from: 2, to: 3, fromUsd: 4, toUsd: 4, raised: true },
    { from: 6, to: 7, fromUsd: 6, toUsd: 7, raised: false },
    { from: 13, to: 14, fromUsd: 13, toUsd: 14, raised: false },
    { from: 29, to: 30, fromUsd: 29, toUsd: 30, raised: false },
  ]);
});

test('monotonic guard between tiers: 1–2 days 10, 3–6 days 6 → 3 days = 20, not 18', () => {
  const p: PricedProduct = { pricePerDay: 10, price3to6: 6, price7to13: 2.5, price14to29: 1.2, price30plus: 1, deposit: 100 };
  assert.equal(total(p, 2), 20);
  assert.equal(total(p, 3), 20);
  assert.equal(total(p, 4), 24);
  assert.equal(total(p, 6), 36);
  assert.equal(total(p, 7), 36, '7 × 2.5 = 17.5 → 6 days (36)');
  assert.equal(total(p, 2, 3), 60, '× quantity');
  for (let d = 2, prev = total(p, 1); d <= 60; d++) {
    const t = total(p, d);
    assert.ok(t >= prev, `${d} days (${t}) ≥ ${d - 1} days (${prev})`);
    prev = t;
  }
});

test('the 60% cap still wins over the floors and the guard', () => {
  const p: PricedProduct = { pricePerDay: 10, price3to6: 6, price7to13: 2.5, price14to29: 1.2, price30plus: 1, deposit: 100, retailPrice: 30 };
  const r = rentalForLine({ product: p, days: 3, quantity: 1, exchangeRate: U, capPct: 60 })!;
  assert.equal(r.uncappedSubtotal / U, 20);
  assert.equal(r.subtotal / U, 18, '60% of 30 USD');
  assert.equal(r.capped, true);
});

test('weekly products: whole weeks only, price per week (≥ the weekly minimum), cap, late-fee base', () => {
  const book: PricedProduct = { rentalMode: 'weekly', pricePerWeek: 1, pricePerDay: 0, price3to6: 0, price7to13: 0, price14to29: 0, price30plus: 0, deposit: 3, retailPrice: 10 };
  assert.equal(rentalModeOf(book), 'weekly');
  assert.equal(rentalModeOf({}), 'daily');
  assert.deepEqual([7, 14, 21].map(isWholeWeeks), [true, true, true]);
  assert.deepEqual([0, 1, 6, 8, 10, 13].map(isWholeWeeks), [false, false, false, false, false, false]);
  const w = (days: number, qty = 1, minWeekUsd?: number) => rentalForLine({ product: book, days, quantity: qty, exchangeRate: U, capPct: 60, minWeekUsd });
  assert.equal(w(10), null, 'not whole weeks');
  const one = w(7)!;
  assert.deepEqual([one.unit, one.weeks, one.pricePerWeek, one.subtotal, one.pricePerDay], ['week', 1, U, U, U], 'week ÷ 7 = 0.14 USD → rounded up to 5,000 LAK');
  assert.equal(w(14)!.subtotal, 2 * U);
  assert.equal(w(21, 2)!.subtotal, 6 * U, '3 weeks × 2');
  assert.equal(w(7, 1, 1.5)!.pricePerWeek, 7_500 + 2_500, 'weekly minimum from config: 1.5 USD = 7,500 → 10,000');
  assert.equal(w(70)!.subtotal, 6 * U, 'cap: 60% of 10 USD');
  assert.equal(w(70)!.capped, true);
  assert.equal(rentalForLine({ product: { ...book, pricePerWeek: 0 }, days: 7, quantity: 1, exchangeRate: U, capPct: 60 }), null, 'unpriced');
  assert.equal(minPricePerWeekOf({ minPricePerWeekUsd: 2 }), 2);
  assert.equal(minPricePerWeekOf({}), DEFAULT_MIN_PRICE_PER_WEEK_USD);
  const line = priceLine({ product: book, pickupAtMs: 0, returnAtMs: 14 * 24 * H, quantity: 1, exchangeRate: U, depositPercent: 100, capPct: 60 })!;
  assert.deepEqual([line.rentalMode, line.durationWeeks, line.pricePerWeek, line.subtotal, line.pricePerDay], ['weekly', 2, U, 2 * U, U]);
  assert.deepEqual(displayPrice(book), { usd: 1, unit: 'week' });
  assert.deepEqual(displayPrice({ ...book, rentalMode: 'daily', pricePerDay: 3, price30plus: 1.5 }), { usd: 1.5, unit: 'day' });
  assert.ok(Math.abs(dailyEquivalentUsd(book) - 1 / 7) < 1e-9);
});
