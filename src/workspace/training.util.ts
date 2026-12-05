import { BadRequestException } from '@nestjs/common';

export const DIRECTORY_LISTINGS = ['crew', 'training'] as const;
export type DirectoryListing = (typeof DIRECTORY_LISTINGS)[number];

export const TRAINING_AUDIENCES = ['internal', 'external', 'both'] as const;
export const TRAINING_ACTIVITIES = ['theory', 'practical_ground', 'simulator', 'flight'] as const;
export const PARTICIPANT_TYPES = ['internal', 'external'] as const;
export const ATTENDANCE_STATES = ['present', 'absent', 'late', 'excused'] as const;
export const ASSESSMENT_OUTCOMES = ['pending', 'pass', 'fail'] as const;

const TRANSITIONS: Record<string, Record<string, string[]>> = {
  program: { draft: ['active'], active: ['archived'] },
  course: { draft: ['open', 'cancelled'], open: ['cancelled'] },
  participant: { active: ['archived'], archived: ['active'] },
  enrollment: { pending: ['enrolled', 'withdrawn'], enrolled: ['withdrawn'] },
  session: {
    draft: ['scheduled', 'cancelled'],
    scheduled: ['confirmed', 'cancelled'],
    confirmed: ['in_progress', 'cancelled'],
    in_progress: ['signed'],
    signed: ['credited'],
  },
  template: { draft: ['published'], published: ['archived'] },
  assessment: { scored: ['published'] },
  document: { draft: ['received'], received: ['review'], review: ['validated', 'rejected'] },
  material: { draft: ['published'], published: ['archived'] },
  certificate: { draft: ['issued'] },
  quality: { open: ['closed'] },
};

export function normalizeListings(input: unknown): DirectoryListing[] {
  const raw = Array.isArray(input) ? input : [];
  const values = [...new Set(raw.map((value) => String(value ?? '').trim()).filter(Boolean))];
  if (!values.length) throw new BadRequestException('At least one directory is required');
  if (values.some((value) => !DIRECTORY_LISTINGS.includes(value as DirectoryListing))) {
    throw new BadRequestException('Unknown directory');
  }
  return DIRECTORY_LISTINGS.filter((value) => values.includes(value));
}

export function assertTrainingTransition(kind: string, from: string, to: string) {
  if (TRANSITIONS[kind]?.[from]?.includes(to) !== true) {
    throw new BadRequestException('That status change is not allowed');
  }
  return to;
}

function requiredText(value: string | undefined, field: string, max = 150) {
  const text = value?.trim() ?? '';
  if (!text) throw new BadRequestException(`${field} is required`);
  if (text.length > max) throw new BadRequestException(`${field} is too long`);
  return text;
}

function optionalText(value: string | undefined, max = 4000) {
  const text = value?.trim() ?? '';
  if (text.length > max) throw new BadRequestException('Text is too long');
  return text;
}

function optionalDate(value: string | undefined) {
  const text = value?.trim() ?? '';
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
    throw new BadRequestException('Date is invalid');
  }
  return text;
}

function optionalInstant(value: string | undefined) {
  const text = value?.trim() ?? '';
  if (!text) return null;
  if (Number.isNaN(Date.parse(text))) throw new BadRequestException('Date and time are invalid');
  return new Date(text).toISOString();
}

function optionalId(value: string | undefined) {
  const text = value?.trim() ?? '';
  return text || null;
}

function optionalMinutes(value: number | string | null | undefined) {
  if (value == null || value === '') return null;
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 100000) {
    throw new BadRequestException('minutes must be between 0 and 100000');
  }
  return minutes;
}

function requiredId(value: string | undefined, field: string) {
  const text = optionalId(value);
  if (!text) throw new BadRequestException(`${field} is required`);
  return text;
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], field: string, fallback?: T): T {
  const text = (value?.trim() || fallback || '') as T;
  if (!allowed.includes(text)) throw new BadRequestException(`Unknown ${field}`);
  return text;
}

