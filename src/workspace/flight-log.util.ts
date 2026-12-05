import { BadRequestException } from '@nestjs/common';

export type FlightLogCrewInput = {
  workerId?: string;
  functionCode?: string;
  countsAsFlight?: boolean;
};

export type FlightLogInput = {
  blockMinutes?: number;
  flightMinutes?: number;
  cycles?: number;
  pilotName?: string;
  reviewStatus?: string;
  notes?: string;
  book?: string;
  nightMinutes?: number;
  instrumentMinutes?: number;
  reason?: string;
  crew?: FlightLogCrewInput[];
};

export function normalizeFlightLog(body: FlightLogInput, requireAll: boolean) {
  const blockMinutes = body.blockMinutes != null ? Number(body.blockMinutes) : undefined;
  const flightMinutes = body.flightMinutes != null ? Number(body.flightMinutes) : undefined;
  const cycles = body.cycles != null ? Number(body.cycles) : undefined;
  const nightMinutes = body.nightMinutes != null ? Number(body.nightMinutes) : 0;
  const instrumentMinutes = body.instrumentMinutes != null ? Number(body.instrumentMinutes) : 0;
  const pilotName = body.pilotName?.trim();
  const reviewStatus = body.reviewStatus?.trim() || 'pending';
  const notes = body.notes?.trim() ?? '';
  const book = body.book?.trim() ?? '';
  const reason = body.reason?.trim() ?? '';

  if (requireAll) {
    if (
      blockMinutes == null ||
      flightMinutes == null ||
      cycles == null ||
      !pilotName
    ) {
      throw new BadRequestException('blockMinutes, flightMinutes, cycles and pilotName are required');
    }
  }

  for (const [label, value] of [
    ['blockMinutes', blockMinutes],
    ['flightMinutes', flightMinutes],
    ['cycles', cycles],
    ['nightMinutes', nightMinutes],
    ['instrumentMinutes', instrumentMinutes],
  ] as const) {
    if (value != null && (!Number.isFinite(value) || value < 0)) {
      throw new BadRequestException(`${label} must be a non-negative number`);
    }
  }
  const flight = flightMinutes ?? 0;
  if (nightMinutes > flight || instrumentMinutes > flight) {
    throw new BadRequestException('Night and instrument minutes cannot exceed flight minutes');
  }

  return {
    blockMinutes: blockMinutes ?? 0,
    flightMinutes: flight,
    cycles: cycles ?? 0,
    nightMinutes,
    instrumentMinutes,
    pilotName: pilotName ?? '',
    reviewStatus,
    notes,
    book,
    reason,
    crew: Array.isArray(body.crew) ? body.crew : [],
  };
}
