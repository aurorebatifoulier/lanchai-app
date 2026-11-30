import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { doc, getDoc } from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { db, functions, storage } from './firebase';
import { auth } from './auth';
import { AGREEMENT_UI } from '@/constants/agreementCopy';
import { CHECKLIST_CATEGORIES, type ChecklistData, type ChecklistRating, type RentalDoc } from './firestore';
import { TERMS_MARKDOWN, LEGAL_EFFECTIVE_DATE, fillLegalPlaceholders } from './legalContent';
import { getPublicRetention } from './residency';
import type { ShopInfo } from './shop';
import { displayOrderId } from '@/utils/rentalDocs';
import { vteReservationLabel, vteDay } from '@/functions/src/shared/dates';
import { CONTACT_EMAIL } from '@/functions/src/shared/shop';
import { ID_DOC_TYPES } from '@/functions/src/shared/identity';
import {
  AGREEMENT_COPY as A, AGREEMENT_TEMPLATE_VERSION, AGREEMENT_PDF_PHOTOS_PER_ITEM, agreementPdfPath, depositPerUnitOf, newAgreementId, paymentMethodLabel,
  type AgreementData, type AgreementLine, type AgreementMethod, type HandoverAccessory,
} from '@/functions/src/shared/rentalAgreement';
import { toSignatureSvg, type Signature } from '@/components/SignaturePad';
import { discountOf } from '@/functions/src/shared/promo';
import { rentalCapNote } from '@/functions/src/shared/pricing';
import { markdownToHtml } from '@/utils/markdownHtml';

// Rental agreement signed at pick-up — app side: gathers the data, renders the HTML
// (receipt PDF style), prints it to PDF (expo-print), uploads it to
// rentalAgreements/{agreementId}/; submitHandover then records it in the pick-up's own
// transaction (server time, SHA-256, links, email). Content model + wording: functions/src/shared/rentalAgreement.ts.
// Also: the paper fallback (photos → PDF), the printable blank version, and opening a
// stored agreement (renter + admin). Never includes the ID photo or a staff name.

const RATING_TEXT: Record<ChecklistRating, string> = { good: 'Good', fair: 'Fair', damaged: 'Damaged', unusable: 'Unusable' };

/** Condition at pick-up: every element NOT rated good ("Accessories · Fair · strap
 *  missing"), or "All checked: good condition" only when everything is good. */
export function conditionLines(categories: ChecklistData['categories'] | null | undefined): string[] {
  if (!categories) return [];
  const notGood = CHECKLIST_CATEGORIES.filter(c => categories[c.id]?.rating && categories[c.id].rating !== 'good');
  if (notGood.length === 0) return [A.allGood];
  return notGood.map(c => [c.label, RATING_TEXT[categories[c.id].rating], categories[c.id].note?.trim()].filter(Boolean).join(' · '));
}

/** What staff recorded at the handover (null = blank printable form). */
export interface HandoverInfo {
  items: Record<string, {
    condition: string[]; photoCount: number; depositReceived: { amount: number; currency: string } | null;
    /** Pick-up flow (template .6): the categories as rated, accessories, photos (local URIs). */
    categories?: ChecklistData['categories'];
    accessories?: HandoverAccessory[] | null;
    photos?: string[];
  }>;
  /** handoverChecklist.rentalPaymentMethod key. */
  paymentMethod: string | null;
  /** Pick-up flow: how the rental was paid, as shown ("QR", "Cash USD · 48 USD"). */
  paymentLabel?: string | null;
  /** Pick-up flow: how the deposit was paid ("cash", "bank transfer", "QR"). */
  depositPaymentLabel?: string | null;
}

/** Every checklist point with its state + note (agreement, template .6). */
export function checklistLines(categories: ChecklistData['categories'] | null | undefined) {
  if (!categories) return [];
  return CHECKLIST_CATEGORIES.filter(c => categories[c.id]?.rating).map(c => ({
    label: c.label, rating: RATING_TEXT[categories[c.id].rating], note: categories[c.id].note?.trim() || null,
  }));
}

/** Points not Good at pick-up → "Already present at pick-up" (never charged at return). */
export function defectLines(categories: ChecklistData['categories'] | null | undefined): string[] {
  if (!categories) return [];
  return CHECKLIST_CATEGORIES.filter(c => categories[c.id]?.rating && categories[c.id].rating !== 'good')
    .map(c => [c.label, RATING_TEXT[categories[c.id].rating], categories[c.id].note?.trim()].filter(Boolean).join(' · '));
}

