// Catalogue import — the logic (the CLI is scripts/import-catalogue.ts). Reads the owner's
// catalogue folder (gitignored `catalogue/`): one "PRODUCT TECHNICAL … _ LOC-XXX-000.docx"
// sheet per product (copied in several folders for bundles), "PHOTOS APP" PNGs per LOC
// folder, and the xlsx PARC_LOCATION (prices / deposit / replacement value, USD).
// Imports ONLY the sheets that have at least one photo, as DRAFT products, keyed by their
// LOC id(s): doc id `loc-too-001`, `loc-hom-003-out-001-out-002`… — a product that already
// exists is NEVER overwritten (the admin may have edited anything): a re-run only fills
// FILL_IF_EMPTY fields (perfectFor, keyFeatures) that are still empty on it.
// Money stays in USD exactly as in the xlsx (rounded to the cent) — Product prices are USD —
// except that a tier below its floor (2 USD for 1–2 days, 1 USD for longer tiers —
// shared/pricing.ts) is raised to it ("raised to minimum").
// deposit = the TOURIST (100 %) column; the resident deposit is computed by the app
// (depositPercentFor + config/loyalty.depositPercentByType).
// Renter copy (name, shortDesc, description, perfectFor, keyFeatures, goodToKnow, keywords) comes from
// ./catalogueCopy.ts, written by hand from each sheet.
// The pure parsers are exported for tests/unit/catalogueImport.test.ts.
import * as admin from 'firebase-admin';
import { createHash, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { CATEGORY_CONFIG } from '../src/shared/categories';
import { raiseToMinimum, tierProblems } from '../src/shared/pricing';
import { CATALOGUE_COPY, type ProductCopy } from './catalogueCopy';

// ── Ids ──────────────────────────────────────────────────────────────────────────

const LOC = /LOC-[A-Z]{3}-\d{3}/;

/** "LOC-KID-001+004+005" / "LOC-HOM-003 / LOC-OUT-001" / "LOC-GAM-049 / 050" → full ids. */
export function expandLocIds(s: string): string[] {
  const out: string[] = [];
  let prefix: string | null = null;
  for (const part of s.split(/[+/,]/).map(x => x.trim()).filter(Boolean)) {
    const full = /^(LOC-[A-Z]{3})-(\d{3})/.exec(part);
    if (full) { prefix = full[1]; out.push(`${full[1]}-${full[2]}`); continue; }
    const short = /^(\d{3})$/.exec(part);
    if (short && prefix) out.push(`${prefix}-${short[1]}`);
  }
  return [...new Set(out)];
}

/** Ids of a sheet from its file name ("… _ LOC-GAM-055+LOC-GAM-056.docx"). */
export function idsFromFileName(file: string): string[] {
  const m = /_\s*(LOC-[^_]*?)\.docx$/i.exec(file);
  return m ? expandLocIds(m[1]) : [];
}

export const importKeyOf = (ids: string[]) => [...ids].sort().join('+');
/** Firestore doc id: loc-too-001 / loc-hom-003-out-001-out-002. */
export const productIdOf = (ids: string[]) => `loc-${[...ids].sort().map(i => i.slice(4).toLowerCase()).join('-')}`;

// ── Technical sheet ──────────────────────────────────────────────────────────────

export interface Sheet {
  productName: string;
  category: string;
  brand: string;
  model: string;
  refIds: string[];
  overview: string[];
  specs: { label: string; value: string }[];
  content: string[];
  authorizedUse: string[];
  care: string[];
  replacementUsd: number | null;
}

const SECTIONS: [string, keyof Sheet | null][] = [
  ['PRODUCT IDENTIFICATION', null], ['PRODUCT OVERVIEW', 'overview'], ['TECHNICAL SPECIFICATIONS', 'specs'],
  ['RENTAL CONTENT', 'content'], ['AUTHORIZED USE', 'authorizedUse'], ['STRICTLY PROHIBITED', null],
  ['CARE & MAINTENANCE', 'care'], ['SAFETY & LIABILITY', null], ['REFERENCE VALUE', null], ['SUPPORT', null], ['OFFICIAL NOTICE', null],
];
/** Boilerplate lines every sheet carries — never product content. */
const BOILERPLATE = /^(Property of LANCHAI|This item is part of|This equipment has been selected|Any misuse|⚠|Serial Number|Designed for|The following components are included|This value is provided|For assistance|WhatsApp|Email|All items are|Use of this item|This item remains)/i;
const field = (lines: string[], label: string) => {
  const l = lines.find(x => x.toLowerCase().startsWith(`${label.toLowerCase()}:`));
  return l ? l.slice(label.length + 1).trim() : '';
};
const bullet = (s: string) => s.replace(/^[●•·\-\s]+/, '').trim();

/** Parses the raw text of a sheet (mammoth extractRawText). */
export function parseSheetText(text: string): Sheet {
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const bySection: Record<string, string[]> = {};
  let current = '';
  for (const raw of lines) {
    const upper = raw.toUpperCase();
    const sec = SECTIONS.find(([h]) => upper.startsWith(h));
    if (sec) { current = sec[0]; continue; }
    // "The following components are included …:● First item" — keep the item after the colon.
    const line = /^The following components are included[^:]*:\s*(.*)$/i.exec(raw)?.[1] ?? raw;
    if (!line || (BOILERPLATE.test(line) && !/^Designed for/i.test(raw))) continue;
    (bySection[current] ??= []).push(line);
  }
  const ident = bySection['PRODUCT IDENTIFICATION'] ?? [];
  const specs: Sheet['specs'] = [];
  for (const l of bySection['TECHNICAL SPECIFICATIONS'] ?? []) {
    const m = /^(.{2,60}?):\s*(.+)$/.exec(bullet(l));
    if (m) specs.push({ label: m[1].trim(), value: m[2].trim() });
  }
  const repl = /Estimated Replacement Value:\s*([\d.,]+)/i.exec(text);
  return {
    productName: field(ident, 'Product Name'),
    category: field(ident, 'Category'),
    brand: field(ident, 'Brand'),
    model: field(ident, 'Model'),
    refIds: expandLocIds(field(ident, 'Internal Reference Code')),
    overview: (bySection['PRODUCT OVERVIEW'] ?? []).filter(l => !/^Designed for/i.test(l)),
    specs,
    content: (bySection['RENTAL CONTENT'] ?? []).map(bullet).filter(Boolean),
    authorizedUse: (bySection['AUTHORIZED USE'] ?? []).map(bullet).filter(Boolean),
    care: (bySection['CARE & MAINTENANCE'] ?? []).map(bullet).filter(Boolean),
    replacementUsd: repl ? Number(repl[1].replace(/,/g, '')) : null,
  };
}

// ── Text helpers ─────────────────────────────────────────────────────────────────

/** Brands written in capitals on the sheets → how renters read them. */
const BRANDS: Record<string, string> = {
  BOSCH: 'Bosch', MAKITA: 'Makita', KENWOOD: 'Kenwood', TEFAL: 'Tefal', CHICCO: 'Chicco', INTEX: 'Intex',
  FORCLAZ: 'Forclaz', QUECHUA: 'Quechua', PHILIPS: 'Philips', GLOWY: 'Glowy', CANAVERAL: 'Canaveral',
  ESSENTIELB: 'Essentielb', LIMENGSI: 'Limengsi', DECATHLON: 'Decathlon', HLS: 'HLS', IKEA: 'IKEA', LEN: 'LEN',
};
/** Proper nouns / model names met on the sheets — never lowercased. */
const KEEP_CASE = new Set(['North', 'America', 'Dura-Beam', 'Goodnight', 'Odyssey', 'Fix', 'Junior', 'Comfort', 'Fresh', 'Black', 'Arpenaz', 'DEMI']);

/** Sentence case for component names / spec labels: "Removable Non-Stick Fondue Pot" →
 *  "Removable non-stick fondue pot". Keeps acronyms, model codes, proper nouns and
 *  mixed-case names. */
export function sentenceCase(s: string): string {
  let first = true;
  return s.replace(/[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9'’®™.-]*/g, word => {
    const isFirst = first;
    first = false;
    if (BRANDS[word]) return BRANDS[word];
    if (KEEP_CASE.has(word) && !isFirst) return word;
    if (word.length === 1 && !isFirst) return word; // "8 m", "4 × 28"
    if (/^[A-Z0-9]{2,}$/.test(word) || /[a-z][A-Z]/.test(word) || /\d/.test(word)) return word; // HDMI, NeoPix, DHP453, 18V
    const parts = word.split('-');
    const out = parts.map((p, i) => {
      if (/^[A-Z][a-zà-ÿ'’®™]*$/.test(p) && !(isFirst && i === 0)) return p.toLowerCase();
      return p;
    }).join('-');
    return isFirst ? out.charAt(0).toUpperCase() + out.slice(1) : out;
  });
}

const UNIT = /^(m|cm|mm|kg|g|l|ml|v|w|bar|°c|in|inch|inches)\b/i;

/** RENTAL CONTENT → "{qty} × {name}" lines (the format parseIncluded / the pick-up checklist
 *  reads). `ambiguous` = lines that may need a hand-written list in catalogueCopy.ts. */
export function parseContentLines(content: string[]): { lines: string[]; ambiguous: string[] } {
  const lines: string[] = [];
  const ambiguous: string[] = [];
  for (const raw of content) {
    const t = raw.trim();
    if (!t) continue;
    const each = /^(.*)\((\d+) each\)$/i.exec(t);
    if (each && each[1].includes(',')) {
      for (const name of each[1].split(/,\s*/).map(x => x.trim()).filter(Boolean)) lines.push(`${each[2]} × ${sentenceCase(name)}`);
      continue;
    }
    const lead = /^(\d{1,3})\s+(.+)$/.exec(t);
    if (lead && !UNIT.test(lead[2])) { lines.push(`${lead[1]} × ${sentenceCase(lead[2])}`); continue; }
    const tail = /^(.+?)\s*[×x]\s*(\d{1,3})$/.exec(t);
    if (tail) { lines.push(`${tail[2]} × ${sentenceCase(tail[1])}`); continue; }
    if (/,|:|\band\b|&/.test(t.replace(/\([^)]*\)/g, ''))) ambiguous.push(t); // parentheses = details, not items
    lines.push(`1 × ${sentenceCase(t)}`);
  }
  return { lines, ambiguous };
}

/** Spec rows renters care about: no purchase year, no "N/A" / "None" values, sentence-case labels. */
export function specRows(specs: Sheet['specs']): Sheet['specs'] {
  return specs
    .filter(s => !/^(year of purchase|warranty)$/i.test(s.label))
    .filter(s => !/^(n\/a\b.*|none|none required|depends on use)$/i.test(s.value))
    .map(s => ({ label: sentenceCase(s.label), value: s.value }));
}

/** Sheet category ("HOME / OUTDOOR") → our ids, main first; OTHER → 'other' (admin only). */
export function mapCategories(cat: string): string[] {
  const ids = cat.split(/[/,+&]/).map(c => c.trim().toLowerCase()).filter(Boolean)
    .map(c => (CATEGORY_CONFIG.some(x => x.id === c) ? c : c === 'tool' ? 'tools' : c === 'game' ? 'games' : 'other'));
  return [...new Set(ids)];
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Keywords (≤ 20, lowercase) when the copy file has none: brand, model words, category. */
export function autoKeywords(sheet: Sheet, categories: string[]): string[] {
  const words = `${sheet.brand} ${sheet.model} ${sheet.productName}`.toLowerCase()
    .replace(/[()–—:,/+]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !/^\d+$/.test(w) && !['the', 'and', 'with', 'for', 'edition', 'english'].includes(w));
  return [...new Set([...categories.filter(c => c !== 'other'), ...words])].slice(0, 20);
}

// ── xlsx ─────────────────────────────────────────────────────────────────────────

export interface ParcRow {
  id: string;
  category: string;
  name: string;
  model: string;
  /** BtoC USD per day: 1–2, 3–6, 7–13, 14–29, 30+. */
  tiers: number[];
  depositResident: number;
  depositTourist: number;
  replacement: number;
}

type Cell = unknown;
function cellValue(v: Cell): unknown {
  if (v && typeof v === 'object') {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: string };
    if ('result' in o) return o.result;
    if (o.richText) return o.richText.map(t => t.text).join('');
    if (typeof o.text === 'string') return o.text;
  }
  return v;
}
const cellStr = (v: Cell) => String(cellValue(v) ?? '').trim();
const cellNum = (v: Cell) => { const n = Number(cellValue(v)); return Number.isFinite(n) ? n : NaN; };

export async function readParc(file: string): Promise<ParcRow[]> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExcelJS = require('exceljs') as typeof import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet('PARC_LOCATION');
  if (!ws) throw new Error('No PARC_LOCATION sheet in the xlsx.');
  // Header row ("ITEM ID", "CATEGORY"…) + the sub-header row below it ("1 - 2"…, "Tourist").
  let headerRow = 0;
  ws.eachRow((row, n) => { if (!headerRow && row.values && (row.values as Cell[]).some(v => cellStr(v).toUpperCase() === 'ITEM ID')) headerRow = n; });
  if (!headerRow) throw new Error('PARC_LOCATION: no "ITEM ID" header row.');
  const head = Array.from(ws.getRow(headerRow).values as Cell[], cellStr);
  const sub = Array.from(ws.getRow(headerRow + 1).values as Cell[], cellStr);
  const col = (label: string) => head.findIndex(h => h.toUpperCase().replace(/\s+/g, ' ').startsWith(label));
  const cId = col('ITEM ID');
  const cCat = col('CATEGORY');
  const cName = col('ITEM NAME');
  const cModel = col('BRAND / MODEL');
  const cRepl = col('ESTIMATION REPLACEMENT VALUE');
  const cPrice = col('RENTAL PRICE / DAY'); // first = BtoC
  const cRes = sub.findIndex(s => /^r[ée]sidents?/i.test(s));
  const cTour = sub.findIndex(s => /^tourist/i.test(s));
  if ([cId, cCat, cName, cModel, cRepl, cPrice, cRes, cTour].some(c => c < 0)) throw new Error('PARC_LOCATION: a column is missing (ITEM ID, CATEGORY, ITEM NAME, BRAND / MODEL, RENTAL PRICE / DAY, Résidents, Tourist, ESTIMATION REPLACEMENT VALUE).');
  if (!/^1\s*-\s*2$/.test(sub[cPrice]) || !/^30/.test(sub[cPrice + 4])) throw new Error('PARC_LOCATION: BtoC tiers are not 1-2 … 30+ under "RENTAL PRICE / DAY".');
  const rows: ParcRow[] = [];
  ws.eachRow((row, n) => {
    if (n <= headerRow + 1) return;
    const v = row.values as Cell[];
    const id = cellStr(v[cId]);
    if (!LOC.test(id)) return;
    rows.push({
      id: LOC.exec(id)![0],
      category: cellStr(v[cCat]),
      name: cellStr(v[cName]),
      model: cellStr(v[cModel]),
      tiers: [0, 1, 2, 3, 4].map(i => cellNum(v[cPrice + i])),
      depositResident: cellNum(v[cRes]),
      depositTourist: cellNum(v[cTour]),
      replacement: cellNum(v[cRepl]),
    });
  });
  return rows;
}

// ── Folder scan ──────────────────────────────────────────────────────────────────

export interface PhotoFile { name: string; file: string; hash: string }
export interface Scan {
  /** One entry per distinct sheet (deduplicated by file name). */
  sheets: { file: string; name: string; ids: string[] }[];
  /** "PHOTOS APP" PNGs per LOC id (identical files in several folders counted once). */
  photos: Map<string, PhotoFile[]>;
  xlsx: string | null;
}

export function scanCatalogue(dir: string): Scan {
  const sheets = new Map<string, { file: string; name: string; ids: string[] }>();
  const photos = new Map<string, PhotoFile[]>();
  let xlsx: string | null = null;
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      if (name.startsWith('.') || name.startsWith('~$')) continue;
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (/\.xlsx$/i.test(name) && /PARC/i.test(name)) xlsx = p;
      if (/\.docx$/i.test(name) && /^PRODUCT TECHNICAL/i.test(name) && !sheets.has(name)) sheets.set(name, { file: p, name, ids: idsFromFileName(name) });
      if (path.basename(d) === 'PHOTOS APP' && /\.png$/i.test(name)) {
        const loc = LOC.exec(path.basename(path.dirname(d)))?.[0];
        if (!loc) continue;
        const hash = createHash('sha256').update(readFileSync(p)).digest('hex');
        const list = photos.get(loc) ?? [];
        if (!list.some(x => x.hash === hash)) list.push({ name, file: p, hash });
        photos.set(loc, list);
      }
    }
  };
  walk(dir);
  // "X.png" before "X(1).png", "X(2).png"… (compare without the extension, numeric).
  const stem = (n: string) => n.replace(/\.[^.]+$/, '');
  for (const list of photos.values()) list.sort((a, b) => stem(a.name).localeCompare(stem(b.name), 'en', { numeric: true }));
  return { sheets: [...sheets.values()], photos, xlsx };
}

