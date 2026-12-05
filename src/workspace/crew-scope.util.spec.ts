import { describe, expect, it } from 'vitest';
import { crewVisibility, documentValidity, experienceReport, logMovementMinutes, windowStart } from './crew-scope.util';

describe('crewVisibility', () => {
  it('keeps line technician and dispatcher on their own file', () => {
    expect(crewVisibility(['tecnico', 'despachador'], 'ana@demoa.local')).toEqual({
      clause: 'w.email = $EMAIL',
      params: ['ana@demoa.local'],
    });
  });

  it('lets operations and pilot chiefs open every crew file', () => {
    expect(crewVisibility(['jefe_operaciones'], 'ops@demoa.local')).toEqual({ clause: 'TRUE', params: [] });
    expect(crewVisibility(['jefe_pilotos'], 'jp@demoa.local')).toEqual({ clause: 'TRUE', params: [] });
  });

  it('limits a cabin chief to the cabin team', () => {
    expect(crewVisibility(['jefe_cabina'], 'cabin@demoa.local')).toEqual({
      clause: `(w.email = $EMAIL OR w.team = 'cabin')`,
      params: ['cabin@demoa.local'],
    });
  });
});

describe('documentValidity', () => {
  it('keeps an accepted document expired without treating a future one as current', () => {
    expect(
      documentValidity({
        reviewStatus: 'accepted',
        expiresOn: '2026-01-01',
        effectiveOn: null,
        today: '2026-10-26',
      }),
    ).toBe('expired');
    expect(
      documentValidity({
        reviewStatus: 'accepted',
        expiresOn: '2027-01-01',
        effectiveOn: '2026-12-01',
        today: '2026-10-26',
      }),
    ).toBe('not_yet_effective');
  });
});

describe('experience windows', () => {
  it('uses the manual cutoff and does not spread an undated balance', () => {
    expect(windowStart('2026-10-09', 3)).toBe('2026-07-10');
    const report = experienceReport({
      today: '2026-10-09',
      movements: [
        {
          flightMinutes: 50,
          blockMinutes: 60,
          creditedMinutes: 50,
          nightMinutes: 0,
          instrumentMinutes: 0,
          simulatorMinutes: 0,
          occurredOn: '2026-06-01',
          countsAsFlight: true,
          registration: 'YV3301',
          functionCode: 'PIC',
        },
        {
          flightMinutes: 45,
          blockMinutes: 0,
          creditedMinutes: 0,
          nightMinutes: 0,
          instrumentMinutes: 0,
          simulatorMinutes: 45,
          occurredOn: '2026-08-02',
          countsAsFlight: false,
          registration: null,
          functionCode: 'SIM',
        },
      ],
      previous: [{ flightMinutes: 999, asOf: null, reviewStatus: 'accepted' }],
    });
    expect(report.flightMinutes).toBe(50);
    expect(report.simulatorMinutes).toBe(45);
    expect(report.windows.find((row) => row.months === 3)?.flightMinutes).toBe(0);
    expect(report.windows.find((row) => row.months === 6)?.flightMinutes).toBe(50);
    expect(report.partialHistory).toBe(true);
    expect(report.byMonth).toHaveLength(12);
    expect(report.byMonth.find((row) => row.month === '2026-06')).toEqual({ month: '2026-06', flightMinutes: 50, simulatorMinutes: 0 });
    expect(report.byMonth.find((row) => row.month === '2026-08')?.simulatorMinutes).toBe(45);
    expect(report.byMonth.reduce((sum, row) => sum + row.flightMinutes, 0)).toBe(50);
    expect(report.byRegistration).toEqual([{ registration: 'YV3301', minutes: 50 }]);
    expect(report.byFunction).toEqual([{ functionCode: 'PIC', minutes: 50 }]);
  });

  it('keeps technical and simulator opening balances out of real flight', () => {
    const report = experienceReport({
      today: '2026-12-05',
      movements: [],
      previous: [
        { flightMinutes: 90, asOf: '2026-11-01', reviewStatus: 'accepted', category: 'technical' },
        { flightMinutes: 120, asOf: '2026-08-02', reviewStatus: 'accepted', category: 'simulator' },
        { flightMinutes: 30, asOf: '2026-11-01', reviewStatus: 'accepted', category: 'flight' },
      ],
    });
    expect(report.flightMinutes).toBe(30);
    expect(report.simulatorMinutes).toBe(120);
    expect(report.byMonth.find((row) => row.month === '2026-08')).toEqual({
      month: '2026-08',
      flightMinutes: 0,
      simulatorMinutes: 120,
    });
    expect(report.byMonth.find((row) => row.month === '2026-11')?.flightMinutes).toBe(30);
  });

  it('does not credit a passenger or a simulator as flight time', () => {
    expect(logMovementMinutes({ flightMinutes: 40, blockMinutes: 50, functionCode: 'PAX', countsAsFlight: false }).flightMinutes).toBe(0);
    expect(logMovementMinutes({ flightMinutes: 40, blockMinutes: 50, functionCode: 'SIM', countsAsFlight: true }).simulatorMinutes).toBe(40);
    expect(logMovementMinutes({ flightMinutes: 40, blockMinutes: 50, functionCode: 'PIC', countsAsFlight: true }).creditedMinutes).toBe(40);
  });
});
