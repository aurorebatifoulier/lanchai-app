import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as admin from 'firebase-admin';
import { clearFirestore, db, fft, fns } from './helpers';
import { sentEmails } from './setup';
import { sendEmail } from '../src/email/send';
import { trackJob } from '../src/jobHealth';
import { clearResetLockCache, resetInProgress } from '../src/resetLock';
import {
  planReset, runReset, blockers, choicesTemplate, describeReset, lockAndRun, leftToDelete, type ResetChoices,
} from '../scripts/prelaunchReset';

// Pre-launch reset (scripts/prelaunchReset.ts): the dry run changes nothing and blocks on
// anything undecided / unclassified / broken; the run deletes all activity + renter data,
// keeps config / admins / allow-list / chosen catalogue, and NOTHING goes out meanwhile
// (resetLock: triggers, jobs and emails paused; email setting restored even on failure).
// Emulators only.

const ADMIN = 'adminRst1';
const A = 'renterRst1';   // deleted
const K = 'renterRst2';   // allow-list (by email)
const GUEST = 'guestRst1';
const STAFF = 'staffRst1'; // admin NOT in keepAdmins → deleted like a renter
const bucket = () => admin.storage().bucket();
const put = (p: string) => bucket().file(p).save(Buffer.from('x'), { contentType: 'image/jpeg' });
const exists = async (p: string) => (await bucket().file(p).exists())[0];
const PRODUCT = { images: ['https://x/a.jpg'], pricePerDay: 10, retailPrice: 100, deposit: 50, description: 'd', status: 'published', stockLeft: 2 };

const CHOICES: ResetChoices = {
  keepAdmins: [ADMIN],
  keepAccounts: ['kept@example.com'],
  products: { p1: { keep: true }, p2: { keep: false } },
  collections: { c1: { keep: true }, c2: { keep: false } },
  homeSlides: { s1: { keep: true }, s2: { keep: false } },
  promoCodes: { WELCOME: { keep: true }, TEST50: { keep: false } },
};