interface RenterBlock { name: string; phone: string | null; email: string | null; idType: string | null; idCheckedAtLabel: string | null }

/** Renter contact (Auth email via adminRenterProfile) + ID type and check date. */
export async function loadRenterBlock(renterId: string, fallbackName: string | null): Promise<RenterBlock> {
  const [profile, idSnap, userSnap] = await Promise.all([
    httpsCallable(functions, 'adminRenterProfile')({ renterId, action: 'get' })
      .then(r => r.data as { displayName?: string; firstName?: string; lastName?: string; phone?: string; email?: string })
      .catch(() => null),
    getDoc(doc(db, 'identityChecks', renterId)).catch(() => null),
    getDoc(doc(db, 'users', renterId)).catch(() => null),
  ]);
  const name = profile?.displayName || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || fallbackName || 'Renter';
  const docType = idSnap?.exists() ? (idSnap.data().docType as string | undefined) : undefined;
  const checkedAt = userSnap?.exists() ? (userSnap.data().idCheckedAt as { toMillis?: () => number } | undefined) : undefined;
  return {
    name,
    phone: profile?.phone || null,
    email: profile?.email || null,
    idType: ID_DOC_TYPES.find(t => t.key === docType)?.label ?? null,
    idCheckedAtLabel: checkedAt?.toMillis ? vteDay(checkedAt.toMillis()) : null,
  };
}

export function buildAgreementData(args: {
  agreementId: string;
  reservations: RentalDoc[];
  shop: ShopInfo;
  renter: RenterBlock;
  handover: HandoverInfo | null;
}): AgreementData {
  const { reservations: rs, shop, handover } = args;
  const lines = rs.map(r => {
    const unit = depositPerUnitOf(r);
    const total = r.total ?? r.subtotal ?? 0;
    const subtotal = r.subtotal ?? total;
    const h = handover?.items[r.id];
    return {
      reservationId: r.id,
      productName: r.productName,
      quantity: r.quantity,
      pickupLabel: r.pickupLabel,
      returnLabel: r.returnLabel,
      durationDays: r.durationDays,
      pricePerDay: r.pricePerDay,
      rentalCapPct: r.rentalCapped ? r.rentalCapPct ?? null : null,
      pricePerWeek: r.rentalMode === 'weekly' ? r.pricePerWeek ?? null : null,
      durationWeeks: r.rentalMode === 'weekly' ? r.durationWeeks ?? null : null,
      subtotal,
      couponDiscount: discountOf(r)?.amount ?? Math.max(0, subtotal - total),
      discountLabel: discountOf(r)?.label ?? null,
      total,
      depositPerUnit: unit,
      deposit: unit * Math.max(1, r.quantity),
      depositReceived: h?.depositReceived ?? null,
      condition: h?.condition ?? [],
      photoCount: h ? h.photoCount : null,
      ...(h?.categories ? {
        checklist: checklistLines(h.categories),
        defects: defectLines(h.categories),
        accessories: h.accessories ?? null,
        photos: h.photos ?? [],
      } : {}),
    };
  });
  // Deposit received in total — only when every item was collected in one currency.
  const received = lines.map(l => l.depositReceived);
  const depositReceivedTotal = received.length > 0 && received.every(x => x && x.currency === received[0]!.currency)
    ? { currency: received[0]!.currency, amount: Math.round(received.reduce((s, x) => s + x!.amount, 0) * 100) / 100 }
    : null;
  return {
    agreementId: args.agreementId,
    orderLabel: displayOrderId(rs[0]) ?? rs[0].orderId ?? rs[0].id,
    shop: {
      name: shop.name || 'LANCHAI',
      address: [shop.addressLine, shop.city, 'Lao PDR'].map(s => s.trim()).filter(Boolean).join(', '),
      email: CONTACT_EMAIL,
      whatsapp: shop.whatsappNumber ? `+${shop.whatsappNumber}` : null,
    },
    renter: args.renter,
    lines,
    rentalTotal: lines.reduce((s, l) => s + l.total, 0),
    depositTotal: lines.reduce((s, l) => s + l.deposit, 0),
    paymentMethod: handover?.paymentLabel ?? paymentMethodLabel(handover?.paymentMethod),
    depositPaymentMethod: handover?.depositPaymentLabel ?? null,
    depositReceivedTotal,
    termsEffectiveDate: LEGAL_EFFECTIVE_DATE,
    templateVersion: AGREEMENT_TEMPLATE_VERSION,
  };
}

