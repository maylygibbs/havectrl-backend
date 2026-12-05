import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';
import {
  assertAircraftWrite,
  assertFlightsWrite,
  assertModule,
  assertRosterPublish,
  canPublishRoster,
  crewRosterActions,
  canReviewCrewDocument,
  canSeeCrewFile,
  canWriteTraining,
  hasProfile,
  profilesOf,
} from '../access';
import { smsInboxRowsAllowed } from '../home-metrics';
import * as homeOps from './home.ops';
import {
  SMS_REPORT_SEARCH,
  SmsActionInput,
  SmsAssessmentInput,
  SmsChangeInput,
  SmsDocumentInput,
  SmsExtractInput,
  SmsIndicatorInput,
  SmsReportInput,
  SmsRiskInput,
  SmsStatusInput,
  SmsTrainingNeedInput,
  assertSmsNarrativeLocked,
  assertSmsTransition,
  nextSmsStatuses,
  normalizeAction,
  normalizeAssessment,
  normalizeChange,
  normalizeDocument,
  normalizeExtract,
  normalizeIndicator,
  normalizeRisk,
  normalizeSmsReport,
  normalizeSmsStatus,
  normalizeTrainingNeed,
  reporterEmail,
} from './sms.util';
import { hashPassword } from '../db/password';
import { ConfigRegistry } from '../tenancy/config-registry';
import { HaveRequest } from '../tenancy/tenant.middleware';
import { AircraftDocumentInput, aircraftDocumentStatus, normalizeAircraftDocument } from './aircraft-document.util';
import { AircraftEquipmentInput, normalizeAircraftEquipment } from './aircraft-equipment.util';
import { AircraftModelInput, normalizeAircraftModel } from './aircraft-model.util';
import { AircraftUsageInput, normalizeAircraftUsage, usageWindowError } from './aircraft-usage.util';
import {
  AircraftInput,
  isAircraftKind,
  isAircraftRecordStatus,
  isAircraftTechnicalStatus,
  normalizeAircraft,
} from './aircraft.util';
import {
  assertAssignmentAllowed,
  assertNotPlanningInThePast,
  CrewAssignmentInput,
  normalizeCrewAssignment,
  publicationAfterPublish,
} from './crew-assignment.util';
import {
  bindVisibility,
  crewVisibility,
  documentValidity,
  experienceReport,
  logMovementMinutes,
  simplePdf,
} from './crew-scope.util';
import { CrewDocumentInput, normalizeCrewDocument } from './crew-document.util';
import {
  assertFlightTeam,
  buildStandbyRotation,
  dutyOverlaps,
  normalizeDocumentOrder,
  normalizePreviousMinutes,
  supersedeTarget,
  isFlightActivity,
  type DutyInterval,
} from './crew-completion.util';
import {
  CallNoteInput,
  MeetingInput,
  MinutesAckInput,
  MinutesRecordInput,
  ResponseInput,
  assertScheduledMeeting,
  minutesContentHash,
  minutesIsFrozen,
  nextMeetingStatus,
  nextMinutesStatus,
  normalizeCallNote,
  normalizeMeeting,
  normalizeMinutesAck,
  normalizeMinutesRecord,
  normalizeResponse,
} from './comms.util';
import {
  BookmarkInput,
  LibraryDocumentInput,
  assertLibraryPublish,
  assertReadyToPublish,
  nextLibraryStatus,
  normalizeBookmark,
  normalizeLibraryDocument,
} from './library.util';
import { CrewInput, mapPgUnique, normalizeCrew } from './crew.util';
import {
  ComponentMoveInput,
  DiscrepancyEventInput,
  DiscrepancyInput,
  InspectionInput,
  LogReviewInput,
  MaterialRequestInput,
  ReleaseInput,
  WorkOrderInput,
  WorkOrderStepInput,
  assertOriginalNarrative,
  deferFieldsOnTransition,
  assertTransition as assertMaintTransition,
  normalizeComponentMove,
  normalizeDiscrepancy,
  normalizeDiscrepancyEvent,
  normalizeInspection,
  normalizeLogReview,
  normalizeMaterialRequest,
  normalizeRelease,
  normalizeWorkOrder,
  normalizeWorkOrderStep,
  nextStatuses as nextMaintStatuses,
} from './maint.util';
import {
  ExpenseInput,
  PartyInput,
  PaymentInput,
  ServiceInput,
  TaskInput,
  assertExpenseReview,
  assertPayableSource,
  assertReady,
  assertSameCurrency,
  assertTransition,
  assertWithinBalance,
  isClosed,
  nextStatuses,
  normalizeExpense,
  normalizeParty,
  normalizePayment,
  normalizeService,
  normalizeTask,
} from './ops.util';
import { FlightLegInput, normalizeFlightLeg } from './flight-leg.util';
import { FlightLogInput, normalizeFlightLog } from './flight-log.util';
import {
  FlightPlanInput,
  WeightBalanceInput,
  normalizeFlightPlan,
  normalizeWeightBalance,
} from './flight-plan.util';
import { FlightInput, normalizeFlight } from './flight.util';
import { pageParams, pageResult, pagedSelect, queryValue, searchClause } from './page.util';
import {
  CompanyInput,
  keepsAnActiveAdmin,
  normalizeCompany,
  normalizeNewUser,
  normalizePresentation,
  normalizeProfiles,
  normalizeUserUpdate,
  PresentationInput,
} from './settings.util';
import * as trainingOps from './training.ops';

export type { CrewInput };

@Injectable()
export class WorkspaceService {
  constructor(private readonly registry: ConfigRegistry) {}

  private visibility(req: HaveRequest, startAt: number) {
    const scope = crewVisibility(profilesOf(req), req.user?.sub);
    return bindVisibility(scope.clause, scope.params, startAt);
  }

  private scheduleVisibility() {
    return bindVisibility('TRUE', [], 1);
  }

