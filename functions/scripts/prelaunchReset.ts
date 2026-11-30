// Pre-launch reset — the logic (the CLI is scripts/prelaunch-reset.ts). Everything in the
// database is test data: this empties all activity and renter data and keeps the shop's
// setup, so the real catalogue can be entered on a clean base.
//
// DELETES (whole collections, every subcollection): DELETE_COLLECTIONS below — reservations /
// orders + their mirrors, holds, agreements, incidents, claims, audit log, reviews, chats,
// notifications, item requests, watches, ID / residency records, loyalty / referral / promo
// wallets, broadcasts, rate-limit docs, job health — plus config/emailHealth, every renter
// account (Auth + users doc) not on the keepAdmins list (default: every admin) or the
// keepAccounts allow-list — a deleted admin also loses admins/{uid} —, and the
// matching Storage folders (DELETE_STORAGE + non-kept profile photos).
// KEEPS: config/* (except emailHealth), admins, saved replies; and — from the choices file —
// the products (stock + counters reset, stock log cleared), collections / packs, home
// slides and promo codes (use counters reset) marked `keep: true`, with their photos.
// Kept accounts (admins + allow-list): Auth kept, users doc reduced to PROFILE_FIELDS, its
// subcollections (bag, favorites, loyaltyHistory) emptied.
// Anything found in Firestore / Storage that isn't classified here is reported and BLOCKS
// --run. Order numbers have no counter (LNC-{YYMMDD}-{random}) — nothing to reset.
// Nothing is sent to anyone during a run: lockAndRun() sets config/resetLock (every trigger,
// scheduled job and sendEmail pause — functions/src/resetLock.ts) + email test mode, and
// restores both at the end, even on a failure.
// planReset() only READS; runReset() applies the plan it is given.
import * as admin from 'firebase-admin';
import { RESET_LOCK_DOC, RESET_LOCK_SETTLE_MS } from '../src/resetLock';

type Db = admin.firestore.Firestore;

/** Top-level collections deleted entirely (with every subcollection). */
export const DELETE_COLLECTIONS = [
  'reservations', 'reservationOccupancy', 'bookingHolds', 'bookingRequests', 'productLocks',
  'rentalAgreements', 'incidents', 'claims', 'auditLog',
  'reviews', 'conversations', 'notifications', 'requests',
  'availabilityWatches', 'categoryWatches', 'recentViews',
  'identityChecks', 'residencyRequests', 'docDeletionLog',
  'promoGrants', 'promoAttempts', 'referrals', 'inviteCodes',
  'authEmailLimits', 'broadcasts', 'adminTasks', 'jobHealth',
] as const;
/** Deleted first: the collections whose deletion other data depends on. */
const FIRST = ['reservations', 'reviews'] as const;

/** Kept as they are. */
export const KEEP_COLLECTIONS = ['config', 'admins', 'savedReplies'] as const;
/** Per document, from the choices file. */
export const CHOICE_KINDS = ['products', 'collections', 'homeSlides', 'promoCodes'] as const;
export type ChoiceKind = typeof CHOICE_KINDS[number];
/** config docs deleted (test state); every other config doc is kept. */
export const DELETE_CONFIG_DOCS = ['emailHealth'] as const;

/** Storage folders deleted entirely. */
export const DELETE_STORAGE = [
  'reservations/', 'rentalAgreements/', 'idDocs/', 'businessDocs/', 'chat-images/', 'chat-videos/',
  'claim-photos/', 'claim-videos/', 'claim-staff/', 'incidents/',
] as const;
/** Storage folders whose `{id}/` follows the choice on that document. */
const CHOICE_STORAGE: Record<string, ChoiceKind> = { 'products/': 'products', 'collections/': 'collections', 'homeSlides/': 'homeSlides' };
const KEEP_STORAGE = ['onboarding/'] as const;
const PROFILE_PHOTOS = 'profile-photos/';

/** Fields a kept account keeps on users/{uid}; every other field is removed. */
export const PROFILE_FIELDS = new Set([
  'firstName', 'lastName', 'displayName', 'phone', 'phoneNumber', 'phoneVerified', 'whatsapp',
  'whatsappSameAsPhone', 'address', 'photoURL', 'emailRemindersOptOut', 'marketingOptIn',
  'marketingOptInAt', 'marketingOptOutAt', 'accountType', 'createdAt', 'updatedAt',
]);

/** Kept product: back to a fresh stock (no unit out, in repair, lost or cleaning). */
const PRODUCT_ZERO = { inRepairUnits: 0, lostUnits: 0, pendingSettlementUnits: 0, rentalCount: 0, reviewCount: 0 } as const;
const PRODUCT_REMOVE = ['averageRating', 'rentalsByMonth'] as const;

// ── Choices file ─────────────────────────────────────────────────────────────────