// ── HTML ──────────────────────────────────────────────────────────────────────

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const lak = (n: number) => `${Math.round(n).toLocaleString('en-US')} LAK`;
const num = (n: number) => Math.round(n).toLocaleString('en-US');
/** "140 USD (≈ 3,010,000 LAK)" — the amount actually collected, with the LAK figure. */
export const fmtDepositReceived = (x: { amount: number; currency: string }, lakAmount: number) =>
  A.depositAmount(x.amount.toLocaleString('en-US', { maximumFractionDigits: 2 }), x.currency, num(lakAmount));

/** Condition of one item (template .6): every point, defects, accessories, photo thumbnails. */
function conditionHtml(l: AgreementLine): string {
  const rows = (l.checklist ?? []).map(c => `<tr><td>${esc(c.label)}${c.note ? `<div class="muted small">${esc(c.note)}</div>` : ''}</td>`
    + `<td class="r${c.rating === 'Good' ? '' : ' bad'}">${esc(c.rating)}</td></tr>`).join('');
  const defects = l.defects?.length
    ? `<div class="defects"><div class="label">${esc(A.defectsTitle)}</div>${l.defects.map(d => `<div>${esc(d)}</div>`).join('')}<div class="muted small">${esc(A.defectsNote)}</div></div>`
    : `<div class="muted">${esc(A.allGood)}</div>`;
  const acc = l.accessories === undefined ? '' : `<div class="label" style="margin-top:6px">${esc(A.accessoriesTitle)}</div>${l.accessories === null || l.accessories.length === 0
    ? `<div class="muted">${esc(A.noAccessories)}</div>`
    : `<ul>${l.accessories.map(a => `<li>${esc(`${a.qty} × ${a.name}`)}${a.handedOver ? '' : ` <strong>(${esc(A.notHandedOver)})</strong>`}</li>`).join('')}</ul>`}`;
  const photos = l.photos ?? [];
  const shown = photos.slice(0, AGREEMENT_PDF_PHOTOS_PER_ITEM);
  const pics = photos.length ? `<div class="label" style="margin-top:6px">${esc(A.photosTitle)}</div>
    <div class="thumbs">${shown.map(src => `<img src="${src}"/>`).join('')}</div>
    ${(l.photoCount ?? photos.length) > shown.length ? `<div class="muted small">${esc(A.morePhotos((l.photoCount ?? photos.length) - shown.length))}</div>` : ''}` : '';
  return `${defects}<table class="ck">${rows}</table>${acc}${pics}`;
}

/** Small JPEG data URIs of the pick-up photos for the PDF (~25–40 KB each). */
async function pdfThumbs(data: AgreementData): Promise<AgreementData> {
  const lines = await Promise.all(data.lines.map(async l => {
    if (!l.photos?.length) return l;
    const thumbs: string[] = [];
    for (const uri of l.photos.slice(0, AGREEMENT_PDF_PHOTOS_PER_ITEM)) {
      try {
        const img = await manipulateAsync(uri, [{ resize: { width: 360 } }], { compress: 0.5, format: SaveFormat.JPEG, base64: true });
        if (img.base64) thumbs.push(`data:image/jpeg;base64,${img.base64}`);
      } catch { /* a photo that can't be read is still counted below */ }
    }
    return { ...l, photos: thumbs }; // "+ n more" counts from photoCount

  }));
  return { ...data, lines };
}