// ── Product ──────────────────────────────────────────────────────────────────────

export interface PlannedProduct {
  id: string;
  locIds: string[];
  importKey: string;
  data: Record<string, unknown>;
  photos: PhotoFile[];
  issues: string[];
  exists: boolean;
  /** Existing product: the FILL_IF_EMPTY fields still empty on it (filled by a re-run). */
  fill: string[];
}

/** The only fields a re-run writes on an EXISTING product — and only while they're empty. */
export const FILL_IF_EMPTY = ['perfectFor', 'keyFeatures'] as const;
const isEmpty = (v: unknown) => !Array.isArray(v) || v.length === 0;

/** Sums each money field of a bundle's rows (each tier, deposits, replacement). */
export function sumRows(rows: ParcRow[]): Pick<ParcRow, 'tiers' | 'depositResident' | 'depositTourist' | 'replacement'> {
  return {
    tiers: [0, 1, 2, 3, 4].map(i => rows.reduce((s, r) => s + r.tiers[i], 0)),
    depositResident: rows.reduce((s, r) => s + r.depositResident, 0),
    depositTourist: rows.reduce((s, r) => s + r.depositTourist, 0),
    replacement: rows.reduce((s, r) => s + r.replacement, 0),
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function buildProduct(sheet: Sheet, ids: string[], rows: ParcRow[], allRows: ParcRow[], copy: ProductCopy | undefined, photos: PhotoFile[]): { data: Record<string, unknown>; issues: string[] } {
  const issues: string[] = [];
  const missing = ids.filter(id => !rows.some(r => r.id === id));
  if (missing.length) issues.push(`not in xlsx: ${missing.join(', ')}`);
  const money = sumRows(rows);
  if (money.tiers.some(t => !(t > 0))) issues.push('a price tier is missing or 0');
  if (!(money.depositTourist > 0)) issues.push('no tourist deposit');
  if (money.depositTourist > 0 && Math.abs(money.depositResident - 0.7 * money.depositTourist) > 0.02) issues.push(`resident deposit ${cents(money.depositResident)} ≠ 70 % of ${cents(money.depositTourist)}`);
  if (sheet.replacementUsd != null && Math.abs(sheet.replacementUsd - money.replacement) > 1) issues.push(`sheet replacement value ${sheet.replacementUsd} ≠ xlsx ${cents(money.replacement)}`);
  const categories = mapCategories(sheet.category);
  for (const r of rows) {
    const c = mapCategories(r.category)[0];
    if (c && !categories.includes(c)) categories.push(c);
  }
  if (rows.some(r => mapCategories(r.category)[0] !== mapCategories(sheet.category)[0]) && ids.length === 1) issues.push(`category: sheet ${sheet.category} ≠ xlsx ${rows[0]?.category}`);
  if (categories.length === 0) { categories.push('other'); issues.push('no category'); }
  const refMismatch = sheet.refIds.length && importKeyOf(sheet.refIds) !== importKeyOf(ids);
  if (refMismatch) issues.push(`Internal Reference Code ${sheet.refIds.join(' / ')} ≠ file name`);
  // Stock: units of that model in the xlsx (a bundle = as many full sets).
  const unitsOf = (r: ParcRow) => allRows.filter(x => norm(x.name) === norm(r.name) && norm(x.model) === norm(r.model)).length;
  const stock = rows.length ? Math.max(1, Math.min(...rows.map(unitsOf))) : 1;

  const parsed = parseContentLines(sheet.content);
  const whatsIncluded = copy?.whatsIncluded ?? parsed.lines;
  if (!copy?.whatsIncluded && parsed.ambiguous.length) issues.push(`check included: ${parsed.ambiguous.join(' | ')}`);
  if (whatsIncluded.length === 0) issues.push('nothing in RENTAL CONTENT');
  const techSpecs = specRows(sheet.specs);
  if (techSpecs.length === 0) issues.push('no tech specs');
  if (!copy) issues.push('copy to write (catalogueCopy.ts)');
  if (photos.length < 2) issues.push(`${photos.length} photo${photos.length === 1 ? '' : 's'} (2+ recommended)`);

  // Floors per tier (shared/pricing.ts: 2 USD for 1–2 days, 1 USD longer), then the tiers must not increase.
  const { tiers, raised } = raiseToMinimum(money.tiers.map(cents));
  if (raised.length) issues.push(`raised to minimum: ${raised.map(r => `${r.label} ${r.from.toFixed(2)}→${r.to.toFixed(2)}`).join(', ')}`);
  const tierIssues = tierProblems(tiers).filter((x): x is string => !!x);
  if (tierIssues.length) issues.push(`tiers not decreasing: ${tiers.join(' / ')}`);

  const name = copy?.name ?? sentenceCase(sheet.productName.replace(/\s*\((English Edition)\)\s*/i, ' ').trim());
  const firstSentence = (sheet.overview[0] ?? '').split(/(?<=\.)\s/)[0] ?? '';
  const main = CATEGORY_CONFIG.find(c => c.id === categories[0]);
  const data: Record<string, unknown> = {
    name,
    shortDesc: copy?.shortDesc ?? firstSentence,
    description: copy?.description ?? sheet.overview.join(' '),
    categories: categories.slice(0, 5),
    category: categories[0],
    pricePerDay: tiers[0],
    price3to6: tiers[1],
    price7to13: tiers[2],
    price14to29: tiers[3],
    price30plus: tiers[4],
    deposit: cents(money.depositTourist),
    retailPrice: cents(money.replacement),
    whatsIncluded,
    techSpecs,
    basicInfo: [
      ...(sheet.brand ? [{ label: 'Brand', value: sheet.brand }] : []),
      ...(sheet.model ? [{ label: 'Model', value: sheet.model }] : []),
    ],
    perfectFor: copy?.perfectFor ?? [],
    keyFeatures: copy?.keyFeatures ?? [],
    goodToKnow: copy?.goodToKnow ?? [...sheet.authorizedUse.slice(0, 3), ...sheet.care.slice(0, 2)],
    keywords: (copy?.keywords ?? autoKeywords(sheet, categories)).map(k => k.toLowerCase().trim()).filter(Boolean).slice(0, 20),
    iconName: main?.icon ?? 'package-variant-closed',
    iconSet: 'MaterialCommunityIcons',
    locIds: [...ids].sort(),
    importKey: importKeyOf(ids),
    _stock: stock,
  };
  return { data, issues };
}

// ── Plan ─────────────────────────────────────────────────────────────────────────

export interface Skipped { ids: string[]; label: string; reason: string; photos?: number }
export interface ImportPlan {
  products: PlannedProduct[];
  skipped: Skipped[];
  blockers: string[];
  residentPercent: number | null;
}

async function readSheet(file: string): Promise<Sheet> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mammoth = require('mammoth') as { extractRawText(o: { path: string }): Promise<{ value: string }> };
  return parseSheetText((await mammoth.extractRawText({ path: file })).value);
}

/** Reads the folder and (when `withFirestore`) the existing products. Writes nothing. */
export async function planImport(dir: string, opts: { withFirestore?: boolean } = {}): Promise<ImportPlan> {
  if (!existsSync(dir)) throw new Error(`No catalogue folder at ${dir}`);
  const scan = scanCatalogue(dir);
  if (!scan.xlsx) throw new Error('No PARC xlsx in the catalogue folder.');
  const parc = await readParc(scan.xlsx);
  const byId = new Map(parc.map(r => [r.id, r]));
  const products: PlannedProduct[] = [];
  const skipped: Skipped[] = [];
  const blockers: string[] = [];
  const handled = new Set<string>();
  const db = opts.withFirestore ? admin.firestore() : null;

  for (const s of scan.sheets.sort((a, b) => importKeyOf(a.ids).localeCompare(importKeyOf(b.ids)))) {
    const sheet = await readSheet(s.file);
    const ids = s.ids.length ? s.ids : sheet.refIds;
    if (ids.length === 0) { blockers.push(`No LOC id in "${s.name}"`); continue; }
    ids.forEach(i => handled.add(i));
    const photos = ids.flatMap(i => scan.photos.get(i) ?? []);
    const label = sheet.productName || s.name;
    if (photos.length === 0) { skipped.push({ ids, label, reason: 'sheet but no photo in PHOTOS APP' }); continue; }
    const key = importKeyOf(ids);
    const { data, issues } = buildProduct(sheet, ids, ids.map(i => byId.get(i)).filter((r): r is ParcRow => !!r), parc, CATALOGUE_COPY[key], photos);
    const id = productIdOf(ids);
    let exists = false;
    let fill: string[] = [];
    if (db) {
      const snap = await db.collection('products').doc(id).get();
      exists = snap.exists;
      if (exists) fill = FILL_IF_EMPTY.filter(k => isEmpty(snap.get(k)) && !isEmpty(data[k]));
      const other = (await db.collection('products').where('importKey', '==', key).get()).docs.filter(d => d.id !== id);
      if (other.length) blockers.push(`${key} already imported under another id (${other.map(d => d.id).join(', ')}) — refusing to duplicate.`);
    }
    products.push({ id, locIds: [...ids].sort(), importKey: key, data, photos, issues, exists, fill });
  }
  for (const [loc, list] of scan.photos) {
    if (!handled.has(loc)) skipped.push({ ids: [loc], label: byId.get(loc)?.name ?? loc, reason: 'photos but no technical sheet', photos: list.length });
    handled.add(loc);
  }
  for (const r of parc) if (!handled.has(r.id)) skipped.push({ ids: [r.id], label: `${r.name} — ${r.model}`.trim(), reason: 'no sheet, no photo' });
  skipped.sort((a, b) => a.reason.localeCompare(b.reason) || a.ids[0].localeCompare(b.ids[0]));

  let residentPercent: number | null = null;
  if (db) {
    const dep = (await db.collection('config').doc('loyalty').get()).get('depositPercentByType') as { resident?: number } | undefined;
    residentPercent = typeof dep?.resident === 'number' ? dep.resident : null;
  }
  return { products, skipped, blockers, residentPercent };
}

// ── Review CSV ───────────────────────────────────────────────────────────────────

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function reviewCsv(plan: ImportPlan): string {
  const head = ['LOC ids', 'name', 'categories', 'price 1-2 d', 'price 3-6 d', 'price 7-13 d', 'price 14-29 d', 'price 30+ d', 'deposit (tourist)', 'retail value', 'stock', 'photos', 'whatsIncluded', 'create / existing', 'missing / to check'];
  const rows = plan.products.map(p => [
    p.locIds.join(' + '), p.data.name, (p.data.categories as string[]).join(' / '),
    p.data.pricePerDay, p.data.price3to6, p.data.price7to13, p.data.price14to29, p.data.price30plus,
    p.data.deposit, p.data.retailPrice, p.data._stock, p.photos.length, (p.data.whatsIncluded as string[]).length,
    p.exists ? (p.fill.length ? `exists — fill ${p.fill.join(', ')}` : 'exists — unchanged') : 'create', p.issues.join(' · '),
  ]);
  const lines = [head, ...rows].map(r => r.map(csvCell).join(','));
  lines.push('', 'SKIPPED', 'LOC ids,item,reason');
  for (const s of plan.skipped) lines.push([s.ids.join(' + '), s.label, s.photos ? `${s.reason} (${s.photos} photos)` : s.reason].map(csvCell).join(','));
  return `${lines.join('\n')}\n`;
}

export function describeImport(plan: ImportPlan): string {
  const lines = [`TO IMPORT (draft) — ${plan.products.length}`];
  for (const p of plan.products) {
    if (p.exists) {
      lines.push(`  ${p.fill.length ? 'FILL  ' : 'KEEP  '} ${p.id.padEnd(30)} ${String(p.data.name)} · ${p.fill.length ? `fills the empty ${p.fill.join(', ')}` : 'already in the app — not touched'}`);
      continue;
    }
    lines.push(`  CREATE ${p.id.padEnd(30)} ${String(p.data.name)} · ${p.photos.length} photo(s) · ${p.data.pricePerDay} USD/day · deposit ${p.data.deposit} USD`);
    for (const i of p.issues) lines.push(`      ⚠ ${i}`);
  }
  const groups = new Map<string, Skipped[]>();
  for (const s of plan.skipped) groups.set(s.reason, [...(groups.get(s.reason) ?? []), s]);
  for (const [reason, list] of groups) {
    lines.push(`SKIPPED — ${reason} — ${list.length}`);
    if (!/no sheet, no photo/.test(reason)) for (const s of list) lines.push(`  ${s.ids.join(' + ')} ${s.label}${s.photos ? ` · ${s.photos} photo(s)` : ''}`);
  }
  if (plan.residentPercent != null) lines.push(`Resident deposit in the app: ${plan.residentPercent} % of the deposit (config/loyalty)${plan.residentPercent !== 70 ? ' — the xlsx assumes 70 %!' : ''}`);
  lines.push(plan.blockers.length ? `BLOCKERS — ${plan.blockers.length}` : 'No blockers.');
  for (const b of plan.blockers) lines.push(`  ✗ ${b}`);
  return lines.join('\n');
}

// ── Photos ───────────────────────────────────────────────────────────────────────

const MAX_W = 1280; // 4:5 → 1280 × 1600
const THUMB_W = 600;

/** 4:5 centre crop, ≤ 1280 × 1600 JPEG q70 + a 600 px thumbnail. `cropped` = share of the
 *  picture cut off (0–1). */
export async function processPhoto(input: Buffer): Promise<{ full: Buffer; thumb: Buffer; cropped: number }> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('sharp') as { default?: unknown };
  const sharp = (mod.default ?? mod) as typeof import('sharp').default;
  const img = sharp(input).rotate();
  const meta = await img.metadata();
  const w = meta.autoOrient?.width ?? meta.width ?? 0;
  const h = meta.autoOrient?.height ?? meta.height ?? 0;
  if (!w || !h) throw new Error('unreadable image');
  let cw = w;
  let ch = Math.round((w * 5) / 4);
  if (ch > h) { ch = h; cw = Math.round((h * 4) / 5); }
  const left = Math.floor((w - cw) / 2);
  const top = Math.floor((h - ch) / 2);
  const outW = Math.min(MAX_W, cw);
  const base = sharp(input).rotate().extract({ left, top, width: cw, height: ch }).flatten({ background: '#ffffff' });
  const full = await base.clone().resize(outW, Math.round((outW * 5) / 4)).jpeg({ quality: 70 }).toBuffer();
  const thumb = await sharp(full).resize(Math.min(THUMB_W, outW)).jpeg({ quality: 70 }).toBuffer();
  return { full, thumb, cropped: 1 - (cw * ch) / (w * h) };
}

