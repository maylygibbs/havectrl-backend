import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { normalizeFlightPlan, normalizeWeightBalance, weightBalance } from './flight-plan.util';

const readyForm = {
  format: 'icao',
  identification: 'YV3500',
  rules: 'I',
  flightType: 'N',
  aircraftType: 'BE20',
  wake: 'M',
  comNav: 'S',
  surveillance: 'C',
  departure: 'SVMI',
  departureTime: '1200',
  speed: 'N0250',
  level: 'F180',
  route: 'DCT',
  destination: 'SVCS',
  eet: '0045',
  other: '0',
  endurance: '0300',
  persons: '4',
  pic: 'PILOT',
};

describe('flight plan', () => {
  it('keeps ICAO and INAC as two papers of the same form', () => {
    const icao = normalizeFlightPlan({ form: readyForm, format: 'icao', status: 'prepared' }, true);
    expect(icao.format).toBe('icao');
    expect(icao.identification).toBe('YV3500');
    const inac = normalizeFlightPlan(
      { form: { ...readyForm, format: 'inac', scope: 'national', formNumber: '12' }, format: 'inac', status: 'prepared' },
      true,
    );
    expect(inac.format).toBe('inac');
    expect(inac.form.identification).toBe('YV3500');
    expect(() =>
      normalizeFlightPlan({ form: { ...readyForm, format: 'inac' }, format: 'inac', status: 'prepared' }, true),
    ).toThrow(/INAC/);
  });

  it('rejects a presented plan without filing evidence and a CHG without box 22', () => {
    expect(() => normalizeFlightPlan({ form: readyForm, status: 'presented' }, true)).toThrow(/evidence/);
    expect(() =>
      normalizeFlightPlan({ form: readyForm, message: 'CHG', status: 'prepared' }, true),
    ).toThrow(/22/);
  });
});

describe('weight and balance', () => {
  it('adds stations in kg·m and does not claim an AFM envelope', () => {
    const row = weightBalance({
      basicMass: 4000,
      basicArm: 4,
      maxMass: 5000,
      minCg: 3.8,
      maxCg: 4.4,
      stations: [{ mass: 200, arm: 5 }],
    });
    expect(row.mass).toBe(4200);
    expect(row.withinLimits).toBe(true);
    expect(() => normalizeWeightBalance({ source: 'AFM', basicMass: 1, basicArm: 1, maxMass: 2, minCg: 5, maxCg: 1 })).toThrow(
      BadRequestException,
    );
  });
});
