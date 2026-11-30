// Catalogue import parsers (functions/scripts/catalogueImport.ts) — synthetic sheets, since
// the real catalogue/ folder is never committed.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  expandLocIds, idsFromFileName, importKeyOf, productIdOf, parseSheetText, parseContentLines,
  specRows, mapCategories, sentenceCase, sumRows, buildProduct, type ParcRow,
} from '../../functions/scripts/catalogueImport';
import { parseIncluded } from '../../functions/src/shared/rentalAgreement';

const SHEET = `PRODUCT TECHNICAL &

HANDLING DOCUMENT

PRODUCT IDENTIFICATION

Product Name: Guest Sleeping Set – Intex Air Mattress + Travel Duvet + Travel Pillow

Category: HOME / OUTDOOR

Brand: INTEX / DECATHLON

Model: Dura-Beam Standard Queen

Internal Reference Code: LOC-HOM-003 / LOC-OUT-001 / LOC-OUT-002

Serial Number (if applicable): N/A

Property of LANCHAI

PRODUCT OVERVIEW

This guest sleeping set includes an air mattress. It is used to set up an extra bed.

This equipment has been selected for its reliability and performance standards.

Designed for:● Indoor use

TECHNICAL SPECIFICATIONS

Core Details

● Main Material: PVC

● Year of Purchase: 2026

● Battery Life: N/A

● Connectivity: None

● Max Load: 272 kg

RENTAL CONTENT

The following components are included and must be returned in full:● INTEX Air Mattress with Built-in Pump

● Pliers, Cutter, Adjustable Wrench (1 each)

● 8 Hex Keys (1.5 / 2 mm)

● 8 m High-Pressure Hose

● Pillow ×2

AUTHORIZED USE

Use only for sleeping.

CARE & MAINTENANCE REQUIREMENTS

Air all items after use

REFERENCE VALUE

Estimated Replacement Value: 86 USD
`;

test('LOC ids from file names and reference codes; doc ids and import keys', () => {
  assert.deepEqual(idsFromFileName('PRODUCT TECHNICAL Travel Baby Bed Set_ LOC-KID-001+004+005.docx'), ['LOC-KID-001', 'LOC-KID-004', 'LOC-KID-005']);
  assert.deepEqual(idsFromFileName('PRODUCT TECHNICAL Petanque Family Set_ LOC-GAM-055+LOC-GAM-056.docx'), ['LOC-GAM-055', 'LOC-GAM-056']);
  assert.deepEqual(idsFromFileName('PRODUCT TECHNICAL BOSCH Hand Tool Set 108PCS_ LOC-TOO-001.docx'), ['LOC-TOO-001']);
  assert.deepEqual(expandLocIds('LOC-GAM-049 / 050 / 052 / 053'), ['LOC-GAM-049', 'LOC-GAM-050', 'LOC-GAM-052', 'LOC-GAM-053']);
  assert.equal(importKeyOf(['LOC-OUT-001', 'LOC-HOM-003']), 'LOC-HOM-003+LOC-OUT-001');
  assert.equal(productIdOf(['LOC-OUT-002', 'LOC-HOM-003', 'LOC-OUT-001']), 'loc-hom-003-out-001-out-002');
});

test('sheet sections: identification, overview, specs, content, use, care, value', () => {
  const s = parseSheetText(SHEET);
  assert.match(s.productName, /^Guest Sleeping Set/);
  assert.equal(s.category, 'HOME / OUTDOOR');
  assert.deepEqual(s.refIds, ['LOC-HOM-003', 'LOC-OUT-001', 'LOC-OUT-002']);
  assert.equal(s.overview.length, 1, 'boilerplate and "Designed for" dropped');
  assert.equal(s.content[0], 'INTEX Air Mattress with Built-in Pump', 'first item kept after the intro colon');
  assert.deepEqual(s.authorizedUse, ['Use only for sleeping.']);
  assert.deepEqual(s.care, ['Air all items after use']);
  assert.equal(s.replacementUsd, 86);
  assert.deepEqual(specRows(s.specs), [{ label: 'Main material', value: 'PVC' }, { label: 'Max load', value: '272 kg' }], 'no year, N/A or None');
});

test('rental content → "{qty} × {item}" lines the pick-up checklist reads', () => {
  const { lines, ambiguous } = parseContentLines(parseSheetText(SHEET).content);
  assert.deepEqual(lines, [
    '1 × Intex air mattress with built-in pump',
    '1 × Pliers', '1 × Cutter', '1 × Adjustable wrench',
    '8 × Hex keys (1.5 / 2 mm)',
    '1 × 8 m high-pressure hose',
    '2 × Pillow',
  ]);
  assert.deepEqual(ambiguous, []);
  assert.deepEqual(parseIncluded(lines[4]), { name: 'Hex keys (1.5 / 2 mm)', qty: 8 });
  assert.deepEqual(parseContentLines(['Ratchet Handle, Socket Adapter']).ambiguous, ['Ratchet Handle, Socket Adapter']);
});

test('sentence case keeps brands, acronyms, models and proper nouns', () => {
  assert.equal(sentenceCase('Removable Non-Stick Fondue Pot'), 'Removable non-stick fondue pot');
  assert.equal(sentenceCase('PHILIPS NeoPix 244 Projector'), 'Philips NeoPix 244 projector');
  assert.equal(sentenceCase('2 Rechargeable 18V Batteries'), '2 rechargeable 18V batteries');
  assert.equal(sentenceCase('Game Board (map of North America)'), 'Game board (map of North America)');
  assert.equal(sentenceCase('ISOFIX Guides'), 'ISOFIX guides');
});

