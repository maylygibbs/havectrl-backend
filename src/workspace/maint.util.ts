import { BadRequestException } from '@nestjs/common';

const INSPECTION_STATUSES = new Set(['scheduled', 'due', 'completed']);
const DISCREPANCY_STATUSES = new Set(['open', 'deferred', 'closed']);
const ORDER_STATUSES = new Set(['open', 'in_progress', 'done']);
const SEVERITIES = new Set(['observation', 'restriction', 'unavailable']);
const EVENT_KINDS = new Set(['evaluation', 'action', 'test', 'release']);
const DEFER_CATEGORIES = new Set(['mel', 'cdl', 'other']);
const STEP_STATUSES = new Set(['open', 'done']);
const MATERIAL_STATUSES = new Set(['requested', 'received', 'cancelled']);
const MX_LOG_STATUSES = new Set(['pending', 'review_draft', 'correction_requested', 'reviewed']);
const MOVE_ACTIONS = new Set(['install', 'remove']);

const INSPECTION_FLOW: Record<string, string[]> = {
  scheduled: ['due', 'completed'],
  due: ['scheduled', 'completed'],
};
const DISCREPANCY_FLOW: Record<string, string[]> = {
  open: ['deferred', 'closed'],
  deferred: ['open', 'closed'],
};
const ORDER_FLOW: Record<string, string[]> = {
  open: ['in_progress', 'done'],
  in_progress: ['open', 'done'],
};
const MATERIAL_FLOW: Record<string, string[]> = {
  requested: ['received', 'cancelled'],
};
const MX_LOG_FLOW: Record<string, string[]> = {
  pending: ['review_draft'],
  review_draft: ['reviewed', 'correction_requested'],
  correction_requested: ['review_draft'],
};

export type InspectionInput = {
  aircraftId?: string;
  title?: string;
  dueDate?: string | null;
  dueHours?: number | null;
  intervalHours?: number | null;
  intervalDays?: number | null;
  alertHours?: number | null;
  notes?: string | null;
  status?: string;
  reason?: string | null;
};

export type DiscrepancyInput = {
  aircraftId?: string;
  flightId?: string | null;
  title?: string;
  description?: string;
  correctiveAction?: string;
  status?: string;
  severity?: string;
  location?: string | null;
  flightReference?: string | null;
  deferReference?: string | null;
  deferCategory?: string | null;
  reason?: string | null;
};

export type DiscrepancyEventInput = {
  kind?: string;
  note?: string;
  evidence?: string | null;
};

export type WorkOrderInput = {
  aircraftId?: string;
  discrepancyId?: string | null;
  title?: string;
  assignedTo?: string;
  status?: string;
  evidence?: string;
  notes?: string | null;
  blocked?: boolean;
  blockReason?: string | null;
  reason?: string | null;
};

export type WorkOrderStepInput = {
  title?: string;
  status?: string;
  evidence?: string | null;
  signedBy?: string | null;
};

export type MaterialRequestInput = {
  aircraftId?: string;
  equipmentId?: string | null;
  workOrderId?: string | null;
  title?: string;
  quantity?: number | null;
  unit?: string | null;
  notes?: string | null;
  status?: string;
  reason?: string | null;
};

export type ReleaseInput = {
  aircraftId?: string;
  discrepancyId?: string | null;
  workOrderId?: string | null;
  statement?: string;
  evidence?: string;
};

export type LogReviewInput = {
  status?: string;
  reason?: string | null;
};

export type ComponentMoveInput = {
  action?: string;
  date?: string | null;
  source?: string | null;
  notes?: string | null;
};

