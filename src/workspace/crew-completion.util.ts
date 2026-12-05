import { BadRequestException } from '@nestjs/common';
import { operationalDay } from './crew-assignment.util';

export const DOCUMENT_CATEGORIES = [
  'identity',
  'travel',
  'license',
  'instructor',
  'language',
  'medical',
  'training',
  'uniform',
  'other',
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

const CATEGORY_SET = new Set<string>(DOCUMENT_CATEGORIES);

export function normalizeDocumentOrder(categories: string[]): DocumentCategory[] {
  const cleaned = categories.map((item) => item.trim().toLowerCase());
  if (cleaned.length !== DOCUMENT_CATEGORIES.length || new Set(cleaned).size !== cleaned.length) {
    throw new BadRequestException('Document order must list each category once');
  }
  for (const item of cleaned) {
    if (!CATEGORY_SET.has(item)) throw new BadRequestException('Unknown document category');
  }
  return cleaned as DocumentCategory[];
}

export type EndorsementInput = {
  id?: string;
  model?: string;
  dutyRole?: string;
  issuedOn?: string;
  effectiveOn?: string;
  expiresOn?: string;
};

export type Endorsement = {
  id: string;
  model: string;
  dutyRole: string;
  issuedOn: string | null;
  effectiveOn: string | null;
  expiresOn: string | null;
};

const MODEL = /^[A-Z0-9]{2,4}$/;

export function normalizeEndorsements(rows: EndorsementInput[] | undefined): Endorsement[] {
  const list = rows ?? [];
  if (list.length > 20) throw new BadRequestException('A document accepts at most 20 ratings');
  return list.map((row, index) => {
    const model = (row.model ?? '').trim().toUpperCase();
    const dutyRole = (row.dutyRole ?? '').trim();
    if (!MODEL.test(model)) throw new BadRequestException('Rating designator must be 2 to 4 letters or digits');
    if (!dutyRole) throw new BadRequestException('Each rating needs a duty');
    const issuedOn = row.issuedOn?.trim() || null;
    const effectiveOn = row.effectiveOn?.trim() || null;
    const expiresOn = row.expiresOn?.trim() || null;
    if (expiresOn && issuedOn && expiresOn < issuedOn) {
      throw new BadRequestException('A rating cannot expire before it is issued');
    }
    if (expiresOn && effectiveOn && expiresOn < effectiveOn) {
      throw new BadRequestException('A rating cannot expire before it takes effect');
    }
    return {
      id: row.id?.trim() || `row-${index + 1}`,
      model,
      dutyRole,
      issuedOn,
      effectiveOn,
      expiresOn,
    };
  });
}

export function supersedeTarget(input: {
  decision: string;
  replacesId: string | null;
  effectiveOn: string | null;
  today: string;
}): string | null {
  if (input.decision !== 'accepted' || !input.replacesId) return null;
  if (input.effectiveOn && input.effectiveOn > input.today) return null;
  return input.replacesId;
}

export type DocumentAlert = 'expired' | 'due' | 'current';

export function documentAlert(expiresOn: string | null, today: string, horizonDays: number): DocumentAlert | null {
  if (!expiresOn) return null;
  const expires = expiresOn.slice(0, 10);
  if (expires < today) return 'expired';
  const exp = Date.parse(`${expires}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  const days = (exp - now) / 86400000;
  if (days <= horizonDays) return 'due';
  return 'current';
}

export type FlightMember = { workerId: string; role: string };

const FLIGHT_ROLES = new Set(['instructor', 'pic', 'fo', 'cabin', 'technician']);

export function assertFlightTeam(members: FlightMember[]) {
  if (members.length < 1 || members.length > 30) {
    throw new BadRequestException('A flight crew has between 1 and 30 people');
  }
  const ids = members.map((member) => member.workerId);
  if (new Set(ids).size !== ids.length) throw new BadRequestException('A person cannot be listed twice');
  const counts = new Map<string, number>();
  for (const member of members) {
    const role = member.role.trim().toLowerCase();
    if (!FLIGHT_ROLES.has(role)) throw new BadRequestException('Unknown flight duty');
    counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  for (const role of ['instructor', 'pic', 'fo']) {
    if ((counts.get(role) ?? 0) > 1) throw new BadRequestException('Only one person can hold that flight duty');
  }
}

export type DutyInterval = { workerId: string; startsAt: string; endsAt: string };

export type StoredDuty = DutyInterval & {
  activity: string;
  flightCode?: string | null;
  fullName?: string;
};

export function dutyOverlaps<T extends StoredDuty>(proposed: DutyInterval[], existing: T[]) {
  return proposed.map((slot) => {
    const start = Date.parse(slot.startsAt);
    const end = Date.parse(slot.endsAt);
    const overlaps = existing.filter((other) => {
      if (other.workerId !== slot.workerId) return false;
      const otherStart = Date.parse(other.startsAt);
      const otherEnd = Date.parse(other.endsAt);
      if ([start, end, otherStart, otherEnd].some((value) => Number.isNaN(value))) return false;
      return start < otherEnd && end > otherStart;
    });
    return { ...slot, overlaps };
  });
}

export type ShiftSlot = { activity: string; start: string; end: string };

export type RotationSlot = {
  workerId: string;
  activity: string;
  startsAt: string;
  endsAt: string;
  place: string;
};

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function eachDay(from: string, to: string, weekdays: number[]): string[] {
  if (to < from) throw new BadRequestException('The end date is before the start date');
  const days: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    const weekday = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (weekdays.length === 0 || weekdays.includes(weekday)) days.push(cursor);
    cursor = addDays(cursor, 1);
    if (days.length > 93) throw new BadRequestException('A standby rotation covers at most 93 days');
  }
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  if (span > 93) throw new BadRequestException('A standby rotation covers at most 93 days');
  return days;
}

function clock(value: string): string {
  if (!/^\d{2}:\d{2}$/.test(value)) throw new BadRequestException('Shift times use HH:MM');
  return value;
}

export function buildStandbyRotation(input: {
  from: string;
  to: string;
  weekdays?: number[];
  place: string;
  people: string[];
  shifts: ShiftSlot[];
  today?: string;
}): RotationSlot[] {
  const people = input.people.map((id) => id.trim()).filter(Boolean);
  const shifts = input.shifts;
  if (people.length < 1) throw new BadRequestException('Choose the people who rotate');
  if (shifts.length < 1 || shifts.length > 50) throw new BadRequestException('Choose between 1 and 50 shifts per day');
  if (people.length < shifts.length) throw new BadRequestException('There are fewer people than shifts in a day');
  const today = input.today ?? operationalDay();
  if (input.from < today) throw new BadRequestException('A standby rotation cannot start on a past day');
  const days = eachDay(input.from, input.to, input.weekdays ?? []);
  const slots: RotationSlot[] = [];
  let offset = 0;
  for (const day of days) {
    shifts.forEach((shift, index) => {
      const start = clock(shift.start);
      const end = clock(shift.end);
      const activity = shift.activity.trim();
      if (!activity || /flight|duty/i.test(activity)) {
        throw new BadRequestException('A flight is not created from the standby rotation');
      }
      const workerId = people[(offset + index) % people.length];
      const overnight = end <= start;
      const endDay = overnight ? addDays(day, 1) : day;
      slots.push({
        workerId,
        activity,
        startsAt: `${day}T${start}:00-04:00`,
        endsAt: `${endDay}T${end}:00-04:00`,
        place: input.place.trim(),
      });
    });
    offset = (offset + shifts.length) % people.length;
    if (slots.length > 250) throw new BadRequestException('A rotation creates at most 250 assignments');
  }
  return slots;
}

export const EXPERIENCE_CATEGORIES = new Set(['flight', 'simulator', 'technical', 'dispatch', 'cabin', 'line']);

export function normalizePreviousMinutes(input: {
  category?: string;
  totalMinutes: number;
  nightMinutes?: number;
  instrumentMinutes?: number;
  asOf?: string | null;
  today: string;
}) {
  const category = (input.category ?? 'flight').trim().toLowerCase();
  if (!EXPERIENCE_CATEGORIES.has(category)) throw new BadRequestException('Unknown experience category');
  if (!Number.isInteger(input.totalMinutes) || input.totalMinutes <= 0) {
    throw new BadRequestException('Hours must be greater than zero');
  }
  const night = input.nightMinutes ?? 0;
  const instrument = input.instrumentMinutes ?? 0;
  if (!Number.isInteger(night) || !Number.isInteger(instrument) || night < 0 || instrument < 0) {
    throw new BadRequestException('Night and instrument minutes must be whole numbers');
  }
  if (category !== 'flight' && category !== 'simulator' && (night > 0 || instrument > 0)) {
    throw new BadRequestException('Night and instrument apply to flight or simulator time');
  }
  if (night > input.totalMinutes || instrument > input.totalMinutes) {
    throw new BadRequestException('Night and instrument cannot exceed the total');
  }
  const asOf = input.asOf?.trim() || null;
  if (asOf && asOf > input.today) throw new BadRequestException('Previous experience cannot be dated in the future');
  return { category, totalMinutes: input.totalMinutes, nightMinutes: night, instrumentMinutes: instrument, asOf };
}

export function isFlightActivity(activity: string) {
  return /flight|duty/i.test(activity);
}