test('categories and bundle sums', () => {
  assert.deepEqual(mapCategories('HOME / OUTDOOR'), ['home', 'outdoor']);
  assert.deepEqual(mapCategories('TOOLS'), ['tools']);
  assert.deepEqual(mapCategories('OTHER'), ['other']);
  const row = (id: string, cat: string, k: number): ParcRow => ({ id, category: cat, name: id, model: id, tiers: [5, 4, 3, 2, 1].map(t => t * k), depositResident: 70 * k, depositTourist: 100 * k, replacement: 100 * k });
  const rows = [row('LOC-HOM-003', 'HOME', 1), row('LOC-OUT-001', 'OUTDOOR', 0.5), row('LOC-OUT-002', 'OUTDOOR', 0.25)];
  const sum = sumRows(rows);
  assert.deepEqual(sum.tiers, [8.75, 7, 5.25, 3.5, 1.75]);
  assert.equal(sum.depositTourist, 175);
  const { data, issues } = buildProduct(parseSheetText(SHEET), rows.map(r => r.id), rows, rows, undefined, [{ name: 'a.png', file: 'a.png', hash: 'h1' }]);
  assert.equal(data.pricePerDay, 8.75);
  assert.equal(data.deposit, 175, 'deposit = tourist 100 % column');
  assert.equal(data.retailPrice, 175);
  assert.deepEqual(data.categories, ['home', 'outdoor']);
  assert.deepEqual(data.locIds, ['LOC-HOM-003', 'LOC-OUT-001', 'LOC-OUT-002']);
  assert.equal(data._stock, 1);
  assert.ok(issues.some(i => /replacement value 86/.test(i)), 'sheet vs xlsx value checked');
  assert.ok(issues.some(i => /copy to write/.test(i)));
  assert.ok(issues.some(i => /1 photo/.test(i)));
});

test('the hand-written copy exists for every product the folder can import', async () => {
  const { CATALOGUE_COPY, FEATURE_ICONS } = await import('../../functions/scripts/catalogueCopy');
  for (const [key, c] of Object.entries(CATALOGUE_COPY)) {
    assert.match(key, /^LOC-[A-Z]{3}-\d{3}(\+LOC-[A-Z]{3}-\d{3})*$/, key);
    assert.equal(key, importKeyOf(key.split('+')), `${key} must be sorted`);
    assert.ok(c.name && c.shortDesc && c.description && c.goodToKnow.length, key);
    assert.ok(c.keywords.length <= 20 && c.keywords.every(k => k === k.toLowerCase()), `${key} keywords`);
    for (const l of c.whatsIncluded ?? []) assert.match(l, /^\d+ × \S/, `${key}: ${l}`);
    assert.ok(c.perfectFor.length >= 3 && c.perfectFor.length <= 4, `${key} perfectFor: 3–4`);
    assert.ok(c.keyFeatures.length >= 3 && c.keyFeatures.length <= 4, `${key} keyFeatures: 3–4 (the form keeps 4)`);
    for (const f of c.keyFeatures) assert.ok((FEATURE_ICONS as readonly string[]).includes(f.icon) && f.text.length <= 40, `${key}: ${f.icon} ${f.text}`);
  }
  // The icons are the admin form's preset, so the picker shows them selected.
  const form = readFileSync(path.resolve(__dirname, '../../app/admin/product-form.tsx'), 'utf8');
  const preset = /const ICON_PRESET = \[([^\]]+)\]/.exec(form)![1].match(/'([^']+)'/g)!.map(x => x.slice(1, -1));
  assert.deepEqual([...FEATURE_ICONS], preset);
});

test('usageExamples is gone from the app (existing data is simply never read)', () => {
  for (const f of ['app/admin/product-form.tsx', 'components/product/ProductSections.tsx', 'lib/mockData.ts', 'lib/search.ts', 'constants/productCopy.ts', 'functions/scripts/catalogueImport.ts']) {
    assert.doesNotMatch(readFileSync(path.resolve(__dirname, '../..', f), 'utf8'), /usageExamples/, f);
  }
});

test('tiers below their floors are raised (2 USD for 1–2 days, 1 USD longer) and flagged', () => {
  const r: ParcRow = { id: 'LOC-GAM-061', category: 'GAMES', name: 'Board game EN', model: 'The Mind', tiers: [0.334, 0.28, 0.24, 0.22, 0.19], depositResident: 2.81, depositTourist: 4.01, replacement: 4.01 };
  const sheet = parseSheetText(SHEET.replace('HOME / OUTDOOR', 'GAMES').replace('LOC-HOM-003 / LOC-OUT-001 / LOC-OUT-002', 'LOC-GAM-061'));
  const { data, issues } = buildProduct(sheet, ['LOC-GAM-061'], [r], [r], undefined, []);
  assert.deepEqual([data.pricePerDay, data.price3to6, data.price7to13, data.price14to29, data.price30plus], [2, 1, 1, 1, 1]);
  assert.ok(issues.some(i => /^raised to minimum: 1–2 days 0\.33→2\.00, 3–6 days 0\.28→1\.00/.test(i)), issues.join(' | '));
  assert.ok(!issues.some(i => /not decreasing/.test(i)));
  const dart: ParcRow = { ...r, tiers: [1.93, 1.64, 1.38, 1.24, 1.09] };
  const p2 = buildProduct(sheet, ['LOC-GAM-061'], [dart], [dart], undefined, []);
  assert.deepEqual([p2.data.pricePerDay, p2.data.price3to6, p2.data.price30plus], [2, 1.64, 1.09], 'only the 1–2 day tier');
  assert.ok(p2.issues.some(i => i === 'raised to minimum: 1–2 days 1.93→2.00'));
});
