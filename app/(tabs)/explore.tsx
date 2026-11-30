import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Platform,
  Dimensions,
  KeyboardAvoidingView,
  FlatList,
  LayoutAnimation,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Text, TextInput } from '@/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '@/constants/Colors';
import ProductGridCard, { useProductCardLayout } from '@/components/ProductGridCard';
import BrandSearchBar from '@/components/BrandSearchBar';
import { ActiveChip } from '@/components/FilterSheet';
import SortMenu from '@/components/explore/SortMenu';
import { useAuth } from '@/contexts/AuthContext';
import {
  getProducts,
  getFavorites,
  addFavorite,
  removeFavorite,
} from '@/lib/firestore';
import { CATEGORIES, type Product } from '@/lib/mockData';
import { inCategory } from '@/functions/src/shared/categories';
import { SHADES } from '@/constants/brandShades';
import type { SortOption } from '@/lib/filterConfig';
import { filterProducts, sortProducts } from '@/utils/productFilters';
import { useExchangeRate } from '@/lib/exchangeRate';
import { useLoyaltyTier } from '@/lib/loyalty';
import {
  fetchAllOccupancy, gridAvailability, type OccupancyRecord,
} from '@/utils/availability';
import { EXPLORE_COPY } from '@/constants/exploreCopy';
import RotatingLine from '@/components/explore/RotatingLine';
import { plural } from '@/lib/navigation';
import { useMyCategoryWatches, watchCategory, unwatchCategory } from '@/lib/categoryWatch';
import CategoryFilterRow from '@/components/explore/CategoryFilterRow';
import { useReducedMotion } from '@/constants/motion';
import { weekendWindow, whyBuyCatalogueRanked } from '@/lib/homeData';
import { availableNowWindow, freeForWindow, oneWeekFrom } from '@/lib/exploreWindows';
import { getHomeConfig, DEFAULT_BUDGET_THRESHOLD_LAK } from '@/lib/homeConfig';
import { useShopInfo, getShopTimeSlots } from '@/lib/shop';
import { getAvailableTimeSlots } from '@/utils/timeSlots';
import { toLak } from '@/utils/currency';
import { dailyEquivalentUsd, rentalModeOf, isWholeWeeks, billableDaysFromDates } from '@/utils/pricing';
import { useProductSearch, bestMatchId } from '@/hooks/useProductSearch';
import { SEARCH_COPY } from '@/constants/searchCopy';
import { cached, HOME_TTL } from '@/lib/homeCache';
import { COLLECTION_TILE, type CollectionDoc } from '@/lib/collections';
import { CategoryBadge, UI } from '@/components/account/ui';
import { submitItemRequest, ITEM_REQUEST_CATEGORIES } from '@/lib/itemRequests';
import { TYPE, SIZES } from '@/constants/typography';
import PressScale from '@/components/PressScale';
import { useQuickAdd } from '@/components/quickadd/QuickAddProvider';
import { getProductAccessState } from '@/utils/productAccess';
import { SurpriseCard, AskCard, type Surprise } from '@/components/explore/SurpriseCards';
import { useRequireAccount } from '@/components/auth/GuestGate';
import { getReviewQuotes, type ReviewQuote } from '@/lib/reviewQuotes';
import { useResidentPromo } from '@/lib/residency';
import { useMyLoyalty, useAveragePointsPerRental, loyaltyCardSubline } from '@/lib/loyaltyUi';
import { AccountBanners } from '@/components/auth/AccountBanners';
import { vteDayToken } from '@/lib/vteTime';
import { useSessionSeed } from '@/lib/sessionSeed';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const H_PAD = 16;
const COL_GAP = 12;
const CARD_WIDTH = (SCREEN_WIDTH - H_PAD * 2 - COL_GAP) / 2;

// "All" + the renter categories, config order (functions/src/shared/categories.ts).
const EXPLORE_CATEGORIES = CATEGORIES;

// One row of quick chips (combinable with category, search and the bag period chip).
type QuickKey = 'now' | 'weekend' | 'under' | 'newItems';
const NO_QUICK: Record<QuickKey, boolean> = { now: false, weekend: false, under: false, newItems: false };
const P_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const P_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtPeriodDay = (at: Date) => { const d = vteDayToken(at); return `${P_DOW[d.getDay()]} ${d.getDate()} ${P_MON[d.getMonth()]}`; }; // Vientiane day
const fmtPeriod = (a: Date, b: Date) => `${fmtPeriodDay(a)} – ${fmtPeriodDay(b)}`;
// Sticky search + categories (a real sticky row of the list): compact once scrolled
// STICK_COMPACT_ON px past the point where it pins, back below STICK_COMPACT_OFF
// (hysteresis — same feel as the Home, whose bar pins at ~8px and compacts at 24 / 16).
const STICK_COMPACT_ON = 16;
const STICK_COMPACT_OFF = 8;

/** One-column list rows: pairs of cards, or a full-width surprise card. */
type Row = { key: string; kind: 'pair'; items: Product[] } | { key: string; kind: 'surprise'; item: Surprise };
/** List data: the sticky search row, the controls row, then products (or a skeleton /
 *  empty-state row — the list is never empty, so no ListEmptyComponent). */
type ListRow = Row | { key: string; kind: 'search' | 'controls' | 'skeleton' | 'empty' };
// Surprise cards: after every SURPRISE_EVERY pairs (8 products — never in the first 4),
// rotating types, a type with no data skipped, never two in a row, none during a search.
const SURPRISE_EVERY = 4;
const SURPRISE_ORDER: Surprise['kind'][] = ['collection', 'review', 'whyBuy', 'resident', 'loyalty'];


