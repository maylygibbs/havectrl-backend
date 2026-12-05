import { BadRequestException } from '@nestjs/common';
import { DOCUMENT_CATEGORIES, Endorsement, EndorsementInput, normalizeEndorsements } from './crew-completion.util';

const CATEGORIES = new Set<string>(DOCUMENT_CATEGORIES);

export type CrewDocumentInput = {
  category?: string;
  title?: string;
  documentNumber?: string;
  issuer?: string;
  expiresOn?: string;
  effectiveOn?: string;
  status?: string;
  privateNote?: string;
  country?: string;
  authority?: string;
  classification?: string;
  noExpiryReason?: string;
  replacesId?: string | null;
  endorsements?: EndorsementInput[];
};

export function normalizeCrewDocument(body: CrewDocumentInput, requireAll: boolean) {
  const category = body.category?.trim().toLowerCase();
  const title = body.title?.trim();
  const documentNumber = body.documentNumber?.trim() || null;
  const issuer = body.issuer?.trim() || null;
  const expiresOn = body.expiresOn?.trim() || null;
  const effectiveOn = body.effectiveOn?.trim() || null;
  const status = body.status?.trim() || 'current';
  const privateNote = body.privateNote?.trim() || null;
  const country = body.country?.trim() || null;
  const authority = body.authority?.trim() || null;
  const classification = body.classification?.trim() || null;
  const noExpiryReason = body.noExpiryReason?.trim() || null;
  const replacesId = body.replacesId?.trim() || null;
  let endorsements: Endorsement[] = [];

  if (requireAll && (!category || !title)) {
    throw new BadRequestException('category and title are required');
  }
  if (category && !CATEGORIES.has(category)) {
    throw new BadRequestException('Unknown document category');
  }
  if (body.endorsements) endorsements = normalizeEndorsements(body.endorsements);
  if (!expiresOn && requireAll && category === 'license' && !noExpiryReason && body.noExpiryReason !== undefined) {
    throw new BadRequestException('A license without an expiry needs a reason');
  }

  return {
    category: category ?? '',
    title: title ?? '',
    documentNumber,
    issuer,
    expiresOn,
    effectiveOn,
    status,
    privateNote,
    country,
    authority,
    classification,
    noExpiryReason,
    replacesId,
    endorsements,
  };
}
