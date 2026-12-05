import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PoolClient } from 'pg';
import { modulesFor, sessionCapabilities } from '../access';
import { verifyPassword } from '../db/password';
import { ACCESS_PROFILES } from '../workspace/settings.util';
import { ConfigRegistry } from '../tenancy/config-registry';
import { TenantSlug } from '../tenancy/tenants';

@Injectable()
export class AuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly registry: ConfigRegistry,
  ) {}

  async login(email: string, password: string, tenantSlug: TenantSlug) {
    const tenant = this.registry.getTenant(tenantSlug);
    const row = await this.registry.withTenant(tenantSlug, async (db) => {
      const userRes = await db.query<{
        id: string;
        email: string;
        password_hash: string;
        name: string;
        active: boolean;
        profile: string | null;
        preferred_language: string;
      }>(
        `SELECT u.id::text AS id, u.email, u.password_hash, u.name, u.active, p.code AS profile,
                u.preferred_language
         FROM identity.users u
         LEFT JOIN identity.profiles p ON p.id = u.profile_id AND p.deleted_at IS NULL
         WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL
         LIMIT 1`,
        [email.trim()],
      );
      const user = userRes.rows[0];
      if (!user || !user.active || !verifyPassword(password, user.password_hash)) return null;
      const profiles = await this.profileCodes(db, user.id, user.profile);
      return { ...user, profiles };
    });

    if (!row) throw new UnauthorizedException('Invalid credentials');

    const profiles = row.profiles;
    const profile = profiles[0] ?? '';
    const accessToken = this.jwt.sign({
      sub: row.email,
      tenantId: tenant.slug,
      name: row.name,
      profile,
      profiles,
    });
    const branding = await this.registry.branding(tenant.slug);
    return {
      accessToken,
      user: {
        email: row.email,
        name: row.name,
        profile,
        profiles,
        preferredLanguage: row.preferred_language || 'en',
      },
      modules: modulesFor(profiles),
      capabilities: sessionCapabilities(profiles),
      tenant: { slug: tenant.slug, name: tenant.name, database: tenant.database },
      branding,
    };
  }

  async me(tenantSlug: TenantSlug, email: string) {
    const tenant = this.registry.getTenant(tenantSlug);
    const row = await this.registry.withTenant(tenantSlug, async (db) => {
      const userRes = await db.query<{
        id: string;
        email: string;
        name: string;
        active: boolean;
        profile: string | null;
        preferred_language: string;
      }>(
        `SELECT u.id::text AS id, u.email, u.name, u.active, p.code AS profile, u.preferred_language
         FROM identity.users u
         LEFT JOIN identity.profiles p ON p.id = u.profile_id AND p.deleted_at IS NULL
         WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL
         LIMIT 1`,
        [email],
      );
      const user = userRes.rows[0];
      if (!user) return null;
      const profiles = await this.profileCodes(db, user.id, user.profile);
      return { ...user, profiles };
    });
    if (!row || !row.active) return null;
    const profiles = row.profiles;
    const profile = profiles[0] ?? '';
    const branding = await this.registry.branding(tenant.slug);
    return {
      user: {
        email: row.email,
        name: row.name,
        profile,
        profiles,
        preferredLanguage: row.preferred_language || 'en',
      },
      modules: modulesFor(profiles),
      capabilities: sessionCapabilities(profiles),
      tenant: { slug: tenant.slug, name: tenant.name, database: tenant.database },
      branding,
    };
  }

  private async profileCodes(db: PoolClient, userId: string, fallback: string | null) {
    const { rows } = await db.query<{ code: string }>(
      `SELECT p.code
       FROM identity.user_profiles up
       JOIN identity.profiles p ON p.id = up.profile_id AND p.deleted_at IS NULL
       WHERE up.user_id = $1`,
      [userId],
    );
    const codes = rows.map((row) => row.code);
    if (codes.length) return ACCESS_PROFILES.filter((code) => codes.includes(code));
    return fallback ? [fallback] : [];
  }
}