export function normalizeProgram(body: {
  code?: string;
  edition?: string;
  title?: string;
  audience?: string;
  responsible?: string;
  platform?: string;
  source?: string;
  description?: string;
  requirements?: string;
  completionRules?: string;
}) {
  return {
    code: requiredText(body.code, 'code', 40),
    edition: requiredText(body.edition, 'edition'),
    title: requiredText(body.title, 'title'),
    audience: oneOf(body.audience, TRAINING_AUDIENCES, 'audience', 'both'),
    responsible: optionalText(body.responsible, 150),
    platform: optionalText(body.platform, 150),
    source: optionalText(body.source),
    description: optionalText(body.description),
    requirements: optionalText(body.requirements),
    completionRules: optionalText(body.completionRules),
  };
}

export function normalizeCourse(body: {
  programId?: string;
  code?: string;
  title?: string;
  startsOn?: string;
  endsOn?: string;
  capacity?: number;
  site?: string;
  provider?: string;
  responsible?: string;
}) {
  const startsOn = optionalDate(body.startsOn);
  const endsOn = optionalDate(body.endsOn);
  if (startsOn && endsOn && endsOn < startsOn) throw new BadRequestException('The end date is before the start');
  const capacity = Number(body.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) {
    throw new BadRequestException('capacity must be between 1 and 10000');
  }
  return {
    programId: requiredId(body.programId, 'programId'),
    code: requiredText(body.code, 'code'),
    title: requiredText(body.title, 'title'),
    startsOn,
    endsOn,
    capacity,
    site: optionalText(body.site, 150),
    provider: optionalText(body.provider, 150),
    responsible: optionalText(body.responsible, 150),
  };
}

export function normalizeParticipant(body: {
  workerId?: string;
  code?: string;
  type?: string;
  fullName?: string;
  contact?: string;
  company?: string;
  email?: string;
}) {
  const type = oneOf(body.type, PARTICIPANT_TYPES, 'type');
  const workerId = optionalId(body.workerId);
  if (type === 'internal' && !workerId) throw new BadRequestException('workerId is required for an internal participant');
  if (type === 'external' && !body.fullName?.trim()) {
    throw new BadRequestException('fullName is required for an external participant');
  }
  return {
    workerId,
    code: requiredText(body.code, 'code'),
    type,
    fullName: optionalText(body.fullName, 150),
    contact: optionalText(body.contact, 150),
    company: optionalText(body.company, 150),
    email: optionalText(body.email, 200).toLowerCase() || null,
  };
}

export function normalizeEnrollment(body: { participantId?: string; courseId?: string; enrolledOn?: string; notes?: string }) {
  return {
    participantId: requiredId(body.participantId, 'participantId'),
    courseId: requiredId(body.courseId, 'courseId'),
    enrolledOn: optionalDate(body.enrolledOn),
    notes: optionalText(body.notes),
  };
}

export function normalizeSession(body: {
  courseId?: string;
  title?: string;
  activity?: string;
  startsAt?: string;
  endsAt?: string;
  zone?: string;
  location?: string;
  preparation?: string;
  aircraftId?: string;
  instructorId?: string;
  simDevice?: string;
  simMinutes?: number | string | null;
  simNote?: string;
}) {
  const startsAt = optionalInstant(body.startsAt);
  const endsAt = optionalInstant(body.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw new BadRequestException('The end must be after the start');
  }
  const zone = optionalText(body.zone, 80) || 'America/Caracas';
  try {
    new Intl.DateTimeFormat('es', { timeZone: zone }).format();
  } catch {
    throw new BadRequestException('Unknown timezone');
  }
  const activity = oneOf(body.activity, TRAINING_ACTIVITIES, 'activity');
  const simMinutes = optionalMinutes(body.simMinutes);
  if (activity !== 'simulator' && (simMinutes != null || optionalText(body.simDevice, 150) || optionalText(body.simNote))) {
    throw new BadRequestException('Simulator log fields belong on a simulator session');
  }
  return {
    courseId: requiredId(body.courseId, 'courseId'),
    title: requiredText(body.title, 'title'),
    activity,
    startsAt,
    endsAt,
    zone,
    location: optionalText(body.location, 150),
    preparation: optionalText(body.preparation),
    aircraftId: optionalId(body.aircraftId),
    instructorId: optionalId(body.instructorId),
    simDevice: activity === 'simulator' ? optionalText(body.simDevice, 150) : '',
    simMinutes: activity === 'simulator' ? simMinutes : null,
    simNote: activity === 'simulator' ? optionalText(body.simNote) : '',
  };
}