export interface ChoiceEntry { keep: boolean | null; name?: string; flags?: string[]; [k: string]: unknown }
export interface ResetChoices {
  /** Admin uids to keep (missing = every admin). Admins NOT listed are deleted like renters
   *  (admins/{uid}, users doc, Auth, Storage files). Must keep ≥ 1 active owner. */
  keepAdmins?: string[];
  /** Renter accounts to keep (email or uid) — kept admins are always kept. */
  keepAccounts?: string[];
  products?: Record<string, ChoiceEntry>;
  collections?: Record<string, ChoiceEntry>;
  homeSlides?: Record<string, ChoiceEntry>;
  promoCodes?: Record<string, ChoiceEntry>;
}

// ── "Looks like test" signals (pure) ─────────────────────────────────────────────
// STRONG signals make the suggestion `keep: false`; weak ones are only shown.

const TEST_NAME = /\b(test|tests|testing|demo|sample|example|dummy|copy|foo|bar|asdf|qwerty|xxx|untitled|lorem|tmp|temp)\b/i;
const TEST_CODE = /(test|demo|sample|example|dummy|asdf|qwerty|xxx|tmp)/i;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function toMs(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? null : t; }
  const t = v as { toMillis?: () => number };
  return typeof t.toMillis === 'function' ? t.toMillis() : null;
}

export interface Flags { strong: string[]; weak: string[] }

export function productFlags(p: Record<string, unknown>): Flags {
  const strong: string[] = [];
  const weak: string[] = [];
  if (TEST_NAME.test(str(p.name)) || !str(p.name)) strong.push('test-like name');
  if (!Array.isArray(p.images) || p.images.length === 0) strong.push('no photo');
  if (!(num(p.pricePerDay) > 0)) strong.push('no daily price');
  if (!(num(p.retailPrice) > 0)) weak.push('no retail value');
  if (!(num(p.deposit) > 0)) weak.push('no deposit');
  if (!str(p.description)) weak.push('no description');
  if (p.status === 'draft' || p.status === 'archived') weak.push(String(p.status));
  if (!(num(p.stockLeft) > 0)) weak.push('stock 0');
  return { strong, weak };
}

export function collectionProductIds(c: Record<string, unknown>): string[] {
  const ids = Array.isArray(c.productIds) ? c.productIds.filter((x): x is string => typeof x === 'string') : [];
  const items = Array.isArray(c.items) ? c.items.map(i => (i as { productId?: unknown })?.productId).filter((x): x is string => typeof x === 'string') : [];
  return [...new Set([...ids, ...items])];
}

/** `deleted` = products this reset deletes. */
export function collectionFlags(c: Record<string, unknown>, deleted: Set<string>, nowMs: number): Flags {
  const strong: string[] = [];
  const weak: string[] = [];
  const ids = collectionProductIds(c);
  if (TEST_NAME.test(str(c.title)) || !str(c.title)) strong.push('test-like title');
  if (c.published !== true) strong.push('unpublished');
  if (ids.length === 0) strong.push('no products');
  else if (ids.every(id => deleted.has(id))) strong.push('all its products deleted');
  else if (ids.some(id => deleted.has(id))) weak.push(`${ids.filter(id => deleted.has(id)).length} product(s) deleted`);
  const to = toMs(c.activeTo);
  if (to != null && to < nowMs) strong.push('expired');
  return { strong, weak };
}

export function slideLinkTarget(s: Record<string, unknown>): { kind: 'product' | 'collection'; id: string } | null {
  const l = s.link as { kind?: unknown; id?: unknown } | undefined;
  return (l?.kind === 'product' || l?.kind === 'collection') && typeof l.id === 'string' ? { kind: l.kind, id: l.id } : null;
}

export function slideFlags(s: Record<string, unknown>, deleted: { products: Set<string>; collections: Set<string> }, nowMs: number): Flags {
  const strong: string[] = [];
  const weak: string[] = [];
  if (TEST_NAME.test(str(s.title))) strong.push('test-like title');
  if (!str(s.imageUrl) && !str(s.imagePath)) strong.push('no photo');
  if (s.published !== true) weak.push('unpublished');
  const to = toMs(s.activeTo);
  if (to != null && to < nowMs) strong.push('expired');
  const t = slideLinkTarget(s);
  if (t && (t.kind === 'product' ? deleted.products : deleted.collections).has(t.id)) strong.push(`links to a deleted ${t.kind}`);
  return { strong, weak };
}

export function promoFlags(code: string, p: Record<string, unknown>, todayIso: string): Flags {
  const strong: string[] = [];
  const weak: string[] = [];
  // Codes glue words and digits ("TEST50"): look for the word anywhere.
  if (TEST_CODE.test(code) || TEST_NAME.test(str(p.label))) strong.push('test-like code');
  if (p.active === false) strong.push('inactive');
  if (str(p.validTo) && str(p.validTo) < todayIso) strong.push('expired');
  return { strong, weak };
}

// ── Plan ─────────────────────────────────────────────────────────────────────────

