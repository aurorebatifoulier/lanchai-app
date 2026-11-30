// Rental pricing — single source for the app's previews (booking screens, bag,
// checkout) AND the createReservations callable, which recomputes every frozen
// reservation figure server-side. Dependency-free (see latePenalty.ts).
//
// Product prices are USD (tiered by duration); every reservation figure is LAK.

export type RentalMode = 'daily' | 'weekly';

export interface PricedProduct {
  /** Replacement value, USD — the base of the rental cap (no value = no cap). */
  retailPrice?: number | null;
  /** 'weekly' = booked in whole weeks at pricePerWeek (books); absent = 'daily'. */
  rentalMode?: RentalMode | null;
  /** USD per week — weekly products only (the daily tiers are ignored). */
  pricePerWeek?: number | null;
  pricePerDay: number;
  price3to6: number;
  price7to13: number;
  price14to29: number;
  price30plus: number;
  deposit: number;       // USD, before the customer-type percentage
}

/** Business rule — the floors, per tier: 2 USD a day for 1–2 days, 1 USD a day for the
 *  longer tiers. The ONE place — the admin product form, the catalogue import, every
 *  display (tierUsd) and every rental computation (getEffectiveRate → rentalForLine →
 *  priceLine → createReservations) use them. */
export const MIN_PRICE_PER_DAY_USD = 2;
export const MIN_PRICE_LONG_TIERS_USD = 1;
/** Weekly products: default minimum per week (config/pricing.minPricePerWeekUsd overrides). */
export const DEFAULT_MIN_PRICE_PER_WEEK_USD = 1;

export type PriceTierField = 'pricePerDay' | 'price3to6' | 'price7to13' | 'price14to29' | 'price30plus';
/** The 5 tiers, shortest first (prices must not increase along this list). */
export const PRICE_TIERS: { field: PriceTierField; label: string }[] = [
  { field: 'pricePerDay', label: '1–2 days' },
  { field: 'price3to6', label: '3–6 days' },
  { field: 'price7to13', label: '7–13 days' },
  { field: 'price14to29', label: '14–29 days' },
  { field: 'price30plus', label: '30+ days' },
];

/** The floor of one tier (USD a day). */
export const minFor = (field: PriceTierField): number =>
  field === 'pricePerDay' ? MIN_PRICE_PER_DAY_USD : MIN_PRICE_LONG_TIERS_USD;

/** A tier as DISPLAYED and CHARGED: raised to its floor when set; 0 = not set. */
export function tierUsd(product: Pick<PricedProduct, PriceTierField>, field: PriceTierField): number {
  const v = Number(product[field] ?? 0);
  return v > 0 ? Math.max(v, minFor(field)) : 0;
}

export const rentalModeOf = (p: { rentalMode?: RentalMode | null } | null | undefined): RentalMode =>
  p?.rentalMode === 'weekly' ? 'weekly' : 'daily';

/** Weekly products are booked in whole weeks only: 7, 14, 21… billable days. */
export const isWholeWeeks = (days: number): boolean => days > 0 && days % 7 === 0;

/** config/pricing.minPricePerWeekUsd when valid (> 0), else the default. */
export function minPricePerWeekOf(config: { minPricePerWeekUsd?: unknown } | null | undefined): number {
  const v = config?.minPricePerWeekUsd;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : DEFAULT_MIN_PRICE_PER_WEEK_USD;
}

/** A weekly product's price per week as displayed and charged (≥ the weekly minimum); 0 = not set. */
export function weekUsd(product: Pick<PricedProduct, 'pricePerWeek'>, minWeekUsd: number = DEFAULT_MIN_PRICE_PER_WEEK_USD): number {
  const v = Number(product.pricePerWeek ?? 0);
  return v > 0 ? Math.max(v, minWeekUsd) : 0;
}

/** The headline price of a card / page: "from X / day" or "X / week" (USD). null = unpriced. */
export function displayPrice(product: PricedProduct, minWeekUsd?: number): { usd: number; unit: 'day' | 'week' } | null {
  if (rentalModeOf(product) === 'weekly') {
    const w = weekUsd(product, minWeekUsd);
    return w > 0 ? { usd: w, unit: 'week' } : null;
  }
  const d = getMinPrice(product);
  return d != null ? { usd: d, unit: 'day' } : null;
}

/** A comparable USD-per-day figure for sorting / "Under X a day" filters (weekly = week ÷ 7). */
export function dailyEquivalentUsd(product: PricedProduct, minWeekUsd?: number): number {
  if (rentalModeOf(product) === 'weekly') return weekUsd(product, minWeekUsd) / 7;
  return tierUsd(product, 'pricePerDay');
}

