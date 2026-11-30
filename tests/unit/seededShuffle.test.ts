// Renter-side product rotation (utils/seededShuffle.ts): deterministic per session seed,
// stable under filtering / pagination / new products; Explore "Recommended" and the Home
// pools (Free this weekend, Under X) use it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, hashId, seededRank, seededShuffle, availableFirst } from '../../utils/seededShuffle';
import { sortProducts, isAvailableProduct } from '../../utils/productFilters';
import type { Product } from '../../lib/mockData';

const ids = Array.from({ length: 20 }, (_, i) => `p${String(i).padStart(2, '0')}`);
const id = (x: string) => x;
const order = (seed: number, list = ids) => seededShuffle(list, seed, id);

test('mulberry32 / hashId are reproducible', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const seqA = [a(), a(), a()];
  assert.deepEqual(seqA, [b(), b(), b()]);
  assert.ok(seqA.every(x => x >= 0 && x < 1));
  assert.equal(hashId('loc-too-001'), hashId('loc-too-001'));
  assert.notEqual(hashId('loc-too-001'), hashId('loc-too-002'));
  assert.equal(seededRank(7, 'x'), seededRank(7, 'x'));
});

test('same seed → same order; different seed → different order', () => {
  assert.deepEqual(order(123), order(123));
  assert.notDeepEqual(order(123), order(456));
  assert.notDeepEqual(order(123), ids, 'actually shuffled');
});

test('a permutation: no duplicate, nothing missing', () => {
  for (const seed of [1, 2, 3, 0xdeadbeef]) {
    const o = order(seed);
    assert.equal(o.length, ids.length);
    assert.equal(new Set(o).size, ids.length);
    assert.deepEqual([...o].sort(), ids);
  }
});

test('stable under filtering, pagination and new products', () => {
  const full = order(99);
  // Filtering keeps the relative order (shuffle-then-filter = filter-then-shuffle).
  const even = ids.filter((_, i) => i % 2 === 0);
  assert.deepEqual(order(99, even), full.filter(x => even.includes(x)));
  // Pages of 6 glue back into the full list, no gap, no repeat.
  const pages = [0, 6, 12, 18].map(start => full.slice(start, start + 6));
  assert.deepEqual(pages.flat(), full);
  // A new product doesn't move the others relative to each other.
  const withNew = order(99, [...ids, 'p-new']);
  assert.deepEqual(withNew.filter(x => x !== 'p-new'), full);
});

test('availableFirst: available items first, each group keeps its order', () => {
  const o = order(5);
  const avail = (x: string) => Number(x.slice(1)) % 3 !== 0;
  const r = availableFirst(o, avail);
  const firstUnavailable = r.findIndex(x => !avail(x));
  assert.ok(r.slice(firstUnavailable).every(x => !avail(x)));
  assert.deepEqual(r.filter(avail), o.filter(avail));
  assert.deepEqual(r.filter(x => !avail(x)), o.filter(x => !avail(x)));
});

const product = (i: number, extra: Partial<Product> = {}): Product => ({
  id: ids[i], name: ids[i], shortDesc: '', description: '', categories: ['tools'],
  pricePerDay: 2 + i, price3to6: 0, price7to13: 0, price14to29: 0, price30plus: 0, deposit: 10,
  reviewCount: 0, rentalCount: 20 - i, available: true, status: 'published', stockLeft: 1,
  iconName: 'package', iconSet: 'Feather', ...extra,
} as Product);

test('Explore: "recommended" follows the seed with available first; explicit sorts win', () => {
  const products = ids.map((_, i) => product(i, i === 3 ? { available: false } : i === 7 ? { stockLeft: 0 } : {}));
  const rec = sortProducts(products, 'recommended', 77);
  assert.deepEqual(rec.map(p => p.id), sortProducts(products, 'recommended', 77).map(p => p.id), 'stable for the session');
  assert.notDeepEqual(rec.map(p => p.id), sortProducts(products, 'recommended', 78).map(p => p.id));
  assert.deepEqual(rec.slice(-2).map(p => p.id).sort(), ['p03', 'p07'], 'unavailable last');
  assert.ok(rec.slice(0, -2).every(isAvailableProduct));
  assert.deepEqual(sortProducts(products, 'popular', 77).map(p => p.id), ids, 'Popular = most rented first, whatever the seed');
  assert.deepEqual(sortProducts(products, 'price-asc', 77).map(p => p.id), ids);
  // A category filter applied to the rotated list keeps the same relative order.
  const subset = products.filter((_, i) => i % 4 === 0);
  assert.deepEqual(sortProducts(subset, 'recommended', 77).map(p => p.id), rec.filter(p => subset.includes(p)).map(p => p.id));
});

// lib/homeData (budgetPicks / freeThisWeekend) loads React Native through utils/productAccess,
// so its pool rule is checked here on the same building blocks: eligible pool → seededShuffle.
test('Home pools ("Under X", "Free this weekend"): same eligible set, rotated by the seed', () => {
  const eligible = ids.filter((_, i) => i % 3 !== 0); // e.g. under the threshold, bookable
  const a = seededShuffle(eligible, 11, id);
  const b = seededShuffle(eligible, 12, id);
  assert.deepEqual([...a].sort(), [...eligible].sort(), 'same eligible products');
  assert.notDeepEqual(a.slice(0, 4), b.slice(0, 4), 'which items show (first 4) rotates');
  assert.deepEqual(seededShuffle(eligible, 11, id), a, 'stable within the session');
});
