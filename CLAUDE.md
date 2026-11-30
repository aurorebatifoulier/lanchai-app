@AGENTS.md
# CLAUDE.md — LANCHAI

Project context for Claude Code. Read this before working on the codebase.

## Overview

LANCHAI is a mobile app for renting objects and services in Vientiane, Laos —
"rent instead of buy" for a city audience of expats, travelers, digital nomads,
and young professionals.

- Taglines: "Rent. Return. Repeat." / "Why buy it when you can rent it?"
- Built by Aurore (French entrepreneur based in Vientiane) and a co-founder. Pre-launch.
- Customer contact channel: WhatsApp Business (used for contact, not as a catalogue).

## Tech stack

- React Native with Expo, **SDK 54** (new architecture enabled).
- Routing: **expo-router** (file-based routing under `app/`).
- Language: **TypeScript**.
- Backend: **Firebase** — Firestore + Authentication. **Region: `asia-southeast1`**
  (keep all Firebase config consistent with this region).
- Cloud Functions (`functions/`): **Node.js 22** runtime (`functions/package.json`'s
  `engines.node` — the sole place the runtime is pinned; `firebase.json` has no
  separate runtime override, confirmed via search). Migrated from Node 20 in
  2026-08 ahead of its 2026-10-30 deprecation. `firebase-admin@12.7.0`/
  `firebase-functions@7.3.2` both only declare a lower-bound `engines.node` (no
  upper cap), so future dependency bumps here are unlikely to block a future
  runtime bump either — still worth a quick `engines` check before the next one.
- Linting: ESLint (`eslint.config.js`).
- Tested on a physical Android device (Samsung S25 Ultra) via **Expo Go**. Start with
  `npm start` (= `expo start --go`) or `npm run tunnel` — plain `npx expo start` opens in
  development-build mode because expo-dev-client is installed; `npm run start:dev` for a
  dev build. **Node 22** locally (`.nvmrc`, `engines` >=20.19.4 <23; Node 26 breaks the
  @expo/ngrok tunnel), CI on Node 22.
- Repo: `aurorebatifoulier/lanchai-app`, default branch `master`.
- Expo plugins in use: `expo-router`, `expo-image-picker`, `expo-splash-screen`.

## Project structure

High-level map — verify against the actual tree when unsure.

- `app/` — screens and routes (expo-router file-based routing)
- `components/` — reusable UI components
- `constants/` — colors, theme, static config
- `contexts/` — React contexts (e.g. auth)
- `hooks/` — custom React hooks
- `lib/` — Firebase initialization and shared libraries
- `utils/` — helper functions
- `assets/` — images and icons
- `firestore.rules` — Firestore security rules (see Gotchas)
- `app.json` — Expo config

## Brand & design system

Follow these strictly for any UI work.

- Colors: **Amber `#F4B400`**, **Carbon `#1E1E1E`**, **Cream `#FAFAF7`**.
- **No gradients.**
- Shapes: rounded rectangles.
- Text: **sentence case everywhere** (not Title Case, not ALL CAPS) — including
  buttons, labels, and headings.
- Overall feel: clean, modern, uncluttered, friendly.
- In-app copy is in **English** (international / expat audience).

## What's already built

Renter and admin surfaces are both essentially feature-complete — see
`docs/STATUS_REPORT_2026-10.md` for the full file-by-file inventory (a point-in-time
audit; re-verify anything load-bearing against the actual code rather than trusting
a snapshot indefinitely).

- **Renter:** Home, Explore/Catalogue (filters, sort, search, favorites), product
  detail, booking flow (single-item + multi-item Bag), My Rentals (cancellation, QR
  codes, downloadable PDF receipt), reviews (submission screen + `averageRating`
  recompute — fully built, see below), favorites, chat (text/image/video), in-app
  notifications, loyalty (points/tiers/coupons + tier-gated early access/exclusive
  access), BtoB accounts, claims/disputes, onboarding, account management (incl.
  deletion, password change, email verification).
- **Admin:** products, reservations, inventory/stock dashboard, admin calendar,
  handover/return checklists (single-item + chained multi-item), damage/loss/late
  assessment, return closeout + settlement + PDF receipt, multi-currency deposits,
  exchange-rate/VAT settings, reviews moderation, broadcasts, BtoB validation, claims
  handling.
- **Backend:** real Firebase Auth, Firestore security rules (admin-gated throughout,
  cross-checked against every collection/subcollection actually used in code with no
  gaps found), Cloud Functions (scheduled, Firestore-triggered and 24 callables — each probed public-invoker OK on 2026-10-30, Node 22). The
  project is on the **Blaze (paid) plan** — Storage uploads (chat images/videos,
  claim evidence, product photos, profile photos, business documents) and Cloud
  Functions are live in production, not just configured. Do not reintroduce a
  "treat Storage/Functions as unavailable" assumption anywhere in this codebase.
- **Reviews → `averageRating`** (previously tracked here as a future roadmap item —
  it's done): submission screen at `app/review/[productId].tsx`, `submitReview()`
  (`lib/firestore.ts`) writes to `reviews/{productId}/reviews/{reservationId}` and
  recomputes `averageRating`/`reviewCount` client-side (no Cloud Function — fine,
  since Blaze doesn't require one here, it's just how it was built), the "How was
  your rental?" notification already deep-links to `/review/{productId}`, Firestore
  rules already cover the collection, and all 4 rating-display sites already read
  `product.averageRating`. Admin moderation (`app/admin/reviews.tsx`) uses the
  documented per-product-loop workaround, not `collectionGroup` (see Gotchas below).

## Not built yet (roadmap)

- **Device push notifications** (FCM / `expo-notifications`) — not implemented.
  This is distinct from the in-app, Firestore-backed notification inbox
  (`notifications/{uid}/items`, `app/notifications.tsx`), which is already built and
  working — this item is specifically about OS-level push when the app isn't open.

## Key product decisions

- Deposit / caution model: three item-value tiers × customer-type modifiers, with an
  optional damage-waiver surcharge.
- Customer requests for unavailable items flow into the Firestore `requests` collection.
- WhatsApp Business = contact point only.

## Gotchas

- **Firestore rules:** editing `firestore.rules` locally does NOT deploy them. They
  only take effect after being manually copy-pasted into the Firebase console. Flag
  this whenever rules change.
- **Functions deploy always compiles first:** `firebase.json` has the functions
  `predeploy` `npm --prefix "$RESOURCE_DIR" run build` (added 2026-11-20). Before it,
  `firebase deploy --only functions` uploaded whatever stale `functions/lib` was on disk
  (gitignored) — the packs and roles functions stayed undeployed (404) until a manual build
  on 2026-11-20. Never remove it; verify a new callable with the curl probe (401 = OK).
- **Firebase region** is `asia-southeast1` — don't introduce config that assumes a
  different region.
- **Firebase plan is Blaze (paid), not Spark.** Storage uploads and Cloud Functions
  are live in production. Device push notifications (FCM) are still genuinely
  unbuilt, but that's a missing-feature gap, not a plan restriction — see "Not built
  yet" above.
- **`Timestamp.now()` vs `serverTimestamp()`:** default to `serverTimestamp()`
  everywhere, including inside `writeBatch`es on plain top-level fields — this
  codebase's own `submitChecklistBatch`, `cancelReservations`, and the
  `extraBatchWork` pattern (`app/admin/reservations/[id].tsx`'s `runAction`) all
  already do this without issue. `Timestamp.now()` has exactly one, unrelated,
  non-batched call site in the whole codebase (`addFavorite`) —
  there is no precedent for it inside a batch. The only place `serverTimestamp()`
  is actually unsafe is as a sentinel value **inside an array element** (a Firestore
  SDK limitation, not a batching one) — e.g. a coupon pushed into an array field
  uses `Timestamp.now()` for exactly that reason. Don't generalize that one
  array-element case into "avoid `serverTimestamp()` in batches" — plain top-level
  fields in a batch are fine.
- **Choix délibéré — lecture publique des photos produits :** `storage.rules` a `allow read: if true` sur `match /products/{productId}/{imageId}`. C'est voulu — nécessaire pour que le catalogue s'affiche pour les visiteurs non connectés. Conséquence acceptée : les URLs d'images produits peuvent être hotlinkées/scrapées. Aucun impact à l'échelle actuelle. Ne pas restreindre cette règle.
- **Convention de routing à préserver :** `app/admin/reservations.tsx` (la liste) et
  `app/admin/reservations/[id].tsx` (le détail) coexistent volontairement. Cela
  fonctionne dans expo-router TANT QU'aucun fichier `index.tsx` n'est ajouté dans le
  dossier `app/admin/reservations/`. Ne PAS créer un `app/admin/reservations/index.tsx`
  — cela créerait un conflit de route avec `app/admin/reservations.tsx`. Si un jour on
  veut restructurer, déplacer la liste dans le dossier en tant qu'`index.tsx` ET
  supprimer le fichier `reservations.tsx` en même temps.
- **`[id].tsx` file + `[id]/` folder coexisting under the same route breaks navigation:**
  found in `app/admin/reservations/` — `app/admin/reservations/[id].tsx` (the detail
  screen) and the `app/admin/reservations/[id]/` folder (nested screens like
  `checklist.tsx`) both define routes for the same dynamic `[id]` segment. expo-router
  builds this without error, but it causes unexpected `router.back()` behavior when
  navigating between the detail screen and its nested children. **Avoid:** don't let a
  `[segment].tsx` file and a `[segment]/` folder coexist for the same dynamic segment. If
  a dynamic route needs nested children, put the detail screen itself inside the folder
  as `[id]/index.tsx` and delete the flat `[id].tsx` file, so only one place owns that
  segment.
- **Prefer `router.replace()` over `router.back()` for post-action navigation:**
  `router.back()` returns to whatever screen is on top of the navigation history stack,
  which isn't always the screen the user actually expects — depending on how they
  arrived, it can land on a stale or wrong screen. **Found and fixed in the Rental
  Checklist submission flow** (`app/admin/reservations/[id]/checklist.tsx`): after
  submitting, navigating with `router.back()` could return to a stale screen instead of
  the reservation detail; switched to `router.replace('/admin/reservations/{id}')` so the
  destination is explicit and independent of navigation history. Use this pattern for any
  post-submit/post-action navigation, not just this screen.
- **Stack screens + Android edge-to-edge — use `useScreenInsets()`** (`components/account/ui.tsx`).
  Every stack screen (outside the tab bar) puts `screen.root` (paddingTop = top inset,
  paddingBottom = bottom inset) on its root, so scroll views stop ABOVE the 3-button /
  gesture bar instead of scrolling under it, and adds `paddingBottom: screen.contentBottom`
  (24) to its scroll content. Fixed bottom bars / sheets use `screen.bottom` themselves
  (chat input bar, ID step sheet, sticker sheet) — then the root gets no bottom inset.
  Tab screens don't use it (the tab bar already sits above the system bar).
  **Enforced (2026-11-20):** `tests/unit/bottomInset.test.ts` fails when a stack screen
  under `app/` (tabs excluded) renders a vertical ScrollView / FlatList without a ROOT
  bottom inset (`screen.root`, `paddingBottom: insets.bottom` on the root, SafeAreaView
  `edges={['top', 'bottom']}`, `screen.bottom`, `bookingBarSpace`) or puts `insets.bottom`
  inside a `contentContainerStyle` (the list then scrolls UNDER the bar). A screen whose
  fixed bar / camera handles it opts out with `// bottom-inset: <reason>` (scan, product,
  admin chat, onboarding, shop settings inside AdminTabsScreen).
- **Fabric/Android new-arch layout bug (SDK 54):** Sur Android avec la nouvelle
  architecture (Fabric renderer), une `ScrollView` ou `FlatList` avec `flex: 1` calcule
  mal l'espace disponible quand elle a **plusieurs frères directs** dans un flex column
  (header + chips + liste = 3 frères → la liste démarre au milieu de l'écran).
  **Fix obligatoire :** regrouper TOUS les éléments fixes dans un seul wrapper
  `<View style={{ flexShrink: 0 }}>` avant la liste. Structure correcte :
  ```
  <View root flex:1>
    <View style={{ flexShrink: 0 }}>   ← un seul frère fixe
      <View header />
      <ScrollView horizontal chips />
    </View>
    <ScrollView style={{ flex: 1 }} />  ← liste, seul autre frère
  </View>
  ```
  Screens où ce fix est appliqué : `app/admin/reservations.tsx`,
  `app/admin/products.tsx`, `app/(tabs)/reservations.tsx`, `app/admin/reviews.tsx`.

- **`collectionGroup()` broken for `reviews` on this project:** Any
  `collectionGroup('reviews')` query — whether `onSnapshot` or `getDocs`, with any
  security rule including `allow read: if true` — consistently fails with
  `permission-denied`. Direct `getDoc()` reads on the exact same documents at
  `reviews/{productId}/reviews/{reservationId}` succeed every time. Root cause was
  never conclusively identified despite exhaustive debugging (rules, auth timing,
  token refresh, offline cache, single Firebase app instance all ruled out).
  **Workaround in use:** `app/admin/reviews.tsx` fetches all products first, then
  queries each product's reviews subcollection individually via
  `collection(db, 'reviews', productId, 'reviews')` — no `collectionGroup`.
  **If `collectionGroup` is ever needed for another collection, test it in isolation
  early** before building a feature around it.

- **No composite indexes on this project.** `firestore.indexes.json` is tracked and
  wired in `firebase.json` (2026-11-08, an export of the live config): `"indexes": []`,
  only a `reviews.createdAt` field override. Any query that combines an equality with a range/inequality
  on a *different* field, or a `where` + `orderBy` on different fields, needs a
  composite index and fails at runtime with `FAILED_PRECONDITION` (this silently broke
  `expireEarlyAccess` on every run until fixed in `45abf47`). Equality-only filters
  (incl. `in`), a range on a single field, or a single `orderBy` are fine. **Prefer
  filtering in code when the result set is small** (as `expireEarlyAccess` now does:
  equality-only query, date filtered in memory). Otherwise add the index to
  `firestore.indexes.json` (keep the `reviews.createdAt` override — the CLI offers to
  delete anything missing from the file; indexes only, rules stay manual) and deploy
  with `firebase deploy --only firestore:indexes`.

- **`UserProfile.address` vs. `UserProfile.addresses`:** `address?: string` (singular)
  is the real, active field — a simple free-text field edited in
  `app/profile/personal-info.tsx`, matching the `whatsapp` single-field pattern.
  `addresses?: UserAddress[]` (plural, a labeled multi-entry address-book stub —
  `{id, label, line1, city, note}`) is dead code left over from an earlier commit:
  never read, never written, no UI anywhere. Don't assume the plural field is the
  active one, and don't merge/conflate the two without a deliberate decision to
  actually build the multi-address-book feature.
- **`PICKUP_DELAY_MS`** (`utils/availability.ts`, next to `HANDOFF_BUFFER_MS`, 2 hours)
  is the single source for the same-day pickup lead time: it's both the "Ready within
  Xh" copy (product detail + booking confirmation) AND the filter in
  `utils/timeSlots.ts`'s `getAvailableTimeSlots` (today's first slot = now + this delay,
  rounded up to 30 min). Not consumed by `computeAvailableUnits`. Change it there only —
  never hardcode the delay in copy or slot logic.
- **Booking times are ALWAYS Vientiane time (Asia/Vientiane, UTC+7)**, whatever the phone's
  timezone — `lib/vteTime.ts`. Calendars work on DAY TOKENS (local-midnight Dates whose Y/M/D
  are the Vientiane day); every conversion goes through `atVteSlot(day, "HH:MM")`,
  `vteDayToken(instant)`, `vteHHMM`, `vteToday`, `vteDayRange` — never `setHours` /
  `getHours` / local "today" in booking code (booking screen, `DateRangePicker`, quick add,
  `weekendWindow`, `getAvailableTimeSlots`, `computeMonthAvailability`, `nextAvailableDay`,
  AvailabilityCard, bag / Explore / receipt formatting). The server already validates in
  Vientiane minutes; labels, emails and .ics are Vientiane / UTC instants.
  `<VteTimeNote>` ("Times are Vientiane time") shows next to times only when the phone isn't
  on UTC+7 (booking, quick add, bag, checkout, confirmation, My rentals).
- **Return time follows pickup time** in both booking flows via
  `hooks/useLinkedReturnTime.ts`, until the renter picks a return time by hand.
- **Late-return penalty — progressive, single shared calculation.** Rule (FAQ / Terms §9
  are the source of truth): measured from the scheduled `returnAt`, not cumulative —
  ]grace;24h] = 1 day, ]24;48h] = 1.5 days, ]48;72h] = 2 days (upper bounds inclusive),
  capped at 2 days beyond 72h. Base = `reservation.pricePerDay` (booked tier rate,
  pre-coupon) × `quantity`, rounded UP to the nearest 1,000 LAK. Always a suggestion:
  staff confirm, lower, or explicitly "Waive" it on the return checklist — never deducted
  automatically.
  - **Waivers (late fee and damage charge).** "Waive" + inline ConfirmBox on the return
    checklist (also inside a multi-item chain — forwarded by the draft/summary). Stores
    `lateChargeWaived` / `damageChargeWaived: true` + `…WaivedAmount` (the suggestion),
    `…WaivedReason`, `…WaivedBy` (internal), `…WaivedAt` (`submitChecklistBatch`); the
    amount field stays absent. Typing 0 no longer waives (only valid within grace).
    "Undo waiver" on the admin reservation detail until `returnFinalizedAt` (reinstates
    the suggestion, recomputes the deposit split). Renters see "Late return fee · waived
    by our team" / "Damage charge · waived by our team", no amount, never a name — via
    `buildReceiptSummary()` (`functions/src/shared/receiptSummary.ts`, re-exported by
    `utils/receiptSummary.ts`), the ONE source for the receipt screen, PDF and email.
  - **`functions/src/shared/latePenalty.ts`** (`computeLatePenalty`) is the ONLY place
    this is computed. It lives under `functions/` because `firebase deploy` only uploads
    that folder; the app imports it as `@/functions/src/shared/latePenalty`. Keep it
    dependency-free. Put any future app↔functions shared logic in `functions/src/shared/`.
  - **Internal grace period** (default 2h, `config/latePolicy.graceHours`, edited in
    Admin → Shop settings): within it the suggestion is 0. It must NEVER be visible to
    renters — no "0 LAK"/"free"/grace wording in any renter screen, notification, FAQ or
    terms. `config/latePolicy` is admin-read-only in `firestore.rules` (excluded from the
    renter-readable `config/*` rule); only admin screens use `lib/latePolicy.ts`.
  - `lateReturnAlerts` recalculates `latePenaltyAmount`/`latePenaltyDays` every run and
    notifies at 0h/+1h (warnings), end of grace, 24h, 48h, and >72h (sets `nonReturnAt`
    — a flag only: status stays `active`, no automatic lost/stolen). On catch-up it sends
    only the highest due alert. Renter screens render the stored amount only when > 0;
    admin screens (checklist, reservation detail, lost/stolen) compute it live.
  - `utils/overdue.ts` severities follow the tiers (light ≤24h, moderate ≤48h, high
    ≤72h, severe >72h); every overdue chip uses `overdueChipColors()`.
- **Booking hold — new bookings paused on overdue return / unpaid balance.**
  `bookingHolds/{uid}` is written only by the `syncBookingHold` Cloud Function (on every
  reservation write): present while the renter has an `active` reservation past the
  grace period, or `outstandingBalance > 0` not settled/written off. Admins are never
  held. Enforced server-side by the `reservations` create rule (`!exists(bookingHolds)`),
  mirrored client-side in `addReservation`/`addReservationBatch` (`BookingHoldError`) and
  surfaced via `useBookingHold()` + `<BookingHoldNotice>` on `app/booking/new.tsx`,
  `app/booking/summary.tsx`, `app/bag.tsx` and `app/bag/checkout.tsx`.
