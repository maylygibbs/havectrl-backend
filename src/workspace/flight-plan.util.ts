import { BadRequestException } from '@nestjs/common';

export const PLAN_MESSAGES = new Set(['FPL', 'DLA', 'CHG', 'CNL']);
export const PLAN_FORMATS = new Set(['icao', 'inac']);
export const PLAN_STATUSES = new Set(['draft', 'prepared', 'presented', 'accepted', 'cancelled']);

export type FlightPlanInput = {
  message?: string;
  format?: string;
  status?: string;
  evidence?: string | null;
  notes?: string | null;
  form?: Record<string, unknown>;
  passengers?: { name?: string; surname?: string; document?: string; nationality?: string }[];
};

export function normalizeFlightPlan(body: FlightPlanInput, requireReady: boolean) {
  const message = (body.message?.trim().toUpperCase() || 'FPL') as string;
  const format = (body.format?.trim().toLowerCase() || 'icao') as string;
  const status = (body.status?.trim().toLowerCase() || 'draft') as string;
  if (!PLAN_MESSAGES.has(message)) throw new BadRequestException('Unknown ATS message');
  if (!PLAN_FORMATS.has(format)) throw new BadRequestException('format must be icao or inac');
  if (!PLAN_STATUSES.has(status)) throw new BadRequestException('Unknown flight-plan status');
  const form = asForm(body.form, format);
  const passengers = (body.passengers ?? [])
    .map((row) => ({
      name: row.name?.trim() ?? '',
      surname: row.surname?.trim() ?? '',
      document: row.document?.trim() ?? '',
      nationality: row.nationality?.trim() ?? '',
    }))
    .filter((row) => row.name || row.surname || row.document || row.nationality)
    .slice(0, 100);
  const evidence = body.evidence?.trim() ?? '';
  if (['presented', 'accepted'].includes(status) && !evidence) {
    throw new BadRequestException('Manual filing evidence is required once the plan is presented or accepted');
  }
  if (requireReady || status !== 'draft') {
    const issues = planIssues(form, message, true);
    if (issues.length) throw new BadRequestException(issues[0]);
  }
  return {
    message,
    format: form.format,
    status,
    evidence,
    notes: body.notes?.trim() ?? '',
    form,
    passengers,
    identification: String(form.identification).replace(/-/g, ''),
    route: String(form.route),
  };
}

type Equipment = 'unknown' | 'yes' | 'no';
type PlanForm = Record<string, string | boolean>;

function asForm(raw: Record<string, unknown> | undefined, format: string): PlanForm & { format: 'icao' | 'inac' } {
  const form: PlanForm = {
    format: format === 'inac' ? 'inac' : 'icao',
    scope: String(raw?.scope ?? ''),
    formNumber: String(raw?.formNumber ?? '').trim(),
    addressees: String(raw?.addressees ?? '').trim().toUpperCase(),
    filingTime: String(raw?.filingTime ?? '').trim().toUpperCase(),
    originator: String(raw?.originator ?? '').trim().toUpperCase(),
    specificAddress: String(raw?.specificAddress ?? '').trim().toUpperCase(),
    delegated: Boolean(raw?.delegated),
    identification: String(raw?.identification ?? '').trim().toUpperCase(),
    rules: String(raw?.rules ?? '').trim().toUpperCase(),
    flightType: String(raw?.flightType ?? '').trim().toUpperCase(),
    number: String(raw?.number ?? '').trim(),
    aircraftType: String(raw?.aircraftType ?? '').trim().toUpperCase(),
    wake: String(raw?.wake ?? '').trim().toUpperCase(),
    comNav: String(raw?.comNav ?? '').trim().toUpperCase(),
    surveillance: String(raw?.surveillance ?? '').trim().toUpperCase(),
    departure: String(raw?.departure ?? '').trim().toUpperCase(),
    departureTime: String(raw?.departureTime ?? '').trim(),
    speed: String(raw?.speed ?? '').trim().toUpperCase(),
    level: String(raw?.level ?? '').trim().toUpperCase(),
    route: String(raw?.route ?? '').trim().toUpperCase(),
    destination: String(raw?.destination ?? '').trim().toUpperCase(),
    eet: String(raw?.eet ?? '').trim(),
    alternate: String(raw?.alternate ?? '').trim().toUpperCase(),
    alternate2: String(raw?.alternate2 ?? '').trim().toUpperCase(),
    other: String(raw?.other ?? '').trim().toUpperCase(),
    endurance: String(raw?.endurance ?? '').trim(),
    persons: String(raw?.persons ?? '').trim().toUpperCase(),
    radioU: eq(raw?.radioU),
    radioV: eq(raw?.radioV),
    radioE: eq(raw?.radioE),
    survivalP: eq(raw?.survivalP),
    survivalD: eq(raw?.survivalD),
    survivalM: eq(raw?.survivalM),
    survivalJ: eq(raw?.survivalJ),
    jackets: eq(raw?.jackets),
    jacketL: eq(raw?.jacketL),
    jacketF: eq(raw?.jacketF),
    jacketU: eq(raw?.jacketU),
    jacketV: eq(raw?.jacketV),
    dinghies: eq(raw?.dinghies),
    dinghyNumber: String(raw?.dinghyNumber ?? '').trim(),
    dinghyCapacity: String(raw?.dinghyCapacity ?? '').trim(),
    dinghyCover: eq(raw?.dinghyCover),
    dinghyColor: String(raw?.dinghyColor ?? '').trim().toUpperCase(),
    aircraftColor: String(raw?.aircraftColor ?? '').trim(),
    remarks: String(raw?.remarks ?? '').trim(),
    remarksNone: Boolean(raw?.remarksNone),
    pic: String(raw?.pic ?? '').trim(),
    picLicense: String(raw?.picLicense ?? '').trim(),
    fo: String(raw?.fo ?? '').trim(),
    foLicense: String(raw?.foLicense ?? '').trim(),
    filedBy: String(raw?.filedBy ?? '').trim(),
    filedLicense: String(raw?.filedLicense ?? '').trim(),
    company: String(raw?.company ?? '').trim(),
    changes: String(raw?.changes ?? '').trim().toUpperCase(),
    manifestFlight: String(raw?.manifestFlight ?? '').trim().toUpperCase(),
    manifestRemarks: String(raw?.manifestRemarks ?? '').trim(),
  };
  return form as PlanForm & { format: 'icao' | 'inac' };
}

