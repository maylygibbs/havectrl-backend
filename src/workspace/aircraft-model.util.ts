import { BadRequestException } from '@nestjs/common';

export type AircraftModelInput = {
  code?: string;
  manufacturer?: string | null;
  typeDesignator?: string | null;
  notes?: string | null;
};

function optionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const text = value?.trim() ?? '';
  return text || null;
}

export function normalizeAircraftModel(body: AircraftModelInput, requireAll: boolean) {
  const code = body.code?.trim().toUpperCase();
  if (requireAll && !code) throw new BadRequestException('code is required');
  const designator = optionalText(body.typeDesignator);
  const typeDesignator = designator ? designator.toUpperCase() : designator;
  if (typeDesignator && !/^[A-Z0-9]{2,4}$/.test(typeDesignator)) {
    throw new BadRequestException('typeDesignator must be 2 to 4 letters or digits');
  }
  return {
    code: code || undefined,
    manufacturer: optionalText(body.manufacturer),
    typeDesignator,
    notes: optionalText(body.notes),
  };
}