- **Transactional emails (Brevo) — `functions/src/email/`.** One `sendEmail()` (plain
  `fetch` to Brevo's API, key in the `BREVO_API_KEY` Firebase secret — every sending
  function lists it in `secrets`), one shared HTML + text layout (`layout.ts`), all
  copy in `templates.ts`. Never throws; retries only 429/5xx/network; on 401/403 it
  stops and alerts admins in-app (once per 24h, `config/emailHealth`).
  - **Test mode is the default.** Unless `config/emailSettings.live === true`, every
    email is redirected to `redirectAllTo` (or `lanchai.laos@gmail.com`). Toggled in
    Admin → Shop settings, which also has "Send test emails" — to the test inbox, never
    the admin's own address (callable
    `sendTestEmails`, region `asia-southeast1` — the app's `functions` instance in
    `lib/firebase.ts` is pinned to that region).
  - **Idempotency:** one map field per email type on the doc it's about
    (`emailConfirmation`, `emailCancellation`, `emailReceipt`, `emailPickupReminder`,
    `emailReturnReminder` on reservations; `emailBtobApproved/Rejected` on users),
    claimed in a transaction before sending (`claim.ts`). Late-return emails reuse the
    `lateAlert*` flags of `lateReturnAlerts` (end of grace, 24h, 48h, 72h only — the
    0h/+1h warnings stay in-app). Grace period never mentioned to renters.
  - **Late-return emails** (validated mockup): ONE email per order and run
    (`lateReturnAlerts` queues the highest stage per order, then sends with every late
    line of that order), fee = sum of `computeLatePenalty`, next deadline from the shared
    `nextLateThresholdMs()` (returnAt + 24/48/72h, `shared/latePenalty.ts`), deposit in
    its handover currency. Pills: amber (overdue, 24h), light red (48h), solid red
    (non-return). "New bookings are paused…" only when the renter is held (always past
    the grace, admins excepted). No WhatsApp number → "Email us" (mailto). The amber box
    states the next fee explicitly ("after that, the fee goes up to X") via the shared
    `lateFeeSummary()` (`templates.ts`). The alert/email decision logic is pure in
    `functions/src/lateAlerts.ts` (`dueLateAlerts`, `planLateEmails`) — dry run it with
    `cd functions && npm run build && node scripts/simulate-late-returns.js [graceHours]`
    (no emails, no Firestore). Thresholds are inclusive upper bounds (Terms §9), so each
    email goes out on the first 15-min run strictly after returnAt + grace/24/48/72h.
  - **Layout (validated mockup v3):** hero card with the logo at its top (amber pill,
    big title, amber primary button, 2 outline buttons with icons) → white cards
    (14/16px padding, 10px gap) → centered cancellation line → footer with amber top
    line. Icons are hosted PNGs (`hosting/email/icons/`, 32px shown at 16px, amber
    `#95600D` — same as `SHADES.amberText`), via `iconUrl()` — icon fonts don't work in email; button icons use
    `alt=""` so a blocked image never breaks the label. "Your items": shared dates
    shown once under the title (clock icon) when every line has the same
    pickupAt/returnAt, otherwise per item.
  - **Pick-up reminder** (validated mockup): "Ready for pick-up" hero with "Message us"
    (WhatsApp, prefilled with the order ID — hidden when no number, then "Get
    directions" goes full width), a "To pay at pick-up" card (order totals from frozen
    fields + "approx. $X · ฿Y" from config/pricing rates, hidden if a rate is missing),
    names-only items ("Portable speaker × 2"), "Pick-up" shop card, and a centered
    "Running late…" line (WhatsApp, else contact@lanchai.la).
  - **Return reminder** (validated mockup): tagline pill with "Return." highlighted,
    "Need more time?" WhatsApp button (hidden without a number), "Return by …" only,
    per-item "Included: …" from `products/{id}.whatsIncluded` (loaded at send time),
    "Before you come" card, deposit card + "Return it and earn X points" — X from
    `loyaltyPointsFor()` (`functions/src/shared/loyalty.ts`, also used by
    `applyLoyaltyPoints`), hidden for business/BtoB accounts and when 0. Centered
    "late returns may add rental days" line — never mentions the grace period.
  - **Receipt** (validated mockups A/B): "✓ Returned" hero with "Returned {day} at
    {time}" (`returnedAt`), 5 hosted star links per item → `review/<productId>` via the
    redirect page (`reviewLink()`: `rid` + `rating` 1–5 strictly validated; the review
    screen pre-selects `rating`), or a product link if the renter already reviewed it
    (`hasReviewed`). ONE summary card from `deriveReceiptData`/`deriveSettlementOutcome`
    only; late/damage charges as negative lines ("adjusted by our team" when the LAK
    charge < `latePenaltyAmount`). Loyalty card: `loyaltyPointsFor` + shared
    `pointsToNextTier`/`nextTierName` (`functions/src/shared/loyalty.ts`, re-exported by
    `lib/loyalty.ts`); hidden for excluded accounts / 0 points; "You're Platinum" only
    when the config is known.
  - **Review follow-up:** daily 18:00 job sends ONE email for returns 48–72h old if the
    product isn't reviewed yet (`emailReviewFollowUp` claim, respects
    `emailRemindersOptOut`). Blocks in `layout.ts` (`hero`/`card`/`center`); copy,
    subjects and preheaders in `templates.ts`. Dates via `functions/src/shared/dates.ts`
    (Vientiane time, from `pickupAt`/`returnAt`). Shared texts: `CANCELLATION_SUMMARY`
    (`shared/policy.ts`, keep in sync with `lib/legalContent.ts`), payment methods
    (`config/shop.paymentMethods`, default in `shared/shop.ts`, aligned with Terms §4),
    `openHoursText()` ("Open daily …").
  - **Public assets: Firebase Hosting** (`/hosting`, `firebase deploy --only hosting`):
    `email/lanchai-logo@2x.png` (mark + wordmark, no tagline, white background),
    `email/icons/*@2x.png` and
    `open/index.html`, the https → `lanchaiapp://` redirect used by every email button
    (Gmail strips custom-scheme links; allow-listed paths only; works in the installed
    build, not Expo Go). `PUBLIC_BASE_URL` in `functions/src/email/config.ts` is the
    single place to switch to https://lanchai.la. It is
    `https://lanchai-app.firebaseapp.com` on purpose — `*.web.app` doesn't resolve
    (NXDOMAIN) on some networks in Laos; never use the web.app domain in emails. Confirmation emails attach a `.ics`
    (pick-up + return) and link to Google Calendar.
  - Booking confirmation fires on `{orderId}_1` creation (single bookings are `_1`
    too) → one email per order. `admin_release` cancellations send nothing. Receipt
    fires when `returnFinalizedAt` is first set on a `returned` reservation, figures via
    the shared `deriveReceiptData` (now in `functions/src/shared/receiptData.ts`,
    re-exported by `utils/receiptData.ts`). Reminders: daily 18:00 Asia/Vientiane (3 scheduled functions —
    `emailDailyReminders` pick-up 18:00, `emailReturnReminders` 18:05,
    `emailReviewFollowUps` 18:10, 540 s each, orders sent 5 at a time, one failure never
    stops the rest; Brevo fetch aborted after 15 s per attempt),
    skipped when `users/{uid}.emailRemindersOptOut` (Personal info toggle). Dates in
    emails are the stored `pickupLabel`/`returnLabel` — functions run in UTC.
- **Account → Notifications / Receipts & reports.** `app/profile/notifications.tsx` is the ONE
  place for email preferences: `emailRemindersOptOut` (pick-up/return reminders + review
  follow-up; Personal info only links here) and the news & offers consent
  `marketingOptIn` + `marketingOptInAt`/`marketingOptOutAt` (`setMarketingOptIn()`,
  server time — the users rule requires `== request.time`; OFF by default; stored only,
  NOT synced to Brevo yet — that needs a contacts-capable key, a list, a users trigger,
  an unsubscribe webhook and a Privacy policy update). `app/profile/documents.tsx`
  = "Receipts & reports" (Account row, same route; validated mockup): "Your rentals" — the 3 most recent rentals with a document,
  `<RentalDocCard>` with Receipt / Pick-up / Return buttons (greyed when missing;
  reports open `app/rentals/[id]/report.tsx?type=pickup|return`, `ChecklistSummary
  audience="renter"`: "Confirmed by you on …", never a name) — "See all" →
  `app/profile/rentals.tsx` (search, period chips, 10 per page "Load more" rendered
  client-side) — nothing else: legal texts are in Account → Legal, the business document
  in Account → Business document. One `getMyReservations` query (renterId ==,
  no orderBy), filtered/sorted/paged in code (`utils/rentalDocs.ts`) — no composite index. `canReplaceBtobDocument()`
  (`utils/btob.ts`) mirrors the rule: no document replacement once approved.
- **Password reset / email verification emails are ours, not Firebase's.**
  `functions/src/authEmails.ts`: callables `requestPasswordReset({ email })` (no auth;
  ALWAYS `{ ok: true }` whether or not the account exists — no enumeration; only a
  rate-limit hit is reported) and `requestEmailVerification()` (signed-in, own address
  only). Links from `admin.auth().generatePasswordResetLink` /
  `generateEmailVerificationLink` → default action page
  `lanchai-app.firebaseapp.com/__/auth/action`. Rate limits in `authEmailLimits/*`
  (hashed keys, sliding hour: 3/email, 3/account, 10/IP, 200 global — `AUTH_EMAIL_LIMITS`;
  no client rule → denied by the catch-all). Sent with `sendEmail({ security: true })`:
  ALWAYS to the real address, even in test mode. Never log the link. App:
  `lib/authEmails.ts` (login "Forgot password?", Security screen, signup, verify banner
  "Resend") — falls back to Firebase's own `sendPasswordResetEmail` /
  `sendEmailVerification` (Firebase Auth SMTP = Brevo, kept as fallback) unless
  rate-limited. Brevo offers no per-message way to disable click tracking, so links may
  be wrapped by Brevo's tracking domain. Firebase doesn't publish the reset-link
  lifetime — `RESET_LINK_EXPIRY_NOTE` (`templates.ts`) states no number on purpose.
  Email change isn't possible in the app (read-only, "Contact us").
- **Cancellations — `functions/src/shared/cancellation.ts` is the single source.**
  Business reality at launch: **nothing is charged before pick-up** (no advance), so
  every outcome is "nothing to pay" and no renter screen/email warns about losing money.
  `cancellationOutcome()` keeps the policy tiers (`cancelTier()`: >48h free, 24–48h
  store credit 6 months, <24h retained, premium) for the day a reservation carries an
  optional `advancePaidLak > 0` — never written today (the renter cancel screens and the
  email only show those tiers when an advance exists). The legal texts and FAQ now say:
  no advance, free cancellation any time before pick-up, nothing charged before pick-up
  (validated 2026-10-23) — never mention advances/vouchers/premium non-refund to renters.
  - Admin cancellation (`app/admin/reservations/[id].tsx`): `pending_payment`/`confirmed`
    only (an `active` rental is a return, not a cancellation), reason preset
    (`CANCEL_REASONS`) + optional text, this line or the whole order, via
    `adminCancelReservations()` — ONE batch, same `cancelledAt`, so the email trigger
    sends one grouped email. Stores `cancelledBy: 'admin'`, `cancelReason`,
    `cancelReasonText`, `cancelledAt`.
  - **Coupons:** `restoreCancelledCoupon` (`functions/src/index.ts`) gives the coupon back
    (`used: false`) once EVERY line carrying it is cancelled (renter or admin, not
    `admin_release`); idempotent via `couponRestored` on those lines.
  - Email variant (`cancellationEmailVariant`): A = renter, or admin + `customer_request`;
    B = any other admin cancellation ("We're sorry, we had to cancel" + preset sentence);
    none for `admin_release`. Partial cancellations show a green "Still reserved" banner.