export function normalizeTemplate(body: {
  programId?: string;
  code?: string;
  edition?: string;
  title?: string;
  minimum?: number | null;
}) {
  const minimum = body.minimum == null ? null : Number(body.minimum);
  if (minimum != null && (!Number.isFinite(minimum) || minimum < 0 || minimum > 100)) {
    throw new BadRequestException('minimum must be between 0 and 100');
  }
  return {
    programId: requiredId(body.programId, 'programId'),
    code: requiredText(body.code, 'code'),
    edition: requiredText(body.edition, 'edition'),
    title: requiredText(body.title, 'title'),
    minimum,
  };
}

export function normalizeAssessment(body: {
  enrollmentId?: string;
  templateId?: string;
  sessionId?: string;
  attempt?: number;
  observations?: string;
}) {
  const attempt = Number(body.attempt ?? 1);
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > 999) {
    throw new BadRequestException('attempt must be between 1 and 999');
  }
  return {
    enrollmentId: requiredId(body.enrollmentId, 'enrollmentId'),
    templateId: requiredId(body.templateId, 'templateId'),
    sessionId: optionalId(body.sessionId),
    attempt,
    observations: optionalText(body.observations),
  };
}

export function assessmentOutcome(score: number, minimum: number | null) {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new BadRequestException('score must be between 0 and 100');
  }
  if (minimum == null) return score >= 0 ? 'pass' : 'fail';
  return score >= minimum ? 'pass' : 'fail';
}

export function normalizeAssessmentScore(body: { score?: number | string }) {
  const score = Number(body.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new BadRequestException('score must be between 0 and 100');
  }
  return Math.round(score * 100) / 100;
}

export function normalizeAttendance(body: {
  sessionId?: string;
  enrollmentId?: string;
  state?: string;
  minutes?: number | string | null;
  notes?: string;
}) {
  return {
    sessionId: requiredId(body.sessionId, 'sessionId'),
    enrollmentId: requiredId(body.enrollmentId, 'enrollmentId'),
    state: oneOf(body.state, ATTENDANCE_STATES, 'state'),
    minutes: optionalMinutes(body.minutes),
    notes: optionalText(body.notes),
  };
}

export function normalizeMaterial(body: {
  programId?: string;
  title?: string;
  edition?: string;
  category?: string;
  instructions?: string;
}) {
  return {
    programId: requiredId(body.programId, 'programId'),
    title: requiredText(body.title, 'title'),
    edition: requiredText(body.edition, 'edition'),
    category: optionalText(body.category, 150),
    instructions: optionalText(body.instructions),
  };
}

export function normalizeCertificate(body: {
  participantId?: string;
  courseId?: string;
  statement?: string;
  issuedOn?: string;
}) {
  return {
    participantId: requiredId(body.participantId, 'participantId'),
    courseId: optionalId(body.courseId),
    statement: requiredText(body.statement, 'statement', 4000),
    issuedOn: optionalDate(body.issuedOn),
  };
}

export function normalizeQuality(body: {
  title?: string;
  source?: string;
  owner?: string;
  dueOn?: string;
  notes?: string;
}) {
  return {
    title: requiredText(body.title, 'title'),
    source: optionalText(body.source, 150),
    owner: optionalText(body.owner, 150),
    dueOn: optionalDate(body.dueOn),
    notes: optionalText(body.notes),
  };
}

export function normalizeTrainingDocument(body: {
  participantId?: string;
  title?: string;
  edition?: string;
  issuedOn?: string;
  expiresOn?: string;
  comment?: string;
  internalNote?: string;
}) {
  const issuedOn = optionalDate(body.issuedOn);
  const expiresOn = optionalDate(body.expiresOn);
  if (issuedOn && expiresOn && expiresOn < issuedOn) {
    throw new BadRequestException('The expiry is before the issue date');
  }
  return {
    participantId: requiredId(body.participantId, 'participantId'),
    title: requiredText(body.title, 'title'),
    edition: requiredText(body.edition, 'edition'),
    issuedOn,
    expiresOn,
    comment: optionalText(body.comment),
    internalNote: optionalText(body.internalNote),
  };
}
