import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { normalizeAircraft } from './aircraft.util';

describe('normalizeAircraft', () => {
  it('requires identity on create and leaves counters unknown', () => {
    const row = normalizeAircraft(
      { registration: ' yv1 ', model: 'King Air 350', serialNumber: 'FL-1', base: 'svmi' },
      true,
    );
    expect(row.registration).toBe('YV1');
    expect(row.base).toBe('SVMI');
    expect(row.kind).toBe('aircraft');
    expect(row.recordStatus).toBe('draft');
    expect(row.technicalStatus).toBe('unknown');
    expect(row.airframeHours).toBeNull();
    expect(row.airframeCycles).toBeNull();
  });

  it('rejects a missing registration', () => {
    expect(() => normalizeAircraft({ model: 'King Air' }, true)).toThrow(BadRequestException);
  });

  it('keeps a declared zero and rejects a negative counter', () => {
    expect(normalizeAircraft({ airframeHours: 0, airframeCycles: 0 }, false).airframeHours).toBe(0);
    expect(() => normalizeAircraft({ airframeHours: -1 }, false)).toThrow(BadRequestException);
  });

  it('accepts restricted and unavailable technical states', () => {
    expect(normalizeAircraft({ technicalStatus: 'restricted' }, false).technicalStatus).toBe('restricted');
    expect(normalizeAircraft({ technicalStatus: 'unavailable' }, false).technicalStatus).toBe('unavailable');
  });

  it('rejects a simulator enabled for Operations and a bad type designator', () => {
    expect(() => normalizeAircraft({ kind: 'simulator', operations: true }, false)).toThrow(/Operations/);
    expect(() => normalizeAircraft({ typeDesignator: 'B-350' }, false)).toThrow(/typeDesignator/);
    expect(normalizeAircraft({ typeDesignator: 'b350' }, false).typeDesignator).toBe('B350');
  });
});
