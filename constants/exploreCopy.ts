// Every Explore / quick-add string (validated mockups) — edit here only. Sentence case.
import { CLIENT_CATEGORIES } from '@/functions/src/shared/categories';

export const EXPLORE_COPY = {
  title: 'Explore',
  oneLiners: [
    "Everything you'll never have to store.",
    'Rent the drill. Skip the drawer.',
    'Your closet called. It says thanks.',
  ],
  searchPlaceholder: 'Tent, drill, board game…',
  // A selected category replaces the rotating line: its own line + "· {n} items".
  // Lines / empty titles live in the category config (functions/src/shared/categories.ts).
  categoryLines: Object.fromEntries(CLIENT_CATEGORIES.map(c => [c.id, c.line])) as Record<string, string>,
  // Empty category (no product at all in it).
  categoryEmptyTitles: Object.fromEntries(CLIENT_CATEGORIES.map(c => [c.id, c.emptyTitle])) as Record<string, string>,
  categoryEmptySub: (name: string) => `We’re adding ${name} gear soon. Want to be the first to know?`,
  categoryNotify: 'Notify me when items arrive',
  categoryNotifying: 'We’ll let you know',
  categoryNotifyCancel: 'Cancel',
  categoryNotifyError: 'Couldn’t save — try again.',
  askItem: 'Ask for an item',
  allCategory: 'All',

  chips: {
    now: 'Available now', tomorrow: 'Available tomorrow',
    weekend: 'Free this weekend', under: (x: string) => `Under ${x}`, newItems: 'New',
    /** Bag "Add more items" period (removable). */
    period: (dates: string) => `Free ${dates}`,
    removePeriod: 'Remove the date filter',
  },
  bestMatchSort: 'Best match',
  /** Sort-only menu (the "Popular ▾" link above the grid). */
  sort: {
    title: 'Sort by',
    recommended: 'Recommended', popular: 'Popular', 'price-asc': 'Price: low to high', 'price-desc': 'Price: high to low', newest: 'Newest',
  },

  // Card signal line — real data only, first applicable.
  signal: {
    backOn: (d: string) => `Back on ${d}`,
    fullyBooked: 'Fully booked',
    unavailable: 'Unavailable', // cards (narrow); the product page keeps its full sentence
    lastOneWeekend: 'Only 1 left this weekend',
    rentedThisMonth: (n: number) => `Rented ${n}× this month`,
    rentalsWord: (n: number) => (n === 1 ? ' rental' : ' rentals'),
  },

  ask: { title: "Can't find it? Ask us.", sub: 'Tell us what you need. We might just get it.' },

  quickAdd: {
    when: 'When do you need it?',
    weekend: (dates: string) => `This weekend · ${dates}`,
    oneWeek: (dates: string) => `1 week · ${dates}`,
    notFreeWeek: 'Not free this week',
    tomorrow: 'Tomorrow',
    pickDates: 'Pick dates',
    notFreeWeekend: 'Not free this weekend',
    notFreeTomorrow: 'Not free tomorrow',
    notFreeDates: 'Not free on these dates',
    pickup: 'Pick-up',
    return: 'Return',
    days: (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`,
    add: 'Add to bag',
    payLater: 'Pay at pick-up.',
    added: 'Added to your bag',
    viewBag: 'View bag',
    error: "Couldn't add it to your bag. Please try again.",
    chooseDates: 'Choose your dates in the calendar.',
    deposit: 'Refundable deposit',
    depositPerUnit: (qty: number, unit: string) => `${qty} × ${unit} LAK`,
    returnBeforePickup: 'Pick a return time after the pick-up.',
    close: 'Close',
  },

  surprise: {
    collectionsLabel: 'Got plans?',
    reviewBy: (name: string, product: string) => `${name} · rented the ${product.toLowerCase()}`,
    residentTitle: (pct: number) => `Residents pay a ${pct}% lower deposit`,
    residentSub: 'Living in Laos? Verify your residency once.',
    loyaltyTitle: (line: string) => line,
    loyaltySub: 'Every rental brings you closer.',
  },
} as const;