export interface PlanItem {
  kind: ChoiceKind;
  id: string;
  label: string;
  keep: boolean | null;
  /** The decision comes from the choices file (else: the suggestion). */
  fromFile: boolean;
  suggestion: boolean;
  flags: string[];
  /** System doc, always kept (REFERRALWELCOME). */
  system?: boolean;
  extra?: Record<string, unknown>;
}

export interface ResetPlan {
  projectId: string;
  /** Kept admins. */
  admins: string[];
  /** Every admin with its role (missing role = owner, missing active = true — adminAuth.ts). */
  allAdmins: { uid: string; role: 'owner' | 'staff'; active: boolean }[];
  adminsToDelete: string[];
  /** keepAdmins entries that aren't admins. */
  adminsNotFound: string[];
  /** keepAdmins was given (else: every admin kept by default). */
  keepAdminsListed: boolean;
  keptAccounts: string[];
  accountsNotFound: string[];
  authToDelete: { uid: string; kind: 'anonymous' | 'account' }[];
  usersDocsToDelete: string[];
  profilesToClean: { uid: string; fields: string[]; subcollections: string[] }[];
  /** Per collection path pattern ("reservations", "conversations/*\/messages"): docs deleted. */
  deleteCounts: { path: string; docs: number }[];
  configKept: string[];
  configToDelete: string[];
  keptCounts: { path: string; docs: number }[];
  items: PlanItem[];
  productResets: { id: string; name: string; changes: string[] }[];
  promoResets: { code: string; usedCount: number; discountGivenLak: number; uses: number }[];
  storage: { prefix: string; delete: number; keep: number }[];
  storageToDelete: string[];
  unclassified: string[];
  brokenRefs: string[];
  staleLock: boolean;
}

async function listAllAuthUsers(): Promise<admin.auth.UserRecord[]> {
  const out: admin.auth.UserRecord[] = [];
  let token: string | undefined;
  do {
    const page = await admin.auth().listUsers(1000, token);
    out.push(...page.users);
    token = page.pageToken;
  } while (token);
  return out;
}

/** Docs of a collection and of every subcollection below it, grouped by path pattern. */
async function countTree(col: admin.firestore.CollectionReference, pattern: string, out: Map<string, number>, depth = 0): Promise<void> {
  // listDocuments also returns "missing" parents (notifications/{uid} holding only items) —
  // recursiveDelete walks those too, so they count.
  const refs = await col.listDocuments();
  out.set(pattern, (out.get(pattern) ?? 0) + refs.length);
  if (depth >= 2) return;
  for (const ref of refs) {
    for (const sub of await ref.listCollections()) await countTree(sub, `${pattern}/*/${sub.id}`, out, depth + 1);
  }
}

async function resolveAccounts(entries: string[]): Promise<{ uids: string[]; notFound: string[] }> {
  const uids: string[] = [];
  const notFound: string[] = [];
  for (const raw of entries) {
    const e = String(raw).trim();
    if (!e) continue;
    try {
      const u = e.includes('@') ? await admin.auth().getUserByEmail(e) : await admin.auth().getUser(e);
      uids.push(u.uid);
    } catch {
      notFound.push(e.includes('@') ? `${e.slice(0, 2)}…@${e.split('@')[1]}` : e); // never the full address
    }
  }
  return { uids: [...new Set(uids)], notFound };
}

function vteIsoToday(nowMs: number): string {
  return new Date(nowMs + 7 * 3_600_000).toISOString().slice(0, 10);
}

function decide(kind: ChoiceKind, id: string, choices: ResetChoices, suggestion: boolean): { keep: boolean | null; fromFile: boolean } {
  const e = choices[kind]?.[id];
  if (e && (e.keep === true || e.keep === false || e.keep === null)) return { keep: e.keep, fromFile: true };
  return { keep: suggestion, fromFile: false };
}

