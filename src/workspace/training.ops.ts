import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { mapPgUnique } from './crew.util';
import { PageParams, pagedSelect, searchClause } from './page.util';
import {
  assertTrainingTransition,
  assessmentOutcome,
  normalizeAssessment,
  normalizeAssessmentScore,
  normalizeAttendance,
  normalizeCertificate,
  normalizeCourse,
  normalizeEnrollment,
  normalizeMaterial,
  normalizeParticipant,
  normalizeProgram,
  normalizeQuality,
  normalizeSession,
  normalizeTemplate,
  normalizeTrainingDocument,
  type DirectoryListing,
} from './training.util';

type Page = PageParams;

async function live(db: PoolClient, table: string, id: string, extra = '') {
  const { rows } = await db.query(
    `SELECT * FROM training.${table} WHERE id = $1 AND deleted_at IS NULL ${extra}`,
    [id],
  );
  if (!rows[0]) throw new NotFoundException('Record not found');
  return rows[0] as Record<string, unknown>;
}

async function uniqueEmployeeCode(db: PoolClient, seed: string) {
  const base = `TRN-${seed.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'persona'}`.toUpperCase();
  for (let i = 0; i < 8; i += 1) {
    const code = i === 0 ? base : `${base}-${i + 1}`;
    const { rows } = await db.query(`SELECT 1 FROM crew.workers WHERE employee_code = $1`, [code]);
    if (!rows[0]) return code;
  }
  return `TRN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export async function syncDirectoryListings(
  db: PoolClient,
  input: { email: string; name: string; listings: DirectoryListing[] },
) {
  const found = await db.query<{ id: string; employee_code: string }>(
    `SELECT id::text AS id, employee_code FROM crew.workers
     WHERE deleted_at IS NULL AND email IS NOT NULL AND lower(email) = lower($1)
     ORDER BY employee_code LIMIT 1`,
    [input.email],
  );
  let workerId = found.rows[0]?.id;
  let employeeCode = found.rows[0]?.employee_code;
  if (workerId) {
    await db.query(`UPDATE crew.workers SET listings = $2 WHERE id = $1`, [workerId, input.listings]);
  } else {
    employeeCode = await uniqueEmployeeCode(db, input.email.split('@')[0] ?? input.name);
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO crew.workers
         (employee_code, full_name, position, base, status, team, email, listings)
       VALUES ($1, $2, '', '', 'active', '', $3, $4)
       RETURNING id::text AS id`,
      [employeeCode, input.name, input.email, input.listings],
    );
    workerId = inserted.rows[0].id;
  }
  if (input.listings.includes('training')) {
    const type = input.listings.includes('crew') ? 'internal' : 'external';
    await db.query(
      `INSERT INTO training.participants (worker_id, code, type, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (worker_id) DO UPDATE
         SET status = 'active', type = EXCLUDED.type, deleted_at = NULL`,
      [workerId, employeeCode, type],
    );
  } else {
    await db.query(
      `UPDATE training.participants SET status = 'archived'
       WHERE worker_id = $1 AND deleted_at IS NULL AND status = 'active'`,
      [workerId],
    );
  }
  return workerId;
}