export function normalizeInspection(body: InspectionInput, requireAll = true) {
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'scheduled' : undefined);
  if (status && !INSPECTION_STATUSES.has(status)) throw new BadRequestException('Unknown inspection status');
  const title = body.title?.trim();
  if (requireAll && !title) throw new BadRequestException('title is required');
  return {
    aircraftId: requireAll ? requiredText(body.aircraftId, 'aircraftId') : body.aircraftId?.trim(),
    title: title || undefined,
    dueDate: optionalDate(body.dueDate),
    dueHours: optionalHours(body.dueHours, 'dueHours'),
    intervalHours: optionalHours(body.intervalHours, 'intervalHours'),
    intervalDays: optionalInt(body.intervalDays, 'intervalDays'),
    alertHours: optionalHours(body.alertHours, 'alertHours'),
    notes: body.notes?.trim() ?? '',
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeDiscrepancy(body: DiscrepancyInput, requireAll = true) {
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'open' : undefined);
  if (status && !DISCREPANCY_STATUSES.has(status)) throw new BadRequestException('Unknown discrepancy status');
  const severity = body.severity?.trim() || (requireAll ? 'observation' : undefined);
  if (severity && !SEVERITIES.has(severity)) throw new BadRequestException('Unknown discrepancy severity');
  const deferCategory = (body.deferCategory?.trim().toLowerCase() || '') as string;
  if (deferCategory && !DEFER_CATEGORIES.has(deferCategory)) throw new BadRequestException('Unknown defer category');
  const description = body.description?.trim();
  if (requireAll && !description) throw new BadRequestException('description is required');
  const row = {
    aircraftId: requireAll ? requiredText(body.aircraftId, 'aircraftId') : body.aircraftId?.trim(),
    flightId: blank(body.flightId),
    title: requireAll ? requiredText(body.title, 'title') : body.title?.trim(),
    description: requireAll ? description : undefined,
    correctiveAction: body.correctiveAction?.trim() ?? '',
    status,
    severity,
    location: blank(body.location),
    flightReference: blank(body.flightReference),
    deferReference: body.deferReference?.trim() ?? '',
    deferCategory,
    reason: body.reason?.trim() ?? '',
  };
  if (row.status === 'deferred') assertDeferReference(row.deferReference, row.deferCategory);
  return row;
}

export function normalizeDiscrepancyEvent(body: DiscrepancyEventInput) {
  const kind = body.kind?.trim().toLowerCase() || '';
  if (!EVENT_KINDS.has(kind)) throw new BadRequestException('Unknown discrepancy event kind');
  return {
    kind,
    note: requiredText(body.note, 'note'),
    evidence: body.evidence?.trim() ?? '',
  };
}

export function normalizeWorkOrder(body: WorkOrderInput, requireAll = true) {
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'open' : undefined);
  const evidence = body.evidence?.trim() ?? '';
  if (status && !ORDER_STATUSES.has(status)) throw new BadRequestException('Unknown work order status');
  if (status === 'done' && !evidence) throw new BadRequestException('Evidence is required to close the work order');
  const blocked = body.blocked === true;
  const blockReason = body.blockReason?.trim() ?? '';
  if (blocked && !blockReason) throw new BadRequestException('blockReason is required when the order is blocked');
  return {
    aircraftId: requireAll ? requiredText(body.aircraftId, 'aircraftId') : body.aircraftId?.trim(),
    discrepancyId: blank(body.discrepancyId),
    title: requireAll ? requiredText(body.title, 'title') : body.title?.trim(),
    assignedTo: requireAll ? requiredText(body.assignedTo, 'assignedTo') : body.assignedTo?.trim(),
    status,
    evidence,
    notes: body.notes?.trim() ?? '',
    blocked,
    blockReason,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeWorkOrderStep(body: WorkOrderStepInput, requireAll = true) {
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'open' : undefined);
  if (status && !STEP_STATUSES.has(status)) throw new BadRequestException('Unknown work order step status');
  const evidence = body.evidence?.trim() ?? '';
  const signedBy = body.signedBy?.trim() ?? '';
  if (status === 'done' && (!evidence || !signedBy)) {
    throw new BadRequestException('Evidence and signedBy are required to close a step');
  }
  return {
    title: requireAll ? requiredText(body.title, 'title') : body.title?.trim(),
    status,
    evidence,
    signedBy,
  };
}

