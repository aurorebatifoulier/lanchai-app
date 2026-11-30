import type { Product } from '@/lib/mockData';
import type { RentalDoc, LoyaltyTier } from '@/lib/firestore';
import { computeAvailableUnits, effectiveStock, type OccupancyRecord } from '@/utils/availability';
import { getProductAccessState } from '@/utils/productAccess';
import { getMinPrice, displayPrice, dailyEquivalentUsd, rentalModeOf } from '@/utils/pricing';
import { seededShuffle } from '@/utils/seededShuffle';
import { toLak } from '@/utils/currency';
import { vteMonthKey } from '@/functions/src/shared/dates';
import { atVteSlot, vteDayToken } from '@/lib/vteTime';

// Pure data picks for the Home sections (validated mockup) — no Firestore access here.

const returnedMs = (r: RentalDoc) => (r.returnedAt ?? r.returnAt)?.toMillis?.() ?? 0;

// ── Rent again ───────────────────────────────────────────────────────────────

export interface RentAgainRow { product: Product; lastMs: number }

/** Distinct renter-visible products of the renter's returned rentals, latest return first. */
export function rentAgainRows(reservations: RentalDoc[], products: Product[]): RentAgainRow[] {
  const byId = new Map(products.map(p => [p.id, p]));
  const latest = new Map<string, number>();
  for (const r of reservations) {
    if (r.status !== 'returned' || !byId.has(r.productId)) continue;
    latest.set(r.productId, Math.max(latest.get(r.productId) ?? 0, returnedMs(r)));
  }
  return [...latest.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, lastMs]) => ({ product: byId.get(id)!, lastMs }));
}

// ── Most rented podium ───────────────────────────────────────────────────────

/**
 * Top 3 for the podium, [1st, 2nd, 3rd]: this month's returns (rentalsByMonth) when 3
 * products have some, else all-time rentalCount (title "Most rented"), else null → the
 * product rail.
 */