export function trainingOverview(db: PoolClient) {
  return Promise.all([
    db.query(`SELECT count(*)::int AS total FROM training.programs WHERE deleted_at IS NULL AND status = 'active'`),
    db.query(`SELECT count(*)::int AS total FROM training.participants WHERE deleted_at IS NULL AND status = 'active'`),
    db.query(
      `SELECT count(*)::int AS total FROM training.sessions
       WHERE deleted_at IS NULL AND status IN ('scheduled', 'confirmed')
         AND (ends_at IS NULL OR ends_at >= now())`,
    ),
    db.query(
      `SELECT count(*)::int AS total FROM training.documents
       WHERE deleted_at IS NULL AND expires_on IS NOT NULL AND expires_on < CURRENT_DATE
         AND status NOT IN ('rejected')`,
    ),
    db.query(
      `SELECT count(*)::int AS total FROM aircraft.aircraft
       WHERE deleted_at IS NULL AND training IS TRUE`,
    ),
    db.query(
      `SELECT s.id, s.title, s.activity, s.starts_at, s.ends_at, s.zone, s.status, c.title AS course_title
       FROM training.sessions s
       JOIN training.courses c ON c.id = s.course_id AND c.deleted_at IS NULL
       WHERE s.deleted_at IS NULL AND s.status IN ('scheduled', 'confirmed')
         AND (s.ends_at IS NULL OR s.ends_at >= now())
       ORDER BY s.starts_at NULLS LAST
       LIMIT 8`,
    ),
    db.query(
      `SELECT id, title, source, owner, due_on::text AS due_on, notes, status
       FROM training.quality
       WHERE deleted_at IS NULL AND status = 'open'
       ORDER BY due_on NULLS LAST, title
       LIMIT 8`,
    ),
  ]).then(([programs, participants, sessions, expired, aircraft, upcoming, quality]) => ({
    activePrograms: programs.rows[0]?.total ?? 0,
    activeParticipants: participants.rows[0]?.total ?? 0,
    upcomingSessions: sessions.rows[0]?.total ?? 0,
    expiredDocuments: expired.rows[0]?.total ?? 0,
    aircraftCount: aircraft.rows[0]?.total ?? 0,
    upcoming: upcoming.rows,
    quality: quality.rows,
  }));
}

export function listPrograms(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['code', 'title', 'edition', 'responsible'], 1);
  return pagedSelect(db, {
    select: `id, code, edition, title, audience, responsible, platform, source, description,
             requirements, completion_rules, status`,
    from: 'training.programs',
    where: `deleted_at IS NULL AND ${search.sql}`,
    order: 'code',
    params: search.params,
    page,
  });
}

function asFields<T>(body: Record<string, unknown>) {
  return body as T;
}

export async function createProgram(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeProgram(asFields(body));
  const { rows } = await db.query(
    `INSERT INTO training.programs
       (code, edition, title, audience, responsible, platform, source, description, requirements, completion_rules)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING id, code, edition, title, audience, status`,
    [
      data.code,
      data.edition,
      data.title,
      data.audience,
      data.responsible,
      data.platform,
      data.source,
      data.description,
      data.requirements,
      data.completionRules,
    ],
  );
  return rows[0];
}

export async function updateProgram(db: PoolClient, id: string, body: Record<string, unknown>) {
  const current = await live(db, 'programs', id);
  if (current.status !== 'draft') throw new BadRequestException('Only a draft can be edited');
  const data = normalizeProgram(asFields(body));
  const { rows } = await db.query(
    `UPDATE training.programs SET
       code = $2, edition = $3, title = $4, audience = $5, responsible = $6, platform = $7,
       source = $8, description = $9, requirements = $10, completion_rules = $11
     WHERE id = $1
     RETURNING id, code, edition, title, audience, status`,
    [
      id,
      data.code,
      data.edition,
      data.title,
      data.audience,
      data.responsible,
      data.platform,
      data.source,
      data.description,
      data.requirements,
      data.completionRules,
    ],
  );
  return rows[0];
}

export async function changeStatus(
  db: PoolClient,
  table: string,
  kind: string,
  id: string,
  status: string,
  actor = '',
) {
  const current = await live(db, table, id);
  const next = assertTrainingTransition(kind, String(current.status), status.trim());
  if (kind === 'session' && ['scheduled', 'confirmed', 'in_progress'].includes(next)) {
    await assertSessionResources(db, {
      activity: String(current.activity),
      aircraftId: current.aircraft_id ? String(current.aircraft_id) : null,
      instructorId: current.instructor_id ? String(current.instructor_id) : null,
      startsAt: current.starts_at ? new Date(String(current.starts_at)).toISOString() : null,
      endsAt: current.ends_at ? new Date(String(current.ends_at)).toISOString() : null,
      sessionId: id,
      requireWindow: true,
    });
  }
  const extras =
    kind === 'session' && next === 'signed'
      ? ', signed_at = now(), signed_by = $3'
      : kind === 'session' && next === 'credited'
        ? ', credited_at = now()'
        : '';
  const params = extras.includes('$3') ? [id, next, actor.trim()] : [id, next];
  const { rows } = await db.query(
    `UPDATE training.${table} SET status = $2 ${extras} WHERE id = $1 RETURNING id, status`,
    params,
  );
  if (kind === 'session' && next === 'credited') {
    await creditSession(db, current);
  }
  return rows[0];
}

