import { BadRequestException } from '@nestjs/common';
import { DirectoryListing, normalizeListings } from './training.util';

export type CompanyInput = {
  displayName?: string;
  tagline?: string;
  primaryColor?: string;
  accentColor?: string;
  legalName?: string;
  taxId?: string;
  address?: string;
  contactEmail?: string;
  contactPhone?: string;
};

export const PRESENTATION_ZONES = ['UTC', 'America/Caracas', 'America/Bogota', 'America/New_York', 'Europe/Madrid'] as const;
export const PRESENTATION_DATES = ['DMY', 'MDY'] as const;
export const PRESENTATION_CLOCKS = ['24', '12'] as const;

export type PresentationInput = {
  zone?: string;
  dateFormat?: string;
  clock?: string;
};

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function normalizeCompany(body: CompanyInput) {
  const displayName = body.displayName !== undefined ? body.displayName.trim() : undefined;
  const tagline = body.tagline !== undefined ? body.tagline.trim() : undefined;
  const primaryColor = body.primaryColor !== undefined ? body.primaryColor.trim() : undefined;
  const accentColor = body.accentColor !== undefined ? body.accentColor.trim() : undefined;
  if (primaryColor && !HEX.test(primaryColor)) {
    throw new BadRequestException('primaryColor must be a hex color like #112233');
  }
  if (accentColor && !HEX.test(accentColor)) {
    throw new BadRequestException('accentColor must be a hex color like #112233');
  }
  const legalName = body.legalName !== undefined ? body.legalName.trim() : undefined;
  const taxId = body.taxId !== undefined ? body.taxId.trim() : undefined;
  const address = body.address !== undefined ? body.address.trim() : undefined;
  const contactEmail = body.contactEmail !== undefined ? body.contactEmail.trim() : undefined;
  const contactPhone = body.contactPhone !== undefined ? body.contactPhone.trim() : undefined;
  if (
    displayName === undefined &&
    tagline === undefined &&
    primaryColor === undefined &&
    accentColor === undefined &&
    legalName === undefined &&
    taxId === undefined &&
    address === undefined &&
    contactEmail === undefined &&
    contactPhone === undefined
  ) {
    throw new BadRequestException('At least one field is required');
  }
  return {
    displayName: displayName === undefined ? undefined : displayName || undefined,
    tagline,
    primaryColor: primaryColor || undefined,
    accentColor: accentColor || undefined,
    legalName,
    taxId,
    address,
    contactEmail,
    contactPhone,
  };
}

export function normalizePresentation(body: PresentationInput) {
  const zone = body.zone?.trim();
  const dateFormat = body.dateFormat?.trim();
  const clock = body.clock?.trim();
  if (!zone || !dateFormat || !clock) {
    throw new BadRequestException('zone, dateFormat and clock are required');
  }
  if (!PRESENTATION_ZONES.includes(zone as (typeof PRESENTATION_ZONES)[number])) {
    throw new BadRequestException('Unknown timezone');
  }
  if (!PRESENTATION_DATES.includes(dateFormat as (typeof PRESENTATION_DATES)[number])) {
    throw new BadRequestException('Unknown date format');
  }
  if (!PRESENTATION_CLOCKS.includes(clock as (typeof PRESENTATION_CLOCKS)[number])) {
    throw new BadRequestException('Unknown clock format');
  }
  return { zone, dateFormat, clock };
}

export function keepsAnActiveAdmin(input: {
  targetIsActiveAdmin: boolean;
  activeAdminCount: number;
  willBeActiveAdmin: boolean;
}) {
  if (!input.targetIsActiveAdmin || input.willBeActiveAdmin) return true;
  return input.activeAdminCount > 1;
}

export const ACCESS_PROFILES = [
  'admin',
  'jefe_operaciones',
  'jefe_pilotos',
  'jefe_sms',
  'jefe_cabina',
  'jefe_mantenimiento',
  'jefe_despacho',
  'piloto',
  'piloto_al_mando',
  'primer_oficial',
  'tripulante_cabina',
  'despachador',
  'tecnico',
  'jefe_instruccion',
  'responsable_plataforma',
  'instructor',
  'evaluador',
  'coordinador_formacion',
  'emisor_academico',
  'auditor_formacion',
  'alumno_interno',
  'alumno_externo',
] as const;

export function normalizeProfileCode(code: string | undefined) {
  const trimmed = code?.trim();
  if (!trimmed) throw new BadRequestException('profile code is required');
  return trimmed;
}

export function normalizeProfiles(input: { profiles?: unknown; profile?: string }) {
  const raw = Array.isArray(input.profiles) ? input.profiles : input.profile ? [input.profile] : [];
  const codes = [...new Set(raw.map((value) => String(value ?? '').trim()).filter(Boolean))];
  if (!codes.length) throw new BadRequestException('At least one role is required');
  if (codes.some((code) => !ACCESS_PROFILES.includes(code as (typeof ACCESS_PROFILES)[number]))) {
    throw new BadRequestException('Unknown profile');
  }
  return ACCESS_PROFILES.filter((code) => codes.includes(code));
}

export function primaryProfile(codes: string[]) {
  return ACCESS_PROFILES.find((code) => codes.includes(code)) ?? codes[0] ?? '';
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeNewUser(body: {
  name?: string;
  email?: string;
  password?: string;
  profile?: string;
  profiles?: unknown;
  listings?: unknown;
}) {
  const name = body.name?.trim() ?? '';
  const email = body.email?.trim().toLowerCase() ?? '';
  const password = body.password ?? '';
  const profiles = normalizeProfiles(body);
  const listings = body.listings === undefined ? (['crew'] as DirectoryListing[]) : normalizeListings(body.listings);
  if (name.length < 2) throw new BadRequestException('name is required');
  if (!EMAIL.test(email)) throw new BadRequestException('email is required');
  if (password.length < 8) throw new BadRequestException('password must be at least 8 characters');
  return { name, email, password, profiles, profile: primaryProfile(profiles), listings };
}

export function normalizeUserUpdate(body: {
  name?: string;
  profile?: string;
  profiles?: unknown;
  active?: boolean;
  password?: string;
  listings?: unknown;
}) {
  const name = body.name?.trim() ?? '';
  const profiles = normalizeProfiles(body);
  const password = body.password ?? '';
  if (name.length < 2) throw new BadRequestException('name is required');
  if (typeof body.active !== 'boolean') throw new BadRequestException('active is required');
  if (password && password.length < 8) throw new BadRequestException('password must be at least 8 characters');
  return {
    name,
    profiles,
    profile: primaryProfile(profiles),
    active: body.active,
    password: password || undefined,
    listings: body.listings === undefined ? undefined : normalizeListings(body.listings),
  };
}
