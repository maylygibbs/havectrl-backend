import { ForbiddenException } from '@nestjs/common';
import { HaveRequest } from './tenancy/tenant.middleware';

const OPS = ['home', 'crew', 'aircraft', 'flights', 'operations', 'sms', 'communication', 'library'];
const LINE = ['home', 'crew', 'aircraft', 'sms', 'communication', 'library'];
const ACADEMIC = ['home', 'library', 'training'];

const MODULES: Record<string, string[]> = {
  admin: ['home', 'crew', 'aircraft', 'flights', 'operations', 'maintenance', 'sms', 'communication', 'library', 'training', 'settings'],
  jefe_operaciones: OPS,
  jefe_pilotos: OPS,
  jefe_sms: ['home', 'crew', 'aircraft', 'sms', 'communication', 'library'],
  jefe_cabina: LINE,
  jefe_mantenimiento: ['home', 'crew', 'aircraft', 'flights', 'operations', 'maintenance', 'sms', 'communication', 'library'],
  jefe_despacho: OPS,
  piloto: OPS,
  piloto_al_mando: OPS,
  primer_oficial: OPS,
  tripulante_cabina: LINE,
  despachador: OPS,
  tecnico: ['home', 'crew', 'aircraft', 'flights', 'maintenance', 'sms', 'communication', 'library'],
  jefe_instruccion: ACADEMIC,
  responsable_plataforma: ACADEMIC,
  instructor: ACADEMIC,
  evaluador: ACADEMIC,
  coordinador_formacion: ACADEMIC,
  emisor_academico: ACADEMIC,
  auditor_formacion: ACADEMIC,
  alumno_interno: ['home', 'crew', 'library', 'training'],
  alumno_externo: ['home', 'library', 'training'],
};

const AIRCRAFT_WRITE = new Set(['admin', 'jefe_mantenimiento', 'tecnico']);
const FLIGHTS_FULL = new Set([
  'admin',
  'jefe_operaciones',
  'jefe_pilotos',
  'jefe_despacho',
  'piloto',
  'piloto_al_mando',
  'primer_oficial',
  'despachador',
]);
const FLIGHTS_LOG = new Set(['jefe_mantenimiento', 'tecnico']);
const ROSTER_PUBLISH = new Set([
  'admin',
  'jefe_operaciones',
  'jefe_pilotos',
  'jefe_cabina',
  'jefe_mantenimiento',
  'jefe_despacho',
]);
const CREW_ALL_FILES = new Set(['admin', 'jefe_operaciones', 'jefe_pilotos']);
const CREW_TEAM_FILES: Record<string, string> = {
  jefe_cabina: 'cabin',
  jefe_mantenimiento: 'maintenance',
  jefe_despacho: 'operations',
};

export type FlightsAccess = 'none' | 'log' | 'full';

export type SessionCapabilities = {
  aircraftWrite: boolean;
  flights: FlightsAccess;
  rosterPublish: boolean;
  smsFile: boolean;
  trainingWrite: boolean;
  settingsAdmin: boolean;
};

function listOf(profile: string | string[] | undefined) {
  return Array.isArray(profile) ? profile : profile ? [profile] : [];
}

function hasAny(codes: string[], allowed: Set<string>) {
  return codes.some((code) => allowed.has(code));
}

export function profilesOf(req: HaveRequest): string[] {
  const many = req.user?.profiles;
  if (Array.isArray(many) && many.length) return many.filter(Boolean);
  const one = req.user?.profile;
  return one ? [one] : [];
}

export function profileOf(req: HaveRequest): string {
  return profilesOf(req)[0] ?? '';
}

export function hasProfile(req: HaveRequest, code: string) {
  return profilesOf(req).includes(code);
}

export function assertModule(req: HaveRequest, module: string) {
  if (!modulesFor(profilesOf(req)).includes(module)) throw new ForbiddenException('Sin acceso a este módulo');
}

export function canReadSmsFile(profile: string | string[] | undefined) {
  const codes = listOf(profile);
  return codes.includes('admin') || codes.includes('jefe_sms');
}

export function canWriteTraining(profile: string | string[] | undefined) {
  const codes = listOf(profile);
  return codes.includes('admin') || codes.includes('jefe_instruccion') || codes.includes('coordinador_formacion');
}

export function canWriteAircraft(profile: string | string[] | undefined) {
  return hasAny(listOf(profile), AIRCRAFT_WRITE);
}

export function flightsAccess(profile: string | string[] | undefined): FlightsAccess {
  const codes = listOf(profile);
  if (hasAny(codes, FLIGHTS_FULL)) return 'full';
  if (hasAny(codes, FLIGHTS_LOG)) return 'log';
  return 'none';
}

export function canPublishRoster(profile: string | string[] | undefined) {
  return hasAny(listOf(profile), ROSTER_PUBLISH);
}

/** Who may edit a row, and who may only ask for a change on their own duty. */
export function crewRosterActions(
  profile: string | string[] | undefined,
  viewerEmail: string,
  workerEmail: string,
  workerTeam: string,
) {
  const canPublish = canPublishRoster(profile) && canSeeCrewFile(profile, viewerEmail, workerEmail, workerTeam);
  const own =
    Boolean(viewerEmail) &&
    Boolean(workerEmail) &&
    viewerEmail.trim().toLowerCase() === workerEmail.trim().toLowerCase();
  return { canPublish, canRequestChange: !canPublish && own };
}

export function sessionCapabilities(profile: string | string[] | undefined): SessionCapabilities {
  const codes = listOf(profile);
  return {
    aircraftWrite: canWriteAircraft(codes),
    flights: flightsAccess(codes),
    rosterPublish: canPublishRoster(codes),
    smsFile: canReadSmsFile(codes),
    trainingWrite: canWriteTraining(codes),
    settingsAdmin: modulesFor(codes).includes('settings'),
  };
}

export function assertAircraftWrite(req: HaveRequest) {
  if (!canWriteAircraft(profilesOf(req))) {
    throw new ForbiddenException('Aircraft is read-only for this profile');
  }
}

export function assertFlightsWrite(req: HaveRequest) {
  if (flightsAccess(profilesOf(req)) !== 'full') {
    throw new ForbiddenException('This profile cannot edit the flight plan');
  }
}

export function assertRosterPublish(req: HaveRequest) {
  if (!canPublishRoster(profilesOf(req))) {
    throw new ForbiddenException('This profile cannot publish the roster');
  }
}

export function canSeeCrewFile(
  profile: string | string[] | undefined,
  viewerEmail: string,
  workerEmail: string,
  workerTeam: string,
) {
  const codes = listOf(profile);
  if (hasAny(codes, CREW_ALL_FILES)) return true;
  if (viewerEmail && workerEmail && viewerEmail.trim().toLowerCase() === workerEmail.trim().toLowerCase()) return true;
  for (const [role, team] of Object.entries(CREW_TEAM_FILES)) {
    if (codes.includes(role) && workerTeam === team) return true;
  }
  return false;
}

export function canReviewCrewDocument(
  profile: string | string[] | undefined,
  viewerEmail: string,
  workerEmail: string,
  workerTeam: string,
) {
  if (!canPublishRoster(profile)) return false;
  return canSeeCrewFile(profile, viewerEmail, workerEmail, workerTeam);
}

export function modulesFor(profile: string | string[] | undefined) {
  const codes = listOf(profile);
  const allowed = new Set<string>();
  for (const code of codes) {
    for (const module of MODULES[code] ?? []) allowed.add(module);
  }
  return [...allowed];
}
