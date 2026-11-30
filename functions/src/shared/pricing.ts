// Rental pricing — single source for the app's previews (booking screens, bag,
// checkout) AND the createReservations callable, which recomputes every frozen
// reservation figure server-side. Dependency-free (see latePenalty.ts).
//
// Product prices are USD (tiered by duration); every reservation figure is LAK.

export interface PricedProduct {
  /** Replacement value, USD — the base of the rental cap (no value = no cap). */
  retailPrice?: number | null;
  pricePerDay: number;
  price3to6: number;
  price7to13: number;
  price14to29: number;
  price30plus: number;
  deposit: number;       // USD, before the customer-type percentage
}

/** Business rule: no tier ever below 1 USD a day. The ONE value — the admin product form,
 *  the catalogue import and every rental computation (getEffectiveRate → priceLine →
 *  createReservations) use it. */
export const MIN_PRICE_PER_DAY_USD = 1;

export type PriceTierField = 'pricePerDay' | 'price3to6' | 'price7to13' | 'price14to29' | 'price30plus';
/** The 5 tiers, shortest first (prices must not increase along this list). */
export const PRICE_TIERS: { field: PriceTierField; label: string }[] = [
  { field: 'pricePerDay', label: '1–2 days' },
  { field: 'price3to6', label: '3–6 days' },
  { field: 'price7to13', label: '7–13 days' },
  { field: 'price14to29', label: '14–29 days' },
  { field: 'price30plus', label: '30+ days' },
];

/** Raises every tier below the minimum to it (USD, to the cent). `raised` lists the changes. */
export function raiseToMinimum(tiers: number[]): { tiers: number[]; raised: { label: string; from: number }[] } {
  const raised: { label: string; from: number }[] = [];
  const out = tiers.map((t, i) => {
    if (t < MIN_PRICE_PER_DAY_USD) { raised.push({ label: PRICE_TIERS[i]?.label ?? String(i), from: t }); return MIN_PRICE_PER_DAY_USD; }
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
    if (t < MIN_PRICE_PER_DAY_USD) return `Minimum ${MIN_PRICE_PER_DAY_USD} USD per day.`;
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
const TIER_SPECS: { minDays: number; price: (p: PricedProduct) => number }[] = [
  { minDays: 30, price: p => p.price30plus  },
  { minDays: 14, price: p => p.price14to29  },
  { minDays: 7,  price: p => p.price7to13   },
  { minDays: 3,  price: p => p.price3to6    },
  { minDays: 1,  price: p => p.pricePerDay  },
];

// Effective daily rate (USD) for a duration, clamping down to the nearest lower tier
// when the matched tier has no price. null if NO tier has a price (unpriced product).
export function getEffectiveRate(product: PricedProduct, days: number): number | null {
  const matchIdx = TIER_SPECS.findIndex(t => days >= t.minDays);
  if (matchIdx === -1) return null;
  for (let i = matchIdx; i < TIER_SPECS.length; i++) {
    const p = TIER_SPECS[i].price(product);
    // A tier below the minimum (a wrong price in the database) is never charged below it.
    if (p > 0) return Math.max(p, MIN_PRICE_PER_DAY_USD);
  }
  return null;
}

/** Lowest non-zero price across all tiers, or null if no pricing is set. */
export function getMinPrice(product: PricedProduct): number | null {
  const prices = [
    product.pricePerDay, product.price3to6, product.price7to13, product.price14to29, product.price30plus,
  ].filter(p => p > 0);
  return prices.length > 0 ? Math.max(Math.min(...prices), MIN_PRICE_PER_DAY_USD) : null;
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

/**
 * The rental of one line, all LAK — the ONE formula for createReservations (priceLine) and
 * every preview (product page, quick add, booking, bag, checkout, packs). Daily rate =
 * the tier rate (≥ the minimum) rounded up; subtotal = rate × days × quantity, capped at
 * capPct % of the replacement value (rounded up) × quantity. null = unpriced.
 */
export function rentalForLine(input: {
  product: PricedProduct;
  days: number;
  quantity: number;
  exchangeRate: number;
  capPct: number;
}): { pricePerDay: number; subtotal: number; uncappedSubtotal: number; capped: boolean; capPct: number } | null {
  const rateUsd = getEffectiveRate(input.product, input.days);
  if (rateUsd === null) return null;
  const qty = Math.max(1, input.quantity);
  const pricePerDay = toLak(rateUsd, input.exchangeRate);
  const uncappedSubtotal = pricePerDay * input.days * qty;
  const retail = input.product.retailPrice;
  const capLine = typeof retail === 'number' && retail > 0
    ? toLak((retail * input.capPct) / 100, input.exchangeRate) * qty
    : null;
  const capped = capLine != null && capLine < uncappedSubtotal;
  return { pricePerDay, subtotal: capped ? capLine : uncappedSubtotal, uncappedSubtotal, capped, capPct: input.capPct };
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
}): { durationDays: number; pricePerDay: number; subtotal: number; deposit: number; depositPerUnit: number; rentalCapped: boolean; rentalCapPct: number } | null {
  const durationDays = billableDaysFromMs(input.pickupAtMs, input.returnAtMs);
  const rental = rentalForLine({
    product: input.product, days: durationDays, quantity: input.quantity,
    exchangeRate: input.exchangeRate, capPct: input.capPct ?? DEFAULT_RENTAL_CAP_PCT,
  });
  if (rental === null) return null;
  return {
    durationDays,
    pricePerDay: rental.pricePerDay,
    subtotal: rental.subtotal,
    rentalCapped: rental.capped,
    rentalCapPct: rental.capPct,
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
