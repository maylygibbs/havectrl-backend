import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  emptyTodayStats,
  fleetTechnical,
  homeModules,
  homeSystemStatus,
  homeTodayItems,
  parseHomeFilters,
} from './home.util';

describe('parseHomeFilters', () => {
  it('defaults to today and rejects a broken date', () => {
    expect(parseHomeFilters('', '', new Date('2026-11-21T12:00:00Z'))).toEqual({ date: '2026-11-21', base: '' });
    expect(() => parseHomeFilters('21-11-2026', '')).toThrow(BadRequestException);
  });
});

describe('homeModules', () => {
  it('hides SMS figures unless the profile reads the file', () => {
    expect(homeModules(['piloto']).sms).toBe(true);
    expect(homeModules(['piloto']).smsFile).toBe(false);
    expect(homeModules(['admin']).smsFile).toBe(true);
    expect(homeModules(['alumno_externo']).flights).toBe(false);
    expect(homeModules(['alumno_externo']).training).toBe(true);
  });
});

describe('fleetTechnical', () => {
  it('keeps unknown out of the service slice and does not mix movement', () => {
    const fleet = fleetTechnical(
      { in_service: 2, in_maintenance: 1, restricted: 1, unavailable: 0, unknown: 1 },
      5,
    );
    expect(fleet.groups.find((row) => row.state === 'unknown')?.count).toBe(1);
    expect(fleet.complete).toBe(true);
    expect(fleet.groups.map((row) => row.state)).toEqual([
      'in_service',
      'in_maintenance',
      'restricted',
      'unavailable',
      'unknown',
    ]);
  });
});

describe('homeSystemStatus', () => {
  it('does not call the company healthy just because alerts are empty', () => {
    expect(homeSystemStatus({ internalOk: true, tracking: false, weather: false }).banner).toBe(
      'externalUnavailable',
    );
    expect(homeSystemStatus({ internalOk: false, tracking: false, weather: false }).banner).toBe('partial');
  });
});

describe('homeTodayItems', () => {
  it('omits flight and SMS-file tiles the profile cannot open', () => {
    const alumno = homeTodayItems(homeModules(['alumno_externo']), emptyTodayStats());
    expect(alumno.map((row) => row.id)).toEqual(['library.underReview', 'training.toSign']);

    const piloto = homeTodayItems(homeModules(['piloto']), emptyTodayStats());
    expect(piloto.some((row) => row.id === 'flights.planned')).toBe(true);
    expect(piloto.some((row) => row.id === 'flights.fplPending')).toBe(true);
    expect(piloto.some((row) => row.id === 'operations.expensesToReview')).toBe(true);
    expect(piloto.some((row) => row.id === 'maintenance.mxLogPending')).toBe(false);
    expect(piloto.some((row) => row.id === 'sms.actionsOverdue')).toBe(false);

    const jefeSms = homeTodayItems(homeModules(['jefe_sms']), emptyTodayStats());
    expect(jefeSms.some((row) => row.id === 'sms.actionsOverdue')).toBe(true);
    expect(jefeSms.some((row) => row.id === 'flights.planned')).toBe(false);
  });

  it('marks a pending queue as warn and keeps a zero as a reading', () => {
    const stats = emptyTodayStats();
    stats.fplPending = 2;
    stats.flights.cancelled = 1;
    const items = homeTodayItems(homeModules(['piloto']), stats);
    expect(items.find((row) => row.id === 'flights.fplPending')).toMatchObject({ value: 2, tone: 'warn' });
    expect(items.find((row) => row.id === 'flights.logPending')).toMatchObject({ value: 0, tone: 'ok' });
    expect(items.find((row) => row.id === 'flights.cancelled')).toMatchObject({ value: 1, tone: 'warn' });
    expect(items.find((row) => row.id === 'flights.planned')).toMatchObject({ value: 0, tone: 'muted' });
  });
});
