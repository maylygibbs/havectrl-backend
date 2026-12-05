import { BadRequestException } from '@nestjs/common';
import { canReadSmsFile, modulesFor } from './access';

export const HOME_TECHNICAL = ['in_service', 'in_maintenance', 'restricted', 'unavailable', 'unknown'] as const;
export type HomeTechnical = (typeof HOME_TECHNICAL)[number];

export function parseHomeFilters(dateRaw: string, baseRaw: string, today = new Date()) {
  const date = dateRaw.trim() || today.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new BadRequestException('Date is invalid');
  }
  const base = baseRaw.trim().slice(0, 100);
  return { date, base };
}

export function homeModules(profiles: string[]) {
  const allowed = new Set(modulesFor(profiles));
  return {
    crew: allowed.has('crew'),
    aircraft: allowed.has('aircraft'),
    flights: allowed.has('flights'),
    operations: allowed.has('operations'),
    maintenance: allowed.has('maintenance'),
    communication: allowed.has('communication'),
    sms: allowed.has('sms'),
    library: allowed.has('library'),
    training: allowed.has('training'),
    smsFile: canReadSmsFile(profiles),
  };
}

export type HomeScope = ReturnType<typeof homeModules>;

export const HOME_FLIGHT_STATES = ['planned', 'assigned', 'ready', 'departed', 'arrived', 'cancelled'] as const;
export type HomeFlightState = (typeof HOME_FLIGHT_STATES)[number];

export type HomeTodayKind = 'status' | 'action';
export type HomeTodayTone = 'muted' | 'info' | 'ok' | 'warn';

export type HomeTodayItem = {
  id: string;
  kind: HomeTodayKind;
  module: string;
  value: number;
  tone: HomeTodayTone;
};

export type HomeTodayStats = {
  flights: Record<HomeFlightState, number> & { other: number };
  fplPending: number;
  logPending: number;
  unlinkedDuties: number;
  restricted: number;
  discrepanciesOpen: number;
  discrepanciesDeferred: number;
  inspectionsHorizon: number;
  mxLogPending: number;
  expensesToReview: number;
  expensesReturned: number;
  minutesToAck: number;
  libraryReview: number;
  trainingToSign: number;
  smsActionsOverdue: number;
};

export function emptyTodayStats(): HomeTodayStats {
  return {
    flights: { planned: 0, assigned: 0, ready: 0, departed: 0, arrived: 0, cancelled: 0, other: 0 },
    fplPending: 0,
    logPending: 0,
    unlinkedDuties: 0,
    restricted: 0,
    discrepanciesOpen: 0,
    discrepanciesDeferred: 0,
    inspectionsHorizon: 0,
    mxLogPending: 0,
    expensesToReview: 0,
    expensesReturned: 0,
    minutesToAck: 0,
    libraryReview: 0,
    trainingToSign: 0,
    smsActionsOverdue: 0,
  };
}

function actionTone(value: number): HomeTodayTone {
  return value > 0 ? 'warn' : 'ok';
}

function flightStatusTone(state: HomeFlightState, value: number): HomeTodayTone {
  if (value <= 0) return 'muted';
  if (state === 'cancelled') return 'warn';
  if (state === 'arrived') return 'ok';
  if (state === 'departed' || state === 'ready' || state === 'assigned') return 'info';
  return 'muted';
}

