import { BadRequestException } from '@nestjs/common';

export const ASSIGNMENT_ZONES = ['UTC', 'America/Caracas'] as const;
export type AssignmentZone = (typeof ASSIGNMENT_ZONES)[number];
export const ASSIGNMENT_SCHEDULE_STATUSES = ['draft', 'cancelled'] as const;
export type AssignmentScheduleStatus = (typeof ASSIGNMENT_SCHEDULE_STATUSES)[number];

const HAS_OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/i;

export type CrewAssignmentInput = {
  activity?: string;
  startsAt?: string;
  endsAt?: string;
  notes?: string;
  title?: string;
  zone?: string;
  location?: string;
  reference?: string;
  dutyFunction?: string;
  scheduleStatus?: string;
  changeReason?: string;
  flightCode?: string;
  origin?: string;
  destination?: string;
  aircraftRegistration?: string;
  workerId?: string;
};

function asZone(value: string | undefined): AssignmentZone {
  const zone = value?.trim() || 'America/Caracas';
  if (zone === 'UTC' || zone === 'America/Caracas') return zone;
  throw new BadRequestException('Zone must be UTC or America/Caracas');
}

function asScheduleStatus(value: string | undefined): AssignmentScheduleStatus {
  const status = value?.trim() || 'draft';
  if (status === 'draft' || status === 'cancelled') return status;
  throw new BadRequestException('Status must be draft or cancelled');
}

function asOffsetInstant(value: string, label: string) {
  if (!HAS_OFFSET.test(value)) {
    throw new BadRequestException(`${label} must include a zone offset`);
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new BadRequestException('Invalid start or end datetime');
  return { value, ms };
}

export function normalizeCrewAssignment(body: CrewAssignmentInput) {
  const activity = body.activity?.trim() ?? '';
  const startsAt = body.startsAt?.trim() ?? '';
  const endsAt = body.endsAt?.trim() ?? '';
  const notes = body.notes?.trim() ?? '';
  const title = body.title?.trim() ?? '';
  const zone = asZone(body.zone);
  const location = body.location?.trim() ?? '';
  const reference = body.reference?.trim() ?? '';
  const dutyFunction = body.dutyFunction?.trim() ?? '';
  const scheduleStatus = asScheduleStatus(body.scheduleStatus);
  const changeReason = body.changeReason?.trim() ?? '';
  const flightCode = body.flightCode?.trim().toUpperCase() || null;
  const origin = body.origin?.trim().toUpperCase() || null;
  const destination = body.destination?.trim().toUpperCase() || null;
  const aircraftRegistration = body.aircraftRegistration?.trim().toUpperCase() || null;

  if (!activity || !startsAt || !endsAt) {
    throw new BadRequestException('Activity, start and end are required');
  }
  if (title.length < 2 || title.length > 100) {
    throw new BadRequestException('Description must be 2 to 100 characters');
  }

  const start = asOffsetInstant(startsAt, 'Start');
  const end = asOffsetInstant(endsAt, 'End');
  if (end.ms <= start.ms) {
    throw new BadRequestException('End must be after start');
  }
  if (scheduleStatus === 'cancelled' && !changeReason) {
    throw new BadRequestException('A cancelled assignment needs a reason');
  }

  return {
    activity,
    startsAt: start.value,
    endsAt: end.value,
    notes,
    title,
    zone,
    location,
    reference,
    dutyFunction,
    scheduleStatus,
    changeReason,
    flightCode,
    origin,
    destination,
    aircraftRegistration,
  };
}

export type ExistingAssignment = {
  activity: string;
  startsAt: string;
  endsAt: string;
};

export const CREW_OPS_TZ = 'America/Caracas';

export function operationalDay(value: string | Date = new Date()): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('Invalid start or end datetime');
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CREW_OPS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!year || !month || !day) throw new BadRequestException('Invalid start or end datetime');
  return `${year}-${month}-${day}`;
}

export function assertNotPlanningInThePast(input: {
  startsAt: string;
  previousStartsAt?: string | null;
  today?: string;
}) {
  const today = input.today ?? operationalDay();
  const day = operationalDay(input.startsAt);
  if (day >= today) return;
  if (input.previousStartsAt && operationalDay(input.previousStartsAt) === day) return;
  throw new BadRequestException('A past day cannot receive a new assignment');
}

function overlaps(start: number, end: number, otherStart: number, otherEnd: number) {
  return start < otherEnd && end > otherStart;
}

function isRestOrDayOff(activity: string) {
  const value = activity.toLowerCase();
  return value.includes('rest') || value.includes('day off') || value.includes('descanso') || value.includes('libre');
}

export function assertAssignmentAllowed(input: {
  activity: string;
  startsAt: string;
  endsAt: string;
  licenseExpires: string | null;
  flightCode: string | null;
  knownFlightCodes: string[];
  existing: ExistingAssignment[];
}) {
  const start = Date.parse(input.startsAt);
  const end = Date.parse(input.endsAt);
  const isFlight = /flight|duty/i.test(input.activity);
  if (isFlight && (!input.flightCode || !input.knownFlightCodes.includes(input.flightCode))) {
    throw new BadRequestException('Choose a flight that is already loaded');
  }
  if (input.licenseExpires) {
    const expiry = Date.parse(`${input.licenseExpires.slice(0, 10)}T23:59:59.999Z`);
    if (!Number.isNaN(expiry) && start > expiry) {
      throw new BadRequestException('The license is not valid for this assignment');
    }
  }
  for (const row of input.existing) {
    const otherStart = Date.parse(row.startsAt);
    const otherEnd = Date.parse(row.endsAt);
    if (Number.isNaN(otherStart) || Number.isNaN(otherEnd) || !overlaps(start, end, otherStart, otherEnd)) continue;
    if (isRestOrDayOff(row.activity)) {
      throw new BadRequestException('This interval falls on rest or a day off');
    }
    throw new BadRequestException('This person is already assigned in that interval');
  }
}

export function publicationAfterPublish(current: string, hasApprovedChange: boolean) {
  if (hasApprovedChange) {
    return { status: 'amended' as const, changed: current !== 'amended', appliedChange: true };
  }
  if (current !== 'published' && current !== 'amended') {
    return { status: 'published' as const, changed: true, appliedChange: false };
  }
  return {
    status: current === 'amended' ? ('amended' as const) : ('published' as const),
    changed: false,
    appliedChange: false,
  };
}
