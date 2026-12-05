import { BadRequestException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { homeOpenSmsCount } from '../home-metrics';
import {
  alertKey,
  emptyTodayStats,
  fleetTechnical,
  homeModules,
  homeSystemStatus,
  homeTodayItems,
  parseHomeFilters,
  type HomeScope,
  type HomeTodayStats,
} from '../home.util';

type HomeInput = {
  profiles: string[];
  email: string;
  date: string;
  base: string;
};

const emptyCount = { rows: [{ total: 0 }] };
const emptyRows = { rows: [] as Record<string, unknown>[] };

export async function buildHome(db: PoolClient, input: HomeInput) {
  const filters = parseHomeFilters(input.date, input.base);
  const scope = homeModules(input.profiles);
  const email = input.email.trim();
  const horizon = filters.date;

  const [
    nextAssignment,
    crewCount,
    fleetRaw,
    bases,
    flights,
    flightsToday,
    servicesOpen,
    inspectionsDue,
    meetingsOpen,
    libraryCurrent,
    trainingUpcoming,
    reportsOpen,
    smsDocuments,
    expiringDocs,
    dueInspections,
    openFindings,
    restricted,
    workOrders,
    opsTasks,
    acks,
    recentFlights,
    recentFindings,
    recentMeetings,
    recentSessions,
  ] = await Promise.all([
    scope.crew && email
      ? db.query(
          `SELECT a.id, a.activity, a.starts_at, a.ends_at, a.flight_code, a.origin, a.destination,
                  a.aircraft_registration, a.route, w.full_name
           FROM crew.assignments a
           JOIN crew.workers w ON w.id = a.worker_id AND w.deleted_at IS NULL
           WHERE a.deleted_at IS NULL AND lower(w.email) = lower($1)
             AND a.ends_at >= now()
           ORDER BY a.starts_at
           LIMIT 1`,
          [email],
        )
      : Promise.resolve(emptyRows),
    scope.crew
      ? db.query(`SELECT count(*)::int AS total FROM crew.workers WHERE deleted_at IS NULL AND status = 'active'`)
      : Promise.resolve(emptyCount),
    scope.aircraft
      ? db.query(
          `SELECT
             count(*) FILTER (WHERE kind = 'aircraft')::int AS aircraft,
             count(*) FILTER (WHERE kind = 'simulator')::int AS simulators,
             count(*) FILTER (WHERE kind = 'aircraft' AND technical_status = 'in_service')::int AS in_service,
             count(*) FILTER (WHERE kind = 'aircraft' AND technical_status = 'in_maintenance')::int AS in_maintenance,
             count(*) FILTER (WHERE kind = 'aircraft' AND technical_status = 'restricted')::int AS restricted,
             count(*) FILTER (WHERE kind = 'aircraft' AND technical_status = 'unavailable')::int AS unavailable,
             count(*) FILTER (WHERE kind = 'aircraft' AND (technical_status = 'unknown' OR technical_status IS NULL))::int AS unknown,
             count(*) FILTER (WHERE kind = 'aircraft' AND movement = 'ground')::int AS ground,
             count(*) FILTER (WHERE kind = 'aircraft' AND movement = 'unknown')::int AS movement_unknown
           FROM aircraft.aircraft
           WHERE deleted_at IS NULL AND record_status <> 'archived'
             AND ($1 = '' OR base = $1)`,
          [filters.base],
        )
      : Promise.resolve({
          rows: [
            {
              aircraft: 0,
              simulators: 0,
              in_service: 0,
              in_maintenance: 0,
              restricted: 0,
              unavailable: 0,
              unknown: 0,
              ground: 0,
              movement_unknown: 0,
            },
          ],
        }),
    scope.aircraft
      ? db.query(
          `SELECT DISTINCT base FROM aircraft.aircraft
           WHERE deleted_at IS NULL AND record_status <> 'archived' AND base <> ''
           ORDER BY base`,
        )
      : Promise.resolve(emptyRows),
    scope.flights
      ? db.query(
          `SELECT f.id, f.code, f.origin, f.destination, f.status, f.eobt,
                  f.flight_date::text AS flight_date, a.registration, a.model
           FROM flights.flights f
           JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
           WHERE f.deleted_at IS NULL AND f.flight_date = $1::date
             AND ($2 = '' OR a.base = $2)
           ORDER BY f.eobt, f.code`,
          [horizon, filters.base],
        )
      : Promise.resolve(emptyRows),
    scope.flights
      ? db.query(
          `SELECT count(*)::int AS total
           FROM flights.flights f
           JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
           WHERE f.deleted_at IS NULL AND f.flight_date = $1::date
             AND ($2 = '' OR a.base = $2)`,
          [horizon, filters.base],
        )
      : Promise.resolve(emptyCount),
    scope.operations
      ? db.query(
          `SELECT count(*)::int AS total FROM ops.services
           WHERE deleted_at IS NULL AND status IN ('requested', 'confirmed', 'quoted')`,
        )
      : Promise.resolve(emptyCount),
    scope.maintenance
      ? db.query(
          `SELECT count(*)::int AS total FROM maint.inspections i
           JOIN aircraft.aircraft a ON a.id = i.aircraft_id AND a.deleted_at IS NULL
           WHERE i.deleted_at IS NULL AND i.status = 'due'
             AND ($1 = '' OR a.base = $1)`,
          [filters.base],
        )
      : Promise.resolve(emptyCount),
    scope.communication
      ? db.query(
          `SELECT count(*)::int AS total FROM comms.meetings
           WHERE deleted_at IS NULL AND status IN ('draft', 'scheduled')`,
        )
      : Promise.resolve(emptyCount),
    scope.library
      ? db.query(
          `SELECT count(*)::int AS total FROM library.documents
           WHERE deleted_at IS NULL AND status = 'current'`,
        )
      : Promise.resolve(emptyCount),
    scope.training
      ? db.query(
          `SELECT count(*)::int AS total FROM training.sessions
           WHERE deleted_at IS NULL AND status IN ('scheduled', 'confirmed')
             AND (ends_at IS NULL OR ends_at >= now())`,
        )
      : Promise.resolve(emptyCount),
    scope.smsFile
      ? db.query(`SELECT count(*)::int AS total FROM sms.reports WHERE deleted_at IS NULL AND status = 'open'`)
      : Promise.resolve(emptyCount),
    scope.sms && !scope.smsFile
      ? db.query(
          `SELECT id, title, created_at::text AS created_at
           FROM sms.documents
           WHERE deleted_at IS NULL AND status = 'approved' AND deidentified IS TRUE
           ORDER BY created_at DESC
           LIMIT 5`,
        )
      : Promise.resolve(emptyRows),
    scope.crew
      ? db.query(
          `SELECT d.id, d.title, d.expires_on::text AS expires_on, w.full_name, w.id AS worker_id
           FROM crew.worker_documents d
           JOIN crew.workers w ON w.id = d.worker_id AND w.deleted_at IS NULL
           WHERE d.deleted_at IS NULL AND d.expires_on IS NOT NULL
             AND d.expires_on BETWEEN $1::date AND ($1::date + 30)
           ORDER BY d.expires_on
           LIMIT 8`,
          [horizon],
        )
      : Promise.resolve(emptyRows),
    scope.maintenance
      ? db.query(
          `SELECT i.id, i.title, i.due_date::text AS due_date, a.registration
           FROM maint.inspections i
           JOIN aircraft.aircraft a ON a.id = i.aircraft_id AND a.deleted_at IS NULL
           WHERE i.deleted_at IS NULL AND i.status = 'due'
             AND ($1 = '' OR a.base = $1)
           ORDER BY i.due_date NULLS LAST
           LIMIT 8`,
          [filters.base],
        )
      : Promise.resolve(emptyRows),
    scope.maintenance
      ? db.query(
          `SELECT d.id, d.title, d.status, a.registration
           FROM maint.discrepancies d
           JOIN aircraft.aircraft a ON a.id = d.aircraft_id AND a.deleted_at IS NULL
           WHERE d.deleted_at IS NULL AND d.status IN ('open', 'deferred')
             AND ($1 = '' OR a.base = $1)
           ORDER BY d.title
           LIMIT 8`,
          [filters.base],
        )
      : Promise.resolve(emptyRows),
    scope.aircraft
      ? db.query(
          `SELECT id, registration, model, technical_status, movement, base
           FROM aircraft.aircraft
           WHERE deleted_at IS NULL AND record_status <> 'archived' AND technical_status = 'restricted'
             AND ($1 = '' OR base = $1)
           ORDER BY registration
           LIMIT 8`,
          [filters.base],
        )
      : Promise.resolve(emptyRows),
    scope.maintenance && email
      ? db.query(
          `SELECT w.id, w.title, w.status, a.registration
           FROM maint.work_orders w
           JOIN aircraft.aircraft a ON a.id = w.aircraft_id AND a.deleted_at IS NULL
           WHERE w.deleted_at IS NULL AND w.status <> 'done'
             AND lower(w.assigned_to) = lower($1)
           ORDER BY w.title
           LIMIT 8`,
          [email],
        )
      : Promise.resolve(emptyRows),
    scope.operations && email
      ? db.query(
          `SELECT id, title, due_on::text AS due_on, status
           FROM ops.tasks
           WHERE deleted_at IS NULL AND status NOT IN ('completed', 'cancelled')
             AND lower(responsible) = lower($1)
           ORDER BY due_on NULLS LAST
           LIMIT 8`,
          [email],
        )
      : Promise.resolve(emptyRows),
    email
      ? db.query(`SELECT alert_key FROM home.acknowledgments WHERE lower(actor_email) = lower($1)`, [email])
      : Promise.resolve(emptyRows),
    scope.flights
      ? db.query(
          `SELECT f.code, f.origin, f.destination, f.status, f.flight_date::text AS at
           FROM flights.flights f
           WHERE f.deleted_at IS NULL
           ORDER BY f.flight_date DESC, f.eobt DESC
           LIMIT 5`,
        )
      : Promise.resolve(emptyRows),
    scope.maintenance
      ? db.query(
          `SELECT d.title, a.registration, d.status
           FROM maint.discrepancies d
           JOIN aircraft.aircraft a ON a.id = d.aircraft_id AND a.deleted_at IS NULL
           WHERE d.deleted_at IS NULL
           ORDER BY d.title
           LIMIT 5`,
        )
      : Promise.resolve(emptyRows),
    scope.communication
      ? db.query(
          `SELECT title, starts_at::text AS at, status
           FROM comms.meetings
           WHERE deleted_at IS NULL
           ORDER BY starts_at DESC
           LIMIT 5`,
        )
      : Promise.resolve(emptyRows),
    scope.training
      ? db.query(
          `SELECT title, starts_at::text AS at, status
           FROM training.sessions
           WHERE deleted_at IS NULL
           ORDER BY starts_at DESC NULLS LAST
           LIMIT 5`,
        )
      : Promise.resolve(emptyRows),
  ]);

  const fleetRow = fleetRaw.rows[0] as Record<string, number> | undefined;
  const aircraftTotal = fleetRow?.aircraft ?? 0;
  const technical = fleetTechnical(
    {
      in_service: fleetRow?.in_service ?? 0,
      in_maintenance: fleetRow?.in_maintenance ?? 0,
      restricted: fleetRow?.restricted ?? 0,
      unavailable: fleetRow?.unavailable ?? 0,
      unknown: fleetRow?.unknown ?? 0,
    },
    aircraftTotal,
  );

  const acknowledged = new Set(
    (acks.rows as { alert_key: string }[]).map((row) => row.alert_key),
  );
  const alerts: {
    key: string;
    type: string;
    module: string;
    title: string;
    subject: string;
    dueOn: string | null;
    acknowledged: boolean;
  }[] = [];

  for (const row of expiringDocs.rows as { id: string; title: string; full_name: string; expires_on: string }[]) {
    const key = alertKey('crew-document', row.id);
    alerts.push({
      key,
      type: 'document',
      module: 'crew',
      title: row.title,
      subject: row.full_name,
      dueOn: row.expires_on,
      acknowledged: acknowledged.has(key),
    });
  }
  for (const row of dueInspections.rows as { id: string; title: string; registration: string; due_date: string | null }[]) {
    const key = alertKey('inspection', row.id);
    alerts.push({
      key,
      type: 'maintenance',
      module: 'maintenance',
      title: row.title,
      subject: row.registration,
      dueOn: row.due_date,
      acknowledged: acknowledged.has(key),
    });
  }
  for (const row of openFindings.rows as { id: string; title: string; registration: string }[]) {
    const key = alertKey('discrepancy', row.id);
    alerts.push({
      key,
      type: 'discrepancy',
      module: 'maintenance',
      title: row.title,
      subject: row.registration,
      dueOn: null,
      acknowledged: acknowledged.has(key),
    });
  }
  for (const row of restricted.rows as { id: string; registration: string; model: string }[]) {
    const key = alertKey('restricted', row.id);
    alerts.push({
      key,
      type: 'restriction',
      module: 'aircraft',
      title: row.registration,
      subject: row.model,
      dueOn: null,
      acknowledged: acknowledged.has(key),
    });
  }

  const tasks = [
    ...(workOrders.rows as { id: string; title: string; registration: string; status: string }[]).map((row) => ({
      id: row.id,
      module: 'maintenance',
      title: row.title,
      subject: row.registration,
      status: row.status,
    })),
    ...(opsTasks.rows as { id: string; title: string; due_on: string | null; status: string }[]).map((row) => ({
      id: row.id,
      module: 'operations',
      title: row.title,
      subject: row.due_on ?? '',
      status: row.status,
    })),
  ];

  const activity: { at: string; kind: string; module: string; text: string }[] = [];
  for (const row of recentFlights.rows as { code: string; origin: string; destination: string; status: string; at: string }[]) {
    activity.push({
      at: row.at,
      kind: 'flight',
      module: 'flights',
      text: `${row.code} ${row.origin} → ${row.destination} · ${row.status}`,
    });
  }
  for (const row of recentFindings.rows as { title: string; registration: string; status: string }[]) {
    activity.push({
      at: horizon,
      kind: 'maintenance',
      module: 'maintenance',
      text: `${row.registration} · ${row.title}`,
    });
  }
  for (const row of recentMeetings.rows as { title: string; at: string }[]) {
    activity.push({ at: row.at, kind: 'communication', module: 'communication', text: row.title });
  }
  for (const row of recentSessions.rows as { title: string; at: string | null }[]) {
    activity.push({
      at: row.at ?? horizon,
      kind: 'training',
      module: 'training',
      text: row.title,
    });
  }
  activity.sort((a, b) => b.at.localeCompare(a.at));

  const counts: Record<string, number | null> = {};
  if (scope.crew) counts.crew = crewCount.rows[0]?.total ?? 0;
  if (scope.aircraft) counts.aircraft = aircraftTotal;
  if (scope.flights) counts.flightsToday = flightsToday.rows[0]?.total ?? 0;
  if (scope.operations) counts.serviceRequests = servicesOpen.rows[0]?.total ?? 0;
  if (scope.maintenance) counts.maintenanceDue = inspectionsDue.rows[0]?.total ?? 0;
  if (scope.communication) counts.communication = meetingsOpen.rows[0]?.total ?? 0;
  if (scope.library) counts.library = libraryCurrent.rows[0]?.total ?? 0;
  if (scope.training) counts.training = trainingUpcoming.rows[0]?.total ?? 0;
  const smsOpen = homeOpenSmsCount(input.profiles, reportsOpen.rows[0]?.total ?? 0);
  if (smsOpen != null) counts.openSmsReports = smsOpen;

  const next = nextAssignment.rows[0] as
    | {
        id: string;
        activity: string;
        starts_at: string;
        ends_at: string;
        flight_code: string | null;
        origin: string | null;
        destination: string | null;
        aircraft_registration: string | null;
        route: string | null;
      }
    | undefined;

  const system = homeSystemStatus({ internalOk: true, tracking: false, weather: false });
  const today = homeTodayItems(
    scope,
    await collectTodayStats(db, scope, filters, email, fleetRow?.restricted ?? 0),
  );

  return {
    updatedAt: new Date().toISOString(),
    date: filters.date,
    base: filters.base,
    bases: (bases.rows as { base: string }[]).map((row) => row.base),
    available: {
      crew: scope.crew,
      aircraft: scope.aircraft,
      flights: scope.flights,
      operations: scope.operations,
      maintenance: scope.maintenance,
      communication: scope.communication,
      sms: scope.sms,
      library: scope.library,
      training: scope.training,
      smsFile: scope.smsFile,
    },
    nextAssignment: next
      ? {
          id: next.id,
          activity: next.activity,
          startsAt: next.starts_at,
          endsAt: next.ends_at,
          flightCode: next.flight_code,
          origin: next.origin,
          destination: next.destination,
          registration: next.aircraft_registration,
          route: next.route,
        }
      : null,
    counts,
    today,
    flights: flights.rows,
    fleet: {
      total: aircraftTotal,
      simulators: fleetRow?.simulators ?? 0,
      technical: technical.groups,
      unknownTechnical: technical.unknown,
      movement: {
        ground: fleetRow?.ground ?? 0,
        unknown: fleetRow?.movement_unknown ?? 0,
      },
    },
    alerts,
    tasks,
    activity: activity.slice(0, 8),
    smsPublished: smsDocuments.rows,
    systemStatus: system,
    openReports: smsOpen,
    dueInspections: inspectionsDue.rows[0]?.total ?? 0,
  };
}

function asCount(row: { total?: number } | undefined) {
  return row?.total ?? 0;
}

async function collectTodayStats(
  db: PoolClient,
  scope: HomeScope,
  filters: { date: string; base: string },
  email: string,
  restricted: number,
): Promise<HomeTodayStats> {
  const stats = emptyTodayStats();
  stats.restricted = restricted;
  const jobs: Promise<void>[] = [];

  if (scope.flights) {
    jobs.push(
      (async () => {
        const [status, fpl, log] = await Promise.all([
          db.query(
            `SELECT
               count(*) FILTER (WHERE f.status = 'planned')::int AS planned,
               count(*) FILTER (WHERE f.status = 'assigned')::int AS assigned,
               count(*) FILTER (WHERE f.status = 'ready')::int AS ready,
               count(*) FILTER (WHERE f.status = 'departed')::int AS departed,
               count(*) FILTER (WHERE f.status = 'arrived')::int AS arrived,
               count(*) FILTER (WHERE f.status = 'cancelled')::int AS cancelled,
               count(*) FILTER (
                 WHERE f.status NOT IN ('planned', 'assigned', 'ready', 'departed', 'arrived', 'cancelled')
               )::int AS other
             FROM flights.flights f
             JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
             WHERE f.deleted_at IS NULL AND f.flight_date = $1::date
               AND ($2 = '' OR a.base = $2)`,
            [filters.date, filters.base],
          ),
          db.query(
            `SELECT count(*)::int AS total
             FROM flights.flights f
             JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
             LEFT JOIN flights.flight_plans p ON p.flight_id = f.id
             WHERE f.deleted_at IS NULL AND f.flight_date = $1::date
               AND ($2 = '' OR a.base = $2)
               AND f.status <> 'cancelled'
               AND (p.id IS NULL OR p.presentation_status NOT IN ('presented', 'accepted'))`,
            [filters.date, filters.base],
          ),
          db.query(
            `SELECT count(*)::int AS total
             FROM flights.flights f
             JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
             LEFT JOIN flights.logs l ON l.flight_id = f.id
             WHERE f.deleted_at IS NULL AND f.flight_date = $1::date
               AND ($2 = '' OR a.base = $2)
               AND f.status = 'arrived'
               AND (l.id IS NULL OR l.review_status NOT IN ('confirmed', 'reviewed'))`,
            [filters.date, filters.base],
          ),
        ]);
        const row = status.rows[0] as HomeTodayStats['flights'] | undefined;
        stats.flights = {
          planned: row?.planned ?? 0,
          assigned: row?.assigned ?? 0,
          ready: row?.ready ?? 0,
          departed: row?.departed ?? 0,
          arrived: row?.arrived ?? 0,
          cancelled: row?.cancelled ?? 0,
          other: row?.other ?? 0,
        };
        stats.fplPending = asCount(fpl.rows[0]);
        stats.logPending = asCount(log.rows[0]);
      })(),
    );
  }

  if (scope.crew) {
    jobs.push(
      db
        .query(
          `SELECT count(*)::int AS total
           FROM crew.assignments a
           WHERE a.deleted_at IS NULL
             AND a.starts_at::date = $1::date
             AND a.activity ~* 'flight|duty'
             AND a.activity !~* 'rest|day.?off'
             AND (a.aircraft_registration IS NULL OR btrim(a.aircraft_registration) = '')`,
          [filters.date],
        )
        .then((result) => {
          stats.unlinkedDuties = asCount(result.rows[0]);
        }),
    );
  }

  if (scope.maintenance) {
    jobs.push(
      (async () => {
        const [findings, horizon, mxLog] = await Promise.all([
          db.query(
            `SELECT
               count(*) FILTER (WHERE d.status = 'open')::int AS open,
               count(*) FILTER (WHERE d.status = 'deferred')::int AS deferred
             FROM maint.discrepancies d
             JOIN aircraft.aircraft a ON a.id = d.aircraft_id AND a.deleted_at IS NULL
             WHERE d.deleted_at IS NULL AND d.status IN ('open', 'deferred')
               AND ($1 = '' OR a.base = $1)`,
            [filters.base],
          ),
          db.query(
            `SELECT count(*)::int AS total
             FROM maint.inspections i
             JOIN aircraft.aircraft a ON a.id = i.aircraft_id AND a.deleted_at IS NULL
             WHERE i.deleted_at IS NULL
               AND i.status IN ('scheduled', 'due')
               AND i.due_date IS NOT NULL
               AND i.due_date BETWEEN $1::date AND ($1::date + 7)
               AND ($2 = '' OR a.base = $2)`,
            [filters.date, filters.base],
          ),
          db.query(
            `SELECT count(*)::int AS total
             FROM flights.logs l
             JOIN flights.flights f ON f.id = l.flight_id AND f.deleted_at IS NULL
             JOIN aircraft.aircraft a ON a.id = f.aircraft_id AND a.deleted_at IS NULL
             WHERE f.flight_date = $1::date
               AND ($2 = '' OR a.base = $2)
               AND l.mx_review_status <> 'reviewed'`,
            [filters.date, filters.base],
          ),
        ]);
        const finding = findings.rows[0] as { open?: number; deferred?: number } | undefined;
        stats.discrepanciesOpen = finding?.open ?? 0;
        stats.discrepanciesDeferred = finding?.deferred ?? 0;
        stats.inspectionsHorizon = asCount(horizon.rows[0]);
        stats.mxLogPending = asCount(mxLog.rows[0]);
      })(),
    );
  }

  if (scope.operations) {
    jobs.push(
      db
        .query(
          `SELECT
             count(*) FILTER (WHERE status IN ('submitted', 'under_review'))::int AS to_review,
             count(*) FILTER (
               WHERE status = 'returned' AND ($1 <> '') AND lower(author_email) = lower($1)
             )::int AS returned
           FROM ops.expenses
           WHERE deleted_at IS NULL`,
          [email],
        )
        .then((result) => {
          const row = result.rows[0] as { to_review?: number; returned?: number } | undefined;
          stats.expensesToReview = row?.to_review ?? 0;
          stats.expensesReturned = row?.returned ?? 0;
        }),
    );
  }

  if (scope.communication && email) {
    jobs.push(
      db
        .query(
          `SELECT count(*)::int AS total
           FROM comms.minutes m
           WHERE m.deleted_at IS NULL
             AND m.status = 'pending_acknowledgments'
             AND lower($1) = ANY (m.attendees)
             AND NOT EXISTS (
               SELECT 1 FROM comms.acknowledgments a
               WHERE a.minutes_id = m.id
                 AND a.deleted_at IS NULL
                 AND lower(a.author_email) = lower($1)
             )`,
          [email],
        )
        .then((result) => {
          stats.minutesToAck = asCount(result.rows[0]);
        }),
    );
  }

  if (scope.library) {
    jobs.push(
      db
        .query(
          `SELECT count(*)::int AS total
           FROM library.documents
           WHERE deleted_at IS NULL AND status = 'under_review'`,
        )
        .then((result) => {
          stats.libraryReview = asCount(result.rows[0]);
        }),
    );
  }

  if (scope.training) {
    jobs.push(
      db
        .query(
          `SELECT count(*)::int AS total
           FROM training.sessions
           WHERE deleted_at IS NULL AND status = 'in_progress'`,
        )
        .then((result) => {
          stats.trainingToSign = asCount(result.rows[0]);
        }),
    );
  }

  if (scope.smsFile) {
    jobs.push(
      db
        .query(
          `SELECT count(*)::int AS total
           FROM sms.actions
           WHERE deleted_at IS NULL
             AND status <> 'closed'
             AND due_on IS NOT NULL
             AND due_on < $1::date`,
          [filters.date],
        )
        .then((result) => {
          stats.smsActionsOverdue = asCount(result.rows[0]);
        }),
    );
  }

  await Promise.all(jobs);
  return stats;
}

export async function acknowledgeAlert(db: PoolClient, email: string, key: string) {
  const alert = key.trim();
  if (!alert || alert.length > 200 || !alert.includes(':')) {
    throw new BadRequestException('Unknown alert');
  }
  const actor = email.trim().toLowerCase();
  if (!actor) throw new BadRequestException('No session');
  await db.query(
    `INSERT INTO home.acknowledgments (alert_key, actor_email)
     VALUES ($1, $2)
     ON CONFLICT (alert_key, actor_email) DO UPDATE SET acknowledged_at = now()`,
    [alert, actor],
  );
  return { key: alert, acknowledged: true };
}
