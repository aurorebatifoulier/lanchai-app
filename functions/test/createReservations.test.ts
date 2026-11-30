// createReservations: every frozen figure is recomputed server-side; one discount per
// booking; tier lock; stock race; idempotency; Vientiane opening-hours slots; holds / ID.
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fns, fft, call, rejects, db, set, UID, RATE, vteSlot, seedBookingWorld } from './helpers';

const book = (uid: string, items: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  call(fns.createReservations, { items, ...extra }, uid);
const line = (productId = 'tent', days = 3, quantity = 1, extra: Record<string, unknown> = {}) =>
  ({ productId, pickupAtMs: vteSlot(2, '10:00'), returnAtMs: vteSlot(2 + days, '10:00'), quantity, ...extra });

beforeEach(seedBookingWorld);

describe('prices are server-computed', () => {
  test('fake client figures are ignored; tier rate, total and per-unit deposit frozen', async () => {
    const r = await book(UID.A, [line('kayak', 3, 2, { total: 1, pricePerDay: 1, deposit: 0, subtotal: 1 })], { total: 1, deposit: 0 });
    const res = (await db().doc(`reservations/${r.reservationIds[0]}`).get()).data()!;
    assert.equal(res.durationDays, 3);
    assert.equal(res.pricePerDay, 8 * RATE);              // 3–6 day tier, USD → LAK
    assert.equal(res.subtotal, 8 * RATE * 3 * 2);
    assert.equal(res.total, res.subtotal);
    assert.equal(res.depositPerUnit, 50 * RATE);          // tourist 100%
    assert.equal(res.deposit, 50 * RATE * 2);             // PER UNIT × quantity
    assert.equal(res.status, 'pending_payment');
    assert.equal(res.renterId, UID.A);
    assert.match(res.pickupLabel, /· 10:00$/);            // Vientiane time label
  });
  test('floors (2 USD for 1–2 days, 1 USD longer) and "a longer rental never costs less" on the server', async () => {
    await db().doc('products/kayak').update({ pricePerDay: 0.33, price3to6: 0.28, price7to13: 0.24, price14to29: 0.22, price30plus: 0.19 });
    const two = (await db().doc(`reservations/${(await book(UID.A, [line('kayak', 2, 1)])).reservationIds[0]}`).get()).data()!;
    assert.equal(two.pricePerDay, 2 * RATE);              // 1–2 days: 2 USD floor, not 0.33
    assert.equal(two.subtotal, 2 * RATE * 2);
    const three = (await db().doc(`reservations/${(await book(UID.B, [line('kayak', 3, 2)])).reservationIds[0]}`).get()).data()!;
    assert.equal(three.pricePerDay, 1 * RATE);            // 3–6 days: 1 USD floor
    assert.equal(three.subtotal, 2 * RATE * 2 * 2, '3 days never cost less than 2 days (4 USD), × 2');
  });
  test('weekly product: whole weeks only, price per week frozen, minimum from config, week ÷ 7 for late fees', async () => {
    await db().doc('products/kayak').update({ rentalMode: 'weekly', pricePerWeek: 3 });
    await rejects(book(UID.A, [line('kayak', 10, 1)]), 'failed-precondition', 'whole-weeks');
    const r = await book(UID.A, [line('kayak', 14, 1)]);
    const res = (await db().doc(`reservations/${r.reservationIds[0]}`).get()).data()!;
    assert.deepEqual([res.rentalMode, res.durationWeeks, res.pricePerWeek, res.subtotal], ['weekly', 2, 3 * RATE, 2 * 3 * RATE]);
    assert.equal(res.pricePerDay, 10_000, 'late-fee base: 3 USD ÷ 7 = 8,571 LAK → 10,000');
    await db().doc('config/pricing').update({ minPricePerWeekUsd: 5 });
    const r2 = await book(UID.B, [line('kayak', 7, 1)]);
    assert.equal((await db().doc(`reservations/${r2.reservationIds[0]}`).get()).get('pricePerWeek'), 5 * RATE, 'weekly minimum from config');
  });
  test('rental capped at config/pricing.rentalCapPct of the value × quantity, frozen on the booking', async () => {
    await db().doc('products/kayak').update({ retailPrice: 20 });   // 60% = 12 USD = 240,000 LAK
    const r = await book(UID.A, [line('kayak', 10, 2)]);
    const res = (await db().doc(`reservations/${r.reservationIds[0]}`).get()).data()!;
    assert.equal(res.pricePerDay, 6 * RATE);               // 7–13 day tier, unchanged
    assert.equal(res.subtotal, 240_000 * 2);               // not 6 × 20,000 × 10 × 2
    assert.equal(res.rentalCapped, true);
    assert.equal(res.rentalCapPct, 60);
    await db().doc('config/pricing').update({ rentalCapPct: 50 });
    const r2 = await book(UID.B, [line('kayak', 10, 1)]);
    assert.equal((await db().doc(`reservations/${r2.reservationIds[0]}`).get()).get('subtotal'), 200_000, 'cap % from config');
  });
  test('resident deposit percentage comes from config, not the client', async () => {
    const r = await book(UID.B, [line('kayak', 1, 1)], { depositPercent: 0 });
    const res = (await db().doc(`reservations/${r.reservationIds[0]}`).get()).data()!;
    assert.equal(res.depositPerUnit, 25 * RATE);          // resident 50% of 50 USD
  });
  test('loyalty coupon % from config by tier (the stored 99% is ignored)', async () => {
    const r = await book(UID.A, [line('kayak', 1)], { couponId: 'cpn1' });
    const res = (await db().doc(`reservations/${r.reservationIds[0]}`).get()).data()!;
    assert.equal(res.couponApplied.percent, 5);
    assert.equal(res.total, Math.round(res.subtotal * 0.95));
    const coupons = (await db().doc(`users/${UID.A}`).get()).get('coupons');
    assert.equal(coupons[0].used, true);
    await rejects(book(UID.A, [line('kayak', 1)], { couponId: 'cpn1' }), 'failed-precondition', 'coupon-invalid'); // used once
  });
});

describe('discounts: one per booking', () => {
  test('coupon + promo together refused', async () => {
    await set('promoCodes/SUMMER10', { code: 'SUMMER10', type: 'percent', value: 10, active: true, usedCount: 0, discountGivenLak: 0 });
    await rejects(book(UID.A, [line()], { couponId: 'cpn1', promoCode: 'SUMMER10' }), 'failed-precondition', 'one-discount');
  });
  test('promo applied server-side and counted', async () => {
    await set('promoCodes/SUMMER10', { code: 'SUMMER10', type: 'percent', value: 10, active: true, usedCount: 0, discountGivenLak: 0, maxUsesPerRenter: 1 });
    const r = await book(UID.A, [line('kayak', 1)], { promoCode: 'summer10' });
    const res = (await db().doc(`reservations/${r.reservationIds[0]}`).get()).data()!;
    assert.equal(res.promoApplied.discountAmount, Math.round(res.subtotal * 0.1));
    assert.equal((await db().doc('promoCodes/SUMMER10').get()).get('usedCount'), 1);
    await rejects(book(UID.A, [line('kayak', 1)], { promoCode: 'SUMMER10' }), 'failed-precondition', 'promo-invalid'); // per-renter limit
  });
});

describe('packs: pack price server-side', () => {
  // Kayak × 2 + tent × 1, 10% — the rental only.
  const seedPack = (extra: Record<string, unknown> = {}) => set('collections/river', {
    title: 'River day', isPack: true, published: true, packDiscountPct: 10,
    items: [{ productId: 'kayak', qty: 2 }, { productId: 'tent', qty: 1 }], productIds: ['kayak', 'tent'], ...extra,
  });
  const lines = async (r: { reservationIds: string[] }) =>
    Promise.all(r.reservationIds.map(async id => (await db().doc(`reservations/${id}`).get()).data()!));

  test('complete pack, same dates, full quantities → discount on the rental, deposits unchanged', async () => {
    await seedPack();
    const plain = await lines(await book(UID.B, [line('kayak', 3, 1)]));    // reference deposit / unit
    const r = await book(UID.A, [line('kayak', 3, 2), line('tent', 3, 1)], { packId: 'river' });
    const [k, t] = await lines(r);
    assert.equal(k.packApplied.packId, 'river');
    assert.equal(k.packApplied.percent, 10);
    assert.equal(k.total, k.subtotal - k.packApplied.discountAmount);
    assert.equal(k.packApplied.discountAmount + t.packApplied.discountAmount, Math.round((k.subtotal + t.subtotal) * 0.1));
    assert.equal(k.deposit, 50 * RATE * 2);                                 // never discounted
    assert.equal(t.deposit, 50 * RATE);
    assert.ok(plain[0].depositPerUnit > 0);
  });
  test('incomplete pack (missing item / short quantity / other dates / unpublished) → pack-invalid', async () => {
    await seedPack();
    await rejects(book(UID.A, [line('kayak', 3, 2)], { packId: 'river' }), 'failed-precondition', 'pack-invalid');
    await rejects(book(UID.A, [line('kayak', 3, 1), line('tent', 3, 1)], { packId: 'river' }), 'failed-precondition', 'pack-invalid');
    await rejects(book(UID.A, [line('kayak', 3, 2), line('tent', 4, 1)], { packId: 'river' }), 'failed-precondition', 'pack-invalid');
    await seedPack({ published: false });
    await rejects(book(UID.A, [line('kayak', 3, 2), line('tent', 3, 1)], { packId: 'river' }), 'failed-precondition', 'pack-invalid');
    await rejects(book(UID.A, [line('kayak', 3, 2), line('tent', 3, 1)], { packId: 'nope' }), 'failed-precondition', 'pack-invalid');
  });
  test('one discount per booking: pack + coupon, pack + promo refused', async () => {
    await seedPack();
    await set('promoCodes/SUMMER10', { code: 'SUMMER10', type: 'percent', value: 10, active: true, usedCount: 0, discountGivenLak: 0 });
    const both = [line('kayak', 3, 2), line('tent', 3, 1)];
    await rejects(book(UID.A, both, { packId: 'river', couponId: 'cpn1' }), 'failed-precondition', 'one-discount');
    await rejects(book(UID.A, both, { packId: 'river', promoCode: 'SUMMER10' }), 'failed-precondition', 'one-discount');
  });
  test('cancelling one item removes the pack price from the others (trigger, idempotent)', async () => {
    await seedPack();
    const r = await book(UID.A, [line('kayak', 3, 2), line('tent', 3, 1)], { packId: 'river' });
    const [kId, tId] = r.reservationIds;
    const before = (await db().doc(`reservations/${tId}`).get()).data()!;
    await db().doc(`reservations/${tId}`).update({ status: 'cancelled', cancelledBy: 'renter' });
    const after = (await db().doc(`reservations/${tId}`).get()).data()!;
    const fire = () => (fft.wrap(fns.removeBrokenPackDiscount) as unknown as (e: unknown) => Promise<unknown>)({
      data: fft.makeChange(
        fft.firestore.makeDocumentSnapshot(before, `reservations/${tId}`),
        fft.firestore.makeDocumentSnapshot(after, `reservations/${tId}`),
      ),
      params: { reservationId: tId },
    });
    await fire();
    await fire(); // delivered twice → same result
    const k = (await db().doc(`reservations/${kId}`).get()).data()!;
    assert.equal(k.total, k.subtotal);
    assert.ok(k.packApplied.removedAt);
    assert.equal(k.packApplied.removedReason, 'item-cancelled');
  });
});

describe('access + stock', () => {
  test('tier-locked product refused for a silver renter', async () => {
    await rejects(book(UID.A, [line('goldOnly')]), 'failed-precondition', 'access-restricted');
  });
  test('draft / archived product refused', async () => {
    await set('products/tent', { status: 'draft' });
    await rejects(book(UID.A, [line('tent')]), 'failed-precondition', 'product-unavailable');
  });
  test('stock race: two renters, last unit, same dates → exactly one booking', async () => {
    const results = await Promise.allSettled([book(UID.A, [line('tent')]), book(UID.B, [line('tent')])]);
    const okCount = results.filter(r => r.status === 'fulfilled').length;
    assert.equal(okCount, 1, JSON.stringify(results.map(r => r.status === 'rejected' ? (r.reason as { details?: unknown }).details : 'ok')));
    const all = await db().collection('reservations').where('productId', '==', 'tent').get();
    assert.equal(all.size, 1);
  });
  test('a range spanning a day with no free unit is refused; the days before still book', async () => {
    // Last tent booked for days 5 → 6; a 2 → 8 range crosses it.
    await book(UID.B, [line('tent', 1, 1, { pickupAtMs: vteSlot(5, '10:00'), returnAtMs: vteSlot(6, '10:00') })]);
    await rejects(book(UID.A, [line('tent', 6)]), 'failed-precondition', 'slot-unavailable');
    const ok = await book(UID.A, [line('tent', 1)]); // 2 → 3, before it (buffer included)
    assert.equal(ok.reservationIds.length, 1);
  });
  test('quantity above stock refused', async () => {
    await rejects(book(UID.A, [line('kayak', 1, 4)]), 'failed-precondition', 'slot-unavailable');
  });
});

describe('idempotency', () => {
  test('same requestId twice (sequential and concurrent) → ONE order', async () => {
    const first = await book(UID.A, [line('kayak')], { requestId: 'attempt-0001' });
    const again = await book(UID.A, [line('kayak')], { requestId: 'attempt-0001' });
    assert.equal(again.orderId, first.orderId);
    assert.equal(again.replayed, true);
    const both = await Promise.all([
      book(UID.B, [line('kayak')], { requestId: 'attempt-0002' }),
      book(UID.B, [line('kayak')], { requestId: 'attempt-0002' }),
    ]);
    assert.equal(both[0].orderId, both[1].orderId);
    const mine = await db().collection('reservations').where('renterId', '==', UID.B).get();
    assert.equal(mine.size, 1);
  });
});

describe('Vientiane time slots + account checks', () => {
  test('outside opening hours (Vientiane) or too soon → refused; valid slot accepted', async () => {
    await rejects(book(UID.A, [{ ...line(), pickupAtMs: vteSlot(2, '08:00') }]), 'failed-precondition', 'invalid-slot');
    await rejects(book(UID.A, [{ ...line(), returnAtMs: vteSlot(5, '19:45') }]), 'failed-precondition', 'invalid-slot'); // after last slot 19:30
    await rejects(book(UID.A, [{ ...line(), pickupAtMs: vteSlot(2, '10:10') }]), 'failed-precondition', 'invalid-slot'); // not a 30-min step
    await rejects(book(UID.A, [{ ...line(), pickupAtMs: Date.now() + 30 * 60_000 }]), 'failed-precondition', 'too-soon');
    await rejects(book(UID.A, [{ ...line(), returnAtMs: vteSlot(1, '10:00') }]), 'failed-precondition', 'invalid-dates');
    const r = await book(UID.A, [{ ...line('kayak'), pickupAtMs: vteSlot(2, '09:00'), returnAtMs: vteSlot(3, '19:30') }]);
    assert.ok(r.orderId.startsWith('LNC-'));
  });
  test('booking hold, missing phone, missing ID, unapproved business → refused', async () => {
    await set(`bookingHolds/${UID.A}`, { reasons: ['overdue'] });
    await rejects(book(UID.A, [line('kayak')]), 'failed-precondition', 'account-on-hold');
    await db().doc(`users/${UID.B}`).update({ phone: null });
    await rejects(book(UID.B, [line('kayak')]), 'failed-precondition', 'phone-required');
    await db().doc(`users/${UID.B}`).update({ phone: '+8562099999999' });
    await db().doc(`identityChecks/${UID.B}`).delete();
    await rejects(book(UID.B, [line('kayak')]), 'failed-precondition', 'id-required');
    await db().doc(`users/${UID.BIZ}`).update({ btobStatus: 'pending_approval' });
    await rejects(book(UID.BIZ, [line('kayak')]), 'failed-precondition', 'account-pending');
  });
});