/** Raises every tier below ITS floor to it (shortest first, USD). `raised` lists the changes. */
export function raiseToMinimum(tiers: number[]): { tiers: number[]; raised: { label: string; from: number; to: number }[] } {
  const raised: { label: string; from: number; to: number }[] = [];
  const out = tiers.map((t, i) => {
    const min = minFor(PRICE_TIERS[i]?.field ?? 'price30plus');
    if (t < min) { raised.push({ label: PRICE_TIERS[i]?.label ?? String(i), from: t, to: min }); return min; }
    return t;
  });
  return { tiers: out, raised };
}

/**
 * Problems per tier (shortest first; 0 / empty = "use the shorter tier", allowed except for
 * the 1–2 day price): below the minimum, or more expensive than a shorter tier.
 */
export function tierProblems(tiers: number[]): (string | null)[] {
  return tiers.map((t, i) => {
    if (i === 0 && !(t > 0)) return 'Enter a price for 1–2 days.';
    if (!(t > 0)) return null;
    const min = minFor(PRICE_TIERS[i]?.field ?? 'price30plus');
    if (t < min) return `Minimum ${min} USD per day.`;
    const shorter = tiers.slice(0, i).map((v, j) => ({ v, j })).filter(x => x.v > 0).pop();
    if (shorter && t > shorter.v) return `Must not be higher than the ${PRICE_TIERS[shorter.j].label} price.`;
    return null;
  });
}

export function getRateForDays(product: PricedProduct, days: number): number {
  if (days >= 30) return product.price30plus;
  if (days >= 14) return product.price14to29;
  if (days >= 7)  return product.price7to13;
  if (days >= 3)  return product.price3to6;
  return product.pricePerDay;
}

// Tier specs ordered highest-to-lowest. Used by getEffectiveRate.
const TIER_SPECS: { minDays: number; field: PriceTierField }[] = [
  { minDays: 30, field: 'price30plus' },
  { minDays: 14, field: 'price14to29' },
  { minDays: 7,  field: 'price7to13' },
  { minDays: 3,  field: 'price3to6' },
  { minDays: 1,  field: 'pricePerDay' },
];
/** Last day of each tier but the last: a longer rental never costs less than these. */
export const TIER_BOUNDARY_DAYS = [2, 6, 13, 29] as const;

// Effective daily rate (USD) for a duration (DAILY products), clamping down to the nearest
// lower tier when the matched tier has no price — always at least the floor of the tier
// actually used (tierUsd). null if NO tier has a price (unpriced product).
export function getEffectiveRate(product: PricedProduct, days: number): number | null {
  const matchIdx = TIER_SPECS.findIndex(t => days >= t.minDays);
  if (matchIdx === -1) return null;
  for (let i = matchIdx; i < TIER_SPECS.length; i++) {
    const p = tierUsd(product, TIER_SPECS[i].field);
    if (p > 0) return p;
  }
  return null;
}

/** Lowest daily rate across the tiers, floors applied ("from X / day"), or null if no
 *  pricing is set — and null for WEEKLY products (no day price: use displayPrice). A
 *  display hint only — totals come from rentalForLine. */
export function getMinPrice(product: PricedProduct): number | null {
  if (rentalModeOf(product) === 'weekly') return null; // priced per week — see displayPrice
  const prices = PRICE_TIERS.map(t => tierUsd(product, t.field)).filter(p => p > 0);
  return prices.length > 0 ? Math.min(...prices) : null;
}

/** 24h-block billing: Fri 10:00 → Sat 10:00 = exactly 1 day; at least 1. */
export function billableDaysFromMs(pickupAtMs: number, returnAtMs: number): number {
  return Math.max(1, Math.ceil((returnAtMs - pickupAtMs) / (1000 * 60 * 60 * 24)));
}

/** Every LAK amount computed from a USD price is rounded UP to this step — daily rates,
 *  deposits, the rental cap, displays — so the screen and the counter always match. */
export const LAK_ROUND_STEP = 5000;

/** Rounds a LAK amount UP to LAK_ROUND_STEP (tolerates float noise: 25,000.0000001 → 25,000). */
export function roundLakUp(lak: number): number {
  if (!(lak > 0)) return 0;
  return Math.ceil(lak / LAK_ROUND_STEP - 1e-9) * LAK_ROUND_STEP;
}

/** USD → LAK at the admin exchange rate, rounded UP to LAK_ROUND_STEP. */
export function toLak(usdAmount: number, exchangeRate: number): number {
  return roundLakUp(usdAmount * exchangeRate);
}

/** Rental cap: one line's rental (before discounts) never exceeds this % of the item's
 *  replacement value × quantity. Default; config/pricing.rentalCapPct overrides it. */