  private async assertCrewDocumentFile(req: HaveRequest, db: PoolClient, documentId: string) {
    const current = await db.query(
      `SELECT w.email, w.team
         FROM crew.worker_documents d
         JOIN crew.workers w ON w.id = d.worker_id AND w.deleted_at IS NULL
        WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [documentId],
    );
    if (!current.rows[0]) throw new NotFoundException('Document not found');
    if (
      !canSeeCrewFile(
        profilesOf(req),
        req.user?.sub ?? '',
        String(current.rows[0].email ?? ''),
        String(current.rows[0].team ?? ''),
      )
    ) {
      throw new ForbiddenException('This profile cannot change that crew file');
    }
  }

  private page(req: HaveRequest) {
    return pageParams(req.query);
  }

  private async read<T>(req: HaveRequest, module: string, fn: (db: PoolClient) => Promise<T>) {
    assertModule(req, module);
    const slug = req.tenantSlug;
    if (!slug) throw new BadRequestException('Domain not registered');
    return this.registry.withTenant(slug, fn);
  }

  home(req: HaveRequest) {
    return this.read(req, 'home', (db) =>
      homeOps.buildHome(db, {
        profiles: profilesOf(req),
        email: req.user?.sub ?? '',
        date: queryValue(req.query, 'date'),
        base: queryValue(req.query, 'base'),
      }),
    );
  }

  acknowledgeHomeAlert(req: HaveRequest, body: { key?: string }) {
    return this.read(req, 'home', (db) => homeOps.acknowledgeAlert(db, req.user?.sub ?? '', body.key ?? ''));
  }

  crew(req: HaveRequest) {
    const page = this.page(req);
    const visible = this.scheduleVisibility();
    const search = searchClause(
      page.q,
      ['w.full_name', 'w.employee_code', 'w.position', 'w.base', 'w.email'],
      visible.params.length + 1,
    );
    const params = [...visible.params, ...search.params];
    const status = queryValue(req.query, 'status');
    const base = queryValue(req.query, 'base');
    const position = queryValue(req.query, 'position');
    const team = queryValue(req.query, 'team');
    let where = `w.deleted_at IS NULL AND 'crew' = ANY(w.listings) AND ${visible.sql} AND ${search.sql}`;
    if (status === 'active' || status === 'inactive') {
      params.push(status);
      where += ` AND w.status = $${params.length}`;
    }
    if (base) {
      params.push(base);
      where += ` AND w.base = $${params.length}`;
    }
    if (position) {
      params.push(position);
      where += ` AND w.position = $${params.length}`;
    }
    if (team) {
      params.push(team);
      where += ` AND w.team = $${params.length}`;
    }
    return this.read(req, 'crew', async (db) => {
      const result = await pagedSelect(db, {
        select: `w.id, w.employee_code, w.full_name, w.position, w.base, w.team, w.status, w.email,
                w.license_expires::text AS license_expires,
                w.medical_expires::text AS medical_expires,
                (SELECT f.id::text
                   FROM storage.files f
                  WHERE f.deleted_at IS NULL AND f.module = 'crew' AND f.entity_id = w.id
                    AND f.mime_type IN ('image/jpeg', 'image/png', 'image/webp')
                  ORDER BY f.created_at DESC
                  LIMIT 1) AS photo_id`,
        from: 'crew.workers w',
        where,
        order: 'w.full_name',
        params,
        page,
      });
      return {
        ...result,
        items: result.items.map((row) => {
          const actions = crewRosterActions(
            profilesOf(req),
            req.user?.sub ?? '',
            String(row.email ?? ''),
            String(row.team ?? ''),
          );
          const openFile = canSeeCrewFile(
            profilesOf(req),
            req.user?.sub ?? '',
            String(row.email ?? ''),
            String(row.team ?? ''),
          );
          if (openFile) {
            return {
              ...row,
              can_publish: actions.canPublish,
              can_request_change: actions.canRequestChange,
              medical_fit: row.medical_expires
                ? String(row.medical_expires) >= new Date().toISOString().slice(0, 10)
                : null,
            };
          }
          return {
            ...row,
            can_publish: actions.canPublish,
            can_request_change: actions.canRequestChange,
            email: undefined,
            license_expires: null,
            medical_expires: null,
            medical_fit: null,
            fileAccess: false,
          };
        }),
      };
    });
  }

  crewDetail(req: HaveRequest, id: string) {
    return this.read(req, 'crew', async (db) => {
      const worker = await db.query(
        `SELECT w.id, w.employee_code, w.full_name, w.position, w.base, w.team, w.email, w.status,
                w.license_number, w.license_expires::text AS license_expires,
                w.medical_expires::text AS medical_expires,
                w.uniform_shirt, w.uniform_pants, w.uniform_shoes,
                (SELECT f.id::text
                   FROM storage.files f
                  WHERE f.deleted_at IS NULL AND f.module = 'crew' AND f.entity_id = w.id
                    AND f.mime_type IN ('image/jpeg', 'image/png', 'image/webp')
                  ORDER BY f.created_at DESC
                  LIMIT 1) AS photo_id
         FROM crew.workers w
         WHERE w.id = $1 AND w.deleted_at IS NULL`,
        [id],
      );
      if (!worker.rows[0]) throw new NotFoundException('Worker not found');
      const fileAccess = canSeeCrewFile(
        profilesOf(req),
        req.user?.sub ?? '',
        String(worker.rows[0].email ?? ''),
        String(worker.rows[0].team ?? ''),
      );
      const assignments = await db.query(
        `SELECT id, activity, starts_at::text AS starts_at, ends_at::text AS ends_at, notes,
                flight_code, origin, destination, aircraft_registration, publication_status,
                title, zone, location, reference, duty_function, schedule_status, change_reason
         FROM crew.assignments WHERE worker_id = $1 AND deleted_at IS NULL ORDER BY starts_at`,
        [id],
      );
      if (!fileAccess) {
        return {
          id: worker.rows[0].id,
          employee_code: worker.rows[0].employee_code,
          full_name: worker.rows[0].full_name,
          position: worker.rows[0].position,
          base: worker.rows[0].base,
          team: worker.rows[0].team,
          status: worker.rows[0].status,
          photo_id: worker.rows[0].photo_id,
          assignments: assignments.rows,
          changeRequests: [],
          experience: [],
          previousExperience: [],
          documents: [],
          files: [],
          fileAccess: false,
        };
      }
      const changes = await db.query(
        `SELECT id, assignment_id, proposed_activity, proposed_starts_at::text AS proposed_starts_at,
                proposed_ends_at::text AS proposed_ends_at, reason, status, review_note
         FROM crew.change_requests
         WHERE worker_id = $1 AND deleted_at IS NULL
         ORDER BY id`,
        [id],
      );
      const experience = await db.query(
        `SELECT id, category, hours, as_of::text AS as_of
         FROM crew.experience WHERE worker_id = $1 AND deleted_at IS NULL ORDER BY category`,
        [id],
      );
      const documents = await db.query(
        `SELECT id, category, title, document_number, issuer, expires_on::text AS expires_on,
                effective_on::text AS effective_on, status, review_status, review_note, private_note,
                country, authority, classification, no_expiry_reason, endorsements, replaces_id
         FROM crew.worker_documents
         WHERE worker_id = $1 AND deleted_at IS NULL
         ORDER BY category, title`,
        [id],
      );
      const movements = await db.query(
        `SELECT flight_minutes, block_minutes, credited_minutes, night_minutes, instrument_minutes,
                simulator_minutes, occurred_on::text AS occurred_on, counts_as_flight, registration, function_code
         FROM crew.experience_movements
         WHERE worker_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      const previous = await db.query(
        `SELECT id, origin, function_code, registration, flight_minutes, as_of::text AS as_of, review_status, note,
                category, night_minutes, instrument_minutes
         FROM crew.previous_experience
         WHERE worker_id = $1 AND deleted_at IS NULL
         ORDER BY origin`,
        [id],
      );
      const files = await db.query(
        `SELECT id, record_id, original_name, mime_type, purpose, created_at::text AS created_at
         FROM storage.files
         WHERE deleted_at IS NULL AND module = 'crew' AND entity_id = $1
         ORDER BY created_at DESC`,
        [id],
      );
      const access = worker.rows[0].email
        ? await db.query(
            `SELECT p.name
             FROM identity.users u
             JOIN identity.user_profiles up ON up.user_id = u.id
             JOIN identity.profiles p ON p.id = up.profile_id AND p.deleted_at IS NULL
             WHERE u.deleted_at IS NULL AND lower(u.email) = lower($1)
             ORDER BY p.name`,
            [worker.rows[0].email],
          )
        : { rows: [] as { name?: string }[] };
      const accessRole = access.rows.map((row) => String(row.name ?? '').trim()).filter(Boolean).join(', ');
      const today = new Date().toISOString().slice(0, 10);
      const ownFile = true;
      const docs = documents.rows.map((row) => {
        const validity = documentValidity({
          reviewStatus: String(row.review_status ?? 'accepted'),
          expiresOn: row.expires_on as string | null,
          effectiveOn: row.effective_on as string | null,
          today,
        });
        return {
          ...row,
          validity,
          private_note: ownFile ? row.private_note : null,
        };
      });
      const report = experienceReport({
        today,
        movements: movements.rows.map((row) => ({
          flightMinutes: Number(row.flight_minutes),
          blockMinutes: Number(row.block_minutes),
          creditedMinutes: Number(row.credited_minutes),
          nightMinutes: Number(row.night_minutes),
          instrumentMinutes: Number(row.instrument_minutes),
          simulatorMinutes: Number(row.simulator_minutes),
          occurredOn: row.occurred_on as string | null,
          countsAsFlight: Boolean(row.counts_as_flight),
          registration: row.registration as string | null,
          functionCode: row.function_code as string | null,
        })),
        previous: previous.rows.map((row) => ({
          flightMinutes: Number(row.flight_minutes),
          asOf: row.as_of as string | null,
          reviewStatus: String(row.review_status),
          category: String(row.category ?? 'flight'),
        })),
      });
      return {
        ...worker.rows[0],
        access_role: accessRole || null,
        medical_fit: worker.rows[0].medical_expires
          ? String(worker.rows[0].medical_expires) >= today
          : null,
        assignments: assignments.rows,
        changeRequests: changes.rows,
        experience: experience.rows,
        experienceReport: report,
        previousExperience: previous.rows,
        documents: docs,
        files: files.rows,
        fileAccess: true,
      };
    });
  }

  createCrewDocument(req: HaveRequest, workerId: string, body: CrewDocumentInput) {
    const data = normalizeCrewDocument(body, true);
    return this.read(req, 'crew', async (db) => {
      const worker = await db.query(
        `SELECT id, email, team FROM crew.workers WHERE id = $1 AND deleted_at IS NULL`,
        [workerId],
      );
      if (!worker.rows[0]) throw new NotFoundException('Worker not found');
      const email = String(worker.rows[0].email ?? '');
      const team = String(worker.rows[0].team ?? '');
      if (!canSeeCrewFile(profilesOf(req), req.user?.sub ?? '', email, team)) {
        throw new ForbiddenException('This profile cannot change that crew file');
      }
      const reviewStatus = canReviewCrewDocument(profilesOf(req), req.user?.sub ?? '', email, team)
        ? 'accepted'
        : 'pending_review';
      const { rows } = await db.query(
        `INSERT INTO crew.worker_documents (
           worker_id, category, title, document_number, issuer, expires_on, effective_on, status, review_status, private_note,
           country, authority, classification, no_expiry_reason, endorsements, replaces_id
         )
         VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16)
         RETURNING id, category, title, document_number, issuer, expires_on::text AS expires_on,
                   effective_on::text AS effective_on, status, review_status`,
        [
          workerId,
          data.category,
          data.title,
          data.documentNumber,
          data.issuer,
          data.expiresOn || null,
          data.effectiveOn || null,
          data.status,
          reviewStatus,
          data.category === 'medical' ? data.privateNote : null,
          data.country,
          data.authority,
          data.classification,
          data.noExpiryReason,
          JSON.stringify(data.endorsements),
          data.replacesId,
        ],
      );
      return rows[0];
    });
  }

  updateCrewDocument(req: HaveRequest, documentId: string, body: CrewDocumentInput) {
    const data = normalizeCrewDocument(body, false);
    return this.read(req, 'crew', async (db) => {
      await this.assertCrewDocumentFile(req, db, documentId);
      const { rows } = await db.query(
        `UPDATE crew.worker_documents SET
           category = COALESCE($2, category),
           title = COALESCE($3, title),
           document_number = COALESCE($4, document_number),
           issuer = COALESCE($5, issuer),
           expires_on = CASE WHEN $6::boolean THEN $7::date ELSE expires_on END,
           effective_on = CASE WHEN $9::boolean THEN $10::date ELSE effective_on END,
           private_note = CASE WHEN $11::boolean THEN $12 ELSE private_note END,
           status = COALESCE($8, status),
           country = CASE WHEN $13::boolean THEN $14 ELSE country END,
           authority = CASE WHEN $15::boolean THEN $16 ELSE authority END,
           classification = CASE WHEN $17::boolean THEN $18 ELSE classification END,
           no_expiry_reason = CASE WHEN $19::boolean THEN $20 ELSE no_expiry_reason END,
           endorsements = CASE WHEN $21::boolean THEN $22::jsonb ELSE endorsements END,
           replaces_id = CASE WHEN $23::boolean THEN $24 ELSE replaces_id END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, category, title, document_number, issuer, expires_on::text AS expires_on, status`,
        [
          documentId,
          data.category || null,
          data.title || null,
          data.documentNumber,
          data.issuer,
          body.expiresOn !== undefined,
          data.expiresOn || null,
          data.status || null,
          body.effectiveOn !== undefined,
          data.effectiveOn || null,
          body.privateNote !== undefined,
          data.category === 'medical' ? data.privateNote : null,
          body.country !== undefined,
          data.country,
          body.authority !== undefined,
          data.authority,
          body.classification !== undefined,
          data.classification,
          body.noExpiryReason !== undefined,
          data.noExpiryReason,
          body.endorsements !== undefined,
          JSON.stringify(data.endorsements),
          body.replacesId !== undefined,
          data.replacesId,
        ],
      );
      if (!rows[0]) throw new NotFoundException('Document not found');
      return rows[0];
    });
  }

  softDeleteCrewDocument(req: HaveRequest, documentId: string) {
    return this.read(req, 'crew', async (db) => {
      await this.assertCrewDocumentFile(req, db, documentId);
      const { rows } = await db.query(
        `UPDATE crew.worker_documents SET deleted_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [documentId],
      );
      if (!rows[0]) throw new NotFoundException('Document not found');
      return { ok: true };
    });
  }

  crewAssignments(req: HaveRequest) {
    const visible = this.scheduleVisibility();
    return this.read(req, 'crew', async (db) => {
      const { rows } = await db.query(
        `SELECT a.id, a.worker_id, w.full_name, w.employee_code, w.position, w.email, w.team, a.activity,
                a.starts_at::text AS starts_at, a.ends_at::text AS ends_at, a.notes,
                a.flight_code, a.origin, a.destination, a.aircraft_registration, a.publication_status,
                a.title, a.zone, a.location, a.reference, a.duty_function, a.schedule_status, a.change_reason
         FROM crew.assignments a
         JOIN crew.workers w ON w.id = a.worker_id AND w.deleted_at IS NULL
         WHERE a.deleted_at IS NULL AND ${visible.sql}
         ORDER BY a.starts_at, w.full_name`,
        visible.params,
      );
      return rows.map((row) => {
        const actions = crewRosterActions(
          profilesOf(req),
          req.user?.sub ?? '',
          String(row.email ?? ''),
          String(row.team ?? ''),
        );
        return {
          ...row,
          email: undefined,
          team: undefined,
          can_publish: actions.canPublish,
          can_request_change: actions.canRequestChange,
        };
      });
    });
  }

  assignableFlights(req: HaveRequest) {
    assertRosterPublish(req);
    return this.read(req, 'crew', async (db) => {
      const { rows } = await db.query(
        `SELECT f.code, f.origin, f.destination, a.registration, f.flight_date::text AS flight_date
         FROM flights.flights f
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
         WHERE f.deleted_at IS NULL
         ORDER BY f.flight_date DESC, f.code`,
      );
      return rows;
    });
  }

  createCrewAssignment(
    req: HaveRequest,
    workerId: string,
    body: CrewAssignmentInput,
  ) {
    assertRosterPublish(req);
    const data = normalizeCrewAssignment(body);
    const visible = this.visibility(req, 2);
    return this.read(req, 'crew', async (db) => {
      const worker = await db.query(
        `SELECT w.id, w.license_expires::text AS license_expires
         FROM crew.workers w WHERE w.id = $1 AND w.deleted_at IS NULL AND ${visible.sql}`,
        [workerId, ...visible.params],
      );
      if (!worker.rows[0]) throw new NotFoundException('Worker not found');
      const flights = await db.query(
        `SELECT f.code, f.origin, f.destination, a.registration
         FROM flights.flights f
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
         WHERE f.deleted_at IS NULL`,
      );
      const known = flights.rows as { code: string; origin: string; destination: string; registration: string }[];
      const existing = await db.query(
        `SELECT activity, starts_at::text AS starts_at, ends_at::text AS ends_at
         FROM crew.assignments
         WHERE worker_id = $1 AND deleted_at IS NULL AND schedule_status <> 'cancelled'`,
        [workerId],
      );
      assertNotPlanningInThePast({ startsAt: data.startsAt });
      assertAssignmentAllowed({
        activity: data.activity,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
        licenseExpires: (worker.rows[0].license_expires as string | null) ?? null,
        flightCode: data.flightCode,
        knownFlightCodes: known.map((row) => row.code),
        existing: existing.rows.map((row) => ({
          activity: String(row.activity),
          startsAt: String(row.starts_at),
          endsAt: String(row.ends_at),
        })),
      });
      const matched = known.find((row) => row.code === data.flightCode);
      const origin = matched?.origin ?? data.origin;
      const destination = matched?.destination ?? data.destination;
      const aircraftRegistration = matched?.registration ?? data.aircraftRegistration;
      const { rows } = await db.query(
        `INSERT INTO crew.assignments (
           worker_id, activity, starts_at, ends_at, notes,
           flight_code, origin, destination, aircraft_registration, publication_status,
           title, zone, location, reference, duty_function, schedule_status, change_reason
         )
         VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6, $7, $8, $9, 'draft',
                 $10, $11, $12, $13, $14, $15, $16)
         RETURNING id, worker_id, activity, starts_at::text AS starts_at, ends_at::text AS ends_at, notes,
                   flight_code, origin, destination, aircraft_registration, publication_status,
                   title, zone, location, reference, duty_function, schedule_status, change_reason`,
        [
          workerId,
          data.activity,
          data.startsAt,
          data.endsAt,
          data.notes,
          data.flightCode,
          origin,
          destination,
          aircraftRegistration,
          data.title,
          data.zone,
          data.location,
          data.reference,
          data.dutyFunction,
          data.scheduleStatus,
          data.changeReason,
        ],
      );
      return rows[0];
    });
  }

  updateCrewAssignment(req: HaveRequest, assignmentId: string, body: CrewAssignmentInput) {
    assertRosterPublish(req);
    const data = normalizeCrewAssignment(body);
    const visible = this.visibility(req, 2);
    return this.read(req, 'crew', async (db) => {
      const current = await db.query(
        `SELECT a.id, a.worker_id, a.starts_at::text AS starts_at, a.publication_status
         FROM crew.assignments a
         JOIN crew.workers w ON w.id = a.worker_id AND w.deleted_at IS NULL
         WHERE a.id = $1 AND a.deleted_at IS NULL AND ${visible.sql}`,
        [assignmentId, ...visible.params],
      );
      const workerId = current.rows[0]?.worker_id as string | undefined;
      if (!workerId) throw new NotFoundException('Assignment not found');
      let targetWorkerId = workerId;
      if (body.workerId && body.workerId !== workerId) {
        if (isFlightActivity(data.activity)) {
          throw new BadRequestException('Change the whole flight crew instead of one row');
        }
        const next = await db.query(
          `SELECT w.id FROM crew.workers w WHERE w.id = $1 AND w.deleted_at IS NULL AND w.status = 'active' AND ${visible.sql}`,
          [body.workerId, ...visible.params],
        );
        if (!next.rows[0]) throw new BadRequestException('The new person is not active in this company');
        targetWorkerId = body.workerId;
      }
      const worker = await db.query(
        `SELECT w.license_expires::text AS license_expires FROM crew.workers w WHERE w.id = $1`,
        [targetWorkerId],
      );
      const flights = await db.query(
        `SELECT f.code, f.origin, f.destination, a.registration
         FROM flights.flights f
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
         WHERE f.deleted_at IS NULL`,
      );
      const known = flights.rows as { code: string; origin: string; destination: string; registration: string }[];
      const existing = await db.query(
        `SELECT activity, starts_at::text AS starts_at, ends_at::text AS ends_at
         FROM crew.assignments
         WHERE worker_id = $1 AND deleted_at IS NULL AND id <> $2 AND schedule_status <> 'cancelled'`,
        [targetWorkerId, assignmentId],
      );
      assertNotPlanningInThePast({
        startsAt: data.startsAt,
        previousStartsAt: String(current.rows[0].starts_at ?? ''),
      });
      assertAssignmentAllowed({
        activity: data.activity,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
        licenseExpires: (worker.rows[0]?.license_expires as string | null) ?? null,
        flightCode: data.flightCode,
        knownFlightCodes: known.map((row) => row.code),
        existing: existing.rows.map((row) => ({
          activity: String(row.activity),
          startsAt: String(row.starts_at),
          endsAt: String(row.ends_at),
        })),
      });
      const matched = known.find((row) => row.code === data.flightCode);
      const { rows } = await db.query(
        `UPDATE crew.assignments SET
           worker_id = $10,
           previous_worker_id = CASE WHEN $10::uuid = $11::uuid THEN previous_worker_id ELSE $11::uuid END,
           activity = $2,
           starts_at = $3::timestamptz,
           ends_at = $4::timestamptz,
           notes = $5,
           flight_code = $6,
           origin = $7,
           destination = $8,
           aircraft_registration = $9,
           title = $12,
           zone = $13,
           location = $14,
           reference = $15,
           duty_function = $16,
           schedule_status = $17,
           change_reason = $18,
           publication_status = CASE
             WHEN publication_status IN ('published', 'amended') THEN 'published'
             ELSE publication_status
           END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, worker_id, activity, starts_at::text AS starts_at, ends_at::text AS ends_at, notes,
                   flight_code, origin, destination, aircraft_registration, publication_status,
                   title, zone, location, reference, duty_function, schedule_status, change_reason`,
        [
          assignmentId,
          data.activity,
          data.startsAt,
          data.endsAt,
          data.notes,
          data.flightCode,
          matched?.origin ?? data.origin,
          matched?.destination ?? data.destination,
          matched?.registration ?? data.aircraftRegistration,
          targetWorkerId,
          workerId,
          data.title,
          data.zone,
          data.location,
          data.reference,
          data.dutyFunction,
          data.scheduleStatus,
          data.changeReason,
        ],
      );
      return rows[0];
    });
  }

  softDeleteCrewAssignment(req: HaveRequest, assignmentId: string) {
    assertRosterPublish(req);
    const visible = this.visibility(req, 2);
    return this.read(req, 'crew', async (db) => {
      const { rows } = await db.query(
        `UPDATE crew.assignments a SET deleted_at = now()
         FROM crew.workers w
         WHERE a.id = $1 AND a.worker_id = w.id AND w.deleted_at IS NULL
           AND a.deleted_at IS NULL AND ${visible.sql}
         RETURNING a.id`,
        [assignmentId, ...visible.params],
      );
      if (!rows[0]) throw new NotFoundException('Assignment not found');
      return { ok: true };
    });
  }

  createCrew(req: HaveRequest, body: CrewInput) {
    assertRosterPublish(req);
    const data = normalizeCrew(body, true);
    if (
      !canSeeCrewFile(profilesOf(req), req.user?.sub ?? '', String(data.email ?? ''), String(data.team ?? ''))
    ) {
      throw new ForbiddenException('This profile cannot open a file on that team');
    }
    return this.read(req, 'crew', async (db) => {
      try {
        const { rows } = await db.query(
          `INSERT INTO crew.workers
             (employee_code, full_name, position, base, status, team, email, license_number, license_expires, medical_expires)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, employee_code, full_name, position, base, team, email, status,
                     license_number, license_expires::text AS license_expires, medical_expires::text AS medical_expires`,
          [
            data.employeeCode,
            data.fullName,
            data.position,
            data.base,
            data.status,
            data.team,
            data.email ?? null,
            data.licenseNumber,
            data.licenseExpires,
            data.medicalExpires,
          ],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Employee code already exists');
      }
    });
  }

  updateCrew(req: HaveRequest, id: string, body: CrewInput) {
    const data = normalizeCrew(body, false);
    return this.read(req, 'crew', async (db) => {
      const currentWorker = await db.query(
        `SELECT email, team FROM crew.workers WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!currentWorker.rows[0]) throw new NotFoundException('Worker not found');
      if (
        !canSeeCrewFile(
          profilesOf(req),
          req.user?.sub ?? '',
          String(currentWorker.rows[0].email ?? ''),
          String(currentWorker.rows[0].team ?? ''),
        )
      ) {
        throw new ForbiddenException('This profile cannot change that crew file');
      }
      try {
        const { rows } = await db.query(
          `UPDATE crew.workers SET
             employee_code = COALESCE($2, employee_code),
             full_name = COALESCE($3, full_name),
             position = COALESCE($4, position),
             base = COALESCE($5, base),
             status = COALESCE($6, status),
             team = COALESCE($7, team),
             email = CASE WHEN $8::boolean THEN $9 ELSE email END,
             license_number = CASE WHEN $10::boolean THEN $11 ELSE license_number END,
             license_expires = CASE WHEN $12::boolean THEN $13::date ELSE license_expires END,
             medical_expires = CASE WHEN $14::boolean THEN $15::date ELSE medical_expires END,
             uniform_shirt = CASE WHEN $16::boolean THEN $17 ELSE uniform_shirt END,
             uniform_pants = CASE WHEN $18::boolean THEN $19 ELSE uniform_pants END,
             uniform_shoes = CASE WHEN $20::boolean THEN $21 ELSE uniform_shoes END
           WHERE id = $1 AND deleted_at IS NULL
           RETURNING id, employee_code, full_name, position, base, team, email, status,
                     license_number, license_expires::text AS license_expires, medical_expires::text AS medical_expires,
                     uniform_shirt, uniform_pants, uniform_shoes`,
          [
            id,
            data.employeeCode ?? null,
            data.fullName ?? null,
            data.position ?? null,
            data.base ?? null,
            data.status ?? null,
            data.team ?? null,
            body.email !== undefined,
            data.email ?? null,
            body.licenseNumber !== undefined,
            data.licenseNumber ?? null,
            body.licenseExpires !== undefined,
            data.licenseExpires ?? null,
            body.medicalExpires !== undefined,
            data.medicalExpires ?? null,
            body.uniformShirt !== undefined,
            data.uniformShirt ?? null,
            body.uniformPants !== undefined,
            data.uniformPants ?? null,
            body.uniformShoes !== undefined,
            data.uniformShoes ?? null,
          ],
        );
        if (!rows[0]) throw new NotFoundException('Worker not found');
        return rows[0];
      } catch (err) {
        if (err instanceof NotFoundException) throw err;
        throw mapPgUnique(err, 'Employee code already exists');
      }
    });
  }

  softDeleteCrew(req: HaveRequest, id: string) {
    if (!canPublishRoster(profilesOf(req))) {
      throw new ForbiddenException('This profile cannot deactivate a crew file');
    }
    return this.read(req, 'crew', async (db) => {
      const currentWorker = await db.query(
        `SELECT email, team FROM crew.workers WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!currentWorker.rows[0]) throw new NotFoundException('Worker not found');
      if (
        !canSeeCrewFile(
          profilesOf(req),
          req.user?.sub ?? '',
          String(currentWorker.rows[0].email ?? ''),
          String(currentWorker.rows[0].team ?? ''),
        )
      ) {
        throw new ForbiddenException('This profile cannot deactivate that crew file');
      }
      const { rows } = await db.query(
        `UPDATE crew.workers SET deleted_at = now(), status = 'inactive'
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, employee_code, full_name, deleted_at`,
        [id],
      );
      if (!rows[0]) throw new NotFoundException('Worker not found');
      await db.query(
        `UPDATE crew.assignments SET deleted_at = now()
         WHERE worker_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      await db.query(
        `UPDATE crew.experience SET deleted_at = now()
         WHERE worker_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      await db.query(
        `UPDATE crew.worker_documents SET deleted_at = now()
         WHERE worker_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      return { ok: true, worker: rows[0] };
    });
  }

  createAircraft(req: HaveRequest, body: AircraftInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraft(body, true);
    return this.read(req, 'aircraft', async (db) => {
      try {
        await this.assertUniqueSerialModel(db, data.serialNumber ?? null, data.model ?? '', null);
        const { rows } = await db.query(
          `INSERT INTO aircraft.aircraft (
             kind, registration, model, serial_number, serial_pending, base, technical_status, record_status,
             manufacturer, type_designator, display_name, country, owner, operator, relationship, year, seats,
             operations, training, technical_source, restrictions, location, movement, configuration,
             device_class, qualification, software, approval_expiry, effective_on, notes,
             airframe_hours, airframe_cycles
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28::date,$29::date,$30,$31,$32
           )
           RETURNING *`,
          [
            data.kind,
            data.registration,
            data.model,
            data.serialNumber ?? null,
            data.serialPending ?? null,
            data.base,
            data.technicalStatus,
            data.recordStatus,
            data.manufacturer ?? null,
            data.typeDesignator ?? null,
            data.displayName ?? null,
            data.country ?? null,
            data.owner ?? null,
            data.operator ?? null,
            data.relationship,
            data.year ?? null,
            data.seats ?? null,
            data.operations ?? false,
            data.training ?? false,
            data.technicalSource ?? null,
            data.restrictions ?? null,
            data.location ?? null,
            data.movement,
            data.configuration ?? null,
            data.deviceClass ?? null,
            data.qualification ?? null,
            data.software ?? null,
            data.approvalExpiry ?? null,
            data.effectiveOn ?? null,
            data.notes ?? null,
            data.airframeHours,
            data.airframeCycles,
          ],
        );
        await this.recordAircraftRevision(db, rows[0].id, 'asset', rows[0].id, 1, req.user?.sub, data.reason, rows[0]);
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Registration already exists');
      }
    });
  }

  updateAircraft(req: HaveRequest, id: string, body: AircraftInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraft(body, false);
    return this.read(req, 'aircraft', async (db) => {
      try {
        const current = await db.query(`SELECT * FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`, [id]);
        const previous = current.rows[0];
        if (!previous) throw new NotFoundException('Aircraft not found');
        if (body.revision != null && Number(previous.revision) !== Number(body.revision)) {
          throw new BadRequestException('Stale revision');
        }
        if (data.kind && data.kind !== previous.kind) {
          throw new BadRequestException('Cannot change asset kind');
        }
        const nextSerial = data.serialNumber !== undefined ? data.serialNumber : previous.serial_number;
        const nextModel = data.model ?? previous.model;
        await this.assertUniqueSerialModel(db, nextSerial, nextModel, id);
        const nextStatus = data.recordStatus ?? previous.record_status;
        if (nextStatus === 'archived' && previous.record_status !== 'archived') {
          const future = await db.query(
            `SELECT id FROM crew.assignments
              WHERE deleted_at IS NULL AND aircraft_registration = $1 AND starts_at > now()
              LIMIT 1`,
            [previous.registration],
          );
          if (future.rows[0]) throw new BadRequestException('Archive requires resolving future assignments');
        }
        if (nextStatus === 'active') {
          const serial = data.serialNumber !== undefined ? data.serialNumber : previous.serial_number;
          const operator = data.operator !== undefined ? data.operator : previous.operator;
          const country = data.country !== undefined ? data.country : previous.country;
          const effective = data.effectiveOn !== undefined ? data.effectiveOn : previous.effective_on;
          const base = data.base ?? previous.base;
          if (!serial || !base || !operator || !country || !effective) {
            throw new BadRequestException('Activating requires serial, base, operator, country and effectiveOn');
          }
        }
        const { rows } = await db.query(
          `UPDATE aircraft.aircraft SET
             kind = COALESCE($2, kind),
             registration = COALESCE($3, registration),
             model = COALESCE($4, model),
             serial_number = CASE WHEN $5::boolean THEN $6 ELSE serial_number END,
             serial_pending = CASE WHEN $7::boolean THEN $8 ELSE serial_pending END,
             base = COALESCE($9, base),
             technical_status = COALESCE($10, technical_status),
             record_status = COALESCE($11, record_status),
             manufacturer = CASE WHEN $12::boolean THEN $13 ELSE manufacturer END,
             type_designator = CASE WHEN $14::boolean THEN $15 ELSE type_designator END,
             display_name = CASE WHEN $16::boolean THEN $17 ELSE display_name END,
             country = CASE WHEN $18::boolean THEN $19 ELSE country END,
             owner = CASE WHEN $20::boolean THEN $21 ELSE owner END,
             operator = CASE WHEN $22::boolean THEN $23 ELSE operator END,
             relationship = COALESCE($24, relationship),
             year = CASE WHEN $25::boolean THEN $26::int ELSE year END,
             seats = CASE WHEN $27::boolean THEN $28::int ELSE seats END,
             operations = CASE WHEN $29::boolean THEN $30::boolean ELSE operations END,
             training = CASE WHEN $31::boolean THEN $32::boolean ELSE training END,
             technical_source = CASE WHEN $33::boolean THEN $34 ELSE technical_source END,
             restrictions = CASE WHEN $35::boolean THEN $36 ELSE restrictions END,
             location = CASE WHEN $37::boolean THEN $38 ELSE location END,
             movement = COALESCE($39, movement),
             configuration = CASE WHEN $40::boolean THEN $41 ELSE configuration END,
             device_class = CASE WHEN $42::boolean THEN $43 ELSE device_class END,
             qualification = CASE WHEN $44::boolean THEN $45 ELSE qualification END,
             software = CASE WHEN $46::boolean THEN $47 ELSE software END,
             approval_expiry = CASE WHEN $48::boolean THEN $49::date ELSE approval_expiry END,
             effective_on = CASE WHEN $50::boolean THEN $51::date ELSE effective_on END,
             notes = CASE WHEN $52::boolean THEN $53 ELSE notes END,
             airframe_hours = CASE WHEN $54::boolean THEN $55::numeric ELSE airframe_hours END,
             airframe_cycles = CASE WHEN $56::boolean THEN $57::int ELSE airframe_cycles END,
             revision = revision + 1
           WHERE id = $1 AND deleted_at IS NULL
           RETURNING *`,
          [
            id,
            data.kind ?? null,
            data.registration ?? null,
            data.model ?? null,
            body.serialNumber !== undefined,
            data.serialNumber ?? null,
            body.serialPending !== undefined,
            data.serialPending ?? null,
            data.base ?? null,
            data.technicalStatus ?? null,
            data.recordStatus ?? null,
            body.manufacturer !== undefined,
            data.manufacturer ?? null,
            body.typeDesignator !== undefined,
            data.typeDesignator ?? null,
            body.displayName !== undefined,
            data.displayName ?? null,
            body.country !== undefined,
            data.country ?? null,
            body.owner !== undefined,
            data.owner ?? null,
            body.operator !== undefined,
            data.operator ?? null,
            data.relationship ?? null,
            body.year !== undefined,
            data.year ?? null,
            body.seats !== undefined,
            data.seats ?? null,
            body.operations !== undefined,
            data.operations ?? false,
            body.training !== undefined,
            data.training ?? false,
            body.technicalSource !== undefined,
            data.technicalSource ?? null,
            body.restrictions !== undefined,
            data.restrictions ?? null,
            body.location !== undefined,
            data.location ?? null,
            data.movement ?? null,
            body.configuration !== undefined,
            data.configuration ?? null,
            body.deviceClass !== undefined,
            data.deviceClass ?? null,
            body.qualification !== undefined,
            data.qualification ?? null,
            body.software !== undefined,
            data.software ?? null,
            body.approvalExpiry !== undefined,
            data.approvalExpiry ?? null,
            body.effectiveOn !== undefined,
            data.effectiveOn ?? null,
            body.notes !== undefined,
            data.notes ?? null,
            body.airframeHours !== undefined,
            data.airframeHours,
            body.airframeCycles !== undefined,
            data.airframeCycles,
          ],
        );
        const saved = rows[0];
        if (data.registration && data.registration !== previous.registration) {
          await db.query(`INSERT INTO aircraft.aliases (aircraft_id, registration) VALUES ($1, $2)`, [
            id,
            previous.registration,
          ]);
        }
        await this.recordAircraftRevision(db, id, 'asset', id, saved.revision, req.user?.sub, data.reason, previous);
        return saved;
      } catch (err) {
        if (err instanceof NotFoundException || err instanceof BadRequestException) throw err;
        throw mapPgUnique(err, 'Registration already exists');
      }
    });
  }

  aircraft(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(
      page.q,
      ['a.registration', 'a.model', 'a.serial_number', 'a.base', 'a.technical_status', 'a.type_designator', 'a.display_name'],
      1,
    );
    const params = [...search.params];
    let searchSql = search.sql;
    if (page.q) {
      searchSql = `(${search.sql} OR EXISTS (
        SELECT 1 FROM aircraft.aliases al
         WHERE al.aircraft_id = a.id AND al.registration ILIKE $1 ESCAPE '\\'
      ))`;
    }
    let where = `a.deleted_at IS NULL AND ${searchSql}`;
    const kind = queryValue(req.query, 'kind');
    const status = queryValue(req.query, 'status');
    const recordStatus = queryValue(req.query, 'recordStatus');
    const base = queryValue(req.query, 'base');
    const use = queryValue(req.query, 'use');
    if (kind && isAircraftKind(kind)) {
      params.push(kind);
      where += ` AND a.kind = $${params.length}`;
    }
    if (status && isAircraftTechnicalStatus(status)) {
      params.push(status);
      where += ` AND a.technical_status = $${params.length}`;
    }
    if (recordStatus && isAircraftRecordStatus(recordStatus)) {
      params.push(recordStatus);
      where += ` AND a.record_status = $${params.length}`;
    }
    if (base) {
      params.push(base);
      where += ` AND a.base = $${params.length}`;
    }
    if (use === 'operations') where += ' AND a.operations IS TRUE';
    if (use === 'training') where += ' AND a.training IS TRUE';
    if (use === 'inventory') where += ' AND a.operations IS NOT TRUE AND a.training IS NOT TRUE';
    return this.read(req, 'aircraft', async (db) => {
      return pagedSelect(db, {
        select: `a.id, a.kind, a.registration, a.model, a.serial_number, a.base, a.technical_status, a.record_status,
                 a.operations, a.training, a.type_designator, a.display_name, a.airframe_hours, a.airframe_cycles,
                 (SELECT f.id::text FROM storage.files f
                   WHERE f.deleted_at IS NULL AND f.module = 'aircraft' AND f.entity_id = a.id
                     AND f.purpose = 'photo'
                     AND f.mime_type IN ('image/jpeg', 'image/png', 'image/webp')
                   ORDER BY f.created_at DESC LIMIT 1) AS photo_id,
                 (SELECT min(d.expires_on)::text FROM aircraft.documents d
                   WHERE d.aircraft_id = a.id AND d.deleted_at IS NULL AND d.expires_on IS NOT NULL) AS next_expiry,
                 (SELECT count(*)::int FROM maint.discrepancies x
                   WHERE x.aircraft_id = a.id AND x.deleted_at IS NULL AND x.status = 'open') AS open_discrepancies`,
        from: 'aircraft.aircraft a',
        where,
        order: 'a.registration',
        params,
        page,
      });
    });
  }

  aircraftDetail(req: HaveRequest, id: string) {
    return this.read(req, 'aircraft', async (db) => {
      const aircraft = await db.query(
        `SELECT a.*,
                (SELECT f.id::text FROM storage.files f
                  WHERE f.deleted_at IS NULL AND f.module = 'aircraft' AND f.entity_id = a.id
                    AND f.purpose = 'photo'
                    AND f.mime_type IN ('image/jpeg', 'image/png', 'image/webp')
                  ORDER BY f.created_at DESC LIMIT 1) AS photo_id
           FROM aircraft.aircraft a WHERE a.id = $1 AND a.deleted_at IS NULL`,
        [id],
      );
      const row = aircraft.rows[0];
      if (!row) throw new NotFoundException('Aircraft not found');
      const today = new Date().toISOString().slice(0, 10);
      const [documents, equipment, usage, discrepancies, history, aliases] = await Promise.all([
        db.query(
          `SELECT id, title, category, document_number, issuer, country, language, version, status, review, review_note,
                  issued_on::text AS issued_on, effective_on::text AS effective_on, expires_on::text AS expiry_date,
                  no_expiry_reason, applicability, required, equipment_id, replaces_id
             FROM aircraft.documents WHERE aircraft_id = $1 AND deleted_at IS NULL ORDER BY title`,
          [id],
        ),
        db.query(
          `SELECT id, kind, title, category, manufacturer, model, part_number, serial, quantity, unit, location, capacity,
                  condition, installed_on::text, removed_on::text, expires_on::text, inspection_on::text, service_on::text,
                  test_on::text, replacement_on::text, limit_minutes, limit_cycles, control_reference, source, responsible, notes
             FROM aircraft.equipment WHERE aircraft_id = $1 AND deleted_at IS NULL ORDER BY kind, title`,
          [id],
        ),
        db.query(
          `SELECT id, title, usage_date::text AS usage_date, kind, reference, source, minutes, block_minutes, cycles,
                  route, registration_snapshot, review, review_note, responsible, notes
             FROM aircraft.usage WHERE aircraft_id = $1 AND deleted_at IS NULL ORDER BY usage_date DESC, reference`,
          [id],
        ),
        db.query(
          `SELECT id, title, status, reported_by, description, severity, location, flight_reference, corrective_action
             FROM maint.discrepancies
            WHERE aircraft_id = $1 AND deleted_at IS NULL
            ORDER BY title`,
          [id],
        ),
        db.query(
          `SELECT f.id, f.code, f.flight_date::text AS flight_date, f.origin, f.destination, f.status,
                  l.flight_minutes, l.review_status
             FROM flights.flights f
             LEFT JOIN flights.logs l ON l.flight_id = f.id AND l.deleted_at IS NULL
            WHERE f.aircraft_id = $1 AND f.deleted_at IS NULL
            ORDER BY f.flight_date DESC, f.code`,
          [id],
        ),
        db.query(`SELECT registration, created_at::text AS created_at FROM aircraft.aliases WHERE aircraft_id = $1 ORDER BY created_at DESC`, [
          id,
        ]),
      ]);
      const acceptedUsage = usage.rows.filter((item) => item.review === 'accepted');
      const minutesKnown = acceptedUsage.some((item) => item.minutes != null);
      const cyclesKnown = acceptedUsage.some((item) => item.cycles != null);
      return {
        ...row,
        documents: documents.rows.map((doc) => ({
          ...doc,
          validity: aircraftDocumentStatus(
            {
              review: String(doc.review ?? 'draft'),
              effectiveOn: (doc.effective_on as string | null) ?? null,
              expiresOn: (doc.expiry_date as string | null) ?? null,
              noExpiryReason: (doc.no_expiry_reason as string | null) ?? null,
            },
            today,
          ),
        })),
        equipment: equipment.rows,
        usage: usage.rows,
        usageTotals: {
          minutes: minutesKnown ? acceptedUsage.reduce((sum, item) => sum + Number(item.minutes ?? 0), 0) : null,
          cycles: cyclesKnown ? acceptedUsage.reduce((sum, item) => sum + Number(item.cycles ?? 0), 0) : null,
        },
        discrepancies: discrepancies.rows,
        flights: history.rows,
        aliases: aliases.rows,
      };
    });
  }

  createAircraftDocument(req: HaveRequest, aircraftId: string, body: AircraftDocumentInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraftDocument(body, true);
    return this.read(req, 'aircraft', async (db) => {
      await this.assertAircraft(db, aircraftId);
      if (data.equipmentId) await this.assertAircraftEquipment(db, aircraftId, data.equipmentId);
      const { rows } = await db.query(
        `INSERT INTO aircraft.documents (
           aircraft_id, title, category, document_number, issuer, country, language, version, status, review, review_note,
           issued_on, effective_on, expires_on, no_expiry_reason, applicability, required, equipment_id, replaces_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13::date,$14::date,$15,$16,$17,$18,$19)
         RETURNING id, title, status, expires_on::text AS expiry_date`,
        [
          aircraftId,
          data.title,
          data.category ?? null,
          data.documentNumber ?? null,
          data.issuer ?? null,
          data.country ?? null,
          data.language ?? null,
          data.version ?? null,
          data.status,
          data.review,
          data.reviewNote ?? null,
          data.issuedOn ?? null,
          data.effectiveOn ?? null,
          data.expiresOn ?? null,
          data.noExpiryReason ?? null,
          data.applicability ?? null,
          data.required ?? false,
          data.equipmentId ?? null,
          data.replacesId ?? null,
        ],
      );
      return rows[0];
    });
  }

  updateAircraftDocument(req: HaveRequest, documentId: string, body: AircraftDocumentInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraftDocument(body, false);
    return this.read(req, 'aircraft', async (db) => {
      const { rows } = await db.query(
        `UPDATE aircraft.documents SET
           title = COALESCE($2, title),
           category = CASE WHEN $3::boolean THEN $4 ELSE category END,
           document_number = CASE WHEN $5::boolean THEN $6 ELSE document_number END,
           issuer = CASE WHEN $7::boolean THEN $8 ELSE issuer END,
           status = COALESCE($9, status),
           review = COALESCE($10, review),
           review_note = CASE WHEN $11::boolean THEN $12 ELSE review_note END,
           issued_on = CASE WHEN $13::boolean THEN $14::date ELSE issued_on END,
           effective_on = CASE WHEN $15::boolean THEN $16::date ELSE effective_on END,
           expires_on = CASE WHEN $17::boolean THEN $18::date ELSE expires_on END,
           no_expiry_reason = CASE WHEN $19::boolean THEN $20 ELSE no_expiry_reason END,
           version = CASE WHEN $21::boolean THEN $22 ELSE version END,
           required = CASE WHEN $23::boolean THEN $24::boolean ELSE required END,
           equipment_id = CASE WHEN $25::boolean THEN $26::uuid ELSE equipment_id END,
           replaces_id = CASE WHEN $27::boolean THEN $28::uuid ELSE replaces_id END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, aircraft_id, title, status, expires_on::text AS expiry_date`,
        [
          documentId,
          data.title ?? null,
          body.category !== undefined,
          data.category ?? null,
          body.documentNumber !== undefined,
          data.documentNumber ?? null,
          body.issuer !== undefined,
          data.issuer ?? null,
          data.status ?? null,
          data.review ?? null,
          body.reviewNote !== undefined,
          data.reviewNote ?? null,
          body.issuedOn !== undefined,
          data.issuedOn ?? null,
          body.effectiveOn !== undefined,
          data.effectiveOn ?? null,
          body.expiresOn !== undefined,
          data.expiresOn ?? null,
          body.noExpiryReason !== undefined,
          data.noExpiryReason ?? null,
          body.version !== undefined,
          data.version ?? null,
          body.required !== undefined,
          data.required ?? false,
          body.equipmentId !== undefined,
          data.equipmentId ?? null,
          body.replacesId !== undefined,
          data.replacesId ?? null,
        ],
      );
      if (!rows[0]) throw new NotFoundException('Document not found');
      return rows[0];
    });
  }

  softDeleteAircraftDocument(req: HaveRequest, documentId: string) {
    assertAircraftWrite(req);
    return this.read(req, 'aircraft', async (db) => {
      const { rows } = await db.query(
        `UPDATE aircraft.documents SET deleted_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [documentId],
      );
      if (!rows[0]) throw new NotFoundException('Document not found');
      return { ok: true };
    });
  }

  aircraftModels(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['m.code', 'm.manufacturer', 'm.type_designator', 'm.notes'], 1);
    return this.read(req, 'aircraft', (db) =>
      pagedSelect(db, {
        select: 'm.id, m.code, m.manufacturer, m.type_designator, m.notes',
        from: 'aircraft.models m',
        where: `m.deleted_at IS NULL AND ${search.sql}`,
        order: 'm.code',
        params: search.params,
        page,
      }),
    );
  }

  createAircraftModel(req: HaveRequest, body: AircraftModelInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraftModel(body, true);
    return this.read(req, 'aircraft', async (db) => {
      try {
        const { rows } = await db.query(
          `INSERT INTO aircraft.models (code, manufacturer, type_designator, notes)
           VALUES ($1,$2,$3,$4) RETURNING id, code, manufacturer, type_designator, notes`,
          [data.code, data.manufacturer ?? null, data.typeDesignator ?? null, data.notes ?? null],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Model code already exists');
      }
    });
  }

  updateAircraftModel(req: HaveRequest, id: string, body: AircraftModelInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraftModel(body, false);
    return this.read(req, 'aircraft', async (db) => {
      const { rows } = await db.query(
        `UPDATE aircraft.models SET
           code = COALESCE($2, code),
           manufacturer = CASE WHEN $3::boolean THEN $4 ELSE manufacturer END,
           type_designator = CASE WHEN $5::boolean THEN $6 ELSE type_designator END,
           notes = CASE WHEN $7::boolean THEN $8 ELSE notes END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, code, manufacturer, type_designator, notes`,
        [
          id,
          data.code ?? null,
          body.manufacturer !== undefined,
          data.manufacturer ?? null,
          body.typeDesignator !== undefined,
          data.typeDesignator ?? null,
          body.notes !== undefined,
          data.notes ?? null,
        ],
      );
      if (!rows[0]) throw new NotFoundException('Model not found');
      return rows[0];
    });
  }

  softDeleteAircraftModel(req: HaveRequest, id: string) {
    assertAircraftWrite(req);
    return this.read(req, 'aircraft', async (db) => {
      const { rows } = await db.query(
        `UPDATE aircraft.models SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
        [id],
      );
      if (!rows[0]) throw new NotFoundException('Model not found');
      return { ok: true };
    });
  }

  createAircraftEquipment(req: HaveRequest, aircraftId: string, body: AircraftEquipmentInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraftEquipment(body, true);
    return this.read(req, 'aircraft', async (db) => {
      await this.assertAircraft(db, aircraftId);
      const { rows } = await db.query(
        `INSERT INTO aircraft.equipment (
           aircraft_id, kind, title, category, manufacturer, model, part_number, serial, quantity, unit, location, capacity,
           condition, installed_on, removed_on, expires_on, inspection_on, service_on, test_on, replacement_on,
           limit_minutes, limit_cycles, control_reference, source, responsible, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::date,$15::date,$16::date,$17::date,$18::date,$19::date,$20::date,$21,$22,$23,$24,$25,$26)
         RETURNING id`,
        [
          aircraftId,
          data.kind,
          data.title,
          data.category ?? null,
          data.manufacturer ?? null,
          data.model ?? null,
          data.partNumber ?? null,
          data.serial ?? null,
          data.quantity ?? 1,
          data.unit ?? null,
          data.location ?? null,
          data.capacity ?? null,
          data.condition,
          data.installedOn ?? null,
          data.removedOn ?? null,
          data.expiresOn ?? null,
          data.inspectionOn ?? null,
          data.serviceOn ?? null,
          data.testOn ?? null,
          data.replacementOn ?? null,
          data.limitMinutes ?? null,
          data.limitCycles ?? null,
          data.controlReference ?? null,
          data.source ?? null,
          data.responsible ?? null,
          data.notes ?? null,
        ],
      );
      return rows[0];
    });
  }

  updateAircraftEquipment(req: HaveRequest, id: string, body: AircraftEquipmentInput) {
    assertAircraftWrite(req);
    const data = normalizeAircraftEquipment(body, false);
    return this.read(req, 'aircraft', async (db) => {
      const { rows } = await db.query(
        `UPDATE aircraft.equipment SET
           title = COALESCE($2, title),
           category = CASE WHEN $3::boolean THEN $4 ELSE category END,
           condition = COALESCE($5, condition),
           quantity = COALESCE($6, quantity),
           location = CASE WHEN $7::boolean THEN $8 ELSE location END,
           expires_on = CASE WHEN $9::boolean THEN $10::date ELSE expires_on END,
           inspection_on = CASE WHEN $11::boolean THEN $12::date ELSE inspection_on END,
           service_on = CASE WHEN $13::boolean THEN $14::date ELSE service_on END,
           control_reference = CASE WHEN $15::boolean THEN $16 ELSE control_reference END,
           source = CASE WHEN $17::boolean THEN $18 ELSE source END,
           notes = CASE WHEN $19::boolean THEN $20 ELSE notes END,
           serial = CASE WHEN $21::boolean THEN $22 ELSE serial END,
           part_number = CASE WHEN $23::boolean THEN $24 ELSE part_number END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, aircraft_id`,
        [
          id,
          data.title ?? null,
          body.category !== undefined,
          data.category ?? null,
          data.condition ?? null,
          data.quantity ?? null,
          body.location !== undefined,
          data.location ?? null,
          body.expiresOn !== undefined,
          data.expiresOn ?? null,
          body.inspectionOn !== undefined,
          data.inspectionOn ?? null,
          body.serviceOn !== undefined,
          data.serviceOn ?? null,
          body.controlReference !== undefined,
          data.controlReference ?? null,
          body.source !== undefined,
          data.source ?? null,
          body.notes !== undefined,
          data.notes ?? null,
          body.serial !== undefined,
          data.serial ?? null,
          body.partNumber !== undefined,
          data.partNumber ?? null,
        ],
      );
      if (!rows[0]) throw new NotFoundException('Equipment not found');
      return rows[0];
    });
  }

  softDeleteAircraftEquipment(req: HaveRequest, id: string) {
    assertAircraftWrite(req);
    return this.read(req, 'aircraft', async (db) => {
      const { rows } = await db.query(
        `UPDATE aircraft.equipment SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
        [id],
      );
      if (!rows[0]) throw new NotFoundException('Equipment not found');
      return { ok: true };
    });
  }

  createAircraftUsage(req: HaveRequest, aircraftId: string, body: AircraftUsageInput) {
    assertAircraftWrite(req);
    return this.read(req, 'aircraft', async (db) => {
      const asset = await db.query(`SELECT id, kind, registration FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`, [
        aircraftId,
      ]);
      if (!asset.rows[0]) throw new NotFoundException('Aircraft not found');
      const data = normalizeAircraftUsage(body, true, String(asset.rows[0].kind));
      const existing = await db.query(
        `SELECT kind, usage_date::text AS usage_date, review FROM aircraft.usage
          WHERE aircraft_id = $1 AND deleted_at IS NULL`,
        [aircraftId],
      );
      const windowError = usageWindowError(
        data.kind ?? '',
        data.usageDate ?? '',
        existing.rows.map((row) => ({
          kind: String(row.kind),
          usageDate: String(row.usage_date).slice(0, 10),
          review: String(row.review),
        })),
      );
      if (windowError) throw new BadRequestException(windowError);
      try {
        const { rows } = await db.query(
          `INSERT INTO aircraft.usage (
             aircraft_id, title, usage_date, kind, reference, source, minutes, block_minutes, cycles, route,
             registration_snapshot, review, review_note, responsible, notes
           ) VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           RETURNING id`,
          [
            aircraftId,
            data.title,
            data.usageDate,
            data.kind,
            data.reference,
            data.source,
            data.minutes ?? null,
            data.blockMinutes ?? null,
            data.cycles ?? null,
            data.route ?? null,
            data.registrationSnapshot ?? asset.rows[0].registration,
            data.review,
            data.reviewNote ?? null,
            data.responsible ?? null,
            data.notes ?? null,
          ],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Usage reference already exists');
      }
    });
  }

  updateAircraftUsage(req: HaveRequest, id: string, body: AircraftUsageInput) {
    assertAircraftWrite(req);
    return this.read(req, 'aircraft', async (db) => {
      const current = await db.query(
        `SELECT u.*, a.kind FROM aircraft.usage u JOIN aircraft.aircraft a ON a.id = u.aircraft_id
          WHERE u.id = $1 AND u.deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Usage not found');
      const data = normalizeAircraftUsage(body, false, String(current.rows[0].kind));
      const { rows } = await db.query(
        `UPDATE aircraft.usage SET
           title = COALESCE($2, title),
           review = COALESCE($3, review),
           review_note = CASE WHEN $4::boolean THEN $5 ELSE review_note END,
           notes = CASE WHEN $6::boolean THEN $7 ELSE notes END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [
          id,
          data.title ?? null,
          data.review ?? null,
          body.reviewNote !== undefined,
          data.reviewNote ?? null,
          body.notes !== undefined,
          data.notes ?? null,
        ],
      );
      return rows[0];
    });
  }

  reportAircraftDiscrepancy(req: HaveRequest, aircraftId: string, body: DiscrepancyInput) {
    const data = normalizeDiscrepancy({ ...body, aircraftId, status: 'open' });
    const reportedBy = req.user?.sub;
    if (!reportedBy) throw new BadRequestException('No session');
    return this.read(req, 'aircraft', async (db) => {
      await this.assertAircraft(db, data.aircraftId as string);
      await this.assertFlightOnAircraft(db, data.flightId, data.aircraftId as string);
      const { rows } = await db.query(
        `INSERT INTO maint.discrepancies
           (aircraft_id, flight_id, title, description, corrective_action, status, reported_by, severity, location,
            flight_reference, defer_reference, defer_category, reason)
         VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, revision`,
        [
          data.aircraftId,
          data.flightId,
          data.title,
          data.description,
          data.correctiveAction,
          reportedBy,
          data.severity,
          data.location,
          data.flightReference,
          data.deferReference,
          data.deferCategory,
          data.reason || 'report',
        ],
      );
      await this.insertMaintRevision(db, 'discrepancy', rows[0].id, rows[0].revision, reportedBy, data.reason || 'report', {
        status: 'open',
      });
      return rows[0];
    });
  }

  aircraftRevisions(req: HaveRequest, id: string) {
    return this.read(req, 'aircraft', async (db) => {
      await this.assertAircraft(db, id);
      const { rows } = await db.query(
        `SELECT id, record_kind, record_id, revision, actor_email, reason, payload, created_at::text AS created_at
           FROM aircraft.revisions WHERE aircraft_id = $1 ORDER BY created_at DESC LIMIT 80`,
        [id],
      );
      return rows;
    });
  }

  private async recordAircraftRevision(
    db: PoolClient,
    aircraftId: string,
    recordKind: string,
    recordId: string,
    revision: number,
    actor: string | undefined,
    reason: string | null | undefined,
    payload: unknown,
  ) {
    await db.query(
      `INSERT INTO aircraft.revisions (aircraft_id, record_kind, record_id, revision, actor_email, reason, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [aircraftId, recordKind, recordId, revision, actor ?? null, reason ?? null, JSON.stringify(payload ?? {})],
    );
  }

  private async assertUniqueSerialModel(
    db: PoolClient,
    serial: string | null,
    model: string,
    ignoreId: string | null,
  ) {
    if (!serial || !model) return;
    const { rows } = await db.query(
      `SELECT id FROM aircraft.aircraft
        WHERE deleted_at IS NULL AND serial_number = $1 AND lower(model) = lower($2)
          AND ($3::uuid IS NULL OR id <> $3)
        LIMIT 1`,
      [serial, model, ignoreId],
    );
    if (rows[0]) throw new BadRequestException('An asset with this serial and model already exists');
  }

  private async assertAircraftEquipment(db: PoolClient, aircraftId: string, equipmentId: string) {
    const { rows } = await db.query(
      `SELECT id FROM aircraft.equipment WHERE id = $1 AND aircraft_id = $2 AND deleted_at IS NULL`,
      [equipmentId, aircraftId],
    );
    if (!rows[0]) throw new BadRequestException('Equipment does not belong to this aircraft');
  }

  flights(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['f.code', 'a.registration', 'f.origin', 'f.destination', 'f.status'], 1);
    const params = [...search.params];
    const aircraftId = queryValue(req.query, 'aircraftId');
    let where = `f.deleted_at IS NULL AND ${search.sql}`;
    if (aircraftId) {
      params.push(aircraftId);
      where += ` AND f.aircraft_id = $${params.length}`;
    }
    return this.read(req, 'flights', async (db) => {
      return pagedSelect(db, {
        select: `f.id, f.code, a.registration, f.flight_date::text AS flight_date, f.origin, f.destination, f.status, f.eobt,
                COALESCE(p.presentation_status, p.fpl_status) AS fpl_status, l.review_status`,
        from: `flights.flights f
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
         LEFT JOIN flights.flight_plans p ON p.flight_id = f.id AND p.deleted_at IS NULL
         LEFT JOIN flights.logs l ON l.flight_id = f.id AND l.deleted_at IS NULL`,
        where,
        order: 'f.flight_date, f.code',
        params,
        page,
      });
    });
  }

  createFlight(req: HaveRequest, body: FlightInput) {
    assertFlightsWrite(req);
    const data = normalizeFlight(body, true);
    return this.read(req, 'flights', async (db) => {
      const ac = await db.query(
        `SELECT id, kind FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`,
        [data.aircraftId],
      );
      if (!ac.rows[0]) throw new NotFoundException('Aircraft not found');
      if (ac.rows[0].kind === 'simulator') throw new BadRequestException('A simulator cannot be used in Flights');
      try {
        const { rows } = await db.query(
          `INSERT INTO flights.flights (code, aircraft_id, flight_date, origin, destination, status, eobt)
           VALUES ($1, $2, $3::date, $4, $5, $6, $7)
           RETURNING id, code, flight_date::text AS flight_date, origin, destination, status, eobt`,
          [data.code, data.aircraftId, data.flightDate, data.origin, data.destination, data.status, data.eobt],
        );
        const flightId = rows[0].id as string;
        await db.query(
          `INSERT INTO flights.flight_legs (flight_id, sequence, origin, destination)
           VALUES ($1, 1, $2, $3)`,
          [flightId, data.origin, data.destination],
        );
        const ident = await db.query(`SELECT registration FROM aircraft.aircraft WHERE id = $1`, [data.aircraftId]);
        const registration = String(ident.rows[0]?.registration ?? data.code).replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 7);
        await db.query(
          `INSERT INTO flights.flight_plans (flight_id, profile, identification, route, fpl_status, format, form, message)
           VALUES ($1, 'icao', $2, $3, 'draft', 'icao', $4::jsonb, 'FPL')`,
          [
            flightId,
            registration,
            '',
            JSON.stringify({
              format: 'icao',
              identification: registration,
              departure: data.origin,
              destination: data.destination,
              departureTime: data.eobt,
            }),
          ],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Flight code already exists');
      }
    });
  }

  private async assertFlight(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT id FROM flights.flights WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Flight not found');
    return rows[0].id as string;
  }

  flightDetail(req: HaveRequest, id: string) {
    return this.read(req, 'flights', async (db) => {
      const flight = await db.query(
        `SELECT f.id, f.code, f.aircraft_id, a.registration, a.model, f.flight_date::text AS flight_date, f.origin, f.destination, f.status, f.eobt
         FROM flights.flights f
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
         WHERE f.id = $1 AND f.deleted_at IS NULL`,
        [id],
      );
      if (!flight.rows[0]) throw new NotFoundException('Flight not found');
      const plan = await db.query(
        `SELECT profile, identification, route, fpl_status, form, message, format, presentation_status,
                evidence, passengers, notes, revision
         FROM flights.flight_plans WHERE flight_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      const log = await db.query(
        `SELECT id, block_minutes, flight_minutes, cycles, pilot_name, review_status, notes,
                book, night_minutes, instrument_minutes, confirmed_at::text AS confirmed_at, confirmed_by, reason
         FROM flights.logs WHERE flight_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      const legs = await db.query(
        `SELECT id, sequence, origin, destination, eet
         FROM flights.flight_legs
         WHERE flight_id = $1 AND deleted_at IS NULL
         ORDER BY sequence`,
        [id],
      );
      const wb = await db.query(
        `SELECT id, source, basic_mass, basic_arm, max_mass, min_cg, max_cg, stations, mass, moment, cg,
                within_limits, notes, revision
           FROM flights.weight_balance WHERE flight_id = $1 AND deleted_at IS NULL`,
        [id],
      );
      return {
        ...flight.rows[0],
        plan: plan.rows[0] ?? null,
        log: log.rows[0] ?? null,
        legs: legs.rows,
        weightBalance: wb.rows[0] ?? null,
      };
    });
  }

  upsertFlightPlan(req: HaveRequest, flightId: string, body: FlightPlanInput) {
    assertFlightsWrite(req);
    const data = normalizeFlightPlan(body, false);
    const email = req.user?.sub;
    return this.read(req, 'flights', async (db) => {
      await this.assertFlight(db, flightId);
      const { rows } = await db.query(
        `INSERT INTO flights.flight_plans
           (flight_id, profile, identification, route, fpl_status, format, form, message,
            presentation_status, evidence, passengers, notes, revision)
         VALUES ($1, $2, $3, $4, $5, $2, $6::jsonb, $7, $5, $8, $9::jsonb, $10, 1)
         ON CONFLICT (flight_id) DO UPDATE SET
           identification = EXCLUDED.identification,
           route = EXCLUDED.route,
           fpl_status = EXCLUDED.fpl_status,
           format = EXCLUDED.format,
           form = EXCLUDED.form,
           message = EXCLUDED.message,
           presentation_status = EXCLUDED.presentation_status,
           evidence = EXCLUDED.evidence,
           passengers = EXCLUDED.passengers,
           notes = EXCLUDED.notes,
           revision = flights.flight_plans.revision + 1,
           deleted_at = NULL
         RETURNING id, revision, presentation_status, format, message`,
        [
          flightId,
          data.format,
          data.identification,
          data.route,
          data.status,
          JSON.stringify(data.form),
          data.message,
          data.evidence,
          JSON.stringify(data.passengers),
          data.notes,
        ],
      );
      await db.query(
        `INSERT INTO flights.revisions (record_kind, record_id, revision, actor_email, reason, payload)
         VALUES ('plan', $1, $2, $3, $4, $5::jsonb)`,
        [flightId, rows[0].revision, email ?? null, data.status, JSON.stringify({ message: data.message, format: data.format })],
      );
      return rows[0];
    });
  }

  upsertWeightBalance(req: HaveRequest, flightId: string, body: WeightBalanceInput) {
    assertFlightsWrite(req);
    const data = normalizeWeightBalance(body);
    return this.read(req, 'flights', async (db) => {
      await this.assertFlight(db, flightId);
      const { rows } = await db.query(
        `INSERT INTO flights.weight_balance
           (flight_id, source, basic_mass, basic_arm, max_mass, min_cg, max_cg, stations, mass, moment, cg, within_limits, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13)
         ON CONFLICT (flight_id) DO UPDATE SET
           source = EXCLUDED.source,
           basic_mass = EXCLUDED.basic_mass,
           basic_arm = EXCLUDED.basic_arm,
           max_mass = EXCLUDED.max_mass,
           min_cg = EXCLUDED.min_cg,
           max_cg = EXCLUDED.max_cg,
           stations = EXCLUDED.stations,
           mass = EXCLUDED.mass,
           moment = EXCLUDED.moment,
           cg = EXCLUDED.cg,
           within_limits = EXCLUDED.within_limits,
           notes = EXCLUDED.notes,
           revision = flights.weight_balance.revision + 1,
           deleted_at = NULL
         RETURNING id, mass, moment, cg, within_limits, revision`,
        [
          flightId,
          data.source,
          data.basicMass,
          data.basicArm,
          data.maxMass,
          data.minCg,
          data.maxCg,
          JSON.stringify(data.stations),
          data.mass,
          data.moment,
          data.cg,
          data.withinLimits,
          data.notes,
        ],
      );
      return rows[0];
    });
  }

  createOfflineEvent(
    req: HaveRequest,
    body: { flightId?: string; occurredAt?: string; kind?: string; payload?: Record<string, unknown> },
  ) {
    assertFlightsWrite(req);
    const occurredAt = body.occurredAt?.trim() ?? '';
    const kind = body.kind?.trim() || 'note';
    if (!occurredAt || Number.isNaN(Date.parse(occurredAt))) {
      throw new BadRequestException('occurredAt must keep the original event time');
    }
    return this.read(req, 'flights', async (db) => {
      if (body.flightId) await this.assertFlight(db, body.flightId);
      const { rows } = await db.query(
        `INSERT INTO flights.offline_events (flight_id, occurred_at, kind, payload, author_email)
         VALUES ($1, $2::timestamptz, $3, $4::jsonb, $5)
         RETURNING id, occurred_at::text AS occurred_at, kind`,
        [body.flightId || null, occurredAt, kind, JSON.stringify(body.payload ?? {}), req.user?.sub ?? null],
      );
      return rows[0];
    });
  }

  updateFlight(req: HaveRequest, id: string, body: FlightInput) {
    assertFlightsWrite(req);
    const data = normalizeFlight(body, false);
    return this.read(req, 'flights', async (db) => {
      await this.assertFlight(db, id);
      const fields: string[] = [];
      const values: unknown[] = [];
      let n = 1;
      if (data.code) {
        fields.push(`code = $${n++}`);
        values.push(data.code);
      }
      if (data.aircraftId) {
        fields.push(`aircraft_id = $${n++}`);
        values.push(data.aircraftId);
      }
      if (data.flightDate) {
        fields.push(`flight_date = $${n++}`);
        values.push(data.flightDate);
      }
      if (data.origin) {
        fields.push(`origin = $${n++}`);
        values.push(data.origin);
      }
      if (data.destination) {
        fields.push(`destination = $${n++}`);
        values.push(data.destination);
      }
      if (body.status != null) {
        fields.push(`status = $${n++}`);
        values.push(data.status);
      }
      if (body.eobt != null) {
        fields.push(`eobt = $${n++}`);
        values.push(data.eobt);
      }
      if (!fields.length) throw new BadRequestException('No fields to update');
      values.push(id);
      try {
        const { rows } = await db.query(
          `UPDATE flights.flights SET ${fields.join(', ')}
           WHERE id = $${n} AND deleted_at IS NULL
           RETURNING id, code, flight_date::text AS flight_date, origin, destination, status, eobt`,
          values,
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Flight code already exists');
      }
    });
  }

  upsertFlightLog(req: HaveRequest, flightId: string, body: FlightLogInput) {
    assertFlightsWrite(req);
    const data = normalizeFlightLog(body, true);
    const email = req.user?.sub ?? null;
    const confirmed = data.reviewStatus === 'confirmed' || data.reviewStatus === 'reviewed';
    return this.read(req, 'flights', async (db) => {
      await this.assertFlight(db, flightId);
      const { rows } = await db.query(
        `INSERT INTO flights.logs (
           flight_id, block_minutes, flight_minutes, cycles, night_minutes, instrument_minutes,
           pilot_name, review_status, notes, book, reason, confirmed_at, confirmed_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, ${confirmed ? 'now()' : 'NULL'}, $12)
         ON CONFLICT (flight_id) DO UPDATE SET
           block_minutes = EXCLUDED.block_minutes,
           flight_minutes = EXCLUDED.flight_minutes,
           cycles = EXCLUDED.cycles,
           night_minutes = EXCLUDED.night_minutes,
           instrument_minutes = EXCLUDED.instrument_minutes,
           pilot_name = EXCLUDED.pilot_name,
           review_status = EXCLUDED.review_status,
           notes = EXCLUDED.notes,
           book = EXCLUDED.book,
           reason = EXCLUDED.reason,
           confirmed_at = CASE
             WHEN EXCLUDED.review_status IN ('confirmed', 'reviewed')
               THEN COALESCE(flights.logs.confirmed_at, now())
             ELSE NULL
           END,
           confirmed_by = CASE
             WHEN EXCLUDED.review_status IN ('confirmed', 'reviewed')
               THEN COALESCE(flights.logs.confirmed_by, EXCLUDED.confirmed_by)
             ELSE NULL
           END,
           deleted_at = NULL
         RETURNING id, block_minutes, flight_minutes, cycles, night_minutes, instrument_minutes,
                   pilot_name, review_status, notes, book, confirmed_at::text AS confirmed_at`,
        [
          flightId,
          data.blockMinutes,
          data.flightMinutes,
          data.cycles,
          data.nightMinutes,
          data.instrumentMinutes,
          data.pilotName,
          data.reviewStatus,
          data.notes,
          data.book,
          data.reason,
          email,
        ],
      );
      await this.syncLogExperience(db, flightId, data);
      return rows[0];
    });
  }

  private async syncLogExperience(
    db: PoolClient,
    flightId: string,
    data: ReturnType<typeof normalizeFlightLog>,
  ) {
    await db.query(`UPDATE flights.log_crew SET deleted_at = now() WHERE flight_id = $1 AND deleted_at IS NULL`, [flightId]);
    const confirmed = data.reviewStatus === 'confirmed' || data.reviewStatus === 'reviewed';
    const flight = await db.query(
      `SELECT f.flight_date::text AS flight_date, a.registration
       FROM flights.flights f
       JOIN aircraft.aircraft a ON a.id = f.aircraft_id
       WHERE f.id = $1`,
      [flightId],
    );
    const occurredOn = flight.rows[0]?.flight_date ?? new Date().toISOString().slice(0, 10);
    const registration = flight.rows[0]?.registration ?? null;
    const crew = [...data.crew];
    if (!crew.length && data.pilotName) {
      const named = await db.query(
        `SELECT id FROM crew.workers WHERE lower(full_name) = lower($1) AND deleted_at IS NULL`,
        [data.pilotName],
      );
      if (named.rows[0]) crew.push({ workerId: String(named.rows[0].id), functionCode: 'PIC', countsAsFlight: true });
    }
    for (const member of crew) {
      if (!member.workerId) continue;
      const functionCode = member.functionCode?.trim() || 'PIC';
      const countsAsFlight = member.countsAsFlight !== false && functionCode.toUpperCase() !== 'PAX';
      await db.query(
        `INSERT INTO flights.log_crew (flight_id, worker_id, function_code, counts_as_flight)
         VALUES ($1, $2, $3, $4)`,
        [flightId, member.workerId, functionCode, countsAsFlight && functionCode.toUpperCase() !== 'SIM'],
      );
      const minutes = logMovementMinutes({
        flightMinutes: data.flightMinutes,
        blockMinutes: data.blockMinutes,
        functionCode,
        countsAsFlight,
      });
      if (!confirmed) {
        await db.query(
          `UPDATE crew.experience_movements SET deleted_at = now()
           WHERE worker_id = $1 AND source = 'daily_log' AND source_key = $2 AND deleted_at IS NULL`,
          [member.workerId, flightId],
        );
        continue;
      }
      await db.query(
        `INSERT INTO crew.experience_movements (
           worker_id, source, source_key, registration, function_code,
           flight_minutes, block_minutes, credited_minutes, simulator_minutes,
           occurred_on, counts_as_flight
         )
         VALUES ($1, 'daily_log', $2, $3, $4, $5, $6, $7, $8, $9::date, $10)
         ON CONFLICT (worker_id, source, source_key) DO UPDATE SET
           registration = EXCLUDED.registration,
           function_code = EXCLUDED.function_code,
           flight_minutes = EXCLUDED.flight_minutes,
           block_minutes = EXCLUDED.block_minutes,
           credited_minutes = EXCLUDED.credited_minutes,
           simulator_minutes = EXCLUDED.simulator_minutes,
           occurred_on = EXCLUDED.occurred_on,
           counts_as_flight = EXCLUDED.counts_as_flight,
           deleted_at = NULL`,
        [
          member.workerId,
          flightId,
          registration,
          functionCode,
          minutes.flightMinutes,
          minutes.blockMinutes,
          minutes.creditedMinutes,
          minutes.simulatorMinutes,
          occurredOn,
          minutes.countsAsFlight,
        ],
      );
    }
  }

  createFlightLeg(req: HaveRequest, flightId: string, body: FlightLegInput) {
    assertFlightsWrite(req);
    const data = normalizeFlightLeg(body, true);
    return this.read(req, 'flights', async (db) => {
      await this.assertFlight(db, flightId);
      let sequence = data.sequence;
      if (!sequence) {
        const next = await db.query(
          `SELECT COALESCE(MAX(sequence), 0) + 1 AS seq FROM flights.flight_legs
           WHERE flight_id = $1 AND deleted_at IS NULL`,
          [flightId],
        );
        sequence = Number(next.rows[0].seq);
      }
      try {
        const { rows } = await db.query(
          `INSERT INTO flights.flight_legs (flight_id, sequence, origin, destination, eet)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, sequence, origin, destination, eet`,
          [flightId, sequence, data.origin, data.destination, data.eet],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Leg sequence already exists for this flight');
      }
    });
  }

  updateFlightLeg(req: HaveRequest, legId: string, body: FlightLegInput) {
    assertFlightsWrite(req);
    const data = normalizeFlightLeg(body, false);
    return this.read(req, 'flights', async (db) => {
      const fields: string[] = [];
      const values: unknown[] = [];
      let n = 1;
      if (data.origin) {
        fields.push(`origin = $${n++}`);
        values.push(data.origin);
      }
      if (data.destination) {
        fields.push(`destination = $${n++}`);
        values.push(data.destination);
      }
      if (body.eet !== undefined) {
        fields.push(`eet = $${n++}`);
        values.push(data.eet);
      }
      if (data.sequence) {
        fields.push(`sequence = $${n++}`);
        values.push(data.sequence);
      }
      if (!fields.length) throw new BadRequestException('No fields to update');
      values.push(legId);
      try {
        const { rows } = await db.query(
          `UPDATE flights.flight_legs SET ${fields.join(', ')}
           WHERE id = $${n} AND deleted_at IS NULL
           RETURNING id, sequence, origin, destination, eet`,
          values,
        );
        if (!rows[0]) throw new NotFoundException('Leg not found');
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'Leg sequence already exists for this flight');
      }
    });
  }

  softDeleteFlightLeg(req: HaveRequest, legId: string) {
    assertFlightsWrite(req);
    return this.read(req, 'flights', async (db) => {
      const { rows } = await db.query(
        `UPDATE flights.flight_legs SET deleted_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [legId],
      );
      if (!rows[0]) throw new NotFoundException('Leg not found');
      return { ok: true };
    });
  }

  operationsOverview(req: HaveRequest) {
    return this.read(req, 'operations', async (db) => {
      const counts = await db.query(
        `SELECT
           COUNT(*) FILTER (WHERE kind = 'fee')::int AS fees,
           COUNT(*) FILTER (WHERE kind <> 'fee')::int AS services
         FROM ops.services WHERE deleted_at IS NULL`,
      );
      const expenses = await db.query(`SELECT COUNT(*)::int AS n FROM ops.expenses WHERE deleted_at IS NULL`);
      const payments = await db.query(`SELECT COUNT(*)::int AS n FROM ops.payments WHERE deleted_at IS NULL`);
      const currencies = await db.query(
        `SELECT o.currency,
                COALESCE(SUM(o.amount), 0)::float AS obligated,
                COALESCE(SUM(p.paid), 0)::float AS paid
           FROM ops.obligations o
           LEFT JOIN LATERAL (
             SELECT COALESCE(SUM(amount), 0) AS paid
               FROM ops.payments
              WHERE deleted_at IS NULL AND status = 'confirmed'
                AND ((service_id = o.record_id AND o.record_kind = 'service')
                  OR (expense_id = o.record_id AND o.record_kind = 'expense'))
           ) p ON true
          WHERE o.deleted_at IS NULL
          GROUP BY o.currency
          ORDER BY o.currency`,
      );
      const open = await db.query(
        `SELECT o.id, o.record_kind, o.record_id, o.amount, o.currency, o.due_on::text AS due_on,
                COALESCE(s.provider, e.category, '') AS label,
                COALESCE(s.status, e.status) AS status
           FROM ops.obligations o
           LEFT JOIN ops.services s ON o.record_kind = 'service' AND s.id = o.record_id AND s.deleted_at IS NULL
           LEFT JOIN ops.expenses e ON o.record_kind = 'expense' AND e.id = o.record_id AND e.deleted_at IS NULL
          WHERE o.deleted_at IS NULL
          ORDER BY o.due_on NULLS LAST, o.currency
          LIMIT 20`,
      );
      return {
        fees: counts.rows[0]?.fees ?? 0,
        services: counts.rows[0]?.services ?? 0,
        expenses: expenses.rows[0]?.n ?? 0,
        payments: payments.rows[0]?.n ?? 0,
        byCurrency: currencies.rows.map((row) => ({
          currency: row.currency,
          obligated: Number(row.obligated),
          paid: Number(row.paid),
          remaining: Math.round((Number(row.obligated) - Number(row.paid)) * 100) / 100,
        })),
        open: open.rows,
      };
    });
  }

  parties(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['name', 'kind', 'contact'], 1);
    return this.read(req, 'operations', async (db) => {
      return pagedSelect(db, {
        select: `id, name, kind, contact, verified, verification, revision`,
        from: 'ops.parties',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'name',
        params: search.params,
        page,
      });
    });
  }

  createParty(req: HaveRequest, body: PartyInput) {
    const data = normalizeParty(body, true);
    const email = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      const { rows } = await db.query(
        `INSERT INTO ops.parties (name, kind, contact, verified, verification)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, kind, verified, revision`,
        [data.name, data.kind, data.contact, data.verified, data.verification],
      );
      await this.insertOpsRevision(db, 'party', rows[0].id, 1, email, data.reason, { verified: data.verified });
      return rows[0];
    });
  }

  updateParty(req: HaveRequest, id: string, body: PartyInput) {
    const data = normalizeParty(body, true);
    const email = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      const { rows } = await db.query(
        `UPDATE ops.parties
            SET name = $2, kind = $3, contact = $4, verified = $5, verification = $6, revision = revision + 1
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING id, name, kind, verified, revision`,
        [id, data.name, data.kind, data.contact, data.verified, data.verification],
      );
      if (!rows[0]) throw new NotFoundException('Party not found');
      await this.insertOpsRevision(db, 'party', id, rows[0].revision, email, data.reason, { verified: data.verified });
      return rows[0];
    });
  }

  services(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['s.kind', 's.provider', 's.status', 's.airport', 's.reference', 'f.code'], 1);
    const kind = queryValue(req.query, 'kind');
    let where = `s.deleted_at IS NULL AND ${search.sql}`;
    if (kind === 'fee') where += ` AND s.kind = 'fee'`;
    else if (kind === 'operational') where += ` AND s.kind <> 'fee'`;
    return this.read(req, 'operations', async (db) => {
      return pagedSelect(db, {
        select: `s.id, s.flight_id, f.code AS flight_code, s.kind, s.provider, s.status, s.amount, s.currency,
                s.airport, s.official_url, s.reference, s.quantity, s.unit, s.delivered_quantity, s.party_id,
                p.name AS party_name, p.verified AS party_verified`,
        from: `ops.services s
         LEFT JOIN flights.flights f ON f.id = s.flight_id AND f.deleted_at IS NULL
         LEFT JOIN ops.parties p ON p.id = s.party_id AND p.deleted_at IS NULL`,
        where,
        order: 's.kind, s.provider',
        params: search.params,
        page,
      });
    });
  }

  expenses(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['e.category', 'e.description', 'e.status', 'e.author_email', 'f.code'], 1);
    return this.read(req, 'operations', async (db) => {
      return pagedSelect(db, {
        select: `e.id, e.flight_id, f.code AS flight_code, e.category, e.description, e.amount, e.currency, e.status, e.author_email,
                e.reference, e.party_id, p.name AS party_name, e.supersedes_id`,
        from: `ops.expenses e
         LEFT JOIN flights.flights f ON f.id = e.flight_id AND f.deleted_at IS NULL
         LEFT JOIN ops.parties p ON p.id = e.party_id AND p.deleted_at IS NULL`,
        where: `e.deleted_at IS NULL AND ${search.sql}`,
        order: 'e.category',
        params: search.params,
        page,
      });
    });
  }

  serviceDetail(req: HaveRequest, id: string) {
    return this.read(req, 'operations', async (db) => {
      const row = await this.loadService(db, id);
      const revisions = await this.loadOpsRevisions(db, 'service', id);
      return { ...row, next: nextStatuses(String(row.kind) === 'fee' ? 'fee' : 'service', String(row.status)), revisions };
    });
  }

  createService(req: HaveRequest, body: ServiceInput) {
    const data = normalizeService(body, true);
    const email = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      if (data.flightId) await this.assertFlight(db, data.flightId);
      if (data.partyId) await this.assertParty(db, data.partyId);
      const { rows } = await db.query(
        `INSERT INTO ops.services (
           flight_id, party_id, kind, provider, status, amount, currency, airport, official_url,
           title, reference, due_on, notes, reason, verification, zero_reason, quantity, unit, fuel_type,
           delivered_quantity, requested_at, channel, recipient, message, provider_reference, received_at,
           receiver, short_close_reason
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13,$14,$15,$16,$17,$18,$19,$20,$21::timestamptz,$22,$23,$24,$25,$26::timestamptz,$27,$28)
         RETURNING id, status, revision`,
        [
          data.flightId, data.partyId, data.kind, data.provider, data.status, data.amount, data.currency,
          data.airport, data.officialUrl ?? null, data.title, data.reference, data.dueOn, data.notes, data.reason,
          data.verification, data.zeroReason, data.quantity, data.unit, data.fuelType, data.deliveredQuantity,
          data.requestedAt, data.channel, data.recipient, data.message, data.providerReference, data.receivedAt,
          data.receiver, data.shortCloseReason,
        ],
      );
      await this.insertOpsRevision(db, 'service', rows[0].id, 1, email, data.reason || 'create', { status: data.status });
      return rows[0];
    });
  }

  updateService(req: HaveRequest, id: string, body: ServiceInput) {
    const data = normalizeService(body, true);
    const email = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      const current = await this.loadService(db, id);
      if (isClosed(String(current.status))) throw new BadRequestException('This record is closed');
      if (data.flightId) await this.assertFlight(db, data.flightId);
      if (data.partyId) await this.assertParty(db, data.partyId);
      const { rows } = await db.query(
        `UPDATE ops.services SET
           flight_id = $2, party_id = $3, provider = $4, amount = $5, currency = $6, airport = $7,
           official_url = $8, title = $9, reference = $10, due_on = $11::date, notes = $12, verification = $13,
           zero_reason = $14, quantity = $15, unit = $16, fuel_type = $17, delivered_quantity = $18,
           requested_at = $19::timestamptz, channel = $20, recipient = $21, message = $22,
           provider_reference = $23, received_at = $24::timestamptz, receiver = $25, short_close_reason = $26,
           reason = $27, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [
          id, data.flightId, data.partyId, data.provider, data.amount, data.currency, data.airport,
          data.officialUrl ?? null, data.title, data.reference, data.dueOn, data.notes, data.verification,
          data.zeroReason, data.quantity, data.unit, data.fuelType, data.deliveredQuantity, data.requestedAt,
          data.channel, data.recipient, data.message, data.providerReference, data.receivedAt, data.receiver,
          data.shortCloseReason, data.reason,
        ],
      );
      await this.insertOpsRevision(db, 'service', id, rows[0].revision, email, data.reason || 'update', { status: rows[0].status });
      return rows[0];
    });
  }

  transitionService(req: HaveRequest, id: string, body: ServiceInput) {
    const actor = req.user?.sub ?? null;
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    return this.read(req, 'operations', async (db) => {
      const current = await this.loadService(db, id);
      const kind = String(current.kind) === 'fee' ? 'fee' : 'service';
      assertTransition(kind, String(current.status), next, reason);
      const data = normalizeService({ ...body, kind: String(current.kind), provider: String(current.provider), amount: Number(current.amount), currency: String(current.currency), status: next }, true);
      const party = current.party_id
        ? await db.query(`SELECT verified FROM ops.parties WHERE id = $1 AND deleted_at IS NULL`, [current.party_id])
        : { rows: [] as { verified: boolean }[] };
      assertReady(kind === 'fee' ? 'fee' : String(current.kind), next, {
        verifiedParty: Boolean(party.rows[0]?.verified),
        reference: data.reference || String(current.reference ?? ''),
        dueOn: data.dueOn ?? (current.due_on as string | null),
        verification: data.verification,
        zeroReason: data.zeroReason,
        amount: data.amount,
        quantity: data.quantity,
        deliveredQuantity: data.deliveredQuantity,
        priorDelivered: Number(current.delivered_quantity ?? 0),
        channel: data.channel,
        recipient: data.recipient,
        message: data.message,
        requestedAt: data.requestedAt,
        providerReference: data.providerReference,
        receivedAt: data.receivedAt,
        receiver: data.receiver,
        shortCloseReason: data.shortCloseReason,
      });
      const { rows } = await db.query(
        `UPDATE ops.services SET
           status = $2, reference = COALESCE(NULLIF($3, ''), reference), due_on = COALESCE($4::date, due_on),
           verification = COALESCE(NULLIF($5, ''), verification), quantity = $6, delivered_quantity = $7,
           requested_at = COALESCE($8::timestamptz, requested_at), channel = COALESCE(NULLIF($9, ''), channel),
           recipient = COALESCE(NULLIF($10, ''), recipient), message = COALESCE(NULLIF($11, ''), message),
           provider_reference = COALESCE(NULLIF($12, ''), provider_reference),
           received_at = COALESCE($13::timestamptz, received_at), receiver = COALESCE(NULLIF($14, ''), receiver),
           short_close_reason = COALESCE(NULLIF($15, ''), short_close_reason), reason = $16, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision, amount, currency, party_id, due_on`,
        [
          id, next, data.reference, data.dueOn, data.verification, data.quantity, data.deliveredQuantity,
          data.requestedAt, data.channel, data.recipient, data.message, data.providerReference, data.receivedAt,
          data.receiver, data.shortCloseReason, reason,
        ],
      );
      if (kind === 'fee' && next === 'validated') {
        await this.ensureObligation(db, 'service', id, rows[0].party_id, Number(rows[0].amount), String(current.currency), rows[0].due_on);
      }
      await this.insertOpsRevision(db, 'service', id, rows[0].revision, actor, reason, { status: next });
      return { ...rows[0], next: nextStatuses(kind, next) };
    });
  }

  expenseDetail(req: HaveRequest, id: string) {
    return this.read(req, 'operations', async (db) => {
      const row = await this.loadExpense(db, id);
      const revisions = await this.loadOpsRevisions(db, 'expense', id);
      return { ...row, next: nextStatuses('expense', String(row.status)), revisions };
    });
  }

  createExpense(req: HaveRequest, body: ExpenseInput) {
    const data = normalizeExpense(body, true);
    const author = req.user?.sub;
    if (!author) throw new BadRequestException('No session');
    return this.read(req, 'operations', async (db) => {
      if (data.flightId) await this.assertFlight(db, data.flightId);
      if (data.partyId) await this.assertParty(db, data.partyId);
      assertExpenseReview(author, author, data.status ?? 'draft');
      const { rows } = await db.query(
        `INSERT INTO ops.expenses (
           flight_id, party_id, category, description, amount, currency, status, author_email,
           payer, reference, due_on, verification, reason, zero_reason, source_service_id
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13,$14,$15)
         RETURNING id, status, revision`,
        [
          data.flightId, data.partyId, data.category, data.description, data.amount, data.currency, data.status, author,
          data.payer, data.reference, data.dueOn, data.verification, data.reason, data.zeroReason, data.sourceServiceId,
        ],
      );
      await this.insertOpsRevision(db, 'expense', rows[0].id, 1, author, data.reason || 'create', { status: data.status });
      return rows[0];
    });
  }

  updateExpense(req: HaveRequest, id: string, body: ExpenseInput) {
    const data = normalizeExpense(body, true);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      const current = await this.loadExpense(db, id);
      if (!['draft', 'returned'].includes(String(current.status))) throw new BadRequestException('This expense cannot be edited');
      if (data.flightId) await this.assertFlight(db, data.flightId);
      if (data.partyId) await this.assertParty(db, data.partyId);
      const { rows } = await db.query(
        `UPDATE ops.expenses SET
           flight_id = $2, party_id = $3, category = $4, description = $5, amount = $6, currency = $7,
           payer = $8, reference = $9, due_on = $10::date, verification = $11, reason = $12, zero_reason = $13,
           source_service_id = $14, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [
          id, data.flightId, data.partyId, data.category, data.description, data.amount, data.currency,
          data.payer, data.reference, data.dueOn, data.verification, data.reason, data.zeroReason, data.sourceServiceId,
        ],
      );
      await this.insertOpsRevision(db, 'expense', id, rows[0].revision, actor, data.reason || 'update', { status: rows[0].status });
      return rows[0];
    });
  }

  updateExpenseStatus(req: HaveRequest, id: string, status: string) {
    return this.transitionExpense(req, id, { status, reason: 'status' });
  }

  transitionExpense(req: HaveRequest, id: string, body: ExpenseInput) {
    const actor = req.user?.sub;
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    if (!actor) throw new BadRequestException('No session');
    return this.read(req, 'operations', async (db) => {
      const current = await this.loadExpense(db, id);
      assertTransition('expense', String(current.status), next, reason);
      assertExpenseReview(String(current.author_email), actor, next);
      const party = current.party_id
        ? await db.query(`SELECT verified FROM ops.parties WHERE id = $1 AND deleted_at IS NULL`, [current.party_id])
        : { rows: [] as { verified: boolean }[] };
      assertReady('expense', next, {
        verifiedParty: Boolean(party.rows[0]?.verified),
        reference: body.reference?.trim().toUpperCase() || String(current.reference ?? ''),
        dueOn: body.dueOn ?? (current.due_on as string | null),
        verification: body.verification?.trim() || String(current.verification ?? ''),
        zeroReason: body.zeroReason?.trim() || String(current.zero_reason ?? ''),
        amount: Number(current.amount),
      });
      const { rows } = await db.query(
        `UPDATE ops.expenses SET
           status = $2,
           reference = COALESCE(NULLIF($3, ''), reference),
           due_on = COALESCE($4::date, due_on),
           verification = COALESCE(NULLIF($5, ''), verification),
           reason = $6,
           revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision, amount, currency, party_id, due_on`,
        [id, next, body.reference?.trim().toUpperCase() ?? '', body.dueOn ?? null, body.verification?.trim() ?? '', reason],
      );
      if (next === 'approved') {
        await this.ensureObligation(db, 'expense', id, rows[0].party_id, Number(rows[0].amount), String(current.currency), rows[0].due_on);
      }
      await this.insertOpsRevision(db, 'expense', id, rows[0].revision, actor, reason, { status: next });
      return { ...rows[0], next: nextStatuses('expense', next) };
    });
  }

  reviseExpense(req: HaveRequest, id: string) {
    const actor = req.user?.sub;
    if (!actor) throw new BadRequestException('No session');
    return this.read(req, 'operations', async (db) => {
      const current = await this.loadExpense(db, id);
      if (String(current.status) !== 'returned') throw new BadRequestException('Only a returned expense opens a new version');
      if (String(current.author_email).toLowerCase() !== actor.toLowerCase()) {
        throw new BadRequestException('Only the author can open the new version');
      }
      const { rows } = await db.query(
        `INSERT INTO ops.expenses (
           flight_id, party_id, category, description, amount, currency, status, author_email,
           payer, reference, due_on, verification, reason, zero_reason, source_service_id, supersedes_id
         )
         SELECT flight_id, party_id, category, description, amount, currency, 'draft', author_email,
                payer, reference, due_on, '', 'new version', zero_reason, source_service_id, id
           FROM ops.expenses WHERE id = $1
         RETURNING id, status, revision`,
        [id],
      );
      await this.insertOpsRevision(db, 'expense', rows[0].id, 1, actor, 'new version', { supersedes: id });
      return rows[0];
    });
  }

  payments(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(
      page.q,
      ['p.reference', 'p.method', 'p.status', 'p.author_email', 's.kind', 's.provider', 'e.category', 'f.code'],
      1,
    );
    return this.read(req, 'operations', async (db) => {
      return pagedSelect(db, {
        select: `p.id, p.service_id, p.expense_id, p.amount, p.currency, p.method, p.status,
                p.official_url, p.reference, p.author_email,
                s.kind AS service_kind, s.provider AS service_provider,
                e.category AS expense_category,
                f.code AS flight_code`,
        from: `ops.payments p
         LEFT JOIN ops.services s ON s.id = p.service_id AND s.deleted_at IS NULL
         LEFT JOIN ops.expenses e ON e.id = p.expense_id AND e.deleted_at IS NULL
         LEFT JOIN flights.flights f ON f.id = COALESCE(s.flight_id, e.flight_id) AND f.deleted_at IS NULL`,
        where: `p.deleted_at IS NULL AND ${search.sql}`,
        order: 'p.reference, p.method',
        params: search.params,
        page,
      });
    });
  }

  createPayment(req: HaveRequest, body: PaymentInput) {
    const data = normalizePayment(body);
    const author = req.user?.sub;
    if (!author) throw new BadRequestException('No session');
    return this.read(req, 'operations', async (db) => {
      const source = await this.loadPayable(db, data.serviceId, data.expenseId);
      assertSameCurrency(String(source.currency), data.currency);
      if (data.status === 'confirmed') {
        assertReady('payment', 'confirmed', { verification: data.verification });
        assertWithinBalance(Number(source.amount), source.paid, data.amount);
      }
      const { rows } = await db.query(
        `INSERT INTO ops.payments
           (service_id, expense_id, amount, currency, method, status, official_url, reference, author_email, verification, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, status, revision`,
        [
          data.serviceId, data.expenseId, data.amount, data.currency, data.method, data.status,
          data.officialUrl, data.reference, author, data.verification, data.reason,
        ],
      );
      await this.insertOpsRevision(db, 'payment', rows[0].id, 1, author, data.reason || 'create', { status: data.status });
      return rows[0];
    });
  }

  transitionPayment(req: HaveRequest, id: string, body: PaymentInput) {
    const actor = req.user?.sub ?? null;
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    return this.read(req, 'operations', async (db) => {
      const current = await db.query(
        `SELECT id, service_id, expense_id, amount, currency, status, verification FROM ops.payments WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Payment not found');
      assertTransition('payment', String(current.rows[0].status), next, reason);
      const verification = body.verification?.trim() || String(current.rows[0].verification ?? '');
      assertReady('payment', next, { verification });
      if (next === 'confirmed') {
        const source = await this.loadPayable(db, current.rows[0].service_id, current.rows[0].expense_id);
        assertWithinBalance(Number(source.amount), source.paid, Number(current.rows[0].amount));
      }
      const { rows } = await db.query(
        `UPDATE ops.payments SET status = $2, verification = $3, reason = $4, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, verification, reason],
      );
      await this.insertOpsRevision(db, 'payment', id, rows[0].revision, actor, reason, { status: next });
      return { ...rows[0], next: nextStatuses('payment', next) };
    });
  }

  tasks(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['t.title', 't.responsible', 't.status', 'f.code'], 1);
    return this.read(req, 'operations', async (db) => {
      return pagedSelect(db, {
        select: `t.id, t.title, t.due_on::text AS due_on, t.responsible, t.status, t.flight_id, f.code AS flight_code, t.notes`,
        from: `ops.tasks t
         LEFT JOIN flights.flights f ON f.id = t.flight_id AND f.deleted_at IS NULL`,
        where: `t.deleted_at IS NULL AND ${search.sql}`,
        order: 't.due_on NULLS LAST, t.title',
        params: search.params,
        page,
      });
    });
  }

  createTask(req: HaveRequest, body: TaskInput) {
    const data = normalizeTask(body, true);
    const email = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      if (data.flightId) await this.assertFlight(db, data.flightId);
      const { rows } = await db.query(
        `INSERT INTO ops.tasks (title, due_on, responsible, status, flight_id, notes, reason)
         VALUES ($1, $2::date, $3, $4, $5, $6, $7)
         RETURNING id, status`,
        [data.title, data.dueOn, data.responsible, data.status, data.flightId, data.notes, data.reason],
      );
      await this.insertOpsRevision(db, 'task', rows[0].id, 1, email, data.reason || 'create', { status: data.status });
      return rows[0];
    });
  }

  transitionTask(req: HaveRequest, id: string, body: TaskInput) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const email = req.user?.sub ?? null;
    return this.read(req, 'operations', async (db) => {
      const current = await db.query(`SELECT status FROM ops.tasks WHERE id = $1 AND deleted_at IS NULL`, [id]);
      if (!current.rows[0]) throw new NotFoundException('Task not found');
      assertTransition('task', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE ops.tasks SET status = $2, reason = $3 WHERE id = $1 AND deleted_at IS NULL RETURNING id, status`,
        [id, next, reason],
      );
      await this.insertOpsRevision(db, 'task', id, 1, email, reason, { status: next });
      return { ...rows[0], next: nextStatuses('task', next) };
    });
  }

  private async loadService(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT s.*, f.code AS flight_code, p.name AS party_name, p.verified AS party_verified,
              o.id AS obligation_id, o.amount AS obligation_amount
         FROM ops.services s
         LEFT JOIN flights.flights f ON f.id = s.flight_id AND f.deleted_at IS NULL
         LEFT JOIN ops.parties p ON p.id = s.party_id AND p.deleted_at IS NULL
         LEFT JOIN ops.obligations o ON o.record_kind = 'service' AND o.record_id = s.id AND o.deleted_at IS NULL
        WHERE s.id = $1 AND s.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Service not found');
    return rows[0] as Record<string, unknown>;
  }

  private async loadExpense(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT e.*, f.code AS flight_code, p.name AS party_name, p.verified AS party_verified,
              o.id AS obligation_id
         FROM ops.expenses e
         LEFT JOIN flights.flights f ON f.id = e.flight_id AND f.deleted_at IS NULL
         LEFT JOIN ops.parties p ON p.id = e.party_id AND p.deleted_at IS NULL
         LEFT JOIN ops.obligations o ON o.record_kind = 'expense' AND o.record_id = e.id AND o.deleted_at IS NULL
        WHERE e.id = $1 AND e.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Expense not found');
    return rows[0] as Record<string, unknown>;
  }

  private async loadPayable(db: PoolClient, serviceId: string | null, expenseId: string | null) {
    if (serviceId) {
      const source = await db.query(
        `SELECT amount, currency, kind, status FROM ops.services WHERE id = $1 AND deleted_at IS NULL`,
        [serviceId],
      );
      if (!source.rows[0]) throw new NotFoundException('Obligation not found');
      if (String(source.rows[0].kind) !== 'fee') throw new BadRequestException('Only a validated fee can be paid here');
      assertPayableSource('fee', String(source.rows[0].status));
      const paid = await this.confirmedPaid(db, serviceId, null);
      return { amount: Number(source.rows[0].amount), currency: String(source.rows[0].currency), paid };
    }
    const source = await db.query(
      `SELECT amount, currency, status FROM ops.expenses WHERE id = $1 AND deleted_at IS NULL`,
      [expenseId],
    );
    if (!source.rows[0]) throw new NotFoundException('Obligation not found');
    assertPayableSource('expense', String(source.rows[0].status));
    const paid = await this.confirmedPaid(db, null, expenseId);
    return { amount: Number(source.rows[0].amount), currency: String(source.rows[0].currency), paid };
  }

  private async confirmedPaid(db: PoolClient, serviceId: string | null, expenseId: string | null) {
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(amount), 0)::float AS total
         FROM ops.payments
        WHERE deleted_at IS NULL AND status = 'confirmed'
          AND ((service_id = $1 AND $1 IS NOT NULL) OR (expense_id = $2 AND $2 IS NOT NULL))`,
      [serviceId, expenseId],
    );
    return Number(rows[0]?.total ?? 0);
  }

  private async assertParty(db: PoolClient, id: string) {
    const { rows } = await db.query(`SELECT id FROM ops.parties WHERE id = $1 AND deleted_at IS NULL`, [id]);
    if (!rows[0]) throw new NotFoundException('Party not found');
  }

  private async ensureObligation(
    db: PoolClient,
    recordKind: string,
    recordId: string,
    partyId: string | null,
    amount: number,
    currency: string,
    dueOn: string | null,
  ) {
    await db.query(
      `INSERT INTO ops.obligations (record_kind, record_id, party_id, amount, currency, due_on)
       VALUES ($1, $2, $3, $4, $5, $6::date)
       ON CONFLICT (record_kind, record_id) DO UPDATE SET
         party_id = EXCLUDED.party_id,
         amount = EXCLUDED.amount,
         currency = EXCLUDED.currency,
         due_on = EXCLUDED.due_on,
         deleted_at = NULL`,
      [recordKind, recordId, partyId, amount, currency, dueOn],
    );
  }

  private async insertOpsRevision(
    db: PoolClient,
    recordKind: string,
    recordId: string,
    revision: number,
    actor: string | null,
    reason: string,
    payload: Record<string, unknown>,
  ) {
    await db.query(
      `INSERT INTO ops.revisions (record_kind, record_id, revision, actor_email, reason, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [recordKind, recordId, revision, actor, reason, JSON.stringify(payload)],
    );
  }

  private async loadOpsRevisions(db: PoolClient, recordKind: string, recordId: string) {
    const { rows } = await db.query(
      `SELECT revision, actor_email, reason, payload, created_at::text AS created_at
         FROM ops.revisions WHERE record_kind = $1 AND record_id = $2
         ORDER BY created_at DESC`,
      [recordKind, recordId],
    );
    return rows;
  }

  private async insertMaintRevision(
    db: PoolClient,
    recordKind: string,
    recordId: string,
    revision: number,
    actor: string | null,
    reason: string,
    payload: Record<string, unknown>,
  ) {
    await db.query(
      `INSERT INTO maint.revisions (record_kind, record_id, revision, actor_email, reason, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [recordKind, recordId, revision, actor, reason, JSON.stringify(payload)],
    );
  }

  private async loadMaintRevisions(db: PoolClient, recordKind: string, recordId: string) {
    const { rows } = await db.query(
      `SELECT revision, actor_email, reason, payload, created_at::text AS created_at
         FROM maint.revisions WHERE record_kind = $1 AND record_id = $2
         ORDER BY created_at DESC`,
      [recordKind, recordId],
    );
    return rows;
  }

  private maintKindWhere(req: HaveRequest, alias: string, start: number) {
    const kind = queryValue(req.query, 'kind');
    if (kind === 'aircraft' || kind === 'simulator') {
      return { sql: ` AND ${alias}.kind = $${start}`, params: [kind] as unknown[] };
    }
    return { sql: '', params: [] as unknown[] };
  }

  maintenanceOverview(req: HaveRequest) {
    return this.read(req, 'maintenance', async (db) => {
      const [inspections, findings, orders, logs, materials, releases] = await Promise.all([
        db.query(
          `SELECT
             count(*)::int AS total,
             count(*) FILTER (WHERE status = 'due')::int AS due,
             count(*) FILTER (WHERE status = 'scheduled')::int AS scheduled
           FROM maint.inspections WHERE deleted_at IS NULL`,
        ),
        db.query(
          `SELECT
             count(*)::int AS total,
             count(*) FILTER (WHERE status = 'open')::int AS open,
             count(*) FILTER (WHERE status = 'deferred')::int AS deferred
           FROM maint.discrepancies WHERE deleted_at IS NULL`,
        ),
        db.query(
          `SELECT
             count(*)::int AS total,
             count(*) FILTER (WHERE status <> 'done')::int AS open
           FROM maint.work_orders WHERE deleted_at IS NULL`,
        ),
        db.query(
          `SELECT count(*) FILTER (WHERE mx_review_status <> 'reviewed')::int AS pending
             FROM flights.logs WHERE deleted_at IS NULL`,
        ),
        db.query(
          `SELECT count(*) FILTER (WHERE status = 'requested')::int AS open
             FROM maint.material_requests WHERE deleted_at IS NULL`,
        ),
        db.query(`SELECT count(*)::int AS total FROM maint.releases WHERE deleted_at IS NULL`),
      ]);
      return {
        inspections: inspections.rows[0]?.total ?? 0,
        inspectionsDue: inspections.rows[0]?.due ?? 0,
        inspectionsScheduled: inspections.rows[0]?.scheduled ?? 0,
        discrepancies: findings.rows[0]?.total ?? 0,
        discrepanciesOpen: findings.rows[0]?.open ?? 0,
        discrepanciesDeferred: findings.rows[0]?.deferred ?? 0,
        orders: orders.rows[0]?.total ?? 0,
        ordersOpen: orders.rows[0]?.open ?? 0,
        logPending: logs.rows[0]?.pending ?? 0,
        materialOpen: materials.rows[0]?.open ?? 0,
        releases: releases.rows[0]?.total ?? 0,
      };
    });
  }

  inspections(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['a.registration', 'i.title', 'i.status'], 1);
    const kind = this.maintKindWhere(req, 'a', search.params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `i.id, i.aircraft_id, a.registration, a.kind, i.title, i.due_date::text AS due_date, i.due_hours,
                i.interval_hours, i.interval_days, i.alert_hours, i.status, i.notes,
                CASE WHEN i.due_hours IS NULL AND i.due_date IS NULL THEN 'no_estimate' ELSE 'known' END AS estimate,
                CASE WHEN i.due_hours IS NOT NULL AND a.airframe_hours IS NOT NULL
                     THEN ROUND((i.due_hours - a.airframe_hours)::numeric, 1) END AS remaining_hours,
                CASE WHEN i.due_date IS NOT NULL THEN (i.due_date - CURRENT_DATE) END AS remaining_days,
                (i.alert_hours IS NOT NULL AND i.due_hours IS NOT NULL AND a.airframe_hours IS NOT NULL
                 AND (i.due_hours - a.airframe_hours) <= i.alert_hours) AS due_soon`,
        from: `maint.inspections i
         JOIN aircraft.aircraft a ON a.id = i.aircraft_id AND a.deleted_at IS NULL`,
        where: `i.deleted_at IS NULL AND ${search.sql}${kind.sql}`,
        order: 'i.due_date NULLS LAST',
        params: [...search.params, ...kind.params],
        page,
      });
    });
  }

  inspectionDetail(req: HaveRequest, id: string) {
    return this.read(req, 'maintenance', async (db) => {
      const row = await this.loadInspection(db, id);
      return { ...row, next: nextMaintStatuses('inspection', String(row.status)), revisions: await this.loadMaintRevisions(db, 'inspection', id) };
    });
  }

  discrepancies(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['a.registration', 'd.title', 'd.status', 'd.reported_by', 'd.description'], 1);
    const params = [...search.params];
    const aircraftId = queryValue(req.query, 'aircraftId');
    let where = `d.deleted_at IS NULL AND ${search.sql}`;
    if (aircraftId) {
      params.push(aircraftId);
      where += ` AND d.aircraft_id = $${params.length}`;
    }
    const kind = this.maintKindWhere(req, 'a', params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `d.id, d.aircraft_id, d.flight_id, a.registration, a.kind, d.title, d.description, d.corrective_action,
                d.status, d.reported_by, d.severity, d.location, d.flight_reference, d.defer_reference, d.defer_category`,
        from: `maint.discrepancies d
         JOIN aircraft.aircraft a ON a.id = d.aircraft_id AND a.deleted_at IS NULL`,
        where: `${where}${kind.sql}`,
        order: 'd.title',
        params: [...params, ...kind.params],
        page,
      });
    });
  }

  discrepancyDetail(req: HaveRequest, id: string) {
    return this.read(req, 'maintenance', async (db) => {
      const row = await this.loadDiscrepancy(db, id);
      const events = await db.query(
        `SELECT id, kind, note, evidence, actor, created_at::text AS created_at
           FROM maint.discrepancy_events WHERE discrepancy_id = $1 ORDER BY created_at`,
        [id],
      );
      return {
        ...row,
        events: events.rows,
        next: nextMaintStatuses('discrepancy', String(row.status)),
        revisions: await this.loadMaintRevisions(db, 'discrepancy', id),
      };
    });
  }

  workOrders(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['a.registration', 'w.title', 'w.status', 'w.assigned_to', 'w.evidence'], 1);
    const kind = this.maintKindWhere(req, 'a', search.params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `w.id, w.aircraft_id, w.discrepancy_id, a.registration, a.kind, w.title, w.status, w.assigned_to,
                w.evidence, w.notes, w.blocked, w.block_reason`,
        from: `maint.work_orders w
         JOIN aircraft.aircraft a ON a.id = w.aircraft_id AND a.deleted_at IS NULL`,
        where: `w.deleted_at IS NULL AND ${search.sql}${kind.sql}`,
        order: 'w.title',
        params: [...search.params, ...kind.params],
        page,
      });
    });
  }

  workOrderDetail(req: HaveRequest, id: string) {
    return this.read(req, 'maintenance', async (db) => {
      const row = await this.loadWorkOrder(db, id);
      const steps = await db.query(
        `SELECT id, title, status, evidence, signed_by, sort_order, created_at::text AS created_at
           FROM maint.work_order_steps WHERE work_order_id = $1 AND deleted_at IS NULL ORDER BY sort_order, created_at`,
        [id],
      );
      return {
        ...row,
        steps: steps.rows,
        next: nextMaintStatuses('order', String(row.status)),
        revisions: await this.loadMaintRevisions(db, 'order', id),
      };
    });
  }

  createInspection(req: HaveRequest, body: InspectionInput) {
    const data = normalizeInspection(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      await this.assertAircraft(db, data.aircraftId as string);
      const { rows } = await db.query(
        `INSERT INTO maint.inspections
           (aircraft_id, title, due_date, due_hours, interval_hours, interval_days, alert_hours, notes, status, reason)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, revision`,
        [
          data.aircraftId,
          data.title,
          data.dueDate ?? null,
          data.dueHours ?? null,
          data.intervalHours ?? null,
          data.intervalDays ?? null,
          data.alertHours ?? null,
          data.notes,
          data.status,
          data.reason || 'create',
        ],
      );
      await this.insertMaintRevision(db, 'inspection', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  updateInspection(req: HaveRequest, id: string, body: InspectionInput) {
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadInspection(db, id);
      if (String(current.status) === 'completed') throw new BadRequestException('A completed inspection cannot be edited');
      const data = normalizeInspection(
        {
          aircraftId: String(current.aircraft_id),
          title: body.title ?? String(current.title),
          dueDate: body.dueDate !== undefined ? body.dueDate : (current.due_date as string | null),
          dueHours: body.dueHours !== undefined ? body.dueHours : numberOrNull(current.due_hours),
          intervalHours: body.intervalHours !== undefined ? body.intervalHours : numberOrNull(current.interval_hours),
          intervalDays: body.intervalDays !== undefined ? body.intervalDays : numberOrNull(current.interval_days),
          alertHours: body.alertHours !== undefined ? body.alertHours : numberOrNull(current.alert_hours),
          notes: body.notes ?? String(current.notes ?? ''),
          status: String(current.status),
          reason: body.reason || 'update',
        },
        true,
      );
      const { rows } = await db.query(
        `UPDATE maint.inspections SET
           title = $2, due_date = $3::date, due_hours = $4, interval_hours = $5, interval_days = $6,
           alert_hours = $7, notes = $8, reason = $9, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, revision`,
        [
          id,
          data.title,
          data.dueDate ?? null,
          data.dueHours ?? null,
          data.intervalHours ?? null,
          data.intervalDays ?? null,
          data.alertHours ?? null,
          data.notes,
          data.reason,
        ],
      );
      await this.insertMaintRevision(db, 'inspection', id, rows[0].revision, actor, data.reason, { title: data.title });
      return rows[0];
    });
  }

  transitionInspection(req: HaveRequest, id: string, body: InspectionInput) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadInspection(db, id);
      assertMaintTransition('inspection', String(current.status), next, reason);
      const { rows } = await db.query(
        `UPDATE maint.inspections SET
           status = $2, reason = $3, revision = revision + 1,
           completed_at = CASE WHEN $2 = 'completed' THEN COALESCE(completed_at, now()) ELSE completed_at END,
           completed_by = CASE WHEN $2 = 'completed' THEN COALESCE(completed_by, $4) ELSE completed_by END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason, actor],
      );
      await this.insertMaintRevision(db, 'inspection', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  createDiscrepancy(req: HaveRequest, body: DiscrepancyInput) {
    const data = normalizeDiscrepancy(body);
    const reportedBy = req.user?.sub;
    if (!reportedBy) throw new BadRequestException('No session');
    return this.read(req, 'maintenance', async (db) => {
      await this.assertAircraft(db, data.aircraftId as string);
      await this.assertFlightOnAircraft(db, data.flightId, data.aircraftId as string);
      const { rows } = await db.query(
        `INSERT INTO maint.discrepancies
           (aircraft_id, flight_id, title, description, corrective_action, status, reported_by, severity, location,
            flight_reference, defer_reference, defer_category, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id, revision`,
        [
          data.aircraftId,
          data.flightId,
          data.title,
          data.description,
          data.correctiveAction,
          data.status,
          reportedBy,
          data.severity,
          data.location,
          data.flightReference,
          data.deferReference,
          data.deferCategory,
          data.reason || 'create',
        ],
      );
      await this.insertMaintRevision(db, 'discrepancy', rows[0].id, rows[0].revision, reportedBy, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  updateDiscrepancy(req: HaveRequest, id: string, body: DiscrepancyInput) {
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadDiscrepancy(db, id);
      assertOriginalNarrative(String(current.description ?? ''), body.description);
      const data = normalizeDiscrepancy(
        {
          aircraftId: String(current.aircraft_id),
          flightId: body.flightId !== undefined ? body.flightId : (current.flight_id as string | null),
          title: body.title ?? String(current.title),
          description: String(current.description),
          correctiveAction: body.correctiveAction ?? String(current.corrective_action ?? ''),
          status: String(current.status),
          severity: body.severity ?? String(current.severity ?? 'observation'),
          location: body.location !== undefined ? body.location : (current.location as string | null),
          flightReference: body.flightReference !== undefined ? body.flightReference : (current.flight_reference as string | null),
          deferReference: body.deferReference ?? String(current.defer_reference ?? ''),
          deferCategory: body.deferCategory ?? String(current.defer_category ?? ''),
          reason: body.reason || 'update',
        },
        true,
      );
      await this.assertFlightOnAircraft(db, data.flightId, String(current.aircraft_id));
      const { rows } = await db.query(
        `UPDATE maint.discrepancies SET
           title = $2, corrective_action = $3, severity = $4, location = $5, flight_id = $6, flight_reference = $7,
           defer_reference = $8, defer_category = $9, reason = $10, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, revision`,
        [
          id,
          data.title,
          data.correctiveAction,
          data.severity,
          data.location,
          data.flightId,
          data.flightReference,
          data.deferReference,
          data.deferCategory,
          data.reason,
        ],
      );
      await this.insertMaintRevision(db, 'discrepancy', id, rows[0].revision, actor, data.reason, { title: data.title });
      return rows[0];
    });
  }

  transitionDiscrepancy(req: HaveRequest, id: string, body: DiscrepancyInput) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadDiscrepancy(db, id);
      assertMaintTransition('discrepancy', String(current.status), next, reason);
      const { deferReference, deferCategory } = deferFieldsOnTransition(next, body, current);
      const { rows } = await db.query(
        `UPDATE maint.discrepancies SET
           status = $2, defer_reference = $3, defer_category = $4, reason = $5, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, deferReference, deferCategory, reason],
      );
      await this.insertMaintRevision(db, 'discrepancy', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  addDiscrepancyEvent(req: HaveRequest, id: string, body: DiscrepancyEventInput) {
    const data = normalizeDiscrepancyEvent(body);
    const actor = req.user?.sub;
    if (!actor) throw new BadRequestException('No session');
    return this.read(req, 'maintenance', async (db) => {
      await this.loadDiscrepancy(db, id);
      const { rows } = await db.query(
        `INSERT INTO maint.discrepancy_events (discrepancy_id, kind, note, evidence, actor)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, kind, created_at::text AS created_at`,
        [id, data.kind, data.note, data.evidence, actor],
      );
      await this.insertMaintRevision(db, 'discrepancy', id, 0, actor, data.kind, { event: data.kind });
      return rows[0];
    });
  }

  createWorkOrder(req: HaveRequest, body: WorkOrderInput) {
    const data = normalizeWorkOrder(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      await this.assertAircraft(db, data.aircraftId as string);
      await this.assertDiscrepancyOnAircraft(db, data.discrepancyId, data.aircraftId as string);
      const { rows } = await db.query(
        `INSERT INTO maint.work_orders
           (aircraft_id, discrepancy_id, title, status, assigned_to, evidence, notes, blocked, block_reason, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, revision`,
        [
          data.aircraftId,
          data.discrepancyId,
          data.title,
          data.status,
          data.assignedTo,
          data.evidence,
          data.notes,
          data.blocked,
          data.blockReason,
          data.reason || 'create',
        ],
      );
      await this.insertMaintRevision(db, 'order', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  updateWorkOrder(req: HaveRequest, id: string, body: WorkOrderInput) {
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadWorkOrder(db, id);
      if (String(current.status) === 'done') throw new BadRequestException('A closed work order cannot be edited');
      const data = normalizeWorkOrder(
        {
          aircraftId: String(current.aircraft_id),
          discrepancyId: body.discrepancyId !== undefined ? body.discrepancyId : (current.discrepancy_id as string | null),
          title: body.title ?? String(current.title),
          assignedTo: body.assignedTo ?? String(current.assigned_to),
          status: String(current.status),
          evidence: body.evidence ?? String(current.evidence ?? ''),
          notes: body.notes ?? String(current.notes ?? ''),
          blocked: body.blocked ?? Boolean(current.blocked),
          blockReason: body.blockReason ?? String(current.block_reason ?? ''),
          reason: body.reason || 'update',
        },
        true,
      );
      await this.assertDiscrepancyOnAircraft(db, data.discrepancyId, String(current.aircraft_id));
      const { rows } = await db.query(
        `UPDATE maint.work_orders SET
           title = $2, assigned_to = $3, evidence = $4, notes = $5, blocked = $6, block_reason = $7,
           discrepancy_id = $8, reason = $9, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, revision`,
        [id, data.title, data.assignedTo, data.evidence, data.notes, data.blocked, data.blockReason, data.discrepancyId, data.reason],
      );
      await this.insertMaintRevision(db, 'order', id, rows[0].revision, actor, data.reason, { title: data.title });
      return rows[0];
    });
  }

  transitionWorkOrder(req: HaveRequest, id: string, body: WorkOrderInput) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadWorkOrder(db, id);
      assertMaintTransition('order', String(current.status), next, reason);
      const evidence = body.evidence?.trim() || String(current.evidence ?? '');
      if (next === 'done' && !evidence) throw new BadRequestException('Evidence is required to close the work order');
      if (next === 'done') {
        const open = await db.query(
          `SELECT count(*)::int AS n FROM maint.work_order_steps
            WHERE work_order_id = $1 AND deleted_at IS NULL AND status <> 'done'`,
          [id],
        );
        if ((open.rows[0]?.n ?? 0) > 0) throw new BadRequestException('Open steps must be closed before the work order is done');
      }
      const { rows } = await db.query(
        `UPDATE maint.work_orders SET
           status = $2, evidence = $3, reason = $4, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, evidence, reason],
      );
      await this.insertMaintRevision(db, 'order', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  addWorkOrderStep(req: HaveRequest, id: string, body: WorkOrderStepInput) {
    const data = normalizeWorkOrderStep(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await this.loadWorkOrder(db, id);
      if (String(current.status) === 'done') throw new BadRequestException('A closed work order cannot take new steps');
      const { rows } = await db.query(
        `INSERT INTO maint.work_order_steps (work_order_id, title, status, evidence, signed_by, sort_order)
         VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM maint.work_order_steps WHERE work_order_id = $1))
         RETURNING id, title, status`,
        [id, data.title, data.status, data.evidence, data.signedBy],
      );
      await this.insertMaintRevision(db, 'order', id, Number(current.revision ?? 1), actor, 'step', { step: rows[0].id });
      return rows[0];
    });
  }

  transitionWorkOrderStep(req: HaveRequest, id: string, stepId: string, body: WorkOrderStepInput) {
    const data = normalizeWorkOrderStep({ ...body, title: body.title || 'step' }, false);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      await this.loadWorkOrder(db, id);
      const next = data.status || 'done';
      if (next !== 'done') throw new BadRequestException('That status change is not allowed');
      const closed = normalizeWorkOrderStep({ title: 'step', status: 'done', evidence: data.evidence, signedBy: data.signedBy });
      const { rows } = await db.query(
        `UPDATE maint.work_order_steps SET status = 'done', evidence = $3, signed_by = $4
         WHERE id = $2 AND work_order_id = $1 AND deleted_at IS NULL
         RETURNING id, status`,
        [id, stepId, closed.evidence, closed.signedBy],
      );
      if (!rows[0]) throw new NotFoundException('Work order step not found');
      await this.insertMaintRevision(db, 'order', id, 0, actor, 'step-done', { step: stepId });
      return rows[0];
    });
  }

  private async assertAircraft(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT id FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Aircraft not found');
  }

  private async assertFlightOnAircraft(db: PoolClient, flightId: string | null | undefined, aircraftId: string) {
    if (!flightId) return;
    const flight = await db.query(
      `SELECT aircraft_id FROM flights.flights WHERE id = $1 AND deleted_at IS NULL`,
      [flightId],
    );
    if (!flight.rows[0] || flight.rows[0].aircraft_id !== aircraftId) {
      throw new BadRequestException('Flight does not belong to this aircraft');
    }
  }

  private async assertDiscrepancyOnAircraft(db: PoolClient, discrepancyId: string | null | undefined, aircraftId: string) {
    if (!discrepancyId) return;
    const finding = await db.query(
      `SELECT aircraft_id FROM maint.discrepancies WHERE id = $1 AND deleted_at IS NULL`,
      [discrepancyId],
    );
    if (!finding.rows[0] || finding.rows[0].aircraft_id !== aircraftId) {
      throw new BadRequestException('Discrepancy does not belong to this aircraft');
    }
  }

  private async loadInspection(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT i.*, a.registration, a.kind, a.airframe_hours,
              i.due_date::text AS due_date
         FROM maint.inspections i
         JOIN aircraft.aircraft a ON a.id = i.aircraft_id AND a.deleted_at IS NULL
        WHERE i.id = $1 AND i.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Inspection not found');
    return rows[0];
  }

  private async loadDiscrepancy(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT d.*, a.registration, a.kind
         FROM maint.discrepancies d
         JOIN aircraft.aircraft a ON a.id = d.aircraft_id AND a.deleted_at IS NULL
        WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Discrepancy not found');
    return rows[0];
  }

  private async loadWorkOrder(db: PoolClient, id: string) {
    const { rows } = await db.query(
      `SELECT w.*, a.registration, a.kind
         FROM maint.work_orders w
         JOIN aircraft.aircraft a ON a.id = w.aircraft_id AND a.deleted_at IS NULL
        WHERE w.id = $1 AND w.deleted_at IS NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Work order not found');
    return rows[0];
  }

  logReview(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['f.code', 'a.registration', 'l.pilot_name', 'l.review_status', 'l.mx_review_status', 'l.notes'], 1);
    const kind = this.maintKindWhere(req, 'a', search.params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `l.id, l.flight_id, f.code, a.registration, a.kind, l.pilot_name, l.flight_minutes, l.cycles,
                l.review_status, l.mx_review_status, l.mx_review_note, l.notes`,
        from: `flights.logs l
         JOIN flights.flights f ON f.id = l.flight_id AND f.deleted_at IS NULL
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL`,
        where: `l.deleted_at IS NULL AND ${search.sql}${kind.sql}`,
        order: 'f.flight_date',
        params: [...search.params, ...kind.params],
        page,
      });
    });
  }

  transitionLogReview(req: HaveRequest, id: string, body: LogReviewInput) {
    const data = normalizeLogReview(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await db.query(
        `SELECT id, mx_review_status, flight_minutes, cycles FROM flights.logs WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Log not found');
      assertMaintTransition('log', String(current.rows[0].mx_review_status), data.status, data.reason);
      const { rows } = await db.query(
        `UPDATE flights.logs SET
           mx_review_status = $2,
           mx_review_note = $3,
           mx_reviewed_by = $4,
           mx_reviewed_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, mx_review_status, flight_minutes, cycles`,
        [id, data.status, data.reason, actor],
      );
      if (Number(rows[0].flight_minutes) !== Number(current.rows[0].flight_minutes) || Number(rows[0].cycles) !== Number(current.rows[0].cycles)) {
        throw new BadRequestException('Log review cannot change hours or cycles');
      }
      await this.insertMaintRevision(db, 'log', id, 0, actor, data.reason, { status: data.status });
      return { id: rows[0].id, status: rows[0].mx_review_status };
    });
  }

  components(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['a.registration', 'e.title', 'e.part_number', 'e.serial', 'e.condition'], 1);
    const kind = this.maintKindWhere(req, 'a', search.params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `e.id, e.aircraft_id, a.registration, a.kind AS asset_kind, e.kind, e.title, e.part_number, e.serial,
                e.quantity, e.unit, e.location, e.condition, e.installed_on::text AS installed_on,
                e.removed_on::text AS removed_on, e.expires_on::text AS expires_on, e.inspection_on::text AS inspection_on,
                e.service_on::text AS service_on, e.test_on::text AS test_on, e.replacement_on::text AS replacement_on,
                e.limit_minutes, e.limit_cycles, e.control_reference, e.source,
                (SELECT min(d) FROM unnest(ARRAY[e.expires_on, e.inspection_on, e.service_on, e.test_on, e.replacement_on]) AS d)::text AS next_control`,
        from: `aircraft.equipment e
         JOIN aircraft.aircraft a ON a.id = e.aircraft_id AND a.deleted_at IS NULL`,
        where: `e.deleted_at IS NULL AND ${search.sql}${kind.sql}`,
        order: 'a.registration, e.title',
        params: [...search.params, ...kind.params],
        page,
      });
    });
  }

  moveComponent(req: HaveRequest, id: string, body: ComponentMoveInput) {
    const data = normalizeComponentMove(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await db.query(
        `SELECT id, aircraft_id, installed_on::text AS installed_on, condition
           FROM aircraft.equipment WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Component not found');
      if (data.action === 'remove' && current.rows[0].installed_on && data.date < String(current.rows[0].installed_on)) {
        throw new BadRequestException('removedOn cannot precede installedOn');
      }
      const { rows } = await db.query(
        data.action === 'install'
          ? `UPDATE aircraft.equipment SET installed_on = $2::date, removed_on = NULL, notes = COALESCE(NULLIF($3, ''), notes)
             WHERE id = $1 AND deleted_at IS NULL RETURNING id, installed_on::text AS installed_on, condition`
          : `UPDATE aircraft.equipment SET removed_on = $2::date, condition = 'removed', notes = COALESCE(NULLIF($3, ''), notes)
             WHERE id = $1 AND deleted_at IS NULL RETURNING id, removed_on::text AS removed_on, condition`,
        [id, data.date, data.notes],
      );
      await this.insertMaintRevision(db, 'component', id, 0, actor, data.action, { date: data.date, source: data.source });
      return rows[0];
    });
  }

  materialRequests(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['a.registration', 'm.title', 'm.status', 'm.requested_by'], 1);
    const kind = this.maintKindWhere(req, 'a', search.params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `m.id, m.aircraft_id, a.registration, a.kind, m.equipment_id, m.work_order_id, m.title, m.quantity, m.unit,
                m.notes, m.status, m.requested_by`,
        from: `maint.material_requests m
         JOIN aircraft.aircraft a ON a.id = m.aircraft_id AND a.deleted_at IS NULL`,
        where: `m.deleted_at IS NULL AND ${search.sql}${kind.sql}`,
        order: 'm.created_at DESC',
        params: [...search.params, ...kind.params],
        page,
      });
    });
  }

  createMaterialRequest(req: HaveRequest, body: MaterialRequestInput) {
    const data = normalizeMaterialRequest(body);
    const actor = req.user?.sub;
    if (!actor) throw new BadRequestException('No session');
    return this.read(req, 'maintenance', async (db) => {
      await this.assertAircraft(db, data.aircraftId);
      if (data.equipmentId) {
        const eq = await db.query(
          `SELECT aircraft_id FROM aircraft.equipment WHERE id = $1 AND deleted_at IS NULL`,
          [data.equipmentId],
        );
        if (!eq.rows[0] || eq.rows[0].aircraft_id !== data.aircraftId) {
          throw new BadRequestException('Component does not belong to this aircraft');
        }
      }
      if (data.workOrderId) {
        const order = await db.query(
          `SELECT aircraft_id FROM maint.work_orders WHERE id = $1 AND deleted_at IS NULL`,
          [data.workOrderId],
        );
        if (!order.rows[0] || order.rows[0].aircraft_id !== data.aircraftId) {
          throw new BadRequestException('Work order does not belong to this aircraft');
        }
      }
      const { rows } = await db.query(
        `INSERT INTO maint.material_requests
           (aircraft_id, equipment_id, work_order_id, title, quantity, unit, notes, status, requested_by, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, revision`,
        [
          data.aircraftId,
          data.equipmentId,
          data.workOrderId,
          data.title,
          data.quantity,
          data.unit,
          data.notes,
          data.status,
          actor,
          data.reason || 'create',
        ],
      );
      await this.insertMaintRevision(db, 'material', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionMaterialRequest(req: HaveRequest, id: string, body: MaterialRequestInput) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'maintenance', async (db) => {
      const current = await db.query(
        `SELECT id, status, revision FROM maint.material_requests WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Material request not found');
      assertMaintTransition('material', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE maint.material_requests SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertMaintRevision(db, 'material', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  releases(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['a.registration', 'r.statement', 'r.released_by', 'r.evidence'], 1);
    const kind = this.maintKindWhere(req, 'a', search.params.length + 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `r.id, r.aircraft_id, a.registration, a.kind, a.technical_status, r.discrepancy_id, r.work_order_id,
                r.statement, r.evidence, r.released_by, r.created_at::text AS created_at`,
        from: `maint.releases r
         JOIN aircraft.aircraft a ON a.id = r.aircraft_id AND a.deleted_at IS NULL`,
        where: `r.deleted_at IS NULL AND ${search.sql}${kind.sql}`,
        order: 'r.created_at DESC',
        params: [...search.params, ...kind.params],
        page,
      });
    });
  }

  createRelease(req: HaveRequest, body: ReleaseInput) {
    const data = normalizeRelease(body);
    const actor = req.user?.sub;
    if (!actor) throw new BadRequestException('No session');
    return this.read(req, 'maintenance', async (db) => {
      const aircraft = await db.query(
        `SELECT id, technical_status FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`,
        [data.aircraftId],
      );
      if (!aircraft.rows[0]) throw new NotFoundException('Aircraft not found');
      await this.assertDiscrepancyOnAircraft(db, data.discrepancyId, data.aircraftId);
      if (data.workOrderId) {
        const order = await db.query(
          `SELECT aircraft_id FROM maint.work_orders WHERE id = $1 AND deleted_at IS NULL`,
          [data.workOrderId],
        );
        if (!order.rows[0] || order.rows[0].aircraft_id !== data.aircraftId) {
          throw new BadRequestException('Work order does not belong to this aircraft');
        }
      }
      const previousStatus = String(aircraft.rows[0].technical_status);
      const { rows } = await db.query(
        `INSERT INTO maint.releases (aircraft_id, discrepancy_id, work_order_id, statement, evidence, released_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, aircraft_id, created_at::text AS created_at`,
        [data.aircraftId, data.discrepancyId, data.workOrderId, data.statement, data.evidence, actor],
      );
      const after = await db.query(
        `SELECT technical_status FROM aircraft.aircraft WHERE id = $1 AND deleted_at IS NULL`,
        [data.aircraftId],
      );
      if (String(after.rows[0]?.technical_status) !== previousStatus) {
        throw new BadRequestException('A release must not change the declared technical status');
      }
      await this.insertMaintRevision(db, 'release', rows[0].id, 1, actor, 'release', { statement: data.statement });
      return rows[0];
    });
  }

  maintenanceHistory(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['r.record_kind', 'r.reason', 'r.actor_email'], 1);
    return this.read(req, 'maintenance', async (db) => {
      return pagedSelect(db, {
        select: `r.id, r.record_kind, r.record_id, r.revision, r.actor_email, r.reason, r.created_at::text AS created_at`,
        from: 'maint.revisions r',
        where: search.sql,
        order: 'r.created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  private assertSmsReserved(req: HaveRequest) {
    if (!smsInboxRowsAllowed(profilesOf(req))) throw new ForbiddenException('SMS file is reserved');
  }

  private async insertSmsRevision(
    db: PoolClient,
    recordKind: string,
    recordId: string,
    revision: number,
    actor: string | null,
    reason: string,
    payload: Record<string, unknown>,
  ) {
    await db.query(
      `INSERT INTO sms.revisions (record_kind, record_id, revision, actor_email, reason, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [recordKind, recordId, revision, actor, reason, JSON.stringify(payload)],
    );
  }

  private async loadSmsRevisions(db: PoolClient, recordKind: string, recordId: string) {
    const { rows } = await db.query(
      `SELECT revision, actor_email, reason, payload, created_at::text AS created_at
         FROM sms.revisions WHERE record_kind = $1 AND record_id = $2
         ORDER BY created_at DESC`,
      [recordKind, recordId],
    );
    return rows;
  }

  smsOverview(req: HaveRequest) {
    return this.read(req, 'sms', async (db) => {
      if (!smsInboxRowsAllowed(profilesOf(req))) return { reserved: true };
      const [reports, risks, actions, documents, indicators, training] = await Promise.all([
        db.query(
          `SELECT count(*)::int AS total,
                  count(*) FILTER (WHERE status = 'open')::int AS open,
                  count(*) FILTER (WHERE status = 'in_review')::int AS in_review
             FROM sms.reports WHERE deleted_at IS NULL`,
        ),
        db.query(`SELECT count(*) FILTER (WHERE status <> 'draft')::int AS open FROM sms.risks WHERE deleted_at IS NULL`),
        db.query(
          `SELECT count(*) FILTER (WHERE status NOT IN ('closed'))::int AS open
             FROM sms.actions WHERE deleted_at IS NULL`,
        ),
        db.query(
          `SELECT count(*) FILTER (WHERE status <> 'approved')::int AS pending
             FROM sms.documents WHERE deleted_at IS NULL`,
        ),
        db.query(`SELECT count(*)::int AS total FROM sms.indicators WHERE deleted_at IS NULL`),
        db.query(
          `SELECT count(*) FILTER (WHERE status <> 'pending_verification')::int AS open
             FROM sms.training_needs WHERE deleted_at IS NULL`,
        ),
      ]);
      return {
        reserved: false,
        reports: reports.rows[0]?.total ?? 0,
        reportsOpen: reports.rows[0]?.open ?? 0,
        reportsReview: reports.rows[0]?.in_review ?? 0,
        risksOpen: risks.rows[0]?.open ?? 0,
        actionsOpen: actions.rows[0]?.open ?? 0,
        documentsPending: documents.rows[0]?.pending ?? 0,
        indicators: indicators.rows[0]?.total ?? 0,
        trainingOpen: training.rows[0]?.open ?? 0,
      };
    });
  }

  smsReports(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, SMS_REPORT_SEARCH, 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `id, title, narrative, anonymous,
                CASE WHEN anonymous THEN NULL ELSE reporter_email END AS reporter_email,
                severity, status, authorized_extract, created_at::text AS created_at`,
        from: 'sms.reports',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  smsReportDetail(req: HaveRequest, id: string) {
    this.assertSmsReserved(req);
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        `SELECT id, title, narrative, anonymous,
                CASE WHEN anonymous THEN NULL ELSE reporter_email END AS reporter_email,
                severity, status, authorized_extract, created_at::text AS created_at, revision
           FROM sms.reports WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!rows[0]) throw new NotFoundException('Report not found');
      const assessments = await db.query(
        `SELECT id, title, note, status, created_at::text AS created_at
           FROM sms.assessments WHERE report_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
        [id],
      );
      return {
        ...rows[0],
        assessments: assessments.rows,
        next: nextSmsStatuses('report', String(rows[0].status)),
        revisions: await this.loadSmsRevisions(db, 'report', id),
      };
    });
  }

  async createSmsReport(req: HaveRequest, body: SmsReportInput) {
    const data = normalizeSmsReport(body);
    const actor = reporterEmail(data.anonymous, req.user?.sub);
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        `INSERT INTO sms.reports (title, narrative, anonymous, reporter_email, severity, reason)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, title, status, revision`,
        [data.title, data.narrative, data.anonymous, actor, data.severity, 'create'],
      );
      await this.insertSmsRevision(db, 'report', rows[0].id, rows[0].revision, actor, 'create', {
        anonymous: data.anonymous,
        severity: data.severity,
      });
      return { id: rows[0].id, title: rows[0].title, status: rows[0].status };
    });
  }

  transitionSmsReport(req: HaveRequest, id: string, body: SmsStatusInput) {
    this.assertSmsReserved(req);
    const next = normalizeSmsStatus(body.status);
    const reason = body.reason?.trim() || 'status';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(
        `SELECT id, status, narrative, revision FROM sms.reports WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Report not found');
      assertSmsNarrativeLocked(String(current.rows[0].narrative), undefined);
      assertSmsTransition('report', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE sms.reports SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertSmsRevision(db, 'report', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  updateSmsStatus(req: HaveRequest, id: string, status: string) {
    return this.transitionSmsReport(req, id, { status, reason: 'status' });
  }

  updateSmsExtract(req: HaveRequest, id: string, body: SmsExtractInput) {
    this.assertSmsReserved(req);
    const data = normalizeExtract(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        `UPDATE sms.reports SET authorized_extract = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, revision`,
        [id, data.extract, data.reason || 'extract'],
      );
      if (!rows[0]) throw new NotFoundException('Report not found');
      await this.insertSmsRevision(db, 'report', id, rows[0].revision, actor, data.reason || 'extract', { extract: true });
      return rows[0];
    });
  }

  smsAssessments(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, ['a.title', 'a.status', 'r.title'], 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `a.id, a.report_id, a.title, a.note, a.status, r.title AS report_title`,
        from: `sms.assessments a JOIN sms.reports r ON r.id = a.report_id AND r.deleted_at IS NULL`,
        where: `a.deleted_at IS NULL AND ${search.sql}`,
        order: 'a.created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  createSmsAssessment(req: HaveRequest, body: SmsAssessmentInput) {
    this.assertSmsReserved(req);
    const data = normalizeAssessment(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      await this.assertSmsReport(db, data.reportId);
      const { rows } = await db.query(
        `INSERT INTO sms.assessments (report_id, title, note, status, reason)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, revision`,
        [data.reportId, data.title, data.note, data.status, data.reason || 'create'],
      );
      await this.insertSmsRevision(db, 'assessment', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionSmsAssessment(req: HaveRequest, id: string, body: SmsAssessmentInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(
        `SELECT id, status, revision FROM sms.assessments WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Assessment not found');
      assertSmsTransition('assessment', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE sms.assessments SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertSmsRevision(db, 'assessment', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  smsRisks(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, ['title', 'hazard', 'status', 'severity'], 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `id, report_id, title, hazard, consequence, likelihood, severity, status, notes`,
        from: 'sms.risks',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  createSmsRisk(req: HaveRequest, body: SmsRiskInput) {
    this.assertSmsReserved(req);
    const data = normalizeRisk(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      if (data.reportId) await this.assertSmsReport(db, data.reportId);
      const { rows } = await db.query(
        `INSERT INTO sms.risks (report_id, title, hazard, consequence, likelihood, severity, status, notes, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, revision`,
        [
          data.reportId,
          data.title,
          data.hazard,
          data.consequence,
          data.likelihood,
          data.severity,
          data.status,
          data.notes,
          data.reason || 'create',
        ],
      );
      await this.insertSmsRevision(db, 'risk', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionSmsRisk(req: HaveRequest, id: string, body: SmsRiskInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(`SELECT id, status, revision FROM sms.risks WHERE id = $1 AND deleted_at IS NULL`, [id]);
      if (!current.rows[0]) throw new NotFoundException('Risk not found');
      assertSmsTransition('risk', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE sms.risks SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertSmsRevision(db, 'risk', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  smsActions(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, ['title', 'assigned_to', 'status'], 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `id, risk_id, report_id, title, assigned_to, due_on::text AS due_on, status, verification, notes`,
        from: 'sms.actions',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  createSmsAction(req: HaveRequest, body: SmsActionInput) {
    this.assertSmsReserved(req);
    const data = normalizeAction(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      if (data.reportId) await this.assertSmsReport(db, data.reportId);
      if (data.riskId) await this.assertSmsRisk(db, data.riskId);
      const { rows } = await db.query(
        `INSERT INTO sms.actions (risk_id, report_id, title, assigned_to, due_on, status, verification, notes, reason)
         VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9)
         RETURNING id, revision`,
        [
          data.riskId,
          data.reportId,
          data.title,
          data.assignedTo,
          data.dueOn,
          data.status,
          data.verification,
          data.notes,
          data.reason || 'create',
        ],
      );
      await this.insertSmsRevision(db, 'action', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionSmsAction(req: HaveRequest, id: string, body: SmsActionInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(
        `SELECT id, status, verification, revision FROM sms.actions WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Action not found');
      assertSmsTransition('action', String(current.rows[0].status), next, reason);
      const verification = body.verification?.trim() || String(current.rows[0].verification ?? '');
      if (next === 'closed' && !verification) {
        throw new BadRequestException('Effectiveness verification is required to close the action');
      }
      const { rows } = await db.query(
        `UPDATE sms.actions SET status = $2, verification = $3, reason = $4, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, verification, reason],
      );
      await this.insertSmsRevision(db, 'action', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  smsDocuments(req: HaveRequest) {
    const page = this.page(req);
    const reserved = smsInboxRowsAllowed(profilesOf(req));
    const search = searchClause(page.q, ['title', 'status'], 1);
    const visibility = reserved ? '' : ` AND status = 'approved' AND deidentified IS TRUE`;
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: reserved
          ? `id, title, body, version, status, deidentified, source_report_id, created_at::text AS created_at`
          : `id, title, body, version, status, deidentified, created_at::text AS created_at`,
        from: 'sms.documents',
        where: `deleted_at IS NULL AND ${search.sql}${visibility}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  smsDocumentDetail(req: HaveRequest, id: string) {
    const reserved = smsInboxRowsAllowed(profilesOf(req));
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        reserved
          ? `SELECT id, title, body, version, status, deidentified, source_report_id, created_at::text AS created_at, revision
               FROM sms.documents WHERE id = $1 AND deleted_at IS NULL`
          : `SELECT id, title, body, version, status, deidentified, created_at::text AS created_at
               FROM sms.documents
              WHERE id = $1 AND deleted_at IS NULL AND status = 'approved' AND deidentified IS TRUE`,
        [id],
      );
      if (!rows[0]) throw new NotFoundException('Document not found');
      const reads = await db.query(
        `SELECT reader_email, read_at::text AS read_at FROM sms.document_reads WHERE document_id = $1 ORDER BY read_at DESC`,
        [id],
      );
      return {
        ...rows[0],
        reads: reads.rows,
        next: reserved ? nextSmsStatuses('document', String(rows[0].status)) : [],
        revisions: reserved ? await this.loadSmsRevisions(db, 'document', id) : [],
      };
    });
  }

  createSmsDocument(req: HaveRequest, body: SmsDocumentInput) {
    this.assertSmsReserved(req);
    const data = normalizeDocument(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      if (data.sourceReportId) await this.assertSmsReport(db, data.sourceReportId);
      const { rows } = await db.query(
        `INSERT INTO sms.documents (title, body, deidentified, source_report_id, status, reason)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, revision`,
        [data.title, data.body, data.deidentified, data.sourceReportId, data.status, data.reason || 'create'],
      );
      await this.insertSmsRevision(db, 'document', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
        deidentified: data.deidentified,
      });
      return rows[0];
    });
  }

  transitionSmsDocument(req: HaveRequest, id: string, body: SmsDocumentInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(
        `SELECT id, status, deidentified, title, body, revision FROM sms.documents WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Document not found');
      assertSmsTransition('document', String(current.rows[0].status), next, reason);
      const deidentified = body.deidentified ?? Boolean(current.rows[0].deidentified);
      normalizeDocument({
        title: String(current.rows[0].title),
        body: String(current.rows[0].body),
        deidentified,
        status: next,
      });
      const { rows } = await db.query(
        `UPDATE sms.documents SET status = $2, deidentified = $3, reason = $4, revision = revision + 1,
                version = CASE WHEN $2 = 'approved' THEN version + 1 ELSE version END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision, version`,
        [id, next, deidentified, reason],
      );
      await this.insertSmsRevision(db, 'document', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  markSmsDocumentRead(req: HaveRequest, id: string) {
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'sms', async (db) => {
      const reserved = smsInboxRowsAllowed(profilesOf(req));
      const current = await db.query(
        reserved
          ? `SELECT id, status, deidentified FROM sms.documents WHERE id = $1 AND deleted_at IS NULL`
          : `SELECT id, status, deidentified FROM sms.documents
              WHERE id = $1 AND deleted_at IS NULL AND status = 'approved' AND deidentified IS TRUE`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Document not found');
      await db.query(
        `INSERT INTO sms.document_reads (document_id, reader_email)
         VALUES ($1, $2)
         ON CONFLICT (document_id, reader_email) DO UPDATE SET read_at = now()`,
        [id, email],
      );
      return { ok: true };
    });
  }

  smsIndicators(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, ['title', 'period', 'status'], 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `id, title, period, value, unit, notes, status`,
        from: 'sms.indicators',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  createSmsIndicator(req: HaveRequest, body: SmsIndicatorInput) {
    this.assertSmsReserved(req);
    const data = normalizeIndicator(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        `INSERT INTO sms.indicators (title, period, value, unit, notes, status, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, revision`,
        [data.title, data.period, data.value, data.unit, data.notes, data.status, data.reason || 'create'],
      );
      await this.insertSmsRevision(db, 'indicator', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionSmsIndicator(req: HaveRequest, id: string, body: SmsIndicatorInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(
        `SELECT id, status, revision FROM sms.indicators WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Indicator not found');
      assertSmsTransition('indicator', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE sms.indicators SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertSmsRevision(db, 'indicator', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  smsChanges(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, ['title', 'kind', 'status'], 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `id, title, kind, note, status`,
        from: 'sms.changes',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  createSmsChange(req: HaveRequest, body: SmsChangeInput) {
    this.assertSmsReserved(req);
    const data = normalizeChange(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        `INSERT INTO sms.changes (title, kind, note, status, reason)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, revision`,
        [data.title, data.kind, data.note, data.status, data.reason || 'create'],
      );
      await this.insertSmsRevision(db, 'change', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionSmsChange(req: HaveRequest, id: string, body: SmsChangeInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(`SELECT id, status, revision FROM sms.changes WHERE id = $1 AND deleted_at IS NULL`, [id]);
      if (!current.rows[0]) throw new NotFoundException('Change not found');
      assertSmsTransition('change', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE sms.changes SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertSmsRevision(db, 'change', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  smsTrainingNeeds(req: HaveRequest) {
    const page = this.page(req);
    if (!smsInboxRowsAllowed(profilesOf(req))) return pageResult([], 0, page);
    const search = searchClause(page.q, ['title', 'audience', 'status'], 1);
    return this.read(req, 'sms', async (db) => {
      return pagedSelect(db, {
        select: `id, title, audience, crew_ref, notes, status`,
        from: 'sms.training_needs',
        where: `deleted_at IS NULL AND ${search.sql}`,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  createSmsTrainingNeed(req: HaveRequest, body: SmsTrainingNeedInput) {
    this.assertSmsReserved(req);
    const data = normalizeTrainingNeed(body);
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const { rows } = await db.query(
        `INSERT INTO sms.training_needs (title, audience, crew_ref, notes, status, reason)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, revision`,
        [data.title, data.audience, data.crewRef, data.notes, data.status, data.reason || 'create'],
      );
      await this.insertSmsRevision(db, 'training', rows[0].id, rows[0].revision, actor, data.reason || 'create', {
        status: data.status,
      });
      return rows[0];
    });
  }

  transitionSmsTrainingNeed(req: HaveRequest, id: string, body: SmsTrainingNeedInput) {
    this.assertSmsReserved(req);
    const next = body.status?.trim().toLowerCase() ?? '';
    const reason = body.reason?.trim() ?? '';
    const actor = req.user?.sub ?? null;
    return this.read(req, 'sms', async (db) => {
      const current = await db.query(
        `SELECT id, status, revision FROM sms.training_needs WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!current.rows[0]) throw new NotFoundException('Training need not found');
      assertSmsTransition('training', String(current.rows[0].status), next, reason);
      const { rows } = await db.query(
        `UPDATE sms.training_needs SET status = $2, reason = $3, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next, reason],
      );
      await this.insertSmsRevision(db, 'training', id, rows[0].revision, actor, reason, { status: next });
      return rows[0];
    });
  }

  private async assertSmsReport(db: PoolClient, id: string) {
    const { rows } = await db.query(`SELECT id FROM sms.reports WHERE id = $1 AND deleted_at IS NULL`, [id]);
    if (!rows[0]) throw new NotFoundException('Report not found');
  }

  private async assertSmsRisk(db: PoolClient, id: string) {
    const { rows } = await db.query(`SELECT id FROM sms.risks WHERE id = $1 AND deleted_at IS NULL`, [id]);
    if (!rows[0]) throw new NotFoundException('Risk not found');
  }

  communicationDirectory(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['accounts.name', 'accounts.duty'], 2);
    const email = req.user?.sub ?? '';
    const params: unknown[] = [email, ...search.params];
    const role = queryValue(req.query, 'function');
    let where = `accounts.active = true AND ${search.sql}`;
    if (role) {
      params.push(role);
      where += ` AND accounts.duty = $${params.length}`;
    }
    return this.read(req, 'communication', async (db) => {
      const from = `(
         SELECT DISTINCT ON (u.email)
           u.email, u.name, u.active,
           COALESCE(NULLIF(btrim(w.position), ''), p.name, p.code, '') AS duty,
           'unknown'::text AS presence,
           (lower(u.email) = lower($1)) AS self
         FROM identity.users u
         LEFT JOIN identity.profiles p ON p.id = u.profile_id AND p.deleted_at IS NULL
         LEFT JOIN crew.workers w
           ON w.deleted_at IS NULL AND w.email IS NOT NULL AND lower(w.email) = lower(u.email)
         WHERE u.deleted_at IS NULL AND u.active = true
         ORDER BY u.email, w.employee_code
       ) accounts`;
      return pagedSelect(db, {
        select: 'email, name, duty, presence, self',
        from,
        where,
        order: 'accounts.name',
        params,
        page,
      });
    });
  }

  meetings(req: HaveRequest) {
    const page = this.page(req);
    const email = req.user?.sub ?? '';
    const admin = hasProfile(req, 'admin');
    const search = searchClause(page.q, ['m.title', 'm.agenda', 'm.status', 'm.provider'], 3);
    const params: unknown[] = [admin, email, ...search.params];
    let where = `m.deleted_at IS NULL AND ${this.meetingVisibleSql()} AND ${search.sql}`;
    const weekStart = queryValue(req.query, 'weekStart');
    const weekEnd = queryValue(req.query, 'weekEnd');
    if (weekStart) {
      params.push(weekStart);
      where += ` AND m.starts_at >= $${params.length}::timestamptz`;
    }
    if (weekEnd) {
      params.push(weekEnd);
      where += ` AND m.starts_at < $${params.length}::timestamptz`;
    }
    return this.read(req, 'communication', async (db) => {
      return pagedSelect(db, {
        select: `${this.meetingSelectSql()}, r.response AS my_response`,
        from: `comms.meetings m
         LEFT JOIN comms.meeting_responses r
           ON r.meeting_id = m.id AND r.deleted_at IS NULL AND lower(r.author_email) = lower($2)`,
        where,
        order: 'm.starts_at',
        params,
        page,
      });
    });
  }

  meetingDetail(req: HaveRequest, id: string) {
    return this.read(req, 'communication', async (db) => {
      const meeting = await this.assertMeetingVisible(db, req, id);
      const [{ rows: participants }, { rows: responses }] = await Promise.all([
        db.query(`SELECT email FROM comms.meeting_participants WHERE meeting_id = $1 ORDER BY email`, [id]),
        db.query(
          `SELECT author_email, response, notes, created_at::text AS created_at
             FROM comms.meeting_responses
            WHERE meeting_id = $1 AND deleted_at IS NULL
            ORDER BY created_at`,
          [id],
        ),
      ]);
      const email = (req.user?.sub ?? '').toLowerCase();
      const mine = responses.find((row) => String(row.author_email).toLowerCase() === email);
      return {
        ...meeting,
        participants: participants.map((row) => String(row.email)),
        responses,
        my_response: mine?.response ?? null,
      };
    });
  }

  createMeeting(req: HaveRequest, body: MeetingInput) {
    const data = normalizeMeeting(body);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const people = await this.assertActiveUsers(db, [...(data.participants ?? []), email]);
      const { rows } = await db.query(
        `INSERT INTO comms.meetings
           (title, starts_at, ends_at, time_zone, agenda, description, status, provider, location_url, organizer_email, context_ref)
         VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          data.title,
          data.startsAt,
          data.endsAt,
          data.timeZone,
          data.agenda,
          data.description ?? '',
          data.status,
          data.provider,
          data.locationUrl,
          email,
          data.contextRef,
        ],
      );
      const id = String(rows[0].id);
      await this.replaceParticipants(db, id, people);
      await this.recordCommsRevision(db, 'meeting', id, 1, email, 'created', data);
      return { id };
    });
  }

  updateMeeting(req: HaveRequest, id: string, body: MeetingInput) {
    const data = normalizeMeeting(body, false);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const meeting = await this.assertMeetingVisible(db, req, id);
      this.assertMeetingOrganizer(req, meeting);
      if (String(meeting.status) !== 'draft') throw new BadRequestException('Only a draft meeting can be edited');
      const people =
        data.participants !== undefined
          ? await this.assertActiveUsers(db, [...data.participants, email])
          : undefined;
      const { rows } = await db.query(
        `UPDATE comms.meetings SET
           title = COALESCE($2, title),
           starts_at = COALESCE($3::timestamptz, starts_at),
           ends_at = COALESCE($4::timestamptz, ends_at),
           time_zone = COALESCE($5, time_zone),
           agenda = COALESCE($6, agenda),
           description = COALESCE($7, description),
           provider = COALESCE($8, provider),
           location_url = CASE WHEN $9::boolean THEN $10 ELSE location_url END,
           context_ref = CASE WHEN $11::boolean THEN $12 ELSE context_ref END,
           revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, revision`,
        [
          id,
          data.title ?? null,
          data.startsAt ?? null,
          data.endsAt ?? null,
          data.timeZone ?? null,
          data.agenda ?? null,
          data.description === undefined ? null : data.description,
          data.provider ?? null,
          data.locationUrl !== undefined,
          data.locationUrl ?? null,
          data.contextRef !== undefined,
          data.contextRef ?? null,
        ],
      );
      if (!rows[0]) throw new NotFoundException('Meeting not found');
      if (people) await this.replaceParticipants(db, id, people);
      await this.recordCommsRevision(db, 'meeting', id, Number(rows[0].revision), email, 'updated', data);
      return { id: rows[0].id, revision: rows[0].revision };
    });
  }

  transitionMeeting(req: HaveRequest, id: string, body: { status?: string; reason?: string }) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const meeting = await this.assertMeetingVisible(db, req, id);
      this.assertMeetingOrganizer(req, meeting);
      nextMeetingStatus(String(meeting.status), next);
      if (next === 'scheduled') {
        assertScheduledMeeting(String(meeting.provider), meeting.location_url as string | null);
      }
      if (next === 'ended' && new Date(String(meeting.starts_at)).getTime() > Date.now()) {
        throw new BadRequestException('A meeting cannot end before it starts');
      }
      const { rows } = await db.query(
        `UPDATE comms.meetings SET status = $2, revision = revision + 1
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, revision`,
        [id, next],
      );
      await this.recordCommsRevision(db, 'meeting', id, Number(rows[0].revision), email, body.reason ?? next, {
        from: meeting.status,
        to: next,
      });
      return rows[0];
    });
  }

  respondToMeeting(req: HaveRequest, id: string, body: ResponseInput) {
    const data = normalizeResponse(body);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const meeting = await this.assertMeetingVisible(db, req, id);
      const invited = await db.query(
        `SELECT 1 FROM comms.meeting_participants WHERE meeting_id = $1 AND lower(email) = lower($2)`,
        [id, email],
      );
      if (!invited.rows[0]) throw new ForbiddenException('Only an invited participant can respond');
      if (String(meeting.status) !== 'scheduled') {
        throw new BadRequestException('RSVP is only open on a scheduled meeting');
      }
      await db.query(
        `UPDATE comms.meeting_responses SET deleted_at = now()
         WHERE meeting_id = $1 AND lower(author_email) = lower($2) AND deleted_at IS NULL`,
        [id, email],
      );
      const { rows } = await db.query(
        `INSERT INTO comms.meeting_responses (meeting_id, author_email, response, notes)
         VALUES ($1, $2, $3, $4)
         RETURNING id, response`,
        [id, email, data.response, data.notes],
      );
      return rows[0];
    });
  }

  minutesList(req: HaveRequest) {
    const page = this.page(req);
    const email = req.user?.sub ?? '';
    const admin = hasProfile(req, 'admin');
    const search = searchClause(page.q, ['mn.title', 'mn.status', 'mn.meaning', 'm.title'], 3);
    const params: unknown[] = [admin, email, ...search.params];
    let where = `mn.deleted_at IS NULL AND m.deleted_at IS NULL AND ${this.meetingVisibleSql()} AND ${search.sql}`;
    const meetingId = queryValue(req.query, 'meetingId');
    if (meetingId) {
      params.push(meetingId);
      where += ` AND mn.meeting_id = $${params.length}`;
    }
    return this.read(req, 'communication', async (db) => {
      return pagedSelect(db, {
        select: `mn.id, mn.meeting_id, mn.title, mn.status, mn.meaning, mn.source, mn.revision, mn.content_hash,
                 mn.frozen_at::text AS frozen_at, mn.author_email, m.title AS meeting_title, m.starts_at::text AS starts_at`,
        from: `comms.minutes mn JOIN comms.meetings m ON m.id = mn.meeting_id`,
        where,
        order: 'mn.created_at DESC',
        params,
        page,
      });
    });
  }

  minutesDetail(req: HaveRequest, id: string) {
    return this.read(req, 'communication', async (db) => {
      const row = await this.assertMinutesVisible(db, req, id);
      const { rows: acknowledgments } = await db.query(
        `SELECT author_email, meaning, notes, content_hash, created_at::text AS created_at
           FROM comms.acknowledgments
          WHERE minutes_id = $1 AND deleted_at IS NULL
          ORDER BY created_at`,
        [id],
      );
      const { rows: files } = await db.query(
        `SELECT id, original_name, mime_type, byte_size, created_at::text AS created_at
           FROM storage.files
          WHERE module = 'communication' AND entity_id = $1 AND deleted_at IS NULL
          ORDER BY created_at DESC LIMIT 8`,
        [id],
      );
      return { ...row, acknowledgments, files };
    });
  }

  createMinutes(req: HaveRequest, body: MinutesRecordInput) {
    const data = normalizeMinutesRecord(body);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      await this.assertMeetingVisible(db, req, data.meetingId ?? '');
      const attendees = await this.assertActiveUsers(db, data.attendees ?? []);
      let revision = 1;
      if (data.replacesId) {
        const previous = await this.assertMinutesVisible(db, req, data.replacesId);
        if (!minutesIsFrozen(String(previous.status)) && String(previous.status) !== 'under_review') {
          throw new BadRequestException('A new version can only replace a reviewed or frozen minutes record');
        }
        revision = Number(previous.revision) + 1;
        if (String(previous.status) === 'pending_acknowledgments') {
          await db.query(
            `UPDATE comms.minutes SET status = 'superseded' WHERE id = $1 AND deleted_at IS NULL`,
            [data.replacesId],
          );
        }
      }
      const hash = minutesContentHash({
        title: data.title ?? '',
        attendees,
        absent: data.absent ?? '',
        topics: data.topics ?? '',
        agreements: data.agreements ?? '',
        actions: data.actions ?? '',
        meaning: data.meaning ?? '',
      });
      const { rows } = await db.query(
        `INSERT INTO comms.minutes
           (meeting_id, title, attendees, absent, topics, agreements, actions, meaning, source,
            content_hash, status, replaces_id, revision, author_email)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'manual',$9,'draft',$10,$11,$12)
         RETURNING id`,
        [
          data.meetingId,
          data.title,
          attendees,
          data.absent ?? '',
          data.topics,
          data.agreements,
          data.actions ?? '',
          data.meaning,
          hash,
          data.replacesId,
          revision,
          email,
        ],
      );
      const id = String(rows[0].id);
      await this.recordCommsRevision(db, 'minutes', id, revision, email, 'created', data);
      return { id };
    });
  }

  updateMinutes(req: HaveRequest, id: string, body: MinutesRecordInput) {
    const data = normalizeMinutesRecord(body, false);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const row = await this.assertMinutesVisible(db, req, id);
      this.assertMinutesAuthor(req, row);
      if (minutesIsFrozen(String(row.status))) throw new BadRequestException('Frozen minutes cannot be edited');
      const attendees =
        data.attendees !== undefined ? await this.assertActiveUsers(db, data.attendees) : (row.attendees as string[]);
      const next = {
        title: data.title ?? String(row.title),
        attendees,
        absent: data.absent === undefined ? String(row.absent ?? '') : (data.absent ?? ''),
        topics: data.topics ?? String(row.topics),
        agreements: data.agreements ?? String(row.agreements),
        actions: data.actions === undefined ? String(row.actions ?? '') : (data.actions ?? ''),
        meaning: data.meaning ?? String(row.meaning),
      };
      const hash = minutesContentHash(next);
      const { rows } = await db.query(
        `UPDATE comms.minutes SET
           title = $2, attendees = $3, absent = $4, topics = $5, agreements = $6, actions = $7,
           meaning = $8, content_hash = $9
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id`,
        [id, next.title, next.attendees, next.absent, next.topics, next.agreements, next.actions, next.meaning, hash],
      );
      if (!rows[0]) throw new NotFoundException('Minutes not found');
      await this.recordCommsRevision(db, 'minutes', id, Number(row.revision), email, 'updated', next);
      return { id };
    });
  }

  transitionMinutes(req: HaveRequest, id: string, body: { status?: string; reason?: string }) {
    const next = body.status?.trim().toLowerCase() ?? '';
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const row = await this.assertMinutesVisible(db, req, id);
      this.assertMinutesAuthor(req, row);
      nextMinutesStatus(String(row.status), next);
      const hash = minutesContentHash({
        title: String(row.title),
        attendees: (row.attendees as string[]) ?? [],
        absent: String(row.absent ?? ''),
        topics: String(row.topics),
        agreements: String(row.agreements),
        actions: String(row.actions ?? ''),
        meaning: String(row.meaning),
      });
      const frozen = next === 'pending_acknowledgments' ? new Date().toISOString() : null;
      const { rows } = await db.query(
        `UPDATE comms.minutes SET
           status = $2, content_hash = $3, frozen_at = COALESCE($4::timestamptz, frozen_at),
           reviewer_email = CASE WHEN $2 = 'under_review' THEN $5 ELSE reviewer_email END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, status, content_hash, frozen_at::text AS frozen_at`,
        [id, next, hash, frozen, email],
      );
      await this.recordCommsRevision(db, 'minutes', id, Number(row.revision), email, body.reason ?? next, {
        from: row.status,
        to: next,
      });
      return rows[0];
    });
  }

  acknowledgeMinutes(req: HaveRequest, id: string, body: MinutesAckInput) {
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const row = await this.assertMinutesVisible(db, req, id);
      if (String(row.status) !== 'pending_acknowledgments') {
        throw new BadRequestException('Acknowledgments are only open on a frozen version');
      }
      const attendees = ((row.attendees as string[]) ?? []).map((item) => item.toLowerCase());
      if (!attendees.includes(email.toLowerCase())) {
        throw new ForbiddenException('Only a listed attendee can acknowledge this version');
      }
      const data = normalizeMinutesAck(body, String(row.meaning), String(row.content_hash));
      try {
        const { rows } = await db.query(
          `INSERT INTO comms.acknowledgments (minutes_id, author_email, meaning, notes, content_hash)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [id, email, data.meaning, data.notes, data.contentHash],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'This version is already acknowledged');
      }
    });
  }

  callNotes(req: HaveRequest) {
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    const page = this.page(req);
    const search = searchClause(page.q, ['title', 'result', 'call_type', 'notes'], 2);
    return this.read(req, 'communication', async (db) => {
      return pagedSelect(db, {
        select: 'id, title, participants, call_type, result, context_ref, notes, created_at::text AS created_at',
        from: 'comms.call_notes',
        where: `deleted_at IS NULL AND lower(author_email) = lower($1) AND ${search.sql}`,
        order: 'created_at DESC',
        params: [email, ...search.params],
        page,
      });
    });
  }

  createCallNote(req: HaveRequest, body: CallNoteInput) {
    const data = normalizeCallNote(body);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'communication', async (db) => {
      const people = await this.assertActiveUsers(db, data.participants);
      const { rows } = await db.query(
        `INSERT INTO comms.call_notes (title, participants, call_type, result, context_ref, notes, author_email)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [data.title, people, data.callType, data.result, data.contextRef, data.notes, email],
      );
      return rows[0];
    });
  }

  private meetingSelectSql() {
    return `m.id, m.title, m.starts_at::text AS starts_at, m.ends_at::text AS ends_at, m.time_zone,
            m.agenda, m.description, m.status, m.provider, m.location_url, m.organizer_email,
            m.context_ref, m.revision,
            COALESCE((SELECT array_agg(p.email ORDER BY p.email) FROM comms.meeting_participants p WHERE p.meeting_id = m.id), ARRAY[]::text[]) AS participants`;
  }

  private meetingVisibleSql() {
    return `($1::boolean
      OR lower(COALESCE(m.organizer_email, '')) = lower($2)
      OR EXISTS (
           SELECT 1 FROM comms.meeting_participants p
           WHERE p.meeting_id = m.id AND lower(p.email) = lower($2)
         ))`;
  }

  private async assertMeetingVisible(db: PoolClient, req: HaveRequest, id: string) {
    const admin = hasProfile(req, 'admin');
    const email = req.user?.sub ?? '';
    const { rows } = await db.query(
      `SELECT ${this.meetingSelectSql()}
         FROM comms.meetings m
        WHERE m.id = $3 AND m.deleted_at IS NULL AND ${this.meetingVisibleSql()}`,
      [admin, email, id],
    );
    if (!rows[0]) throw new NotFoundException('Meeting not found');
    return rows[0] as Record<string, unknown>;
  }

  private assertMeetingOrganizer(req: HaveRequest, meeting: Record<string, unknown>) {
    const email = (req.user?.sub ?? '').toLowerCase();
    const organizer = String(meeting.organizer_email ?? '').toLowerCase();
    if (organizer !== email && !hasProfile(req, 'admin')) {
      throw new ForbiddenException('Only the organizer can change this meeting');
    }
  }

  private async assertMinutesVisible(db: PoolClient, req: HaveRequest, id: string) {
    const admin = hasProfile(req, 'admin');
    const email = req.user?.sub ?? '';
    const { rows } = await db.query(
      `SELECT mn.*, m.title AS meeting_title, m.organizer_email
         FROM comms.minutes mn
         JOIN comms.meetings m ON m.id = mn.meeting_id AND m.deleted_at IS NULL
        WHERE mn.id = $3 AND mn.deleted_at IS NULL AND ${this.meetingVisibleSql()}`,
      [admin, email, id],
    );
    if (!rows[0]) throw new NotFoundException('Minutes not found');
    return rows[0] as Record<string, unknown>;
  }

  private assertMinutesAuthor(req: HaveRequest, row: Record<string, unknown>) {
    const email = (req.user?.sub ?? '').toLowerCase();
    const author = String(row.author_email ?? '').toLowerCase();
    if (author !== email && !hasProfile(req, 'admin')) {
      throw new ForbiddenException('Only the author can change these minutes');
    }
  }

  private async assertActiveUsers(db: PoolClient, emails: string[]) {
    const unique = [...new Set(emails.map((item) => item.trim().toLowerCase()).filter(Boolean))];
    if (!unique.length) throw new BadRequestException('participants are required');
    const { rows } = await db.query<{ email: string }>(
      `SELECT lower(email) AS email FROM identity.users
        WHERE deleted_at IS NULL AND active = true AND lower(email) = ANY($1::text[])`,
      [unique],
    );
    if (rows.length !== unique.length) throw new BadRequestException('Every participant must be an active user');
    return unique;
  }

  private async replaceParticipants(db: PoolClient, meetingId: string, emails: string[]) {
    await db.query(`DELETE FROM comms.meeting_participants WHERE meeting_id = $1`, [meetingId]);
    for (const email of emails) {
      await db.query(`INSERT INTO comms.meeting_participants (meeting_id, email) VALUES ($1, $2)`, [meetingId, email]);
    }
  }

  private async recordCommsRevision(
    db: PoolClient,
    kind: string,
    recordId: string,
    revision: number,
    actor: string | undefined,
    reason: string | null | undefined,
    payload: unknown,
  ) {
    await db.query(
      `INSERT INTO comms.revisions (record_kind, record_id, revision, actor_email, reason, payload)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [kind, recordId, revision, actor ?? null, reason ?? null, JSON.stringify(payload ?? {})],
    );
  }

  documents(req: HaveRequest) {
    const admin = hasProfile(req, 'admin');
    const email = req.user?.sub ?? '';
    const page = this.page(req);
    const search = searchClause(page.q, ['d.code', 'd.title', 'd.category', 'd.edition', 'd.reference', 'd.publisher', 'd.status'], 3);
    const params: unknown[] = [admin, email, ...search.params];
    const reference = queryValue(req.query, 'reference');
    const category = queryValue(req.query, 'category');
    const status = queryValue(req.query, 'status');
    const language = queryValue(req.query, 'language');
    const country = queryValue(req.query, 'country');
    const mine = queryValue(req.query, 'mine') === '1';
    let where = `d.deleted_at IS NULL AND ${this.libraryVisibleSql()} AND ${search.sql}`;
    if (reference) {
      params.push(reference);
      where += ` AND COALESCE(NULLIF(btrim(d.reference), ''), d.code) = $${params.length}`;
    }
    if (category) {
      params.push(category);
      where += ` AND d.category = $${params.length}`;
    }
    if (status) {
      params.push(status);
      where += ` AND d.status = $${params.length}`;
    }
    if (language) {
      params.push(language);
      where += ` AND d.language = $${params.length}`;
    }
    if (country) {
      params.push(country);
      where += ` AND d.country = $${params.length}`;
    }
    if (mine) {
      params.push(email);
      where += ` AND lower(COALESCE(d.uploaded_by, '')) = lower($${params.length})`;
    }
    return this.read(req, 'library', async (db) => {
      return pagedSelect(db, {
        select: `d.id, d.code, d.title, d.category, d.edition, COALESCE(NULLIF(btrim(d.reference), ''), d.code) AS reference,
                d.amendment, d.language, d.status, d.publisher, d.audience, d.effective_on::text AS effective_on,
                d.expires_on::text AS expires_on, d.official_url, d.allow_download, d.allow_print,
                (SELECT f.id::text FROM storage.files f
                  WHERE f.deleted_at IS NULL AND f.module = 'library' AND f.entity_id = d.id
                    AND f.mime_type = 'application/pdf'
                  ORDER BY f.created_at DESC LIMIT 1) AS file_id`,
        from: 'library.documents d',
        where,
        order: 'd.category, d.reference, d.edition, d.code',
        params,
        page,
      });
    });
  }

  libraryCategories(req: HaveRequest) {
    const admin = hasProfile(req, 'admin');
    const email = req.user?.sub ?? '';
    return this.read(req, 'library', async (db) => {
      const { rows } = await db.query(
        `SELECT d.category, count(*)::int AS count
           FROM library.documents d
          WHERE d.deleted_at IS NULL AND ${this.libraryVisibleSql()}
          GROUP BY d.category
          ORDER BY d.category`,
        [admin, email],
      );
      return rows;
    });
  }

  documentDetail(req: HaveRequest, id: string) {
    const admin = hasProfile(req, 'admin');
    const email = req.user?.sub ?? '';
    return this.read(req, 'library', async (db) => {
      const { rows } = await db.query(
        `SELECT d.*, d.effective_on::text AS effective_on, d.expires_on::text AS expires_on, d.review_on::text AS review_on,
                (SELECT f.id::text FROM storage.files f
                  WHERE f.deleted_at IS NULL AND f.module = 'library' AND f.entity_id = d.id
                    AND f.mime_type = 'application/pdf'
                  ORDER BY f.created_at DESC LIMIT 1) AS file_id
           FROM library.documents d WHERE d.id = $3 AND d.deleted_at IS NULL AND ${this.libraryVisibleSql()}`,
        [admin, email, id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('Document not found');
      const familyKey = String(row.reference || row.code);
      const family = await db.query(
        `SELECT id, code, edition, amendment, status, effective_on::text AS effective_on
           FROM library.documents
          WHERE deleted_at IS NULL AND COALESCE(NULLIF(btrim(reference), ''), code) = $1
            AND ($2::boolean OR status IN ('current', 'superseded') OR lower(COALESCE(uploaded_by, '')) = lower($3))
          ORDER BY edition`,
        [familyKey, admin, email],
      );
      const current = family.rows.find((item) => item.status === 'current') ?? null;
      return { ...row, family: family.rows, currentEdition: current };
    });
  }

  createDocument(req: HaveRequest, body: LibraryDocumentInput) {
    const data = normalizeLibraryDocument(body, true);
    assertLibraryPublish(profilesOf(req), data.status ?? 'draft');
    return this.read(req, 'library', async (db) => {
      try {
        const { rows } = await db.query(
          `INSERT INTO library.documents (
             code, title, category, edition, reference, amendment, language, status, publisher, source, license,
             official_url, country, fleet, collection, audience, allow_download, allow_print, allow_ai,
             edition_verified, effective_on, expires_on, review_on, replaces_id, notes, responsible, uploaded_by
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::date,$22::date,$23::date,$24,$25,$26,$27
           )
           RETURNING *`,
          [
            data.code,
            data.title,
            data.category,
            data.edition,
            data.reference,
            data.amendment ?? '',
            data.language,
            data.status,
            data.publisher ?? null,
            data.source ?? null,
            data.license ?? null,
            data.officialUrl ?? null,
            data.country ?? null,
            data.fleet ?? null,
            data.collection ?? null,
            data.audience,
            data.allowDownload ?? false,
            data.allowPrint ?? false,
            data.allowAi ?? false,
            data.editionVerified ?? false,
            data.effectiveOn ?? null,
            data.expiresOn ?? null,
            data.reviewOn ?? null,
            data.replacesId ?? null,
            data.notes ?? null,
            data.responsible ?? null,
            req.user?.sub ?? null,
          ],
        );
        await this.recordLibraryRevision(db, rows[0].id, 1, req.user?.sub, data.reason, rows[0]);
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'An edition with this code already exists');
      }
    });
  }

  updateDocument(req: HaveRequest, id: string, body: LibraryDocumentInput) {
    const data = normalizeLibraryDocument(body, false);
    const admin = hasProfile(req, 'admin');
    return this.read(req, 'library', async (db) => {
      const current = await db.query(`SELECT * FROM library.documents WHERE id = $1 AND deleted_at IS NULL`, [id]);
      const previous = current.rows[0];
      if (!previous) throw new NotFoundException('Document not found');
      const editable = ['draft', 'under_review'].includes(String(previous.status));
      if (!editable && !admin) throw new ForbiddenException('Only an administrator edits a published edition');
      if (data.status && data.status !== previous.status) {
        throw new BadRequestException('Use the transition route to change status');
      }
      try {
        const { rows } = await db.query(
          `UPDATE library.documents SET
             title = COALESCE($2, title),
             category = COALESCE($3, category),
             amendment = COALESCE($4, amendment),
             language = COALESCE($5, language),
             publisher = CASE WHEN $6::boolean THEN $7 ELSE publisher END,
             source = CASE WHEN $8::boolean THEN $9 ELSE source END,
             license = CASE WHEN $10::boolean THEN $11 ELSE license END,
             official_url = CASE WHEN $12::boolean THEN $13 ELSE official_url END,
             country = CASE WHEN $14::boolean THEN $15 ELSE country END,
             fleet = CASE WHEN $16::boolean THEN $17 ELSE fleet END,
             collection = CASE WHEN $18::boolean THEN $19 ELSE collection END,
             audience = COALESCE($20, audience),
             allow_download = COALESCE($21, allow_download),
             allow_print = COALESCE($22, allow_print),
             allow_ai = COALESCE($23, allow_ai),
             edition_verified = COALESCE($24, edition_verified),
             effective_on = CASE WHEN $25::boolean THEN $26::date ELSE effective_on END,
             expires_on = CASE WHEN $27::boolean THEN $28::date ELSE expires_on END,
             review_on = CASE WHEN $29::boolean THEN $30::date ELSE review_on END,
             notes = CASE WHEN $31::boolean THEN $32 ELSE notes END,
             responsible = CASE WHEN $33::boolean THEN $34 ELSE responsible END,
             revision = revision + 1
           WHERE id = $1 AND deleted_at IS NULL
           RETURNING *`,
          [
            id,
            data.title ?? null,
            data.category ?? null,
            data.amendment ?? null,
            data.language ?? null,
            body.publisher !== undefined,
            data.publisher ?? null,
            body.source !== undefined,
            data.source ?? null,
            body.license !== undefined,
            data.license ?? null,
            body.officialUrl !== undefined,
            data.officialUrl ?? null,
            body.country !== undefined,
            data.country ?? null,
            body.fleet !== undefined,
            data.fleet ?? null,
            body.collection !== undefined,
            data.collection ?? null,
            data.audience ?? null,
            data.allowDownload ?? null,
            data.allowPrint ?? null,
            data.allowAi ?? null,
            data.editionVerified ?? null,
            body.effectiveOn !== undefined,
            data.effectiveOn ?? null,
            body.expiresOn !== undefined,
            data.expiresOn ?? null,
            body.reviewOn !== undefined,
            data.reviewOn ?? null,
            body.notes !== undefined,
            data.notes ?? null,
            body.responsible !== undefined,
            data.responsible ?? null,
          ],
        );
        await this.recordLibraryRevision(db, id, Number(rows[0].revision), req.user?.sub, data.reason, rows[0]);
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'An edition with this code already exists');
      }
    });
  }

  transitionDocument(req: HaveRequest, id: string, body: { status?: string; reason?: string }) {
    const next = body.status?.trim().toLowerCase() ?? '';
    if (!next) throw new BadRequestException('status is required');
    assertLibraryPublish(profilesOf(req), next);
    const admin = hasProfile(req, 'admin');
    return this.read(req, 'library', async (db) => {
      const current = await db.query(`SELECT * FROM library.documents WHERE id = $1 AND deleted_at IS NULL`, [id]);
      const previous = current.rows[0];
      if (!previous) throw new NotFoundException('Document not found');
      if (previous.status === 'draft' && next === 'under_review' && !admin) {
        const email = (req.user?.sub ?? '').toLowerCase();
        if (String(previous.uploaded_by ?? '').toLowerCase() !== email) {
          throw new ForbiddenException('Only the author submits this draft for review');
        }
      } else if (next !== 'under_review' || previous.status !== 'draft') {
        if (!admin) throw new ForbiddenException('Only an administrator publishes a library edition');
      }
      nextLibraryStatus(String(previous.status), next);
      if (next === 'current') {
        const file = await db.query(
          `SELECT id FROM storage.files
            WHERE deleted_at IS NULL AND module = 'library' AND entity_id = $1 AND mime_type = 'application/pdf'
            LIMIT 1`,
          [id],
        );
        assertReadyToPublish({
          publisher: previous.publisher,
          source: previous.source,
          license: previous.license,
          editionVerified: previous.edition_verified,
          officialUrl: previous.official_url,
          hasFile: Boolean(file.rows[0]),
          effectiveOn: previous.effective_on ? String(previous.effective_on).slice(0, 10) : null,
          expiresOn: previous.expires_on ? String(previous.expires_on).slice(0, 10) : null,
        });
        const family = String(previous.reference || previous.code);
        await db.query(
          `UPDATE library.documents SET status = 'superseded', revision = revision + 1
            WHERE deleted_at IS NULL AND id <> $1 AND status = 'current'
              AND COALESCE(NULLIF(btrim(reference), ''), code) = $2`,
          [id, family],
        );
      }
      const { rows } = await db.query(
        `UPDATE library.documents SET status = $2, revision = revision + 1 WHERE id = $1 RETURNING *`,
        [id, next],
      );
      await this.recordLibraryRevision(db, id, Number(rows[0].revision), req.user?.sub, body.reason, rows[0]);
      return rows[0];
    });
  }

  documentRevisions(req: HaveRequest, id: string) {
    return this.read(req, 'library', async (db) => {
      await this.assertLibraryDocument(db, req, id);
      const { rows } = await db.query(
        `SELECT id, revision, actor_email, reason, payload, created_at::text AS created_at
           FROM library.revisions WHERE document_id = $1 ORDER BY created_at DESC LIMIT 80`,
        [id],
      );
      return rows;
    });
  }

  bookmarks(req: HaveRequest) {
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    const admin = hasProfile(req, 'admin');
    const page = this.page(req);
    const search = searchClause(page.q, ['d.code', 'd.title', 'd.edition', 'b.note'], 3);
    return this.read(req, 'library', async (db) => {
      return pagedSelect(db, {
        select: 'b.id, b.document_id, b.page, b.note, d.code, d.title, d.edition, d.status',
        from: `library.bookmarks b
         JOIN library.documents d ON d.id = b.document_id AND d.deleted_at IS NULL`,
        where: `b.deleted_at IS NULL AND lower(b.author_email) = lower($2)
           AND ${this.libraryVisibleSql()}
           AND ${search.sql}`,
        order: 'd.code, b.page',
        params: [admin, email, ...search.params],
        page,
      });
    });
  }

  createBookmark(req: HaveRequest, body: BookmarkInput) {
    const data = normalizeBookmark(body);
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'library', async (db) => {
      const doc = await this.assertLibraryDocument(db, req, data.documentId);
      if (!['current', 'superseded'].includes(String(doc.status))) {
        throw new BadRequestException('Bookmarks stay on a published edition');
      }
      const { rows } = await db.query(
        `INSERT INTO library.bookmarks (document_id, author_email, page, note)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [data.documentId, email, data.page, data.note],
      );
      return rows[0];
    });
  }

  updateBookmark(req: HaveRequest, id: string, body: BookmarkInput) {
    const note = body.note?.trim() ?? '';
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'library', async (db) => {
      const { rows } = await db.query(
        `UPDATE library.bookmarks SET note = $3
          WHERE id = $1 AND deleted_at IS NULL AND lower(author_email) = lower($2)
          RETURNING id`,
        [id, email, note],
      );
      if (!rows[0]) throw new NotFoundException('Bookmark not found');
      return rows[0];
    });
  }

  deleteBookmark(req: HaveRequest, id: string) {
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'library', async (db) => {
      const { rows } = await db.query(
        `UPDATE library.bookmarks SET deleted_at = now()
          WHERE id = $1 AND deleted_at IS NULL AND lower(author_email) = lower($2)
          RETURNING id`,
        [id, email],
      );
      if (!rows[0]) throw new NotFoundException('Bookmark not found');
      return { ok: true };
    });
  }

  acknowledgments(req: HaveRequest) {
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    const admin = hasProfile(req, 'admin');
    const page = this.page(req);
    const search = searchClause(page.q, ['d.code', 'd.title', 'a.author_email'], admin ? 1 : 2);
    const params = admin ? [...search.params] : [email, ...search.params];
    const authorFilter = admin ? 'TRUE' : 'lower(a.author_email) = lower($1)';
    return this.read(req, 'library', async (db) => {
      return pagedSelect(db, {
        select: 'a.id, a.document_id, a.author_email, a.notes, a.created_at::text AS created_at, d.code, d.title, d.edition',
        from: `library.acknowledgments a
         JOIN library.documents d ON d.id = a.document_id AND d.deleted_at IS NULL`,
        where: `a.deleted_at IS NULL AND ${authorFilter} AND ${search.sql}`,
        order: 'a.created_at DESC',
        params,
        page,
      });
    });
  }

  createAcknowledgment(req: HaveRequest, body: { documentId?: string; notes?: string }) {
    const documentId = body.documentId?.trim() ?? '';
    if (!documentId) throw new BadRequestException('documentId is required');
    const email = req.user?.sub;
    if (!email) throw new BadRequestException('No session');
    return this.read(req, 'library', async (db) => {
      await this.assertLibraryDocument(db, req, documentId);
      try {
        const { rows } = await db.query(
          `INSERT INTO library.acknowledgments (document_id, author_email, notes)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [documentId, email, body.notes?.trim() ?? ''],
        );
        return rows[0];
      } catch (err) {
        throw mapPgUnique(err, 'This edition is already acknowledged');
      }
    });
  }

  private libraryVisibleSql() {
    return `($1::boolean
      OR (d.status IN ('current', 'superseded') AND d.audience = 'organization'
          AND (d.expires_on IS NULL OR d.expires_on >= CURRENT_DATE))
      OR (lower(COALESCE(d.uploaded_by, '')) = lower($2) AND d.status IN ('draft', 'under_review')))`;
  }

  private async assertLibraryDocument(db: PoolClient, req: HaveRequest, id: string) {
    const admin = hasProfile(req, 'admin');
    const email = req.user?.sub ?? '';
    const { rows } = await db.query(
      `SELECT d.* FROM library.documents d
        WHERE d.id = $3 AND d.deleted_at IS NULL AND ${this.libraryVisibleSql()}`,
      [admin, email, id],
    );
    if (!rows[0]) throw new NotFoundException('Document not found');
    return rows[0];
  }

  private async recordLibraryRevision(
    db: PoolClient,
    documentId: string,
    revision: number,
    actor: string | undefined,
    reason: string | null | undefined,
    payload: unknown,
  ) {
    await db.query(
      `INSERT INTO library.revisions (document_id, revision, actor_email, reason, payload)
       VALUES ($1,$2,$3,$4,$5::jsonb)`,
      [documentId, revision, actor ?? null, reason ?? null, JSON.stringify(payload ?? {})],
    );
  }

  companySettings(req: HaveRequest) {
    return this.read(req, 'settings', async (db) => {
      const { rows } = await db.query(
        `SELECT display_name, tagline, primary_color, accent_color, logo_mark,
                legal_name, tax_id, address, contact_email, contact_phone
         FROM branding
         LIMIT 1`,
      );
      return rows[0] ?? null;
    });
  }

  updateCompanySettings(req: HaveRequest, body: CompanyInput) {
    const data = normalizeCompany(body);
    const actor = req.user?.sub ?? '';
    return this.read(req, 'settings', async (db) => {
      const current = await db.query(
        `SELECT display_name, tagline, primary_color, accent_color,
                legal_name, tax_id, address, contact_email, contact_phone
         FROM branding WHERE id = true`,
      );
      const before = current.rows[0] as Record<string, string> | undefined;
      if (!before) throw new NotFoundException('Company profile not found');
      const next = {
        display_name: data.displayName ?? before.display_name,
        tagline: data.tagline ?? before.tagline,
        primary_color: data.primaryColor ?? before.primary_color,
        accent_color: data.accentColor ?? before.accent_color,
        legal_name: data.legalName ?? before.legal_name,
        tax_id: data.taxId ?? before.tax_id,
        address: data.address ?? before.address,
        contact_email: data.contactEmail ?? before.contact_email,
        contact_phone: data.contactPhone ?? before.contact_phone,
      };
      const { rows } = await db.query(
        `UPDATE branding SET
           display_name = $1,
           tagline = $2,
           primary_color = $3,
           accent_color = $4,
           legal_name = $5,
           tax_id = $6,
           address = $7,
           contact_email = $8,
           contact_phone = $9,
           updated_at = now()
         WHERE id = true
         RETURNING display_name, tagline, primary_color, accent_color, logo_mark,
                   legal_name, tax_id, address, contact_email, contact_phone`,
        [
          next.display_name,
          next.tagline,
          next.primary_color,
          next.accent_color,
          next.legal_name,
          next.tax_id,
          next.address,
          next.contact_email,
          next.contact_phone,
        ],
      );
      await this.writeSettingsAudit(db, actor, 'company.update', 'branding', before, next);
      return rows[0];
    });
  }

  profiles(req: HaveRequest) {
    return this.read(req, 'settings', async (db) => {
      const { rows } = await db.query(
        `SELECT code, name FROM identity.profiles WHERE deleted_at IS NULL
         ORDER BY array_position(
           ARRAY[
             'admin','jefe_operaciones','jefe_pilotos','jefe_sms','jefe_cabina',
             'jefe_mantenimiento','jefe_despacho','piloto','piloto_al_mando','primer_oficial',
             'tripulante_cabina','despachador','tecnico','jefe_instruccion','responsable_plataforma',
             'instructor','evaluador','coordinador_formacion','emisor_academico','auditor_formacion',
             'alumno_interno','alumno_externo'
           ]::text[],
           code
         ), name`,
      );
      return rows;
    });
  }

  updateUserProfile(req: HaveRequest, email: string, profileCode: string) {
    const profiles = normalizeProfiles({ profile: profileCode });
    const target = email.trim();
    if (!target) throw new BadRequestException('email is required');
    return this.read(req, 'settings', async (db) => {
      const profileRows = await this.profileRows(db, profiles);
      const current = await this.currentAccount(db, target);
      const wasAdmin = current.profiles.includes('admin') && current.active === true;
      if (
        !keepsAnActiveAdmin({
          targetIsActiveAdmin: wasAdmin,
          activeAdminCount: await this.countActiveAdmins(db),
          willBeActiveAdmin: profiles.includes('admin') && current.active === true,
        })
      ) {
        throw new BadRequestException('The company must keep an active administrator');
      }
      await db.query(
        `UPDATE identity.users SET profile_id = $2
         WHERE lower(email) = lower($1) AND deleted_at IS NULL`,
        [target, profileRows[0].id],
      );
      await this.replaceUserProfiles(db, current.id, profileRows.map((row) => row.id));
      const joined = await db.query(
        `SELECT u.email, u.name, u.active, u.preferred_language, p.code AS profile, p.name AS profile_name
         FROM identity.users u
         LEFT JOIN identity.profiles p ON p.id = u.profile_id AND p.deleted_at IS NULL
         WHERE lower(u.email) = lower($1)`,
        [target],
      );
      await this.writeSettingsAudit(
        db,
        req.user?.sub ?? '',
        'user.profile',
        target,
        { profiles: current.profiles },
        { profiles },
      );
      return { ...joined.rows[0], profiles };
    });
  }

  updateUserActive(req: HaveRequest, email: string, active: boolean) {
    const target = email.trim();
    if (!target) throw new BadRequestException('email is required');
    return this.read(req, 'settings', async (db) => {
      const current = await this.currentAccount(db, target);
      const wasAdmin = current.profiles.includes('admin') && current.active === true;
      if (
        !keepsAnActiveAdmin({
          targetIsActiveAdmin: wasAdmin,
          activeAdminCount: await this.countActiveAdmins(db),
          willBeActiveAdmin: wasAdmin && active,
        })
      ) {
        throw new BadRequestException('The company must keep an active administrator');
      }
      await db.query(
        `UPDATE identity.users SET active = $2 WHERE lower(email) = lower($1) AND deleted_at IS NULL`,
        [target, active],
      );
      await this.writeSettingsAudit(
        db,
        req.user?.sub ?? '',
        active ? 'user.reactivate' : 'user.suspend',
        target,
        { active: current.active },
        { active },
      );
      return { email: target, active };
    });
  }

  settingsAudit(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(page.q, ['actor_email', 'action', 'target'], 1);
    return this.read(req, 'settings', async (db) => {
      return pagedSelect(db, {
        select: 'actor_email, action, target, before_value, after_value, created_at::text AS created_at',
        from: 'identity.settings_audit',
        where: search.sql,
        order: 'created_at DESC',
        params: search.params,
        page,
      });
    });
  }

  presentation(req: HaveRequest) {
    const email = req.user?.sub;
    const slug = req.tenantSlug;
    if (!email || !slug) throw new BadRequestException('No session');
    return this.registry.withTenant(slug, async (db) => {
      const { rows } = await db.query(
        `SELECT presentation_zone, presentation_date, presentation_clock
         FROM identity.users
         WHERE lower(email) = lower($1) AND deleted_at IS NULL`,
        [email],
      );
      if (!rows[0]) throw new NotFoundException('User not found');
      return rows[0];
    });
  }

  updatePresentation(req: HaveRequest, body: PresentationInput) {
    const data = normalizePresentation(body);
    const email = req.user?.sub;
    const slug = req.tenantSlug;
    if (!email || !slug) throw new BadRequestException('No session');
    return this.registry.withTenant(slug, async (db) => {
      const { rows } = await db.query(
        `UPDATE identity.users SET
           presentation_zone = $2,
           presentation_date = $3,
           presentation_clock = $4
         WHERE lower(email) = lower($1) AND deleted_at IS NULL
         RETURNING presentation_zone, presentation_date, presentation_clock`,
        [email, data.zone, data.dateFormat, data.clock],
      );
      if (!rows[0]) throw new NotFoundException('User not found');
      return rows[0];
    });
  }

  private async profileRows(db: PoolClient, codes: string[]) {
    const { rows } = await db.query<{ id: string; code: string }>(
      `SELECT id::text AS id, code FROM identity.profiles WHERE code = ANY($1::text[]) AND deleted_at IS NULL`,
      [codes],
    );
    return codes.map((code) => {
      const row = rows.find((item) => item.code === code);
      if (!row) throw new BadRequestException('Unknown profile');
      return row;
    });
  }

  private async replaceUserProfiles(db: PoolClient, userId: string, profileIds: string[]) {
    await db.query(`DELETE FROM identity.user_profiles WHERE user_id = $1`, [userId]);
    for (const profileId of profileIds) {
      await db.query(`INSERT INTO identity.user_profiles (user_id, profile_id) VALUES ($1, $2)`, [userId, profileId]);
    }
  }

  private async countActiveAdmins(db: PoolClient) {
    const { rows } = await db.query(
      `SELECT count(*)::int AS total
       FROM identity.users u
       JOIN identity.user_profiles up ON up.user_id = u.id
       JOIN identity.profiles p ON p.id = up.profile_id AND p.deleted_at IS NULL
       WHERE u.deleted_at IS NULL AND u.active = true AND p.code = 'admin'`,
    );
    return Number(rows[0]?.total ?? 0);
  }

  private async currentAccount(db: PoolClient, email: string) {
    const { rows } = await db.query<{ id: string; name: string; active: boolean; codes: string[] | null; profile: string | null }>(
      `SELECT u.id::text AS id, u.name, u.active, p.code AS profile,
              (SELECT array_agg(pr.code)
               FROM identity.user_profiles up
               JOIN identity.profiles pr ON pr.id = up.profile_id AND pr.deleted_at IS NULL
               WHERE up.user_id = u.id) AS codes
       FROM identity.users u
       LEFT JOIN identity.profiles p ON p.id = u.profile_id AND p.deleted_at IS NULL
       WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL`,
      [email],
    );
    if (!rows[0]) throw new NotFoundException('User not found');
    const profiles = rows[0].codes?.length ? rows[0].codes : rows[0].profile ? [rows[0].profile] : [];
    return { id: rows[0].id, name: rows[0].name, active: rows[0].active, profiles };
  }

  private writeSettingsAudit(
    db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    actor: string,
    action: string,
    target: string,
    before: unknown,
    after: unknown,
  ) {
    return db.query(
      `INSERT INTO identity.settings_audit (actor_email, action, target, before_value, after_value)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
      [actor, action, target, JSON.stringify(before), JSON.stringify(after)],
    );
  }

  users(req: HaveRequest) {
    const page = this.page(req);
    const search = searchClause(
      page.q,
      [
        'accounts.name',
        'accounts.email',
        'accounts.employee_code',
        'accounts.position',
        'accounts.base',
        'accounts.profile_name',
        "array_to_string(accounts.profile_names, ' ')",
      ],
      1,
    );
    const params = [...search.params];
    const active = queryValue(req.query, 'active');
    let where = search.sql;
    if (active === 'true' || active === 'false') {
      params.push(active === 'true');
      where += ` AND accounts.active = $${params.length}`;
    }
    return this.read(req, 'settings', async (db) => {
      const from = `(
         SELECT DISTINCT ON (u.email)
           u.id::text AS id, u.email, u.name, u.active, u.preferred_language,
           p.code AS profile, p.name AS profile_name,
           COALESCE(roles.codes, CASE WHEN p.code IS NULL THEN ARRAY[]::text[] ELSE ARRAY[p.code] END) AS profiles,
           COALESCE(roles.names, CASE WHEN p.name IS NULL THEN ARRAY[]::text[] ELSE ARRAY[p.name] END) AS profile_names,
           w.position, w.base, w.employee_code,
           COALESCE(w.listings, ARRAY['crew']::text[]) AS listings
         FROM identity.users u
         LEFT JOIN identity.profiles p ON p.id = u.profile_id AND p.deleted_at IS NULL
         LEFT JOIN LATERAL (
           SELECT array_agg(pr.code ORDER BY pr.code) AS codes,
                  array_agg(pr.name ORDER BY pr.code) AS names
           FROM identity.user_profiles up
           JOIN identity.profiles pr ON pr.id = up.profile_id AND pr.deleted_at IS NULL
           WHERE up.user_id = u.id
         ) roles ON true
         LEFT JOIN crew.workers w
           ON w.deleted_at IS NULL AND w.email IS NOT NULL AND lower(w.email) = lower(u.email)
         WHERE u.deleted_at IS NULL
         ORDER BY u.email, w.employee_code
       ) accounts`;
      return pagedSelect(db, {
        select: '*',
        from,
        where,
        order: 'accounts.name',
        params,
        page,
      });
    });
  }

  createUser(
    req: HaveRequest,
    body: { name?: string; email?: string; password?: string; profile?: string; profiles?: unknown; listings?: unknown },
  ) {
    const data = normalizeNewUser(body);
    return this.read(req, 'settings', async (db) => {
      const profileRows = await this.profileRows(db, data.profiles);
      try {
        const { rows } = await db.query(
          `INSERT INTO identity.users (email, password_hash, name, profile_id, active)
           VALUES ($1, $2, $3, $4, true)
           RETURNING id::text AS id, email, name, active`,
          [data.email, hashPassword(data.password), data.name, profileRows[0].id],
        );
        await this.replaceUserProfiles(db, rows[0].id, profileRows.map((row) => row.id));
        const workerId = await trainingOps.syncDirectoryListings(db, {
          email: data.email,
          name: data.name,
          listings: data.listings,
        });
        await this.writeSettingsAudit(db, req.user?.sub ?? '', 'user.create', data.email, null, {
          name: data.name,
          profiles: data.profiles,
          listings: data.listings,
          active: true,
        });
        return { ...rows[0], profile: data.profile, profiles: data.profiles, listings: data.listings, workerId };
      } catch (err) {
        mapPgUnique(err, 'Email already exists');
      }
    });
  }

  updateUser(
    req: HaveRequest,
    email: string,
    body: { name?: string; profile?: string; profiles?: unknown; active?: boolean; password?: string; listings?: unknown },
  ) {
    const data = normalizeUserUpdate(body);
    const target = email.trim();
    if (!target) throw new BadRequestException('email is required');
    return this.read(req, 'settings', async (db) => {
      const profileRows = await this.profileRows(db, data.profiles);
      const current = await this.currentAccount(db, target);
      const wasAdmin = current.profiles.includes('admin') && current.active === true;
      if (
        !keepsAnActiveAdmin({
          targetIsActiveAdmin: wasAdmin,
          activeAdminCount: await this.countActiveAdmins(db),
          willBeActiveAdmin: data.profiles.includes('admin') && data.active,
        })
      ) {
        throw new BadRequestException('The company must keep an active administrator');
      }
      await db.query(
        `UPDATE identity.users
         SET name = $2, profile_id = $3, active = $4,
             password_hash = CASE WHEN $5::text IS NULL THEN password_hash ELSE $5 END
         WHERE lower(email) = lower($1) AND deleted_at IS NULL`,
        [target, data.name, profileRows[0].id, data.active, data.password ? hashPassword(data.password) : null],
      );
      await this.replaceUserProfiles(db, current.id, profileRows.map((row) => row.id));
      if (data.listings) {
        await trainingOps.syncDirectoryListings(db, {
          email: target,
          name: data.name,
          listings: data.listings,
        });
      }
      await this.writeSettingsAudit(
        db,
        req.user?.sub ?? '',
        'user.update',
        target,
        { name: current.name, profiles: current.profiles, active: current.active },
        {
          name: data.name,
          profiles: data.profiles,
          active: data.active,
          listings: data.listings,
          passwordChanged: Boolean(data.password),
        },
      );
      return {
        id: current.id,
        email: target,
        name: data.name,
        active: data.active,
        profile: data.profile,
        profiles: data.profiles,
        listings: data.listings,
      };
    });
  }

  private canPublish(req: HaveRequest) {
    return canPublishRoster(profilesOf(req));
  }

  reviewCrewDocument(req: HaveRequest, documentId: string, body: { decision?: string; note?: string }) {
    const decision = body.decision === 'reject' ? 'rejected' : 'accepted';
    return this.read(req, 'crew', async (db) => {
      const current = await db.query(
        `SELECT d.id, d.worker_id, d.category, d.effective_on::text AS effective_on, d.replaces_id,
                w.email, w.team
         FROM crew.worker_documents d
         JOIN crew.workers w ON w.id = d.worker_id AND w.deleted_at IS NULL
         WHERE d.id = $1 AND d.deleted_at IS NULL`,
        [documentId],
      );
      if (!current.rows[0]) throw new NotFoundException('Document not found');
      if (
        !canReviewCrewDocument(
          profilesOf(req),
          req.user?.sub ?? '',
          String(current.rows[0].email ?? ''),
          String(current.rows[0].team ?? ''),
        )
      ) {
        throw new ForbiddenException('This profile cannot review that document');
      }
      const today = new Date().toISOString().slice(0, 10);
      const supersedes = supersedeTarget({
        decision,
        replacesId: (current.rows[0].replaces_id as string | null) ?? null,
        effectiveOn: current.rows[0].effective_on as string | null,
        today,
      });
      if (supersedes) {
        await db.query(
          `UPDATE crew.worker_documents SET review_status = 'superseded' WHERE id = $1 AND deleted_at IS NULL`,
          [supersedes],
        );
      }
      const { rows } = await db.query(
        `UPDATE crew.worker_documents
         SET review_status = $2, review_note = $3, supersedes_id = $4
         WHERE id = $1
         RETURNING id, review_status, review_note`,
        [documentId, decision, body.note?.trim() || null, supersedes],
      );
      return rows[0];
    });
  }

  publishAssignment(req: HaveRequest, assignmentId: string) {
    if (!this.canPublish(req)) throw new ForbiddenException('This profile cannot publish the roster');
    const visible = this.visibility(req, 2);
    return this.read(req, 'crew', async (db) => {
      const current = await db.query(
        `SELECT a.id, a.publication_status
         FROM crew.assignments a
         JOIN crew.workers w ON w.id = a.worker_id
         WHERE a.id = $1 AND a.deleted_at IS NULL AND ${visible.sql}`,
        [assignmentId, ...visible.params],
      );
      if (!current.rows[0]) throw new NotFoundException('Assignment not found');
      const change = await db.query(
        `SELECT id, proposed_activity, proposed_starts_at, proposed_ends_at
         FROM crew.change_requests
         WHERE assignment_id = $1 AND status = 'approved' AND applied_at IS NULL AND deleted_at IS NULL
         ORDER BY id DESC LIMIT 1`,
        [assignmentId],
      );
      const decision = publicationAfterPublish(String(current.rows[0].publication_status ?? ''), Boolean(change.rows[0]));
      if (change.rows[0]) {
        await db.query(
          `UPDATE crew.assignments SET
             activity = COALESCE($2, activity),
             starts_at = COALESCE($3, starts_at),
             ends_at = COALESCE($4, ends_at),
             publication_status = $5
           WHERE id = $1`,
          [
            assignmentId,
            change.rows[0].proposed_activity,
            change.rows[0].proposed_starts_at,
            change.rows[0].proposed_ends_at,
            decision.status,
          ],
        );
        await db.query(`UPDATE crew.change_requests SET applied_at = now() WHERE id = $1`, [change.rows[0].id]);
      } else if (decision.changed) {
        await db.query(`UPDATE crew.assignments SET publication_status = $2 WHERE id = $1`, [assignmentId, decision.status]);
      }
      return { id: assignmentId, publication_status: decision.status, changed: decision.changed, appliedChange: decision.appliedChange };
    });
  }

  requestAssignmentChange(
    req: HaveRequest,
    assignmentId: string,
    body: { reason?: string; activity?: string; startsAt?: string; endsAt?: string },
  ) {
    if (canPublishRoster(profilesOf(req))) {
      throw new ForbiddenException('This profile edits the roster. It does not request a change.');
    }
    const reason = body.reason?.trim() ?? '';
    if (!reason) throw new BadRequestException('A reason is required');
    const visible = this.visibility(req, 2);
    return this.read(req, 'crew', async (db) => {
      const current = await db.query(
        `SELECT a.id, a.worker_id
         FROM crew.assignments a
         JOIN crew.workers w ON w.id = a.worker_id
         WHERE a.id = $1 AND a.deleted_at IS NULL AND ${visible.sql}`,
        [assignmentId, ...visible.params],
      );
      if (!current.rows[0]) throw new NotFoundException('Assignment not found');
      const { rows } = await db.query(
        `INSERT INTO crew.change_requests (
           assignment_id, worker_id, requested_by, proposed_activity, proposed_starts_at, proposed_ends_at, reason
         )
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7)
         RETURNING id, status`,
        [
          assignmentId,
          current.rows[0].worker_id,
          req.user?.sub ?? 'unknown',
          body.activity?.trim() || null,
          body.startsAt || null,
          body.endsAt || null,
          reason,
        ],
      );
      return rows[0];
    });
  }

  reviewChangeRequest(req: HaveRequest, requestId: string, body: { decision?: string; note?: string }) {
    if (!this.canPublish(req)) throw new ForbiddenException('This profile cannot review a change');
    const decision = body.decision === 'reject' ? 'rejected' : body.decision === 'cancel' ? 'cancelled' : 'approved';
    return this.read(req, 'crew', async (db) => {
      const { rows } = await db.query(
        `UPDATE crew.change_requests
         SET status = $2, reviewed_by = $3, review_note = $4
         WHERE id = $1 AND deleted_at IS NULL AND status = 'requested'
         RETURNING id, assignment_id, status`,
        [requestId, decision, req.user?.sub ?? null, body.note?.trim() || null],
      );
      if (!rows[0]) throw new NotFoundException('Change request not found');
      return rows[0];
    });
  }

  addPreviousExperience(
    req: HaveRequest,
    workerId: string,
    body: {
      origin?: string;
      flightMinutes?: number;
      asOf?: string;
      functionCode?: string;
      registration?: string;
      note?: string;
      category?: string;
      nightMinutes?: number;
      instrumentMinutes?: number;
    },
  ) {
    const origin = body.origin?.trim() ?? '';
    const minutes = normalizePreviousMinutes({
      category: body.category,
      totalMinutes: Number(body.flightMinutes ?? 0),
      nightMinutes: body.nightMinutes ?? 0,
      instrumentMinutes: body.instrumentMinutes ?? 0,
      asOf: body.asOf,
      today: new Date().toISOString().slice(0, 10),
    });
    if (!origin) throw new BadRequestException('origin and flightMinutes are required');
    const visible = this.visibility(req, 2);
    return this.read(req, 'crew', async (db) => {
      const worker = await db.query(
        `SELECT w.id FROM crew.workers w WHERE w.id = $1 AND w.deleted_at IS NULL AND ${visible.sql}`,
        [workerId, ...visible.params],
      );
      if (!worker.rows[0]) throw new NotFoundException('Worker not found');
      const { rows } = await db.query(
        `INSERT INTO crew.previous_experience (
           worker_id, origin, function_code, registration, flight_minutes, as_of, note, review_status,
           category, night_minutes, instrument_minutes
         )
         VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11)
         RETURNING id, origin, flight_minutes, as_of::text AS as_of, review_status, category`,
        [
          workerId,
          origin,
          body.functionCode?.trim() || null,
          body.registration?.trim() || null,
          minutes.totalMinutes,
          minutes.asOf,
          body.note?.trim() || '',
          hasProfile(req, 'admin') ? 'accepted' : 'pending_review',
          minutes.category,
          minutes.nightMinutes,
          minutes.instrumentMinutes,
        ],
      );
      return rows[0];
    });
  }

  async crewPdf(req: HaveRequest, workerId: string, kind: string) {
    const detail = await this.crewDetail(req, workerId);
    if ((kind === 'profile' || kind === 'experience') && detail.fileAccess === false) {
      throw new ForbiddenException('This profile cannot export that file');
    }
    const name = String(detail.full_name ?? '');
    if (kind === 'schedule') {
      const lines = (detail.assignments as { activity: string; starts_at: string; publication_status: string; flight_code: string | null }[]).map(
        (row) => `${row.publication_status} ${row.starts_at} ${row.activity} ${row.flight_code ?? ''}`,
      );
      return simplePdf(`Schedule ${name}`, lines);
    }
    if (kind === 'experience') {
      const report = detail.experienceReport as {
        flightMinutes: number;
        blockMinutes: number;
        creditedMinutes: number;
        simulatorMinutes: number;
        windows: { months: number; flightMinutes: number }[];
        byMonth?: { month: string; flightMinutes: number; simulatorMinutes: number }[];
        byRegistration?: { registration: string; minutes: number }[];
        byFunction?: { functionCode: string; minutes: number }[];
        partialHistory: boolean;
      };
      const lines = [
        `Flight minutes ${report.flightMinutes}`,
        `Block minutes ${report.blockMinutes}`,
        `Credited minutes ${report.creditedMinutes}`,
        `Simulator minutes ${report.simulatorMinutes}`,
        ...report.windows.map((row) => `${row.months} months ${row.flightMinutes}`),
        ...(report.byMonth ?? []).map((row) => `${row.month} flight ${row.flightMinutes} simulator ${row.simulatorMinutes}`),
        ...(report.byRegistration ?? []).map((row) => `${row.registration} ${row.minutes}`),
        ...(report.byFunction ?? []).map((row) => `${row.functionCode} ${row.minutes}`),
        report.partialHistory ? 'Partial history: undated balance is not spread across months' : 'History dated',
      ];
      return simplePdf(`Experience ${name}`, lines);
    }
    const lines = [
      `${detail.employee_code} ${detail.position} ${detail.base} ${detail.team}`,
      `License ${detail.license_number ?? ''} expires ${detail.license_expires ?? ''}`,
      `Medical fit ${String(detail.medical_fit)}`,
      ...((detail.documents as { category: string; title: string; review_status: string; validity: string }[]) ?? []).map(
        (row) => `${row.category} ${row.title} ${row.review_status} ${row.validity}`,
      ),
    ];
    return simplePdf(`Profile ${name}`, lines);
  }

  documentOrder(req: HaveRequest) {
    return this.read(req, 'crew', async (db) => {
      const { rows } = await db.query(`SELECT categories FROM crew.document_order WHERE id = 1`);
      return { categories: (rows[0]?.categories as string[] | undefined) ?? ['identity', 'travel', 'license', 'instructor', 'language', 'medical', 'training', 'uniform', 'other'] };
    });
  }

  saveDocumentOrder(req: HaveRequest, categories: string[]) {
    if (!hasProfile(req, 'admin')) throw new ForbiddenException('Only an administrator saves the document order');
    const order = normalizeDocumentOrder(categories);
    return this.read(req, 'crew', async (db) => {
      await db.query(
        `INSERT INTO crew.document_order (id, categories) VALUES (1, $1)
         ON CONFLICT (id) DO UPDATE SET categories = EXCLUDED.categories`,
        [order],
      );
      return { categories: order };
    });
  }

  createStandbyRotation(
    req: HaveRequest,
    body: {
      from?: string;
      to?: string;
      weekdays?: number[];
      place?: string;
      people?: string[];
      shifts?: { activity?: string; start?: string; end?: string }[];
      batchId?: string;
      preview?: boolean;
      acknowledgeConflicts?: boolean;
    },
  ) {
    if (!this.canPublish(req)) throw new ForbiddenException('This profile cannot draft a standby rotation');
    const slots = buildStandbyRotation({
      from: body.from ?? '',
      to: body.to ?? '',
      weekdays: body.weekdays,
      place: body.place ?? '',
      people: body.people ?? [],
      shifts: (body.shifts ?? []).map((shift) => ({
        activity: shift.activity ?? '',
        start: shift.start ?? '',
        end: shift.end ?? '',
      })),
    });
    return this.read(req, 'crew', async (db) => {
      const preview = await this.withDutyOverlaps(db, slots);
      if (body.preview) return { preview: true, slots: preview };
      const blocked = preview.some((slot) => slot.overlaps.length > 0);
      if (blocked && !body.acknowledgeConflicts) {
        throw new BadRequestException('Confirma los solapes antes de guardar');
      }
      const batchId = body.batchId?.trim() || '';
      if (!batchId) throw new BadRequestException('A batch id is required');
      const existing = await db.query(
        `SELECT id FROM crew.assignments WHERE batch_id = $1 AND deleted_at IS NULL`,
        [batchId],
      );
      if (existing.rows.length) return { created: 0, alreadySaved: true };
      await db.query('BEGIN');
      try {
        for (const slot of slots) {
          await db.query(
            `INSERT INTO crew.assignments (
               worker_id, activity, starts_at, ends_at, notes, publication_status, batch_id
             )
             VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5, 'draft', $6)`,
            [slot.workerId, slot.activity, slot.startsAt, slot.endsAt, slot.place, batchId],
          );
        }
        await db.query('COMMIT');
      } catch (err) {
        await db.query('ROLLBACK');
        throw err;
      }
      return { created: slots.length, alreadySaved: false };
    });
  }

  createFlightTeam(
    req: HaveRequest,
    body: {
      flightCode?: string;
      startsAt?: string;
      endsAt?: string;
      route?: string;
      members?: { workerId?: string; role?: string }[];
      preview?: boolean;
      acknowledgeConflicts?: boolean;
    },
  ) {
    if (!this.canPublish(req)) throw new ForbiddenException('This profile cannot save a flight crew');
    const members = (body.members ?? []).map((member) => ({
      workerId: member.workerId ?? '',
      role: member.role ?? '',
    }));
    assertFlightTeam(members);
    const flightCode = body.flightCode?.trim().toUpperCase() ?? '';
    const startsAt = body.startsAt?.trim() ?? '';
    const endsAt = body.endsAt?.trim() ?? '';
    if (!flightCode || !startsAt || !endsAt) throw new BadRequestException('Flight, start and end are required');
    assertNotPlanningInThePast({ startsAt });
    return this.read(req, 'crew', async (db) => {
      const flight = await db.query(
        `SELECT f.code, a.registration FROM flights.flights f
         JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
         WHERE f.deleted_at IS NULL AND f.code = $1`,
        [flightCode],
      );
      if (!flight.rows[0]) throw new BadRequestException('Choose a flight that is already loaded');
      const proposed = members.map((member) => ({ workerId: member.workerId, startsAt, endsAt }));
      const preview = await this.withDutyOverlaps(db, proposed);
      const overlaps = preview.flatMap((slot) =>
        slot.overlaps.map((duty) => ({
          workerId: slot.workerId,
          fullName: duty.fullName ?? '',
          activity: duty.activity,
          startsAt: duty.startsAt,
          endsAt: duty.endsAt,
          flightCode: duty.flightCode ?? null,
        })),
      );
      if (body.preview) return { preview: true, overlaps };
      if (overlaps.length && !body.acknowledgeConflicts) {
        throw new BadRequestException('Confirma los solapes antes de guardar');
      }
      const groupId = crypto.randomUUID();
      await db.query('BEGIN');
      try {
        for (const member of members) {
          await db.query(
            `INSERT INTO crew.assignments (
               worker_id, activity, starts_at, ends_at, flight_code, aircraft_registration,
               route, duty_function, flight_group_id, publication_status
             )
             VALUES ($1, 'Flight Duty', $2::timestamptz, $3::timestamptz, $4, $5, $6, $7, $8, 'draft')`,
            [
              member.workerId,
              startsAt,
              endsAt,
              flightCode,
              flight.rows[0].registration,
              body.route?.trim() || null,
              member.role,
              groupId,
            ],
          );
        }
        await db.query('COMMIT');
      } catch (err) {
        await db.query('ROLLBACK');
        throw err;
      }
      return { flightGroupId: groupId, saved: members.length };
    });
  }

  private async withDutyOverlaps<T extends DutyInterval>(db: PoolClient, proposed: T[]) {
    const empty = proposed.map((slot) => ({ ...slot, fullName: '', overlaps: [] as { workerId: string; fullName: string; activity: string; startsAt: string; endsAt: string; flightCode: string | null }[] }));
    if (!proposed.length) return empty;
    const ids = [...new Set(proposed.map((slot) => slot.workerId).filter(Boolean))];
    const starts = proposed.map((slot) => Date.parse(slot.startsAt)).filter((value) => !Number.isNaN(value));
    const ends = proposed.map((slot) => Date.parse(slot.endsAt)).filter((value) => !Number.isNaN(value));
    if (!ids.length || !starts.length || !ends.length) return empty;
    const from = new Date(Math.min(...starts)).toISOString();
    const to = new Date(Math.max(...ends)).toISOString();
    const names = await db.query(
      `SELECT id::text AS id, full_name FROM crew.workers WHERE deleted_at IS NULL AND id = ANY($1::uuid[])`,
      [ids],
    );
    const nameOf = new Map(names.rows.map((row) => [String(row.id), String(row.full_name ?? '')]));
    const duties = await db.query(
      `SELECT a.worker_id::text AS worker_id, w.full_name, a.activity,
              a.starts_at::text AS starts_at, a.ends_at::text AS ends_at, a.flight_code
       FROM crew.assignments a
       JOIN crew.workers w ON w.id = a.worker_id AND w.deleted_at IS NULL
       WHERE a.deleted_at IS NULL
         AND a.schedule_status <> 'cancelled'
         AND a.worker_id = ANY($1::uuid[])
         AND a.starts_at < $3::timestamptz
         AND a.ends_at > $2::timestamptz`,
      [ids, from, to],
    );
    const existing = duties.rows.map((row) => ({
      workerId: String(row.worker_id),
      fullName: String(row.full_name ?? ''),
      activity: String(row.activity ?? ''),
      startsAt: String(row.starts_at ?? ''),
      endsAt: String(row.ends_at ?? ''),
      flightCode: (row.flight_code as string | null) ?? null,
    }));
    return dutyOverlaps(proposed, existing).map((slot) => ({
      ...slot,
      fullName: nameOf.get(slot.workerId) ?? slot.overlaps[0]?.fullName ?? '',
      overlaps: slot.overlaps.map((duty) => ({
        workerId: duty.workerId,
        fullName: duty.fullName ?? nameOf.get(duty.workerId) ?? '',
        activity: duty.activity,
        startsAt: duty.startsAt,
        endsAt: duty.endsAt,
        flightCode: duty.flightCode ?? null,
      })),
    }));
  }

  private writeTraining<T>(req: HaveRequest, fn: (db: PoolClient) => Promise<T>) {
    if (!canWriteTraining(profilesOf(req))) throw new ForbiddenException('Sin permiso de escritura en Formación');
    return this.read(req, 'training', fn);
  }

  trainingOverview(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.trainingOverview(db));
  }

  trainingPrograms(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listPrograms(db, this.page(req)));
  }

  createTrainingProgram(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createProgram(db, body));
  }

  updateTrainingProgram(req: HaveRequest, id: string, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.updateProgram(db, id, body));
  }

  trainingCourses(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listCourses(db, this.page(req)));
  }

  createTrainingCourse(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createCourse(db, body));
  }

  updateTrainingCourse(req: HaveRequest, id: string, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.updateCourse(db, id, body));
  }

  trainingParticipants(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listParticipants(db, this.page(req)));
  }

  createTrainingParticipant(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createParticipant(db, body));
  }

  trainingEnrollments(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listEnrollments(db, this.page(req)));
  }

  createTrainingEnrollment(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createEnrollment(db, body));
  }

  trainingSessions(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listSessions(db, this.page(req)));
  }

  createTrainingSession(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createSession(db, body));
  }

  updateTrainingSession(req: HaveRequest, id: string, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.updateSession(db, id, body));
  }

  trainingTemplates(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listTemplates(db, this.page(req)));
  }

  createTrainingTemplate(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createTemplate(db, body));
  }

  updateTrainingTemplate(req: HaveRequest, id: string, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.updateTemplate(db, id, body));
  }

  trainingAssessments(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listAssessments(db, this.page(req)));
  }

  createTrainingAssessment(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createAssessment(db, body));
  }

  trainingDocuments(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listDocuments(db, this.page(req)));
  }

  createTrainingDocument(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createDocument(db, body));
  }

  changeTrainingStatus(req: HaveRequest, table: string, kind: string, id: string, status: string) {
    return this.writeTraining(req, (db) =>
      trainingOps.changeStatus(db, table, kind, id, status, req.user?.sub ?? ''),
    );
  }

  scoreTrainingAssessment(req: HaveRequest, id: string, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.scoreAssessment(db, id, body));
  }

  trainingAttendance(req: HaveRequest) {
    const sessionId = queryValue(req.query, 'sessionId') || null;
    return this.read(req, 'training', (db) => trainingOps.listAttendance(db, this.page(req), sessionId));
  }

  upsertTrainingAttendance(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.upsertAttendance(db, body));
  }

  trainingMerit(req: HaveRequest) {
    const courseId = queryValue(req.query, 'courseId') || null;
    return this.read(req, 'training', (db) => trainingOps.listMerit(db, this.page(req), courseId));
  }

  trainingCertificates(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listCertificates(db, this.page(req)));
  }

  createTrainingCertificate(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createCertificate(db, body, req.user?.sub ?? ''));
  }

  trainingMaterials(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listMaterials(db, this.page(req)));
  }

  createTrainingMaterial(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createMaterial(db, body));
  }

  trainingCredits(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listCredits(db, this.page(req)));
  }

  trainingQuality(req: HaveRequest) {
    return this.read(req, 'training', (db) => trainingOps.listQuality(db, this.page(req)));
  }

  createTrainingQuality(req: HaveRequest, body: Record<string, unknown>) {
    return this.writeTraining(req, (db) => trainingOps.createQuality(db, body));
  }

  setPreferredLanguage(req: HaveRequest, language: string) {
    if (language !== 'en' && language !== 'es') {
      throw new BadRequestException('Language must be en or es');
    }
    const email = req.user?.sub;
    const slug = req.tenantSlug;
    if (!email || !slug) throw new BadRequestException('No session');
    // Available to every signed-in profile (not only Settings admins).
    return this.registry.withTenant(slug, async (db) => {
      const { rows } = await db.query(
        `UPDATE identity.users SET preferred_language = $2
         WHERE lower(email) = lower($1) AND deleted_at IS NULL
         RETURNING email, preferred_language`,
        [email, language],
      );
      if (!rows[0]) throw new NotFoundException('User not found');
      return rows[0];
    });
  }
}

function numberOrNull(value: unknown) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