before(async () => {
  await clearFirestore();
  const { users } = await admin.auth().listUsers(1000);
  if (users.length) await admin.auth().deleteUsers(users.map(u => u.uid));
  await bucket().deleteFiles({ force: true }).catch(() => {});
  const d = db();
  await admin.auth().createUser({ uid: ADMIN, email: 'owner@example.com', password: 'secret123' });
  await admin.auth().createUser({ uid: A, email: 'renter@example.com', password: 'secret123' });
  await admin.auth().createUser({ uid: K, email: 'kept@example.com', password: 'secret123' });
  await admin.auth().createUser({ uid: GUEST });
  await admin.auth().createUser({ uid: STAFF, email: 'staff@example.com', password: 'secret123' });
  await d.doc(`admins/${STAFF}`).set({ role: 'staff', active: true });
  await d.doc(`users/${STAFF}`).set({ firstName: 'Sam' });
  await d.doc(`admins/${ADMIN}`).set({ role: 'owner', active: true });
  await d.doc(`users/${ADMIN}`).set({ firstName: 'Ada', loyaltyPoints: 120, loyaltyTier: 'gold' });
  await d.doc(`users/${ADMIN}/favorites/p1`).set({ at: 1 });
  await d.doc(`users/${A}`).set({ firstName: 'Ren', loyaltyPoints: 40 });
  await d.doc(`users/${A}/loyaltyHistory/h1`).set({ delta: 40 });
  await d.doc(`users/${K}`).set({ firstName: 'Kim', phone: '+85620000001', idOnFile: true, coupons: [{ id: 'x' }] });
  await d.doc(`users/${K}/bag/b1`).set({ productId: 'p1' });
  // Activity
  await d.doc('reservations/LNC-1_1').set({ renterId: A, productId: 'p1', status: 'active' });
  await d.doc('reservationOccupancy/LNC-1_1').set({ productId: 'p1' });
  await d.doc(`bookingHolds/${A}`).set({ reasons: ['overdue'] });
  await d.doc(`notifications/${A}/items/n1`).set({ title: 'Hi' });
  await d.doc(`conversations/${A}/messages/m1`).set({ text: 'hello' });
  await d.doc('reviews/p1/reviews/LNC-1_1').set({ rating: 5 });
  await d.doc('claims/c1/notes/n1').set({ text: 'note' });
  await d.doc('incidents/i1').set({ text: 'x' });
  await d.doc('auditLog/a1').set({ action: 'handover' });
  await d.doc('rentalAgreements/LNC-1-x/internal/audit').set({ staff: 'Ada' });
  await d.doc(`promoGrants/WELCOME_${A}`).set({ uid: A });
  await d.doc(`referrals/${A}`).set({ by: K });
  await d.doc('jobHealth/lateReturnAlerts').set({ lastOkAt: 1 });
  // Config / kept
  await d.doc('config/shop').set({ openTime: '09:00' });
  await d.doc('config/emailHealth').set({ lastAlertAt: 1 });
  await d.doc('config/emailSettings').set({ live: true, redirectAllTo: 'inbox@example.com' });
  await d.doc('savedReplies/r1').set({ text: 'Thanks!' });
  // Catalogue
  await d.doc('products/p1').set({ ...PRODUCT, name: 'Camping tent', rentalCount: 3, reviewCount: 1, averageRating: 5, inRepairUnits: 1, pendingSettlementUnits: 1, rentalsByMonth: { '2026-10': 3 } });
  await d.doc('products/p1/stockAdjustments/s1').set({ field: 'inRepairUnits', delta: 1 });
  await d.doc('products/p2').set({ name: 'Test drill' });
  await d.doc('collections/c1').set({ title: 'Weekend by the river', published: true, productIds: ['p1'] });
  await d.doc('collections/c2').set({ title: 'Old pack', published: true, isPack: true, productIds: ['p2'], items: [{ productId: 'p2', qty: 1 }] });
  await d.doc('homeSlides/s1').set({ title: 'Rent it', imageUrl: 'https://x/s.jpg', published: true, link: { kind: 'product', id: 'p1' } });
  await d.doc('homeSlides/s2').set({ title: 'Example draft', published: false, link: { kind: 'none' } });
  await d.doc('promoCodes/WELCOME').set({ active: true, usedCount: 2, discountGivenLak: 50_000 });
  await d.doc(`promoCodes/WELCOME/uses/${A}`).set({ count: 1 });
  await d.doc('promoCodes/TEST50').set({ active: false });
  await d.doc('promoCodes/REFERRALWELCOME').set({ active: true, system: true, usedCount: 0 });
  // Storage
  for (const p of [`chat-images/${A}/1.jpg`, `idDocs/${K}/id.jpg`, 'rentalAgreements/LNC-1-x/agreement.pdf', 'reservations/LNC-1_1/handover/1.jpg',
    `profile-photos/${A}/me.jpg`, `profile-photos/${K}/me.jpg`, `profile-photos/${STAFF}/me.jpg`, `profile-photos/${ADMIN}/me.jpg`,
    'products/p1/a.jpg', 'products/p2/a.jpg', 'homeSlides/s1/a.jpg', 'homeSlides/s2/a.jpg', 'onboarding/s1p1/a.jpg']) await put(p);
});

test('dry run: inventory, suggestions, blockers — changes nothing', async () => {
  const plan = await planReset({});
  assert.deepEqual(plan.admins, [ADMIN, STAFF].sort(), 'no keepAdmins → every admin kept');
  assert.deepEqual(plan.adminsToDelete, []);
  assert.equal(plan.items.find(i => i.id === 'p2')!.suggestion, false, 'test-like product suggested for deletion');
  assert.equal(plan.items.find(i => i.id === 'p1')!.suggestion, true);
  assert.ok(plan.items.find(i => i.id === 'REFERRALWELCOME')!.system);
  assert.ok(blockers(plan).some(b => /not decided/.test(b)), 'nothing decided yet → blocked');
  const tpl = choicesTemplate(plan, {});
  assert.equal(tpl.products!.p2.keep, false);
  assert.equal(tpl.promoCodes!.REFERRALWELCOME, undefined, 'system codes are not a choice');
  const counts = Object.fromEntries(plan.deleteCounts.map(c => [c.path, c.docs]));
  assert.equal(counts.reservations, 1);
  assert.equal(counts['notifications/*/items'], 1);
  assert.equal(counts['claims/*/notes'], 1);
  assert.doesNotMatch(describeReset(plan), /renter@example\.com|kept@example\.com|\bRen\b|\bKim\b/, 'no personal data in the output');
  // Unclassified data blocks --run
  await db().doc('mystery/x').set({ a: 1 });
  await put('weird/file.txt');
  const p2 = await planReset(CHOICES);
  assert.ok(p2.unclassified.includes('Firestore collection "mystery"'));
  assert.ok(p2.unclassified.includes('Storage folder "weird/"'));
  await db().doc('mystery/x').delete();
  await bucket().file('weird/file.txt').delete();
  // Nothing changed
  assert.ok((await db().doc('reservations/LNC-1_1').get()).exists);
  assert.equal((await admin.auth().listUsers()).users.length, 5);
});