function downloadUrl(bucket: string, filePath: string, token: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(filePath)}?alt=media&token=${token}`;
}

async function uploadJpeg(filePath: string, buf: Buffer): Promise<string> {
  const bucket = admin.storage().bucket();
  const token = randomUUID();
  await bucket.file(filePath).save(buf, { contentType: 'image/jpeg', metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  return downloadUrl(bucket.name, filePath, token);
}

// ── Run ──────────────────────────────────────────────────────────────────────────

/** Fields written when a product is CREATED (an existing product is never overwritten). */
const IMPORTED = ['name', 'shortDesc', 'description', 'categories', 'category', 'pricePerDay', 'price3to6', 'price7to13', 'price14to29', 'price30plus',
  'deposit', 'retailPrice', 'perfectFor', 'keyFeatures', 'whatsIncluded', 'techSpecs', 'basicInfo', 'goodToKnow', 'keywords', 'iconName', 'iconSet', 'locIds', 'importKey'] as const;

export async function runImport(plan: ImportPlan, log: (line: string) => void = () => {}): Promise<{ created: number; filled: number; unchanged: number; photos: number; warnings: string[] }> {
  if (plan.blockers.length) throw new Error(`Not importing — ${plan.blockers.length} blocker(s).`);
  const db = admin.firestore();
  const bucket = admin.storage().bucket();
  const { FieldValue } = admin.firestore;
  let created = 0;
  let filled = 0;
  let unchanged = 0;
  let uploaded = 0;
  const warnings: string[] = [];
  for (const p of plan.products) {
    const ref = db.collection('products').doc(p.id);
    const snap = await ref.get();
    if (snap.exists) {
      // Never overwrite an existing product: only the FILL_IF_EMPTY fields, re-checked now.
      const fill = FILL_IF_EMPTY.filter(k => isEmpty(snap.get(k)) && !isEmpty(p.data[k]));
      if (fill.length === 0) { unchanged++; continue; }
      await ref.update({ ...Object.fromEntries(fill.map(k => [k, p.data[k]])), updatedAt: FieldValue.serverTimestamp() });
      filled++;
      log(`filled ${fill.join(', ')} on ${p.id} — ${String(snap.get('name') ?? p.data.name)}`);
      continue;
    }
    const fields: Record<string, unknown> = Object.fromEntries(IMPORTED.map(k => [k, p.data[k]]));
    const [old] = await bucket.getFiles({ prefix: `products/${p.id}/import-` });
    await Promise.all(old.map(f => f.delete({ ignoreNotFound: true })));
    const images: string[] = [];
    const thumbs: string[] = [];
    for (const [i, photo] of p.photos.entries()) {
      const { full, thumb, cropped } = await processPhoto(readFileSync(photo.file));
      if (cropped > 0.15) warnings.push(`${p.id}: ${photo.name} cropped ${Math.round(cropped * 100)} % to 4:5`);
      images.push(await uploadJpeg(`products/${p.id}/import-${i + 1}.jpg`, full));
      thumbs.push(await uploadJpeg(`products/${p.id}/import-${i + 1}_thumb.jpg`, thumb));
      uploaded++;
    }
    await ref.set({
      ...fields,
      images, thumbs, imageUrl: images[0] ?? null, importPhotoHashes: p.photos.map(x => x.hash),
      status: 'draft', available: true, stockLeft: p.data._stock, quantity: p.data._stock,
      inRepairUnits: 0, lostUnits: 0, pendingSettlementUnits: 0, rentalCount: 0, reviewCount: 0,
      isPopular: false, isNewThisWeek: false, isMostRented: false, isPremium: false, showInPopular: false, showInNew: false,
      accessMode: 'public', minTierRequired: null, earlyAccessUntil: null,
      importedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp(),
    });
    created++;
    log(`created ${p.id} — ${String(p.data.name)} (draft)`);
  }
  return { created, filled, unchanged, photos: uploaded, warnings };
}
