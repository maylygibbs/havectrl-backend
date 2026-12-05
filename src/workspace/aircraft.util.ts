import { BadRequestException } from '@nestjs/common';

const KINDS = new Set(['aircraft', 'simulator']);
const RECORD = new Set(['draft', 'active', 'archived']);
const TECHNICAL = new Set(['unknown', 'in_service', 'in_maintenance', 'restricted', 'unavailable']);
const RELATIONSHIP = new Set(['own', 'leased', 'contracted']);
const MOVEMENT = new Set(['unknown', 'ground']);

export function isAircraftTechnicalStatus(value: string) {
  return TECHNICAL.has(value);
}

export function isAircraftKind(value: string) {
  return KINDS.has(value);
}

export function isAircraftRecordStatus(value: string) {
  return RECORD.has(value);
}

export type AircraftInput = {
  kind?: string;
  registration?: string;
  model?: string;
  serialNumber?: string | null;
  serialPending?: string | null;
  base?: string;
  technicalStatus?: string;
  airframeHours?: number | null;
  airframeCycles?: number | null;
  recordStatus?: string;
  manufacturer?: string | null;
  typeDesignator?: string | null;
  displayName?: string | null;
  country?: string | null;
  owner?: string | null;
  operator?: string | null;
  relationship?: string;
  year?: number | null;
  seats?: number | null;
  operations?: boolean;
  training?: boolean;
  technicalSource?: string | null;
  restrictions?: string | null;
  location?: string | null;
  movement?: string;
  configuration?: string | null;
  deviceClass?: string | null;
  qualification?: string | null;
  software?: string | null;
  approvalExpiry?: string | null;
  effectiveOn?: string | null;
  notes?: string | null;
  revision?: number;
  reason?: string;
};

function counter(value: number | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value === null || value === ('' as unknown)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new BadRequestException(`${label} must be zero or greater`);
  return number;
}

function optionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  return text || null;
}

function optionalInt(value: number | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value === null || value === ('' as unknown)) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new BadRequestException(`${label} must be a whole number`);
  return number;
}

function optionalDate(value: string | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value == null || value.trim() === '') return null;
  const date = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException(`${label} must be YYYY-MM-DD`);
  return date;
}

function typeDesignator(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const code = value?.trim().toUpperCase() ?? '';
  if (!code) return null;
  if (!/^[A-Z0-9]{2,4}$/.test(code)) {
    throw new BadRequestException('typeDesignator must be 2 to 4 letters or digits');
  }
  return code;
}

export function normalizeAircraft(body: AircraftInput, requireAll: boolean) {
  const kind = (body.kind?.trim() || (requireAll ? 'aircraft' : undefined)) as string | undefined;
  if (kind && !KINDS.has(kind)) throw new BadRequestException('Unknown asset kind');
  const registration = body.registration?.trim().toUpperCase();
  const model = body.model?.trim();
  const serialNumber = body.serialNumber === undefined ? undefined : body.serialNumber?.trim() || null;
  const serialPending = optionalText(body.serialPending);
  const base = body.base?.trim().toUpperCase();
  const technicalStatus = body.technicalStatus?.trim() || (requireAll ? 'unknown' : undefined);
  if (technicalStatus && !TECHNICAL.has(technicalStatus)) {
    throw new BadRequestException('Unknown technical status');
  }
  const recordStatus = body.recordStatus?.trim() || (requireAll ? 'draft' : undefined);
  if (recordStatus && !RECORD.has(recordStatus)) throw new BadRequestException('Unknown record status');
  const relationship = body.relationship?.trim() || (requireAll ? 'own' : undefined);
  if (relationship && !RELATIONSHIP.has(relationship)) throw new BadRequestException('Unknown relationship');
  const movement = body.movement?.trim() || (requireAll ? 'unknown' : undefined);
  if (movement && !MOVEMENT.has(movement)) throw new BadRequestException('Unknown movement');
  if (requireAll && (!registration || !model || !base)) {
    throw new BadRequestException('registration, model and base are required');
  }
  if (requireAll && !serialNumber && !serialPending) {
    throw new BadRequestException('serialNumber or serialPending is required');
  }
  const operations = body.operations;
  const training = body.training;
  if ((kind ?? 'aircraft') === 'simulator' && operations) {
    throw new BadRequestException('A simulator cannot be enabled for Operations');
  }
  const airframeHours = counter(body.airframeHours, 'airframeHours');
  const airframeCycles = counter(body.airframeCycles, 'airframeCycles');
  const effectiveOn = optionalDate(body.effectiveOn, 'effectiveOn');
  const country = optionalText(body.country);
  const operator = optionalText(body.operator);
  if (requireAll && technicalStatus && technicalStatus !== 'unknown' && !body.technicalSource?.trim()) {
    throw new BadRequestException('technicalSource is required when the technical status is declared');
  }
  if (requireAll && recordStatus === 'active' && (!serialNumber || !operator || !country || !effectiveOn)) {
    throw new BadRequestException('Activating requires serial, base, operator, country and effectiveOn');
  }
  return {
    kind,
    registration: registration || undefined,
    model: model || undefined,
    serialNumber,
    serialPending,
    base: base || undefined,
    technicalStatus,
    recordStatus,
    manufacturer: optionalText(body.manufacturer),
    typeDesignator: typeDesignator(body.typeDesignator),
    displayName: optionalText(body.displayName),
    country,
    owner: optionalText(body.owner),
    operator,
    relationship,
    year: optionalInt(body.year, 'year'),
    seats: optionalInt(body.seats, 'seats'),
    operations,
    training,
    technicalSource: optionalText(body.technicalSource),
    restrictions: optionalText(body.restrictions),
    location: optionalText(body.location),
    movement,
    configuration: optionalText(body.configuration),
    deviceClass: optionalText(body.deviceClass),
    qualification: optionalText(body.qualification),
    software: optionalText(body.software),
    approvalExpiry: optionalDate(body.approvalExpiry, 'approvalExpiry'),
    effectiveOn,
    notes: optionalText(body.notes),
    airframeHours: airframeHours === undefined && requireAll ? null : airframeHours,
    airframeCycles: airframeCycles === undefined && requireAll ? null : airframeCycles,
    reason: optionalText(body.reason),
    revision: body.revision,
  };
}
