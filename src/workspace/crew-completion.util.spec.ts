import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertFlightTeam,
  buildStandbyRotation,
  dutyOverlaps,
  documentAlert,
  normalizeDocumentOrder,
  normalizeEndorsements,
  normalizePreviousMinutes,
  supersedeTarget,
} from './crew-completion.util';

describe('crew completion', () => {
  it('keeps each document category once', () => {
    expect(normalizeDocumentOrder(['identity', 'travel', 'license', 'instructor', 'language', 'medical', 'training', 'uniform', 'other'])[0]).toBe('identity');
    expect(() => normalizeDocumentOrder(['license', 'license'])).toThrow(BadRequestException);
  });

  it('accepts B350 and rejects a hyphen or five characters', () => {
    const rows = normalizeEndorsements([{ model: 'b350', dutyRole: 'Piloto al mando' }]);
    expect(rows[0].model).toBe('B350');
    expect(() => normalizeEndorsements([{ model: 'B-35', dutyRole: 'PIC' }])).toThrow(BadRequestException);
    expect(() => normalizeEndorsements([{ model: 'ABCDE', dutyRole: 'PIC' }])).toThrow(BadRequestException);
  });

  it('does not replace the previous document when the renewal is rejected', () => {
    expect(supersedeTarget({ decision: 'rejected', replacesId: 'old', effectiveOn: '2026-11-01', today: '2026-11-14' })).toBeNull();
    expect(supersedeTarget({ decision: 'accepted', replacesId: 'old', effectiveOn: '2026-11-01', today: '2026-11-14' })).toBe('old');
    expect(supersedeTarget({ decision: 'accepted', replacesId: 'old', effectiveOn: '2026-12-01', today: '2026-11-14' })).toBeNull();
  });

  it('colors a document against the chosen horizon', () => {
    expect(documentAlert('2026-11-01', '2026-11-14', 30)).toBe('expired');
    expect(documentAlert('2026-11-20', '2026-11-14', 7)).toBe('due');
    expect(documentAlert('2027-01-01', '2026-11-14', 30)).toBe('current');
    expect(documentAlert(null, '2026-11-14', 30)).toBeNull();
  });

  it('lists a duty that overlaps the proposed interval', () => {
    const [slot] = dutyOverlaps(
      [{ workerId: 'a', startsAt: '2026-12-06T08:00:00-04:00', endsAt: '2026-12-06T14:00:00-04:00' }],
      [
        {
          workerId: 'a',
          activity: 'Work',
          startsAt: '2026-12-06T12:00:00-04:00',
          endsAt: '2026-12-06T18:00:00-04:00',
          fullName: 'Ana',
        },
        {
          workerId: 'b',
          activity: 'Standby',
          startsAt: '2026-12-06T08:00:00-04:00',
          endsAt: '2026-12-06T14:00:00-04:00',
        },
      ],
    );
    expect(slot.overlaps).toHaveLength(1);
    expect(slot.overlaps[0].activity).toBe('Work');
  });

  it('allows one pilot in command and refuses a repeated person', () => {
    expect(() => assertFlightTeam([
      { workerId: 'a', role: 'pic' },
      { workerId: 'b', role: 'fo' },
      { workerId: 'c', role: 'cabin' },
    ])).not.toThrow();
    expect(() => assertFlightTeam([
      { workerId: 'a', role: 'pic' },
      { workerId: 'b', role: 'pic' },
    ])).toThrow(BadRequestException);
  });

  it('rotates two shifts a day and wraps to the first pair', () => {
    const slots = buildStandbyRotation({
      from: '2026-11-01',
      to: '2026-11-03',
      today: '2026-11-01',
      place: 'SVMI',
      people: ['A', 'B', 'C', 'D'],
      shifts: [
        { activity: 'Standby', start: '08:00', end: '14:00' },
        { activity: 'Standby', start: '14:00', end: '19:00' },
      ],
    });
    expect(slots.map((slot) => `${slot.startsAt.slice(0, 10)} ${slot.workerId} ${slot.startsAt.slice(11, 16)}`)).toEqual([
      '2026-11-01 A 08:00',
      '2026-11-01 B 14:00',
      '2026-11-02 C 08:00',
      '2026-11-02 D 14:00',
      '2026-11-03 A 08:00',
      '2026-11-03 B 14:00',
    ]);
    expect(slots[0].startsAt.endsWith('-04:00')).toBe(true);
  });

  it('treats 00:00 to 00:00 as a full day and refuses a flight from the rotation', () => {
    const [slot] = buildStandbyRotation({
      from: '2026-11-01',
      to: '2026-11-01',
      today: '2026-11-01',
      place: 'Base',
      people: ['A'],
      shifts: [{ activity: 'Standby', start: '00:00', end: '00:00' }],
    });
    expect(slot.endsAt.startsWith('2026-11-02')).toBe(true);
    expect(() => buildStandbyRotation({
      from: '2026-11-01',
      to: '2026-11-01',
      today: '2026-11-01',
      place: 'Base',
      people: ['A'],
      shifts: [{ activity: 'Flight Duty', start: '08:00', end: '10:00' }],
    })).toThrow(BadRequestException);
    expect(() => buildStandbyRotation({
      from: '2026-11-01',
      to: '2026-11-03',
      today: '2026-11-21',
      place: 'SVMI',
      people: ['A', 'B'],
      shifts: [{ activity: 'Standby', start: '08:00', end: '14:00' }],
    })).toThrow(/past day/);
  });

  it('keeps night and instrument inside the total', () => {
    const row = normalizePreviousMinutes({ category: 'flight', totalMinutes: 90, nightMinutes: 40, instrumentMinutes: 30, asOf: '2026-11-01', today: '2026-11-14' });
    expect(row.totalMinutes).toBe(90);
    expect(() => normalizePreviousMinutes({ category: 'flight', totalMinutes: 90, nightMinutes: 100, today: '2026-11-14' })).toThrow(BadRequestException);
    expect(() => normalizePreviousMinutes({ category: 'cabin', totalMinutes: 60, nightMinutes: 10, today: '2026-11-14' })).toThrow(BadRequestException);
    expect(() => normalizePreviousMinutes({ category: 'flight', totalMinutes: 60, asOf: '2026-12-01', today: '2026-11-14' })).toThrow(BadRequestException);
  });
});