export function homeTodayItems(scope: HomeScope, stats: HomeTodayStats): HomeTodayItem[] {
  const items: HomeTodayItem[] = [];
  if (scope.flights) {
    for (const state of HOME_FLIGHT_STATES) {
      items.push({
        id: `flights.${state}`,
        kind: 'status',
        module: 'flights',
        value: stats.flights[state],
        tone: flightStatusTone(state, stats.flights[state]),
      });
    }
    if (stats.flights.other > 0) {
      items.push({
        id: 'flights.other',
        kind: 'status',
        module: 'flights',
        value: stats.flights.other,
        tone: 'muted',
      });
    }
    items.push({
      id: 'flights.fplPending',
      kind: 'action',
      module: 'flights',
      value: stats.fplPending,
      tone: actionTone(stats.fplPending),
    });
    items.push({
      id: 'flights.logPending',
      kind: 'action',
      module: 'flights',
      value: stats.logPending,
      tone: actionTone(stats.logPending),
    });
  }
  if (scope.crew) {
    items.push({
      id: 'crew.unlinkedDuties',
      kind: 'action',
      module: 'crew',
      value: stats.unlinkedDuties,
      tone: actionTone(stats.unlinkedDuties),
    });
  }
  if (scope.aircraft) {
    items.push({
      id: 'aircraft.restricted',
      kind: 'action',
      module: 'aircraft',
      value: stats.restricted,
      tone: actionTone(stats.restricted),
    });
  }
  if (scope.maintenance) {
    items.push({
      id: 'maintenance.discrepanciesOpen',
      kind: 'action',
      module: 'maintenance',
      value: stats.discrepanciesOpen,
      tone: actionTone(stats.discrepanciesOpen),
    });
    items.push({
      id: 'maintenance.discrepanciesDeferred',
      kind: 'action',
      module: 'maintenance',
      value: stats.discrepanciesDeferred,
      tone: actionTone(stats.discrepanciesDeferred),
    });
    items.push({
      id: 'maintenance.inspectionsHorizon',
      kind: 'action',
      module: 'maintenance',
      value: stats.inspectionsHorizon,
      tone: actionTone(stats.inspectionsHorizon),
    });
    items.push({
      id: 'maintenance.mxLogPending',
      kind: 'action',
      module: 'maintenance',
      value: stats.mxLogPending,
      tone: actionTone(stats.mxLogPending),
    });
  }
  if (scope.operations) {
    items.push({
      id: 'operations.expensesToReview',
      kind: 'action',
      module: 'operations',
      value: stats.expensesToReview,
      tone: actionTone(stats.expensesToReview),
    });
    items.push({
      id: 'operations.expensesReturned',
      kind: 'action',
      module: 'operations',
      value: stats.expensesReturned,
      tone: actionTone(stats.expensesReturned),
    });
  }
  if (scope.communication) {
    items.push({
      id: 'communication.minutesToAck',
      kind: 'action',
      module: 'communication',
      value: stats.minutesToAck,
      tone: actionTone(stats.minutesToAck),
    });
  }
  if (scope.library) {
    items.push({
      id: 'library.underReview',
      kind: 'action',
      module: 'library',
      value: stats.libraryReview,
      tone: actionTone(stats.libraryReview),
    });
  }
  if (scope.training) {
    items.push({
      id: 'training.toSign',
      kind: 'action',
      module: 'training',
      value: stats.trainingToSign,
      tone: actionTone(stats.trainingToSign),
    });
  }
  if (scope.smsFile) {
    items.push({
      id: 'sms.actionsOverdue',
      kind: 'action',
      module: 'sms',
      value: stats.smsActionsOverdue,
      tone: actionTone(stats.smsActionsOverdue),
    });
  }
  return items;
}

export function fleetTechnical(input: Record<HomeTechnical, number>, total: number) {
  const groups = HOME_TECHNICAL.map((state) => ({ state, count: input[state] ?? 0 }));
  const sum = groups.reduce((acc, row) => acc + row.count, 0);
  return {
    total,
    groups,
    unknown: input.unknown ?? 0,
    complete: sum === total,
  };
}

export function homeSystemStatus(input: { internalOk: boolean; tracking: boolean; weather: boolean }) {
  if (!input.internalOk) {
    return { level: 'partial', tracking: 'unavailable', weather: 'unavailable', banner: 'partial' as const };
  }
  if (!input.tracking || !input.weather) {
    return { level: 'degraded', tracking: 'unavailable', weather: 'unavailable', banner: 'externalUnavailable' as const };
  }
  return { level: 'ok', tracking: 'ok', weather: 'ok', banner: 'internalOk' as const };
}

export function alertKey(type: string, id: string) {
  return `${type}:${id}`;
}