function eq(value: unknown): Equipment {
  return value === 'yes' || value === 'no' ? value : 'unknown';
}

export function planIssues(f: PlanForm, message = 'FPL', complete = true) {
  const issues: string[] = [];
  const str = (key: string) => String(f[key] ?? '');
  if (f.remarksNone && str('remarks').trim()) issues.push('19 N/ cannot combine remarks with none');
  const check = (key: string, regex: RegExp, label: string, required = true) => {
    const value = str(key);
    if ((complete && required && !value) || (value && !regex.test(value))) issues.push(label);
  };
  check('identification', /^(?=.{1,7}$)[A-Z0-9]+(?:-[A-Z0-9]+)?$/, '7 identification');
  check('departure', /^[A-Z]{4}$/, '13 departure');
  check('departureTime', /^(?:[01]\d|2[0-3])[0-5]\d$/, '13 time');
  check('destination', /^[A-Z]{4}$/, '16 destination');
  if (message !== 'FPL') {
    if (complete && message === 'CHG' && !str('changes')) issues.push('22 changes are required for CHG');
    return issues;
  }
  check('rules', /^[IVYZ]$/, '8 rules');
  check('flightType', /^[SNGMX]$/, '8 type of flight');
  check('aircraftType', /^[A-Z0-9]{2,4}$/, '9 aircraft type');
  check('wake', /^[HML]$/, '9 wake');
  check('comNav', /^[A-Z0-9]+$/, '10a equipment');
  check('surveillance', /^[A-Z0-9]+$/, '10b surveillance');
  check('speed', /^(?:[KN]\d{4}|M\d{3})$/, '15 speed');
  check('level', /^(?:[FA]\d{3}|[SM]\d{4}|VFR)$/, '15 level');
  check('eet', /^\d{2}[0-5]\d$/, '16 EET');
  check('endurance', /^\d{2}[0-5]\d$/, '19 endurance');
  check('persons', /^(?:\d{1,3}|TBN)$/, '19 persons');
  if (complete && !str('route')) issues.push('15 route');
  if (complete && !str('other')) issues.push('18 other information');
  if (complete && !str('pic')) issues.push('19 C pilot-in-command');
  if (complete && f.format === 'inac' && !str('scope')) issues.push('INAC national or international mark');
  return issues;
}

export type WeightBalanceInput = {
  source?: string;
  basicMass?: number;
  basicArm?: number;
  maxMass?: number;
  minCg?: number;
  maxCg?: number;
  stations?: { name?: string; mass?: number; arm?: number }[];
  notes?: string | null;
};

export function normalizeWeightBalance(body: WeightBalanceInput) {
  const source = body.source?.trim() ?? '';
  const basicMass = Number(body.basicMass);
  const basicArm = Number(body.basicArm);
  const maxMass = Number(body.maxMass);
  const minCg = Number(body.minCg);
  const maxCg = Number(body.maxCg);
  if (!source) throw new BadRequestException('AFM/POH source is required');
  if (![basicMass, basicArm, maxMass, minCg, maxCg].every(Number.isFinite) || basicMass <= 0 || maxMass <= 0) {
    throw new BadRequestException('Mass and CG references must be finite numbers');
  }
  if (minCg >= maxCg) throw new BadRequestException('minCg must be below maxCg');
  const stations = (body.stations ?? [])
    .map((row) => ({
      name: row.name?.trim() ?? '',
      mass: Number(row.mass),
      arm: Number(row.arm),
    }))
    .filter((row) => row.name);
  if (stations.some((row) => !Number.isFinite(row.mass) || row.mass < 0 || !Number.isFinite(row.arm))) {
    throw new BadRequestException('Each station needs a name, a non-negative mass and a finite arm');
  }
  const result = weightBalance({ basicMass, basicArm, maxMass, minCg, maxCg, stations });
  return { source, basicMass, basicArm, maxMass, minCg, maxCg, stations, notes: body.notes?.trim() ?? '', ...result };
}

export function weightBalance(input: {
  basicMass: number;
  basicArm: number;
  maxMass: number;
  minCg: number;
  maxCg: number;
  stations: { mass: number; arm: number }[];
}) {
  const mass = input.basicMass + input.stations.reduce((sum, row) => sum + row.mass, 0);
  const moment = input.basicMass * input.basicArm + input.stations.reduce((sum, row) => sum + row.mass * row.arm, 0);
  const cg = mass === 0 ? 0 : moment / mass;
  return { mass, moment, cg, withinLimits: mass <= input.maxMass && cg >= input.minCg && cg <= input.maxCg };
}