export function listCourses(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['c.code', 'c.title', 'c.site', 'p.title'], 1);
  return pagedSelect(db, {
    select: `c.id, c.program_id, p.title AS program_title, c.code, c.title, c.starts_on::text AS starts_on,
             c.ends_on::text AS ends_on, c.capacity, c.site, c.provider, c.responsible, c.status`,
    from: `training.courses c JOIN training.programs p ON p.id = c.program_id AND p.deleted_at IS NULL`,
    where: `c.deleted_at IS NULL AND ${search.sql}`,
    order: 'c.code',
    params: search.params,
    page,
  });
}

export async function createCourse(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeCourse(asFields(body));
  await live(db, 'programs', data.programId);
  const { rows } = await db.query(
    `INSERT INTO training.courses
       (program_id, code, title, starts_on, ends_on, capacity, site, provider, responsible)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING id, code, title, status, capacity`,
    [
      data.programId,
      data.code,
      data.title,
      data.startsOn,
      data.endsOn,
      data.capacity,
      data.site,
      data.provider,
      data.responsible,
    ],
  );
  return rows[0];
}

export async function updateCourse(db: PoolClient, id: string, body: Record<string, unknown>) {
  const current = await live(db, 'courses', id);
  if (current.status !== 'draft') throw new BadRequestException('Only a draft can be edited');
  const data = normalizeCourse(asFields(body));
  await live(db, 'programs', data.programId);
  const { rows } = await db.query(
    `UPDATE training.courses SET
       program_id = $2, code = $3, title = $4, starts_on = $5, ends_on = $6,
       capacity = $7, site = $8, provider = $9, responsible = $10
     WHERE id = $1
     RETURNING id, code, title, status, capacity`,
    [
      id,
      data.programId,
      data.code,
      data.title,
      data.startsOn,
      data.endsOn,
      data.capacity,
      data.site,
      data.provider,
      data.responsible,
    ],
  );
  return rows[0];
}

export function listParticipants(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['p.code', 'w.full_name', 'w.email', 'p.company'], 1);
  return pagedSelect(db, {
    select: `p.id, p.worker_id, p.code, p.type, p.contact, p.company, p.status,
             w.full_name, w.email, w.listings`,
    from: `training.participants p JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL`,
    where: `p.deleted_at IS NULL AND ${search.sql}`,
    order: 'w.full_name',
    params: search.params,
    page,
  });
}

