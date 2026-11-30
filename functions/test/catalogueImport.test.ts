import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as admin from 'firebase-admin';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearFirestore, db } from './helpers';
import { planImport, runImport, reviewCsv } from '../scripts/catalogueImport';

// Catalogue import (scripts/catalogueImport.ts) on a generated mini catalogue: the dry run
// writes nothing; the run creates DRAFTS with 4:5 photos + thumbs; a re-run updates the
// same docs, keeps what the admin changed (status, stock) and doesn't re-upload unchanged
// photos. Emulators only.

/* eslint-disable @typescript-eslint/no-require-imports */
const JSZip = require('jszip');
const sharp = require('sharp');
const ExcelJS = require('exceljs');
/* eslint-enable @typescript-eslint/no-require-imports */

const bucket = () => admin.storage().bucket();
let DIR = '';

async function docx(file: string, paragraphs: string[]) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map(p => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
}
const sheet = (name: string, cat: string, ref: string, content: string[]) => [
  'PRODUCT IDENTIFICATION', `Product Name: ${name}`, `Category: ${cat}`, 'Brand: ACME', 'Model: M1', `Internal Reference Code: ${ref}`,
  'PRODUCT OVERVIEW', `${name} for testing. It is used in tests.`,
  'TECHNICAL SPECIFICATIONS', '● Weight: Approx. 1 kg', '● Year of Purchase: 2026',
  'RENTAL CONTENT', ...content.map(c => `● ${c}`),
  'AUTHORIZED USE', 'Use with care.', 'CARE & MAINTENANCE REQUIREMENTS', 'Keep dry',
];
async function png(file: string, color: string, w = 300, h = 400) {
  await sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toFile(file);
}
function folder(...parts: string[]) {
  const d = path.join(DIR, ...parts);
  mkdirSync(d, { recursive: true });
  return d;
}

before(async () => {
  await clearFirestore();
  await bucket().deleteFiles({ force: true }).catch(() => {});
  DIR = mkdtempSync(path.join(tmpdir(), 'lanchai-cat-'));
  // Single product with 2 photos
  const g = folder('PHOTOS', 'GAMES', 'LOC-GAM-001 - Game');
  await docx(path.join(g, 'PRODUCT TECHNICAL Test Game_ LOC-GAM-001.docx'), sheet('Test Game', 'GAMES', 'LOC-GAM-001', ['100 Cards', 'Rules Booklet']));
  mkdirSync(path.join(g, 'PHOTOS APP'));
  await png(path.join(g, 'PHOTOS APP', 'LOC-GAM-001(1).png'), '#ff0000');
  await png(path.join(g, 'PHOTOS APP', 'LOC-GAM-001.png'), '#00ff00');
  // Bundle: one sheet copied in 2 folders, photos in the 2nd item's folder
  const h = folder('PHOTOS', 'HOME', 'LOC-HOM-001 - Bed');
  const o = folder('PHOTOS 2', 'OUTDOOR', 'LOC-OUT-001 - Duvet');
  for (const d of [h, o]) await docx(path.join(d, 'PRODUCT TECHNICAL Duo Set_ LOC-HOM-001+LOC-OUT-001.docx'), sheet('Duo Set', 'HOME / OUTDOOR', 'LOC-HOM-001 / LOC-OUT-001', ['Air Mattress', 'Travel Duvet']));
  mkdirSync(path.join(o, 'PHOTOS APP'));
  await png(path.join(o, 'PHOTOS APP', 'duo.png'), '#0000ff', 400, 300);
  // Skipped: a sheet without photos, photos without a sheet
  const t = folder('PHOTOS', 'TOOLS', 'LOC-TOO-001 - Drill');
  await docx(path.join(t, 'PRODUCT TECHNICAL Drill_ LOC-TOO-001.docx'), sheet('Drill', 'TOOLS', 'LOC-TOO-001', ['Drill']));
  const k = folder('PHOTOS', 'KIDS', 'LOC-KID-001 - Stroller', 'PHOTOS APP');
  await png(path.join(k, 'stroller.png'), '#ffffff');
  // xlsx PARC_LOCATION (same layout as the real one: header row + tier sub-header)
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('PARC_LOCATION');
  const put = (r: number, cells: Record<string, unknown>) => { for (const [c, v] of Object.entries(cells)) ws.getCell(`${c}${r}`).value = v; };
  put(4, { B: 'ITEM ID', C: 'CATEGORY', D: 'ITEM NAME', E: 'BRAND / MODEL', N: 'RENTAL PRICE / DAY', S: 'RENTAL PRICE / DAY', X: 'CAUTION \nBtoC', Z: 'ESTIMATION REPLACEMENT VALUE' });
  put(5, { N: '1 - 2', O: '3 - 6', P: '7 - 13', Q: '14 - 29', R: '30 +', X: 'Résidents\n70%', Y: 'Tourist\n100%' });
  const line = (r: number, id: string, cat: string, name: string, k: number) =>
    put(r, { B: id, C: cat, D: name, E: `ACME / ${name}`, N: 5.123 * k, O: 4 * k, P: 3 * k, Q: 2 * k, R: 1 * k, X: 70 * k, Y: 100 * k, Z: 120 * k });
  line(6, 'LOC-GAM-001', 'GAMES', 'Game', 1);
  line(7, 'LOC-HOM-001', 'HOME', 'Air mattress', 2);
  line(8, 'LOC-OUT-001', 'OUTDOOR', 'Travel duvet', 1);
  line(9, 'LOC-TOO-001', 'TOOLS', 'Drill', 3);
  line(10, 'LOC-KID-001', 'KIDS', 'Stroller', 1);
  line(11, 'LOC-KID-002', 'KIDS', 'Car seat', 1);
  await wb.xlsx.writeFile(path.join(DIR, 'LANCHAI_PARC DE LOCATION_test.xlsx'));
});