export function podiumPick(
  products: Product[], nowMs: number = Date.now(),
): { scope: 'month' | 'allTime'; top: Product[] } | null {
  const month = vteMonthKey(nowMs);
  const monthly = products
    .map(p => ({ p, n: p.rentalsByMonth?.[month] ?? 0 }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n);
  if (monthly.length >= 3) return { scope: 'month', top: monthly.slice(0, 3).map(x => x.p) };
  const allTime = products
    .map(p => ({ p, n: p.rentalCount ?? p.bookingsCount ?? 0 }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n);
  if (allTime.length >= 3) return { scope: 'allTime', top: allTime.slice(0, 3).map(x => x.p) };
  return null;
}

// ── Why buy it? ──────────────────────────────────────────────────────────────

export type WhyBuy =
  | { kind: 'mine'; product: Product; retailLak: number; times: number; paidLak: number }
  | { kind: 'catalogue'; product: Product; retailLak: number; perDayLak: number };

/**
 * Returning renter: the product they returned most often (tie → most recent) that has a
 * retail value, with what they paid in total (frozen `total`, LAK). Otherwise null.
 */
export function whyBuyMine(reservations: RentalDoc[], products: Product[], rate: number | null): WhyBuy | null {
  return whyBuyMineRanked(reservations, products, rate)[0] ?? null;
}

/** Every eligible product of the renter, best first (for the no-repeat picker). */
export function whyBuyMineRanked(reservations: RentalDoc[], products: Product[], rate: number | null): WhyBuy[] {
  if (rate == null) return [];
  const byId = new Map(products.map(p => [p.id, p]));
  const agg = new Map<string, { times: number; paid: number; last: number }>();
  for (const r of reservations) {
    if (r.status !== 'returned') continue;
    const p = byId.get(r.productId);
    if (!p?.retailPrice) continue;
    const a = agg.get(r.productId) ?? { times: 0, paid: 0, last: 0 };
    a.times += 1;
    a.paid += r.total ?? 0;
    a.last = Math.max(a.last, returnedMs(r));
    agg.set(r.productId, a);
  }
  return [...agg.entries()]
    .sort((x, y) => y[1].times - x[1].times || y[1].last - x[1].last)
    .map(([id, a]) => {
      const product = byId.get(id)!;
      return { kind: 'mine' as const, product, retailLak: toLak(product.retailPrice!, rate), times: a.times, paidLak: a.paid };
    });
}

/** Catalogue example: the product with the highest retail value / daily price ratio. */
export function whyBuyCatalogue(products: Product[], rate: number | null): WhyBuy | null {
  return whyBuyCatalogueRanked(products, rate)[0] ?? null;
}

/** Catalogue examples, best retail value / daily price ratio first. */
export function whyBuyCatalogueRanked(products: Product[], rate: number | null): WhyBuy[] {
  if (rate == null) return [];
  return products
    .map(p => ({ p, perDay: getMinPrice(p) }))
    .filter((x): x is { p: Product; perDay: number } => !!x.p.retailPrice && x.perDay != null && x.perDay > 0)
    .sort((a, b) => b.p.retailPrice! / b.perDay - a.p.retailPrice! / a.perDay)
    .map(({ p, perDay }) => ({ kind: 'catalogue' as const, product: p, retailLak: toLak(p.retailPrice!, rate), perDayLak: toLak(perDay, rate) }));
}

// ── No repeated products across nearby sections ──────────────────────────────

export interface SectionSpec<T> {
  key: string;
  /** Candidates in the section's own order (best first). */
  items: T[];
  min: number;
  max: number;
  /** Shown as is (the renter's history, a true ranking) — still counted as shown. */
  exempt?: boolean;
}

/**
 * Builds the Home product sections in display order with a "shown" set: each section
 * takes candidates not shown higher on the page first; it reuses an already-shown
 * product only to reach its minimum, and never one from the product section shown
 * directly above it. A section that can't reach its minimum is empty (hidden) and the
 * "directly above" section stays the previous visible one. Pure.
 */
export function pickSections<T>(sections: SectionSpec<T>[], idOf: (item: T) => string): Record<string, T[]> {
  const shown = new Set<string>();
  let above = new Set<string>();
  const out: Record<string, T[]> = {};
  for (const sec of sections) {
    let picked: T[];
    if (sec.exempt) {
      picked = sec.items.slice(0, sec.max);
    } else {
      picked = sec.items.filter(t => !shown.has(idOf(t))).slice(0, sec.max);
      if (picked.length < sec.min) {
        const taken = new Set(picked.map(idOf));
        for (const t of sec.items) {
          if (picked.length >= sec.min) break;
          const id = idOf(t);
          if (!taken.has(id) && !above.has(id)) { picked.push(t); taken.add(id); }
        }
        // Keep the section's own order after topping up.
        const rank = new Map(sec.items.map((t, i) => [idOf(t), i]));
        picked.sort((a, b) => rank.get(idOf(a))! - rank.get(idOf(b))!);
      }
      if (picked.length < sec.min) picked = [];
    }
    out[sec.key] = picked;
    if (picked.length > 0) {
      picked.forEach(t => shown.add(idOf(t)));
      above = new Set(picked.map(idOf));
    }
  }
  return out;
}

// ── Free this weekend ────────────────────────────────────────────────────────

export interface WeekendWindow {
  /** Pick-up = first open slot that day; return = Sunday at the same time (2-day-style
   *  24h blocks, like useLinkedReturnTime). Vientiane time, like the booking flow. */
  pickupAt: Date;
  returnAt: Date;
  slot: string;
}

/** Day token × "HH:MM" Vientiane → instant (lib/vteTime). */
const atSlot = (day: Date, slot: string) => atVteSlot(day, slot);

/**
 * Mon–Thu → the coming Fri–Sun; Fri–Sat → today to Sunday; Sunday → next Fri–Sun. If no
 * pick-up slot is left today, start the next day; if that would be Sunday, next weekend.
 * `availableSlots(day)` = getAvailableTimeSlots(day, shop slots) (2h lead time today).
 */
export function weekendWindow(now: Date, availableSlots: (day: Date) => string[]): WeekendWindow | null {
  const today = vteDayToken(now); // the Vientiane day, whatever the phone's timezone
  const dow = today.getDay();
  let offset = dow >= 1 && dow <= 4 ? 5 - dow : dow === 0 ? 5 : 0;
  for (let guard = 0; guard < 10; guard++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    if (day.getDay() === 0) { offset += 5; continue; } // never start on a Sunday
    const slot = availableSlots(day)[0];
    if (!slot) { offset += 1; continue; }
    const sunday = new Date(day.getFullYear(), day.getMonth(), day.getDate() + (7 - day.getDay()) % 7);
    return { pickupAt: atSlot(day, slot), returnAt: atSlot(sunday, slot), slot };
  }
  return null;
}

/** Products a renter could book for the whole window (same rule as the booking check). */
export function freeThisWeekend(
  products: Product[],
  occupancy: Map<string, OccupancyRecord[]>,
  win: WeekendWindow,
  userTier: LoyaltyTier | null,
  { candidates = 12, max = 8, seed }: { candidates?: number; max?: number; seed?: number } = {},
): Product[] {
  // With a session seed (renter Home): the pool is rotated, so WHICH items show changes per
  // session; without one (admin preview, tests): most rented first, as before.
  const pool = bookableByPopularity(products, userTier);
  return (seed == null ? pool : seededShuffle(pool, seed, p => p.id))
    .filter(p => rentalModeOf(p) !== 'weekly') // a weekend isn't whole weeks
    .slice(0, candidates)
    .filter(p => computeAvailableUnits(occupancy.get(p.id) ?? [], win.pickupAt, win.returnAt, effectiveStock(p)) >= 1)
    .slice(0, max);
}

// ── Under {X} LAK a day ──────────────────────────────────────────────────────

/** Products whose price per day (1–2 day tier, floors applied; weekly = week ÷ 7) is ≤ the
 *  threshold in LAK, most popular first. */
export function budgetPicks(products: Product[], thresholdLak: number, rate: number | null, userTier: LoyaltyTier | null, seed?: number): Product[] {
  if (rate == null) return [];
  // With a session seed: rotated pool (which items + their order); else most rented first.
  const pool = bookableByPopularity(products, userTier);
  return (seed == null ? pool : seededShuffle(pool, seed, p => p.id))
    .filter(p => dailyEquivalentUsd(p) > 0 && toLak(dailyEquivalentUsd(p), rate) <= thresholdLak);
}

/** Bookable for this renter (visible list already), most rented first. */
export function bookableByPopularity(products: Product[], userTier: LoyaltyTier | null): Product[] {
  return products
    .filter(p => p.available !== false && effectiveStock(p) > 0 && displayPrice(p) != null)
    .filter(p => !getProductAccessState(p, userTier).locked)
    .sort((a, b) => (b.rentalCount ?? b.bookingsCount ?? 0) - (a.rentalCount ?? a.bookingsCount ?? 0));
}