export async function planReset(choices: ResetChoices, nowMs = Date.now()): Promise<ResetPlan> {
  const db = admin.firestore();
  const bucket = admin.storage().bucket();

  // Accounts
  const allAdmins = (await db.collection('admins').get()).docs.map(d => ({
    uid: d.id,
    role: (d.get('role') === 'staff' ? 'staff' : 'owner') as 'owner' | 'staff',
    active: d.get('active') !== false,
  })).sort((a, b) => a.uid.localeCompare(b.uid));
  const keepAdminsListed = Array.isArray(choices.keepAdmins);
  const listedAdmins = new Set((choices.keepAdmins ?? []).map(u => String(u).trim()).filter(Boolean));
  const admins = allAdmins.map(a => a.uid).filter(uid => !keepAdminsListed || listedAdmins.has(uid));
  const adminsToDelete = allAdmins.map(a => a.uid).filter(uid => !admins.includes(uid));
  const adminsNotFound = [...listedAdmins].filter(uid => !allAdmins.some(a => a.uid === uid));
  const isAdmin = new Set(admins);
  const { uids: allowed, notFound: accountsNotFound } = await resolveAccounts(choices.keepAccounts ?? []);
  // A deleted admin listed in keepAccounts stays as a plain account (admin rights removed).
  const keptAccounts = allowed.filter(u => !isAdmin.has(u)).sort();
  const keep = new Set([...admins, ...keptAccounts]);
  const authToDelete = (await listAllAuthUsers()).filter(u => !keep.has(u.uid))
    .map(u => ({ uid: u.uid, kind: (u.providerData.length === 0 && !u.email ? 'anonymous' : 'account') as 'anonymous' | 'account' }));
  const userRefs = await db.collection('users').listDocuments();
  const usersDocsToDelete = userRefs.map(r => r.id).filter(id => !keep.has(id));
  const profilesToClean: ResetPlan['profilesToClean'] = [];
  for (const uid of [...keep].sort()) {
    const ref = db.collection('users').doc(uid);
    const snap = await ref.get();
    const fields = snap.exists ? Object.keys(snap.data() ?? {}).filter(k => !PROFILE_FIELDS.has(k)).sort() : [];
    const subcollections = (await ref.listCollections()).map(c => c.id).sort();
    if (fields.length || subcollections.length) profilesToClean.push({ uid, fields, subcollections });
  }

  // Collections to delete + anything unclassified
  const top = (await db.listCollections()).map(c => c.id).sort();
  const known = new Set<string>([...DELETE_COLLECTIONS, ...KEEP_COLLECTIONS, ...CHOICE_KINDS, 'users']);
  const unclassified = top.filter(c => !known.has(c)).map(c => `Firestore collection "${c}"`);
  const tree = new Map<string, number>();
  for (const name of DELETE_COLLECTIONS) await countTree(db.collection(name), name, tree);
  const deleteCounts = [...tree.entries()].map(([path, docs]) => ({ path, docs }));

  const configIds = (await db.collection('config').listDocuments()).map(r => r.id).sort();
  const configToDelete = configIds.filter(id => (DELETE_CONFIG_DOCS as readonly string[]).includes(id));
  const configKept = configIds.filter(id => !configToDelete.includes(id) && id !== RESET_LOCK_DOC);
  const lockSnap = await db.collection('config').doc(RESET_LOCK_DOC).get();
  const staleLock = lockSnap.exists;
  const keptCounts = [
    { path: 'config', docs: configKept.length },
    { path: 'admins', docs: admins.length },
    { path: 'savedReplies', docs: (await db.collection('savedReplies').count().get()).data().count },
  ];

  // Choice items: products first (collections / slides depend on them)
  const items: PlanItem[] = [];
  const productDocs = (await db.collection('products').get()).docs;
  const deletedProducts = new Set<string>();
  for (const d of productDocs) {
    const p = d.data();
    const f = productFlags(p);
    const dec = decide('products', d.id, choices, f.strong.length === 0);
    if (dec.keep === false) deletedProducts.add(d.id);
    items.push({ kind: 'products', id: d.id, label: str(p.name) || d.id, ...dec, suggestion: f.strong.length === 0, flags: [...f.strong, ...f.weak] });
  }
  const collectionDocs = (await db.collection('collections').get()).docs;
  const deletedCollections = new Set<string>();
  for (const d of collectionDocs) {
    const c = d.data();
    const f = collectionFlags(c, deletedProducts, nowMs);
    const dec = decide('collections', d.id, choices, f.strong.length === 0);
    if (dec.keep === false) deletedCollections.add(d.id);
    items.push({ kind: 'collections', id: d.id, label: str(c.title) || d.id, ...dec, suggestion: f.strong.length === 0, flags: [...f.strong, ...f.weak], extra: { pack: c.isPack === true } });
  }
  for (const d of (await db.collection('homeSlides').get()).docs) {
    const s = d.data();
    const f = slideFlags(s, { products: deletedProducts, collections: deletedCollections }, nowMs);
    const dec = decide('homeSlides', d.id, choices, f.strong.length === 0);
    items.push({ kind: 'homeSlides', id: d.id, label: str(s.title) || '(no title)', ...dec, suggestion: f.strong.length === 0, flags: [...f.strong, ...f.weak], extra: { placement: s.placement ?? null } });
  }
  const today = vteIsoToday(nowMs);
  const promoDocs = (await db.collection('promoCodes').get()).docs;
  for (const d of promoDocs) {
    const p = d.data();
    if (p.system === true) {
      items.push({ kind: 'promoCodes', id: d.id, label: d.id, keep: true, fromFile: true, suggestion: true, flags: ['system code'], system: true });
      continue;
    }
    const f = promoFlags(d.id, p, today);
    const dec = decide('promoCodes', d.id, choices, f.strong.length === 0);
    items.push({ kind: 'promoCodes', id: d.id, label: d.id, ...dec, suggestion: f.strong.length === 0, flags: [...f.strong, ...f.weak] });
  }

  // Broken references from what is KEPT to what is deleted
  const brokenRefs: string[] = [];
  const kept = (kind: ChoiceKind, id: string) => items.find(i => i.kind === kind && i.id === id)?.keep === true;
  for (const d of collectionDocs) {
    if (!kept('collections', d.id)) continue;
    const gone = collectionProductIds(d.data()).filter(id => deletedProducts.has(id));
    if (gone.length) brokenRefs.push(`collection "${str(d.get('title')) || d.id}" (kept) lists deleted product(s): ${gone.join(', ')}`);
  }
  for (const it of items.filter(i => i.kind === 'homeSlides' && i.keep === true)) {
    const s = (await db.collection('homeSlides').doc(it.id).get()).data() ?? {};
    const t = slideLinkTarget(s);
    if (t && (t.kind === 'product' ? deletedProducts : deletedCollections).has(t.id)) {
      brokenRefs.push(`home slide "${it.label}" (kept) links to deleted ${t.kind} ${t.id}`);
    }
  }
  for (const d of promoDocs) {
    if (!kept('promoCodes', d.id)) continue;
    const gone = ((d.get('scope')?.productIds ?? []) as string[]).filter(id => deletedProducts.has(id));
    if (gone.length) brokenRefs.push(`promo code ${d.id} (kept) is limited to deleted product(s): ${gone.join(', ')}`);
  }

  // Resets on what is kept
  const productResets: ResetPlan['productResets'] = [];
  for (const d of productDocs) {
    if (!kept('products', d.id)) continue;
    const p = d.data();
    const changes: string[] = [];
    for (const [k, v] of Object.entries(PRODUCT_ZERO)) if (p[k] != null && p[k] !== v) changes.push(`${k} ${p[k]} → ${v}`);
    for (const k of PRODUCT_REMOVE) if (p[k] != null) changes.push(`${k} removed`);
    const adj = (await d.ref.collection('stockAdjustments').count().get()).data().count;
    if (adj) changes.push(`stock log cleared (${adj})`);
    if (changes.length) productResets.push({ id: d.id, name: str(p.name) || d.id, changes });
  }
  const promoResets: ResetPlan['promoResets'] = [];
  for (const d of promoDocs) {
    if (!kept('promoCodes', d.id)) continue;
    const uses = (await d.ref.collection('uses').count().get()).data().count;
    const usedCount = num(d.get('usedCount'));
    const discountGivenLak = num(d.get('discountGivenLak'));
    if (uses || usedCount || discountGivenLak) promoResets.push({ code: d.id, usedCount, discountGivenLak, uses });
  }

  // Storage: every file classified
  const [files] = await bucket.getFiles();
  const counts = new Map<string, { delete: number; keep: number }>();
  const storageToDelete: string[] = [];
  const unknownPrefixes = new Set<string>();
  const add = (prefix: string, del: boolean, name: string) => {
    const c = counts.get(prefix) ?? { delete: 0, keep: 0 };
    if (del) { c.delete++; storageToDelete.push(name); } else c.keep++;
    counts.set(prefix, c);
  };
  for (const f of files) {
    const name = f.name;
    const first = name.includes('/') ? `${name.split('/')[0]}/` : name;
    const second = name.split('/')[1] ?? '';
    if ((DELETE_STORAGE as readonly string[]).includes(first)) add(first, true, name);
    else if (CHOICE_STORAGE[first]) add(first, !kept(CHOICE_STORAGE[first], second), name);
    else if ((KEEP_STORAGE as readonly string[]).includes(first)) add(first, false, name);
    else if (first === PROFILE_PHOTOS) add(first, !keep.has(second), name);
    else unknownPrefixes.add(first);
  }
  for (const p of DELETE_STORAGE) if (!counts.has(p)) counts.set(p, { delete: 0, keep: 0 });
  unclassified.push(...[...unknownPrefixes].sort().map(p => `Storage folder "${p}"`));
  const storage = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([prefix, c]) => ({ prefix, ...c }));

  return {
    projectId: admin.app().options.projectId ?? process.env.GCLOUD_PROJECT ?? '?',
    admins, allAdmins, adminsToDelete, adminsNotFound, keepAdminsListed, keptAccounts, accountsNotFound, authToDelete, usersDocsToDelete, profilesToClean,
    deleteCounts, configKept, configToDelete, keptCounts, items, productResets, promoResets,
    storage, storageToDelete, unclassified, brokenRefs, staleLock,
  };
}

