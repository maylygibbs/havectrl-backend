import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { normalizeAircraftUsage, usageWindowError } from './aircraft-usage.util';

describe('normalizeAircraftUsage', () => {
  it('requires a review note when the movement is accepted or voided', () => {
    expect(() =>
      normalizeAircraftUsage({ title: 'Cut', usageDate: '2026-01-01', kind: 'opening', reference: 'OB-1', source: 'log', minutes: 10, review: 'accepted' }, true),
    ).toThrow(/reviewNote/);
    expect(
      normalizeAircraftUsage(
        { review: 'voided', reviewNote: 'Duplicate of OB-1' },
        false,
      ).review,
    ).toBe('voided');
  });

  it('rejects a simulator flight usage', () => {
    expect(() =>
      normalizeAircraftUsage(
        { title: 'Leg', usageDate: '2026-01-01', kind: 'flight', reference: 'F1', source: 'log', minutes: 30 },
        true,
        'simulator',
      ),
    ).toThrow(BadRequestException);
  });
});

describe('usageWindowError', () => {
  it('rejects an opening balance that overlaps movements already included', () => {
    expect(
      usageWindowError('opening', '2026-06-01', [
        { kind: 'flight', usageDate: '2026-05-01', review: 'accepted' },
      ]),
    ).toMatch(/overlaps/);
    expect(
      usageWindowError('opening', '2026-06-01', [
        { kind: 'flight', usageDate: '2026-05-01', review: 'voided' },
      ]),
    ).toBeNull();
  });

  it('rejects a movement on or before the opening cut', () => {
    expect(
      usageWindowError('flight', '2026-05-01', [
        { kind: 'opening', usageDate: '2026-06-01', review: 'accepted' },
      ]),
    ).toMatch(/opening cut/);
    expect(
      usageWindowError('flight', '2026-07-01', [
        { kind: 'opening', usageDate: '2026-06-01', review: 'accepted' },
      ]),
    ).toBeNull();
  });
});