export async function createParticipant(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeParticipant(asFields(body));
  let workerId = data.workerId;
  if (data.type === 'internal') {
    const worker = await db.query<{ id: string; employee_code: string; listings: string[] }>(
      `SELECT id::text AS id, employee_code, listings FROM crew.workers WHERE id = $1 AND deleted_at IS NULL`,
      [workerId],
    );
    if (!worker.rows[0]) throw new NotFoundException('Worker not found');
    const listings = [...new Set([...(worker.rows[0].listings ?? []), 'training'])];
    await db.query(`UPDATE crew.workers SET listings = $2 WHERE id = $1`, [workerId, listings]);
  } else {
    const email = data.email;
    if (email) {
      const existing = await db.query<{ id: string }>(
        `SELECT id::text AS id FROM crew.workers
         WHERE deleted_at IS NULL AND email IS NOT NULL AND lower(email) = lower($1)`,
        [email],
      );
      if (existing.rows[0]) {
        throw new BadRequestException('That email already has a person file');
      }
    }
    const code = await uniqueEmployeeCode(db, data.code);
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO crew.workers
         (employee_code, full_name, position, base, status, team, email, listings)
       VALUES ($1, $2, '—', '—', 'active', 'operations', $3, ARRAY['training']::text[])
       RETURNING id::text AS id`,
      [code, data.fullName, email],
    );
    workerId = inserted.rows[0].id;
  }
  try {
    const { rows } = await db.query(
      `INSERT INTO training.participants (worker_id, code, type, contact, company, status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       ON CONFLICT (worker_id) DO UPDATE
         SET code = EXCLUDED.code, type = EXCLUDED.type, contact = EXCLUDED.contact,
             company = EXCLUDED.company, status = 'active', deleted_at = NULL
       RETURNING id, worker_id, code, type, status`,
      [workerId, data.code, data.type, data.contact, data.company],
    );
    return rows[0];
  } catch (err) {
    mapPgUnique(err, 'Participant code already exists');
  }
}

export function listEnrollments(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['w.full_name', 'c.title', 'c.code', 'p.code'], 1);
  return pagedSelect(db, {
    select: `e.id, e.participant_id, e.course_id, e.enrolled_on::text AS enrolled_on, e.notes, e.status,
             w.full_name AS participant_name, c.title AS course_title, c.capacity`,
    from: `training.enrollments e
           JOIN training.participants p ON p.id = e.participant_id AND p.deleted_at IS NULL
           JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL
           JOIN training.courses c ON c.id = e.course_id AND c.deleted_at IS NULL`,
    where: `e.deleted_at IS NULL AND ${search.sql}`,
    order: 'w.full_name',
    params: search.params,
    page,
  });
}

export async function createEnrollment(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeEnrollment(asFields(body));
  const participant = await live(db, 'participants', data.participantId);
  if (participant.status !== 'active') throw new BadRequestException('The participant is not active');
  const course = await live(db, 'courses', data.courseId);
  if (course.status === 'cancelled') throw new BadRequestException('The course is cancelled');
  const taken = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM training.enrollments
     WHERE course_id = $1 AND deleted_at IS NULL AND status IN ('pending', 'enrolled')`,
    [data.courseId],
  );
  if ((taken.rows[0]?.total ?? 0) >= Number(course.capacity)) {
    throw new BadRequestException('The course is full');
  }
  try {
    const { rows } = await db.query(
      `INSERT INTO training.enrollments (participant_id, course_id, enrolled_on, notes)
       VALUES ($1, $2, $3, $4)
       RETURNING id, participant_id, course_id, status`,
      [data.participantId, data.courseId, data.enrolledOn, data.notes],
    );
    return rows[0];
  } catch (err) {
    mapPgUnique(err, 'That person is already on this course');
  }
}

export function listSessions(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['s.title', 's.activity', 's.location', 'c.title', 'a.registration'], 1);
  return pagedSelect(db, {
    select: `s.id, s.course_id, c.title AS course_title, s.title, s.activity, s.starts_at, s.ends_at,
             s.zone, s.location, s.preparation, s.status, s.aircraft_id, s.instructor_id,
             s.sim_device, s.sim_minutes, s.sim_note, s.signed_by, a.registration,
             w.full_name AS instructor_name`,
    from: `training.sessions s
           JOIN training.courses c ON c.id = s.course_id AND c.deleted_at IS NULL
           LEFT JOIN aircraft.aircraft a ON a.id = s.aircraft_id AND a.deleted_at IS NULL
           LEFT JOIN crew.workers w ON w.id = s.instructor_id AND w.deleted_at IS NULL`,
    where: `s.deleted_at IS NULL AND ${search.sql}`,
    order: 's.starts_at NULLS LAST',
    params: search.params,
    page,
  });
}

export async function createSession(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeSession(asFields(body));
  await live(db, 'courses', data.courseId);
  await assertSessionResources(db, data);
  const { rows } = await db.query(
    `INSERT INTO training.sessions
       (course_id, title, activity, starts_at, ends_at, zone, location, preparation,
        aircraft_id, instructor_id, sim_device, sim_minutes, sim_note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id, title, activity, status`,
    [
      data.courseId,
      data.title,
      data.activity,
      data.startsAt,
      data.endsAt,
      data.zone,
      data.location,
      data.preparation,
      data.aircraftId,
      data.instructorId,
      data.simDevice,
      data.simMinutes,
      data.simNote,
    ],
  );
  return rows[0];
}

