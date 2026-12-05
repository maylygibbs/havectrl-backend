import { describe, expect, it } from 'vitest';
import {
  SMS_REPORT_SEARCH,
  assertSmsNarrativeLocked,
  assertSmsTransition,
  nextSmsStatuses,
  normalizeAction,
  normalizeDocument,
  normalizeRisk,
  normalizeSmsReport,
  normalizeSmsStatus,
  reporterEmail,
} from './sms.util';

describe('sms report', () => {
  it('drops the author when the report is anonymous', () => {
    const row = normalizeSmsReport({ title: ' Bird ', narrative: 'Seen on the ramp', anonymous: true, severity: 'HIGH' });
    expect(row).toMatchObject({ title: 'Bird', anonymous: true, severity: 'high' });
    expect(reporterEmail(true, 'pilot@demoa.local')).toBeNull();
    expect(reporterEmail(false, 'pilot@demoa.local')).toBe('pilot@demoa.local');
  });

  it('rejects an unknown status', () => {
    expect(() => normalizeSmsStatus('published')).toThrow(/status/);
    expect(normalizeSmsStatus('in_review')).toBe('in_review');
  });

  it('does not search the reserved narrative or the author email', () => {
    expect(SMS_REPORT_SEARCH).toEqual(['title', 'severity', 'status']);
    expect(SMS_REPORT_SEARCH).not.toContain('narrative');
    expect(SMS_REPORT_SEARCH).not.toContain('reporter_email');
  });

  it('protects the original report narrative', () => {
    expect(() => assertSmsNarrativeLocked('Seen on the ramp', 'rewritten')).toThrow(/original report/);
    expect(() => assertSmsNarrativeLocked('Seen on the ramp', 'Seen on the ramp')).not.toThrow();
  });

  it('does not accept a risk formally', () => {
    expect(nextSmsStatuses('risk', 'under_review')).not.toContain('accepted');
    expect(() =>
      normalizeRisk({ title: 'Bird', hazard: 'Wildlife', status: 'accepted' }),
    ).toThrow(/status|acceptance/);
  });

  it('requires effectiveness verification to close an action', () => {
    expect(() => normalizeAction({ title: 'Brief crew', status: 'closed' })).toThrow(/verification/);
    const row = normalizeAction({ title: 'Brief crew', status: 'closed', verification: 'No recurrence in 30 days' });
    expect(row.verification).toBe('No recurrence in 30 days');
  });

  it('requires a deidentified safety document before review', () => {
    expect(() =>
      normalizeDocument({ title: 'Bird notice', body: 'A bird was seen', status: 'sms_review', deidentified: false }),
    ).toThrow(/deidentified/);
    const row = normalizeDocument({
      title: 'Bird notice',
      body: 'Wildlife near the ramp. No names.',
      status: 'sms_review',
      deidentified: true,
    });
    expect(row.deidentified).toBe(true);
  });

  it('keeps report status changes inside the reserved flow', () => {
    expect(() => assertSmsTransition('report', 'open', 'closed', '')).toThrow(/reason/);
    expect(() => assertSmsTransition('report', 'open', 'in_review', 'start')).not.toThrow();
  });
});
