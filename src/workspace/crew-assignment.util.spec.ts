import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertAssignmentAllowed,
  assertNotPlanningInThePast,
  normalizeCrewAssignment,
  publicationAfterPublish,
} from './crew-assignment.util';

describe('normalizeCrewAssignment', () => {
  it('accepts valid range', () => {
    const a = normalizeCrewAssignment({
      activity: 'Flight Duty',
      title: 'Sector CCS-MAR',
      startsAt: '2026-10-18T10:00:00.000Z',
      endsAt: '2026-10-18T18:00:00.000Z',
      zone: 'UTC',
    });
    expect(a.activity).toBe('Flight Duty');
    expect(a.zone).toBe('UTC');
    expect(a.scheduleStatus).toBe('draft');
  });

  it('requires a short description, a known zone and an offset on the instants', () => {
    const base = {
      activity: 'Work',
      title: 'Turno rampa',
      startsAt: '2026-11-21T08:00:00-04:00',
      endsAt: '2026-11-21T10:00:00-04:00',
      zone: 'America/Caracas',
    };
    expect(() => normalizeCrewAssignment({ ...base, title: 'x' })).toThrow(/Description/);
    expect(() => normalizeCrewAssignment({ ...base, zone: 'Europe/Madrid' })).toThrow(/Zone/);
    expect(() =>
      normalizeCrewAssignment({ ...base, startsAt: '2026-11-21T08:00', endsAt: '2026-11-21T10:00' }),
    ).toThrow(/offset/);
    expect(() =>
      normalizeCrewAssignment({ ...base, scheduleStatus: 'cancelled', changeReason: '' }),
    ).toThrow(/reason/);
    expect(
      normalizeCrewAssignment({ ...base, scheduleStatus: 'cancelled', changeReason: 'Vuelo cancelado' }).scheduleStatus,
    ).toBe('cancelled');
  });

  it('rejects end before start', () => {
    expect(() =>
      normalizeCrewAssignment({
        activity: 'Work',
        title: 'Turno rampa',
        startsAt: '2026-10-18T18:00:00.000Z',
        endsAt: '2026-10-18T10:00:00.000Z',
      }),
    ).toThrow(BadRequestException);
  });

  it('requires a loaded flight and rejects overlap, rest and an expired license', () => {
    const base = {
      activity: 'Flight Duty',
      startsAt: '2026-10-18T10:00:00.000Z',
      endsAt: '2026-10-18T12:00:00.000Z',
      licenseExpires: '2026-12-01',
      flightCode: 'HV101',
      knownFlightCodes: ['HV101'],
      existing: [],
    };
    expect(() => assertAssignmentAllowed({ ...base, flightCode: 'NOPE' })).toThrow(BadRequestException);
    expect(() =>
      assertAssignmentAllowed({
        ...base,
        existing: [{ activity: 'Work', startsAt: '2026-10-18T11:00:00.000Z', endsAt: '2026-10-18T13:00:00.000Z' }],
      }),
    ).toThrow(/already assigned/);
    expect(() =>
      assertAssignmentAllowed({
        ...base,
        existing: [{ activity: 'Rest', startsAt: '2026-10-18T08:00:00.000Z', endsAt: '2026-10-18T18:00:00.000Z' }],
      }),
    ).toThrow(/rest/);
    expect(() => assertAssignmentAllowed({ ...base, licenseExpires: '2026-10-01' })).toThrow(/license/);
    expect(() => assertAssignmentAllowed(base)).not.toThrow();
  });

  it('blocks a new assignment on a past operational day and allows amending that same day', () => {
    const today = '2026-11-21';
    expect(() =>
      assertNotPlanningInThePast({ startsAt: '2026-11-20T18:00:00-04:00', today }),
    ).toThrow(/past day/);
    expect(() =>
      assertNotPlanningInThePast({ startsAt: '2026-11-21T08:00:00-04:00', today }),
    ).not.toThrow();
    expect(() =>
      assertNotPlanningInThePast({
        startsAt: '2026-11-20T10:00:00-04:00',
        previousStartsAt: '2026-11-20T08:00:00-04:00',
        today,
      }),
    ).not.toThrow();
    expect(() =>
      assertNotPlanningInThePast({
        startsAt: '2026-11-19T10:00:00-04:00',
        previousStartsAt: '2026-11-20T08:00:00-04:00',
        today,
      }),
    ).toThrow(/past day/);
  });
});

describe('publicationAfterPublish', () => {
  it('publishes a draft and leaves an assignment that is already on the roster', () => {
    expect(publicationAfterPublish('draft', false)).toEqual({ status: 'published', changed: true, appliedChange: false });
    expect(publicationAfterPublish('published', false)).toEqual({ status: 'published', changed: false, appliedChange: false });
    expect(publicationAfterPublish('amended', false)).toEqual({ status: 'amended', changed: false, appliedChange: false });
  });

  it('applies an approved change as an amendment', () => {
    expect(publicationAfterPublish('published', true)).toEqual({ status: 'amended', changed: true, appliedChange: true });
    expect(publicationAfterPublish('amended', true).appliedChange).toBe(true);
  });
});
