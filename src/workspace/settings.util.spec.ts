import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  keepsAnActiveAdmin,
  normalizeCompany,
  normalizeNewUser,
  normalizePresentation,
  normalizeProfileCode,
  normalizeProfiles,
  normalizeUserUpdate,
} from './settings.util';

describe('normalizeCompany', () => {
  it('requires at least one field', () => {
    expect(() => normalizeCompany({})).toThrow(BadRequestException);
  });

  it('validates hex colors', () => {
    expect(() => normalizeCompany({ primaryColor: 'red' })).toThrow(BadRequestException);
    const row = normalizeCompany({ primaryColor: '#112233', accentColor: '#AABBCC' });
    expect(row.primaryColor).toBe('#112233');
  });

  it('allows empty tagline when explicitly sent', () => {
    const row = normalizeCompany({ tagline: '' });
    expect(row.tagline).toBe('');
  });
});

describe('normalizeProfileCode', () => {
  it('trims profile code', () => {
    expect(normalizeProfileCode(' piloto ')).toBe('piloto');
  });
});

describe('normalizePresentation', () => {
  it('accepts a known zone, date and clock', () => {
    expect(normalizePresentation({ zone: 'America/Caracas', dateFormat: 'DMY', clock: '24' })).toEqual({
      zone: 'America/Caracas',
      dateFormat: 'DMY',
      clock: '24',
    });
  });

  it('rejects an unknown zone', () => {
    expect(() => normalizePresentation({ zone: 'Mars/Base', dateFormat: 'DMY', clock: '24' })).toThrow(BadRequestException);
  });
});

describe('normalizeNewUser', () => {
  it('trims the account and requires a password of 8 characters', () => {
    expect(normalizeNewUser({ name: ' Ana Rivas ', email: ' Ana@DemoA.local ', password: '12345678', profile: ' piloto ' })).toEqual({
      name: 'Ana Rivas',
      email: 'ana@demoa.local',
      password: '12345678',
      profiles: ['piloto'],
      profile: 'piloto',
      listings: ['crew'],
    });
    expect(
      normalizeNewUser({
        name: 'Ana Rivas',
        email: 'ana@demoa.local',
        password: '12345678',
        profiles: ['piloto'],
        listings: ['training', 'crew'],
      }).listings,
    ).toEqual(['crew', 'training']);
  });

  it('rejects a short password and a missing email', () => {
    expect(() => normalizeNewUser({ name: 'Ana', email: 'ana@demoa.local', password: 'short', profile: 'piloto' })).toThrow(BadRequestException);
    expect(() => normalizeNewUser({ name: 'Ana', email: 'ana', password: '12345678', profile: 'piloto' })).toThrow(BadRequestException);
  });
});

describe('normalizeUserUpdate', () => {
  it('keeps the current password when the field is empty', () => {
    expect(normalizeUserUpdate({ name: 'Ana', profile: 'piloto', active: true, password: '' })).toEqual({
      name: 'Ana',
      profiles: ['piloto'],
      profile: 'piloto',
      active: true,
      password: undefined,
      listings: undefined,
    });
  });

  it('requires the active flag', () => {
    expect(() => normalizeUserUpdate({ name: 'Ana', profile: 'piloto', password: '' })).toThrow(BadRequestException);
  });
});

describe('normalizeProfiles', () => {
  it('keeps the five known roles and puts administrator first', () => {
    expect(normalizeProfiles({ profiles: ['tecnico', 'admin', 'tecnico'] })).toEqual(['admin', 'tecnico']);
  });

  it('rejects an empty list and an unknown role', () => {
    expect(() => normalizeProfiles({})).toThrow(BadRequestException);
    expect(() => normalizeProfiles({ profiles: ['no_existe'] })).toThrow(BadRequestException);
  });
});

describe('keepsAnActiveAdmin', () => {
  it('refuses to leave the company without an active administrator', () => {
    expect(keepsAnActiveAdmin({ targetIsActiveAdmin: true, activeAdminCount: 1, willBeActiveAdmin: false })).toBe(false);
    expect(keepsAnActiveAdmin({ targetIsActiveAdmin: true, activeAdminCount: 2, willBeActiveAdmin: false })).toBe(true);
  });
});