export async function updateSession(db: PoolClient, id: string, body: Record<string, unknown>) {
  const current = await live(db, 'sessions', id);
  if (current.status !== 'draft' && current.status !== 'scheduled') {
    throw new BadRequestException('Only a draft or a scheduled session can be edited');
  }
  const data = normalizeSession(asFields(body));
  await live(db, 'courses', data.courseId);
  await assertSessionResources(db, { ...data, sessionId: id });
  const { rows } = await db.query(
    `UPDATE training.sessions SET
       course_id = $2, title = $3, activity = $4, starts_at = $5, ends_at = $6,
       zone = $7, location = $8, preparation = $9, aircraft_id = $10, instructor_id = $11,
       sim_device = $12, sim_minutes = $13, sim_note = $14
     WHERE id = $1
     RETURNING id, title, activity, status`,
    [
      id,
      data.courseId,
      data.title,
      data.activity,
      data.startsAt,
      data.endsAt,
      data.zone,
      data.location,
      data.preparation,
      data.aircraftId,
      data.instructorId,
      data.simDevice,
      data.simMinutes,
      data.simNote,
    ],
  );
  return rows[0];
}

export function listTemplates(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['t.code', 't.title', 't.edition', 'p.title'], 1);
  return pagedSelect(db, {
    select: `t.id, t.program_id, p.title AS program_title, t.code, t.edition, t.title, t.minimum, t.status`,
    from: `training.templates t JOIN training.programs p ON p.id = t.program_id AND p.deleted_at IS NULL`,
    where: `t.deleted_at IS NULL AND ${search.sql}`,
    order: 't.code',
    params: search.params,
    page,
  });
}

export async function createTemplate(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeTemplate(asFields(body));
  await live(db, 'programs', data.programId);
  const { rows } = await db.query(
    `INSERT INTO training.templates (program_id, code, edition, title, minimum)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, code, edition, title, status`,
    [data.programId, data.code, data.edition, data.title, data.minimum],
  );
  return rows[0];
}

export async function updateTemplate(db: PoolClient, id: string, body: Record<string, unknown>) {
  const current = await live(db, 'templates', id);
  if (current.status !== 'draft') throw new BadRequestException('Only a draft can be edited');
  const data = normalizeTemplate(asFields(body));
  await live(db, 'programs', data.programId);
  const { rows } = await db.query(
    `UPDATE training.templates SET program_id = $2, code = $3, edition = $4, title = $5, minimum = $6
     WHERE id = $1
     RETURNING id, code, edition, title, status`,
    [id, data.programId, data.code, data.edition, data.title, data.minimum],
  );
  return rows[0];
}

export function listAssessments(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['w.full_name', 't.title', 't.code'], 1);
  return pagedSelect(db, {
    select: `a.id, a.enrollment_id, a.template_id, a.session_id, a.attempt, a.observations, a.status,
             a.score, a.outcome, w.full_name AS participant_name, t.title AS template_title`,
    from: `training.assessments a
           JOIN training.enrollments e ON e.id = a.enrollment_id AND e.deleted_at IS NULL
           JOIN training.participants p ON p.id = e.participant_id AND p.deleted_at IS NULL
           JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL
           JOIN training.templates t ON t.id = a.template_id AND t.deleted_at IS NULL`,
    where: `a.deleted_at IS NULL AND ${search.sql}`,
    order: 'w.full_name',
    params: search.params,
    page,
  });
}

export async function createAssessment(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeAssessment(asFields(body));
  const enrollment = await live(db, 'enrollments', data.enrollmentId);
  if (enrollment.status === 'withdrawn') throw new BadRequestException('The enrollment is withdrawn');
  const template = await live(db, 'templates', data.templateId);
  if (template.status !== 'published') throw new BadRequestException('The template is not published');
  if (data.sessionId) await live(db, 'sessions', data.sessionId);
  const { rows } = await db.query(
    `INSERT INTO training.assessments (enrollment_id, template_id, session_id, attempt, observations)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, attempt, status`,
    [data.enrollmentId, data.templateId, data.sessionId, data.attempt, data.observations],
  );
  return rows[0];
}

export async function scoreAssessment(db: PoolClient, id: string, body: Record<string, unknown>) {
  const current = await live(db, 'assessments', id);
  if (current.status !== 'draft' && current.status !== 'scored') {
    throw new BadRequestException('A published sheet cannot be rescored');
  }
  const score = normalizeAssessmentScore(asFields(body));
  const template = await live(db, 'templates', String(current.template_id));
  const minimum = template.minimum == null ? null : Number(template.minimum);
  const outcome = assessmentOutcome(score, Number.isFinite(minimum as number) ? minimum : null);
  const { rows } = await db.query(
    `UPDATE training.assessments SET score = $2, outcome = $3, status = 'scored' WHERE id = $1
     RETURNING id, score, outcome, status`,
    [id, score, outcome],
  );
  return rows[0];
}

