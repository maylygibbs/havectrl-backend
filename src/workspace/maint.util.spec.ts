import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertDeferReference,
  assertOriginalNarrative,
  deferFieldsOnTransition,
  assertTransition,
  inspectionRemaining,
  normalizeDiscrepancy,
  normalizeDiscrepancyEvent,
  normalizeInspection,
  normalizeLogReview,
  normalizeRelease,
  normalizeWorkOrder,
  normalizeWorkOrderStep,
} from './maint.util';

describe('maintenance input', () => {
  it('keeps an inspection due date empty when it is unknown', () => {
    const row = normalizeInspection({ aircraftId: 'ac', title: '  100 hour  ', dueDate: '  ', dueHours: null });
    expect(row).toMatchObject({ aircraftId: 'ac', title: '100 hour', dueDate: null, dueHours: null, status: 'scheduled' });
  });

  it('keeps the discrepancy narrative and does not treat a blank flight as an id', () => {
    const row = normalizeDiscrepancy({
      aircraftId: 'ac',
      flightId: ' ',
      title: 'Oil leak',
      description: 'Seen on the walkaround',
    });
    expect(row.flightId).toBeNull();
    expect(row.description).toBe('Seen on the walkaround');
    expect(row.status).toBe('open');
  });

  it('requires evidence before a work order is done', () => {
    expect(() =>
      normalizeWorkOrder({ aircraftId: 'ac', title: 'Tighten', assignedTo: 'tech@demoa.local', status: 'done', evidence: ' ' }),
    ).toThrow(/Evidence/);
    const row = normalizeWorkOrder({
      aircraftId: 'ac',
      title: 'Tighten',
      assignedTo: 'tech@demoa.local',
      status: 'done',
      evidence: 'Torque stripe photographed',
    });
    expect(row.evidence).toBe('Torque stripe photographed');
  });

  it('projects remaining hours without inventing an estimate', () => {
    expect(inspectionRemaining(null, 120, null, '2026-11-21', 10)).toMatchObject({ estimate: 'no_estimate', remainingHours: null });
    expect(inspectionRemaining(200, 180, '2026-12-01', '2026-11-21', 30)).toMatchObject({
      estimate: 'known',
      remainingHours: 20,
      remainingDays: 10,
      dueSoon: true,
    });
  });

  it('rejects a deferral without an applicable reference', () => {
    expect(() =>
      normalizeDiscrepancy({
        aircraftId: 'ac',
        title: 'Light',
        description: 'Nav light out',
        status: 'deferred',
      }),
    ).toThrow(/reference/);
    expect(() => assertDeferReference('', 'mel')).toThrow(BadRequestException);
    const row = normalizeDiscrepancy({
      aircraftId: 'ac',
      title: 'Light',
      description: 'Nav light out',
      status: 'deferred',
      deferCategory: 'mel',
      deferReference: 'MEL 33-10-01',
    });
    expect(row.deferReference).toBe('MEL 33-10-01');
  });

  it('keeps the deferral category when the finding is reopened or closed', () => {
    const current = { defer_reference: 'REF-PRUEBA no aplicable', defer_category: 'other' };
    expect(deferFieldsOnTransition('closed', { deferCategory: 'mel' }, current)).toEqual({
      deferReference: 'REF-PRUEBA no aplicable',
      deferCategory: 'other',
    });
    expect(deferFieldsOnTransition('open', { deferCategory: 'mel', deferReference: 'MEL 33-10-01' }, current)).toEqual({
      deferReference: 'REF-PRUEBA no aplicable',
      deferCategory: 'other',
    });
    expect(
      deferFieldsOnTransition('deferred', { deferCategory: 'cdl', deferReference: 'CDL 21-1' }, current),
    ).toEqual({ deferReference: 'CDL 21-1', deferCategory: 'cdl' });
    expect(() => deferFieldsOnTransition('deferred', { deferCategory: 'mel' }, current)).toThrow(/reference/);
  });

  it('protects the original discrepancy narrative', () => {
    expect(() => assertOriginalNarrative('Seen on the walkaround', 'rewritten')).toThrow(/original report/);
    expect(() => assertOriginalNarrative('Seen on the walkaround', 'Seen on the walkaround')).not.toThrow();
  });

  it('keeps evaluation, action, test and release as distinct event kinds', () => {
    expect(normalizeDiscrepancyEvent({ kind: 'evaluation', note: 'Needs work' }).kind).toBe('evaluation');
    expect(() => normalizeDiscrepancyEvent({ kind: 'comment', note: 'x' })).toThrow(/event kind/);
  });

  it('requires evidence and a signature to close a work order step', () => {
    expect(() => normalizeWorkOrderStep({ title: 'Torque', status: 'done', evidence: 'photo' })).toThrow(/signedBy/);
    const row = normalizeWorkOrderStep({ title: 'Torque', status: 'done', evidence: 'photo', signedBy: 'tech@demoa.local' });
    expect(row.signedBy).toBe('tech@demoa.local');
  });

  it('does not treat a log review as a release of the aircraft', () => {
    const row = normalizeLogReview({ status: 'reviewed', reason: 'Hours match the book' });
    expect(row.status).toBe('reviewed');
    expect(() => assertTransition('log', 'pending', 'reviewed', 'skip')).toThrow(/not allowed/);
    expect(() => assertTransition('log', 'pending', 'review_draft', '')).toThrow(/reason/);
    expect(() => assertTransition('log', 'pending', 'review_draft', 'start')).not.toThrow();
  });

  it('requires a written statement and evidence for a technical release', () => {
    expect(() => normalizeRelease({ aircraftId: 'ac', statement: 'ok', evidence: '' })).toThrow(/evidence/);
    const row = normalizeRelease({ aircraftId: 'ac', statement: 'Returned to service', evidence: 'CRS signed' });
    expect(row.statement).toBe('Returned to service');
  });
});
