import type { Timestamp } from 'firebase/firestore';
import type { LoyaltyTier } from './firestore';
import { CLIENT_CATEGORIES } from '@/functions/src/shared/categories';

/** A category id from functions/src/shared/categories.ts (CATEGORY_CONFIG). */
export type ProductCategory = string;

export interface Product {
  id: string;
  name: string;
  shortDesc: string;
  description: string;
  /** 1–5 category ids, main first — ALWAYS read via categoriesOf / displayCategory. */
  categories?: ProductCategory[];
  /** Legacy single category (= categories[0] on saved products; only field on old ones). */
  category?: ProductCategory;
  /** 'weekly' = booked in whole weeks at pricePerWeek (books); absent = 'daily'. */
  rentalMode?: 'daily' | 'weekly';
  /** USD per week — weekly products only (the daily tiers are then ignored). */
  pricePerWeek?: number;
  pricePerDay: number;       // 1–2 day rate (base rate used by catalogue) — USD
  price3to6: number;         // 3–6 day rate — USD
  price7to13: number;        // 7–13 day rate — USD
  price14to29: number;       // 14–29 day rate — USD
  price30plus: number;       // 30+ day rate — USD
  deposit: number;           // USD
  /** Returned rentals per Vientiane month, "2026-10" → n (applyRentalCount). Home podium. */
  rentalsByMonth?: Record<string, number>;
  retailPrice?: number;          // approximate new retail price — USD
  reviewCount: number;
  rentalCount: number;
  averageRating?: number;
  available: boolean;
  /** Listing lifecycle: drafts/archived are never shown to renters. */
  status?: 'draft' | 'published' | 'archived';
  stockLeft: number;
  // Units currently out of the bookable pool (repair/lost/pending settlement) — see
  // utils/availability.ts's effectiveStock(), the required way to read adjusted stock.
  inRepairUnits?: number;
  lostUnits?: number;
  pendingSettlementUnits?: number;
  perfectFor?:    string[];
  keyFeatures?:   { icon: string; text: string }[];
  whatsIncluded?: string[];
  /** Search keywords (lowercase, ≤ 20) — Admin product form; lib/search.ts. */
  keywords?: string[];
  basicInfo?:     { label: string; value: string }[];
  techSpecs?:     { label: string; value: string }[];
  goodToKnow?:    string[];
  iconName: string;
  iconSet: 'Feather' | 'MaterialCommunityIcons' | 'Ionicons';
  /** Legacy per-product colour — no longer read or written (old docs may still carry it). */
  cardBg?: 'amber' | 'dark' | 'beige' | 'default';
  tag?: string;
  tagStyle?: 'amber' | 'dark';
  imageUrl?: string;
  images?: string[];          // carousel slides (4+ per product) — full size, product page only
  /** 600 px copies, same order as `images` — read through productThumb() (utils/productImage). */
  thumbs?: string[];
  isPopular?: boolean;        // "Popular" badge
  isNewThisWeek?: boolean;    // "New this week" badge
  isMostRented?: boolean;     // "Most rented" badge
  isPremium?: boolean;        // Premium badge + Premium Home section + non-refundable advance
  showInPopular?: boolean;    // manually controls "Popular near you" Home section
  showInNew?: boolean;        // manually controls "New arrivals" Home section
  bookingsCount?: number;
  createdAt?: number;
  // Loyalty Phase 2 — tier-gated access. Absent accessMode reads as 'public'. Products
  // are never hidden — non-public modes only badge + disable booking for renters below
  // minTierRequired. earlyAccessUntil only applies to 'earlyAccess' (auto-expires to
  // 'public' at that time); 'exclusive' never auto-expires.
  accessMode?: 'public' | 'earlyAccess' | 'exclusive';
  minTierRequired?: LoyaltyTier;
  earlyAccessUntil?: Timestamp;
}

// Renter-facing category list: "All" + the client categories, display order (config).
export const CATEGORIES: readonly { id: string; name: string }[] = [
  { id: 'all', name: 'All' },
  ...CLIENT_CATEGORIES.map(c => ({ id: c.id, name: c.label })),
];

