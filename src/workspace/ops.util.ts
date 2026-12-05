import { BadRequestException } from '@nestjs/common';

const SERVICE_KINDS = new Set(['fee', 'fuel', 'handling', 'catering', 'transport', 'hotac', 'other']);
const FEE_STATUSES = new Set(['draft', 'pending_validation', 'validated', 'cancelled']);
const OPERATIONAL_STATUSES = new Set(['draft', 'requested', 'quoted', 'confirmed', 'partial', 'delivered', 'cancelled']);
const EXPENSE_STATUSES = new Set(['draft', 'submitted', 'under_review', 'approved', 'returned', 'cancelled']);
const PAYMENT_STATUSES = new Set(['recorded', 'confirmed', 'rejected', 'reversed']);
const TASK_STATUSES = new Set(['pending', 'in_progress', 'completed', 'cancelled']);
const CURRENCIES = new Set(['USD', 'EUR', 'VES']);
const METHODS = new Set(['transfer', 'cash', 'card', 'other']);
const PARTY_KINDS = new Set(['provider', 'authority']);
const UNITS = new Set(['L', 'US gal', 'Imp gal', 'kg', 'lb', 'unit', 'person', 'room', 'service']);
const FUEL_TYPES = new Set(['', 'Jet A-1', 'Jet A', 'AVGAS 100LL', 'AVGAS 100/130', 'Other']);
const PAYERS = new Set(['company', 'personal']);

const FEE_FLOW: Record<string, string[]> = {
  draft: ['pending_validation', 'cancelled'],
  pending_validation: ['draft', 'validated', 'cancelled'],
};
const SERVICE_FLOW: Record<string, string[]> = {
  draft: ['requested', 'cancelled'],
  requested: ['quoted', 'confirmed', 'cancelled'],
  quoted: ['confirmed', 'cancelled'],
  confirmed: ['partial', 'delivered', 'cancelled'],
  partial: ['partial', 'delivered', 'cancelled'],
};
const EXPENSE_FLOW: Record<string, string[]> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['under_review', 'returned'],
  under_review: ['approved', 'returned'],
  returned: ['draft', 'cancelled'],
};
const PAYMENT_FLOW: Record<string, string[]> = {
  recorded: ['confirmed', 'rejected'],
  confirmed: ['reversed'],
  rejected: ['recorded'],
};
const TASK_FLOW: Record<string, string[]> = {
  pending: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
};

const CLOSED = new Set(['validated', 'delivered', 'cancelled', 'approved', 'completed', 'reversed']);

export type PartyInput = {
  name?: string;
  kind?: string;
  contact?: string | null;
  verified?: boolean;
  verification?: string | null;
  reason?: string | null;
};

export type ServiceInput = {
  flightId?: string | null;
  partyId?: string | null;
  kind?: string;
  provider?: string;
  status?: string;
  amount?: number;
  currency?: string;
  airport?: string | null;
  officialUrl?: string | null;
  title?: string | null;
  reference?: string | null;
  dueOn?: string | null;
  notes?: string | null;
  reason?: string | null;
  verification?: string | null;
  zeroReason?: string | null;
  quantity?: number | null;
  unit?: string | null;
  fuelType?: string | null;
  deliveredQuantity?: number | null;
  requestedAt?: string | null;
  channel?: string | null;
  recipient?: string | null;
  message?: string | null;
  providerReference?: string | null;
  receivedAt?: string | null;
  receiver?: string | null;
  shortCloseReason?: string | null;
};

export type ExpenseInput = {
  flightId?: string | null;
  partyId?: string | null;
  category?: string;
  description?: string;
  amount?: number;
  currency?: string;
  status?: string;
  payer?: string | null;
  reference?: string | null;
  dueOn?: string | null;
  verification?: string | null;
  reason?: string | null;
  zeroReason?: string | null;
  sourceServiceId?: string | null;
};