/** Why --run must not start (empty = OK). */
export function blockers(plan: ResetPlan): string[] {
  const out: string[] = [];
  for (const u of plan.unclassified) out.push(`UNCLASSIFIED — not touched: ${u}. Ask for it to be classified first.`);
  for (const a of plan.accountsNotFound) out.push(`keepAccounts: no account "${a}"`);
  const undecided = plan.items.filter(i => !i.system && (!i.fromFile || i.keep === null));
  if (undecided.length) out.push(`${undecided.length} item(s) not decided in reset-choices.json (missing or "keep": null): ${undecided.slice(0, 8).map(i => `${i.kind}/${i.id}`).join(', ')}${undecided.length > 8 ? '…' : ''}`);
  out.push(...plan.brokenRefs.map(r => `Broken reference: ${r}`));
  for (const a of plan.adminsNotFound) out.push(`keepAdmins: "${a}" is not an admin`);
  if (plan.keepAdminsListed && plan.admins.length === 0) out.push('keepAdmins is empty — the shop would have no admin.');
  if (!plan.allAdmins.some(a => plan.admins.includes(a.uid) && a.role === 'owner' && a.active)) {
    out.push('No ACTIVE OWNER would be kept — add one to keepAdmins.');
  }
  if (plan.staleLock) out.push('config/resetLock is still there (a previous run was interrupted) — run with --unlock first.');
  return out;
}

