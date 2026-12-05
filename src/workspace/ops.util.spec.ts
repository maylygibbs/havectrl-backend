import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertExpenseReview,
  assertPayableSource,
  assertReady,
  assertSameCurrency,
  assertTransition,
  assertWithinBalance,
  nextStatuses,
  normalizeExpense,
  normalizeParty,
  normalizePayment,
  normalizeService,
} from './ops.util';

describe('operations input', () => {
  it('keeps a fee in USD and drops a blank flight', () => {
    const row = normalizeService(
      { kind: 'fee', provider: 'INAC', amount: 12.5, currency: 'usd', flightId: '  ', airport: 'svmi' },
      true,
    );
    expect(row).toMatchObject({
      kind: 'fee',
      provider: 'INAC',
      amount: 12.5,
      currency: 'USD',
      airport: 'SVMI',
      flightId: null,
      status: 'draft',
    });
  });

  it('rejects a zero amount and a self-approval', () => {
    expect(() => normalizeExpense({ category: 'Taxi', description: 'Crew', amount: 0, currency: 'USD' }, true)).toThrow(
      /greater than zero/,
    );
    expect(() => assertExpenseReview('pilot@demoa.local', 'Pilot@demoa.local', 'approved')).toThrow(/own expense/);
    expect(() => assertExpenseReview('pilot@demoa.local', 'ops@demoa.local', 'submitted')).toThrow(/author/);
  });

  it('settles one obligation in the same currency without passing the balance', () => {
    expect(() => normalizePayment({ serviceId: 'a', expenseId: 'b', amount: 10, currency: 'USD', method: 'transfer' })).toThrow(
      /one service or one expense/,
    );
    expect(() => assertSameCurrency('USD', 'VES')).toThrow(/currency/);
    expect(() => assertWithinBalance(100, 80, 21)).toThrow(/remaining/);
    const payment = normalizePayment({
      expenseId: 'expense-1',
      amount: 20,
      currency: 'VES',
      method: 'cash',
      officialUrl: 'https://ente.example/pay',
    });
    expect(payment.serviceId).toBeNull();
    expect(payment.officialUrl).toBe('https://ente.example/pay');
    expect(() => assertWithinBalance(100, 80, 20)).not.toThrow();
  });

  it('keeps ICAO-style fee validation and fuel delivery as two papers of the same money', () => {
    expect(nextStatuses('fee', 'draft')).toEqual(['pending_validation', 'cancelled']);
    expect(() => assertTransition('fee', 'draft', 'validated', 'skip')).toThrow(/not allowed/);
    expect(() => assertTransition('fee', 'pending_validation', 'validated', '')).toThrow(/reason/);
    expect(() => assertPayableSource('fee', 'draft')).toThrow(/validated/);
    expect(() =>
      assertReady('fee', 'validated', { verifiedParty: false, reference: 'A', dueOn: '2026-11-21' }),
    ).toThrow(/Verified party/);
    const fuel = normalizeService(
      {
        kind: 'fuel',
        provider: 'PDVSA',
        amount: 800,
        currency: 'USD',
        quantity: 1200,
        unit: 'L',
        fuelType: 'Jet A-1',
        channel: 'phone',
        recipient: 'SNA',
        message: 'Uplift SVMI',
        requestedAt: '2026-11-21T12:00:00Z',
      },
      true,
    );
    expect(fuel.quantity).toBe(1200);
    expect(() =>
      assertReady('fuel', 'partial', {
        quantity: 1200,
        deliveredQuantity: 1200,
        priorDelivered: 0,
        receivedAt: '2026-11-21T14:00:00Z',
        receiver: 'PIC',
      }),
    ).toThrow(/complete delivery/);
  });

  it('confirms a payment from written verification, not from a delivered quantity', () => {
    expect(() => assertReady('payment', 'confirmed', { verification: 'Bank statement TRF-100' })).not.toThrow();
    expect(() => assertReady('payment', 'reversed', { verification: 'Reversal note' })).not.toThrow();
    expect(() => assertReady('payment', 'confirmed', {})).toThrow(/Independent verification/);
  });

  it('requires a verification source to mark a party verified', () => {
    expect(() => normalizeParty({ name: 'INAC', kind: 'authority', verified: true }, true)).toThrow(/Verification/);
    expect(normalizeParty({ name: 'INAC', kind: 'authority', verified: true, verification: 'RIF on file' }, true).verified).toBe(
      true,
    );
  });
});
