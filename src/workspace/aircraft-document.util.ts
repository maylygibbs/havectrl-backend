import { BadRequestException } from '@nestjs/common';

const REVIEW = new Set(['draft', 'pending', 'accepted', 'rejected']);

export type AircraftDocumentInput = {
  title?: string;
  status?: string;
  category?: string | null;
  documentNumber?: string | null;
  issuer?: string | null;
  country?: string | null;
  language?: string | null;
  version?: string | null;
  issuedOn?: string | null;
  effectiveOn?: string | null;
  expiresOn?: string | null;
  noExpiryReason?: string | null;
  applicability?: string | null;
  required?: boolean;
  equipmentId?: string | null;
  review?: string;
  reviewNote?: string | null;
  replacesId?: string | null;
};

export type AircraftDocumentState = 'unknown' | 'valid' | 'expiring' | 'expired' | 'review' | 'future';

function optionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  return text || null;
}

function optionalDate(value: string | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value == null || value.trim() === '') return null;
  const date = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException(`${label} must be YYYY-MM-DD`);
  return date;
}

export function aircraftDocumentStatus(
  doc: { review?: string | null; effectiveOn?: string | null; expiresOn?: string | null; noExpiryReason?: string | null },
  today: string,
  horizonDays = 30,
): AircraftDocumentState {
  const review = doc.review || 'draft';
  if (review !== 'accepted') return 'review';
  if (doc.effectiveOn && doc.effectiveOn.slice(0, 10) > today) return 'future';
  if (!doc.expiresOn) return doc.noExpiryReason ? 'valid' : 'unknown';
  const day = doc.expiresOn.slice(0, 10);
  if (day < today) return 'expired';
  const exp = Date.parse(`${day}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(exp) || Number.isNaN(now)) return 'unknown';
  if (exp - now <= horizonDays * 24 * 60 * 60 * 1000) return 'expiring';
  return 'valid';
}

export function normalizeAircraftDocument(body: AircraftDocumentInput, requireAll: boolean) {
  const title = body.title?.trim();
  const expiresOn = optionalDate(body.expiresOn, 'expiresOn');
  const issuedOn = optionalDate(body.issuedOn, 'issuedOn');
  const effectiveOn = optionalDate(body.effectiveOn, 'effectiveOn');
  const review = body.review?.trim() || (requireAll ? 'draft' : undefined);
  if (review && !REVIEW.has(review)) throw new BadRequestException('Unknown document review');
  if (requireAll && !title) throw new BadRequestException('title is required');
  if (expiresOn && issuedOn && expiresOn < issuedOn) throw new BadRequestException('expiresOn cannot precede issuedOn');
  if (expiresOn && effectiveOn && expiresOn < effectiveOn) {
    throw new BadRequestException('expiresOn cannot precede effectiveOn');
  }
  const reviewNote = optionalText(body.reviewNote);
  const issuer = optionalText(body.issuer);
  const sourceish = optionalText(body.applicability);
  const noExpiryReason = optionalText(body.noExpiryReason);
  if (review === 'accepted') {
    if (requireAll && (!issuer || !effectiveOn || (!expiresOn && !noExpiryReason) || !reviewNote)) {
      throw new BadRequestException('Accepting requires issuer, effectiveOn, expiry or reason, and reviewNote');
    }
  }
  if (review === 'rejected' && requireAll && !reviewNote) {
    throw new BadRequestException('Rejecting requires reviewNote');
  }
  const today = new Date().toISOString().slice(0, 10);
  const status = aircraftDocumentStatus(
    { review: review ?? 'draft', effectiveOn: effectiveOn ?? null, expiresOn: expiresOn ?? null, noExpiryReason },
    today,
  );
  return {
    title: title || undefined,
    category: optionalText(body.category),
    documentNumber: optionalText(body.documentNumber),
    issuer,
    country: optionalText(body.country),
    language: optionalText(body.language),
    version: optionalText(body.version),
    issuedOn,
    effectiveOn,
    expiresOn,
    noExpiryReason,
    applicability: sourceish,
    required: body.required,
    equipmentId: optionalText(body.equipmentId),
    review,
    reviewNote,
    replacesId: optionalText(body.replacesId),
    status,
  };
}