test('a kept pack listing a deleted product blocks --run', async () => {
  const plan = await planReset({ ...CHOICES, products: { p1: { keep: false }, p2: { keep: false } } });
  assert.ok(blockers(plan).some(b => /Broken reference: collection "Weekend by the river"/.test(b)));
  assert.ok(blockers(plan).some(b => /home slide "Rent it"/.test(b)));
  assert.deepEqual(blockers(await planReset(CHOICES)), []);
});

test('keepAdmins: shown in the dry run; empty or without an active owner blocks --run', async () => {
  const plan = await planReset(CHOICES);
  assert.deepEqual(plan.admins, [ADMIN]);
  assert.deepEqual(plan.adminsToDelete, [STAFF]);
  assert.ok(plan.authToDelete.some(u => u.uid === STAFF));
  assert.ok(plan.usersDocsToDelete.includes(STAFF));
  assert.match(describeReset(plan), new RegExp(`DELETE ${STAFF} · staff`));
  assert.match(describeReset(plan), new RegExp(`KEEP   ${ADMIN} · owner`));
  assert.deepEqual(choicesTemplate(plan, CHOICES).keepAdmins, [ADMIN]);
  assert.deepEqual(choicesTemplate(await planReset({}), {}).keepAdmins, [ADMIN, STAFF].sort(), 'default: every admin');
  assert.ok(blockers(await planReset({ ...CHOICES, keepAdmins: [] })).some(b => /keepAdmins is empty/.test(b)));
  assert.ok(blockers(await planReset({ ...CHOICES, keepAdmins: [STAFF] })).some(b => /No ACTIVE OWNER/.test(b)));
  assert.ok(blockers(await planReset({ ...CHOICES, keepAdmins: [ADMIN, 'nobody'] })).some(b => /"nobody" is not an admin/.test(b)));
  await db().doc(`admins/${ADMIN}`).update({ active: false });
  assert.ok(blockers(await planReset(CHOICES)).some(b => /No ACTIVE OWNER/.test(b)), 'an inactive owner does not count');
  await db().doc(`admins/${ADMIN}`).update({ active: true });
});

test('the email setting is restored and the lock removed even when the run fails', async () => {
  await assert.rejects(lockAndRun(async () => {
    assert.equal((await db().doc('config/emailSettings').get()).get('live'), false, 'test mode forced during the run');
    throw new Error('boom');
  }, { settleMs: 0 }), /boom/);
  assert.equal((await db().doc('config/emailSettings').get()).get('live'), true);
  assert.equal((await db().doc('config/resetLock').get()).exists, false);
});