export default function ExploreScreen() {
  const cardLayout = useProductCardLayout();
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const userTier = useLoyaltyTier();
  const exchangeRate = useExchangeRate();
  const CURRENT_USER = user?.uid ?? '';
  // maxPrice (LAK / day, optional): turns the "Under X" chip on — Home "Under X LAK a day"
  // (= the admin threshold) or a Home slide link (its own value, shown on the chip).
  // from / to (ms, optional): a period from the bag's "Add more items" — only products
  // free for that whole window (removable "Free …" chip); "+" pre-fills it.
  // category + t (lib/navigation openCategory): every category entry point of the app lands
  // here with that category preselected — re-applied whenever `t` changes (Explore is a tab,
  // already mounted).
  // ask=1 (+ t): Home "Can't find it? Ask us." banner → opens the request sheet once per token.
  const { q: initialQuery, maxPrice, from, to, category: categoryParam, t: categoryToken, ask: askParam } =
    useLocalSearchParams<{ q?: string; maxPrice?: string; from?: string; to?: string; category?: string; t?: string; ask?: string }>();

  // Data
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loading, setLoading]         = useState(true);
  const [loadError, setLoadError]     = useState(false);
  const [favorites, setFavorites]     = useState<Set<string>>(new Set());

  // Filters
  const [activeCategory, setActiveCategory] = useState('all');
  // Default = 'recommended': the session rotation (lib/sessionSeed + utils/seededShuffle).
  const [sort, setSort]                     = useState<SortOption>('recommended');
  const seed = useSessionSeed();

  // Search
  const [searchQuery, setSearchQuery] = useState('');

  // Sort-only menu
  const [sortVisible, setSortVisible] = useState(false);

  // Request modal
  const [requestVisible, setRequestVisible] = useState(false);
  const [requestText,    setRequestText]    = useState('');
  const [requestContact, setRequestContact] = useState('');
  const [requestSent,    setRequestSent]    = useState(false);
  const [requestBusy,    setRequestBusy]    = useState(false);
  const [requestCategory, setRequestCategory] = useState<string | null>(null);
  const [requestError,   setRequestError]   = useState(false);
  // All products' occupancy in ONE query (fetchAllOccupancy) — null until loaded or if
  // it failed, in which case cards show no booking badge (never a false "Back on").
  const [occupancy,      setOccupancy]      = useState<Map<string, OccupancyRecord[]> | null>(null);
  // Quick filter chips (combinable with category and search).
  const [quick, setQuick] = useState<Record<QuickKey, boolean>>(NO_QUICK);
  // "Under X" value from a ?maxPrice= link when it differs from the admin threshold.
  const [underOverrideLak, setUnderOverrideLak] = useState<number | null>(null);
  const [period, setPeriod] = useState<{ pickupAt: Date; returnAt: Date } | null>(null);
  const [budgetLak, setBudgetLak] = useState(DEFAULT_BUDGET_THRESHOLD_LAK);
  const underLak = underOverrideLak ?? budgetLak;
  const shop = useShopInfo();
  const timeSlots = useMemo(() => getShopTimeSlots(shop), [shop]);
  const reduce = useReducedMotion();

  // Sticky search + categories: ONE instance, the list's sticky row (data[0] →
  // stickyHeaderIndices [1], the ListHeaderComponent being index 0). Plain state from
  // onScroll (no Reanimated, no Animated): `pinned` once past the measured header height,
  // `compact` from STICK_COMPACT_ON / OFF px past that point (LayoutAnimation unless reduce
  // motion). The refs are local bookkeeping only, never passed as props.
  const listRef = useRef<FlatList<ListRow>>(null);
  const [pinned, setPinned] = useState(false);
  const [compact, setCompact] = useState(false);
  const compactNow = useRef(false);
  const stickAt = useRef(Number.MAX_SAFE_INTEGER);
  const onListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    setPinned(y > stickAt.current);
    const past = y - stickAt.current;
    const next = compactNow.current ? past > STICK_COMPACT_OFF : past > STICK_COMPACT_ON;
    if (next !== compactNow.current) {
      compactNow.current = next;
      if (!reduce) LayoutAnimation.configureNext({ duration: 160, update: { type: LayoutAnimation.Types.easeInEaseOut } });
      setCompact(next);
    }
  }, [reduce]);

  // ── Load ──────────────────────────────────────────────────────────────────

  useFocusEffect(
    useCallback(() => {
      if (!CURRENT_USER) { setLoading(false); return; }
      setLoading(true);
      setLoadError(false);
      // Same short cache as the Home (lib/homeCache.ts) — no re-read on every tab switch.
      cached('products', HOME_TTL.products, getProducts)
        .then(data => { setAllProducts(data); setLoading(false); })
        .catch(() => { setLoadError(true); setLoading(false); });
      getFavorites(CURRENT_USER).then(ids => setFavorites(new Set(ids)));
      cached('occupancy', HOME_TTL.occupancy, fetchAllOccupancy).then(setOccupancy).catch(() => setOccupancy(null));
      cached('homeConfig', HOME_TTL.config, getHomeConfig).then(c => setBudgetLak(c.budgetThresholdLak));
    }, [CURRENT_USER])
  );

  // Re-applied when `t` changes too (same ?q= link opened again — lib/navigation openAppRoute).
  useEffect(() => {
    if (initialQuery) setSearchQuery(initialQuery as string);
  }, [initialQuery, categoryToken]);

  // Category entry point: select it, clear every other filter, back to the top.
  const appliedToken = useRef<string | null>(null);
  useFocusEffect(useCallback(() => {
    const id = categoryParam ? String(categoryParam) : null;
    const token = `${id}:${categoryToken ?? ''}`;
    if (!id || appliedToken.current === token) return;
    appliedToken.current = token;
    if (!EXPLORE_CATEGORIES.some(c => c.id === id)) return;
    setActiveCategory(id);
    setSort('recommended');
    setSearchQuery('');
    setQuick(NO_QUICK);
    setUnderOverrideLak(null);
    setPeriod(null);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [categoryParam, categoryToken]));

  // "See all" from Home "Under X LAK a day" (or a slide link): the "Under X" chip, on.
  useEffect(() => {
    const max = Number(maxPrice);
    if (!maxPrice || !Number.isFinite(max) || max <= 0) return;
    setUnderOverrideLak(Math.round(max));
    setQuick(q => ({ ...q, under: true }));
  }, [maxPrice]);

  // Bag "Add more items": a valid future period (pick-up before return) → the filter.
  useEffect(() => {
    const a = Number(from), b = Number(to);
    if (!from || !to || !Number.isFinite(a) || !Number.isFinite(b) || a >= b || a < Date.now()) return;
    setPeriod({ pickupAt: new Date(a), returnAt: new Date(b) });
  }, [from, to]);

  // ── Favorites ─────────────────────────────────────────────────────────────

  const handleToggleFavorite = useCallback((productId: string) => {
    if (!CURRENT_USER) return;
    setFavorites(prev => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
        removeFavorite(CURRENT_USER, productId);
      } else {
        next.add(productId);
        addFavorite(CURRENT_USER, productId);
      }
      return next;
    });
  }, [CURRENT_USER]);

  // ── Request modal ─────────────────────────────────────────────────────────

  // "Ask for an item" writes a request — guests sign in first, then the form opens.
  const requireAccount = useRequireAccount();
  const openRequest = useCallback(() => {
    requireAccount({
      action: 'other',
      run: () => {
        setRequestText(searchQuery.trim());
        setRequestContact('');
        setRequestSent(false);
        setRequestBusy(false);
        setRequestError(false);
        // Prefilled with the category being browsed (optional, the renter can change it).
        setRequestCategory(activeCategory !== 'all' ? activeCategory : null);
        setRequestVisible(true);
      },
    });
  }, [searchQuery, requireAccount, activeCategory]);

  const closeRequest = useCallback(() => setRequestVisible(false), []);

  // ?ask=1 (Home banner): the same request sheet, once per `t` token (guests: sign-in first).
  const appliedAsk = useRef<string | null>(null);
  useFocusEffect(useCallback(() => {
    if (askParam !== '1') return;
    const token = categoryToken ?? '';
    if (appliedAsk.current === token) return;
    appliedAsk.current = token;
    openRequest();
  }, [askParam, categoryToken, openRequest]));

  const handleSubmitRequest = useCallback(async () => {
    if (!requestText.trim() || requestBusy) return;
    setRequestBusy(true);
    setRequestError(false);
    try {
      await submitItemRequest({ text: requestText, contact: requestContact, category: requestCategory });
      setRequestSent(true);
    } catch {
      setRequestError(true);
    }
    setRequestBusy(false);
  }, [requestText, requestContact, requestCategory, requestBusy]);

  // ── Derived state ─────────────────────────────────────────────────────────

  const clearAllFilters = useCallback(() => {
    setActiveCategory('all');
    setSearchQuery('');
    setQuick(NO_QUICK);
    setUnderOverrideLak(null);
    setPeriod(null);
  }, []);

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];

    if (searchQuery.trim()) {
      const q = searchQuery.trim();
      chips.push({
        id: 'search',
        label: `Search: ${q.length > 18 ? q.slice(0, 18) + '…' : q}`,
        onRemove: () => setSearchQuery(''),
      });
    }
    if (activeCategory !== 'all') {
      const cat = EXPLORE_CATEGORIES.find(c => c.id === activeCategory);
      chips.push({
        id: 'cat',
        label: cat?.name ?? activeCategory,
        onRemove: () => setActiveCategory('all'),
      });
    }
    return chips;
  }, [activeCategory, searchQuery]);

  // "Free this weekend": units free per product for the weekend window (booking rule).
  const weekend = useMemo(
    () => weekendWindow(new Date(), d => getAvailableTimeSlots(d, timeSlots)),
    [timeSlots],
  );
  const weekendUnitsById = useMemo(() => {
    const m = new Map<string, number>();
    if (!weekend || !occupancy) return m;
    // A weekend isn't whole weeks: weekly products (books) never show under "Free this weekend".
    for (const p of allProducts) m.set(p.id, rentalModeOf(p) === 'weekly' ? 0 : freeForWindow(p, occupancy.get(p.id), weekend));
    return m;
  }, [allProducts, occupancy, weekend]);
  // "Available now": a 1-day booking from the first slot left today (2h lead time) —
  // "Available tomorrow" from tomorrow's first slot once today has none left.
  const nowWindow = useMemo(
    () => availableNowWindow(new Date(), d => getAvailableTimeSlots(d, timeSlots)),
    [timeSlots],
  );
  const nowFreeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!nowWindow || !occupancy) return ids;
    // Weekly products: free for 7 days from the same first slot.
    for (const p of allProducts) {
      const win = rentalModeOf(p) === 'weekly' ? oneWeekFrom(nowWindow) : nowWindow;
      if (freeForWindow(p, occupancy.get(p.id), win) >= 1) ids.add(p.id);
    }
    return ids;
  }, [allProducts, occupancy, nowWindow]);
  // Same rule for the bag period ("Free {dates}" chip).
  const periodFreeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!period || !occupancy) return ids;
    const periodWeeks = isWholeWeeks(billableDaysFromDates(period.pickupAt, period.returnAt));
    for (const p of allProducts) {
      if (rentalModeOf(p) === 'weekly' && !periodWeeks) continue; // the bag's dates aren't whole weeks
      if (freeForWindow(p, occupancy.get(p.id), period) >= 1) ids.add(p.id);
    }
    return ids;
  }, [allProducts, occupancy, period]);
  // Default order = the session rotation ("Recommended": available first, then the seeded
  // shuffle). Search (lib/search.ts, debounced): relevance order while the sort is the
  // default; an explicit sort (Popular, price, newest) is respected.
  const search = useProductSearch(allProducts, searchQuery);
  const filteredProducts = useMemo(() => {
    const matched = filterProducts(allProducts, { category: activeCategory });
    const quickOk = (p: Product) =>
      (!quick.now || nowFreeIds.has(p.id))
      && (!quick.weekend || (weekendUnitsById.get(p.id) ?? 0) >= 1)
      && (!quick.under || (exchangeRate != null && dailyEquivalentUsd(p) > 0 && toLak(dailyEquivalentUsd(p), exchangeRate) <= underLak))
      && (!quick.newItems || p.showInNew === true)
      && (!period || periodFreeIds.has(p.id));
    const base = matched.filter(quickOk);
    if (!search.active) return sortProducts(base, sort, seed);
    const allowed = new Set(base.map(p => p.id));
    const ranked = search.results.filter(r => allowed.has(r.product.id)).map(r => r.product);
    return sort === 'recommended' ? ranked : sortProducts(ranked, sort, seed);
  }, [seed, allProducts, activeCategory, sort, exchangeRate, search, quick, nowFreeIds, weekendUnitsById, underLak, period, periodFreeIds]);
  const bestId = search.active && sort === 'recommended' ? bestMatchId(filteredProducts, search.scoreById) : null;

  const underLabel = underLak.toLocaleString('en-US');
  const defaultLabel = search.active ? EXPLORE_COPY.bestMatchSort : EXPLORE_COPY.sort.recommended;
  const sortLabel = sort === 'recommended' ? defaultLabel : EXPLORE_COPY.sort[sort];

  // Surprise card data (real only).
  const [quotes, setQuotes] = useState<ReviewQuote[]>([]);
  useEffect(() => {
    if (allProducts.length === 0) return;
    getReviewQuotes(allProducts).then(setQuotes).catch(() => setQuotes([]));
  }, [allProducts]);
  const residentPct = useResidentPromo();
  const loyalty = useMyLoyalty();
  const avgPoints = useAveragePointsPerRental();
  const surprisePools = useMemo(() => {
    const why = whyBuyCatalogueRanked(allProducts, exchangeRate)[0];
    const loyaltyLine = !loyalty.loading && !loyalty.excluded && loyalty.progress?.next
      ? loyaltyCardSubline(loyalty.progress, avgPoints, loyalty.config) : null;
    return {
      collection: search.collections.map(c => ({ kind: 'collection', collection: c }) as Surprise),
      review: quotes.map(q => ({ kind: 'review', quote: q }) as Surprise),
      whyBuy: why ? [{ kind: 'whyBuy', pick: why } as Surprise] : [],
      resident: residentPct ? [{ kind: 'resident', percent: residentPct } as Surprise] : [],
      loyalty: loyaltyLine ? [{ kind: 'loyalty', line: loyaltyLine } as Surprise] : [],
    } satisfies Record<Surprise['kind'], Surprise[]>;
  }, [allProducts, exchangeRate, search.collections, quotes, residentPct, loyalty, avgPoints]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const used: Record<Surprise['kind'], number> = { collection: 0, review: 0, whyBuy: 0, resident: 0, loyalty: 0 };
    let turn = 0;
    const nextSurprise = (): Surprise | null => {
      for (let k = 0; k < SURPRISE_ORDER.length; k++) {
        const kind = SURPRISE_ORDER[(turn + k) % SURPRISE_ORDER.length];
        const pool = surprisePools[kind];
        if (pool.length === 0) continue;
        turn = (turn + k + 1) % SURPRISE_ORDER.length;
        return pool[used[kind]++ % pool.length];
      }
      return null;
    };
    for (let i = 0, pair = 0; i < filteredProducts.length; i += 2, pair++) {
      out.push({ key: `p${filteredProducts[i].id}`, kind: 'pair', items: filteredProducts.slice(i, i + 2) });
      const more = i + 2 < filteredProducts.length;
      if (!search.active && more && (pair + 1) % SURPRISE_EVERY === 0) {
        const item = nextSurprise();
        if (item) out.push({ key: `s${pair}`, kind: 'surprise', item });
      }
    }
    return out;
  }, [filteredProducts, search.active, surprisePools]);

  // ── Render ────────────────────────────────────────────────────────────────

  const { openQuickAdd } = useQuickAdd();
  const renderCard = useCallback((item: Product) => {
    const availability = gridAvailability(item, occupancy ? (occupancy.get(item.id) ?? []) : undefined);
    const locked = getProductAccessState(item, userTier ?? null).locked;
    return (
    <ProductGridCard
      key={item.id}
      product={item}
      width={CARD_WIDTH}
      onPress={() => router.push(`/product/${item.id}`)}
      isFavorite={favorites.has(item.id)}
      onToggleFavorite={() => handleToggleFavorite(item.id)}
      exchangeRate={exchangeRate}
      userTier={userTier ?? null}
      availability={availability}
      bestMatch={item.id === bestId}
      matchPercent={isAdmin && search.active ? (search.scoreById.get(item.id) ?? null) : null}
      weekendUnits={quick.weekend ? (weekendUnitsById.get(item.id) ?? null) : null}
      quickAdd={locked ? null : period || !availability ? 'now' : 'later'}
      onQuickAdd={() => openQuickAdd(item, period ? { window: period } : { availableToday: !availability })}
    />
    );
  }, [favorites, handleToggleFavorite, router, exchangeRate, userTier, occupancy, bestId, isAdmin, search, quick.weekend, weekendUnitsById, openQuickAdd, period]);


  const toggleQuick = (k: QuickKey) => {
    // Turning "Under X" off forgets a link's custom value (back to the admin threshold).
    if (k === 'under' && quick.under) setUnderOverrideLak(null);
    setQuick(q => ({ ...q, [k]: !q[k] }));
  };
  const quickChips: { key: QuickKey; label: string; icon?: 'calendar'; disabled?: boolean }[] = [
    {
      key: 'now',
      label: nowWindow?.day === 'tomorrow' ? EXPLORE_COPY.chips.tomorrow : EXPLORE_COPY.chips.now,
      disabled: !nowWindow || !occupancy,
    },
    { key: 'weekend', label: EXPLORE_COPY.chips.weekend, icon: 'calendar', disabled: !weekend || !occupancy },
    { key: 'under', label: EXPLORE_COPY.chips.under(underLabel) },
    { key: 'newItems', label: EXPLORE_COPY.chips.newItems },
  ];

  // Search field + categories: the list's sticky row (one instance).
  const searchAndCategories = (
    <>
      <BrandSearchBar
        compact={compact}
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={EXPLORE_COPY.searchPlaceholder}
      />
      <View style={{ marginTop: 12 }}>
        <CategoryFilterRow categories={EXPLORE_CATEGORIES} active={activeCategory} onSelect={setActiveCategory} />
      </View>
    </>
  );

  // Items in the selected category (catalogue only, whatever the other filters).
  const categoryCount = useMemo(
    () => (activeCategory === 'all' ? allProducts.length : allProducts.filter(p => inCategory(p, activeCategory)).length),
    [allProducts, activeCategory],
  );

  const header = (
    <View onLayout={e => { stickAt.current = e.nativeEvent.layout.height; }}>
      <View style={styles.headerBand}>
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{EXPLORE_COPY.title}</Text>
            {activeCategory !== 'all' && EXPLORE_COPY.categoryLines[activeCategory] ? (
              // The category's own line + how many items it has.
              <Text style={styles.oneLiner} numberOfLines={2}>
                {EXPLORE_COPY.categoryLines[activeCategory]}
                <Text style={styles.categoryCount}>{` · ${plural(categoryCount, 'item')}`}</Text>
              </Text>
            ) : (
              <RotatingLine lines={EXPLORE_COPY.oneLiners} style={styles.oneLiner} />
            )}
          </View>
        </View>
      </View>
    </View>
  );

  // Sticky row: white at rest (continues the header band), opaque porcelain once pinned;
  // the hairline is always there, so pinning never shifts the layout.
  const searchRow = (
    <View style={[styles.stickyRow, compact && styles.stickyRowCompact, pinned && styles.stickyRowPinned]}>
      {searchAndCategories}
    </View>
  );

  const controls = (
    <View>
      <AccountBanners flush />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
        {period && (
          <PressScale
            style={[styles.quickChip, styles.quickChipOn, !occupancy && UI.btnDisabled]}
            onPress={() => setPeriod(null)}
            accessibilityLabel={EXPLORE_COPY.chips.removePeriod}
          >
            <Feather name="calendar" size={13} color={SHADES.amber} />
            <Text style={[styles.quickChipText, styles.quickChipTextOn]}>{EXPLORE_COPY.chips.period(fmtPeriod(period.pickupAt, period.returnAt))}</Text>
            <Feather name="x" size={13} color={SHADES.cream} />
          </PressScale>
        )}
        {quickChips.map(c => (
          <PressScale
            key={c.key}
            style={[styles.quickChip, quick[c.key] && styles.quickChipOn, c.disabled && UI.btnDisabled]}
            onPress={() => toggleQuick(c.key)}
            disabled={c.disabled}
          >
            {c.icon && <Feather name={c.icon} size={13} color={quick[c.key] ? SHADES.amber : SHADES.carbon} />}
            <Text style={[styles.quickChipText, quick[c.key] && styles.quickChipTextOn]}>{c.label}</Text>
          </PressScale>
        ))}
      </ScrollView>

      {activeChips.length > 0 && (
        <View style={styles.resultsChipsRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.activeChipsContent}>
            {activeChips.map(chip => <ActiveChip key={chip.id} label={chip.label} onRemove={chip.onRemove} />)}
            <TouchableOpacity onPress={clearAllFilters} hitSlop={8} style={{ justifyContent: 'center' }}>
              <Text style={styles.clearAllText}>Clear all</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      )}

      {/* Sort selector alone on a small right-aligned line (no results count). */}
      {!loading && (
        <View style={styles.resultsBar}>
          <TouchableOpacity onPress={() => setSortVisible(true)} hitSlop={8} style={styles.sortBtn} accessibilityRole="button" accessibilityLabel={`Sort: ${sortLabel}`}>
            <Text style={UI.link}>{sortLabel}</Text>
            <Feather name="chevron-down" size={14} color={SHADES.amberText} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const listData = useMemo<ListRow[]>(() => [
    { key: 'search', kind: 'search' },
    { key: 'controls', kind: 'controls' },
    ...(loading ? [{ key: 'skeleton', kind: 'skeleton' as const }] : rows.length > 0 ? rows : [{ key: 'empty', kind: 'empty' as const }]),
  ], [loading, rows]);

  // Rebuilt each render on purpose: the search / controls / empty rows read live state
  // (product cards are memoised, so this stays cheap).
  const renderRow = ({ item }: { item: ListRow }) => {
    switch (item.kind) {
      case 'search': return searchRow;
      case 'controls': return controls;
      case 'pair': return <View style={styles.row}>{item.items.map(renderCard)}</View>;
      case 'surprise': return <View style={styles.surprise}><SurpriseCard item={item.item} /></View>;
      case 'skeleton':
        return (
          <View style={styles.skeletonGrid}>
            {[0, 1, 2, 3].map(i => <View key={i} style={[styles.skeletonCard, { height: cardLayout.card }]} />)}
          </View>
        );
      case 'empty':
        return search.active && allProducts.length > 0 ? (
          <SearchEmptyState
            query={search.query}
            collections={search.collections}
            onRequestItem={openRequest}
            onCategory={id => { setSearchQuery(''); setActiveCategory(id); listRef.current?.scrollToOffset({ offset: 0, animated: false }); }}
          />
        ) : activeCategory !== 'all' && categoryCount === 0 && allProducts.length > 0 ? (
          <CategoryEmptyState category={activeCategory} onRequestItem={openRequest} />
        ) : (
          <SmartEmptyState
            catalogueEmpty={allProducts.length === 0}
            onClearFilters={clearAllFilters}
            onRequestItem={openRequest}
          />
        );
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* One flex child: the list (search + categories = its sticky row) — Fabric-safe. */}
      <View style={{ flex: 1 }}>
        {loadError ? (
          <View style={styles.loadError}>
            <Feather name="alert-circle" size={28} color={SHADES.carbonMuted} />
            <Text style={styles.loadErrorTitle}>Couldn&apos;t load items</Text>
            <Text style={styles.loadErrorBody}>Check your connection and try again.</Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            style={styles.grid}
            data={listData}
            renderItem={renderRow}
            keyExtractor={item => item.key}
            contentContainerStyle={styles.gridContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            extraData={{ favorites, productCount: allProducts.length, compact, pinned, searchQuery, activeCategory, quick, sort, period, loading }}
            ListHeaderComponent={header}
            // data[0] = the search row; index 0 here is the ListHeaderComponent.
            stickyHeaderIndices={[1]}
            ListFooterComponent={!loading && rows.length > 0 ? <View style={{ marginTop: 4 }}><AskCard onPress={openRequest} /></View> : null}
            scrollEventThrottle={16}
            onScroll={onListScroll}
          />
        )}
      </View>

      {/* ── Sort-only menu ─────────────────────────────────────────────────── */}
      <SortMenu
        visible={sortVisible}
        value={sort}
        defaultLabel={defaultLabel}
        onSelect={setSort}
        onClose={() => setSortVisible(false)}
      />

      {/* ── Request item modal ────────────────────────────────────────────── */}
      <Modal
        visible={requestVisible}
        transparent
        animationType="fade"
        onRequestClose={closeRequest}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          style={styles.requestModalWrap}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={closeRequest} />
          <View style={styles.requestCard}>
            {requestSent ? (
              <View style={styles.requestConfirm}>
                <View style={styles.requestCheckCircle}>
                  <Feather name="check" size={28} color={COLORS.carbon} />
                </View>
                <Text style={styles.requestConfirmTitle}>Request sent!</Text>
                <Text style={styles.requestConfirmSub}>
                  We&apos;ll look into it and let you know as soon as we can.
                </Text>
                <TouchableOpacity style={[styles.applyBtn, { marginTop: 24 }]} onPress={closeRequest}>
                  <Text style={styles.applyText}>Close</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <Text style={styles.requestTitle}>Request an item</Text>
                <Text style={styles.requestSub}>Can&apos;t find what you need? Tell us.</Text>

                <Text style={styles.sectionLabel}>What are you looking for?</Text>
                <TextInput
                  style={styles.requestInput}
                  value={requestText}
                  onChangeText={setRequestText}
                  placeholder="e.g. Stand-up paddle board, projector…"
                  placeholderTextColor={COLORS.fg3}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                />

                <Text style={[styles.sectionLabel, { marginTop: 16 }]}>Category (optional)</Text>
                <View style={styles.requestCats}>
                  {ITEM_REQUEST_CATEGORIES.map(id => {
                    const on = requestCategory === id;
                    const label = EXPLORE_CATEGORIES.find(c => c.id === id)?.name ?? id;
                    return (
                      <TouchableOpacity key={id} style={[UI.choice, on && UI.choiceOn]} onPress={() => setRequestCategory(on ? null : id)} activeOpacity={0.8}>
                        <Text style={[UI.choiceText, on && UI.choiceTextOn]}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { marginTop: 16 }]}>Contact (optional)</Text>
                <TextInput
                  style={[styles.requestInput, styles.requestInputSingle]}
                  value={requestContact}
                  onChangeText={setRequestContact}
                  placeholder="Your email or phone number"
                  placeholderTextColor={COLORS.fg3}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />

                {requestError && <Text style={[UI.errorText, { marginTop: 12 }]}>Couldn’t send your request. Please try again.</Text>}
                <View style={[styles.sheetActions, { marginTop: 20 }]}>
                  <TouchableOpacity style={styles.resetBtn} onPress={closeRequest}>
                    <Text style={styles.resetText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.applyBtn, !requestText.trim() && styles.applyBtnDisabled]}
                    onPress={handleSubmitRequest}
                    disabled={!requestText.trim() || requestBusy}
                  >
                    <Text style={styles.applyText}>
                      {requestBusy ? 'Sending…' : 'Send request'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

/** No search result: suggestions — categories and published "Got plans?" collections. */
function SearchEmptyState({ query, collections, onRequestItem, onCategory }: {
  query: string; collections: CollectionDoc[]; onRequestItem: () => void; onCategory: (id: string) => void;
}) {
  const router = useRouter();
  return (
    <View style={styles.searchEmpty}>
      <Text style={styles.emptyTitle}>{SEARCH_COPY.noResults(query)}</Text>
      <Text style={[styles.emptySub, { marginBottom: 16 }]}>{SEARCH_COPY.noResultsSub}</Text>
      <Text style={styles.suggestLabel}>{SEARCH_COPY.categoriesLabel}</Text>
      <View style={styles.suggestRow}>
        {CATEGORIES.filter(c => c.id !== 'all').map(c => (
          <PressScale key={c.id} style={styles.suggestCat} onPress={() => onCategory(c.id)}>
            <CategoryBadge cat={c.id} size={SIZES.categoryCircle} />
            <Text style={styles.suggestCatText} numberOfLines={1}>{c.name}</Text>
          </PressScale>
        ))}
      </View>
      {collections.length > 0 && (
        <>
          <Text style={[styles.suggestLabel, { marginTop: 18 }]}>{SEARCH_COPY.collectionsLabel}</Text>
          <View style={styles.suggestRow}>
            {collections.slice(0, 4).map(c => {
              const t = COLLECTION_TILE[c.shade] ?? COLLECTION_TILE.carbonLight;
              return (
                <PressScale key={c.id} style={[styles.suggestCol, { backgroundColor: t.bg }]} onPress={() => router.push(`/collection/${c.id}`)}>
                  <MaterialCommunityIcons name={c.icon} size={18} color={t.icon} />
                  <Text style={[styles.suggestColText, { color: t.title }]} numberOfLines={1}>{c.title}</Text>
                </PressScale>
              );
            })}
          </View>
        </>
      )}
      <View style={{ marginTop: 22, alignSelf: 'stretch' }}><AskCard onPress={onRequestItem} /></View>
    </View>
  );
}

/**
 * A category with NO product yet: its own title, "We're adding {category} gear soon…",
 * carbon "Notify me when items arrive" (category watch — guests sign in first) and an
 * outline "Ask for an item" (the request flow).
 */
function CategoryEmptyState({ category, onRequestItem }: { category: string; onRequestItem: () => void }) {
  const watched = useMyCategoryWatches().has(category);
  const requireAccount = useRequireAccount();
  const [error, setError] = useState(false);
  const name = CATEGORIES.find(c => c.id === category)?.name ?? category;
  const toggle = () => requireAccount({
    action: 'notify', itemName: `${name} gear`,
    run: () => {
      setError(false);
      (watched ? unwatchCategory(category) : watchCategory(category)).catch(() => setError(true));
    },
  });
  return (
    <View style={styles.empty}>
      <CategoryBadge cat={category} size={64} />
      <Text style={[styles.emptyTitle, { marginTop: 16 }]}>{EXPLORE_COPY.categoryEmptyTitles[category] ?? EXPLORE_COPY.categoryEmptySub(name)}</Text>
      <Text style={styles.emptySub}>{EXPLORE_COPY.categoryEmptySub(name)}</Text>
      {watched ? (
        <View style={styles.catWatchOn}>
          <MaterialCommunityIcons name="bell-check-outline" size={18} color={SHADES.amberDeep} />
          <Text style={styles.catWatchOnText}>{EXPLORE_COPY.categoryNotifying}</Text>
          <TouchableOpacity onPress={toggle} hitSlop={10} style={{ marginLeft: 'auto' }}>
            <Text style={styles.catWatchCancel}>{EXPLORE_COPY.categoryNotifyCancel}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <PressScale style={[UI.btnPrimary, styles.catBtn, { backgroundColor: SHADES.carbon }]} onPress={toggle}>
          <Feather name="bell" size={16} color={SHADES.amber} />
          <Text style={[UI.btnPrimaryText, { color: SHADES.white }]}>{EXPLORE_COPY.categoryNotify}</Text>
        </PressScale>
      )}
      {error && <Text style={[UI.errorText, { marginTop: 8 }]}>{EXPLORE_COPY.categoryNotifyError}</Text>}
      <PressScale style={[UI.btnSecondary, styles.catBtn]} onPress={onRequestItem}>
        <Text style={UI.btnSecondaryText}>{EXPLORE_COPY.askItem}</Text>
      </PressScale>
    </View>
  );
}

function SmartEmptyState({
  catalogueEmpty,
  onClearFilters,
  onRequestItem,
}: {
  catalogueEmpty: boolean;
  onClearFilters: () => void;
  onRequestItem: () => void;
}) {
  if (catalogueEmpty) {
    return (
      <View style={styles.empty}>
        <View style={styles.emptyIconWrap}>
          <Feather name="package" size={32} color={COLORS.fg3} />
        </View>
        <Text style={styles.emptyTitle}>No items yet</Text>
        <Text style={styles.emptySub}>
          We&apos;re adding new items soon — check back later.
        </Text>
        <View style={{ marginTop: 22, alignSelf: 'stretch' }}><AskCard onPress={onRequestItem} /></View>
      </View>
    );
  }

  return (
    <View style={styles.empty}>
      <View style={styles.emptyIconWrap}>
        <Feather name="package" size={32} color={COLORS.fg3} />
      </View>
      <Text style={styles.emptyTitle}>No items match your search</Text>
      <Text style={styles.emptySub}>
        Try adjusting your filters or browsing another category.
      </Text>
      <TouchableOpacity style={styles.clearFiltersBtn} onPress={onClearFilters}>
        <Text style={styles.clearFiltersBtnText}>Clear filters</Text>
      </TouchableOpacity>
      <View style={{ marginTop: 22, alignSelf: 'stretch' }}><AskCard onPress={onRequestItem} /></View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // Title band only (the sticky row below continues it in white and carries the hairline).
  headerBand: {
    backgroundColor: SHADES.white, marginHorizontal: -H_PAD, paddingHorizontal: H_PAD, paddingTop: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 6 },
  oneLiner: { fontSize: 14, fontWeight: '500', color: SHADES.carbonMuted, marginTop: 2 },
  categoryCount: { fontWeight: '700', color: SHADES.carbon },
  catBtn: { alignSelf: 'stretch', marginTop: 12 },
  catWatchOn: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12,
    height: SIZES.btn, borderRadius: 14, paddingHorizontal: 16, backgroundColor: SHADES.amberLight,
  },
  catWatchOnText: { ...TYPE.button, color: SHADES.amberDeep },
  catWatchCancel: { ...TYPE.buttonCard, color: SHADES.amberDeep },
  quickRow: { gap: 8, paddingVertical: 14 },
  quickChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: SIZES.tab, paddingHorizontal: SIZES.chipPadX, borderRadius: 11,
    backgroundColor: SHADES.white, borderWidth: 0.5, borderColor: SHADES.border,
  },
  quickChipOn: { backgroundColor: SHADES.carbon, borderColor: SHADES.carbon },
  quickChipText: { ...TYPE.tab, color: SHADES.carbon },
  quickChipTextOn: { color: SHADES.cream },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  // The list's sticky row (search + categories): full width, opaque.
  stickyRow: {
    marginHorizontal: -H_PAD, paddingHorizontal: H_PAD, paddingTop: 8, paddingBottom: 12,
    backgroundColor: SHADES.white, borderBottomWidth: 0.5, borderBottomColor: SHADES.border,
  },
  stickyRowCompact: { paddingTop: 4, paddingBottom: 8 },
  stickyRowPinned: { backgroundColor: COLORS.porcelain },
  searchEmpty: { paddingTop: 32, paddingHorizontal: 4 },
  suggestLabel: { fontSize: 13, fontWeight: '700', color: SHADES.carbonMuted, marginBottom: 10 },
  suggestRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  suggestCat: { width: 64, alignItems: 'center', gap: 6 },
  suggestCatText: { fontSize: 12, fontWeight: '600', color: SHADES.carbon },
  suggestCol: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, maxWidth: '100%' },
  suggestColText: { fontSize: 13, fontWeight: '700' },
  // White behind the status bar (matches the white header band); list on porcelain.
  container: { flex: 1, backgroundColor: SHADES.white },

  // ── Header ────────────────────────────────────────────────────────────────
  header: {
    paddingHorizontal: H_PAD,
    paddingTop: 6,
    backgroundColor: COLORS.porcelain,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: COLORS.fg3,
    marginBottom: 4,
  },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: -0.6, color: SHADES.carbon, lineHeight: 28 },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 14,
  },
  locationText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.fg3,
  },

  // ── Category chips ────────────────────────────────────────────────────────
  chipsScroll: {
    marginBottom: 10,
  },
  chipsContent: {
    gap: 8,
    alignItems: 'center',
    paddingRight: H_PAD,
  },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.softGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: COLORS.carbon,
    borderColor: COLORS.carbon,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.carbon,
  },
  chipTextActive: {
    color: COLORS.porcelain,
  },

  // ── Results bar ───────────────────────────────────────────────────────────
  resultsBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingBottom: 10, marginTop: -4 },
  resultsCount: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.fg3,
  },
  resultsNum: { fontWeight: '800', color: SHADES.carbon },
  clearAllText: { fontSize: 12.5, fontWeight: '700', color: SHADES.amberText, marginLeft: 4 },

  // ── Active filter chips ───────────────────────────────────────────────────
  resultsChipsRow: {
    marginBottom: 10,
  },
  activeChipsContent: {
    gap: 8,
    paddingRight: H_PAD,
  },
  activeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: COLORS.warmBeige,
  },
  activeChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.carbon,
  },

  // ── Load error ────────────────────────────────────────────────────────────
  loadError: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 6,
  },
  loadErrorTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.carbon,
    textAlign: 'center',
    marginTop: 8,
  },
  loadErrorBody: {
    fontSize: 13,
    color: COLORS.fg3,
    textAlign: 'center',
    lineHeight: 20,
  },

  // ── Skeleton loading ──────────────────────────────────────────────────────
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: COL_GAP,
    paddingHorizontal: H_PAD,
    paddingTop: 8,
  },
  skeletonCard: {
    width: CARD_WIDTH,
    borderRadius: 12,
    backgroundColor: COLORS.softGray200,
  },

  // ── FlatList grid ─────────────────────────────────────────────────────────
  grid: { flex: 1, backgroundColor: COLORS.porcelain },
  gridContent: { paddingHorizontal: H_PAD, paddingBottom: 36 },
  row: { flexDirection: 'row', gap: COL_GAP, marginBottom: COL_GAP },
  surprise: { marginBottom: COL_GAP },

  // ── Smart empty state ─────────────────────────────────────────────────────
  empty: {
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 32,
  },
  emptyIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: COLORS.softGray200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: COLORS.carbon,
    marginTop: 18,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    color: COLORS.fg3,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  clearFiltersBtn: {
    height: 46,
    paddingHorizontal: 28,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.softGray,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  clearFiltersBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.carbon,
  },
  requestItemBtn: {
    height: 46,
    paddingHorizontal: 32,
    borderRadius: 10,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.amber,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  requestItemBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.carbon,
  },

  // ── Sheets (request modal) ────────────────────────────────────────────────

  requestCats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: COLORS.fg3,
    marginBottom: 10,
  },

  // Sheet footer actions
  sheetActions: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 16,
  },
  resetBtn: {
    flex: 1,
    height: 46,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.softGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.carbon,
  },
  applyBtn: {
    flex: 2,
    height: 46,
    borderRadius: 10,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.amber,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  applyBtnDisabled: {
    backgroundColor: COLORS.softGray,
    shadowOpacity: 0,
    elevation: 0,
  },
  applyText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.carbon,
  },

  // ── Request modal ─────────────────────────────────────────────────────────
  requestModalWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    backgroundColor: 'rgba(30,30,30,0.55)',
  },
  requestCard: {
    width: '100%',
    backgroundColor: COLORS.porcelain,
    borderRadius: 16,
    padding: 20,
  },
  requestTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: COLORS.carbon,
    marginBottom: 4,
  },
  requestSub: {
    fontSize: 13,
    color: COLORS.fg3,
    marginBottom: 20,
  },
  requestInput: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.softGray,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 14,
    color: COLORS.carbon,
    minHeight: 80,
  },
  requestInputSingle: {
    minHeight: 48,
  },
  requestConfirm: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  requestCheckCircle: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: COLORS.amber,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  requestConfirmTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.carbon,
    marginBottom: 8,
  },
  requestConfirmSub: {
    fontSize: 13,
    color: COLORS.fg3,
    textAlign: 'center',
    lineHeight: 20,
  },
});
