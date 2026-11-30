import type { Product } from '@/lib/mockData';
import type { SortOption } from '@/lib/filterConfig';
import { seededShuffle, availableFirst } from '@/utils/seededShuffle';
import { effectiveStock } from '@/utils/availability';
import { dailyEquivalentUsd } from '@/utils/pricing';
import { inCategory } from '@/functions/src/shared/categories';

export interface ProductFilterContext {
  // 'all' or omitted = no category restriction.
  category?: string;
}

// Explore's catalogue filter: category only (a product shows in EACH of its categories,
// legacy single-category products too). Text search is lib/search.ts, the quick chips
// (Available now, Free this weekend, Under X, New) live in Explore itself. The price /
// rating / available-only filters were removed from Explore (Liked keeps its own sheet).
export function filterProducts(products: Product[], context: ProductFilterContext = {}): Product[] {
  const { category } = context;
  return category && category !== 'all' ? products.filter(p => inCategory(p, category)) : [...products];
}

/** Bookable in principle (static: the manual toggle + adjusted stock) — the rotation keeps
 *  these first. Not "free today": that would reorder the list when occupancy loads. */
export const isAvailableProduct = (p: Product) => p.available !== false && effectiveStock(p) > 0;

// Explore's sort menu (Recommended = the session rotation, Popular, price low → high,
// high → low, Newest). Always returns a new array (clones internally), so it's safe to call
// on a caller's stored state array. `seed` (lib/sessionSeed) is required for 'recommended'.
export function sortProducts(products: Product[], sort: SortOption, seed = 0): Product[] {
  const list = [...products];
  switch (sort) {
    case 'recommended':
      // Each product's place depends only on (seed, id): filtering keeps the relative order.
      return availableFirst(seededShuffle(list, seed, p => p.id), isAvailableProduct);
    case 'popular':
      list.sort((a, b) => (b.bookingsCount ?? b.rentalCount ?? 0) - (a.bookingsCount ?? a.rentalCount ?? 0));
      break;
    case 'price-asc':
      list.sort((a, b) => dailyEquivalentUsd(a) - dailyEquivalentUsd(b));
      break;
    case 'price-desc':
      list.sort((a, b) => dailyEquivalentUsd(b) - dailyEquivalentUsd(a));
      break;
    case 'newest':
      list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      break;
  }
  return list;
}

