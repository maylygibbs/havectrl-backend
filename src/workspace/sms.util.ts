import { BadRequestException } from '@nestjs/common';

const SEVERITIES = new Set(['low', 'medium', 'high']);
const REPORT_STATUSES = new Set(['open', 'in_review', 'closed']);
const ASSESSMENT_STATUSES = new Set(['under_review', 'assessment', 'action_in_progress', 'effectiveness_review']);
const RISK_STATUSES = new Set(['draft', 'under_review', 'reopened']);
const ACTION_STATUSES = new Set(['proposed', 'assigned', 'in_progress', 'pending_verification', 'closed', 'ineffective']);
const DOCUMENT_STATUSES = new Set(['draft', 'sms_review', 'operations_review', 'approved']);
const INDICATOR_STATUSES = new Set(['draft', 'under_review']);
const CHANGE_STATUSES = new Set(['draft', 'under_review', 'action_in_progress']);
const CHANGE_KINDS = new Set(['change', 'audit']);
const TRAINING_STATUSES = new Set(['planned', 'in_progress', 'pending_verification']);

const REPORT_FLOW: Record<string, string[]> = {
  open: ['in_review', 'closed'],
  in_review: ['open', 'closed'],
};
const ASSESSMENT_FLOW: Record<string, string[]> = {
  under_review: ['assessment'],
  assessment: ['action_in_progress', 'effectiveness_review'],
  action_in_progress: ['effectiveness_review'],
  effectiveness_review: ['assessment'],
};
const RISK_FLOW: Record<string, string[]> = {
  draft: ['under_review'],
  under_review: ['draft', 'reopened'],
  reopened: ['under_review'],
};
const ACTION_FLOW: Record<string, string[]> = {
  proposed: ['assigned'],
  assigned: ['in_progress'],
  in_progress: ['pending_verification'],
  pending_verification: ['closed', 'ineffective'],
  ineffective: ['in_progress'],
};
const DOCUMENT_FLOW: Record<string, string[]> = {
  draft: ['sms_review'],
  sms_review: ['operations_review', 'draft'],
  operations_review: ['approved', 'sms_review'],
};
const INDICATOR_FLOW: Record<string, string[]> = {
  draft: ['under_review'],
  under_review: ['draft'],
};
const CHANGE_FLOW: Record<string, string[]> = {
  draft: ['under_review'],
  under_review: ['action_in_progress', 'draft'],
  action_in_progress: ['under_review'],
};
const TRAINING_FLOW: Record<string, string[]> = {
  planned: ['in_progress'],
  in_progress: ['pending_verification'],
  pending_verification: ['in_progress'],
};

/** List search never scans the reserved narrative or the author email. */
export const SMS_REPORT_SEARCH = ['title', 'severity', 'status'];

export type SmsReportInput = {
  title?: string;
  narrative?: string;
  anonymous?: boolean;
  severity?: string;
};

export type SmsStatusInput = {
  status?: string;
  reason?: string | null;
};

export type SmsExtractInput = {
  extract?: string;
  reason?: string | null;
};

export type SmsAssessmentInput = {
  reportId?: string;
  title?: string;
  note?: string;
  status?: string;
  reason?: string | null;
};

export type SmsRiskInput = {
  reportId?: string | null;
  title?: string;
  hazard?: string;
  consequence?: string | null;
  likelihood?: string;
  severity?: string;
  status?: string;
  notes?: string | null;
  reason?: string | null;
};

export type SmsActionInput = {
  riskId?: string | null;
  reportId?: string | null;
  title?: string;
  assignedTo?: string | null;
  dueOn?: string | null;
  status?: string;
  verification?: string | null;
  notes?: string | null;
  reason?: string | null;
};

export type SmsDocumentInput = {
  title?: string;
  body?: string;
  deidentified?: boolean;
  sourceReportId?: string | null;
  status?: string;
  reason?: string | null;
};

export type SmsIndicatorInput = {
  title?: string;
  period?: string | null;
  value?: string | null;
  unit?: string | null;
  notes?: string | null;
  status?: string;
  reason?: string | null;
};

export type SmsChangeInput = {
  title?: string;
  kind?: string;
  note?: string | null;
  status?: string;
  reason?: string | null;
};

export type SmsTrainingNeedInput = {
  title?: string;
  audience?: string | null;
  crewRef?: string | null;
  notes?: string | null;
  status?: string;
  reason?: string | null;
};

export function normalizeSmsReport(body: SmsReportInput) {
  const title = body.title?.trim() ?? '';
  const narrative = body.narrative?.trim() ?? '';
  const severity = body.severity?.trim().toLowerCase() || 'medium';
  if (!title || !narrative) throw new BadRequestException('Title and narrative are required');
  if (!SEVERITIES.has(severity)) throw new BadRequestException('Unknown severity');
  return { title, narrative, anonymous: Boolean(body.anonymous), severity };
}

export function normalizeSmsStatus(status: string | undefined) {
  const value = status?.trim().toLowerCase() ?? '';
  if (!REPORT_STATUSES.has(value)) throw new BadRequestException('Unknown SMS status');
  return value;
}

export function reporterEmail(anonymous: boolean, email: string | undefined) {
  if (anonymous) return null;
  const value = email?.trim();
  return value ? value : null;
}