test('run: deletes test data, keeps the chosen catalogue — and nothing goes out', async () => {
  const plan = await planReset(CHOICES);
  assert.deepEqual(blockers(plan), []);
  const emailsBefore = sentEmails.length;
  await lockAndRun(async () => {
    clearResetLockCache();
    assert.equal(await resetInProgress(), true);
    // An email (even a security one), a scheduled job and a trigger during the run: all paused.
    assert.equal(await sendEmail({ to: { email: 'renter@example.com' }, subject: 's', html: 'h', text: 't', tag: 't', security: true }), 'paused');
    let ran = false;
    await trackJob('lateReturnAlerts', async () => { ran = true; });
    assert.equal(ran, false);
    const claim = { renterId: A, status: 'open' };
    await (fft.wrap(fns.notifyClaimFiled) as unknown as (e: unknown) => Promise<unknown>)({
      data: fft.makeChange(fft.firestore.makeDocumentSnapshot(null as never, 'claims/new1'), fft.firestore.makeDocumentSnapshot(claim, 'claims/new1')),
      params: { claimId: 'new1' },
    });
    assert.equal((await db().collection(`notifications/${ADMIN}/items`).get()).size, 0, 'no admin notification');
    await runReset(plan);
  }, { settleMs: 0 });
  clearResetLockCache();
  assert.equal(sentEmails.length, emailsBefore, 'no email reached Brevo');
  assert.equal((await db().collectionGroup('items').get()).size, 0, 'no notification left');
  assert.equal((await db().doc('jobHealth/lateReturnAlerts').get()).exists, false);
  assert.equal((await db().doc('config/emailSettings').get()).get('live'), true, 'email setting restored');
  assert.equal((await db().doc('config/resetLock').get()).exists, false);

  const d = db();
  // Accounts
  assert.deepEqual((await admin.auth().listUsers()).users.map(u => u.uid).sort(), [ADMIN, K].sort());
  assert.equal((await d.doc(`users/${A}`).get()).exists, false);
  assert.deepEqual((await d.doc(`users/${ADMIN}`).get()).data(), { firstName: 'Ada' });
  assert.deepEqual((await d.doc(`users/${K}`).get()).data(), { firstName: 'Kim', phone: '+85620000001' });
  assert.equal((await d.collection(`users/${K}/bag`).get()).size, 0);
  assert.equal((await d.collection(`users/${ADMIN}/favorites`).get()).size, 0);
  // Activity
  for (const p of ['reservations', 'reservationOccupancy', 'bookingHolds', 'reviews', 'claims', 'incidents', 'auditLog', 'rentalAgreements', 'promoGrants', 'referrals', 'jobHealth']) {
    assert.equal((await d.collection(p).listDocuments()).length, 0, p);
  }
  assert.equal((await d.collectionGroup('messages').get()).size, 0);
  assert.equal((await d.doc('config/emailHealth').get()).exists, false);
  // Kept
  assert.ok((await d.doc('config/shop').get()).exists);
  assert.ok((await d.doc('savedReplies/r1').get()).exists);
  assert.ok((await d.doc(`admins/${ADMIN}`).get()).exists);
  assert.equal((await d.doc(`admins/${STAFF}`).get()).exists, false, 'admin not in keepAdmins deleted');
  assert.equal((await d.doc(`users/${STAFF}`).get()).exists, false);
  assert.equal(await exists(`profile-photos/${STAFF}/me.jpg`), false);
  const p1 = (await d.doc('products/p1').get()).data()!;
  assert.equal(p1.name, 'Camping tent');
  assert.equal(p1.stockLeft, 2);
  for (const k of ['inRepairUnits', 'pendingSettlementUnits', 'lostUnits', 'rentalCount', 'reviewCount']) assert.equal(p1[k], 0, k);
  assert.equal(p1.averageRating, undefined);
  assert.equal(p1.rentalsByMonth, undefined);
  assert.equal((await d.collection('products/p1/stockAdjustments').get()).size, 0, 'stock log cleared');
  assert.equal((await d.doc('products/p2').get()).exists, false);
  assert.ok((await d.doc('collections/c1').get()).exists);
  assert.equal((await d.doc('collections/c2').get()).exists, false);
  assert.ok((await d.doc('homeSlides/s1').get()).exists);
  assert.equal((await d.doc('homeSlides/s2').get()).exists, false);
  const welcome = (await d.doc('promoCodes/WELCOME').get()).data()!;
  assert.equal(welcome.usedCount, 0); assert.equal(welcome.discountGivenLak, 0); assert.equal(welcome.active, true);
  assert.equal((await d.collection('promoCodes/WELCOME/uses').get()).size, 0);
  assert.equal((await d.doc('promoCodes/TEST50').get()).exists, false);
  assert.ok((await d.doc('promoCodes/REFERRALWELCOME').get()).exists);
  // Storage
  for (const p of [`chat-images/${A}/1.jpg`, `idDocs/${K}/id.jpg`, 'rentalAgreements/LNC-1-x/agreement.pdf', 'reservations/LNC-1_1/handover/1.jpg',
    `profile-photos/${A}/me.jpg`, 'products/p2/a.jpg', 'homeSlides/s2/a.jpg']) assert.equal(await exists(p), false, p);
  for (const p of [`profile-photos/${K}/me.jpg`, `profile-photos/${ADMIN}/me.jpg`, 'products/p1/a.jpg', 'homeSlides/s1/a.jpg', 'onboarding/s1p1/a.jpg']) assert.ok(await exists(p), p);
  // A second inventory finds nothing left to delete
  assert.equal(leftToDelete(await planReset(CHOICES)), 0);
});