export const DEFAULT_RENTAL_CAP_PCT = 60;

/** config/pricing.rentalCapPct when valid (1–100), else the default. */
export function rentalCapPctOf(config: { rentalCapPct?: unknown } | null | undefined): number {
  const v = config?.rentalCapPct;
  return typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 100 ? v : DEFAULT_RENTAL_CAP_PCT;
}

/** The line shown under a capped rental (app, agreement, emails). */
export const rentalCapNote = (pct: number) => `Capped at ${pct}% of the item's value`;

export interface LineRental {
  unit: 'day' | 'week';
  /** LAK per day — DAILY: the tier rate; WEEKLY: week ÷ 7 (the late-fee base, Terms §9). */
  pricePerDay: number;
  /** WEEKLY only: LAK per week, and the number of weeks. */
  pricePerWeek: number | null;
  weeks: number | null;
  subtotal: number;
  uncappedSubtotal: number;
  /** DAILY: the total was raised to a shorter rental's (a longer rental never costs less). */
  floorApplied: boolean;
  capped: boolean;
  capPct: number;
}

/**
 * The rental of one line, all LAK — the ONE formula for createReservations (priceLine) and
 * every preview (product page, quick add, booking, bag, checkout, packs).
 * DAILY: rate = the tier rate (≥ its floor) rounded up; subtotal = rate × days, but never
 *   less than any shorter rental (the last day of each previous tier — TIER_BOUNDARY_DAYS).
 * WEEKLY: whole weeks only (else null); subtotal = week price (≥ minWeekUsd) rounded up × weeks.
 * Both: × quantity, then capped at capPct % of the replacement value (rounded up) × quantity.
 * null = unpriced (or, weekly, not whole weeks — check isWholeWeeks for the reason).
 */
export function rentalForLine(input: {
  product: PricedProduct;
  days: number;
  quantity: number;
  exchangeRate: number;
  capPct: number;
  minWeekUsd?: number;
}): LineRental | null {
  const qty = Math.max(1, input.quantity);
  const { product, days, exchangeRate } = input;
  let unit: 'day' | 'week' = 'day';
  let pricePerDay: number;
  let pricePerWeek: number | null = null;
  let weeks: number | null = null;
  let perUnit: number;
  let floorApplied = false;
  if (rentalModeOf(product) === 'weekly') {
    const w = weekUsd(product, input.minWeekUsd);
    if (!(w > 0) || !isWholeWeeks(days)) return null;
    unit = 'week';
    weeks = days / 7;
    pricePerWeek = toLak(w, exchangeRate);
    pricePerDay = toLak(w / 7, exchangeRate);
    perUnit = pricePerWeek * weeks;
  } else {
    const rateUsd = getEffectiveRate(product, days);
    if (rateUsd === null) return null;
    pricePerDay = toLak(rateUsd, exchangeRate);
    perUnit = pricePerDay * days;
    // Monotonic: never less than a shorter rental (checked at each tier's last day).
    for (const b of TIER_BOUNDARY_DAYS) {
      if (b >= days) break;
      const r = getEffectiveRate(product, b);
      if (r != null && toLak(r, exchangeRate) * b > perUnit) { perUnit = toLak(r, exchangeRate) * b; floorApplied = true; }
    }
  }
  const uncappedSubtotal = perUnit * qty;
  const retail = product.retailPrice;
  const capLine = typeof retail === 'number' && retail > 0
    ? toLak((retail * input.capPct) / 100, exchangeRate) * qty
    : null;
  const capped = capLine != null && capLine < uncappedSubtotal;
  return {
    unit, pricePerDay, pricePerWeek, weeks, floorApplied,
    subtotal: capped ? capLine : uncappedSubtotal, uncappedSubtotal, capped, capPct: input.capPct,
  };
}

/** USD totals of a DAILY product at its tier boundaries (2→3, 6→7, 13→14, 29→30 days) —
 *  floors + the monotonic guard, no LAK rounding, no cap. The admin form preview. */
export function boundaryTotalsUsd(product: PricedProduct): { from: number; to: number; fromUsd: number; toUsd: number; raised: boolean }[] {
  const total = (days: number): { usd: number; raised: boolean } => {
    const r = getEffectiveRate(product, days);
    if (r == null) return { usd: 0, raised: false };
    let usd = r * days;
    let raised = false;
    for (const b of TIER_BOUNDARY_DAYS) {
      if (b >= days) break;
      const rb = getEffectiveRate(product, b);
      if (rb != null && rb * b > usd + 1e-9) { usd = rb * b; raised = true; }
    }
    return { usd: Math.round(usd * 100) / 100, raised };
  };
  return TIER_BOUNDARY_DAYS.map(b => {
    const a = total(b);
    const c = total(b + 1);
    return { from: b, to: b + 1, fromUsd: a.usd, toUsd: c.usd, raised: c.raised };
  });
}

