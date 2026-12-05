import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

const MEETING_STATUSES = new Set(['draft', 'scheduled', 'cancelled', 'ended']);
const MEETING_FLOWS: Record<string, string[]> = {
  draft: ['scheduled', 'cancelled'],
  scheduled: ['cancelled', 'ended'],
  cancelled: [],
  ended: [],
};
const MINUTES_STATUSES = new Set(['draft', 'under_review', 'pending_acknowledgments', 'superseded']);
const MINUTES_FLOWS: Record<string, string[]> = {
  draft: ['under_review'],
  under_review: ['draft', 'pending_acknowledgments'],
  pending_acknowledgments: ['superseded'],
  superseded: [],
};
const PROVIDERS = new Set(['unconfigured', 'teams', 'zoom', 'meet']);
const PROVIDER_HOSTS: Record<string, string[]> = {
  teams: ['teams.microsoft.com', 'teams.live.com'],
  zoom: ['zoom.us'],
  meet: ['meet.google.com'],
};
const RSVP = new Set(['accepted', 'declined']);
const MEANINGS = new Set(['read_acknowledgment', 'content_agreement']);
const CALL_TYPES = new Set(['audio', 'video']);
const CALL_RESULTS = new Set(['not_connected', 'cancelled', 'reported']);

export type MeetingInput = {
  title?: string;
  startsAt?: string;
  endsAt?: string;
  timeZone?: string;
  agenda?: string;
  description?: string | null;
  status?: string;
  provider?: string;
  locationUrl?: string | null;
  participants?: string[];
  contextRef?: string | null;
};

export type MinutesRecordInput = {
  meetingId?: string;
  title?: string;
  attendees?: string[];
  absent?: string | null;
  topics?: string;
  agreements?: string;
  actions?: string | null;
  meaning?: string;
  replacesId?: string | null;
};

export type ResponseInput = {
  response?: string;
  notes?: string | null;
};

export type MinutesAckInput = {
  meaning?: string;
  notes?: string | null;
};

export type CallNoteInput = {
  title?: string;
  participants?: string[];
  callType?: string;
  result?: string;
  contextRef?: string | null;
  notes?: string | null;
};

export function normalizeEmails(values: string[] | undefined, label: string, required: boolean) {
  const list = (values ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (new Set(list).size !== list.length) throw new BadRequestException(`${label} must not repeat`);
  if (list.length > 100) throw new BadRequestException(`${label} is too long`);
  if (required && !list.length) throw new BadRequestException(`${label} is required`);
  return list;
}

export function normalizeMeeting(body: MeetingInput, requireAll = true) {
  const title = body.title?.trim() ?? '';
  const agenda = body.agenda?.trim() ?? '';
  const startsAt = body.startsAt?.trim() ?? '';
  const endsAt = body.endsAt?.trim() ?? '';
  const timeZone = body.timeZone?.trim() || (requireAll ? 'UTC' : undefined);
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'draft' : undefined);
  const provider = body.provider?.trim().toLowerCase() || (requireAll ? 'unconfigured' : undefined);
  if (requireAll && (!title || !agenda || !startsAt || !endsAt)) {
    throw new BadRequestException('title, startsAt, endsAt and agenda are required');
  }
  if (startsAt && Number.isNaN(Date.parse(startsAt))) throw new BadRequestException('startsAt must be a date and time');
  if (endsAt && Number.isNaN(Date.parse(endsAt))) throw new BadRequestException('endsAt must be a date and time');
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw new BadRequestException('endsAt must be after startsAt');
  }
  if (timeZone) assertTimeZone(timeZone);
  if (status && !MEETING_STATUSES.has(status)) throw new BadRequestException('Unknown meeting status');
  if (provider && !PROVIDERS.has(provider)) throw new BadRequestException('Unknown meeting provider');
  const locationUrl = optionalMeetingUrl(body.locationUrl, provider);
  if ((status ?? 'draft') === 'scheduled') {
    assertScheduledMeeting(provider ?? 'unconfigured', locationUrl);
  }
  return {
    title: title || undefined,
    agenda: agenda || undefined,
    startsAt: startsAt || undefined,
    endsAt: endsAt || undefined,
    timeZone,
    description: optionalText(body.description),
    status,
    provider,
    locationUrl,
    participants:
      body.participants !== undefined || requireAll
        ? normalizeEmails(body.participants, 'participants', false)
        : undefined,
    contextRef: optionalText(body.contextRef),
  };
}

export function assertScheduledMeeting(provider: string, locationUrl: string | null | undefined) {
  if (provider !== 'unconfigured' && !locationUrl) {
    throw new BadRequestException('A scheduled meeting with a provider needs an HTTPS link of that provider');
  }
}

export function nextMeetingStatus(from: string, to: string) {
  if (!MEETING_FLOWS[from]?.includes(to)) throw new BadRequestException('Invalid meeting transition');
  return to;
}

