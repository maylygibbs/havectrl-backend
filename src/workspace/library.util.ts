import { BadRequestException, ForbiddenException } from '@nestjs/common';

const STATUSES = new Set(['draft', 'under_review', 'approved', 'current', 'superseded', 'withdrawn']);
const AUDIENCES = new Set(['administrators', 'organization']);
const FLOWS: Record<string, string[]> = {
  draft: ['under_review'],
  under_review: ['draft', 'approved'],
  approved: ['current', 'withdrawn'],
  current: ['withdrawn'],
  superseded: ['withdrawn'],
  withdrawn: [],
};

const ADMIN_STATUSES = new Set(['approved', 'current', 'superseded', 'withdrawn']);

export type LibraryDocumentInput = {
  code?: string;
  title?: string;
  category?: string;
  edition?: string;
  amendment?: string;
  language?: string;
  reference?: string;
  status?: string;
  publisher?: string | null;
  source?: string | null;
  license?: string | null;
  officialUrl?: string | null;
  country?: string | null;
  fleet?: string | null;
  collection?: string | null;
  audience?: string;
  allowDownload?: boolean;
  allowPrint?: boolean;
  allowAi?: boolean;
  editionVerified?: boolean;
  effectiveOn?: string | null;
  expiresOn?: string | null;
  reviewOn?: string | null;
  replacesId?: string | null;
  notes?: string | null;
  responsible?: string | null;
  reason?: string | null;
};

export type BookmarkInput = {
  documentId?: string;
  page?: number;
  note?: string;
};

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

function optionalUrl(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  if (!text) return null;
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new BadRequestException('officialUrl must be an HTTPS address');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new BadRequestException('officialUrl must be an HTTPS address without credentials');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host === '::1' || /^\d+(?:\.\d+){3}$/.test(host)) {
    throw new BadRequestException('officialUrl cannot point to an internal address');
  }
  return parsed.href;
}

export function normalizeLibraryDocument(body: LibraryDocumentInput, requireAll: boolean) {
  const code = body.code?.trim().toUpperCase() ?? '';
  const title = body.title?.trim() ?? '';
  const category = body.category?.trim() ?? '';
  const edition = body.edition?.trim() ?? '';
  const language = body.language?.trim().toLowerCase() ?? '';
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'draft' : undefined);
  const reference = (body.reference?.trim() || code).toUpperCase();
  if (requireAll && (!code || !title || !category || !edition || !language)) {
    throw new BadRequestException('code, title, category, edition and language are required');
  }
  if (status && !STATUSES.has(status)) throw new BadRequestException('Unknown library status');
  const audience = body.audience?.trim().toLowerCase() || (requireAll ? 'organization' : undefined);
  if (audience && !AUDIENCES.has(audience)) throw new BadRequestException('Unknown library audience');
  const effectiveOn = optionalDate(body.effectiveOn, 'effectiveOn');
  const expiresOn = optionalDate(body.expiresOn, 'expiresOn');
  if (effectiveOn && expiresOn && expiresOn < effectiveOn) {
    throw new BadRequestException('expiresOn cannot precede effectiveOn');
  }
  return {
    code: code || undefined,
    title: title || undefined,
    category: category || undefined,
    edition: edition || undefined,
    amendment: body.amendment !== undefined ? body.amendment.trim() : undefined,
    language: language || undefined,
    reference: reference || undefined,
    status,
    publisher: optionalText(body.publisher),
    source: optionalText(body.source),
    license: optionalText(body.license),
    officialUrl: optionalUrl(body.officialUrl),
    country: optionalText(body.country),
    fleet: optionalText(body.fleet),
    collection: optionalText(body.collection),
    audience,
    allowDownload: body.allowDownload,
    allowPrint: body.allowPrint,
    allowAi: body.allowAi,
    editionVerified: body.editionVerified,
    effectiveOn,
    expiresOn,
    reviewOn: optionalDate(body.reviewOn, 'reviewOn'),
    replacesId: optionalText(body.replacesId),
    notes: optionalText(body.notes),
    responsible: optionalText(body.responsible),
    reason: optionalText(body.reason),
  };
}

export function assertLibraryPublish(profile: string | string[], status: string) {
  const codes = Array.isArray(profile) ? profile : [profile];
  if (ADMIN_STATUSES.has(status) && !codes.includes('admin')) {
    throw new ForbiddenException('Only an administrator publishes a library edition');
  }
}

export function nextLibraryStatus(from: string, to: string) {
  if (!FLOWS[from]?.includes(to)) {
    throw new BadRequestException(`Cannot move a library edition from ${from} to ${to}`);
  }
}

export function assertReadyToPublish(row: {
  publisher?: string | null;
  source?: string | null;
  license?: string | null;
  editionVerified?: boolean | null;
  officialUrl?: string | null;
  hasFile?: boolean;
  effectiveOn?: string | null;
  expiresOn?: string | null;
}) {
  if (!row.publisher || !row.source || !row.license || !row.editionVerified) {
    throw new BadRequestException('Publishing requires publisher, source, license and a verified edition');
  }
  if (!row.hasFile && !row.officialUrl) {
    throw new BadRequestException('Publishing requires an original PDF or an official HTTPS source');
  }
  const today = new Date().toISOString().slice(0, 10);
  if (!row.effectiveOn || row.effectiveOn.slice(0, 10) > today) {
    throw new BadRequestException('The effective date does not allow publishing this edition yet');
  }
  if (row.expiresOn && row.expiresOn.slice(0, 10) < today) {
    throw new BadRequestException('The licence has expired');
  }
}

export function libraryLicenseExpired(expiresOn: string | null | undefined, today = new Date().toISOString().slice(0, 10)) {
  return Boolean(expiresOn && expiresOn.slice(0, 10) < today);
}

export function normalizeBookmark(body: BookmarkInput) {
  const documentId = body.documentId?.trim() ?? '';
  const page = Number(body.page);
  if (!documentId) throw new BadRequestException('documentId is required');
  if (!Number.isInteger(page) || page < 1) throw new BadRequestException('page must be 1 or greater');
  return { documentId, page, note: body.note?.trim() ?? '' };
}