export function listDocuments(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['d.title', 'd.edition', 'w.full_name', 'p.code'], 1);
  return pagedSelect(db, {
    select: `d.id, d.participant_id, d.title, d.edition, d.issued_on::text AS issued_on,
             d.expires_on::text AS expires_on, d.comment, d.internal_note, d.status,
             w.full_name AS participant_name`,
    from: `training.documents d
           JOIN training.participants p ON p.id = d.participant_id AND p.deleted_at IS NULL
           JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL`,
    where: `d.deleted_at IS NULL AND ${search.sql}`,
    order: 'w.full_name',
    params: search.params,
    page,
  });
}

export async function createDocument(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeTrainingDocument(asFields(body));
  await live(db, 'participants', data.participantId);
  const { rows } = await db.query(
    `INSERT INTO training.documents
       (participant_id, title, edition, issued_on, expires_on, comment, internal_note)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, title, edition, status`,
    [data.participantId, data.title, data.edition, data.issuedOn, data.expiresOn, data.comment, data.internalNote],
  );
  return rows[0];
}

export function listAttendance(db: PoolClient, page: Page, sessionId: string | null) {
  const search = searchClause(page.q, ['w.full_name', 'c.title', 'att.state'], sessionId ? 2 : 1);
  const sessionFilter = sessionId ? 'AND att.session_id = $1' : '';
  return pagedSelect(db, {
    select: `att.id, att.session_id, att.enrollment_id, att.state, att.minutes, att.notes,
             s.title AS session_title, w.full_name AS participant_name, c.title AS course_title`,
    from: `training.attendance att
           JOIN training.sessions s ON s.id = att.session_id AND s.deleted_at IS NULL
           JOIN training.enrollments e ON e.id = att.enrollment_id AND e.deleted_at IS NULL
           JOIN training.participants p ON p.id = e.participant_id AND p.deleted_at IS NULL
           JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL
           JOIN training.courses c ON c.id = e.course_id AND c.deleted_at IS NULL`,
    where: `att.deleted_at IS NULL ${sessionFilter} AND ${search.sql}`,
    order: 'w.full_name',
    params: sessionId ? [sessionId, ...search.params] : search.params,
    page,
  });
}

export async function upsertAttendance(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeAttendance(asFields(body));
  const session = await live(db, 'sessions', data.sessionId);
  const enrollment = await live(db, 'enrollments', data.enrollmentId);
  if (enrollment.status === 'withdrawn') throw new BadRequestException('The enrollment is withdrawn');
  if (String(enrollment.course_id) !== String(session.course_id)) {
    throw new BadRequestException('That enrollment is not on this session course');
  }
  const updated = await db.query(
    `UPDATE training.attendance
     SET state = $3, minutes = $4, notes = $5
     WHERE session_id = $1 AND enrollment_id = $2 AND deleted_at IS NULL
     RETURNING id, session_id, enrollment_id, state`,
    [data.sessionId, data.enrollmentId, data.state, data.minutes, data.notes],
  );
  if (updated.rows[0]) return updated.rows[0];
  const { rows } = await db.query(
    `INSERT INTO training.attendance (session_id, enrollment_id, state, minutes, notes)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, session_id, enrollment_id, state`,
    [data.sessionId, data.enrollmentId, data.state, data.minutes, data.notes],
  );
  return rows[0];
}

export function listMerit(db: PoolClient, page: Page, courseId: string | null) {
  const search = searchClause(page.q, ['merit.participant_name', 'merit.course_title'], courseId ? 2 : 1);
  const courseFilter = courseId ? 'AND e.course_id = $1' : '';
  return pagedSelect(db, {
    select: `merit.id, merit.participant_name, merit.course_title, merit.score, merit.attempt, merit.passed`,
    from: `(
             SELECT p.id, w.full_name AS participant_name, c.title AS course_title,
                    round(avg(a.score)::numeric, 2) AS score, count(*)::int AS attempt,
                    count(*) FILTER (WHERE a.outcome = 'pass')::int AS passed
             FROM training.assessments a
             JOIN training.enrollments e ON e.id = a.enrollment_id AND e.deleted_at IS NULL
             JOIN training.participants p ON p.id = e.participant_id AND p.deleted_at IS NULL
             JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL
             JOIN training.courses c ON c.id = e.course_id AND c.deleted_at IS NULL
             WHERE a.deleted_at IS NULL AND a.status = 'published' AND a.score IS NOT NULL
               ${courseFilter}
             GROUP BY p.id, w.full_name, c.title
           ) merit`,
    where: search.sql,
    order: 'merit.score DESC NULLS LAST',
    params: courseId ? [courseId, ...search.params] : search.params,
    page,
  });
}