export function normalizeMinutesRecord(body: MinutesRecordInput, requireAll = true) {
  const meetingId = body.meetingId?.trim() ?? '';
  const title = body.title?.trim() ?? '';
  const topics = body.topics?.trim() ?? '';
  const agreements = body.agreements?.trim() ?? '';
  const meaning = body.meaning?.trim().toLowerCase() || (requireAll ? '' : undefined);
  if (requireAll && (!meetingId || !title || !topics || !agreements || !meaning)) {
    throw new BadRequestException('meetingId, title, topics, agreements and meaning are required');
  }
  if (meaning && !MEANINGS.has(meaning)) throw new BadRequestException('Unknown minutes meaning');
  const attendees = body.attendees !== undefined ? normalizeEmails(body.attendees, 'attendees', requireAll) : undefined;
  return {
    meetingId: meetingId || undefined,
    title: title || undefined,
    attendees,
    absent: optionalText(body.absent),
    topics: topics || undefined,
    agreements: agreements || undefined,
    actions: optionalText(body.actions),
    meaning,
    replacesId: optionalText(body.replacesId),
  };
}

export function minutesContentHash(input: {
  title: string;
  attendees: string[];
  absent: string;
  topics: string;
  agreements: string;
  actions: string;
  meaning: string;
}) {
  const canonical = JSON.stringify({
    title: input.title,
    attendees: [...input.attendees].map((email) => email.toLowerCase()).sort(),
    absent: input.absent,
    topics: input.topics,
    agreements: input.agreements,
    actions: input.actions,
    meaning: input.meaning,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function nextMinutesStatus(from: string, to: string) {
  if (!MINUTES_FLOWS[from]?.includes(to)) throw new BadRequestException('Invalid minutes transition');
  return to;
}

export function minutesIsFrozen(status: string) {
  return status === 'pending_acknowledgments' || status === 'superseded';
}

export function normalizeResponse(body: ResponseInput) {
  const response = body.response?.trim().toLowerCase() ?? '';
  if (!RSVP.has(response)) throw new BadRequestException('response must be accepted or declined');
  return { response, notes: optionalText(body.notes) ?? '' };
}

export function normalizeMinutesAck(body: MinutesAckInput, expectedMeaning: string, expectedHash: string) {
  const meaning = body.meaning?.trim().toLowerCase() || expectedMeaning;
  if (!MEANINGS.has(meaning)) throw new BadRequestException('Unknown acknowledgment meaning');
  if (meaning !== expectedMeaning) throw new BadRequestException('Acknowledgment meaning must match this version');
  return {
    meaning,
    notes: optionalText(body.notes) ?? '',
    contentHash: expectedHash,
  };
}

export function normalizeCallNote(body: CallNoteInput) {
  const title = body.title?.trim() ?? '';
  const callType = body.callType?.trim().toLowerCase() ?? '';
  const result = body.result?.trim().toLowerCase() ?? '';
  if (!title) throw new BadRequestException('title is required');
  if (!CALL_TYPES.has(callType)) throw new BadRequestException('Unknown call type');
  if (!CALL_RESULTS.has(result)) throw new BadRequestException('Unknown call result');
  return {
    title,
    participants: normalizeEmails(body.participants, 'participants', true),
    callType,
    result,
    contextRef: optionalText(body.contextRef),
    notes: optionalText(body.notes) ?? '',
  };
}

function optionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  return text || null;
}

function assertTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
  } catch {
    throw new BadRequestException('Invalid time zone');
  }
}

function optionalMeetingUrl(value: string | null | undefined, provider: string | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  if (!text) return null;
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new BadRequestException('locationUrl must be an HTTPS address');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new BadRequestException('locationUrl must be an HTTPS address without credentials');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host === '::1' || /^\d+(?:\.\d+){3}$/.test(host)) {
    throw new BadRequestException('locationUrl cannot point to an internal address');
  }
  if (provider && provider !== 'unconfigured') {
    const domains = PROVIDER_HOSTS[provider] ?? [];
    if (!domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
      throw new BadRequestException('locationUrl does not match the selected provider');
    }
  }
  return parsed.href;
}

/** @deprecated kept for the thin PUT that copies text into a draft minutes row */
export type MinutesInput = {
  minutes?: string;
  minutesStatus?: string;
};

export function normalizeMinutes(body: MinutesInput) {
  const minutes = body.minutes?.trim() ?? '';
  const minutesStatus = body.minutesStatus?.trim().toLowerCase() || 'draft';
  if (!MINUTES_STATUSES.has(minutesStatus) && minutesStatus !== 'recorded') {
    throw new BadRequestException('Unknown minutes status');
  }
  if ((minutesStatus === 'recorded' || minutesStatus === 'pending_acknowledgments') && !minutes) {
    throw new BadRequestException('Recorded minutes need text');
  }
  return { minutes, minutesStatus };
}
