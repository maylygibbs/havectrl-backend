import { BadRequestException } from '@nestjs/common';

const KINDS = new Set(['equipment', 'component']);
const CONDITIONS = new Set(['unknown', 'serviceable', 'unserviceable', 'missing', 'removed']);

export type AircraftEquipmentInput = {
  kind?: string;
  title?: string;
  category?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  partNumber?: string | null;
  serial?: string | null;
  quantity?: number | null;
  unit?: string | null;
  location?: string | null;
  capacity?: string | null;
  condition?: string;
  installedOn?: string | null;
  removedOn?: string | null;
  expiresOn?: string | null;
  inspectionOn?: string | null;
  serviceOn?: string | null;
  testOn?: string | null;
  replacementOn?: string | null;
  limitMinutes?: number | null;
  limitCycles?: number | null;
  controlReference?: string | null;
  source?: string | null;
  responsible?: string | null;
  notes?: string | null;
};

function optionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  return text || null;
}

function optionalDate(value: string | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value == null || value.trim() === '') return null;
  const date = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException(`${label} must be YYYY-MM-DD`);
  return date;
}

function optionalInt(value: number | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value === null || value === ('' as unknown)) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new BadRequestException(`${label} must be a whole number`);
  return number;
}

export function equipmentControlState(
  row: { condition?: string; expiresOn?: string | null; inspectionOn?: string | null; serviceOn?: string | null; testOn?: string | null; replacementOn?: string | null },
  today: string,
  horizonDays = 30,
) {
  const condition = row.condition || 'unknown';
  if (condition !== 'serviceable') return condition;
  const dates = [row.expiresOn, row.inspectionOn, row.serviceOn, row.testOn, row.replacementOn]
    .filter(Boolean)
    .map((value) => String(value).slice(0, 10))
    .sort();
  if (!dates.length) return 'no_calendar';
  if (dates[0] < today) return 'overdue';
  const exp = Date.parse(`${dates[0]}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (exp - now <= horizonDays * 86400000) return 'due_soon';
  return 'current';
}

export function normalizeAircraftEquipment(body: AircraftEquipmentInput, requireAll: boolean) {
  const kind = body.kind?.trim() || (requireAll ? 'equipment' : undefined);
  if (kind && !KINDS.has(kind)) throw new BadRequestException('Unknown equipment kind');
  const title = body.title?.trim();
  const condition = body.condition?.trim() || (requireAll ? 'unknown' : undefined);
  if (condition && !CONDITIONS.has(condition)) throw new BadRequestException('Unknown equipment condition');
  if (requireAll && !title) throw new BadRequestException('title is required');
  const installedOn = optionalDate(body.installedOn, 'installedOn');
  const removedOn = optionalDate(body.removedOn, 'removedOn');
  if (installedOn && removedOn && removedOn < installedOn) {
    throw new BadRequestException('removedOn cannot precede installedOn');
  }
  const expiresOn = optionalDate(body.expiresOn, 'expiresOn');
  const inspectionOn = optionalDate(body.inspectionOn, 'inspectionOn');
  const serviceOn = optionalDate(body.serviceOn, 'serviceOn');
  const testOn = optionalDate(body.testOn, 'testOn');
  const replacementOn = optionalDate(body.replacementOn, 'replacementOn');
  const limitMinutes = optionalInt(body.limitMinutes, 'limitMinutes');
  const limitCycles = optionalInt(body.limitCycles, 'limitCycles');
  const controlReference = optionalText(body.controlReference);
  const hasControl =
    expiresOn || inspectionOn || serviceOn || testOn || replacementOn || limitMinutes != null || limitCycles != null;
  if (requireAll && hasControl && !controlReference) {
    throw new BadRequestException('controlReference is required when a control or limit is declared');
  }
  if (condition === 'serviceable' && requireAll && !body.source?.trim()) {
    throw new BadRequestException('source is required when the condition is serviceable');
  }
  const quantity = body.quantity === undefined ? (requireAll ? 1 : undefined) : optionalInt(body.quantity, 'quantity');
  if (quantity === 0) throw new BadRequestException('quantity must be at least 1');
  return {
    kind,
    title: title || undefined,
    category: optionalText(body.category),
    manufacturer: optionalText(body.manufacturer),
    model: optionalText(body.model),
    partNumber: optionalText(body.partNumber),
    serial: optionalText(body.serial),
    quantity,
    unit: optionalText(body.unit),
    location: optionalText(body.location),
    capacity: optionalText(body.capacity),
    condition,
    installedOn,
    removedOn,
    expiresOn,
    inspectionOn,
    serviceOn,
    testOn,
    replacementOn,
    limitMinutes,
    limitCycles,
    controlReference,
    source: optionalText(body.source),
    responsible: optionalText(body.responsible),
    notes: optionalText(body.notes),
  };
}