- **No-show = booking hold (never automatic).** `isPickupMissed()` (`functions/src/shared/dates.ts`)
  flags a `pending_payment`/`confirmed` booking whose pick-up day (Vientiane) is over as
  "Not picked up" — an ALERT only (admin list badge, calendar day section, detail banner,
  hourly `missedPickupAlerts` admin notification once per order via
  `missedPickupAlertAt`). It never locks anything: a late pick-up still goes through the
  normal flow. Only an admin "Mark as no-show" (`adminMarkNoShow`, this item or the whole
  order, one batch) sets status **`no_show`** — final, terminal (occupancy released like a
  cancellation, coupon NOT restored), "We missed you" email (`emailReservationUpdates`).
  `syncBookingHold` adds the `noShow` reason (enforced by the existing reservations create
  rule) until an admin "Lift no-show hold" (`adminLiftNoShowHold`: stamps
  `noShowHoldLiftedAt/By/ByName` on the renter's no_show lines — status stays no_show
  for history). Legal texts (Terms §8/§10, cancellation policy, FAQ "What if I can't
  make it to my pick-up?") describe it: booking released, nothing charged, new bookings
  paused until the renter contacts us.
- **Early handover (2026-11-26) — earlier DAY = blocked, earlier TIME = free.** Before the
  planned pick-up DAY (Vientiane, `isBeforePickupDay()`), `submitHandover` refuses
  `earlier-day` ("Picking up on an earlier day changes the booking: change the dates first
  (new price)." = `EARLIER_DAY_HANDOVER_TEXT`, `shared/dates.ts`); the detail / list show
  that note (`earlyHandoverPrompt`, info-only `ConfirmBox`) instead of a confirm. There is
  no "Change dates" yet. An earlier TIME on the pick-up day is free: `pickupAt` (and
  `pickupLabel`) move to the handover time (the occupancy mirror then blocks those hours),
  `earlyHandoverPlannedAt` keeps the booked time — refused `booked-by-someone-else`
  ("Booked by someone else on 12–14 Nov (name).", `vteDayRange`) when another booking needs
  the unit in between (`earlyHandoverConflicts`, `shared/availability.ts`: booking rule,
  buffer included, every line of the order). `earlyHandover: true` on older docs = the old
  day-early flow.
- **Loyalty points — server-side only, one shared rule.** Points change ONLY in Cloud
  Functions (every credit re-reads its marker — `loyaltyApplied` / `reviewRewardApplied`
  / `rentalCountApplied` — INSIDE its transaction, so a retried trigger never credits
  twice; scheduled jobs wrap each item in try/catch + `logger.error`) via
  `creditLoyaltyPoints()` (`functions/src/index.ts`), which uses the pure
  `applyLoyaltyPointsChange()` (`functions/src/shared/loyalty.ts`) for balance, tier and
  one-time tier coupons, and writes a `users/{uid}/loyaltyHistory` entry (owner-read,
  never client-writable). Sources: `applyLoyaltyPoints` (rental, `loyaltyPointsFor`) and
  `applyReviewReward` (review created for a `returned` reservation of that renter —
  `config/loyalty.reviewRewardPoints`, default 10, **whatever the rating**, once per
  reservation via `reviewRewardApplied`, no clawback if an admin deletes the review).
  Exclusion everywhere = `isLoyaltyExcluded()` (business customer or BtoB account).
- **Shop config (`config/shop`, `lib/shop.ts`) drives pickup/return slots and WhatsApp.**
  Slots are never hardcoded: every booking flow (single-item `app/booking/new.tsx`, bag
  `components/DateRangePicker.tsx`, and `<DateRangeCalendar>`'s required `timeSlots`
  prop) builds them via `getShopTimeSlots(shop)` → `buildTimeSlots(openTime, closeTime,
  lastPickupOffsetMin)` (`utils/timeSlots.ts`), 30-min steps, falling back to
  09:00–19:30 when the doc is missing/invalid. `hours` stays free display text only.
  `whatsappNumber` (digits, international format) feeds the shared
  `components/WhatsAppButton.tsx`, which renders nothing when it's empty. `useShopInfo()`
  is LIVE: one shared `onSnapshot` on `config/shop` (restarted on sign-in/out), so Shop
  settings changes reach mounted screens (Account tab) immediately — never read the shop
  once at mount or hardcode its address/hours. All of it is
  edited at `app/admin/shop-settings.tsx`. `components/AdminDateTimePicker.tsx` keeps its
  own full-day slot list on purpose (staff can log off-hours handovers).
- **Product stock condition — no per-unit identity, counts only.** Products have no
  concept of individual tracked units anywhere in this codebase — a "5 chairs"
  product is one Firestore document with `stockLeft: 5`, a plain integer. So
  `inRepairUnits`/`lostUnits` (`lib/mockData.ts`'s `Product`) are aggregate counts, not references to specific units — there is
  deliberately **no** single `status: 'available'|'in_repair'|'lost'|'removed'` enum
  on products (that shape was considered and rejected: it would take an entire
  multi-unit product off the market for one broken unit, and would also collide with
  the pre-existing `Product.status: 'draft'|'published'|'archived'` listing-
  lifecycle field). "Removed from catalogue" maps onto that existing `archived`
  value instead of a new one.
  - **`effectiveStock()`** (`utils/availability.ts`) is the required source of truth
    for bookable stock everywhere — `Math.max(0, stockLeft - inRepairUnits - lostUnits
    - pendingSettlementUnits)`. Never read `product.stockLeft` directly for an
    availability check or "X available" copy; every renter-facing call site
    (`app/bag.tsx`, `app/booking/new.tsx`, Explore,
    `<DateRangeCalendar>`/`<DateRangePicker>`'s `totalStock` prop) already goes
    through it. See "Return closeout" below for `pendingSettlementUnits`.
  - Every change to `inRepairUnits`/`lostUnits` goes through
    `adjustProductStockCondition`/`addStockAdjustmentToBatch` (`lib/firestore.ts`),
    which atomically pairs the count change with an append-only audit doc at
    `products/{id}/stockAdjustments/{adjustmentId}` (admin-only, no update/delete
    ever — see `firestore.rules`). There is no path that changes the counts without
    also logging why.
  - **Reporting a reservation lost/stolen** (`app/admin/reservations/[id].tsx`'s
    "Report lost/stolen" action) now atomically increments the product's
    `lostUnits` by that reservation's quantity in the SAME batch as the reservation's
    own status/charge update, via `runAction`'s optional `extraBatchWork` param —
    this closes a real gap: that action used to write only to the reservation,
    leaving admins to remember a separate, easily-forgotten manual product edit.
  - Admin inventory dashboard: `/admin/inventory` (live overview by status/unit
    count) and `/admin/inventory/{id}` (per-product calendar + release action) —
    same `[id].tsx`-file-plus-list-file routing convention as
    `app/admin/reservations.tsx`.
  - **`releaseReservation`** (`lib/firestore.ts`) force-clears a stuck-blocked
    reservation by setting its status to `'cancelled'` — a single, non-batched write
    on the reservation itself. It deliberately does NOT write to
    `reservationOccupancy` directly (that collection's rule denies all client writes
    unconditionally, admin included); `functions/src/index.ts`'s
    `syncReservationOccupancy` auto-deletes the mirror as a side effect of the
    reservation reaching a terminal status. If a "release" ever needs to avoid
    touching the reservation doc itself, that's a different problem requiring a new
    Cloud Function — this function doesn't solve that case.
- **Return closeout — deposit settlement gates stock release.** Returning the deposit
  is part of validating a return: a unit does not go back into available stock until
  the deposit/charges are closed out AND its cleaning time is over (see "Cleaning after a
  return" under Handover — measured from the ACTUAL return since 2026-11-26).
  - The instant a return checklist is submitted (`app/admin/reservations/[id]/checklist.tsx`,
    `submitChecklistBatch` in `lib/firestore.ts`, and the defensive "Mark as returned"
    fallback in `app/admin/reservations/[id].tsx`), the product's `pendingSettlementUnits`
    is incremented by the reservation's `quantity` in the SAME batch as the reservation
    write, via `addStockAdjustmentToBatch` — exactly the same pattern as `lostUnits`. A
    checklist rated `'unusable'` (a true write-off) increments `lostUnits` instead,
    mirroring "Report lost/stolen" — closes a real pre-existing gap where a checklist-
    rated write-off silently stayed bookable.
  - `returnFinalizedAt` (`RentalDoc`) is the single canonical "financial side of this
    return is closed" signal — written by **all three** closing actions (deposit
    returned, outstanding balance settled, outstanding balance written off), never
    derived from any one of those fields alone (any single one can legitimately never
    apply to a given reservation — gating on just one leaked stock on every reservation
    closed via the other two).
  - **Release is deliberately NOT synchronous with settlement.** `reservationOccupancy`
    is only date-range-scoped (see `syncReservationOccupancy` above) — it structurally
    cannot express "keep this unit out of the pool indefinitely until an admin acts," so
    `pendingSettlementUnits` (a plain aggregate count, like `inRepairUnits`/`lostUnits`)
    is the mechanism, and `OCCUPYING_STATUSES`/the occupancy Cloud Function are untouched
    by this feature. A new scheduled Cloud Function, `releaseSettledStock`
    (`functions/src/index.ts`, every 15 min, same shape as `lateReturnAlerts`), decrements
    `pendingSettlementUnits` only once **both** `returnFinalizedAt` is set **and** the
    cleaning time after the actual return is over (`readyToRelease`). For a damaged-but-returnable item, the admin's `stockReleaseHandling`
    choice (`'release' | 'repair'`, entered on the "Mark deposit as returned" dialog,
    only shown when `chargeSeverity === 'damaged'`) tells the cron to transfer into
    `inRepairUnits` instead of releasing. `stockReleasedAt` is the cron's own
    idempotency marker (`null` until processed) — never set client-side.
  - **Multi-unit charges — `chargeUnits`.** On the return checklist (single + chain)
    staff choose how many units are damaged / unusable (default 1), and on "Report
    lost/stolen" how many are lost (default all); the suggestion = replacement value ×
    % × those units. `functions/src/shared/returnStock.ts` is the ONE stock rule
    (`returnStockMoves` at return: unusable units → `lostUnits`, the rest →
    `pendingSettlementUnits`; `releaseStockMoves` in `releaseSettledStock`: "repair" sends
    only the damaged units to `inRepairUnits`), used via `addReturnStockToBatch`
    (`lib/firestore.ts`). Absent `chargeUnits` (older docs) = the whole quantity. Lost
    with fewer units than booked: only those go to `lostUnits`, the others are simply
    back in stock (status `lost` releases the occupancy). Receipt detail adds "× n units".
  - This is backend timing logic only — no renter/admin-facing color or escalation.
    Do NOT reintroduce time-based urgency UI here; the admin inventory dashboard's
    "Needs attention" section surfaces stuck items (`pendingSettlementUnits > 0`) in
    the same neutral, informational style as its existing `overdue`/`soldOutPublished`
    entries, matching the earlier, deliberate removal of the old 48h deposit-urgency
    chip system.
  - `components/RentalReceipt.tsx` — the end-of-service receipt, ONE "Your rental
    summary" card aligned with the receipt email (validated mockup): rental fee (VAT in
    small grey), deposit paid, late/damage charges as negative lines with their detail,
    the outcome from `deriveSettlementOutcome` ("Deposit refunded to you" / "You paid on
    top" + Settled pill / "Balance due"), then "Total cost of your rental" — one LAK
    figure only when the charge currency is LAK, otherwise LAK and "+ X USD" on separate
    lines, never added. No staff names for renters; `staffView` (admin reservation
    detail) shows "Settled by …". Shown at `app/rentals/[id]/receipt.tsx` (title: product
    + "Order LNC-… · Returned …") and inline on the admin detail, both gated on
    `status === 'returned' && returnFinalizedAt`. Order numbers shown to renters go
    through `displayOrderId()` (`utils/rentalDocs.ts`): the LNC-… id, or nothing for
    legacy rows — never the raw Firestore id (also used by the PDF).
  - **`utils/receiptData.ts`'s `deriveReceiptData(rental, vatPercent)`** is the single
    source of every derived receipt figure (VAT split, deposit held/applied, net) —
    `RentalReceipt.tsx` calls it for the on-screen render, and `lib/receiptPdf.ts`
    calls the exact same function to build the downloadable PDF (`expo-print` +
    `expo-sharing`, both Expo Go–compatible on SDK 54; the "Download / share receipt"
    button lives inside `RentalReceipt.tsx` itself, so both the customer and admin
    receipt views get it automatically with no separate wiring). Any future receipt
    figure — on-screen or exported — must go through `deriveReceiptData`, not
    re-derive `splitHtVat`/deposit math a third time. The screen card and the PDF both
    render the SAME lines from `buildReceiptSummary()` (`utils/receiptSummary.ts`, on
    top of `deriveReceiptData`/`deriveSettlementOutcome`) — change the receipt there,
    never in one renderer only. The PDF fits one A4 page and never shows staff names.
    The PDF branding is a text "LANCHAI" wordmark in the brand colors,
    not the raster `assets/images/lanchai-logo.png` — embedding it would need a new
    `expo-asset` dependency plus base64 asset-loading, a deliberate scope cut, not an
    oversight.
- **BtoB rejection reasons — one shared list.** `functions/src/shared/btob.ts`
  (`BTOB_REJECTION_REASONS`, keys `doc_unreadable | doc_missing_expired |
  details_mismatch | not_eligible | other`) feeds the admin picker
  (`app/admin/business-accounts/[uid].tsx`), the renter screen (`app/btob-rejected.tsx`)
  and the rejection email. A rejection stores `btobRejectionReason` (the key),
  `btobRejectionText` (optional admin text, required for `other`) and
  `btobRejectionFixable` (preset value; admin choice for `other`). Fixable → email
  variant A + "Update my application" → `app/profile/business-document.tsx`, which
  resubmits via the `resubmitBusinessApplication` callable (`functions/src/account.ts`:
  back to `pending_approval`, keeps `btobPreviousRejection`, clears the decision-email
  markers so the next decision emails again, notifies admins). Final → email variant B,
  no resubmission from the app. Legacy free-text rejections (no key) are shown as final.
  `BTOB_REVIEW_TIME_NOTE` = '' removes the "within 1 business day" line everywhere.
- **New shared utilities from this feature, reuse rather than re-defining:**
  `utils/calendarGrid.ts` (`buildCalendarDays`/`chunkIntoWeeks`/`sameDay`/
  `startOfDay` — pure month-grid math, extracted from `DateRangeCalendar.tsx`, no
  selection/interaction logic) and `components/ConfirmBox.tsx` (the inline
  Alert.alert-replacement pattern, extracted from `app/admin/reservations/[id].tsx`/
  `app/admin/business-accounts/[uid].tsx` — takes an optional `cancelLabel` prop,
  default `'Keep'`).
- **VAT display is a switch, OFF by default** (LANCHAI isn't VAT-registered yet):
  `config/pricing.showVat` (Admin → Exchange rate & VAT). The ONE check is
  `vatDisplayPercent()` (`functions/src/shared/receiptData.ts`) — `useVatPercent()` /
  `getVatPercent()` (app, `lib/exchangeRate.ts`) and `getVatPercent()` (emails,
  `functions/src/email/context.ts`) both go through it and return **null = show no VAT
  anywhere** (booking summary/checkout/confirmation, `PriceLak`,
  product "Prices include VAT", receipt screen/PDF/email via `buildReceiptSummary`,
  confirmation email, BtoB "VAT-ready" wording). Every VAT line must be gated on that
  null. When ON, everything below applies.
- **VAT is 10%, VAT-inclusive (TTC), and already baked into every displayed price** —
  never add it on top of a total. Single source of truth for the rate:
  `DEFAULT_VAT_PERCENT` + `useVatPercent()` (`lib/exchangeRate.ts`), a Firestore-backed
  hook reading `config/pricing.vatPercent` (admin-editable at
  `app/admin/exchange-rate.tsx`) that returns `null` while loading/unconfigured —
  callers must always fall back with `vatPercent ?? DEFAULT_VAT_PERCENT`. To extract
  the VAT amount from a tax-inclusive total, always reuse `splitHtVat(amountLak,
  vatPercent)` (`utils/currency.ts`) — it returns `{ ht, vat, ttc }` with `ht` rounded
  and `vat = amountLak - ht`, guaranteeing `ht + vat === ttc` exactly. Never hand-roll
  `total * 0.10` (wrong — treats VAT as additive) or `total / 11` (right for 10% but
  bypasses the shared rounding convention) elsewhere. `formatLakAmount(amountLak)`
  (`utils/currency.ts`) formats an already-LAK figure as `"12,345 LAK"` for note lines —
  distinct from `formatLak`, which converts from USD first.
  `components/PriceLak.tsx` shows a full inline HT/VAT/TTC breakdown, but only for
  `customerType === 'business'`, independently on every price it renders — this
  remains true everywhere EXCEPT the 3 screens below. The 3 Summary/confirmation
  screens (`app/booking/summary.tsx`, `app/bag/checkout.tsx`,
  `app/booking/confirmation.tsx`) don't use `PriceLak` at all — every price row on
  these 3 screens is a plain `<Text>{formatLakAmount(amount)}</Text>`, identical for
  every customer type, and the rental amount is shown as a proper invoice build-up:
  **Subtotal (excl. VAT) → VAT (X%) → Total to pay**, always via
  `splitHtVat(amountLak, vatPercent)` (never hand-rolled), immediately above the
  existing deposit-refund note. On `summary.tsx`/`checkout.tsx` — both of which have
  a coupon feature — the build-up is derived from the actual post-discount amount
  charged (`finalTotal`), NOT the pre-discount rental line item, so
  `Subtotal (excl. VAT) + VAT` always reconciles exactly to `Total to pay` even when
  a coupon is applied; `summary.tsx`'s separate pre-discount line is labeled
  "Rental fee" (not "Subtotal") specifically to avoid two differently-valued rows
  both saying "Subtotal" on screen. **The refundable deposit is never run through
  `splitHtVat`/shown with a VAT breakdown anywhere on these 3 screens** — it's a
  security deposit, not a taxable sale, so it renders as a plain amount only; this
  was a small correctness fix, since `PriceLak` previously showed a business-only
  HT/VAT/TTC split on deposit rows, which was never actually correct. Follow this
  same build-up pattern (Subtotal excl. VAT → VAT → Total, plain `<Text>`, deposit
  excluded from VAT math, no `PriceLak`) for any future screen that shows a final
  payable total; `PriceLak`'s business-only breakdown is otherwise still the
  convention used everywhere else pricing is shown (`app/bag.tsx`,
  `app/rentals/[id].tsx`, `app/booking/new.tsx`, `app/product/[id].tsx`).

- **Legal texts (`lib/legalContent.ts`) — updated 2026-11-02, still NEED LAWYER REVIEW
  before public launch.** Lawyer list: limitation of liability, deposit retention on
  non-return, ID copy retention + the document retention periods (Privacy §6), data
  transfers outside Laos — Singapore / Brevo France (incl. Brevo link tracking),
  operating before company registration, governing law & court, damage charges (per unit
  concerned) and the per-unit deposit, tax/VAT once registered, the loyalty programme &
  referrals (Terms §16: no cash value, not transferable, may change/end, abuse →
  cancelled, lost on account deletion; the invited friend's welcome discount; promo /
  personal codes — no cash value, not transferable, one discount per booking, conditions
  and expiry in the app), and the **validity of an electronic signature in
  Lao PDR** (the rental agreement is signed at pick-up on the staff device, with a finger
  signature — texts say "the rental agreement you sign at pick-up"; also the paper
  fallback, the Terms annexed to the PDF, and keeping agreements as business records,
  Privacy §2 / §6), and the wording "our contract procedure applies" on a non-return
  (Terms §9, FAQ "What happens if I return late?" — kept as is on purpose; what that
  procedure is and whether it's enforceable), the pack price bullet (Terms §16: rental only, one discount, cancelling an item removes it), the payment wording of Terms §4 ("You pay at pick-up, in store. There is no online payment and no advance." — renter copy says "Pay at pick-up.", never "nothing to pay" except for a CANCELLATION; no-show = "Your booking was released. Message us to book again."), the anonymous guest identifier (Privacy §2 "Browsing without an account" — deleted after 30 days without sign-up by `guestCleanupDaily`), and force majeure (Terms §14 + FAQ "What about events beyond
  your control?" — aligned on 2026-10-30: "we'll work with you in good faith to find a
  fair solution", no statement about refunding used days). No "DRAFT" banner is shown to renters; the review note lives in
  the file header and here. Placeholders filled by `components/LegalScreen.tsx`
  (`fillLegalPlaceholders`): `{{SHOP_ADDRESS}}` / `{{WHATSAPP_LINE}}` from `config/shop`,
  `{{ID_RETENTION}}` / `{{PROOF_RETENTION}}` from **`config/legalPublic`**
  (`idRetentionMonths`, `proofRetentionDays` — readable by everyone, admin write, written
  in the SAME batch as `config/residency` by `saveRetentionConfig()`; code defaults
  `RETENTION_DEFAULTS` when missing — `config/residency` itself stays admin-only).
  Effective date: `LEGAL_EFFECTIVE_DATE`. **Public pages** (needed by Google Play / App
  Store Connect): `lanchai-app.firebaseapp.com/privacy`, `/terms`, `/cancellation` =
  `hosting/{privacy,terms,cancellation}.html`, GENERATED by `npm run legal:pages`
  (`scripts/legal-pages.ts` → `utils/legalPages.ts`, same texts, shared converter
  `utils/markdownHtml.ts` also used by the agreement annex; retention from the public
  `config/legalPublic`, default shop address, no WhatsApp line). `firebase.json` hosting
  `cleanUrls: true` (no trailingSlash setting — email links use `/open/?to=`).
  `tests/unit/legalPages.test.ts` FAILS when a page is out of date with the texts — after
  any legal text or retention change: `npm run legal:pages`, commit, `firebase deploy
  --only hosting`. Never mention the grace period, an advance,
  vouchers or a handling fee. Damage wording = the code: a share of the replacement value
  depending on the damage (`damagedChargePercent`), full replacement value if
  unusable/lost, only the units concerned, staff can reduce or waive. Accepted ID =
  passport or ID card (never a driver's licence — `ID_DOC_TYPES`).
- **Launch feature flags — `config/features`** (`lib/features.ts`, Admin → Shop settings
  → Features; readable before sign-in by `firestore.rules`): `businessAccounts` (OFF —
  hides the Individual/Business selector and the cross-path login block; all BtoB code
  and existing BtoB accounts keep working) and `newsletter` (OFF — hides "News and
  offers" on Notifications; stored consent fields/rules untouched). Missing = OFF.
- **Shop coordinates** — `config/shop.latitude/longitude` (Shop settings → "Map
  coordinates", "lat, lng", Laos bounds) feed the shared `mapsUrl()` for every "Get
  directions" (app + emails); empty → address search. `SHOP_DISPLAY_DEFAULTS`
  (`functions/src/shared/shop.ts`) holds the real address as the fallback.

- **Identity document — required to rent (phase 1 of identity/residency, 2026-10-23).**
  `functions/src/shared/identity.ts` (types, `identityBookingDecision`) +
  `functions/src/identity.ts` (`submitIdentityDocument`, `validateIdFiles`,
  `registerIdentityDocument`). Data: `identityChecks/{uid}` (server-written; owner +
  admin read) `{status: none|on_file|rejected, docType, files (Storage PATHS, never
  URLs), source: renter|counter, version (+1 per new document — the first-pick-up check
  is tied to it), supersededFiles (kept for the retention job)}`; `users.idOnFile` /
  `idDocVersion` server-only. Storage `idDocs/{uid}/` — owner/admin read, owner
  (real account)/admin create, images < 10 MB, no overwrite, NEVER deleted from the client
  (retention rules decide — server-side deletes only). Booking: `createReservations` refuses
  without an ID on file unless `idCheckAtCounter` ("I'll show my ID at the shop"), and
  always after a rejection (`id-required` / `id-rejected`); admins exempt; each line
  stores `idCheckAtCounter`. App: `lib/identity.ts`, `<IdUploadPanel>`,
  `<IdRequirementStep>` (modal on Confirm in `booking/summary.tsx` and `bag/checkout.tsx`,
  booking kept), `app/profile/identity.tsx` (now part of ID & residency).
  NEVER show these photos anywhere else or put them in emails.
- **First-pick-up ID double check (phase 2).** Tied to the CURRENT document version:
  `idCheckNeeded(user)` (`shared/identity.ts`) = no ID on file, or
  `users.idCheckedVersion !== users.idDocVersion` — so every NEW document (purge,
  replacement, rejection) requires it again; `idCheckedAt/By` stay as history.
  `reservation.firstRentalIdCheck` is set by `createReservations` and kept in sync on
  upcoming pick-ups by `syncFirstRentalIdFlags` (after every ID change). Admin: chip
  `<FirstRentalIdChip>` (list, calendar day, detail), alerts from the hourly
  `missedPickupAlerts` job (eve 18:00 + morning 07:00, markers `idCheckAlertEveAt` /
  `idCheckAlertMorningAt`), blocking `<IdCheckSection>` + `useIdCheck` at the top of the
  single handover checklist and on the handover chain summary (two confirmations, staff
  photo when no ID on file) → `recordIdCheck` callable BEFORE the checklist write.
  `<RenterIdCard>` (reservation detail): view, add/replace a counter photo, decline
  (`adminIdentityAction`, `ID_REJECTION_REASONS`, blocks bookings).
  `<RenterNameBlock>` (in both) shows the account's name big + phone/email (email from
  Auth via the `adminRenterProfile` callable) with "Edit name" (inline confirm,
  `nameEditedAt/By`, also Auth displayName + renterName on upcoming pick-ups). Once
  `users.idCheckedVersion` is set the renter can't change first/last/displayName
  (Personal info read-only + users update rule) — staff can.
- **Residency verification (phase 3).** `functions/src/shared/residency.ts` (paths,
  proof types, `RESIDENCY_REJECTION_REASONS`, `validUntilRequired`, `basisFor`) +
  `functions/src/residency.ts`: `submitResidencyRequest` (Lao national = Lao ID card on
  file as identity; foreign = ID on file + visa/permit or lease photos; notifies admins),
  `reviewResidency` (approve: customerType 'resident', residencyValidUntil — mandatory
  for foreigners —, residencyBasis, residencyVerifiedAt/By + `record`; reject: presets,
  fixable/final), `withdrawResidency` (renter: proof deleted now, back to tourist),
  `adminLegacyResident` (residents without verification: ask to verify = 30-day grace
  with basis 'legacy', or tourist now), `residencyDaily` (03:00 Vientiane: expired →
  tourist + in-app notice). `residencyRequests/{uid}` server-written, owner + admin read;
  `config/residency` not renter-readable. Deposits change only for NEW bookings (frozen).
  App: `app/profile/residency.tsx` (now part of ID & residency),
  `lib/residency.ts`. Admin: `app/admin/verifications.tsx` (tabs Identity / Residency /
  Business — the old Business accounts list, `business-accounts.tsx` now redirects; detail
  unchanged), `app/admin/residency/[uid].tsx`, `app/admin/identity/[uid].tsx` (folders
  with no sibling list file). "Valid until" uses `AdminDateTimePicker` (`dateOnly`,
  `minDaysAhead={1}`).
- **Document retention (phase 4).** Pure rules `functions/src/shared/retention.ts`
  (`identityPurgeDueMs`, `deletionBlockers`, `rentalInProgress`, `lastRentalEndMs`,
  `sanitizeRetention`), job + callables `functions/src/retention.ts`. Config
  `config/residency` {proofRetentionDays 30, idRetentionMonths 6} (Admin → Shop
  settings → Document retention). Proof of residence: deleted proofRetentionDays after
  the decision (approved/expired/rejected; a resubmission back to pending stops it),
  withdrawn → next run; replaced proofs → next run. ID: kept while any rental is
  pending/confirmed/active, then idRetentionMonths after the last returned/lost rental;
  never rented → proofRetentionDays after upload; replaced/declined ID files →
  proofRetentionDays after `supersededAt`. NOTHING is deleted while a blocker exists
  (active rental, unpaid balance, non-return, unresolved no-show, open/in_review claim)
  — retried daily. `documentRetentionDaily` (04:00 Vientiane) also writes
  `identityChecks.purgeDueAt` (shown in My ID). After an ID purge: status none,
  `idOnFile` false (next booking asks again), `idCheckedVersion` kept. Renter "Delete my
  ID" → `deleteMyIdentityDocument` (now only if the rule allows, else explains until
  when); `withdrawResidency` deletes proofs now unless blocked. Every deletion / blocked
  attempt → `docDeletionLog` (admin read, server write; uid, type, count, reason — never
  paths). Replaced/declined IDs follow the short (proofRetentionDays) retention.
- **Identity/residency emails + business ID (phase 5).** Templates `idVerifiedEmail`,
  `idDeclinedEmail`, `residencyApprovedEmail`, `residencyRejectedEmail` (A fixable / B
  final), `residencyExpiredEmail` (`email/templates.ts`) — never the documents. Sent via
  `sendAccountEmail()` (`email/triggers.ts`) from `recordIdCheck` (ID verified, ONCE per
  document version — `identityChecks.verifiedEmailVersion` claimed in a transaction),
  `adminIdentityAction` reject, `reviewResidency`, `residencyDaily`; those functions list
  `BREVO_API_KEY` in `secrets`. Links `profile/identity` / `profile/residency` are in
  `appLink` + the hosting redirect allow-list. Samples in `sendTestEmails`. Business:
  the responsible person's ID (optional field at business signup, My ID later) is
  REQUIRED before approval (admin review shows `<RenterIdCard>`, Approve disabled
  without it) and before `resubmitBusinessApplication` (`id-required`); reminders on
  `btob-pending.tsx` and `business-document.tsx`.

- **ID & residency — one screen + resident promo (2026-10-24).** `app/profile/id-residency.tsx`
  = `<IdentitySection>` + `<ResidencySection>` (`components/profile/`). The ONLY entry is
  Account → "ID & residency" (+ the header badge: Tourist/Resident → this screen,
  business → business document). `/profile/identity` and `/profile/residency` are
  redirects (old emails/notifications); emails/notifications link `profile/id-residency`
  (hosting allow-list keeps the old paths too). Receipts & reports (`app/profile/documents.tsx`) = rentals documents only.
  Promo "Residents pay a X% lower deposit": X = `residentDepositSavingPercent()`
  (`shared/residency.ts`, tourist − resident from config/loyalty); `useResidentPromo()`
  hides it for residents, business/BtoB, pending requests, or no difference.
  `<ResidentPromoCard>` on Account (dismissal per user in AsyncStorage — no Firestore
  field). Welcome email `welcomeEmail` via the `sendWelcomeEmail` callable: the app calls
  it when it sees the email verified (`(tabs)/_layout.tsx`, once per device), the server
  re-checks Auth `emailVerified` and claims `users.welcomeEmailSentAt` (once; BtoB
  skipped) — there is no server-side event for email verification.

- **Loyalty UI + referral programme (2026-10-24, validated mockup).** Every playful
  string lives in `constants/loyaltyCopy.ts` (edit there only). Shared pure helpers in
  `shared/loyalty.ts`: `tierProgress`, `tierForPoints`, `tierPerksText` /
  `defaultTierPerks` (coupon % + lower deposit for Platinum RESIDENTS only; never "early
  access" unless the admin's per-tier text says so — `config/loyalty.perksTextByTier`),
  `DEFAULT_TYPICAL_RENTAL_POINTS` (`typicalRentalPoints`), `DEFAULT_REFERRAL_REWARD_POINTS`.
  `lib/loyaltyUi.ts` (`useMyLoyalty` live, `useAveragePointsPerRental`,
  `loyaltyCardSubline`). `<LoyaltyCard>` (My Account, replaces the Tier tile + row),
  `<TierUpCelebration>` (mounted in `(tabs)/_layout.tsx`, once per tier via
  `users.celebratedTier` — renter may write only their CURRENT tier; `creditLoyaltyPoints`
  seeds it with the pre-credit tier; missing → initialised silently),
  `<BookingPointsHint>` (summary + bag checkout, `loyaltyPointsFor` per line),
  redesigned `app/profile/loyalty.tsx`. Referral: `functions/src/referral.ts`
  (`getMyInviteCode` FIRSTNAME-XXX via `inviteCodes/{code}`, `applyInviteCode` — not own
  uid/phone/email, no booking ever incl. cancelled, one referrer, no business), reward in
  `applyLoyaltyPoints` → `creditReferralIfAny` on the referred renter's FIRST returned
  rental: both sides `referralRewardPoints` via `creditLoyaltyPoints` (source
  'referral'), once (`referrals/{uid}` pending → credited), optional
  `referralMonthlyCap` (referrer only). `inviteCodes` deny-all, `referrals` admin read;
  `inviteCode`/`referredBy`/`referralCount` server-only. App: `<ReferralCard>`,
  `app/profile/invite-code.tsx`, optional signup field. Admin: referral settings in
  Loyalty, "Referred by · n referrals" in `<RenterNameBlock>`.
  Legal: Terms §16 "Loyalty programme and referrals" and the referral / loyalty data in
  the Privacy policy (§2, §3) are in the texts since 2026-10-29 (lawyer list above).

- **My Account top (validated mockup, 2026-10-26) — brand shades only**
  (`constants/brandShades.ts`; no green/red here). Strings: `constants/accountCopy.ts`
  (greetings by Vientiane hour, stats, empty state, sticker names, promo) +
  `constants/loyaltyCopy.ts` (card lines). `components/account/AccountHeader.tsx` (white
  band inside the ScrollView — top inset applied in it; SVG dashed path drawn via a
  mask + hexagon, 4 floating MaterialCommunityIcons bubbles; all motion skipped when
  "reduce motion" is on; tier chip hidden for excluded accounts; status chip → ID &
  residency, or business document for business/BtoB). `AccountStats.tsx` +
  `lib/accountStats.ts` (`computeAccountStats`, `compactLak`): round trips = returned;
  distinct products + "LAK not spent" = ongoing + returned (LOST excluded), value =
  retailPrice (USD→LAK) once per product, "+" if some have none, hidden if none; no
  picked-up rental → "Your first rental is waiting." card. `AccountStickers.tsx`: one per
  category with a returned rental (catalogue order) + one locked next category; hidden
  with no returned rental. Tap: locked → Explore with that category (`openCategory`); unlocked → bottom sheet
  (sticker, name, "Unlocked with {product}, {date}" = first returned rental of that
  category, `stickerUnlocks` from `computeAccountStats`, amber "Browse {category}"). `<LoyaltyCard>` is the LIGHT card everywhere (My Account +
  Loyalty screen). `<ResidentPromoCard>` restyled (white, light amber home circle).
  The WHOLE My Account screen now uses one design: `components/account/ui.tsx` (`UI`
  tokens — card white / radius 18 / 0.5px `SHADES.border`, section title 18/800, title
  15/700, subtitle 13/500 muted, chips — and `SectionTitle`, `RowGroup` (separators),
  `Row` (icon circle, chevron, "Soon" = same grey chip as "Tourist ›", `danger` = the
  app's `COLORS.danger` text only), `IconCircle`, `Chip`). Icon rule: AMBER = main
  contact or action needed (chat, WhatsApp, missing ID / business document, invite
  code), GREY = everything else, CARBON = staff (admin). This rule is for My Account ROWS (and
  status rows in sub-screens) only — the Loyalty "Your path" tiers use AMBER = reached
  (filled amber circle, carbon check, award on the current tier; sub-line = coupon state
  "{X}% coupon ready to use" / "{X}% coupon used") and a grey dashed lock = not reached
  ("Unlocks … · {points} points"); Bronze = "Where everyone starts." WhatsApp is a palette row (no
  green button). **Profile sub-screens** use the same `ui.tsx` tokens (`UI.screenContent`
  padding 16, `SectionTitle` + `UI.card`, `UI.btnPrimary` amber / `UI.btnSecondary` white
  + carbon outline / `UI.dangerText`, `UI.input`, `UI.choice` chips, `StatusBlock`,
  `<StatusChip>` — the ONLY place green/red appear, small —, `<CheckLine>` for
  successes, never coloured banners). Also `ToggleRow` (switch rows) and
  `UI.btnDestructive` (white, label in danger text — never a red fill). Done: batch 1 —
  Loyalty (+ `ReferralCard`), ID & residency (+ `IdUploadPanel`, also used by the booking
  ID step), Personal info; batch 2 — Receipts & reports (+ `RentalDocCard`), All rentals,
  Notifications, Pick-up location, Security, Delete account, Invite code, Business
  document. Batch 3 — FAQ + `LegalScreen` (visual only, texts
  untouched), renter chat (+ shared chat components: white incoming bubbles, one-line
  error), receipt + condition report screens (+ `RentalReceipt`, `ChecklistSummary`),
  `IdRequirementStep`, `TierUpCelebration` (carbon card + confetti kept), BtoB pending /
  rejected. `ConfirmBox` (all screens, admin included) = white card, amber confirm,
  "Keep" outlined, destructive = white button with red text (never a red fill).
  `WhatsAppButton variant="row"` = palette row (amber circle, no green) — used by the FAQ. Batch 4
  (closes the account / rentals restyle) — rental detail (`rentals/[id].tsx`), review,
  claim, notifications inbox (stored `iconColor` mapped to palette circles: amber/coral →
  amber, green/blue/carbon → grey), Liked, admin Inbox tab. Shared rating chips (good /
  fair / damaged) and overdue chips unchanged. Batch 5 — booking flow (`booking/new`, `summary`,
  `confirmation`, Bag, bag checkout, `DateRangePicker` / `DateRangeCalendar` colours
  only): palette cards, neutral duration info, one-line errors,
  `BookingHoldNotice` = white card + amber pause icon + WhatsApp row. `WhatsAppButton` has
  no green anywhere (button variant = white, carbon outline; row variant on the booking
  confirmation, hold notice, overdue rental). Small stock dots / chips keep green / red.
  Every main app screen is on this design (the category page is gone — see "Categories") — Home is (see "Home" below).
  Scrolling: the header scrolls inside an `Animated.ScrollView`; a fixed white
  status-bar background (insets.top) sits above it, and `AccountCompactBar` (32px avatar,
  first name, tier chip) fades/slides in below the safe area once the header is scrolled
  past (threshold = header height − 52; instant with reduce motion), with the points +
  a 26px progress ring (tierProgress) on the right → Loyalty (nothing for excluded
  accounts). The header decor is drawn BEHIND the text; the dashed path is the validated
  hand-drawn "bee flight" (`components/account/flightPath.ts`: a reference cubic path on
  a 400×230 box, scaled to the header, with only the bike / speaker loops and the tail
  nudged onto the measured bubble / hexagon positions — same nudge on each anchor and its
  control points so tangents stay smooth; loops pass partly UNDER the bubbles, which are
  drawn on top; a hidden bubble's loop is replaced by a tangent-matched bridge). Draw-on-
  mount, then a slow dot drift toward the hexagon; both off with reduce motion. Both trails
  (this one + Home "Rent. Return. Repeat.") run through `hooks/useTrailMotion.ts`:
  Reanimated shared values → SVG `animatedProps` (UI thread), the endless drift paused
  while the screen isn't focused or the app is in the background. It must
  stay in the BACKGROUND: round dots (dash 0.1 / gap 7, width 2), amber ≤ 30% opacity
  with a fade-in from the left edge (3% → 30% before the bike loop — the ONLY gradient
  allowed, an opacity fade on this decor), tight bike loop (partly under the bubble),
  full speaker loop at bubble radius + 11px, small (16px) hexagon in `SHADES.amberSoft`
  at 55% opacity; hexagon and tool bubble keep ~20px from the screen edge; each text
  line (greeting, name, stacked chips) is measured and any bubble that would touch one is
  hidden (never shrunk). The tent bubble is placed in the gap right of the chips, before
  the bike. Other tab screens apply the top inset
  on a non-scrolling root — not affected.

- **Home (validated mockups, 2026-10-27) — My Account design, alternating formats.** Copy
  in `constants/homeCopy.ts`, pure picks in `lib/homeData.ts`, blocks in `components/home/`.
  Order: header → search (`<BrandSearchBar>` (`components/BrandSearchBar.tsx`) — the ONE
  brand search field, shared with Explore so they can't drift apart; Liked keeps
  `SearchBar` with its filter button; since 2026-11-10 right under the top bar, ABOVE the slides): ONE
  full-width WHITE field (final design after the soft amber / carbon / deeper-amber
  trials, 2026-11-10), 1.5px carbon border, soft shadow — magnifier in the exact logo
  yellow `COLORS.amber` #F4B400 (Aurore's choice: 1.85:1 on white, decorative — the carbon
  border and the placeholder identify the field; don't swap it for a deeper amber),
  placeholder + clear (x) `fg2` (~8.9:1) — the x is a real 40px-wide full-height target
  inside the field (no hitSlop: Android ignores it outside the parent), focus kept after
  clearing —, typed text carbon; one-line placeholder overlay ending in "…" for long names, NO search
  button — the keyboard "search" key submits, empty query → Explore without `q`; STICKY via the PLAIN
  ScrollView's `stickyHeaderIndices={[1]}` — ONE field, no overlay copy (an overlay whose
  fade window started before scroll 0 showed twice once the bar moved to the top); the
  sticky block is OPAQUE porcelain edge to edge, hairline once pinned (content padding +
  measured banners height — keep the banners wrapper as child 0). COMPACT on scroll =
  plain React state from `onScroll` (on above 24px, off below 16 — hysteresis), sizes
  switched by plain styles (field 52 → 40, text 14 → 13, icon 20 → 18, padding 8 → 4) with a 160 ms `LayoutAnimation` (none with reduce motion). NO
  Reanimated in the Home sticky search or `BrandSearchBar`: every
  Reanimated version (Reanimated.ScrollView, then useScrollOffset + animated styles)
  crashed on reload in Expo Go — "set the key `current` … frozen" (reverted c07bdb4,
  689a1c2, f28a49a))
  → hero `<HeroCarousel>` (`components/home/HeroCarousel.tsx`) = admin hero slides AND
  the built-in marketing banners in ONE admin order (see "Home hero" below); built-in
  content ONLY in `constants/homeBanners.ts` — 6 photos `assets/images/banners/`, 1.9:1 cards (`HERO_RATIO`, ≈173px on 328) radius 20,
  'light' = text centred-left + small amber pill / 'dark' = bottom-left + amber text link,
  no overlay / gradient / shadow; text zone = per-banner `textWidth` (fraction of the card
  width from its left edge, default 0.45 light / 0.58 dark — tune it so text never covers
  the photo's subject); eyebrow 12, title 18/21, subtitle 12/16, ≤ 2 lines each, gaps 8 / 6 / 14 before the
  pill (never reduced to fit); dark CTA link 11px bottom-RIGHT (right 20, bottom 18); MEASURED
  fit: title 18 → 16 → 14 while > 2 lines, subtitle hidden only if the block is still too
  tall (last resort, e.g. big system font; always hidden under 300px of card width); expo-image
  `contentPosition` = focalPoint, radius + overflow on the WRAPPER View, never the image;
  auto-advance 5s looping (countdown restarted whenever the items list changes), paused while
  touched + 5s after (touch state also released on drag / momentum end — Android may skip the
  touch end), stopped when Home isn't focused
  (useFocusEffect) and with reduce motion; dots 8px under the card (RN Animated width, no
  Reanimated), tappable; whole card = button via `openAppRoute`, which adds a fresh `t` to
  `/explore?…` links so Explore re-applies `q` / opens the request sheet for `ask=1`;
  admin slides = the shared `<AdminSlideCard>` in the same 1.9:1 frame; cream placeholder of
  the same size while loading) → `<NextPickupCard>` (nearest
  `pending_payment`/`confirmed` line whose pick-up day isn't over) → categories (all on
  one row up to 6, circles ≤ 52px; scroll from 7; hero card → dots 8 + 6, then a 12px top
  margin on the "Categories" title ONLY (every other section title keeps 24) = ~26px card →
  title; the blocks that may sit between hero and title — admin toggle, guest invite
  banner, next pick-up — carry their 14px margin ON the visible card, never on a wrapper,
  so a block that renders nothing leaves no gap) → New arrivals rail →
  `<RentReturnRepeat>` (new renters only: no returned rental; dotted bee trail) →
  `<WhyRentSection>` ("Spend less / Live lighter" — right under it for new renters, same
  place after New arrivals for returning ones) → "Got
  plans?" `<CollectionTiles>` (2-col tiles in the collection's shade, `COLLECTION_TILE`, 4
  max + "See all" inline; admin-only dashed hint when none) → "Free this weekend"
  `<FreeWeekend>` (`weekendWindow`: Mon–Thu → coming Fri–Sun, Fri–Sat → today–Sun, Sunday
  → next weekend; first open slot (2h lead time), return Sunday same time; products from
  ONE `fetchAllOccupancy()` + `computeAvailableUnits` for the exact window — the booking
  rule — top 12 bookable by popularity, tier-locked excluded, 8 shown, hidden under 3 or if
  occupancy failed; tap → `booking/new?productId&pickupAt&returnAt` (ms, pre-fill ignored
  when no longer valid)) → mid-page banner = admin banner slides ONLY (nothing when none;
  WhyRentSection no longer falls back here) →
  "Rent again" `<RentAgainList>` (one card, 3 rows, `rentAgainRows`) →
  `<MostRentedPodium>` (`podiumPick`: `products.rentalsByMonth.{YYYY-MM}` — written by
  `applyRentalCount`, Vientiane month of the return — when 3 products have some, else
  all-time `rentalCount` titled "Most rented", else the rail) → "Under {X} LAK a day"
  `<BudgetPicks>` (`config/home.budgetThresholdLak`, default 100,000, Shop settings →
  Home, `lib/homeConfig.ts`; `pricePerDay` in LAK ≤ X, popularity order, 4 or 2, hidden
  under 2; "See all" → `explore?maxPrice=X` = the Explore price filter) → `<WhyBuyCard>` (returning:
  `whyBuyMine` = most-returned product with a `retailPrice`, total paid = sum of frozen
  `total` LAK; else `whyBuyCatalogue` = best retailPrice / daily price; hidden without a
  retail value or rate) → every signed-in renter, new or returning (`hasAccount`, not
  loyalty-excluded — guests and business / BtoB accounts never see it):
  `<ReferralPromoCard>` (→ `/profile/loyalty?section=referral`). `<ShopStatusLine>` /
  `shopOpenState()` / `closedDays` are kept but NOT on the Home (removed 2026-10-27, for
  reuse later). Admins see
  the Home like a renter + "Preview all sections" (AsyncStorage `home.adminPreviewAll`)
  showing every variant (example pick-up, drafts, both Why-buy versions, both bottom
  cards, data-source notes).
  - **Home slides** (`homeSlides/{id}`, `lib/homeSlides.ts`, Admin → Home slides,
    `app/admin/home-slides.tsx` + `home-slide-form.tsx?id=`): placement hero | banner,
    photo (Storage `homeSlides/{id}/…`, picker crop 16:9 (1600 × 900), 1600px JPEG 0.7 like product
    photos; path + download URL stored), optional title / subtitle / button label, link
    (category, collection, product, Explore `q` / `maxPrice`, none), optional dates,
    order, published. Renters read published ones only (rule + equality query).
    `<AdminSlideCard>` (hero + mid-page `<SlideCarousel>`): overlay only with text, button
    only with label + link. Banner placement: no published active slide (or a read error)
    → `WhyRentSection` WHY_RENT_SLIDES. `components/home/builtInSlides.ts` HERO_BUILT_IN
    only seeds "Create example drafts".
  - **Home hero (2026-11-11) — admin slides + built-in banners, ONE order.** Built-in
    state (no content) in **`config/homeHero`** `{ builtIns: { [bannerId]: { published?,
    order? } } }` (`lib/homeHero.ts`; covered by the existing `config/*` rule — no rule
    change). Pure merge in `lib/heroItems.ts` (`mergeHeroList`, `visibleHeroItems`,
    `heroStateOf` — `tests/unit/heroItems.test.ts`): slides use `homeSlides.order`,
    built-ins their stored order, same numbering; a built-in with no stored order goes
    after every ordered item in config order; ties → the slide first; no stored
    `published` = published. Visible = published (slides also within their dates); preview
    = everything with "Draft"; NOTHING visible → all built-ins (never an empty hero; admin
    info line). Admin ↑/↓ = `saveHeroOrder` rewrites the whole hero list 0..n-1 in ONE
    batch (homeSlides updates + config/homeHero merge); toggle = `setBuiltInPublished`
    (merge). Built-ins: "Built-in" chip, no edit / delete. A NEW hero slide goes last
    (the form rewrites the list). Read failure → the LAST config/homeHero read on this
    device (AsyncStorage `home.heroState`) — an unpublished banner never comes back because
    of the network; all published only if nothing was ever read. Cached like config/home
    (`heroState`, cleared by admin saves). A banner removed from the code → its stored
    state is ignored; a new one → published, last.
  - **No repeats:** `pickSections()` (`lib/homeData.ts`, pure) builds New arrivals → Free
    this weekend → Rent again (exempt) → most-rented ranking (exempt, true top 3) → Under X
    → Why buy it? in display order: unseen products first, reuse only to reach a section's
    minimum, never from the product section directly above; exempt ones still count.
  - **Loading:** one `loadHome()` (parallel `Promise.allSettled`); `lib/homeCache.ts`
    in-memory TTL cache — products 5 min, occupancy 2 min, `config/home` / published
    collections / slides 10 min — cleared by pull-to-refresh (amber `RefreshControl`),
    sign-out / account change and every admin save of those docs. Reservations and
    favourites are re-read on every visit. `users/{uid}` is read ONCE (the live
    `useMyLoyalty` snapshot also gives first name + tier — don't add another read).
    `<HomeSection>` (`components/home/Skeletons.tsx`) shows a palette-grey skeleton per
    section until its own data is in, then fades in / collapses (Reanimated layout
    transitions, reduce-motion aware).
  - **Storage deletes:** `request.resource` is null on delete, so every path in
    `storage.rules` states `allow delete` separately — products / home slides: admin;
    profile photos: owner or admin; chat, claims, checklist photos, business documents:
    never from the client (evidence).
  - **One look per category:** `constants/categoryStyle.ts`, derived from the category
    config (see "Categories — multi-category products"). Every category has a UNIQUE
    combination: Tools carbon/amber (hammer-wrench) · Home grey/carbon (sofa) · Kids
    carbon-soft/soft-amber (teddy bear) · Outdoor light-amber/dark-amber (tent) · Games
    mid-amber/carbon (dice — ex-Fun colours) — all filled circles, no rings (`dark` flag kept for dark backgrounds; the only ring
    is Explore's selection state: amber + 2px carbon ring) via `<CategoryBadge>`; used by Home,
    the stickers AND the My Account header bubbles. Never re-map a category locally.
  - **Product thumbnails (2026-11-04):** `products.thumbs` = 600 px JPEG 0.7 copies, SAME
    ORDER as `images` (`products/{id}/{name}_thumb.jpg`), made on the admin's phone when a
    product is saved (`lib/productThumbs.ts` `makeProductThumb`: new photo from the local
    file, existing photo downloaded + resized). Every card / rail / Home thumb / bag /
    booking card / chat context / My rentals / reservation `productImage` / emails reads
    `productThumb(product, i)` (`functions/src/shared/productImage.ts`, re-exported by
    `utils/productImage.ts`) — the thumbnail only when `thumbs` lines up with `images`,
    else the full photo. Full size only in the product page gallery + lightbox. Backfill:
    Admin → Product thumbnails (`app/admin/product-thumbs.tsx`: dry run, then one product
    at a time, failures listed, re-runnable).
  - **Product cards:** `ProductRailCard` (Home rails, no "New" badge); Explore's
    `ProductGridCard` keeps "New" in amber-light. `<FavoriteHeart>` everywhere (cards +
    product detail): carbon outline, filled AMBER when liked — never red.
  - Links ("See all", "Directions") = `UI.link` (`SHADES.amberText` #95600D — the ONLY amber for text on light backgrounds; brand yellow #F4B400 stays for buttons, highlighter, chips and text on carbon).
  - **Collections** (`collections/{id}`, `lib/collections.ts`): title, subtitle, MCI
    icon, palette shade, `productIds`, optional `activeFrom`/`activeTo` (whole Vientiane
    days), `order`, `published`. Rule: signed-in renters read `published == true` only
    (queries must filter on it), admins read/write. Hidden on Home without a visible
    product. Renter screen `app/collection/[id].tsx`; admin `app/admin/collections.tsx`
    + `app/admin/collection-form.tsx?id=` (flat files, no `[id]` folder), "Create example
    drafts" seeds `COLLECTION_SEEDS`.

- **Typography (2026-11-02) — ONE type scale: `constants/typography.ts` (`TYPE`, `SIZES`).**
  Screen title 24/700 · display 22/800 (big numbers ONLY: stats, podium rank, hero
  figures, slide titles) · section / sheet / stack-header title 17/700 · card title
  15/600 · body 14 · secondary (dates, prices, meta) 13 · chips & small labels 12 ·
  full-width buttons 15/600, height 46 (bottom bars too; secondary 44) · IN-CARD buttons
  (Rent again, Review, Extend, Directions, Notify me…) `[UI.btnX, UI.btnCard]` + `UI.btnCardText`
  = 14/600, height 40, radius 12 · tab chips `UI.tabChip` 13 / 32 and filter chips
  `UI.filterChip` 12 / 30 (padding 12; Explore quick filters too) · category circles
  `SIZES.categoryCircle` 48, label 12.
  The `UI` tokens (`components/account/ui.tsx`) and `ConfirmBox` are built on it; never
  hardcode a size above 24 or a button above 48 on a new screen — pick the level. System
  font size is respected but CAPPED at `MAX_FONT_SCALE` (1.3): EVERY screen / component
  imports `Text` / `TextInput` from `components/AppText.tsx` (RN's, with
  `maxFontSizeMultiplier` defaulted — same names for value and type), NEVER from
  'react-native'. `Animated.Text` sets `maxFontSizeMultiplier={MAX_FONT_SCALE}` itself.
  (A global patch of RN's modules can't work in Expo Go — their exports are getters.)

- **Motion system (2026-10-27).** `constants/motion.ts` is the ONE source: durations
  (fast 120 / base 220 / slow 450 / count 500 ms), easings, springs (`press`, `bounce`),
  `pressScale` 0.97, `riseY` 8, and `useReducedMotion()` (the old AccountHeader
  `useReduceMotion` is an alias). Every animation checks it (and Reanimated's
  `ReduceMotion.System`) and jumps to its end state. Pieces: `<PressScale>` (Pressable +
  UI-thread scale — product cards, Home cards / tiles / rows, `Row`, every
  `UI.btnPrimary` / `UI.btnSecondary` button and the renter CTAs; use it for new
  tappable cards / buttons instead of TouchableOpacity), `<FavoriteHeart>` (bounce +
  fill on like, dip on unlike, only on a change after mount), Home `<BagButton>` (bounce
  + badge pop when the count goes UP, not on first load), `<CountUpText>` (My Account
  stats, once per app session), `<DrawnCheck>` (booking confirmation), Home
  `<HomeSection>` fade + 8px rise once per section. Pull-to-refresh stays the native
  amber spinner (a custom indicator isn't reliable on Android / Expo Go). Product cards
  are `React.memo` (compare shown props only) for long lists. Not converted (admin, own
  local styles): `AdminDateTimePicker`, `SettlementActions`, `CropScreen`,
  `RenterIdCard`, `RenterNameBlock`, `admin/residency/[uid]` buttons.

- **Search (2026-10-27).** ONE engine: `lib/search.ts` (pure, dependency-free —
  `npm run test:search`), used through `hooks/useProductSearch.ts` (debounced 200ms) by
  Explore (the Home search opens Explore with `?q=`) and Liked; `filterProducts` no longer
  does text search. Normalisation keeps Lao combining marks; plural stemming; typos (OSA
  distance 1 ≥ 4 letters, 2 ≥ 8); prefix on the last word; lexical expansion through
  `config/search` groups (`lib/searchVocabulary.ts` defaults, Admin → Search vocabulary,
  `lib/searchConfig.ts`, cached 10 min). Weights: name 1 > keywords 0.85 > category 0.6 >
  published collection titles 0.5 > description 0.3; direct 1 > prefix 0.85 > lexical
  0.55 (×0.8 when reached via a typo) > typo 0.5; 0–100, min 30, ties → popularity.
  Relevance order unless the renter picked another sort; "Best match" when the top is ≥
  15 points ahead; admins see each card's %. `products.keywords` (≤ 20, Admin product
  form chips; NEW products get `suggestKeywords()` auto-filled until edited, existing
  ones only a Suggested row). Saving a product clears the products cache. No read per
  keystroke; `config/search` covered by the config/* rule.

- **Explore (validated mockup, 2026-10-27).** Copy in `constants/exploreCopy.ts`. White
  header band: title, `<RotatingLine>` (4s, static with reduce motion) — no counter, no
  results-count line (removed 2026-10-27; the sort selector sits alone, right-aligned) —
  full-width `<BrandSearchBar>` (same field as the Home — white, carbon border, logo-yellow
  magnifier, h52; live search, no `onSubmit`; no filter button / filter
  sheet in Explore since 2026-11-09 — Liked still has its own), `<CategoryFilterRow>` (All +
  `CategoryBadge`, selected = amber). Search + categories = ONE instance, a REAL sticky
  row of the FlatList (2026-11-10, no overlay copy any more): `ListHeaderComponent` = the
  white title band only; data = [search row (sticky — `stickyHeaderIndices={[1]}`, the
  header being index 0), controls row (banners, quick chips, active chips, sort), product
  / surprise rows — or ONE skeleton / empty-state row, so no `ListEmptyComponent`].
  The sticky row is white at rest (continues the band), opaque porcelain once pinned,
  hairline always (no layout shift). Compact like the Home (`BrandSearchBar compact`, plain
  `onScroll` state + LayoutAnimation, no Reanimated / Animated): on 16px past the pin point
  (measured header height), off below 8 — padding 8/12 → 4/8, bubbles unchanged. No
  pull-to-refresh on Explore. ONE quick-chips row, in this order: Available now
  (`availableNowWindow`: 1-day booking from the first slot left today, 2h lead — becomes
  "Available tomorrow" from tomorrow's first slot once today has none), Free this weekend
  (`weekendWindow`), Under {X} (`config/home`; `?maxPrice=` turns it on, with the link's
  own value when it differs), New — combinable with category, search and the bag "Free
  {dates}" chip. Window chips use `freeForWindow()` (`lib/exploreWindows.ts`, pure,
  `tests/unit/exploreFilters.test.ts`: ≥ 1 unit free for the whole window, booking rule).
  No price-range / min-rating / Popular chip. The dark amber "Recommended ▾" link ("Best
  match" during a search) opens `<SortMenu>` (sort only: Recommended = the session rotation
  (default), Popular, Price: low to high, Price: high to low, Newest — price sorts on
  `dailyEquivalentUsd`). The list is ONE column of rows
  (card pairs or full-width surprise cards — keep it that way, numColumns can't host
  full-width items). Surprise cards (`components/explore/SurpriseCards.tsx`): every 8
  products, never in the first 4, never two in a row, none during a search; collection →
  review quote (`lib/reviewQuotes.ts`: 5 most-reviewed products rated ≥ 4, 5 latest each,
  per-product reads, ≤ 110 chars, first name only, cached) → Why buy it? → resident hint
  → loyalty nudge; no data → skipped. `<AskCard>` at the end and in empty states → the
  request flow.
  - **Cards:** `ProductGridCard` = Home/My Account style, price "126,000 LAK / day"
    (prices always "… LAK" — never "₭"), ONE signal line from
    `lib/productSignal.ts` — NEVER availability on a card (no Unavailable / Back on /
    Fully booked: that's the product page AvailabilityCard + the quick-add sheet; the "+"
    colour is the only hint on cards). Positive signals first: only 1 left this weekend
    (while that chip is on), rented n× this month (≥ 3); then grid cards "★ r · ↻ n
    rentals" (rating from `MIN_REVIEWS_GRID` = 1 review, parts that exist) and Home rail
    cards (`compact`) ONE piece: ★ r from `MIN_REVIEWS_HOME_RAIL` = 3 reviews, else ↻ n
    rentals, else nothing — real data only. ONE renderer `<SignalLine>` on every card,
    amber star / repeat icons, the "+" width reserved on that line. Price digits in the
    same grey as "LAK / day" on every card.
  - **Quick add:** `QuickAddProvider` (root layout, `useQuickAdd().openQuickAdd`) owns one
    sheet + toast. "+" (`QuickAddButton`: amber = free today, outline = not → Pick dates
    pre-filled with the next free day; none when tier-locked) on Explore, Liked and the
    Home rail cards. Shortcuts: this weekend / tomorrow (first slot, 1 day) /
    pick dates (DateRangeCalendar, first slot, return at the same time), then Pick-up |
    Return time cells (`<TimesRow>` from `BookingBlocks`, `SlotSheet`, booking slot rules,
    `useLinkedReturnTime`) and `<QuantityRow>` (max = units free on those exact times).
    Availability = `computeAvailableUnits` on the product's occupancy; total = 24h blocks
    × `getEffectiveRate` × quantity; deposit = `depositForLine`. The backdrop is a SIBLING
    of the sheet (never its parent Pressable — that swallowed scrolling): the content
    scrolls from anywhere, the handle closes on tap / drag down, "Add to bag" sits in a
    fixed footer above the system bar. `addToBag(uid, product, { pickupAt, returnAt },
    quantity)` (dates optional, quantity default 1). Checkout still runs every check.

- **Product rotation (2026-11-30) — renter Home + Explore only.** `utils/seededShuffle.ts`
  (pure: `mulberry32`, `hashId` FNV-1a, `seededRank(seed, id)`, `seededShuffle`,
  `availableFirst`) — each product's place depends ONLY on (seed, id), so filtering,
  pagination or a new product never moves the others (no jump / duplicate / gap). ONE seed per
  app session: `lib/sessionSeed.ts` (drawn at module load = every app open, in memory only;
  `newSessionSeed()` on the Home pull-to-refresh; `useSessionSeed()`). Explore's default sort
  `recommended` = `sortProducts(…, 'recommended', seed)` (available first —
  `isAvailableProduct`: manual toggle + effectiveStock, NOT "free today", so occupancy loading
  never reorders — then the shuffle); any explicit sort wins; search keeps relevance while the
  sort is the default. Home: New arrivals = the same "New" set, order rotated (available
  first); Free this weekend / Under X = the POOL is rotated (`seed` option of
  `freeThisWeekend` / `budgetPicks`; no seed = most rented first, admin preview); Rent again,
  podium, Why buy, packs, collections and category bubbles unchanged. Admin / staff lists
  unchanged. Tests: `tests/unit/seededShuffle.test.ts`.
- **Categories — multi-category products (2026-11-08).** ONE config:
  `functions/src/shared/categories.ts` (`CATEGORY_CONFIG`: id, label, MCI icon, bg / fg
  shade names, funny Explore line, empty title, sticker name, search keywords, admin hint,
  `clientVisible`; ARRAY ORDER = display order: Tools, Home, Kids, Outdoor, Games, then the
  internal `other` — admin only, never shown to renters). `categoryStyle`, `CATEGORIES`
  (mockData), Explore lines, sticker names, request categories all derive from it. Adding a
  category = an entry there + the `categoryIds()` / `clientCategoryIds()` lists in
  `firestore.rules` (`tests/unit/categories.test.ts` fails while they differ).
  Products: `categories: string[]` (1–5, no duplicate, valid ids; `[0]` = MAIN category:
  colour, chip, sticker, emails) + `category` = main (legacy mirror for older builds).
  ALWAYS read through `categoriesOf()` (falls back to an old product's single `category`),
  `primaryCategory()`, `displayCategory()` (renter-visible main, else next visible, else
  null = neutral badge / no chip), `inCategory()` — never `p.category`. Explore filters in
  MEMORY (`utils/productFilters.ts`, a product shows in each of its categories) — no
  Firestore category query, no index. Search indexes every renter category label (0.6) +
  its config keywords (0.35). Promo scope matches ANY category of a line
  (`PromoLine.categoryIds`). `onCategoryArrival` notifies each NEW renter category
  (`arrivedCategories`), never on migration writes (`categoriesMigratedAt` changed).
  Rules: `validProductCategories` — a valid `categories` is required on create AND
  update (all products migrated 2026-11-08; a doc without it can't be edited until the
  same write adds it). Admin form:
  `components/admin/CategoryPicker.tsx` (bubbles, "Main: … · Change" row, save blocked
  without one). Retired ids (fun, sports) stay readable via `categoryLabel()` in admin
  (requests, promo scope "(retired)", slides — a slide linking one shows no renter link).
  **Migration:** `cd functions && npm run migrate:categories` (dry run: plan +
  pre-fills the gitignored `scripts/category-choices.json` — suggestions fun → games,
  sports → outdoor, `[]` = to decide) → review the file → `-- --run` (typed project id;
  optional `--delete-stale-watches`). Never decides a retired / unknown category itself.
- **Categories = Explore (2026-11-03).** There is no category page: every entry point
  (Home bubbles, product category chip, My Account stickers, Home slides, search
  suggestions, deep links) calls `openCategory(router, id)` (`lib/navigation.ts`) → the
  Explore tab with `?category={id}&t={token}`; Explore re-applies it on focus whenever the
  token changes (category selected, search / quick chips / period cleared, sort reset,
  list back to the top). Tabs use `backBehavior="history"` (Android back → the previous
  tab, e.g. Home). A selected category replaces the rotating line by its own line +
  "· n items" (`EXPLORE_COPY.categoryLines`); an EMPTY category shows its title
  (`categoryEmptyTitles`), "We're adding {category} gear soon…", carbon "Notify me when
  items arrive" → `categoryWatches/{uid}_{category}` (`lib/categoryWatch.ts`, real accounts
  only) and "Ask for an item". `onCategoryArrival` (`functions/src/watches.ts`, products
  trigger) notifies watchers when a product BECOMES renter-visible in that category —
  in-app (→ `/explore?category=`) + `categoryArrivalEmail` (respects reminders) — then
  deletes the watch. `app/category/[id].tsx` is only a `<Redirect>` for old links
  (`openAppRoute` maps legacy `/category/x` routes too). Counts use `plural()`.

- **Product detail (validated mockup, 2026-10-27).** `app/product/[id].tsx` assembles
  `components/product/*` — copy in `constants/productCopy.ts`. Gallery on carbonLight
  (share via RN `Share`, heart, admin Edit) scrolls away → `ProductStickyBar` overlay.
  `AvailabilityCard` = real occupancy (`fetchOccupancy`, full-day rule; the manual
  `available` flag only forces "Not available right now"), 7-day strip, calendar sheet →
  `openQuickAdd(product, { range })`. Signal "★ · n reviews · ↻ n rentals · n this month"
  (rating from the first review HERE, unlike the cards). Tier cells (K format, 1–2 d
  carbon, cheapest light amber), full week = 7 × `getEffectiveRate(7)`. How it works:
  the renter's ACTUAL deposit = `depositForLine(deposit, rate, depositPercentFor(type, tier), 1)`
  (same as booking), resident hint (`useResidentPromo`), weekend points
  (`loyaltyPointsFor`), pick-up street from `config/shop`. Reviews: 1 read (latest) +
  `/reviews/[productId]` (paged, NOT under app/product/[id]/). Pairs well with: same
  published collections, then category, cached products. Question → `/chat?about=…`.
  Bottom bar: bag → quick add (no dateless add), Rent it → booking/new. The user doc is
  read once through `useMyLoyalty().profile` (type, tier, BtoB fields). Per-product
  `cardBg` is gone everywhere (optional legacy field only).

- **Booking flow (validated mockups, 2026-10-28).** Copy in `constants/bookingCopy.ts`,
  blocks in `components/booking/` (`BookingBlocks`: product card, When? card + "Keep it n
  days and save x%" hint (next cheaper tier within 2 extra days), quantity row, Your total
  card, deposit explainer, cancellation line, note, terms, business-document card, bottom
  bar; `BookingSheets`: dates + slot sheets). "Your booking" (`app/booking/new.tsx`) is
  ONE screen — `booking/summary.tsx` only redirects old links. The bag checkout uses the
  same blocks and the same "Confirm booking". Confirm order (both): business document →
  ID step → phone → `createBooking` (server checks unchanged). **Deposit = PER UNIT:**
  `depositForLine()` (`shared/pricing.ts`, used by `priceLine`, the booking screen, the
  bag and the bag checkout) = `toLak(deposit × depositPercentFor / 100)` (rounded UP once) per
  unit, then × quantity. `createReservations` freezes `deposit` (the LINE total — what
  handover, settlement, receipts and emails all read) + `depositPerUnit` (display:
  "2 × 500,000 LAK" on the booking total, admin detail and handover checklist). Older
  reservations keep their frozen values (no backfill). Deposit explainer wording is aligned with
  Terms §7/§9 and the settlement code ("may be charged", lost / beyond repair = full
  replacement value, difference due, team can reduce or waive) — keep it that way.
  Confirmation (shared): rental = frozen `total` (AFTER coupon), order `displayOrderId`,
  Add to calendar = `lib/bookingCalendar.ts` on `functions/src/shared/calendar.ts` (the
  ONE source of the booking calendar events, also used by the email; .ics via the share
  sheet, Google link fallback), What to bring (ID line only while `firstRentalIdCheck`).
  "Free cancellation up to 48h" is gone; the 48h tier texts left in the cancel screens
  only show when a reservation carries an advance (never today).
  Confirmation with several items: the carbon card shows the EARLIEST pick-up + "{n}
  pick-ups" (or "{n} returns") and "See each item below"; item cards keep their own
  dates (two lines, also in the bag checkout product cards).
- **Bag (validated mockup, 2026-10-29)** — `app/bag.tsx`, copy in `constants/bagCopy.ts`.
  Header "Your bag" + items chip; "Same dates for everything" toggle (≥ 2 items; starts ON
  when every item already shares the same dates; ON → copies the first dated item's
  dates/times to all, and any Edit applies to all; OFF writes nothing — state is local,
  no Firestore field). Item cards: thumbnail (category icon when no photo) → product,
  two-line dates + Edit (`DateRangePicker` rules), inline `ConfirmBox` remove, round − / +
  (max = units free on its dates), rental amount; ONE dark-amber signal line: tier lock →
  date conflict ("change them" opens the picker) → no price → "Only 1 left on these
  dates." (exactly 1 unit free). "+ Add more items" → `/explore?from=&to=` (ms) when every
  item shares the same dates/times, else `/explore`. Explore: removable "Free {dates}"
  chip, products free for the whole window (`computeAvailableUnits`, Free-this-weekend
  rule); "+" → `openQuickAdd(product, { window })` = those exact times. Your total =
  rental (to pay at pick-up) + refundable deposit on its own line — NEVER summed with the
  rental. Bottom bar "Continue" → `/bag/checkout`. The toggle is a discreet 12px line
  under the header (compact switch); dates compare to the MINUTE and the toggle
  re-derives on focus. `BookingBottomBar` is absolutely positioned: every screen using it
  (bag, booking, bag checkout) passes `onHeight` and pads its scroll content with
  `bookingBarSpace(height, bottom)` (bar height + 24) so nothing hides behind it.

- **Rental agreement signed at pick-up (2026-10-29).** Model + document wording:
  `functions/src/shared/rentalAgreement.ts` (`AGREEMENT_TEMPLATE_VERSION` — bump it when the
  wording/layout changes, `AGREEMENT_COPY`, key rules = Terms §9 without the grace period,
  `depositPerUnitOf`), effective date `functions/src/shared/legal.ts` (re-exported by
  `lib/legalContent.ts`). App: `lib/rentalAgreement.ts` (data, HTML in the receipt PDF
  style + the FULL current Terms annexed via `markdownToHtml(TERMS_MARKDOWN)`, PDF upload,
  paper fallback, blank print, open), `components/SignaturePad.tsx` (react-native-svg +
  PanResponder, no dependency; vector SVG in the PDF), `components/admin/AgreementSection.tsx`
  (BLOCKING section + full-screen signing view), `AgreementAdminCard`, screen strings in
  `constants/agreementCopy.ts`. ONE agreement per handover SESSION (single checklist = that
  item; chain summary = every item), id `{orderId}-{base36 time}`; "Sign again" creates a
  new one and the server marks the old one `supersededBy`. Order: ID check recorded
  (`useIdCheck.perform`, now once per screen) → agreement → handover write. Server:
  `finalizeRentalAgreement` (`functions/src/agreements.ts`) checks the PDF
  (`rentalAgreements/{id}/agreement.pdf` or `paper-agreement.pdf`, application/pdf,
  < 15 MB) and that every reservation is pre-pick-up / same renter / same order, stamps
  `signedAt` (server) + `pdfSha256`, writes `rentalAgreements/{id}` (renter + admin read,
  server write) + `internal/audit` (staff name, admin only), sets
  `agreementId`/`agreementSignedAt`/`agreementMethod` on the reservations, emails the PDF
  as an ATTACHMENT (`rentalAgreementEmail`, never a Storage link). Storage
  `rentalAgreements/{id}/` = admin create once, renter/admin read, never deleted — business
  record, outside the ID-document retention. Renter: "Agreement" button in Receipts &
  reports (`RentalDocCard`); admin: detail card (status, recorded by, email, Open PDF,
  Print agreement). The agreement never contains the ID photo or a staff name.
  Content (template .2): per item "Rental · {days} days × {rate} LAK" + subtotal, a separate
  "Coupon −x" line and "Rental after coupon" when one applies, deposit "n × unit" + the
  deposit RECEIVED in the handover currency ("140 USD (≈ … LAK)", chain = the same
  proration as the submit), condition = "{n} photos on file" + only the elements not rated
  good (element · rating · note) or "All checked: good condition"; totals "Rental paid at
  pick-up: {amount} LAK · {method}". The payment method is a REQUIRED staff choice on the
  handover (single checklist + order summary, `<PaymentMethodChips>`,
  `RENTAL_PAYMENT_METHODS` Cash LAK / Cash USD / Cash THB / Bank transfer / QR), stored as
  `handoverChecklist.rentalPaymentMethod`. LANCHAI block = address lines only; the accept
  sentence + signature + date never split across pages; footer "Order LNC-… · Page x / y"
  via CSS `@page` margin boxes (Android WebView; iOS prints without it). Rental document
  buttons (`RentalDocCard`) are text only, 4 equal, 12px.

- **Promo codes (2026-10-29)** — separate from loyalty coupons, ONE discount per booking
  (coupon OR promo; `createReservations` refuses both: `one-discount`). Rule:
  `functions/src/shared/promo.ts` (`promoStatus`, `evaluatePromo`: active, Vientiane days
  `validFrom/To` "YYYY-MM-DD" via `vteIsoDay`, business accounts only if
  `businessAllowed`, first rental only = no booking except cancelled ones
  (`NOT_FIRST_RENTAL_STATUSES`), per-renter + total limits, scope categories/products,
  minimum on the in-scope rental; percent or fixed LAK, spread on in-scope lines only,
  never a free line). `promoCodes/{CODE}` (doc id = code) admin-only;
  `usedCount`/`discountGivenLak` + `uses/{uid}` server-only (rules); delete only while
  unused, else deactivate. Renters check a code through `validatePromoCode`
  (`functions/src/promo.ts`, 10 FAILED tries / hour / account in `promoAttempts/{uid}` —
  re-checks of a valid code don't count); `createReservations` re-validates it in its
  transaction (`readPromo`), computes the discount itself and increments the counters
  atomically; reservations carry `promoApplied {code, type, value, discountAmount}`.
  `restoreCancelledPromo` gives the use back when every carrying line is cancelled by the
  renter or an admin (not `admin_release`, never a no-show). App: `lib/promoCodes.ts`
  (admin CRUD, `checkPromoCode`, `usePromoCode` — re-checks 600 ms after dates /
  quantity / bag change), `TotalCard` promo field + radio-like discount rows (better one
  preselected on apply), admin `app/admin/promo-codes.tsx` + `promo-code-form.tsx?code=`
  (flat), copy `constants/promoCopy.ts`. Every display of a discount goes through the
  shared `discountOf` / `orderDiscountOf` ("Loyalty coupon (10%)" / "Promo CODE"):
  confirmation, rental + admin detail, receipt summary (screen/PDF/email), booking
  email, agreement. Loyalty points stay on the pre-discount subtotal.
  - **Wallet (2026-10-30).** `promoGrants/{CODE}_{uid}` (top-level — equality queries
    `uid ==` / `code ==` / `used ==`, no collectionGroup), server-written only, renter
    reads own: `{code, uid, source admin|saved|referral, valueText, conditions (display
    copy — renters never read promoCodes), expiresAt (min of the personal date and the
    code's validTo), used/usedAt/usedOrderId, override {type,value} (frozen % of the
    referral welcome), reminderSentAt}`. `personal` codes "don't exist" without a grant;
    `evaluatePromo` applies the grant (used / expiry / override). Callables (all in
    `functions/src/promo.ts`): `evaluateMyCodes` (the renter's own codes for the booking
    being prepared, not rate-limited), `savePromoCode` ("Save to my codes" / "Add a code",
    failed tries counted), `adminGrantPromo` (promo form "Give to renters" +
    `<GiveCodeBox>` in `RenterNameBlock`), `adminRevokeGrant` (unused only). Grant →
    in-app notification + `promoGrantedEmail`; `promoWalletDaily` (10:00 Vientiane)
    reminds once 3 days before expiry (`promoExpiringEmail`) — both emails respect
    `emailRemindersOptOut` (`sendAccountEmail(..., { respectOptOut: true })`).
    `createReservations` marks the grant used when the renter has no use left;
    `restoreCancelledPromo` gives it back. App: Loyalty → `<YourCodes>`; "Your total" is
    built by `lib/discountChoice.ts` (`useDiscountChoice`: coupons + applicable wallet
    codes + typed code as radio rows, best preselected until the renter picks, "n of your
    codes don't apply…", "Save to my codes"; the chosen row carries the amount — no
    extra discount line).
  - **Referral "Give X%, get N points".** `applyInviteCode` grants the system personal
    code `REFERRALWELCOME` (created by `ensureReferralWelcomeCode`, read-only in the admin
    form) with the % FROZEN on the grant (`config/loyalty.referralWelcomePercent`, default
    10) for `referralWelcomeValidityDays` (default 30) and sets `referrals.welcomeGrant`;
    `creditReferralIfAny` then credits the REFERRER only (older referrals without
    `welcomeGrant` keep both-sides points). Copy everywhere: "they get X% off their first
    rental, you get N points" (`LOYALTY_COPY.referralSub`, Home card, share message,
    invite-code screen, FAQ — built from config).

- **Bookable packs (2026-11-11)** — a pack = a collection with `isPack: true`, `items:
  {productId, qty}[]` (2–10, `productIds` kept = the same products), `packDiscountPct`
  (0–30, default 5), optional photo (`imagePath`/`imageUrl`, Storage
  `collections/{id}/…`). NOT a product type: each item stays its own reservation line
  (stock, deposit, checklist, agreement, late / damage unchanged). ONE rule, pure:
  `functions/src/shared/packs.ts` (`packOf`, `isPackActive`, `packDiscount` — every pack
  item booked for the SAME pick-up + return with at least the pack qty; only the pack qty
  is discounted, extra units / other lines full price; `packCancelImpact`; `packLabel`;
  `PACK_ERROR_TEXT`) — tests `tests/unit/packs.test.ts`. The pack price applies to the
  RENTAL only, never the deposit.
  - **One discount per booking:** the pack is one more radio row in `useDiscountChoice`
    (`k:{packId}`, best preselected, the renter may switch to a coupon / code) — bag
    checkout only. `createReservations` takes `packId` (never with `couponId` /
    `promoCode` → `one-discount`), reads `collections/{packId}` in the transaction,
    `packDiscount` on SERVER prices, refuses `pack-invalid` (+ `packError`), writes
    `packApplied {packId, title, percent, discountAmount}` on the discounted lines.
    `discountOf` / `orderDiscountOf` label it "Pack {title} ({pct}%)" → confirmation,
    rental + admin detail, receipt (screen / PDF / email), booking email, agreement
    (template .4). Loyalty points stay on the pre-discount subtotal.
  - **Partial cancellation:** `removeBrokenPackDiscount` (`functions/src/packs.ts`, any
    cancellation of a line carrying `packApplied`) puts the OTHER lines of that pack still
    `pending_payment` / `confirmed` back to full price (`total = subtotal`,
    `packApplied.removedAt` + `removedReason`), idempotent; removed discounts no longer
    display. Before confirming, `<PackCancelNote>` (`components/packs/`, same
    `packCancelImpact`) shows "cancelling removes the pack price — your other n items:
    ~~before~~ → after LAK" — rental detail, `OrderSheet`, admin cancel ("this line").
  - **App:** `lib/collections.ts` (`toPack`, `isPackVisible` = active + EVERY item
    renter-visible, available, not tier-locked; `packMissingItems`), `lib/packs.ts`
    (`usePublishedPacks` — the cached `collections:published` read, `packOptions`,
    `packNearMisses`). Pack page = `app/collection/[id].tsx` → `<PackScreen>`: hero, items
    (× qty, LAK / day), total, struck total → pack price, deposit (plain sum), "Book this
    pack" (guest gate) → `DateRangePicker` in PACK mode (`packItems`: a day is unavailable —
    same style, not selectable — as soon as one item hasn't its full qty free, from each
    item's `fetchOccupancy` + `computeMonthAvailability`; a range can't span such a day —
    same rule in the single-product calendar; createReservations already refuses an
    overlap with no free unit, `slot-unavailable`) →
    each item's `freeForWindow` for the exact times → "Add pack to bag" (same dates +
    quantities) or "Add the n available items". Summary: struck total + "Pack price (−x%)"
    ONLY when every item is free; otherwise the available items' real total + their
    deposit and "No pack price: one item isn't free on these dates". Hero = content width
    (16px margins), 1.9:1, cover. Bag: best pack line in "Your total" (to pay reduced)
    + a hint for an almost-complete pack. Home "Packs" right above "Got plans?" (`CollectionTiles`
    photo tiles: pack photo, else its first item's, cover, title / subtitle / "{n} items ·
    {pack price} LAK/day" (= the pack page's "Pack price per day": 1-day rate × qty,
    shared `packPrice`) on a WHITE band —
    no gradient —, "−5%" chip; packs never in Got plans; hidden when none). Admin →
    Collections: Packs / Collections sections, "Pack · 5%", "Hidden: n item(s)…";
    collection form "This is a pack" (qty steppers, %, 16:9 photo). Copy:
    `constants/packCopy.ts`. Terms §16 "Packs" bullet (lawyer list).

- **Chat, Notifications, Liked (validated mockups, 2026-10-30).** Copy:
  `constants/chatCopy.ts`, `constants/notificationsCopy.ts`, `constants/likedCopy.ts`.
  - **Chat media:** videos get a poster frame at send time (`expo-video-thumbnails` →
    `videoThumbUrl`), photos are uploaded as 1600px JPEG with their content type; the
    bubble (`MediaTile`) never shows an empty dark block — older videos = light "Video ·
    Tap to play" card, a failed photo = "Photo can't load · Tap to retry".
  - **Renter chat:** `ChatMark` header + "Usually replies within a few hours · Open until
    … / Closed now" (shared `shopOpenState`), pinned `ContextCard` when opened with
    `?productId=` (product page) or `?rentalId=` (rental detail "Message us about this
    rental"); the first message carries `about {kind,id,name}` (staff see "About: …").
    Quick questions (`CHAT_COPY.quick` / `quickProduct` / `quickRental`) on an empty
    conversation or whenever a context card is shown, hidden once the renter sends a
    message in this session; "Read" under the last renter message. The context card is
    PINNED under the header (params re-read on every focus).
  - **Reliable send (2026-11):** `sendMessage` (`lib/chat.ts`) is ONE client transaction
    with a client-chosen id (`newClientMessageId()`, `extra.clientId`): it creates the
    conversation if missing (so the admin inbox always lists the thread) or bumps
    `unreadByBusiness` by exactly 1, and does nothing if that message id already exists —
    retries never duplicate. `initConversation` = one transaction (conversation + welcome
    message id `welcome`), retried on focus. The renter chat shows pending lines at once
    ("Sending…" → "Not sent · Retry", auto-retried on app foreground; in memory only);
    "I'm on my way" keeps one id per card. Offline = "Not sent" (transactions need the
    server).
  - **Both chats use `components/chat/ChatThread.tsx`** — an INVERTED FlatList (newest
    message first = at the bottom; the day-separated list reversed), so a thread always
    opens on the latest message without scroll-to-end timing. All messages are loaded
    (no pagination in `lib/chat.ts` yet). Admin: "About: … ›" opens the product / admin
    reservation; the renter name opens a sheet with `<RenterNameBlock>`.
  - **Server (`functions/src/chat.ts`, `onChatMessage`):** a renter message while closed
    → ONE auto-reply per closed period per conversation (`conversation.autoReplyKey` =
    next opening, shared `closedPeriod()`; text `config/shop.autoReplyText`, Shop
    settings, `{open time}`); a staff reply → in-app notification type `message` →
    `/chat`. Welcome + auto-replies (`senderId 'lanchai-business'`) notify nobody.
  - **Admin:** saved replies (`savedReplies/{id}`, admin-only; Admin → Saved replies;
    chips above the admin chat input insert the text).
  - **Notifications inbox:** chips All / Rentals / Codes / News; kind from stored
    type + icon (`code` → ticket, `clock` → booking, alert icons → alert, box / check →
    package, `message` → chat); swipe left deletes (broadcasts hidden on the device,
    AsyncStorage `notifications.hiddenBroadcasts`). Code notifications are type `code` →
    `/profile/loyalty?section=codes` (scrolls to Your codes). Broadcast deep links must
    match an app route (`APP_LINK_RE`, `app/admin/broadcast.tsx`).
  - **"Notify me when it's free"** — on the PRODUCT PAGE only (`AvailabilityCard`,
    when not free today; "We'll notify you · Cancel" once set; never on cards) →
    `availabilityWatches/{uid}_{productId}` (renter-written);
    `availabilityWatchJob` (hourly, `functions/src/watches.ts`) notifies when the first
    FULL free day (opening time → same time next day, booking rule, ≥ 2h away) exists in
    the next 30 days — in-app + email (respects `emailRemindersOptOut`) — then deletes the
    watch. Liked cards = Explore cards (signal line + "+"). "Recently viewed" rail = `recentViews/{uid}` (≤ 10, written by
    `recordProductView` on the product page).

- **My rentals tab (validated mockup, 2026-11-02)** — `app/(tabs)/reservations.tsx`, copy
  `constants/rentalsCopy.ts`, pure picks `lib/rentalsList.ts` (`tabOf`, `groupEntries`,
  `heroEntry`, Vientiane-day `daysUntil`, `daysLate`, `pastMoneyLine` via
  `deriveReceiptData` / `deriveSettlementOutcome`), cards `components/rentals/`. Tabs
  Upcoming · n / Active · n / Past (Returned / Cancelled / All, default Returned; no-show
  sits under Cancelled). ONE card per order (past orders split by outcome). Upcoming: the
  nearest pick-up as the carbon card (QR → lightbox, Directions = `mapsUrl`, Add to
  calendar = `addBookingToCalendar`) = the nearest FUTURE pick-up, ALWAYS first; a
  booking whose pick-up TIME has passed without hand-over (`isPickupPassed`) is never the
  hero nor "Today": within 48h (`MISSED_VISIBLE_MS`) it sits under the hero in ONE
  collapsible "{n} missed pick-ups" card (`<MissedPickupsCard>`, collapsed by default,
  each line "Your pick-up was … Message us if you still want it." + "Message us"); after
  48h (`isStaleMissed`) it moves to Past → Cancelled as "Pick-up missed · nothing
  charged" — renter DISPLAY only, the status is never changed (admin no-show flow
  unchanged); others with an "In n days" chip; money = "X LAK to
  pay at pick-up" until hand-over — "Paid" only in Past. Active: grey "Due back …" chip +
  "Extend" → `/chat?rentalId=…&ask=Can I extend it?` (`ask` PREFILLS the input, never
  sent); late = white card + dark-amber left border, carbon chip "n days late", "A late
  fee may apply — our team will confirm." (no amount, no grace wording), "I'm on my way"
  → chat message with `about` + `onMyWay: true` → `onChatMessage` notifies every admin
  (own ACTIVE rental only, once per 2h via `reservations.onMyWayNotifiedAt`). Past:
  "Rent again" + "Review · +N pts" (plain "Review" for excluded accounts) until reviewed
  (direct `getDoc` of `reviews/{productId}/reviews/{reservationId}`, session cache), then
  "★ You rated it n"; cancelled = muted, "nothing charged", no buttons. Multi-item card →
  `<OrderSheet>` (order QR, rows → `/rentals/{id}`, "Cancel order" with `ConfirmBox`; past
  items get the same `<PastItemActions>` / `<RatedLine>` as single cards, and the grouped
  past card shows "Tap to review or rent again" while an item is still unreviewed). Photos: stored `productImage`, else the product's first
  photo (shared `cached('products')`, plus a by-id `getProduct` for drafts / archived
  products that `getProducts` hides). `RentalThumb` tries `productImageCandidates` in order
  (the product's CURRENT photos first — a frozen `productImage` can point to a replaced /
  deleted file — then the frozen one), moving on `onError`; none left → `<CategoryBadge>`
  (neutral badge for a deleted product). Never a grey square. `productCategory` /
  `productImageCandidates` are display-only, never stored. Past cards show the payment /
  settlement line AND, once reviewed, "★ You rated it n" under it. Order labels are
  `displayOrderId()` (LNC-…) or nothing — never the raw Firestore id. No
  status chips ("Pending payment at pick-up", green "Confirmed") on renter cards.

- **Guest browsing (2026-11-02).** No login wall: when no one is signed in,
  `contexts/AuthContext.tsx` opens a Firebase **anonymous** session (`signInAnonymously`;
  needs the Anonymous provider enabled in the console — without it the app falls back to
  the old `/login` wall). `useAuth()` exposes `isGuest` (anonymous) and `hasAccount` (real
  email / Google account) — `user` is non-null for guests too, so "signed in" checks must
  use `hasAccount`. Auth state comes from `onIdTokenChanged` with primitive `uid` / `anon`
  state, so a guest linked to an account re-renders and restarts listeners; the tab
  navigator is keyed by uid + account/guest (remount on session change). Routing
  (`app/_layout.tsx`): onboarding once on first launch → Home as a guest; `ACCOUNT_ONLY`
  routes (booking, bag, chat, liked, notifications, rentals, review, claim, admin, profile
  except faq) send a guest to `/login`; product / category / collection / reviews / legal
  / FAQ deep links open directly. Rules: READS keep `isAuthed()` (guests pass); WRITES
  that need an account use `isAccount()` / `isAccountOwner()` (sign_in_provider !=
  'anonymous'): users, favorites, bag, requests, conversations + messages,
  availabilityWatches, reviews, claims, notifications create. `recentViews` stays open to
  guests. Callables take the uid from `accountUid(request)` (`functions/src/authGuard.ts`)
  → a guest is refused as unauthenticated (`requestPasswordReset` stays public). Guest
  Account tab = `<GuestAccount>`, My rentals = `<GuestRentals>`
  (`components/auth/GuestAccount.tsx`, copy `constants/authCopy.ts`). `useMyLoyalty`
  follows the session (excluded for guests).
  - **Guest gate** (`components/auth/GuestGate.tsx`, mounted in `app/_layout.tsx` around
    `QuickAddProvider`): `useRequireAccount()({ action, itemName?, run })` runs `run` for an
    account, else opens the sheet "Good taste. Now, who are you?" (lines per action in
    `AUTH_COPY.sheet` — rent / book / save / notify / chat / codes / other; invite reminder
    with `referralWelcomePercent`) and RESUMES `run` once there's an account and `/login`
    is closed (dropped if the guest leaves `/login` without signing in). Guarded: every
    "+" (`openQuickAdd`), every heart (`FavoriteButton` `itemName`, product gallery), Rent
    it, Notify me, Explore "Ask for an item"; account-only ROUTES (header bag / liked /
    bell, chat…) are guarded by the root layout (back + sheet + reopen the route after).
    Sign-up LINKS the guest session (`linkWithCredential(EmailAuthProvider…)`, same uid,
    then `getIdToken(true)`); `lib/authFlow.ts` `busy` keeps the layout from leaving
    `/login` before the profile is saved — the screen leaves itself (back, else Home).
    Sign-in to an existing account replaces the guest session (guest recent views are
    dropped). `addFavorite` / `removeFavorite` write to the CURRENT session uid (a resumed
    closure may carry the guest uid).

- **Auth screens + onboarding (validated mockups, 2026-11-02).** `app/login.tsx` = sign in
  (`AuthHeaderDecor`: wordmark, dotted bee flight + floating category bubbles, rotating
  line `AUTH_COPY.signIn.lines`; "Just looking? Browse first →" leaves as a guest) + 2-step
  sign-up (step 1 email / password / confirm with live "Passwords match", LINKS the guest
  session via `createEmailAccount`; step 2 names + `PhoneField` country picker
  (`constants/countryCodes.ts`, `toE164`) + collapsible invite code → `saveIndividualProfile`
  in `lib/authActions.ts`). `?mode=signup`, `?step=2`, `?invite=1`. An account without
  name + phone (`isProfileComplete`, `useAuth().profileComplete`) resumes at step 2 (sign-in,
  Google, or any guarded action). `ForgotPasswordSheet` replaces the old inline message.
  Business sign-up / sign-in (flag `businessAccounts`) = the old form, kept as
  `components/auth/LegacyAuthForm.tsx` ("Business account? Apply here"). Strings:
  `constants/authCopy.ts`. The sign-in decor uses the My Account trajectory style
  (`DASH`, `PATH_OPACITY`, 3% → 30% fade). ROUTING: once ready, the root layout never goes
  back to the splash (`everReady` — a businessLoading flip after linking used to unmount
  the Stack and drop step 2); any account with `profileComplete` false (not admin, not
  while `authFlow.busy`) is pushed to `/login?mode=signup&step=2` from anywhere; step 2's
  back arrow signs out (a guest again; next sign-in resumes at step 2).
  - **Google** (`lib/googleSignIn.ts`, `@react-native-google-signin/google-signin`): only in
    a dev / EAS build — `googleSignInAvailable()` = not Expo Go AND
    `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set; the module is required lazily. Links the guest
    session when the Google account is new, else `signInWithCredential`. No config plugin
    in app.json (Android autolinks); iOS will need it with `iosUrlScheme`.
  - **Sign in with Apple** (`lib/appleSignIn.ts`, `expo-apple-authentication` + `expo-crypto`
    nonce — raw to Firebase, SHA-256 to Apple): iOS BUILDS only (`appleSignInSupported()`:
    iOS and not Expo Go — Expo Go's token has the wrong audience), App Store rule 4.8.
    Apple's own button (WHITE_OUTLINE, radius 16, listed FIRST in `SocialButtons`); same
    flow as Google in `login.tsx` (`social()`: link the guest, else sign in; new account →
    step 2 with Apple's names — given only on the FIRST authorization). Entitlement via
    the plugin + `ios.usesAppleSignIn`. "or with email" divider only when a social button
    shows (`hasSocialButtons()`). Firebase Apple provider needs Team ID + Key ID + .p8 key.
  - **Account deletion / security by provider:** `delete-account.tsx` confirms with the
    password, or (no password provider) the Apple / Google sheet again
    (`reauthAndRevokeApple` also REVOKES the Apple token — rule 5.1.1(v), a failed revoke
    never blocks; `reauthWithGoogle`). `security.tsx` shows "No password to change" for
    Apple / Google-only accounts.
  - **Onboarding "living cards"** (validated mockup 2026-11-03; `app/onboarding.tsx`, ONCE
    PER DEVICE — `lib/onboarding.ts` device flag set on finish / skip AND as soon as any
    account is seen on the device; never reset on sign-out, sign-in, account switch or
    deletion; sign-out → guest → Home). Cream slides 1–2, carbon slide 3: LANCHAI + Skip,
    tilted white-framed photo cards floating slowly (`components/onboarding/Parts.tsx`
    `PhotoCard`), stickers popping in staggered (`Sticker`, 0 → 1.1 → 1), titles with
    [bracketed] words highlighted (`HighlightTitle`: amber band −1.5° on cream, amber text
    on carbon), hexagon pagination (`HexDots`), round carbon next button; slide 2 = 3
    cards on the My Account-style dotted trajectory with the amber hexagon travelling along
    it (`SlideArt.tsx`); slide 1 price chip = lowest `getMinPrice` of the published
    catalogue in LAK (`useLowestDailyPriceLak`, hidden without a rate). Reduce motion: no
    float / travelling hexagon, stickers static. Content: `config/onboarding` **version 2**
    {slides: [{title, sub, stickers{…}, photos[{url, path}]}]} (v1 ignored), defaults in
    `constants/onboardingCopy.ts`; Admin → Onboarding (`app/admin/onboarding.tsx`): photo
    slots 2 / 3 / 1 (crop 4:5, ~1080 px JPEG 0.7, Storage `onboarding/s{n}p{m}/…`), title,
    sub-line, sticker texts. Bundled Unsplash placeholders `assets/images/onboarding/`
    (CREDITS.md).
    Each page clips its content (`overflow: 'hidden'`) — entering / parallax-offset cards
    never show on a neighbouring slide; the pager has no scroll indicators and
    `overScrollMode="never"`. Each art computes its group's bounding box (cards + stickers)
    from the card width, takes the biggest width that fits the height (within the width
    rule) and is CENTRED in the visual area. FIXED proportions (app/onboarding.tsx):
    header (Home bee logo — `lanchai-mark-onb(-light).png`, cropped transparent copies of
    lanchai-logo.png — + LANCHAI, Skip) · visual area 16% → 58% of the height · title at
    ~58% (from fixed reserves, never moves) · text placed PER SLIDE so the gaps visual
    group bottom (`artGroupBottom`) → title and sub-line → that slide's bottom bar are
    EQUAL (~66–67% on slides 1–2); text block + bar measured ONCE, text hidden until then
    (no jump); slide 1 always reserves the price chip. Small screens: ≥ 32 / 24 px, the
    visual area shrinks first. Worklets: no nested functions (Reanimated turns them into objects — inline
    the maths); easings only inside `withTiming`. Slide 1 chips are placed from the ROTATED bounding
    boxes (`rotatedHalf`): price under the speaker card (right-aligned), amber chip under
    the tent card (left-aligned, lower) — ≥ 10 px clear. Every chip is text 13, padding 7 × 12; slide 1's amber
    chip sits fully below the price chip (8 px + bob / pop room). The visual area ends
    `TITLE_GAP` (40 px) above the title; groups shrink to fit. Stickers / sparkles wait
    `ENTRY_MS` after a slide becomes active (`useEntryGate` for slide 2) and are never
    shown on an inactive slide. Drawing order = `LAYER` (`Parts.tsx`): cards
    (elevation 3, focused 8) < hexagon 12 < stickers / sparkles 20 — Android orders by
    elevation, so stickers always carry it; the spotlight only reorders cards. Slide 2 = step-by-step story: three LARGE cards (≤ 29% of the screen width, gap ~2.5%,
    narrower if the worst case — focused 1.06 × ±7° tilt + the numbered circle — would
    come closer than 16 px to a screen edge), the group centred between the header and the
    title (`shiftY`, title unchanged):
    Book −7° / Pick up +2° (30% of a card lower) / Bring back +7°; NO trajectory or
    hexagon; spotlight loop 6 s whose cross-fades always sum to 1 (`FOCUS` — exactly one
    card fully lit: 1.06 in front, others 0.96 at 55%); captions at ONE centred spot under
    Pick up (`CAPTION` windows — one at a time). Reduce motion: no loop, only the QR
    caption.
    Highlight = ONE band per line the
    phrase occupies (`onTextLayout` + hidden single-line measurements, no per-word marks).
    Life (Reanimated, transforms / opacity only, running only while the slide is visible
    AND the app is in the foreground AND reduce motion is off — `useRunning`): sticker
    cycles (pop in → bob ±3 px → pop out → wait, staggered), heartbeat, price count-up on
    each activation (`CountUpText` with a new id), cards slide in from their side + 18%
    parallax while swiping, slide 2 cards lift when the hexagon passes, slide 3 sparkles,
    active pagination hexagon springs. Status bar set imperatively per slide
    (`setStatusBarStyle`: dark on 1–2, light on 3).
  - **Guest cleanup** (`functions/src/guestCleanup.ts`, `guestCleanupDaily` 04:30
    Vientiane): Admin SDK `listUsers`; deletes ONLY users with no provider, email or phone
    (anonymous) whose last activity (creation / sign-in / token refresh) is > 30 days old,
    plus their `recentViews` doc. Never touches an account with a provider.
  - Verify-email / "Email verified!" banners: `components/auth/AccountBanners.tsx` — state
    in the tabs layout provider, rendered INLINE under each tab's header (never an overlay
    on the app header).

- **Item requests — "Ask for an item" (2026-11-04).** `requests/{id}` {text, contact,
  category | null, renterId, renterName, status new|ordered|declined|added, createdAt
  (server time), statusAt/By, productId/productName (added), renterNotified.{status}}.
  Renter: Explore request sheet (`submitItemRequest`, `lib/itemRequests.ts`; optional
  category chips prefilled with the browsed category; visible error, never a silent
  "sent"). Rule: create as yourself, status 'new', `createdAt == request.time`; read /
  update admin only. Admin → Item requests (`app/admin/requests.tsx`, chips by status,
  newest first, dashboard badge = new): Ordered / Added… (product picker) / Decline
  (ConfirmBox), "Message the renter". Functions `functions/src/itemRequests.ts`:
  `onItemRequestCreated` → in-app alert to every admin (→ /admin/requests);
  `onItemRequestUpdated` → ONE in-app message to the renter per status (transaction claim
  on `renterNotified.{status}`; copy `itemRequestRenterMessage` in
  `shared/itemRequests.ts`), "added" → /product/{id} + `itemAddedEmail` (respects
  reminders opt-out, test mode). Legacy requests (no renterId) are shown as "Unknown
  renter" and never notified.
- **Booking idempotency + bag safety (2026-11-03).** Every Confirm sends a `requestId`
  (`hooks/useCheckoutRequestId`: stable while the order is unchanged, new when it changes).
  `createReservations` records `bookingRequests/{uid}_{requestId}` (server-only, no client
  rule) IN the transaction and returns the existing order on a repeat (`replayed: true`);
  `createBooking` retries ONCE automatically on a transport error (timeout / unavailable).
  Bag checkout books only valid lines (dated, future ≥ 2h, priced, not locked) and removes
  ONLY those (`removeBagItems`) — the rest stays in the bag with "n items aren't included…";
  the bag flags past dates ("These dates have passed — change them") and never counts them
  as ready.

- **Builds (EAS, 2026-11-04).** `eas.json`: `development` (dev client APK), `preview`
  (internal APK, sideload), `production` (AAB → Google Play **internal testing**, the beta
  channel; `submit.production.android.track = internal`) — iOS: the same profiles build
  for devices (development / preview = ad hoc, production → TestFlight), bundle id
  `com.lanchai.app`, iPhone only (`supportsTablet: false`), `usesNonExemptEncryption:
  false`, light interface only (`userInterfaceStyle: light` — the splash has NO `dark`
  block: it would force `UIUserInterfaceStyle = Automatic`). iOS permission strings
  (NSCamera / NSPhotoLibrary / NSMicrophone…) are written by several plugins — keep the
  texts IDENTICAL in expo-camera, expo-image-picker and expo-media-library (the last mod
  wins; check with `npx expo config --type introspect`). Each profile maps to an EAS
  environment (development / preview / production) holding the `EXPO_PUBLIC_*` variables —
  `.env.local` is local only (gitignored, never uploaded). `EXPO_PUBLIC_APP_ENV` = development
  | beta (set in `eas.json`; Sentry environment). versionCode = EAS remote auto-increment.
  **Permissions:** CAMERA, RECORD_AUDIO (+ legacy storage ≤ Android 12). `READ_MEDIA_*` are
  BLOCKED (Play photo / video policy): saving media uses
  `MediaLibrary.requestPermissionsAsync(true)` (write-only), picking uses the system picker.
  Never add a READ_MEDIA permission without a Play declaration.

- **Pre-launch reset (2026-11-30) — built, NOT run (replaces the pre-beta cleanup script).**
  One-time owner script: logic `functions/scripts/prelaunchReset.ts` (`planReset` reads only,
  `runReset` applies, `lockAndRun`, `blockers`, `choicesTemplate`, `describeReset` — never a
  renter's name / email / phone) + CLI `functions/scripts/prelaunch-reset.ts`.
  `cd functions && npm run reset:prelaunch` = DRY RUN: DELETE / KEEP counts per collection,
  subcollection and Storage folder, "looks like test" flags, blockers; writes
  `scripts/reset-choices.json` (gitignored: `keepAdmins` (uids; missing = every admin — an
  admin NOT listed is deleted like a renter: `admins/{uid}`, users doc, Auth, Storage files;
  BLOCKS when empty or without an ACTIVE OWNER), `keepAccounts` (emails / uids) + `keep: true|false`
  per product, collection / pack, home slide, promo code — suggestions from STRONG flags).
  `-- --run --backup-done=gs://lanchai-app-backups/firestore-YYYY-MM-DD` (finished export
  < 24 h, then type the project id; TTY only, no emulator vars). `-- --unlock` after a killed run.
  **Backup first:** `gcloud storage buckets create gs://lanchai-app-backups
  --location=asia-southeast1` (once) · `gcloud firestore export
  gs://lanchai-app-backups/firestore-YYYY-MM-DD` · `gcloud storage cp -r
  "gs://lanchai-app.firebasestorage.app/*" gs://lanchai-app-backups/storage-YYYY-MM-DD/` ·
  `firebase auth:export ~/lanchai-backups/auth-YYYY-MM-DD.json` (password hashes — local,
  private). Restore: `gcloud firestore import …`, `gcloud storage cp -r` back, `firebase
  auth:import`.
  DELETES `DELETE_COLLECTIONS` (all activity + renter data, incl. jobHealth), `config/emailHealth`,
  every Auth user / users doc except kept admins + allow-list (kept ones reduced to
  `PROFILE_FIELDS`, subcollections emptied), `DELETE_STORAGE` + non-kept profile photos, and
  the catalogue docs marked `keep: false` (+ their `products/`, `collections/`, `homeSlides/`
  folders). KEEPS config/*, admins, savedReplies, onboarding photos, kept products (stock
  counters 0, `averageRating` / `rentalsByMonth` removed, `stockAdjustments` cleared), kept
  promo codes (use counters 0, `uses/` emptied), `REFERRALWELCOME` (system) always. BLOCKS on
  an unclassified Firestore collection / Storage folder, an undecided item, an unknown
  allow-list account, a KEPT collection / pack / slide / promo scope pointing to a DELETED
  product / collection, or a leftover lock. Order numbers have no counter. Auth goes LAST
  (repeatable run); the run ends with the inventory again (`leftToDelete` = 0).
  **Nothing goes out during a run — `config/resetLock`** (`functions/src/resetLock.ts`:
  `{active, expiresAtMs (2 h, extended per step), previousEmailLive}`, cached 10 s per
  instance): EVERY Firestore trigger starts with `if (await resetInProgress()) return;`,
  `trackJob` skips scheduled jobs (no jobHealth write), `sendEmail` returns `'paused'` (security
  and owner alerts included). `lockAndRun` also forces email test mode and restores the
  previous value + removes the lock in a `finally` (Ctrl+C stops after the current step).
  `tests/unit/resetLock.test.ts` fails when a trigger lacks the guard — a NEW trigger must
  start with it. Callables are not paused: don't use the app during the reset. Tested on the
  emulators (`functions/test/prelaunchReset.test.ts`). When adding a NEW collection or Storage
  folder, classify it in `prelaunchReset.ts` (else the dry run flags it as unclassified).
- **`usageExamples` removed (2026-11-30).** No longer on the product page, the admin form,
  the search index, the `Product` type or the import; old docs may still carry the field — it
  is simply never read or written (the form uses `updateDoc`, so it isn't deleted either).
- **LAK rounding + rental cap (2026-11-30) — `functions/src/shared/pricing.ts`.**
  `toLak()` = USD × rate rounded UP to `LAK_ROUND_STEP` (5,000) — daily rates, deposits
  (the renter's share converted then rounded ONCE), the cap, every display (`formatLak`), so
  the screen, the server, the agreement and the receipts always match (they read the frozen
  LAK figures). Damage suggestions from the replacement value use it too; the late fee keeps
  its own 1,000 LAK rule (Terms §9). Rental cap: `rentalForLine()` = THE line rental for
  createReservations (`priceLine`) AND every preview (product page week price, quick add,
  booking, bag, bag checkout, packs): rate × days × qty, capped at `rentalCapPctOf(config/
  pricing)` % (default `DEFAULT_RENTAL_CAP_PCT` 60, Shop settings → Money → Rental cap) of
  `retailPrice` × qty (no value = no cap), before discounts. A capped line freezes
  `rentalCapped: true` + `rentalCapPct`; `rentalCapNote()` ("Capped at 60% of the item's
  value") shows under it in the app, the booking email and the agreement (template .7).
  App hook: `useRentalCapPct()` (`lib/exchangeRate.ts`, the default while loading).
- **Price floors + "a longer rental never costs less" (2026-11-30) — `functions/src/shared/pricing.ts`.**
  `MIN_PRICE_PER_DAY_USD` = 2 for the 1–2 day tier, `MIN_PRICE_LONG_TIERS_USD` = 1 for the
  longer tiers (`minFor(field)`); `tierUsd(product, field)` = a tier as DISPLAYED and
  CHARGED (raised to its floor; stored prices are never changed). `getEffectiveRate()` /
  `getMinPrice()` use it (the floor of the tier actually used, even when an empty tier falls
  back to a shorter one). Every display of a tier goes through `tierUsd` (product page cells,
  Home budget / weekend, admin list). `tierProblems()` = the admin form rule (each filled tier
  ≥ its floor and ≤ the shorter filled tiers; 1–2 days required). `raiseToMinimum()` = the
  catalogue import ("raised to minimum" in import-review.csv). **Monotonic guard** in
  `rentalForLine()` (daily): the total for N days is at least the total at each previous tier's
  last day (`TIER_BOUNDARY_DAYS` 2, 6, 13, 29 — LAK-rounded rates), × quantity, BEFORE the 60%
  cap (which still wins); `floorApplied` flags it. `boundaryTotalsUsd()` = the admin form
  preview "Totals at tier boundaries" (2→3, 6→7, 13→14, 29→30 days, USD).
- **Weekly products (books, 2026-11-30).** `products.rentalMode: 'weekly'` (absent = daily) +
  `pricePerWeek` (USD; the daily tiers are kept but ignored). Booked in WHOLE WEEKS only
  (`isWholeWeeks(billableDays)` — 7, 14, 21…): `rentalForLine` returns null otherwise,
  `createReservations` refuses `whole-weeks`. Price = `weekUsd()` (≥ `minPricePerWeekOf(config/
  pricing)` — `minPricePerWeekUsd`, default `DEFAULT_MIN_PRICE_PER_WEEK_USD` 1, Shop settings →
  Money → Weekly minimum; app hook `useMinPricePerWeek()`, read once per session) rounded up ×
  weeks × qty, then the cap. Frozen: `rentalMode: 'weekly'`, `pricePerWeek` (LAK),
  `durationWeeks`, and `pricePerDay` = week ÷ 7 rounded up = the late-fee base (Terms §9
  unchanged). Displays: `displayPrice()` ("X / day" or "X / week": cards, sticky bar, quick
  add, admin list), product page = one "1 week" cell ("Rented by the week"), totals
  `weekLine` "2 weeks × X LAK" (booking, checkout, email, agreement template .8);
  `dailyEquivalentUsd()` (week ÷ 7) for price sorts and "Under X a day". Calendars
  (`DateRangeCalendar` / `DateRangePicker` / `DatesSheet` `weekly` prop): the return day must be
  1, 2, 3… weeks after the start (other days faded; tapping one restarts); a return TIME after
  the pick-up time on the last day = not whole weeks → inline error, confirm disabled. Quick
  add: "1 week" shortcut instead of weekend / tomorrow. Explore: "Available now" checks 7 days
  for weekly products (`oneWeekFrom`), "Free this weekend" (chip + Home) excludes them, the
  bag's "Free {dates}" only when those dates are whole weeks. Bag: "Rented by the week —
  change the dates" signal, excluded from checkout. **Packs**: a pack with ANY weekly item is
  booked in whole weeks and priced per week (pack page + Home tile on 7 days, "Weekly pack"
  chip in Admin → Collections); `packDiscount` unchanged. Existing reservations are frozen —
  untouched; old docs without `rentalMode` read as daily.
- **Catalogue import (2026-11-30) — built, NOT run.** One-time owner script: logic
  `functions/scripts/catalogueImport.ts`, renter copy `functions/scripts/catalogueCopy.ts`
  (name / shortDesc / description / perfectFor / keyFeatures / goodToKnow / keywords written by hand per product, keyed
  by the sorted LOC ids joined with "+"; optional `whatsIncluded` when the sheet can't be
  split), CLI `functions/scripts/import-catalogue.ts`. Source = the owner's `catalogue/`
  folder (GITIGNORED — sheets, photos, xlsx, review CSV never committed): "PRODUCT TECHNICAL
  … _ LOC-…docx" sheets (mammoth; deduplicated by file name — bundle sheets are copied in
  several folders), "PHOTOS APP" PNGs per LOC folder (deduplicated by SHA-256, plain name
  before "(1)"…), xlsx `PARC_LOCATION` (exceljs; columns found by header). Imports ONLY
  sheets with ≥ 1 photo; skipped items listed with their reason. `cd functions && npm run
  import:catalogue` = dry run + `catalogue/import-review.csv`; `-- --run` = type the
  project id. Money in USD exactly as the xlsx (to the cent): 5 BtoC tiers, `deposit` =
  TOURIST 100 % column (residents pay `depositPercentFor` of it in the app —
  `config/loyalty.depositPercentByType`), `retailPrice` = replacement value; bundles
  (one sheet, several LOC ids) = ONE product, sums of their items, `locIds` = all ids.
  `whatsIncluded` = "{qty} × {item}" (the pick-up checklist format). Doc id from the LOC ids
  (`loc-too-001`, `loc-hom-003-out-001-out-002`) + `locIds` / `importKey`: created as
  `status: 'draft'` (never published by the script). An EXISTING product is NEVER
  overwritten (the admin may have edited anything — name, prices, photos, status, stock):
  a re-run only fills `FILL_IF_EMPTY` (`perfectFor`, `keyFeatures` from catalogueCopy.ts —
  3–4 occasions / 3–4 selling points, icons = the admin form's `ICON_PRESET`, checked by
  `FEATURE_ICONS` in the unit test) while they are still empty. Photos: 4:5 centre crop, ≤ 1280 × 1600 JPEG q70 +
  600 px thumbs (`products/{id}/import-{n}.jpg` / `_thumb.jpg`, token download URLs like
  the app). Run it AFTER the pre-launch reset. Tests: `tests/unit/catalogueImport.test.ts`,
  `functions/test/catalogueImport.test.ts` (generated mini catalogue).
- **Accessibility (2026-11-05).** Every icon-only button has `accessibilityRole="button"` +
  an `accessibilityLabel` ("Back", "Close", "Remove photo", "Clear date", "Previous month",
  dynamic ones like "Save to liked" / "4 stars") and a ≥ 44 pt tap area (size or
  `hitSlop`). Text contrast ≥ 4.5:1: readable grey = `carbonMuted` (#6B6B6B);
  `carbonFaint` (#B8B6B0) is DECORATIVE / disabled only on light backgrounds (fine as text
  on carbon cards, 8.3:1); placeholders = `SHADES.carbonPlaceholder` (#77756F); amber
  TEXT on light = `amberText` (#95600D), never #F4B400; small green status text =
  `COLORS.success` (#267A4C).
- **iOS conventions (2026-11-05).**
  - **Photos / camera:** NEVER request photo-library permission before
    `launchImageLibraryAsync` (the system picker needs none on iOS 11+ / Android 13+;
    asking showed a needless "all photos" prompt and a refusal blocked a working picker).
    Camera = `askCamera()` (`lib/mediaPermissions.ts`); `<CameraOffHint>` ("Camera access is
    off · Open settings", inline — never a second modal) in the ID, residency and claim
    pickers.
  - **Keyboard:** form screens use `<KeyboardScreen>` (`components/KeyboardScreen.tsx`,
    'padding' on iOS, plain View on Android) or the same KeyboardAvoidingView pattern.
    iOS numeric keyboards have no return key → `components/AppText.tsx` gives every
    `number-pad` / `phone-pad` / `decimal-pad` / `numeric` field the shared "Done" bar
    (`DONE_BAR_ID`, `<KeyboardDoneBar>` mounted once in `app/_layout.tsx`).
  - **Shadows:** `elevation` is Android-only — pair it with `shadowColor/Opacity/Radius/
    Offset` (and `zIndex` for stacking).
  - **Modals:** iOS shows ONE RN Modal at a time — a sheet opened from a sheet must be
    rendered INSIDE it (Quick add → SlotSheet). Navigating away from a closing modal waits
    for `onDismiss` on iOS (GuestGate `go()`).
  - **Swipe back:** off where it would skip a screen's own back logic
    (`gestureEnabled: false` on sign-up step 2).
- **EAS Update — over-the-air JS (2026-11-05).** `expo-updates`; app.json `updates`
  (`checkAutomatically: ON_LOAD`, `fallbackToCacheTimeout: 0` → downloads in the
  background, runs at the NEXT launch — the app never waits) + `runtimeVersion.policy:
  fingerprint` (any native change — dependency with native code, plugin, app.json native
  field, icon, eas.json — gives a new runtime, so an update can never reach an
  incompatible build). One channel per build profile (`development` / `preview` /
  `production` in eas.json; production = every Play / TestFlight tester). Publish ONLY with
  `npm run update:publish -- <preview|production> "message"` (`scripts/publish-update.mjs`:
  clean + pushed tree, tsc / lint / unit tests, TYPE the channel to confirm, refuses
  non-TTY / CI; `--environment <channel>` so EAS env vars are used, `EXPO_PUBLIC_APP_ENV=beta`).
  Never run `eas update` by hand, never from CI; `--auto` would publish to a branch no
  channel reads. Preview first, then production. Admin → Diagnostics → "App version"
  (built-in / update date, channel, runtime, "Check for update" = download + restart).
  OTA is enough for JS / TS / copy / styles / images bundled in the JS; a new store build
  is needed for any native change (new or upgraded package with native code, app.json
  plugins / permissions / icon / splash / version, Expo SDK upgrade).
- **Sentry (2026-11-04, EU region `de.sentry.io`, org `lanchai`, project slug `react-native`).**
  `lib/sentry.ts` is imported FIRST by `app/_layout.tsx` (root wrapped with `Sentry.wrap`);
  DSN = `EXPO_PUBLIC_SENTRY_DSN` (EAS env), environment = `EXPO_PUBLIC_APP_ENV`; off in Expo
  Go / dev. **Privacy:** user = Firebase uid ONLY (`setSentryUser`, from AuthContext);
  `sendDefaultPii: false`, no screenshots / view hierarchy, console breadcrumbs dropped,
  everything else through `utils/scrub.ts` (emails / phones / URL queries masked, name /
  email / phone / address / text… fields redacted — tested in `tests/unit/scrub.test.ts`).
  Never `setUser` with an email or name, never attach chat text or ID data. Source maps:
  uploaded by the Expo plugin on EAS builds with the `SENTRY_AUTH_TOKEN` EAS secret
  (`metro.config.js` = `getSentryExpoConfig`). Admin → Shop settings → Diagnostics: "Send
  test error" / "Test crash". Cloud Functions use Google Error Reporting (no Sentry there).
- **Scheduled-job health (2026-11-04).** Every `onSchedule` handler is wrapped in
  `trackJob(name, …)` (`functions/src/jobHealth.ts`) → `jobHealth/{name}` {lastRunAt,
  lastOkAt, lastErrorAt, lastError, durationMs} (admin read, server write — rule +
  rules test). The list + periods live in `functions/src/shared/jobs.ts`
  (`SCHEDULED_JOBS`, `jobState`: ok / error / late = no success for 2 periods / never);
  `tests/unit/jobs.test.ts` FAILS if a new scheduled function isn't wrapped or listed.
  Shown in Admin → Shop settings → Diagnostics.

- **Admin dashboard (2026-11-12, phase 1 = layout only).** ONE config:
  `constants/adminSections.ts` (`ADMIN_GROUPS` order Operations / Customers / Catalogue /
  Marketing / Settings, `ADMIN_SECTIONS` {id, title, sub, icon, route, group, minRole
  'staff' | 'owner', badge?}, `ADMIN_TOOLS`) — every entry `minRole: 'staff'` today, NO
  filtering yet (phase 2 = roles). `tests/unit/adminSections.test.ts` checks order and that
  each route file exists. Top of `app/admin/index.tsx`: `<TodayPanel>` — pick-ups today /
  returns today / late returns (red when > 0) / to check (ID checks + open claims), pure
  `countToday()` (`lib/adminTodayCounts.ts`, same rules as the calendar day screen and
  `lateReturnAlerts`; ID checks = `users where idOnFile == true` + `idCheckNeeded`),
  queries in `lib/adminToday.ts` (phone-local day like Calendar; a failed query blanks only
  its counters, "—") + amber "Scan a booking QR". Hubs reuse the EXISTING screens through
  an `embedded` prop (no insets / back / title) inside `components/admin/AdminTabsScreen.tsx`
  (`?tab=`, tabs mounted on first visit then kept): `/admin/rentals` (Today =
  `calendar/[date]` with `date` prop, Calendar, All = reservations) and
  `/admin/app-content` (Home slides, Onboarding). Shop settings shows
  `components/admin/ExchangeRateSection.tsx` (also rendered by `/admin/exchange-rate`).
  **Shop settings = 5 tabs** (same `AdminTabsScreen`, `?tab=shop|hours|money|emails|advanced`,
  e.g. `/admin/shop-settings?tab=money`): Shop (name, address, city, coordinates, payment
  methods, WhatsApp) · Hours (hours text, slots, closed days, chat auto-reply) · Money
  (`ExchangeRateSection` + late-return grace) · Emails · Advanced (flags, Home, retention,
  diagnostics). Each tab has its OWN Save: the shop doc is written from that tab's values
  + the other tabs' LAST SAVED values (`stored`) — never another tab's unsaved edits; same
  `validate()` and payload as before; grace hours only from Money. Unsaved changes: amber
  dot on the tab chip (`dirty` prop; sections report via `onDirtyChange`), tabs stay
  mounted, leaving asks "Leave without saving?" (`usePreventRemove`).
  `/admin/tools` = Product thumbnails + Search vocabulary. Saved replies: off the dashboard,
  "Edit replies" chip in the admin chat composer. Every old route still works on its own
  (`/admin/calendar`, `/admin/reservations`, `/admin/home-slides`, …) — keep the
  `embedded` default false when editing those screens.

- **Admin roles (phase 2, 2026-11-17) — owner vs staff, enforced SERVER-SIDE.**
  `admins/{uid}` = `{ role: 'owner' | 'staff', active, name, email, addedAt/By }`; missing
  role = **owner**, missing active = **true** (pre-roles admins kept every right, no data
  migration). Same defaults in the 3 places: `firestore.rules` (`isAdmin()` = ACTIVE admin
  any role, `isShopOwner()` = active owner — `isOwner(uid)` stays the doc-owner helper),
  `storage.rules` (same two helpers via `firestore.get`), and
  `functions/src/adminAuth.ts` (`requireRole(request, 'staff' | 'owner')` in EVERY admin
  callable — details.code `admins-only` / `owner-only`; `adminUids({ role? })` for alert
  fan-outs = active admins only; `isActiveOwner()` = booking exemptions in
  `createReservations` / `syncBookingHold`, staff book like renters). A deactivated member
  fails every rule / callable on the next request. `admins` is never client-writable:
  Admin → Team (`app/admin/team.tsx`, `lib/team.ts`) uses the owner-only callables
  `teamList` / `teamAddMember` (existing account, by email) / `teamUpdateMember` (role,
  active, name) in `functions/src/team.ts` — always ≥ 1 active owner, no self-demotion.
  App: `useAuth()` → `adminRole`, `isShopOwner`; `constants/adminSections.ts` →
  `sectionsFor(role)` (dashboard) and `ADMIN_ROUTE_ROLES` (EVERY admin route; missing =
  owner) used by the guard in `app/admin/_layout.tsx` (staff on an owner route → `/admin`);
  `tests/unit/adminSections.test.ts` fails while a file under `app/admin` isn't listed.
  Staff = rentals (pick-up, return, checklist, photos, signature, no-show, cancel with a
  reason), ID check at pick-up (photo + record, never decline), claims (notes / photos,
  no decision), stock (view, in repair), products read-only, chat + saved replies, item
  requests, exchange rate read-only (Today panel). Everything else — fee reduction /
  waiver, settlement, catalogue, packs, app content, promo, loyalty, broadcast, reviews,
  shop settings, tools, team, verifications, totals — is owner-only. Server-side audit
  entries: `functions/src/audit.ts` (`auditLog`). Rules tests:
  `tests/rules/firestore.roles.test.ts` (+ storage), functions: `functions/test/roles.test.ts`.
  - **Staff counter operations (step 2).** Reservation writes for staff AND owners are
    now governed by the **reservation state machine** (see below) — no fee, waiver,
    deposit, settlement, price or lost/stolen write outside the allowed transitions. Staff products writes = `inRepairUnits` only
    (`<RepairStockCard>` on `/admin/inventory/[id]`). **Staff return = the `submitReturn`
    callable** (`functions/src/returns.ts`): the server decides every amount with the ONE
    shared `computeReturnCharges()` (`functions/src/shared/returnCharges.ts` — late fee via
    `computeLatePenalty`, damage % × replacement value × units, deposit split; the
    checklist preview `<StaffReturnPreview>` uses it too). Clean → deposit refunded +
    `returnFinalizedAt`; late, no damage → fee taken, closed (or `outstandingSettled` when
    staff confirm the balance was paid, else left open); any damage / uncomputable charge →
    suggestion stored, `chargeReviewPending: true`, deposit held, owners alerted. Every
    return (staff AND owner, one item or an order) is now the 3-step flow
    `app/admin/return.tsx` — see "Return flow" below. Owner decides in
    `<DamageReviewCard>` (Confirm / Reduce / Waive → then `SettlementActions`, hidden while
    `chargeReviewPending`). `refusePickup` callable (staff): item not handed over, reason,
    optional ID flag (`identityChecks.flaggedForReview`), `pickupRefusedOpen` until
    `resolveOwnerAlert` (owner). **Owner alerts** (`functions/src/ownerAlerts.ts`
    `alertOwners`): in-app notification to every active owner + email to their OWN address
    with `sendEmail({ ownerAlert: true })` — never redirected by email test mode;
    `/admin/reservations/{id}` is in the hosting `/open` allow-list (hosting deploy).
    Owner dashboard `<OwnerInbox>` ("Needs you": damage reviews, refused pick-ups, flagged
    IDs). No device push yet (FCM roadmap). Internal **incidents** (`incidents/{id}` +
    `/notes`, Storage `incidents/…`, `app/admin/incident.tsx`, listed on Claims) and
    **team notes** on claims (`claims/{id}/notes`, Storage `claim-staff/…`,
    `<StaffNotes>`): staff create, never renter-visible; closing / claim reply = owner.
    Staff never see list totals (reservations list) nor the ID "Decline" button.
  - **Audit trail (step 3).** `auditLog/{id}` (append-only; `byUid` = caller, `byRole` =
    the caller's real role, `at` = server time — firestore.rules). EVERY admin client
    write on `reservations`, `claims`, `incidents` and a product unit count
    (`inRepairUnits` / `lostUnits` / `pendingSettlementUnits`) must carry a NEW
    `lastAuditId` whose entry is written in the SAME batch by the caller
    (`auditedWrite()` rule: `existsAfter` + `getAfter(...).byUid`) — otherwise refused.
    Client helpers: `lib/adminAudit.ts` (`addAudit(batch, action, refs, note)`,
    `auditedWrite`, `auditedReservationUpdate`; identity cached, reset by AuthContext on
    any admins/{uid} change). Already wired: `lib/firestore.ts` admin helpers (no-show,
    lift hold, cancel, release,
    `adjustProductStockCondition`, `addStockAdjustmentToBatch(…, auditId)`), the detail
    `runAction` (+ `extraBatchWork(batch, auditId)`),
    `SettlementActions`, `respondToClaim`, `closeIncident`, `<DamageReviewCard>`. A NEW
    admin write on those collections must go through them. Server actions write their
    own entries (`functions/src/audit.ts` `writeAudit` / `auditData`: returns, refused
    pick-ups, ID check / photo / decline / flag, name edit, agreement signed, Team).
    `<HistoryCard>` on the reservation detail (auditLog by `reservationId` + the renter's
    `id.*` entries by `renterId`, equality queries, sorted in memory). Rules tests use
    `auditedUpdate()` (`tests/rules/env.ts`). Test-data cleanup wipes `auditLog`,
    `incidents` and Storage `incidents/`, `claim-staff/`.
  - **Admin callable errors show the real code** — `lib/adminErrors.ts`
    (`adminErrorMessage(err, base)` → "Couldn’t load the team (not-found)." / our server
    message + `details.code`; `no-account` → "No account with this email: ask them to sign
    up first."), used by `lib/team.ts` and `lib/staffOps.ts` (admin screens only).
    `not-found` on a callable = NOT DEPLOYED. Probe any callable without auth:
    `curl -s -w ' %{http_code}' -X POST -H 'Content-Type: application/json' -d '{"data":{}}'
    https://asia-southeast1-lanchai-app.cloudfunctions.net/<name>` → 401 JSON
    `UNAUTHENTICATED` = deployed + public invoker OK; 404 HTML = not deployed; 403 HTML
    "Forbidden" = invoker missing. New callables set `invoker: 'public'` explicitly (team,
    returns, agreements).

- **Admin reservation detail layout (2026-11-27).** `app/admin/reservations/[id].tsx`:
  alerts → summary card (phase / Late / Deposit to settle / ID chips, product thumb ×
  qty, dates + duration, the order's other items LIVE (`onSnapshot` on `orderId`), ONE
  money line per phase) → renter on one line (call / WhatsApp; tap = renter sheet with
  `RenterNameBlock`, phone edit / verify, give a code; no uid) → collapsible sections,
  closed by default, key info in the closed row (Price details · ID document
  (`RenterIdCard hideName bare`) · Agreement & checklists · History (`HistoryCard
  onLatest`)) → sticky bottom bar (`screen.bottom`): ONE primary from `canDo` (Start
  pick-up / Start return / Settle deposit / Record payment / Settle lost item / Review
  damage) + "⋯" = ONE bottom sheet (menu → the existing confirmations, settlement,
  damage review, renter, agreement). No bar when no action is allowed. Layout only —
  every action / confirmation / rule is unchanged.
- **Reservation state machine (2026-11-20) — THE source of truth for every admin action
  on a booking.** `functions/src/shared/reservationMachine.ts`: `phaseOf(r)` (13 phases from
  status + flags: booked (= pending_payment OR the legacy confirmed — both pay at pick-up;
  `confirm_payment` is RETIRED since 2026-11-27, payment is part of the pick-up), pickup_refused, out, return_review,
  to_settle_refund, to_settle_balance, settled, lost_to_settle, lost_settled, cancelled,
  no_show_held, no_show_lifted, archived), `MACHINE` (action × roles × channel client|server
  × from → to; DEFAULT = FORBIDDEN), `ACTION_KEYS` (fields each client action may write),
  `ACTION_RULE_EXTRA` (value pins), `canDo` / `allowedActions` / `transitionAllowed`,
  `machineViolations` (data check). Approved decisions: D1 `settle_lost` (owner) — a lost
  booking is settled too; D2 after a refused pick-up only an owner hands over (closes the
  alert); D3 staff may `refund_deposit` / `record_balance_paid` on a DECIDED settlement,
  never `write_off`; D4 no `force_release` on an item that is out; D5 lost → found isn't
  built (forbidden); D6 no return without a checklist (the fallback is gone). `archive` =
  owner, reason required, CLOSED phases only (a pending / out booking would keep
  occupying stock — cancel or return it first), read-only afterwards except
  `release_units`. **Rules:** the block between the `reservationMachine:generated` markers
  of `firestore.rules` is GENERATED (`npm run rules:machine`, `utils/machineRules.ts`;
  `tests/unit/reservationMachine.test.ts` fails while out of date): every admin client
  write on a reservation carries `lastAction` + `lastAuditId` and is allowed only from the
  stored doc's CURRENT phase, for the caller's role, to an allowed phase, with only that
  action's keys (owners included — "owner can write anything" is gone). Renters: own
  cancellation only, never an archived booking. **Callables** (`submitReturn`,
  `refusePickup`, `resolveOwnerAlert`) re-read the reservation in a transaction and call
  `canDo(…, 'server')`; they also write `lastAction`. **App:** every write names its action
  (`runAction(action, …)` on the detail, `auditedReservationUpdate(r, fields, action)`,
  `lib/firestore.ts` helpers, checklist, `SettlementActions` → refund_deposit /
  record_balance_paid / write_off / settle_lost); buttons come from `canDo` (`can()` on the
  detail); the detail and the checklist LISTEN LIVE (`onSnapshot`) — a stale copy in the
  stack follows the real phase, open confirms close on a phase change, and a checklist
  whose action is no longer allowed shows "Nothing to do here" + "Open the booking". Top of
  the detail: "Deposit to settle · Refund now" / "Balance due · Record payment" / "Lost
  item · to settle" (SettlementActions moved there); Today panel "Deposits to settle"
  (status in [returned, lost] → phases, `lib/adminTodayCounts.ts`) → Rentals → All with
  `?filter=to_settle`. Reservations list chips "To settle" and "Archived" (archived hidden
  elsewhere — lists, Today counters, Needs you; `syncBookingHold` skips them). **Data
  check** (`/admin/data-check`, owner, Tools; `lib/dataCheck.ts`): violations from
  `machineViolations`, and "Release units" for ARCHIVED bookings still holding
  `pendingSettlementUnits` (= sum of that booking's stock-log deltas on that field) with a
  per-product before → after preview, applied in ONE audited batch (product counts + stock
  log + the booking's `release_units`). Tests generated from the table:
  `tests/rules/reservationMachine.test.ts` (13 phases × every client action × owner /
  staff / deactivated staff), `functions/test/reservationMachine.test.ts` (server actions ×
  phases × roles), completeness checks in the unit test (ReservationStatus = `STATUSES`,
  every `lastAction` / `runAction` / `canDo` literal in the code is a table action). A NEW
  admin action on reservations = an entry in `MACHINE` + `ACTION_KEYS`, then
  `npm run rules:machine` and paste the rules.

- **Return flow — 3 steps (2026-11-20), staff AND owner, one item or a whole order.**
  `app/admin/return.tsx?ids=a,b` is the ONLY return entry ("Mark as returned" on the
  detail, "Mark all as returned" in the list; `checklist.tsx?type=return` and
  `checklist-summary?type=return` redirect to it — those two screens are handover + read-only
  view only now). `components/StepProgress.tsx` (reusable segmented bar: done green ✓ /
  current amber / upcoming grey — for the handover next). 1 · Condition: checklist chips +
  photos, NO money; a part not Good needs ≥ 1 photo (also checked server-side,
  `photos-required`); damaged units stepper. 2 · Settlement: the server's figures
  (`quoteReturn` callable, `lib/returnFlow.ts`) in the deposit's currency only — "Deposit
  received", late fee "· n days", damage / None, Result — one big box (green "Give back to
  the client · X" / red "Client pays Y more" / amber "Keep the deposit · owner reviews") +
  ≈ LAK, lock line "Fees follow the shop rules. Only an owner can change them."; owners
  waive / lower fees HERE (`adjustments`, never above the suggestion, `owner-only` for
  staff); the button says what happens ("I gave back X" / "I collected Y" / "Keep deposit
  for review", + "Client can't pay now — leave the balance open"). 3 · Client confirms:
  summary + the client's finger signature (`SignaturePad`), "Recorded by {name} ({role})" →
  `submitReturn` (photos uploaded only now). Nothing is written before step 3; the back
  arrow (header + Android) goes to the previous step without losing anything; no skipping.
  Server (`functions/src/returns.ts`): ONE `quoteFor()` used by `quoteReturn` and
  `submitReturn` — submit recomputes it in its transaction and refuses `quote-changed`
  (the app returns to step 2 with the new figures) or a settlement that doesn't match;
  `mixed-currencies` for an order paid in two currencies; `signature-required`. The
  deposit is ALWAYS `depositHeldOf(r)` (`shared/returnCharges.ts`) = what was received at
  handover (`handoverChecklist.depositAmount` / currency), never `deposit` (LAK)
  re-converted at today's rate — that showed "128 USD" for a deposit collected as 74 USD
  (LNC-261023-KW97: 31 USD late fee, 43 to give back — unit + functions tests). Stored:
  `returnChecklist.confirmedByName/Role` (server), `clientSigned` + `clientSignatureSvg`
  (≤ 20 KB) — the free-text "Confirmed by" / "Client confirmation" fields are gone for
  returns; `ChecklistSummary` shows "Recorded by … (Role)" / "Signed by the client" /
  renter "Signed by you on …". State machine: `return` is SERVER-only now (no client
  transition — rules regenerated). **Exchange rates:** Shop settings → Money asks for a
  confirmation when a new USD / THB rate differs by > 10 % from the current one
  (`utils/rateChange.ts`, both values shown); each rate stores its own date
  (`exchangeRateUpdatedAt`, `thbToLakRateUpdatedAt`); the handover deposit step (single +
  order) shows "Rate used: 1 USD = X LAK · set {date}" (`useDepositRates()`).

- **Pick-up flow — 4 steps (2026-11-27), staff AND owner, one item or a whole order.**
  `app/admin/pickup.tsx?ids=a,b` is the ONLY pick-up entry ("Start pick-up" on the detail —
  with "Refuse pick-up" / "Cancel reservation" under it — and on an order in the list;
  `checklist.tsx?type=handover` (non-view) and `checklist-summary` redirect to it; there is
  no "Confirm payment" and no checklist-less "Mark as picked up" any more). 1 · ID
  (`<RenterNameBlock>`, `<IdCheckSection>` / `useIdCheck().payload()` — counter photo
  uploaded only at the end —, "Phone number checked" switch, "Refuse pick-up" =
  `<RefusePickupBox>`) · 2 · Condition (`components/admin/ConditionCard.tsx`, SHARED with
  the return) · 3 · Payment (`quoteHandover` callable → `buildHandoverQuote()`,
  `functions/src/shared/handoverQuote.ts`: the FROZEN booking figures — Σ subtotal, the
  `orderDiscountOf` line, Σ total "Rental to pay", Σ deposit — converted rounded up per
  currency with a rate, then `prorate`d per line; currency chips LAK / USD / THB with
  "Rate used … · set {date}", method chips Cash / Bank transfer / QR; "Pay the deposit in
  another currency" shows a second row — the rental and the deposit may differ; ONE amber
  box "Collect from the client · X" (or two lines "Rental · … by QR" / "Deposit · … cash"
  + "I collected both"); nothing editable) · 4 · Client signs (summary +
  `<AgreementSection>` in deferred mode: the signature / paper photos stay on the device)
  → "Confirm pick-up": condition photos, counter ID photo, `uploadAgreement()` (PDF to
  Storage, NOT recorded) then `submitHandover`. Nothing is written before step 4 (except a
  refused pick-up); back arrow = previous step, nothing lost.
  `submitHandover` (old payload → `update-app`) verifies the PDF (`verifyAgreementPdf`,
  `agreements.ts`) and registers a counter ID photo BEFORE its transaction, then in ONE
  transaction: the checks below + `quote-changed` (amounts recomputed with the same
  `buildHandoverQuote`; the app goes back to step 3 and clears the signature) +
  `id-check-required` when `idCheckNeeded`; writes `handoverChecklist` (deposit in ITS OWN
  currency = what `depositHeldOf` reads, `rentalPaymentMethod` = `rentalPaymentMethodKey`),
  `handoverPayment { rental {currency, method, amount, rate, rateSetAtMs, amountLak},
  deposit {…}, orderTotals, collectedBy }`, `agreementId/SignedAt/Method` + the
  `rentalAgreements/{id}` record (`agreementRecordWrites`), `users.idCheckedVersion/At/By`
  + `phoneVerified`, audit entries. After the commit: "Rental started" notification, ID
  flags + "ID verified" email (`sendIdVerifiedEmailOnce`), agreement email.
  `finalizeRentalAgreement` / `recordIdCheck` stay deployed for older builds only.
  **Condition evidence (2026-11-27, template `.6`):** ≥ `MIN_HANDOVER_PHOTOS` (2) photos
  per item at pick-up even when all Good (`ConditionCard minPhotos` + server
  `photos-required`, distinct photos); accessories = the product's "What's included"
  (`accessoriesFor` / `parseIncluded` — "2 × Carrying bag", per unit × booked quantity,
  `shared/rentalAgreement.ts`) ticked "handed over" at step 2 →
  `handoverChecklist.accessories`; no list → "No accessories listed" (add them in the
  product form → Details → What's included). The agreement (screen + PDF) shows per item:
  "Already present at pick-up" (every point not Good, highlighted, "not charged at
  return"), EVERY checklist point with its state + note, the accessories, and the photos
  (PDF: 360 px JPEG thumbnails, ≤ `AGREEMENT_PDF_PHOTOS_PER_ITEM` (8) per item + "n more
  on file"); "Rental after discount"; Totals "Deposit received: 200 USD · cash". The
  return's step 1 shows the pick-up photos (tap to compare), the accessories handed over
  and "At pick-up: Fair — … · already present" under each point.
  Agreement template `.6`. Admin labels: both statuses = "Booked" (list chip + filter,
  calendar day = one "Pick-ups" section, month = one dot); renter labels unchanged
  ("Pending payment at pick-up", legacy "Confirmed").
- **Handover = server only, with a PHYSICAL unit check (2026-11-20).** Every pick-up
  calls the `submitHandover` callable (`functions/src/handover.ts`, `lib/handover.ts`): in ONE
  transaction it re-reads the reservations (state machine, `handover` is server-only — the
  generated rules refuse a client handover) and refuses `no-unit-on-hand` unless
  `unitsOnHand(product, out)` (`shared/availability.ts`) = stock − units OUT with renters
  (every `active` rental of the product, early handovers included, archived excluded) −
  in repair − lost − pending settlement / cleaning ≥ the units handed over (whole order at
  once). Why: booked dates never overlap, but an EARLY handover takes the unit out before
  its booked pick-up — the Chicco cot (stock 1) was handed over on 29 Oct for 6 Nov, again
  on 6 Nov for 20 Nov and on 20 Nov for 27 Nov while the previous renter still had it.
  `submitChecklistBatch` is gone (no client handover / return batch any more).
  **Cleaning after a return (2026-11-26):** a returned unit stays in
  `pendingSettlementUnits` until its deposit is settled AND its cleaning time — counted
  from the ACTUAL return — is over: `config/shop.cleaningHours` (Shop settings → Hours,
  default 3, 0–48 in half hours, `cleaningHoursOf()` in `shared/shop.ts`), frozen by
  `submitReturn` as `reservation.cleaningUntil` (older returns: returnedAt + the current
  setting — `cleaningEndsMs`). `releaseSettledStock` (every 15 min, `readyToRelease`) then
  puts it back; `cleaningBackByMs()` = latest time it's back. NOT the same rule as
  `HANDOFF_BUFFER_MS` (12 h after the PLANNED returnAt): that one is the planning gap
  between two bookings (`computeAvailableUnits`), never used for cleaning.
  Stock screen (`/admin/inventory/[id]`): chips Stock · Out · In shop (= unitsOnHand) ·
  In repair · Lost, live; "n unit cleaning · back in stock by HH:MM" (or "once the deposit
  is settled"); a red line when units out exceed the stock.

## Security follow-ups

**Done (phase 1):** reservations are created server-side only by the
`createReservations` callable (`functions/src/reservations.ts`, asia-southeast1) — the
`reservations` create rule is admin-only. It recomputes every frozen figure from server
data with the shared rules (`functions/src/shared/{pricing,availability,productAccess,
timeSlots}.ts`, re-exported by `utils/pricing.ts`, `utils/currency.ts`,
`utils/availability.ts`, `utils/timeSlots.ts`, `lib/loyalty.ts`), enforces product
state/access tier, bookingHolds, BtoB approval, phone, opening-hours slots + 2h lead
time, quantity ≤ stock **inside a transaction** (per-product `productLocks/{id}`
serializes concurrent bookings; occupancy read from `reservations`, not the async
mirror), total > 0, and consumes the coupon with the CONFIG % for its tier (never the
renter's stored percent). App: `createBooking()` (`lib/firestore.ts`) maps the
callable's `details.code` to friendly messages. Renter cancellation rule now pins
`cancelledBy == 'renter'` and `cancelledAt == request.time`.

**Done (phase 2):**
- `users/{uid}`: owner create/update are **allow-lists** (profile fields only: names,
  phones, `phoneVerified` false-only, WhatsApp, address, `photoURL`,
  `emailRemindersOptOut`, `btobDocumentUrl` (before approval, or first upload after
  approval), `updatedAt`; signup adds
  `accountType`, `btobStatus: 'pending_approval'`, `btob*` company fields,
  `btobSubmittedAt`, `createdAt`). Coupons, loyalty fields, `firstRentalDate`,
  `customerType`, `accountType` (after signup) and BtoB review fields are server/admin
  only. Account deletion is server-side (`deleteMyAccount` callable,
  `functions/src/account.ts`) — never re-create a profile client-side.
- Reviews: create rule validates shape (integer rating 1–5, text 10–2000, ids match the
  path, `createdAt == request.time`); `averageRating`/`reviewCount` recomputed by the
  `syncProductRating` trigger (renters can't write products).
- Chat: renters post only as themselves; the single exception is the fixed welcome
  message written by `initConversation` (`lanchai-business`, exact text, no media) —
  keep `lib/chat.ts`'s WELCOME_TEXT and the rule in sync.
- `requests`: field allow-list + size limits (text ≤ 1000, contact ≤ 200 or null).
- Storage: chat, claim, profile and checklist files are SDK-readable only by their
  owner/admin (checklist: admin only). Stored download URLs keep working.
- **Rules holes closed (2026-11):** `users/{uid}` delete = never from the client
  (`deleteMyAccount` only — delete + re-create would reset server fields). Storage: every
  renter upload needs a real account (`isAccount()`/`isAccountOwner()` in `storage.rules`,
  no guest uploads); chat / claim / business-document files are CREATE-ONCE (update
  false — evidence never overwritten; new files always get a new `Date.now()` name);
  `idDocs` delete false.
  **Overwrites:** in Storage rules, uploading onto an EXISTING file is evaluated as
  `create`, not `update` — every create-once path checks `resource == null` (chat,
  claims, business docs, ID docs, checklist photos, rental agreements). Proven by
  `tests/rules/storage.test.ts`.

**Closed (2026-10-29): client-side amounts.** Audit of `createReservations`: the
client sends only product, dates, quantity, `couponId` OR `promoCode`, `notes` (≤ 500)
and `idCheckAtCounter` (an intent — the server decides with `identityBookingDecision`).
Every amount (tier price, exchange rate, per-unit deposit, coupon % from config, promo
discount, stock, slots) is recomputed server-side in the transaction. Amounts still
written from a client are STAFF entries only (checklist charges, deposit received,
settlement), protected by the admin rules — by design.

**Still open:** App Check (with the EAS build, before public launch).

**Product follow-ups:**
- **PDF upload for business documents** — to do if business accounts open widely.
  Today `app/profile/business-document.tsx` uses the image picker only and
  `storage.rules` `businessDocs/` accepts `image/*` only. It would need
  `expo-document-picker`, `application/pdf` allowed in that Storage rule, and a PDF
  viewer/link in the admin review screen. Until then, never promise PDFs in copy
  (see `BTOB_REJECTION_REASONS.doc_unreadable` in `functions/src/shared/btob.ts`).

## Working with Aurore

- For any sizeable feature, use **Plan mode** first: propose the plan, get approval,
  then implement.
- Keep changes reviewable — Aurore reviews diffs before accepting.
- After changes, Aurore tests on Expo Go (physical S25 Ultra).
- You can talk with Aurore in **French**. Keep code, identifiers, comments, and
  in-app UI strings in **English**.
  