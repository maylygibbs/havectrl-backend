import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { aircraftDocumentStatus, normalizeAircraftDocument } from './aircraft-document.util';

describe('normalizeAircraftDocument', () => {
  it('requires title on create', () => {
    expect(() => normalizeAircraftDocument({}, true)).toThrow(BadRequestException);
  });

  it('marks a draft without expiry as review, not valid', () => {
    const row = normalizeAircraftDocument({ title: 'Insurance' }, true);
    expect(row.review).toBe('draft');
    expect(row.status).toBe('review');
  });

  it('rejects accepting without the review evidence', () => {
    expect(() =>
      normalizeAircraftDocument({ title: 'C of A', review: 'accepted', expiresOn: '2027-01-01' }, true),
    ).toThrow(/Accepting/);
  });
});

describe('aircraftDocumentStatus', () => {
  it('classifies review, expired, expiring and valid', () => {
    expect(aircraftDocumentStatus({ review: 'draft' }, '2026-11-21')).toBe('review');
    expect(aircraftDocumentStatus({ review: 'accepted', expiresOn: '2026-11-20' }, '2026-11-21')).toBe('expired');
    expect(aircraftDocumentStatus({ review: 'accepted', expiresOn: '2026-12-21' }, '2026-11-21')).toBe('expiring');
    expect(aircraftDocumentStatus({ review: 'accepted', expiresOn: '2027-01-21' }, '2026-11-21')).toBe('valid');
  });
});
