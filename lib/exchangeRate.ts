import { useState, useEffect } from 'react';
import { doc, getDoc, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { vatDisplayPercent } from '@/functions/src/shared/receiptData';
import { rentalCapPctOf, DEFAULT_RENTAL_CAP_PCT, minPricePerWeekOf, DEFAULT_MIN_PRICE_PER_WEEK_USD } from '@/functions/src/shared/pricing';

export interface PricingConfig {
  exchangeRate: number;
  thbToLakRate?: number;
  vatPercent?: number;
  /** Show VAT on prices and receipts (Admin → Exchange rate & VAT). Default OFF. */
  showVat?: boolean;
  updatedAt?: Timestamp;
  /** When each rate was last set (Shop settings → Money) — shown on the handover deposit. */
  exchangeRateUpdatedAt?: Timestamp;
  thbToLakRateUpdatedAt?: Timestamp;
  /** Rental cap: a line's rental never exceeds this % of the item's value (default 60). */
  rentalCapPct?: number;
  /** Weekly products: minimum price per week, USD (default 1). */
  minPricePerWeekUsd?: number;
}

/** The rate a handover deposit will use, with the date it was set (falls back to the
 *  doc's updatedAt for rates saved before the per-rate dates existed). */
export interface RateInfo { rate: number | null; setAt: Date | null }
export function useDepositRates(): { USD: RateInfo; THB: RateInfo } | null {
  const [info, setInfo] = useState<{ USD: RateInfo; THB: RateInfo } | null>(null);
  useEffect(() => {
    getDoc(doc(db, 'config', 'pricing')).then(snap => {
      const d = (snap.data() ?? {}) as Partial<PricingConfig>;
      const at = (t?: Timestamp) => (t ?? d.updatedAt)?.toDate() ?? null;
      setInfo({
        USD: { rate: d.exchangeRate ?? null, setAt: at(d.exchangeRateUpdatedAt) },
        THB: { rate: d.thbToLakRate ?? null, setAt: at(d.thbToLakRateUpdatedAt) },
      });
    }).catch(() => setInfo(null));
  }, []);
  return info;
}

// Placeholder default used whenever config/pricing.vatPercent hasn't been set yet —
// callers should treat this as "not yet configured," not a guaranteed real rate.
// Defined in functions/src/shared/receiptData.ts (shared with the Cloud Functions).
export { DEFAULT_VAT_PERCENT } from '@/functions/src/shared/receiptData';

// Returns null when config/pricing doesn't exist yet — i.e. the one-time USD migration
// hasn't been run from the admin Exchange rate screen.
export async function getExchangeRate(): Promise<number | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'pricing'));
    if (!snap.exists()) return null;
    return (snap.data() as PricingConfig).exchangeRate ?? null;
  } catch {
    return null;
  }
}

export function useExchangeRate(): number | null {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    getExchangeRate().then(setRate);
  }, []);
  return rate;
}

// Returns null when config/pricing doesn't exist yet, or the THB rate hasn't been set —
// independent of the USD migration (no product field depends on this rate).
export async function getThbRate(): Promise<number | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'pricing'));
    if (!snap.exists()) return null;
    return (snap.data() as PricingConfig).thbToLakRate ?? null;
  } catch {
    return null;
  }
}

export function useThbRate(): number | null {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    getThbRate().then(setRate);
  }, []);
  return rate;
}

// The VAT rate to DISPLAY — null when VAT display is off (config/pricing.showVat, default
// OFF) or while loading. Goes through the shared vatDisplayPercent(), the one check used
// by the app and the emails: every caller hides its VAT lines/breakdowns on null.
export async function getVatPercent(): Promise<number | null> {
  try {
    const snap = await getDoc(doc(db, 'config', 'pricing'));
    if (!snap.exists()) return null;
    return vatDisplayPercent(snap.data() as PricingConfig);
  } catch {
    return null;
  }
}

export function useVatPercent(): number | null {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    getVatPercent().then(setRate);
  }, []);
  return rate;
}

// Rental cap % (config/pricing.rentalCapPct, Shop settings → Money) — the same
// rentalCapPctOf() as createReservations. The default while loading, so previews never
// show more than the server would charge.
export async function getRentalCapPct(): Promise<number> {
  try {
    const snap = await getDoc(doc(db, 'config', 'pricing'));
    return rentalCapPctOf(snap.data() as PricingConfig | undefined);
  } catch {
    return DEFAULT_RENTAL_CAP_PCT;
  }
}

export function useRentalCapPct(): number {
  const [pct, setPct] = useState<number>(DEFAULT_RENTAL_CAP_PCT);
  useEffect(() => {
    getRentalCapPct().then(setPct);
  }, []);
  return pct;
}

// Weekly products' minimum price per week (config/pricing.minPricePerWeekUsd) — the same
// minPricePerWeekOf() as createReservations; the default while loading.
// Read once per app session (product cards use it: no read per card).
let minWeekPromise: Promise<number> | null = null;
export function getMinPricePerWeek(): Promise<number> {
  minWeekPromise ??= getDoc(doc(db, 'config', 'pricing'))
    .then(snap => minPricePerWeekOf(snap.data() as PricingConfig | undefined))
    .catch(() => { minWeekPromise = null; return DEFAULT_MIN_PRICE_PER_WEEK_USD; });
  return minWeekPromise;
}

export function useMinPricePerWeek(): number {
  const [v, setV] = useState<number>(DEFAULT_MIN_PRICE_PER_WEEK_USD);
  useEffect(() => {
    let alive = true;
    getMinPricePerWeek().then(x => { if (alive) setV(x); });
    return () => { alive = false; };
  }, []);
  return v;
}