export function normalizeMaterialRequest(body: MaterialRequestInput) {
  const status = body.status?.trim().toLowerCase() || 'requested';
  if (!MATERIAL_STATUSES.has(status)) throw new BadRequestException('Unknown material request status');
  const quantity = body.quantity == null ? 1 : Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) throw new BadRequestException('quantity must be at least 1');
  return {
    aircraftId: requiredText(body.aircraftId, 'aircraftId'),
    equipmentId: blank(body.equipmentId),
    workOrderId: blank(body.workOrderId),
    title: requiredText(body.title, 'title'),
    quantity,
    unit: body.unit?.trim() || 'unit',
    notes: body.notes?.trim() ?? '',
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeRelease(body: ReleaseInput) {
  return {
    aircraftId: requiredText(body.aircraftId, 'aircraftId'),
    discrepancyId: blank(body.discrepancyId),
    workOrderId: blank(body.workOrderId),
    statement: requiredText(body.statement, 'statement'),
    evidence: requiredText(body.evidence, 'evidence'),
  };
}

export function normalizeLogReview(body: LogReviewInput) {
  const status = body.status?.trim().toLowerCase() || '';
  if (!MX_LOG_STATUSES.has(status)) throw new BadRequestException('Unknown log review status');
  return { status, reason: body.reason?.trim() ?? '' };
}

export function normalizeComponentMove(body: ComponentMoveInput) {
  const action = body.action?.trim().toLowerCase() || '';
  if (!MOVE_ACTIONS.has(action)) throw new BadRequestException('Unknown component move');
  return {
    action,
    date: optionalDate(body.date) ?? new Date().toISOString().slice(0, 10),
    source: body.source?.trim() ?? '',
    notes: body.notes?.trim() ?? '',
  };
}

export function inspectionRemaining(
  dueHours: number | null,
  airframeHours: number | null,
  dueDate: string | null,
  today: string,
  alertHours: number | null,
) {
  const remainingHours =
    dueHours != null && airframeHours != null ? Math.round((Number(dueHours) - Number(airframeHours)) * 10) / 10 : null;
  const remainingDays = dueDate ? daysBetween(today, dueDate) : null;
  const estimate = remainingHours == null && remainingDays == null ? 'no_estimate' : 'known';
  const dueSoon =
    (remainingHours != null && alertHours != null && remainingHours <= Number(alertHours)) ||
    (remainingDays != null && remainingDays <= 0);
  return { remainingHours, remainingDays, estimate, dueSoon };
}

export function nextStatuses(kind: string, status: string) {
  const flow =
    kind === 'inspection'
      ? INSPECTION_FLOW
      : kind === 'discrepancy'
        ? DISCREPANCY_FLOW
        : kind === 'order'
          ? ORDER_FLOW
          : kind === 'material'
            ? MATERIAL_FLOW
            : MX_LOG_FLOW;
  return flow[status] ?? [];
}

export function assertTransition(kind: string, from: string, to: string, reason: string) {
  if (!nextStatuses(kind, from).includes(to)) throw new BadRequestException('That status change is not allowed');
  if (!reason.trim()) throw new BadRequestException('reason is required for the revision history');
}

export function assertDeferReference(reference: string, category: string) {
  if (!reference.trim() || !category.trim()) {
    throw new BadRequestException('Deferral requires an applicable reference and category');
  }
}

export function deferFieldsOnTransition(
  next: string,
  body: { deferReference?: string | null; deferCategory?: string | null },
  current: { defer_reference?: unknown; defer_category?: unknown },
) {
  if (next !== 'deferred') {
    return {
      deferReference: String(current.defer_reference ?? ''),
      deferCategory: String(current.defer_category ?? ''),
    };
  }
  const deferReference = body.deferReference?.trim() ?? '';
  const deferCategory = body.deferCategory?.trim().toLowerCase() ?? '';
  if (deferCategory && !DEFER_CATEGORIES.has(deferCategory)) throw new BadRequestException('Unknown defer category');
  assertDeferReference(deferReference, deferCategory);
  return { deferReference, deferCategory };
}

export function assertOriginalNarrative(previous: string, next: string | undefined) {
  if (next != null && next.trim() !== previous.trim()) {
    throw new BadRequestException('The original report cannot be rewritten');
  }
}

function requiredText(value: string | null | undefined, label: string) {
  const text = value?.trim();
  if (!text) throw new BadRequestException(`${label} is required`);
  return text;
}

function blank(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

function optionalDate(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value == null || value.trim() === '') return null;
  const date = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('dueDate must be YYYY-MM-DD');
  return date;
}

function optionalHours(value: number | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value == null || (value as unknown) === '') return null;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < 0) throw new BadRequestException(`${label} must be zero or greater`);
  return hours;
}

function optionalInt(value: number | null | undefined, label: string) {
  if (value === undefined) return undefined;
  if (value == null || (value as unknown) === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new BadRequestException(`${label} must be a whole number`);
  return number;
}

function daysBetween(today: string, due: string) {
  const start = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${due.slice(0, 10)}T00:00:00Z`);
  return Math.round((end - start) / 86400000);
}