export function assertSmsNarrativeLocked(previous: string, next: string | undefined) {
  if (next != null && next.trim() !== previous.trim()) {
    throw new BadRequestException('The original report cannot be rewritten');
  }
}

export function normalizeExtract(body: SmsExtractInput) {
  return { extract: requiredText(body.extract, 'extract'), reason: body.reason?.trim() ?? '' };
}

export function normalizeAssessment(body: SmsAssessmentInput) {
  const status = body.status?.trim().toLowerCase() || 'under_review';
  if (!ASSESSMENT_STATUSES.has(status)) throw new BadRequestException('Unknown assessment status');
  return {
    reportId: requiredText(body.reportId, 'reportId'),
    title: requiredText(body.title, 'title'),
    note: requiredText(body.note, 'note'),
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeRisk(body: SmsRiskInput) {
  const status = body.status?.trim().toLowerCase() || 'draft';
  const likelihood = body.likelihood?.trim().toLowerCase() || 'medium';
  const severity = body.severity?.trim().toLowerCase() || 'medium';
  if (!RISK_STATUSES.has(status)) throw new BadRequestException('Unknown risk status');
  if (!SEVERITIES.has(likelihood)) throw new BadRequestException('Unknown likelihood');
  if (!SEVERITIES.has(severity)) throw new BadRequestException('Unknown severity');
  if (status === 'accepted') throw new BadRequestException('Formal risk acceptance is not in this cut');
  return {
    reportId: blank(body.reportId),
    title: requiredText(body.title, 'title'),
    hazard: requiredText(body.hazard, 'hazard'),
    consequence: body.consequence?.trim() ?? '',
    likelihood,
    severity,
    status,
    notes: body.notes?.trim() ?? '',
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeAction(body: SmsActionInput) {
  const status = body.status?.trim().toLowerCase() || 'proposed';
  if (!ACTION_STATUSES.has(status)) throw new BadRequestException('Unknown action status');
  const verification = body.verification?.trim() ?? '';
  if (status === 'closed' && !verification) {
    throw new BadRequestException('Effectiveness verification is required to close the action');
  }
  return {
    riskId: blank(body.riskId),
    reportId: blank(body.reportId),
    title: requiredText(body.title, 'title'),
    assignedTo: body.assignedTo?.trim() ?? '',
    dueOn: optionalDate(body.dueOn),
    status,
    verification,
    notes: body.notes?.trim() ?? '',
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeDocument(body: SmsDocumentInput) {
  const status = body.status?.trim().toLowerCase() || 'draft';
  if (!DOCUMENT_STATUSES.has(status)) throw new BadRequestException('Unknown document status');
  const deidentified = Boolean(body.deidentified);
  if (status !== 'draft' && !deidentified) {
    throw new BadRequestException('A safety document must be deidentified before review');
  }
  return {
    title: requiredText(body.title, 'title'),
    body: requiredText(body.body, 'body'),
    deidentified,
    sourceReportId: blank(body.sourceReportId),
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeIndicator(body: SmsIndicatorInput) {
  const status = body.status?.trim().toLowerCase() || 'draft';
  if (!INDICATOR_STATUSES.has(status)) throw new BadRequestException('Unknown indicator status');
  return {
    title: requiredText(body.title, 'title'),
    period: body.period?.trim() ?? '',
    value: body.value?.trim() ?? '',
    unit: body.unit?.trim() ?? '',
    notes: body.notes?.trim() ?? '',
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeChange(body: SmsChangeInput) {
  const status = body.status?.trim().toLowerCase() || 'draft';
  const kind = body.kind?.trim().toLowerCase() || 'change';
  if (!CHANGE_STATUSES.has(status)) throw new BadRequestException('Unknown change status');
  if (!CHANGE_KINDS.has(kind)) throw new BadRequestException('Unknown change kind');
  return {
    title: requiredText(body.title, 'title'),
    kind,
    note: body.note?.trim() ?? '',
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function normalizeTrainingNeed(body: SmsTrainingNeedInput) {
  const status = body.status?.trim().toLowerCase() || 'planned';
  if (!TRAINING_STATUSES.has(status)) throw new BadRequestException('Unknown training need status');
  return {
    title: requiredText(body.title, 'title'),
    audience: body.audience?.trim() ?? '',
    crewRef: body.crewRef?.trim() ?? '',
    notes: body.notes?.trim() ?? '',
    status,
    reason: body.reason?.trim() ?? '',
  };
}

export function nextSmsStatuses(kind: string, status: string) {
  const flow =
    kind === 'report'
      ? REPORT_FLOW
      : kind === 'assessment'
        ? ASSESSMENT_FLOW
        : kind === 'risk'
          ? RISK_FLOW
          : kind === 'action'
            ? ACTION_FLOW
            : kind === 'document'
              ? DOCUMENT_FLOW
              : kind === 'indicator'
                ? INDICATOR_FLOW
                : kind === 'change'
                  ? CHANGE_FLOW
                  : TRAINING_FLOW;
  return flow[status] ?? [];
}

export function assertSmsTransition(kind: string, from: string, to: string, reason: string) {
  if (!nextSmsStatuses(kind, from).includes(to)) throw new BadRequestException('That status change is not allowed');
  if (!reason.trim()) throw new BadRequestException('reason is required for the revision history');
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
  if (value == null || value.trim() === '') return null;
  const date = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('dueOn must be YYYY-MM-DD');
  return date;
}
