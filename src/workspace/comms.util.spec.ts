import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  minutesContentHash,
  nextMeetingStatus,
  nextMinutesStatus,
  normalizeCallNote,
  normalizeMeeting,
  normalizeMinutesAck,
  normalizeMinutesRecord,
  normalizeResponse,
} from './comms.util';

describe('communication', () => {
  it('accepts an internal draft and rejects a mismatched provider link', () => {
    const row = normalizeMeeting({
      title: ' Brief ',
      startsAt: '2026-11-12T14:00:00.000Z',
      endsAt: '2026-11-12T15:00:00.000Z',
      agenda: 'Weather and aircraft',
      participants: ['pilot@demoa.local', 'ops@demoa.local'],
      locationUrl: '  ',
    });
    expect(row).toMatchObject({ title: 'Brief', status: 'draft', locationUrl: null, provider: 'unconfigured' });
    expect(() =>
      normalizeMeeting({
        title: 'Ops',
        startsAt: '2026-11-12T14:00:00.000Z',
        endsAt: '2026-11-12T15:00:00.000Z',
        agenda: 'Agenda',
        participants: ['pilot@demoa.local'],
        provider: 'zoom',
        status: 'scheduled',
        locationUrl: 'https://teams.microsoft.com/l/meetup/x',
      }),
    ).toThrow(/provider/);
  });

  it('requires a later end, a real time zone and unique participants', () => {
    const base = {
      title: 'Ops',
      startsAt: '2026-11-12T14:00:00.000Z',
      endsAt: '2026-11-12T15:00:00.000Z',
      agenda: 'Agenda',
      participants: ['pilot@demoa.local'],
    };
    expect(() => normalizeMeeting({ ...base, endsAt: '2026-11-12T13:00:00.000Z' })).toThrow(/after/);
    expect(() => normalizeMeeting({ ...base, timeZone: 'Not/AZone' })).toThrow(/time zone/i);
    expect(() => normalizeMeeting({ ...base, participants: ['a@x.local', 'A@x.local'] })).toThrow(/repeat/);
  });

  it('hashes minutes content, freezes only after review, and binds the acknowledgment to that hash', () => {
    const content = {
      title: 'Brief',
      attendees: ['ops@demoa.local', 'pilot@demoa.local'],
      absent: '',
      topics: 'Weather',
      agreements: 'Hold',
      actions: 'Review log',
      meaning: 'read_acknowledgment',
    };
    const hash = minutesContentHash(content);
    expect(hash).toHaveLength(64);
    expect(minutesContentHash({ ...content, attendees: ['pilot@demoa.local', 'ops@demoa.local'] })).toBe(hash);
    expect(() => nextMinutesStatus('draft', 'pending_acknowledgments')).toThrow(BadRequestException);
    nextMinutesStatus('under_review', 'pending_acknowledgments');
    const ack = normalizeMinutesAck({ meaning: 'read_acknowledgment' }, 'read_acknowledgment', hash);
    expect(ack.contentHash).toBe(hash);
    expect(() => normalizeMinutesAck({ meaning: 'content_agreement' }, 'read_acknowledgment', hash)).toThrow(
      /meaning/,
    );
  });

  it('keeps RSVP as intention and a call note as a manual record', () => {
    expect(normalizeResponse({ response: ' Accepted ', notes: ' late ' })).toEqual({
      response: 'accepted',
      notes: 'late',
    });
    expect(normalizeCallNote({
      title: 'Hold short',
      participants: ['ops@demoa.local'],
      callType: 'audio',
      result: 'not_connected',
    })).toMatchObject({ callType: 'audio', result: 'not_connected' });
    nextMeetingStatus('scheduled', 'ended');
    expect(
      normalizeMinutesRecord({
        meetingId: 'meet-1',
        title: 'Acta',
        attendees: ['pilot@demoa.local'],
        topics: 'Clima',
        agreements: 'Esperar',
        meaning: 'content_agreement',
      }).meaning,
    ).toBe('content_agreement');
  });
});
