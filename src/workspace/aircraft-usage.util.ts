import { BadRequestException } from '@nestjs/common';

const KINDS = new Set(['opening', 'flight', 'training', 'technical', 'test']);
const REVIEW = new Set(['pending', 'accepted', 'voided']);

export type AircraftUsageInput = {
  title?: string;
  usageDate?: string;
  kind?: string;
  reference?: string;
  source?: string;
  minutes?: number | null;
  blockMinutes?: number | null;
  cycles?: number | null;
  route?: string | null;
  registrationSnapshot?: string | null;
  review?: string;
  reviewNote?: string | null;
  responsible?: string | null;
  notes?: string | null;
};

function optionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  return text || null;
}

function optionalInt(value: number | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value === null || value === ('' as unknown)) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new BadRequestException(`${label} must be a whole number`);
  return number;
}

export function normalizeAircraftUsage(body: AircraftUsageInput, requireAll: boolean, assetKind = 'aircraft') {
  const title = body.title?.trim();
  const usageDate = body.usageDate?.trim().slice(0, 10);
  const kind = body.kind?.trim() || (requireAll ? (assetKind === 'simulator' ? 'training' : 'opening') : undefined);
  const reference = body.reference?.trim();
  const source = body.source?.trim();
  const review = body.review?.trim() || (requireAll ? 'pending' : undefined);
  if (kind && !KINDS.has(kind)) throw new BadRequestException('Unknown usage kind');
  if (review && !REVIEW.has(review)) throw new BadRequestException('Unknown usage review');
  if (assetKind === 'simulator' && kind === 'flight') {
    throw new BadRequestException('A simulator has no flight usage');
  }
  if (requireAll && (!title || !usageDate || !kind || !reference || !source)) {
    throw new BadRequestException('title, usageDate, kind, reference and source are required');
  }
  if (usageDate && !/^\d{4}-\d{2}-\d{2}$/.test(usageDate)) {
    throw new BadRequestException('usageDate must be YYYY-MM-DD');
  }
  const today = new Date().toISOString().slice(0, 10);
  if (requireAll && usageDate && usageDate > today && kind !== 'opening') {
    throw new BadRequestException('Real usage cannot be in the future');
  }
  const minutes = optionalInt(body.minutes, 'minutes');
  const blockMinutes = optionalInt(body.blockMinutes, 'blockMinutes');
  const cycles = optionalInt(body.cycles, 'cycles');
  if (requireAll && minutes == null && cycles == null) {
    throw new BadRequestException('Register at least one known counter');
  }
  const reviewNote = optionalText(body.reviewNote);
  if (review && review !== 'pending' && !reviewNote) {
    throw new BadRequestException('reviewNote is required when the review is not pending');
  }
  return {
    title: title || undefined,
    usageDate: usageDate || undefined,
    kind,
    reference: reference || undefined,
    source: source || undefined,
    minutes,
    blockMinutes,
    cycles: assetKind === 'simulator' ? null : cycles,
    route: optionalText(body.route),
    registrationSnapshot: optionalText(body.registrationSnapshot),
    review,
    reviewNote,
    responsible: optionalText(body.responsible),
    notes: optionalText(body.notes),
  };
}

export function usageWindowError(
  kind: string,
  usageDate: string,
  existing: { kind: string; usageDate: string; review: string }[],
): string | null {
  const live = existing.filter((row) => row.review !== 'voided');
  if (kind === 'opening') {
    if (live.some((row) => row.kind !== 'opening' && row.usageDate <= usageDate)) {
      return 'Opening balance overlaps movements already included';
    }
    return null;
  }
  if (live.some((row) => row.kind === 'opening' && row.usageDate >= usageDate)) {
    return 'A movement on or before the opening cut is not allowed';
  }
  return null;
}