/** The choices file the dry run writes: existing decisions kept, new items get the suggestion. */
export function choicesTemplate(plan: ResetPlan, existing: ResetChoices): ResetChoices {
  const out: ResetChoices = { keepAdmins: existing.keepAdmins ?? plan.allAdmins.map(a => a.uid), keepAccounts: existing.keepAccounts ?? [] };
  for (const kind of CHOICE_KINDS) {
    const entries: Record<string, ChoiceEntry> = {};
    for (const it of plan.items.filter(i => i.kind === kind && !i.system)) {
      const prev = existing[kind]?.[it.id];
      entries[it.id] = {
        [kind === 'promoCodes' ? 'code' : kind === 'products' ? 'name' : 'title']: it.label,
        ...(it.extra ?? {}),
        keep: prev && 'keep' in prev ? prev.keep : it.suggestion,
        flags: it.flags,
      };
    }
    out[kind] = entries;
  }
  return out;
}

// ── Run ──────────────────────────────────────────────────────────────────────────

export interface RunOptions {
  log?: (line: string) => void;
  /** Called between steps; throw to stop (Ctrl+C). */
  checkpoint?: () => Promise<void> | void;
}

async function deleteFiles(names: string[]): Promise<number> {
  const bucket = admin.storage().bucket();
  let done = 0;
  for (let i = 0; i < names.length; i += 25) {
    await Promise.all(names.slice(i, i + 25).map(n => bucket.file(n).delete({ ignoreNotFound: true })));
    done += Math.min(25, names.length - i);
  }
  return done;
}

async function resetKeptProducts(db: Db, ids: string[]): Promise<void> {
  const { FieldValue } = admin.firestore;
  for (const id of ids) {
    const ref = db.collection('products').doc(id);
    if (!(await ref.get()).exists) continue;
    await db.recursiveDelete(ref.collection('stockAdjustments'));
    await ref.update({ ...PRODUCT_ZERO, ...Object.fromEntries(PRODUCT_REMOVE.map(k => [k, FieldValue.delete()])) });
  }
}

/** Applies a plan made by planReset() just before. */
export async function runReset(plan: ResetPlan, opts: RunOptions = {}): Promise<Record<string, number>> {
  const db = admin.firestore();
  const log = opts.log ?? (() => {});
  const step = async () => { await opts.checkpoint?.(); };
  const { FieldValue } = admin.firestore;
  const summary: Record<string, number> = {};
  const deleteCount = (prefix: string) => plan.deleteCounts.filter(c => c.path === prefix || c.path.startsWith(`${prefix}/`)).reduce((s, c) => s + c.docs, 0);

  // 1. Reservations and reviews first, then every other activity collection.
  const order = [...FIRST, ...DELETE_COLLECTIONS.filter(c => !(FIRST as readonly string[]).includes(c))];
  for (const name of order) {
    await step();
    await db.recursiveDelete(db.collection(name));
    summary[name] = deleteCount(name);
    log(`deleted ${name} (${summary[name]} docs incl. subcollections)`);
  }
  for (const id of plan.configToDelete) await db.collection('config').doc(id).delete();
  summary.config = plan.configToDelete.length;

  // 2. Accounts (Firestore side — Auth comes last).
  await step();
  for (const uid of plan.usersDocsToDelete) await db.recursiveDelete(db.collection('users').doc(uid));
  summary['users (deleted)'] = plan.usersDocsToDelete.length;
  log(`deleted ${plan.usersDocsToDelete.length} profiles (renters + admins not kept)`);
  // Admins not in keepAdmins lose their admin rights now (their Auth account goes last).
  for (const uid of plan.adminsToDelete) await db.recursiveDelete(db.collection('admins').doc(uid));
  summary['admins (deleted)'] = plan.adminsToDelete.length;
  if (plan.adminsToDelete.length) log(`deleted ${plan.adminsToDelete.length} admins not in keepAdmins`);
  for (const p of plan.profilesToClean) {
    const ref = db.collection('users').doc(p.uid);
    for (const c of p.subcollections) await db.recursiveDelete(ref.collection(c));
    if (p.fields.length) await ref.update(Object.fromEntries(p.fields.map(f => [f, FieldValue.delete()])));
  }
  summary['users (cleaned)'] = plan.profilesToClean.length;
  log(`cleaned ${plan.profilesToClean.length} kept profiles (admins + allow-list)`);

  // 3. Catalogue choices.
  await step();
  for (const kind of CHOICE_KINDS) {
    const gone = plan.items.filter(i => i.kind === kind && i.keep === false);
    for (const it of gone) await db.recursiveDelete(db.collection(kind).doc(it.id));
    summary[`${kind} (deleted)`] = gone.length;
    log(`deleted ${gone.length} ${kind}`);
  }
  const keptProducts = plan.items.filter(i => i.kind === 'products' && i.keep === true).map(i => i.id);
  await resetKeptProducts(db, keptProducts);
  summary['products (reset)'] = keptProducts.length;
  log(`reset stock and counters on ${keptProducts.length} kept products`);
  for (const c of plan.items.filter(i => i.kind === 'promoCodes' && i.keep === true)) {
    const ref = db.collection('promoCodes').doc(c.id);
    await db.recursiveDelete(ref.collection('uses'));
    await ref.update({ usedCount: 0, discountGivenLak: 0 });
  }
  summary['promoCodes (reset)'] = plan.items.filter(i => i.kind === 'promoCodes' && i.keep === true).length;

  // 4. Storage.
  await step();
  summary['storage files'] = await deleteFiles(plan.storageToDelete);
  log(`deleted ${summary['storage files']} Storage files`);

  // 5. Final sweep (cheap): anything written back meanwhile, then kept products again.
  await step();
  for (const name of DELETE_COLLECTIONS) await db.recursiveDelete(db.collection(name));
  await resetKeptProducts(db, keptProducts);

  // 6. Auth last: if anything above failed, the accounts still exist and the run can be repeated.
  await step();
  const uids = plan.authToDelete.map(u => u.uid);
  let authFailed = 0;
  for (let i = 0; i < uids.length; i += 1000) authFailed += (await admin.auth().deleteUsers(uids.slice(i, i + 1000))).failureCount;
  summary['auth users'] = uids.length - authFailed;
  log(`deleted ${uids.length - authFailed} Auth users${authFailed ? ` (${authFailed} failed — run again)` : ''}`);
  return summary;
}