export function listCertificates(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['w.full_name', 'cert.statement', 'c.title'], 1);
  return pagedSelect(db, {
    select: `cert.id, cert.participant_id, cert.course_id, cert.statement,
             cert.issued_on::text AS issued_on, cert.issued_by, cert.status,
             w.full_name AS participant_name, c.title AS course_title`,
    from: `training.certificates cert
           JOIN training.participants p ON p.id = cert.participant_id AND p.deleted_at IS NULL
           JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL
           LEFT JOIN training.courses c ON c.id = cert.course_id AND c.deleted_at IS NULL`,
    where: `cert.deleted_at IS NULL AND ${search.sql}`,
    order: 'w.full_name',
    params: search.params,
    page,
  });
}

export async function createCertificate(db: PoolClient, body: Record<string, unknown>, issuedBy: string) {
  const data = normalizeCertificate(asFields(body));
  await live(db, 'participants', data.participantId);
  if (data.courseId) await live(db, 'courses', data.courseId);
  const { rows } = await db.query(
    `INSERT INTO training.certificates (participant_id, course_id, statement, issued_on, issued_by)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, statement, status`,
    [data.participantId, data.courseId, data.statement, data.issuedOn, issuedBy.trim()],
  );
  return rows[0];
}

export function listMaterials(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['m.title', 'm.edition', 'm.category', 'p.title'], 1);
  return pagedSelect(db, {
    select: `m.id, m.program_id, m.title, m.edition, m.category, m.instructions, m.status,
             p.title AS program_title`,
    from: `training.materials m JOIN training.programs p ON p.id = m.program_id AND p.deleted_at IS NULL`,
    where: `m.deleted_at IS NULL AND ${search.sql}`,
    order: 'm.title',
    params: search.params,
    page,
  });
}

export async function createMaterial(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeMaterial(asFields(body));
  await live(db, 'programs', data.programId);
  const { rows } = await db.query(
    `INSERT INTO training.materials (program_id, title, edition, category, instructions)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, title, edition, status`,
    [data.programId, data.title, data.edition, data.category, data.instructions],
  );
  return rows[0];
}

export function listCredits(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['w.full_name', 's.title', 'c.title', 'cr.activity'], 1);
  return pagedSelect(db, {
    select: `cr.id, cr.session_id, cr.enrollment_id, cr.minutes, cr.activity,
             cr.created_at::text AS created_at, s.title AS session_title,
             w.full_name AS participant_name, c.title AS course_title`,
    from: `training.credits cr
           JOIN training.sessions s ON s.id = cr.session_id AND s.deleted_at IS NULL
           JOIN training.enrollments e ON e.id = cr.enrollment_id AND e.deleted_at IS NULL
           JOIN training.participants p ON p.id = e.participant_id AND p.deleted_at IS NULL
           JOIN crew.workers w ON w.id = p.worker_id AND w.deleted_at IS NULL
           JOIN training.courses c ON c.id = e.course_id AND c.deleted_at IS NULL`,
    where: `cr.deleted_at IS NULL AND ${search.sql}`,
    order: 'cr.created_at DESC',
    params: search.params,
    page,
  });
}

export function listQuality(db: PoolClient, page: Page) {
  const search = searchClause(page.q, ['title', 'source', 'owner', 'notes'], 1);
  return pagedSelect(db, {
    select: `id, title, source, owner, due_on::text AS due_on, notes, status`,
    from: 'training.quality',
    where: `deleted_at IS NULL AND ${search.sql}`,
    order: 'due_on NULLS LAST',
    params: search.params,
    page,
  });
}