test('dry run: only sheet + photo products, skipped listed, nothing written', async () => {
  const plan = await planImport(DIR, { withFirestore: true });
  assert.deepEqual(plan.products.map(p => p.id).sort(), ['loc-gam-001', 'loc-hom-001-out-001']);
  const duo = plan.products.find(p => p.id === 'loc-hom-001-out-001')!;
  assert.equal(duo.data.pricePerDay, Math.round(5.123 * 3 * 100) / 100, 'bundle = sum of its items, USD to the cent');
  assert.equal(duo.data.deposit, 300, 'tourist 100 % column');
  assert.equal(duo.data.retailPrice, 360);
  assert.deepEqual(duo.data.categories, ['home', 'outdoor']);
  assert.deepEqual(duo.data.whatsIncluded, ['1 × Air mattress', '1 × Travel duvet']);
  const game = plan.products.find(p => p.id === 'loc-gam-001')!;
  assert.deepEqual(game.photos.map(p => p.name), ['LOC-GAM-001.png', 'LOC-GAM-001(1).png'], 'plain name first');
  const reasons = Object.fromEntries(plan.skipped.map(s => [s.ids.join('+'), s.reason]));
  assert.equal(reasons['LOC-TOO-001'], 'sheet but no photo in PHOTOS APP');
  assert.equal(reasons['LOC-KID-001'], 'photos but no technical sheet');
  assert.equal(reasons['LOC-KID-002'], 'no sheet, no photo');
  assert.match(reviewCsv(plan), /LOC-HOM-001 \+ LOC-OUT-001/);
  assert.equal((await db().collection('products').get()).size, 0);
});

test('run creates drafts with 4:5 photos; a re-run never overwrites, only fills empty fields', async () => {
  const res = await runImport(await planImport(DIR, { withFirestore: true }));
  assert.deepEqual([res.created, res.filled, res.unchanged, res.photos], [2, 0, 0, 3]);
  const g = (await db().doc('products/loc-gam-001').get()).data()!;
  assert.equal(g.status, 'draft');
  assert.equal(g.stockLeft, 1);
  assert.equal(g.images.length, 2);
  assert.equal(g.thumbs.length, 2);
  assert.match(g.images[0], /\/o\/products%2Floc-gam-001%2Fimport-1\.jpg\?alt=media&token=/);
  assert.deepEqual(g.locIds, ['LOC-GAM-001']);
  const [full] = await bucket().file('products/loc-gam-001/import-1.jpg').download();
  const meta = await sharp(full).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width! * 5, meta.height! * 4, '4:5');
  const [first] = await sharp(full).raw().toBuffer({ resolveWithObject: true }).then((r: { data: Buffer }) => [r.data]);
  assert.ok(first[1] > 200 && first[0] < 50, 'the plain-name (green) photo comes first');

  // The owner edits the products in the admin; a re-run must never overwrite them —
  // it only fills perfectFor / keyFeatures while they are empty.
  await db().doc('products/loc-gam-001').update({
    status: 'published', stockLeft: 3, name: 'My game', pricePerDay: 9, perfectFor: ['Mine'], keyFeatures: [{ icon: 'users', text: 'Mine' }],
  });
  await png(path.join(DIR, 'PHOTOS 2', 'OUTDOOR', 'LOC-OUT-001 - Duvet', 'PHOTOS APP', 'duo.png'), '#123456', 400, 300); // changed photo
  const plan2 = await planImport(DIR, { withFirestore: true });
  for (const p of plan2.products) Object.assign(p.data, { perfectFor: ['Guests staying over'], keyFeatures: [{ icon: 'package', text: 'Duvet included' }], name: 'Import name', pricePerDay: 1 });
  const again = await runImport(plan2);
  assert.deepEqual([again.created, again.filled, again.unchanged, again.photos], [0, 1, 1, 0]);
  const g2 = (await db().doc('products/loc-gam-001').get()).data()!;
  assert.deepEqual([g2.status, g2.stockLeft, g2.name, g2.pricePerDay, g2.perfectFor], ['published', 3, 'My game', 9, ['Mine']], 'admin edits kept');
  assert.deepEqual(g2.images, g.images);
  const duo = (await db().doc('products/loc-hom-001-out-001').get()).data()!;
  assert.deepEqual(duo.perfectFor, ['Guests staying over']);
  assert.deepEqual(duo.keyFeatures, [{ icon: 'package', text: 'Duvet included' }]);
  assert.equal(duo.name, 'Duo set', 'only the empty fields were written');
  assert.notEqual(duo.pricePerDay, 1);
  assert.equal(duo.usageExamples, undefined, 'never written');
  assert.equal((await db().collection('products').get()).size, 2);
  const third = await runImport(plan2);
  assert.deepEqual([third.filled, third.unchanged], [0, 2], 'filled once');
});