// ── Nothing goes out during a run ────────────────────────────────────────────────

const LOCK_TTL_MS = 2 * 3_600_000;

export interface LockOptions { settleMs?: number; log?: (line: string) => void }

/**
 * Runs `fn` with config/resetLock set (every trigger, scheduled job and email pauses —
 * functions/src/resetLock.ts) and email test mode forced; restores the previous email
 * setting and removes the lock afterwards, EVEN when `fn` throws. `touch()` extends the lock.
 */
export async function lockAndRun<T>(fn: (touch: () => Promise<void>) => Promise<T>, opts: LockOptions = {}): Promise<T> {
  const db = admin.firestore();
  const log = opts.log ?? (() => {});
  const lockRef = db.collection('config').doc(RESET_LOCK_DOC);
  const emailRef = db.collection('config').doc('emailSettings');
  const live = (await emailRef.get()).get('live');
  const previousEmailLive = live === true || live === false ? live : null;
  await lockRef.set({ active: true, startedAt: admin.firestore.FieldValue.serverTimestamp(), expiresAtMs: Date.now() + LOCK_TTL_MS, previousEmailLive });
  await emailRef.set({ live: false }, { merge: true });
  log(`reset lock on — emails, notifications and scheduled jobs paused; email test mode forced (was ${previousEmailLive === true ? 'live' : 'test mode'})`);
  const touch = async () => { await lockRef.update({ expiresAtMs: Date.now() + LOCK_TTL_MS }); };
  try {
    const settle = opts.settleMs ?? RESET_LOCK_SETTLE_MS;
    if (settle > 0) await new Promise(r => setTimeout(r, settle)); // every warm instance sees the lock
    return await fn(touch);
  } finally {
    await unlock(log);
  }
}

/** Restores the email setting saved in the lock and removes the lock (also `--unlock`). */
export async function unlock(log: (line: string) => void = () => {}): Promise<boolean> {
  const db = admin.firestore();
  const lockRef = db.collection('config').doc(RESET_LOCK_DOC);
  const snap = await lockRef.get();
  if (!snap.exists) return false;
  const prev = snap.get('previousEmailLive');
  const emailRef = db.collection('config').doc('emailSettings');
  if (prev === true || prev === false) await emailRef.set({ live: prev }, { merge: true });
  else await emailRef.set({ live: admin.firestore.FieldValue.delete() }, { merge: true });
  await lockRef.delete();
  log(`reset lock off — email setting restored (${prev === true ? 'live' : 'test mode'})`);
  return true;
}

// ── Backup check ─────────────────────────────────────────────────────────────────