/** Safe inside a CSS string (page footer). */
const cssText = (t: string) => t.replace(/[\\"\n]/g, ' ');

export function buildAgreementHtml(data: AgreementData, opts: {
  signatureSvg?: string;
  signedAtLabel?: string;
  /** Blank printable version: empty condition + signature lines. */
  blank?: boolean;
  /** Paper fallback: the photographed pages (data URIs) after the document. */
  paperPhotos?: string[];
  termsMarkdown: string;
}): string {
  const r = data.renter;
  const items = data.lines.map(l => `
    <div class="item">
      <div class="row"><span class="name">${esc(l.productName)} <span class="qty">${esc(A.qty(l.quantity))}</span></span></div>
      <div class="muted">${esc(A.from)}: ${esc(l.pickupLabel)} &middot; ${esc(A.to)}: ${esc(l.returnLabel)}</div>
      <table>
        <tr><td>${esc(A.rental)}<div class="muted small">${esc(l.pricePerWeek && l.durationWeeks ? A.rentalWeeks(l.durationWeeks, num(l.pricePerWeek)) : A.rentalDays(l.durationDays, num(l.pricePerDay)))}${l.rentalCapPct ? ` · ${esc(rentalCapNote(l.rentalCapPct))}` : ''}</div></td><td class="v">${lak(l.subtotal)}</td></tr>
        ${l.couponDiscount > 0 ? `<tr><td>${esc(l.discountLabel ?? A.coupon)}</td><td class="v">&minus;${lak(l.couponDiscount)}</td></tr>
        <tr><td class="label">${esc(A.rentalTotal)}</td><td class="v">${lak(l.total)}</td></tr>` : ''}
        <tr><td>${esc(A.deposit)}<div class="muted small">${esc(A.depositDetail(l.quantity, num(l.depositPerUnit)))}</div></td><td class="v">${lak(l.deposit)}</td></tr>
        ${l.depositReceived ? `<tr><td>${esc(A.depositReceived)}</td><td class="v">${esc(fmtDepositReceived(l.depositReceived, l.deposit))}</td></tr>` : ''}
      </table>
      <div class="cond">
        <div class="label">${esc(opts.blank ? A.conditionBlank : A.condition)}</div>
        ${opts.blank
          ? '<div class="blankline"></div><div class="blankline"></div>'
          : l.checklist ? conditionHtml(l) : `${l.photoCount != null ? `<div class="muted">${esc(A.photos(l.photoCount))}</div>` : ''}${l.condition.map(c => `<div>${esc(c)}</div>`).join('')}`}
      </div>
    </div>`).join('');

  const signature = opts.blank
    ? `<div class="sigbox"></div><div class="muted">${esc(A.signedOnBlank)}</div>`
    : opts.signatureSvg
      ? `<div class="sigbox">${opts.signatureSvg}</div><div class="muted">${esc(A.signedOn(opts.signedAtLabel ?? ''))}</div>`
      : '';

  const paper = (opts.paperPhotos ?? []).map(src =>
    `<div class="page"><img class="photo" src="${src}"/></div>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page {
    size: A4; margin: 16mm 15mm 18mm;
    @bottom-center { content: "${cssText(A.pageFooter(data.orderLabel))} " counter(page) " / " counter(pages); font-size: 9px; color: #8A8A8A; }
  }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #1E1E1E; margin: 0; font-size: 12px; line-height: 1.5; }
  .header { border-bottom: 3px solid #F4B400; padding-bottom: 12px; margin-bottom: 16px; }
  .brand { font-size: 22px; font-weight: 800; letter-spacing: -0.5px; }
  .tagline { font-size: 10px; color: #6B6B6B; }
  h1 { font-size: 20px; font-weight: 800; margin: 0 0 4px; }
  h2 { font-size: 14px; font-weight: 800; margin: 18px 0 6px; }
  h3 { font-size: 12.5px; font-weight: 800; margin: 12px 0 4px; }
  .muted { color: #6B6B6B; } .small { font-size: 10.5px; }
  .grid { display: flex; gap: 14px; }
  .box { flex: 1; border: 1px solid #ECECEA; border-radius: 10px; padding: 10px 12px; }
  .box .t { font-weight: 800; margin-bottom: 2px; }
  .item { border: 1px solid #ECECEA; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; page-break-inside: avoid; }
  .name { font-weight: 800; font-size: 13px; } .qty { color: #6B6B6B; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  td { padding: 3px 0; vertical-align: top; } td.v { text-align: right; font-weight: 700; white-space: nowrap; }
  .cond { margin-top: 6px; border-top: 1px solid #ECECEA; padding-top: 6px; }
  .label { font-weight: 700; }
  .totals td { font-size: 13px; } .totals td.v { font-size: 14px; }
  ul { margin: 4px 0; padding-left: 18px; } li { margin: 2px 0; } li.sub { margin-left: 16px; list-style: circle; }
  .signblock { page-break-inside: avoid; break-inside: avoid; }
  .accept { font-weight: 800; font-size: 13px; margin: 16px 0 6px; }
  .sigbox { height: 110px; border: 1px solid #DCDAD3; border-radius: 10px; padding: 6px; margin-bottom: 4px; }
  .blankline { border-bottom: 1px solid #DCDAD3; height: 22px; }
  .footer { margin-top: 14px; font-size: 10px; color: #8A8A8A; }
  .annex { page-break-before: always; font-size: 10.5px; }
  .annex h2 { font-size: 15px; } .annex p { margin: 4px 0; }
  hr { border: none; border-top: 1px solid #ECECEA; margin: 10px 0; }
  .page { page-break-before: always; text-align: center; }
  .photo { max-width: 100%; max-height: 250mm; }
  .ck td { padding: 1px 0; font-size: 11px; } .ck td.r { text-align: right; font-weight: 700; white-space: nowrap; }
  .ck td.bad { color: #B45309; }
  .defects { background: #FFF6DB; border: 1px solid #F4B400; border-radius: 8px; padding: 6px 8px; margin: 6px 0; }
  .thumbs { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
  .thumbs img { width: 30mm; height: 30mm; object-fit: cover; border-radius: 4px; border: 1px solid #ECECEA; }
</style></head><body>
  <div class="header"><div class="brand">LANCHAI</div><div class="tagline">Rent. Return. Repeat.</div></div>
  <h1>${esc(opts.paperPhotos ? A.paperTitle : A.title)}</h1>
  <div class="muted">Order <strong>${esc(data.orderLabel)}</strong></div>
  ${opts.paperPhotos ? `<p>${esc(A.paperNote(opts.signedAtLabel ?? ''))}</p>` : ''}
  <p>${esc(A.intro)}</p>

  <div class="grid">
    <div class="box"><div class="t">${esc(A.lanchai)}</div>
      ${esc(data.shop.address)}<br/>${esc(data.shop.email)}${data.shop.whatsapp ? `<br/>WhatsApp ${esc(data.shop.whatsapp)}` : ''}</div>
    <div class="box"><div class="t">${esc(A.renter)}</div>
      ${esc(r.name)}${r.phone ? `<br/>${esc(r.phone)}` : ''}${r.email ? `<br/>${esc(r.email)}` : ''}<br/>
      ${esc(r.idType && r.idCheckedAtLabel ? A.idChecked(r.idType, r.idCheckedAtLabel) : A.idNotChecked)}</div>
  </div>

  <h2>${esc(A.items)}</h2>
  ${items}

  <table class="totals">
    <tr><td colspan="2" class="label">${esc(data.paymentMethod && !opts.blank
      ? A.paidAtPickup(num(data.rentalTotal), data.paymentMethod)
      : A.toPayAtPickup(num(data.rentalTotal)))}</td></tr>
    <tr><td>${esc(A.totalDeposit)}</td><td class="v">${lak(data.depositTotal)}</td></tr>
    ${data.depositReceivedTotal && !opts.blank ? `<tr><td>${esc(A.depositReceived)}</td><td class="v">${esc(fmtDepositReceived(data.depositReceivedTotal, data.depositTotal))}${data.depositPaymentMethod ? ` &middot; ${esc(data.depositPaymentMethod)}` : ''}</td></tr>` : ''}
  </table>

  <h2>${esc(A.rules)}</h2>
  <ul>${A.keyRules.map(k => `<li>${esc(k)}</li>`).join('')}</ul>
  <p class="muted">${esc(A.terms(data.termsEffectiveDate))}</p>

  <div class="signblock">
    <div class="accept">${esc(A.accept)}</div>
    <div class="label">${esc(A.signature)}</div>
    ${signature}
  </div>

  <div class="footer">${esc(A.version(data.templateVersion, data.agreementId))}</div>

  <div class="annex">
    <h2>${esc(A.annex(data.termsEffectiveDate))}</h2>
    ${markdownToHtml(opts.termsMarkdown)}
  </div>
  ${paper}
</body></html>`;
}

/** The current Terms, placeholders filled (address, WhatsApp) — for the annex. */
export async function termsForAnnex(shop: ShopInfo): Promise<string> {
  return fillLegalPlaceholders(TERMS_MARKDOWN, shop, await getPublicRetention());
}

// ── Sign / paper / print / open ──────────────────────────────────────────────

// Each step fails with its OWN message (AGREEMENT_UI.errors) + the Firebase code, so a
// failure says which call broke: the PDF, the Storage upload or the server step.
const codeOf = (err: unknown) => String((err as { code?: string })?.code ?? 'unknown').replace(/^(storage|functions)\//, '');

async function uploadPdf(html: string, agreementId: string, method: AgreementMethod): Promise<void> {
  let blob: Blob;
  try {
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    blob = await (await fetch(uri)).blob();
  } catch (err) {
    throw new Error(AGREEMENT_UI.errors.pdf(codeOf(err)));
  }
  try {
    await uploadBytes(storageRef(storage, agreementPdfPath(agreementId, method)), blob, { contentType: 'application/pdf' });
  } catch (err) {
    throw new Error(AGREEMENT_UI.errors.upload(codeOf(err)));
  }
}

/** The signed-in staff account, with a fresh ID token, before any write. */
async function requireSession(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error(AGREEMENT_UI.errors.session);
  await user.getIdToken(true).catch(() => { throw new Error(AGREEMENT_UI.errors.session); });
}

export const agreementIdFor = (reservations: RentalDoc[]) =>
  newAgreementId(reservations[0].orderId ?? reservations[0].id, Date.now());

// A NEW id for every attempt: Storage allows one create per file, so a retry after a
// failed finalize must never write to the same path again.
const withFreshId = (data: AgreementData): AgreementData => {
  const orderId = data.agreementId.slice(0, data.agreementId.lastIndexOf('-'));
  return { ...data, agreementId: newAgreementId(orderId, Date.now()) };
};

/** What the client signed, kept on the device until "Confirm pick-up". */
export type AgreementCapture =
  | { method: 'signature'; signature: Signature }
  | { method: 'paper'; photoUris: string[] };

/**
 * "Confirm pick-up": the agreement (signature or photographed paper pages) → PDF →
 * Storage, under a NEW id. Not recorded yet — submitHandover checks the file and records
 * it in the pick-up transaction. A refused pick-up leaves an unused file (create-once).
 */
export async function uploadAgreement(args: {
  data: AgreementData; termsMarkdown: string; capture: AgreementCapture;
}): Promise<{ agreementId: string; method: AgreementMethod }> {
  await requireSession();
  const data = await pdfThumbs(withFreshId(args.data));
  const signedAtLabel = vteReservationLabel(Date.now());
  let html: string;
  if (args.capture.method === 'signature') {
    html = buildAgreementHtml(data, { signatureSvg: toSignatureSvg(args.capture.signature), signedAtLabel, termsMarkdown: args.termsMarkdown });
  } else {
    const photos: string[] = [];
    for (const uri of args.capture.photoUris) {
      const img = await manipulateAsync(uri, [{ resize: { width: 1400 } }], { compress: 0.7, format: SaveFormat.JPEG, base64: true });
      if (img.base64) photos.push(`data:image/jpeg;base64,${img.base64}`);
    }
    html = buildAgreementHtml(data, { blank: true, paperPhotos: photos, signedAtLabel, termsMarkdown: args.termsMarkdown });
  }
  await uploadPdf(html, data.agreementId, args.capture.method);
  return { agreementId: data.agreementId, method: args.capture.method };
}

/** Printable blank version (system print dialog). */
export async function printBlankAgreement(data: AgreementData, termsMarkdown: string): Promise<void> {
  await Print.printAsync({ html: buildAgreementHtml(data, { blank: true, termsMarkdown }) });
}

export interface AgreementDoc {
  orderId: string; renterId: string; reservationIds: string[]; method: AgreementMethod;
  pdfPath: string; signedAt?: { toMillis: () => number }; emailSentAt?: unknown; emailResult?: string;
  supersededBy?: string;
}

export async function getAgreement(agreementId: string): Promise<AgreementDoc | null> {
  const snap = await getDoc(doc(db, 'rentalAgreements', agreementId));
  return snap.exists() ? (snap.data() as AgreementDoc) : null;
}

/** Admin only (internal/audit): who recorded it. */
export async function getAgreementStaff(agreementId: string): Promise<string | null> {
  const snap = await getDoc(doc(db, 'rentalAgreements', agreementId, 'internal', 'audit')).catch(() => null);
  return snap?.exists() ? (snap.data().staffName as string) ?? null : null;
}

/** Downloads the stored PDF and opens the share sheet (renter + admin). */
export async function openAgreementPdf(agreementId: string, orderLabel: string): Promise<'ok' | 'unavailable' | 'error'> {
  try {
    const a = await getAgreement(agreementId);
    if (!a) return 'error';
    const url = await getDownloadURL(storageRef(storage, a.pdfPath));
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const file = new File(Paths.cache, `LANCHAI-agreement-${orderLabel.replace(/[^A-Za-z0-9-]/g, '')}.pdf`);
    if (file.exists) file.delete();
    file.create();
    file.write(bytes);
    if (!(await Sharing.isAvailableAsync())) return 'unavailable';
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'LANCHAI rental agreement', UTI: 'com.adobe.pdf' });
    return 'ok';
  } catch {
    return 'error';
  }
}