export async function createQuality(db: PoolClient, body: Record<string, unknown>) {
  const data = normalizeQuality(asFields(body));
  const { rows } = await db.query(
    `INSERT INTO training.quality (title, source, owner, due_on, notes)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, title, status`,
    [data.title, data.source, data.owner, data.dueOn, data.notes],
  );
  return rows[0];
}

async function assertSessionResources(
  db: PoolClient,
  data: {
    activity: string;
    aircraftId: string | null;
    instructorId: string | null;
    startsAt: string | null;
    endsAt: string | null;
    sessionId?: string;
    requireWindow?: boolean;
  },
) {
  if (data.requireWindow && (data.aircraftId || data.instructorId) && (!data.startsAt || !data.endsAt)) {
    throw new BadRequestException('Start and end are required to reserve an instructor or asset');
  }
  if (data.aircraftId) {
    const asset = await db.query<{ kind: string; training: boolean }>(
      `SELECT kind, training FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`,
      [data.aircraftId],
    );
    if (!asset.rows[0]) throw new NotFoundException('Asset not found');
    if (!asset.rows[0].training) throw new BadRequestException('That asset is not enabled for Training');
    if (data.activity === 'simulator' && asset.rows[0].kind !== 'simulator') {
      throw new BadRequestException('A live aircraft cannot fill a simulator session');
    }
    if (data.activity === 'flight' && asset.rows[0].kind === 'simulator') {
      throw new BadRequestException('A simulator cannot fill a live-flight session');
    }
  }
  if (data.instructorId) {
    const instructor = await db.query(`SELECT 1 FROM crew.workers WHERE id = $1 AND deleted_at IS NULL`, [
      data.instructorId,
    ]);
    if (!instructor.rows[0]) throw new NotFoundException('Instructor not found');
  }
  if (!data.startsAt || !data.endsAt) return;
  if (data.aircraftId) {
    const clash = await db.query(
      `SELECT 1 FROM training.sessions
       WHERE aircraft_id = $1 AND deleted_at IS NULL
         AND status NOT IN ('draft', 'cancelled')
         AND ($2::uuid IS NULL OR id <> $2)
         AND starts_at IS NOT NULL AND ends_at IS NOT NULL
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($3::timestamptz, $4::timestamptz, '[)')`,
      [data.aircraftId, data.sessionId ?? null, data.startsAt, data.endsAt],
    );
    if (clash.rows[0]) throw new BadRequestException('That asset is already reserved for another session');
  }
  if (data.instructorId) {
    const sessionClash = await db.query(
      `SELECT 1 FROM training.sessions
       WHERE instructor_id = $1 AND deleted_at IS NULL
         AND status NOT IN ('draft', 'cancelled')
         AND ($2::uuid IS NULL OR id <> $2)
         AND starts_at IS NOT NULL AND ends_at IS NOT NULL
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($3::timestamptz, $4::timestamptz, '[)')`,
      [data.instructorId, data.sessionId ?? null, data.startsAt, data.endsAt],
    );
    if (sessionClash.rows[0]) throw new BadRequestException('The instructor already has a session at that time');
    const crewClash = await db.query(
      `SELECT 1 FROM crew.assignments
       WHERE worker_id = $1
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')`,
      [data.instructorId, data.startsAt, data.endsAt],
    );
    if (crewClash.rows[0]) throw new BadRequestException('The instructor is already assigned in Crew at that time');
  }
}

async function creditSession(db: PoolClient, session: Record<string, unknown>) {
  if (!session.starts_at || !session.ends_at) {
    throw new BadRequestException('Start and end are required to credit hours');
  }
  const minutes = Math.max(
    0,
    Math.round((new Date(String(session.ends_at)).getTime() - new Date(String(session.starts_at)).getTime()) / 60000),
  );
  await db.query(
    `INSERT INTO training.credits (session_id, enrollment_id, minutes, activity)
     SELECT $1, e.id, $2, $3
     FROM training.enrollments e
     WHERE e.course_id = $4 AND e.deleted_at IS NULL AND e.status = 'enrolled'
       AND NOT EXISTS (
         SELECT 1 FROM training.credits cr
         WHERE cr.session_id = $1 AND cr.enrollment_id = e.id AND cr.deleted_at IS NULL
       )`,
    [session.id, minutes, session.activity, session.course_id],
  );
}
