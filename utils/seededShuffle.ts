// Deterministic seeded shuffle for the renter-side product rotation (Home rails, Explore
// "Recommended"). Pure, dependency-free — tests/unit/seededShuffle.test.ts.
//
// Each item gets its OWN rank from (seed, id) — mulberry32(seed ^ fnv1a(id)) — and the list
// is sorted by it. Unlike a Fisher–Yates pass over one array, an item's place never depends
// on the other items: filtering, paginating, adding or removing products keeps the relative
// order of the rest (no jumping, no duplicates, nothing missing). Same seed → same order.

/** mulberry32 — a tiny, fast 32-bit PRNG; returns a generator of numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash of a string (product id). */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The item's place for this seed, in [0, 1) — depends only on (seed, id). */
export function seededRank(seed: number, id: string): number {
  return mulberry32((seed ^ hashId(id)) >>> 0)();
}

/** A new array in the seed's order (ties broken by id, so the result is always total). */
export function seededShuffle<T>(items: readonly T[], seed: number, idOf: (item: T) => string): T[] {
  const ranked = items.map(item => ({ item, id: idOf(item), r: seededRank(seed, idOf(item)) }));
  ranked.sort((a, b) => a.r - b.r || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ranked.map(x => x.item);
}

/** Stable partition: available items first, each group keeping its order. */
export function availableFirst<T>(items: readonly T[], isAvailable: (item: T) => boolean): T[] {
  const yes: T[] = [];
  const no: T[] = [];
  for (const it of items) (isAvailable(it) ? yes : no).push(it);
  return [...yes, ...no];
}
