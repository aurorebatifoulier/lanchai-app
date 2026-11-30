// Pre-launch reset: nothing goes out while config/resetLock is set (functions/src/resetLock.ts),
// and the "looks like test" suggestions of the dry run (functions/scripts/prelaunchReset.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resetLockActive } from '../../functions/src/resetLock';
import {
  productFlags, collectionFlags, slideFlags, promoFlags, collectionProductIds,
} from '../../functions/scripts/prelaunchReset';

const SRC = path.resolve(__dirname, '../../functions/src');
function sources(): { file: string; src: string }[] {
  const out: { file: string; src: string }[] = [];
  const walk = (dir: string) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) { if (f !== 'shared') walk(p); } else if (f.endsWith('.ts')) out.push({ file: p, src: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(SRC);
  return out;
}

test('every Firestore trigger returns at once during a reset', () => {
  let n = 0;
  for (const { file, src } of sources()) {
    for (const m of src.matchAll(/export const (\w+) = onDocument(Written|Deleted|Created|Updated)\(/g)) {
      n++;
      const body = src.slice(m.index!, m.index! + 400);
      assert.match(body, /async event => \{\n\s+if \(await resetInProgress\(\)\) return;/, `${m[1]} (${path.basename(file)}) must start with: if (await resetInProgress()) return;`);
    }
  }
  assert.ok(n >= 19, `found only ${n} triggers`);
});

test('sendEmail and scheduled jobs pause during a reset', () => {
  const send = fs.readFileSync(path.join(SRC, 'email/send.ts'), 'utf8');
  assert.match(send, /if \(await resetInProgress\(\)\) \{[\s\S]{0,200}return 'paused';/);
  const jobs = fs.readFileSync(path.join(SRC, 'jobHealth.ts'), 'utf8');
  assert.match(jobs, /if \(await resetInProgress\(\)\) \{[\s\S]{0,200}return;/);
});

test('the lock is active only while set and not expired', () => {
  assert.equal(resetLockActive(null, 1000), false);
  assert.equal(resetLockActive({ active: true, expiresAtMs: 2000 }, 1000), true);
  assert.equal(resetLockActive({ active: true, expiresAtMs: 500 }, 1000), false, 'a crashed run never mutes the shop for good');
  assert.equal(resetLockActive({ active: false, expiresAtMs: 2000 }, 1000), false);
});

test('looks like test: products', () => {
  const real = { name: 'Camping tent (4 people)', images: ['a.jpg'], pricePerDay: 10, retailPrice: 120, deposit: 50, description: 'Big', status: 'published', stockLeft: 2 };
  assert.deepEqual(productFlags(real), { strong: [], weak: [] });
  assert.deepEqual(productFlags({ ...real, name: 'Test drill' }).strong, ['test-like name']);
  assert.deepEqual(productFlags({ ...real, images: [], pricePerDay: 0 }).strong, ['no photo', 'no daily price']);
  assert.deepEqual(productFlags({ ...real, retailPrice: 0, status: 'draft' }), { strong: [], weak: ['no retail value', 'draft'] });
  assert.equal(productFlags({ ...real, name: 'Contest speaker' }).strong.length, 0, 'whole words only');
});

test('looks like test: collections / packs, slides, promo codes', () => {
  const now = Date.parse('2026-11-30T00:00:00Z');
  const c = { title: 'Weekend by the river', published: true, productIds: ['a'], items: [{ productId: 'b', qty: 1 }] };
  assert.deepEqual(collectionProductIds(c), ['a', 'b']);
  assert.deepEqual(collectionFlags(c, new Set(), now).strong, []);
  assert.deepEqual(collectionFlags(c, new Set(['a', 'b']), now).strong, ['all its products deleted']);
  assert.deepEqual(collectionFlags(c, new Set(['a']), now).weak, ['1 product(s) deleted']);
  assert.deepEqual(collectionFlags({ ...c, published: false, productIds: [], items: [] }, new Set(), now).strong, ['unpublished', 'no products']);
  const s = { title: 'Rent the weekend', imageUrl: 'https://x', published: true, link: { kind: 'product', id: 'a' } };
  assert.deepEqual(slideFlags(s, { products: new Set(), collections: new Set() }, now).strong, []);
  assert.deepEqual(slideFlags({ ...s, imageUrl: '' }, { products: new Set(['a']), collections: new Set() }, now).strong, ['no photo', 'links to a deleted product']);
  assert.deepEqual(promoFlags('WELCOME10', { active: true, validTo: '2026-12-31' }, '2026-11-30').strong, []);
  assert.deepEqual(promoFlags('TEST50', { active: false, validTo: '2026-11-01' }, '2026-11-30').strong, ['test-like code', 'inactive', 'expired']);
});