export type PaymentInput = {
  serviceId?: string | null;
  expenseId?: string | null;
  amount?: number;
  currency?: string;
  method?: string;
  status?: string;
  officialUrl?: string | null;
  reference?: string;
  verification?: string | null;
  reason?: string | null;
};

export type TaskInput = {
  title?: string;
  dueOn?: string | null;
  responsible?: string | null;
  status?: string;
  flightId?: string | null;
  notes?: string | null;
  reason?: string | null;
};

export function normalizeParty(body: PartyInput, requireAll: boolean) {
  const name = body.name?.trim();
  const kind = body.kind?.trim().toLowerCase();
  const verified = Boolean(body.verified);
  const verification = body.verification?.trim() ?? '';
  if (kind && !PARTY_KINDS.has(kind)) throw new BadRequestException('kind must be provider or authority');
  if (requireAll && (!name || name.length < 2 || !kind)) {
    throw new BadRequestException('name and kind are required');
  }
  if (verified && !verification) throw new BadRequestException('Verification source is required for a verified party');
  return {
    name,
    kind,
    contact: body.contact?.trim() ?? '',
    verified,
    verification,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeService(body: ServiceInput, requireAll: boolean) {
  const kind = body.kind?.trim().toLowerCase();
  const provider = body.provider?.trim();
  const fee = kind === 'fee';
  const status =
    body.status?.trim().toLowerCase() ||
    (requireAll ? (fee ? 'draft' : 'draft') : undefined);
  const currency = body.currency?.trim().toUpperCase();
  const airport = blankToNull(body.airport)?.toUpperCase();
  const flightId = blankToNull(body.flightId);
  if (kind && !SERVICE_KINDS.has(kind)) throw new BadRequestException('Unknown service kind');
  if (status && fee && !FEE_STATUSES.has(status)) throw new BadRequestException('Unknown fee status');
  if (status && !fee && !OPERATIONAL_STATUSES.has(status)) throw new BadRequestException('Unknown service status');
  if (currency && !CURRENCIES.has(currency)) throw new BadRequestException('Unknown currency');
  if (requireAll && (!kind || !provider || !currency || body.amount == null)) {
    throw new BadRequestException('kind, provider, amount and currency are required');
  }
  const unit = body.unit?.trim() || (fee ? null : 'service');
  if (unit && !UNITS.has(unit)) throw new BadRequestException('Unknown unit');
  const fuelType = body.fuelType ?? '';
  if (fuelType && !FUEL_TYPES.has(fuelType)) throw new BadRequestException('Unknown fuel type');
  return {
    flightId,
    partyId: blankToNull(body.partyId),
    kind,
    provider,
    status,
    amount: body.amount == null ? undefined : money(body.amount, body.zeroReason),
    currency,
    airport,
    officialUrl: body.officialUrl === undefined ? undefined : officialUrl(body.officialUrl),
    title: body.title?.trim() ?? '',
    reference: body.reference?.trim().toUpperCase() ?? '',
    dueOn: blankToNull(body.dueOn),
    notes: body.notes?.trim() ?? '',
    reason: body.reason?.trim() ?? '',
    verification: body.verification?.trim() ?? '',
    zeroReason: body.zeroReason?.trim() ?? '',
    quantity: qty(body.quantity),
    unit,
    fuelType,
    deliveredQuantity: qty(body.deliveredQuantity),
    requestedAt: blankToNull(body.requestedAt),
    channel: body.channel?.trim() ?? '',
    recipient: body.recipient?.trim() ?? '',
    message: body.message?.trim() ?? '',
    providerReference: body.providerReference?.trim() ?? '',
    receivedAt: blankToNull(body.receivedAt),
    receiver: body.receiver?.trim() ?? '',
    shortCloseReason: body.shortCloseReason?.trim() ?? '',
  };
}

export function normalizeExpense(body: ExpenseInput, requireAll: boolean) {
  const category = body.category?.trim();
  const description = body.description?.trim();
  const status = body.status?.trim().toLowerCase() || (requireAll ? 'draft' : undefined);
  const currency = body.currency?.trim().toUpperCase();
  const payer = (body.payer?.trim().toLowerCase() || 'company') as string;
  if (status && !EXPENSE_STATUSES.has(status)) throw new BadRequestException('Unknown expense status');
  if (currency && !CURRENCIES.has(currency)) throw new BadRequestException('Unknown currency');
  if (body.payer != null && !PAYERS.has(payer)) throw new BadRequestException('payer must be company or personal');
  if (requireAll && (!category || !description || !currency || body.amount == null)) {
    throw new BadRequestException('category, description, amount and currency are required');
  }
  return {
    flightId: blankToNull(body.flightId),
    partyId: blankToNull(body.partyId),
    category,
    description,
    status,
    amount: body.amount == null ? undefined : money(body.amount, body.zeroReason),
    currency,
    payer,
    reference: body.reference?.trim().toUpperCase() ?? '',
    dueOn: blankToNull(body.dueOn),
    verification: body.verification?.trim() ?? '',
    reason: body.reason?.trim() ?? '',
    zeroReason: body.zeroReason?.trim() ?? '',
    sourceServiceId: blankToNull(body.sourceServiceId),
  };
}

export function normalizePayment(body: PaymentInput) {
  const serviceId = blankToNull(body.serviceId);
  const expenseId = blankToNull(body.expenseId);
  const currency = body.currency?.trim().toUpperCase();
  const method = body.method?.trim().toLowerCase();
  const status = body.status?.trim().toLowerCase() || 'recorded';
  if (!serviceId === !expenseId) throw new BadRequestException('A payment settles one service or one expense');
  if (!currency || !CURRENCIES.has(currency)) throw new BadRequestException('Unknown currency');
  if (!method || !METHODS.has(method)) throw new BadRequestException('Unknown payment method');
  if (!PAYMENT_STATUSES.has(status)) throw new BadRequestException('Unknown payment status');
  return {
    serviceId,
    expenseId,
    amount: money(body.amount),
    currency,
    method,
    status,
    officialUrl: officialUrl(body.officialUrl),
    reference: body.reference?.trim() ?? '',
    verification: body.verification?.trim() ?? '',
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeTask(body: TaskInput, requireAll: boolean) {
  const title = body.title?.trim();
  const status = body.status?.trim().toLowerCase() || 'pending';
  if (status && !TASK_STATUSES.has(status)) throw new BadRequestException('Unknown task status');
  if (requireAll && !title) throw new BadRequestException('title is required');
  return {
    title,
    dueOn: blankToNull(body.dueOn),
    responsible: body.responsible?.trim() ?? '',
    status,
    flightId: blankToNull(body.flightId),
    notes: body.notes?.trim() ?? '',
    reason: body.reason?.trim() ?? '',
  };
}

export function nextStatuses(kind: string, status: string) {
  const flow = kind === 'fee' ? FEE_FLOW : kind === 'expense' ? EXPENSE_FLOW : kind === 'payment' ? PAYMENT_FLOW : kind === 'task' ? TASK_FLOW : SERVICE_FLOW;
  return flow[status] ?? [];
}

export function assertTransition(kind: string, from: string, to: string, reason: string) {
  if (!nextStatuses(kind, from).includes(to)) throw new BadRequestException('That status change is not allowed');
  if (!reason.trim()) throw new BadRequestException('reason is required for the revision history');
}

export function assertExpenseReview(author: string, actor: string, status: string) {
  if (status === 'approved' && author.trim().toLowerCase() === actor.trim().toLowerCase()) {
    throw new BadRequestException('You cannot approve your own expense');
  }
  if (status === 'submitted' && author.trim().toLowerCase() !== actor.trim().toLowerCase()) {
    throw new BadRequestException('Only the author can submit this expense');
  }
}

export function assertSameCurrency(source: string, payment: string) {
  if (source !== payment) throw new BadRequestException('Payment currency must match the obligation');
}

export function assertWithinBalance(obligation: number, alreadyConfirmed: number, next: number) {
  const cap = Math.round(obligation * 100);
  const used = Math.round(alreadyConfirmed * 100) + Math.round(next * 100);
  if (used > cap) throw new BadRequestException('Payment exceeds the remaining balance');
}

export function assertPayableSource(kind: string, status: string) {
  if (kind === 'fee' && status !== 'validated') throw new BadRequestException('A fee must be validated before it can be paid');
  if (kind !== 'fee' && status !== 'approved') throw new BadRequestException('An expense must be approved before it can be paid');
}

export function assertReady(
  kind: string,
  status: string,
  row: {
    verifiedParty?: boolean;
    reference?: string;
    dueOn?: string | null;
    hasDocument?: boolean;
    verification?: string;
    zeroReason?: string;
    amount?: number;
    quantity?: number;
    deliveredQuantity?: number;
    priorDelivered?: number;
    channel?: string;
    recipient?: string;
    message?: string;
    requestedAt?: string | null;
    providerReference?: string;
    receivedAt?: string | null;
    receiver?: string;
    shortCloseReason?: string;
  },
) {
  if (['validated', 'approved'].includes(status)) {
    if (!row.verifiedParty || !row.reference || !row.dueOn) {
      throw new BadRequestException('Verified party, reference and due date are required');
    }
    if ((row.amount ?? 0) === 0 && !row.zeroReason) throw new BadRequestException('Justify a zero amount');
  }
  if (!['fee', 'expense', 'payment'].includes(kind)) {
    if (['requested', 'quoted', 'confirmed'].includes(status) && (row.quantity ?? 0) <= 0) {
      throw new BadRequestException('Requested quantity must be greater than zero');
    }
    if (status === 'requested' && (!row.channel || !row.recipient || !row.message || !row.requestedAt)) {
      throw new BadRequestException('Record UTC time, channel, recipient and the manual request');
    }
    if (status === 'confirmed' && (!row.providerReference || !row.verifiedParty)) {
      throw new BadRequestException('Confirmation needs a provider reference and a verified party');
    }
    if (['partial', 'delivered'].includes(status)) {
      if (!row.receivedAt || !row.receiver) {
        throw new BadRequestException('Receiver and UTC receipt time are required');
      }
      const requested = row.quantity ?? 0;
      const delivered = row.deliveredQuantity ?? 0;
      const prior = row.priorDelivered ?? 0;
      if (!requested || delivered < prior || delivered > requested) {
        throw new BadRequestException('Check requested and accumulated delivered quantities');
      }
      if (status === 'partial' && delivered >= requested) {
        throw new BadRequestException('That quantity is a complete delivery');
      }
      if (status === 'delivered' && delivered < requested && !row.shortCloseReason) {
        throw new BadRequestException('Justify closing below the requested quantity');
      }
    }
  }
  if (kind === 'payment' && ['confirmed', 'reversed'].includes(status) && !row.verification) {
    throw new BadRequestException('Independent verification is required to confirm or reverse a payment');
  }
}

export function isClosed(status: string) {
  return CLOSED.has(status);
}

function money(value: unknown, zeroReason?: string | null) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new BadRequestException('amount must be a non-negative number');
  if (number === 0 && !zeroReason?.trim()) throw new BadRequestException('amount must be greater than zero');
  return Math.round(number * 100) / 100;
}

function qty(value: number | null | undefined) {
  if (value == null) return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new BadRequestException('quantity must be a non-negative number');
  return Math.round(number * 1e6) / 1e6;
}

function officialUrl(value: unknown) {
  if (value == null || String(value).trim() === '') return null;
  const url = String(value).trim();
  if (!/^https?:\/\//i.test(url)) throw new BadRequestException('officialUrl must start with http:// or https://');
  return url;
}

function blankToNull(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}