/** `--backup-done=gs://bucket/prefix`: a COMPLETE Firestore export, less than 24 h old. */
export async function checkBackup(uri: string, nowMs = Date.now()): Promise<string | null> {
  const m = /^gs:\/\/([^/]+)\/(.+?)\/?$/.exec(uri.trim());
  if (!m) return `--backup-done must be the export folder, e.g. gs://lanchai-app-backups/firestore-2026-11-30`;
  const [, bucketName, prefix] = m;
  try {
    const [files] = await admin.storage().bucket(bucketName).getFiles({ prefix: `${prefix}/` });
    const meta = files.find(f => f.name.endsWith('.overall_export_metadata'));
    if (!meta) return `No finished Firestore export in ${uri} (no .overall_export_metadata file).`;
    const created = Date.parse(String(meta.metadata.timeCreated ?? ''));
    if (!Number.isFinite(created) || nowMs - created > 24 * 3_600_000) return `The export in ${uri} is more than 24 h old — export again.`;
    return null;
  } catch (err) {
    return `Couldn't read ${uri}: ${(err as Error).message}`;
  }
}

// ── Output (never a renter's name, email or phone) ───────────────────────────────

export function describeReset(plan: ResetPlan): string {
  const anon = plan.authToDelete.filter(u => u.kind === 'anonymous').length;
  const pad = (s: string, n = 34) => s.padEnd(n);
  const lines = [
    `Project: ${plan.projectId}`,
    '',
    'ACCOUNTS',
    `  ADMINS — ${plan.keepAdminsListed ? 'keepAdmins from your choices' : 'no keepAdmins: every admin kept'}`,
    ...plan.allAdmins.map(a => `    ${plan.admins.includes(a.uid) ? 'KEEP  ' : 'DELETE'} ${a.uid} · ${a.role}${a.active ? '' : ' (inactive)'}`),
    `  KEEP   allow-list ${plan.keptAccounts.length}${plan.keptAccounts.length ? ` (${plan.keptAccounts.join(', ')})` : ''}`,
    `  DELETE Auth users ${plan.authToDelete.length} (${anon} guests, ${plan.authToDelete.length - anon} accounts)`,
    `  DELETE users docs ${plan.usersDocsToDelete.length} (with bag, favorites, loyaltyHistory)`,
    ...plan.profilesToClean.map(p => `  CLEAN  users/${p.uid}: ${[p.fields.length ? `remove ${p.fields.join(', ')}` : '', p.subcollections.length ? `empty ${p.subcollections.join(', ')}` : ''].filter(Boolean).join(' · ')}`),
    '',
    'FIRESTORE — DELETE',
    ...plan.deleteCounts.map(c => `  ${pad(c.path)} ${c.docs}`),
    ...plan.configToDelete.map(id => `  ${pad(`config/${id}`)} 1`),
    'FIRESTORE — KEEP',
    ...plan.keptCounts.map(c => `  ${pad(c.path)} ${c.docs}`),
    `  config docs: ${plan.configKept.join(', ') || '—'}`,
    '',
  ];
  for (const kind of CHOICE_KINDS) {
    const its = plan.items.filter(i => i.kind === kind);
    lines.push(`${kind.toUpperCase()} — keep ${its.filter(i => i.keep === true).length} · delete ${its.filter(i => i.keep === false).length} · undecided ${its.filter(i => i.keep === null || (!i.fromFile && !i.system)).length}`);
    for (const it of its) {
      const decision = it.keep === null ? 'DECIDE' : it.keep ? 'KEEP  ' : 'DELETE';
      const src = it.system ? 'system' : it.fromFile ? 'your choice' : 'suggested';
      const test = it.flags.length ? ` · ${it.flags.join(', ')}` : '';
      lines.push(`  ${decision} ${it.label} [${it.id}] (${src})${test}`);
    }
  }
  lines.push(`PRODUCTS RESET (kept) — ${plan.productResets.length}`);
  for (const p of plan.productResets) lines.push(`  ${p.name}: ${p.changes.join(', ')}`);
  lines.push(`PROMO CODES RESET (kept) — ${plan.promoResets.length}`);
  for (const c of plan.promoResets) lines.push(`  ${c.code}: used ${c.usedCount}, ${c.discountGivenLak} LAK given, ${c.uses} uses → 0`);
  lines.push('', 'STORAGE');
  for (const s of plan.storage) lines.push(`  ${pad(s.prefix, 22)} DELETE ${String(s.delete).padStart(5)} · KEEP ${s.keep}`);
  lines.push('', 'Order numbers: no counter (LNC-{YYMMDD}-{random}) — nothing to reset.');
  const blocks = blockers(plan);
  lines.push('', blocks.length ? `BLOCKERS (--run refuses) — ${blocks.length}` : 'No blockers.');
  for (const b of blocks) lines.push(`  ✗ ${b}`);
  return lines.join('\n');
}

/** Totals left to delete (0 everywhere after a successful run). */
export function leftToDelete(plan: ResetPlan): number {
  return plan.authToDelete.length + plan.usersDocsToDelete.length + plan.adminsToDelete.length
    + plan.deleteCounts.reduce((s, c) => s + c.docs, 0) + plan.configToDelete.length
    + plan.items.filter(i => i.keep === false).length + plan.storageToDelete.length
    + plan.productResets.length + plan.promoResets.length
    + plan.profilesToClean.length;
}