export interface DepositPercentConfig {
  depositPercentByType?: { business: number; resident: number; residentPlatinum: number; tourist: number };
}

/**
 * % of the product's standard deposit to charge, by customer type (and platinum tier
 * for residents). 100 when config is missing — the safe default.
 */
export function depositPercentFor(
  customerType: string | undefined | null,
  loyaltyTier: string | undefined | null,
  config: DepositPercentConfig | null | undefined,
): number {
  if (!config?.depositPercentByType) return 100;
  if (customerType === 'business') return config.depositPercentByType.business;
  if (customerType === 'resident') {
    return loyaltyTier === 'platinum'
      ? config.depositPercentByType.residentPlatinum
      : config.depositPercentByType.resident;
  }
  return config.depositPercentByType.tourist; // tourist, or unset/unknown — same fallback
}

/**
 * Deposit of one reservation line (LAK) — PER UNIT: the unit deposit (product deposit
 * USD → LAK × the customer-type %) is rounded first, then × quantity, so "n × unit"
 * always matches the line total. The ONE formula for the booking screens, the bag, the
 * bag checkout and createReservations.
 */
export function depositForLine(
  productDepositUsd: number,
  exchangeRate: number,
  depositPercent: number,
  quantity: number,
): { depositPerUnit: number; deposit: number } {
  // The renter's share of the deposit, converted then rounded UP once (LAK_ROUND_STEP).
  const depositPerUnit = toLak(((productDepositUsd || 0) * depositPercent) / 100, exchangeRate);
  return { depositPerUnit, deposit: depositPerUnit * Math.max(1, quantity) };
}

/** One reservation line's frozen figures (all LAK). null = unpriced product. */
export function priceLine(input: {
  product: PricedProduct;
  pickupAtMs: number;
  returnAtMs: number;
  quantity: number;
  exchangeRate: number;
  depositPercent: number;
  /** Rental cap % (rentalCapPctOf(config/pricing)). */
  capPct?: number;
  /** Weekly minimum (minPricePerWeekOf(config/pricing)). */
  minWeekUsd?: number;
}): {
  durationDays: number; pricePerDay: number; subtotal: number; deposit: number; depositPerUnit: number;
  rentalCapped: boolean; rentalCapPct: number;
  rentalMode: RentalMode; pricePerWeek: number | null; durationWeeks: number | null;
} | null {
  const durationDays = billableDaysFromMs(input.pickupAtMs, input.returnAtMs);
  const rental = rentalForLine({
    product: input.product, days: durationDays, quantity: input.quantity,
    exchangeRate: input.exchangeRate, capPct: input.capPct ?? DEFAULT_RENTAL_CAP_PCT, minWeekUsd: input.minWeekUsd,
  });
  if (rental === null) return null;
  return {
    durationDays,
    pricePerDay: rental.pricePerDay,
    subtotal: rental.subtotal,
    rentalCapped: rental.capped,
    rentalCapPct: rental.capPct,
    rentalMode: rental.unit === 'week' ? 'weekly' : 'daily',
    pricePerWeek: rental.pricePerWeek,
    durationWeeks: rental.weeks,
    ...depositForLine(input.product.deposit, input.exchangeRate, input.depositPercent, input.quantity),
  };
}

/** Loyalty coupon % — ALWAYS from config by the coupon's tier, never from user data. */
export function couponPercentFor(
  tier: string | undefined | null,
  config: { couponPercentByTier?: Record<string, number> } | null | undefined,
): number {
  const p = tier ? config?.couponPercentByTier?.[tier] : undefined;
  return typeof p === 'number' && p > 0 && p <= 100 ? p : 0;
}

/** Order-level discount, prorated over lines by subtotal (remainder on the last line). */
export function orderDiscount(subtotals: number[], percent: number): { total: number; perLine: number[] } {
  const totalSubtotal = subtotals.reduce((s, v) => s + v, 0);
  const total = percent > 0 ? Math.round((totalSubtotal * percent) / 100) : 0;
  if (total <= 0 || totalSubtotal <= 0) return { total: 0, perLine: subtotals.map(() => 0) };
  const perLine = subtotals.map(v => Math.round((total * v) / totalSubtotal));
  const allocated = perLine.reduce((s, v) => s + v, 0);
  perLine[perLine.length - 1] += total - allocated;
  return { total, perLine };
}
