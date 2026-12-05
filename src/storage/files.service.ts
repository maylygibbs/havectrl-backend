import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { createReadStream, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  assertAircraftWrite,
  assertFlightsWrite,
  assertModule,
  canSeeCrewFile,
  hasProfile,
  profilesOf,
} from '../access';
import { pageParams, pagedSelect, searchClause } from '../workspace/page.util';
import { ConfigRegistry } from '../tenancy/config-registry';
import { HaveRequest } from '../tenancy/tenant.middleware';
import { libraryLicenseExpired } from '../workspace/library.util';
import {
  absoluteStoragePath,
  ensureDirForFile,
  storageKeyBelongsToTenant,
  storageRoot,
  tenantObjectPath,
} from './storage-paths';

const ALLOWED_MODULES = new Set(['aircraft', 'library', 'crew', 'communication', 'flights', 'operations', 'maintenance', 'sms', 'training']);

@Injectable()
export class FilesService {
  constructor(private readonly registry: ConfigRegistry) {}

  private moduleForStorage(module: string) {
    const key = module?.trim();
    if (!key || !ALLOWED_MODULES.has(key)) {
      throw new BadRequestException(
        'module must be aircraft, library, crew, communication, flights, operations, maintenance, sms, or training',
      );
    }
    return key;
  }

  private assertWriteModule(req: HaveRequest, mod: string) {
    if (mod === 'aircraft') assertAircraftWrite(req);
    if (mod === 'flights') assertFlightsWrite(req);
  }

  private async assertCrewFileEntity(
    req: HaveRequest,
    db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
    entityId: string,
  ) {
    const worker = await db.query(
      `SELECT email, team FROM crew.workers WHERE id = $1 AND deleted_at IS NULL`,
      [entityId],
    );
    if (!worker.rows[0]) throw new NotFoundException('Worker not found');
    if (
      !canSeeCrewFile(
        profilesOf(req),
        req.user?.sub ?? '',
        String(worker.rows[0].email ?? ''),
        String(worker.rows[0].team ?? ''),
      )
    ) {
      throw new ForbiddenException('This profile cannot store files on that crew file');
    }
  }

  list(req: HaveRequest, module: string, entityId?: string) {
    const mod = this.moduleForStorage(module);
    assertModule(req, mod);
    const slug = req.tenantSlug;
    if (!slug) throw new BadRequestException('Domain not registered');
    const page = pageParams(req.query);
    const search = searchClause(page.q, ['original_name', 'mime_type'], entityId ? 3 : 2);
    return this.registry.withTenant(slug, async (db) => {
      if (mod === 'crew') {
        if (entityId) await this.assertCrewFileEntity(req, db, entityId);
        else if (!canSeeCrewFile(profilesOf(req), req.user?.sub ?? '', 'nobody-not-a-file@invalid', '')) {
          throw new ForbiddenException('This profile cannot list every crew file');
        }
      }
      const purpose = storagePurpose((req.query as { purpose?: unknown }).purpose);
      const unlinked = String((req.query as { unlinked?: unknown }).unlinked ?? '') === '1';
      const params: unknown[] = entityId ? [mod, entityId, ...search.params] : [mod, ...search.params];
      const entityFilter = entityId ? 'AND entity_id = $2' : '';
      const purposeFilter = purpose ? `AND purpose = '${purpose}'` : '';
      const unlinkedFilter = unlinked ? 'AND record_id IS NULL' : '';
      return pagedSelect(db, {
        select: 'id, module, entity_id, record_id, original_name, mime_type, byte_size, created_at::text AS created_at',
        from: 'storage.files',
        where: `deleted_at IS NULL AND module = $1 ${entityFilter} ${purposeFilter} ${unlinkedFilter} AND ${search.sql}`,
        order: 'created_at DESC',
        params,
        page,
      });
    });
  }

  async uploadMultipart(req: HaveRequest) {
    const slug = req.tenantSlug;
    if (!slug) throw new BadRequestException('Domain not registered');
    let buffer: Buffer | null = null;
    let originalName = 'upload.bin';
    let mimeType = 'application/octet-stream';
    let moduleRaw = '';
    let entityRaw = '';
    let purposeRaw = '';
    let recordRaw = '';
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        buffer = await part.toBuffer();
        originalName = part.filename || originalName;
        mimeType = part.mimetype || mimeType;
      } else if (part.fieldname === 'module') {
        moduleRaw = String(await part.value);
      } else if (part.fieldname === 'entityId') {
        entityRaw = String(await part.value);
      } else if (part.fieldname === 'purpose') {
        purposeRaw = String(await part.value);
      } else if (part.fieldname === 'recordId') {
        recordRaw = String(await part.value);
      }
    }
    if (!buffer) throw new BadRequestException('file is required');
    const purpose = assertStoragePurpose(purposeRaw, mimeType, originalName);
    const mod = this.moduleForStorage(moduleRaw);
    assertModule(req, mod);
    this.assertWriteModule(req, mod);
    const entityId = entityRaw.trim() || null;
    const recordId = recordRaw.trim() || null;
    if (recordId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recordId)) {
      throw new BadRequestException('recordId must be a uuid');
    }
    if (recordId && !entityId) throw new BadRequestException('recordId needs the person');
    if (buffer.length === 0) throw new BadRequestException('empty file');
    const maxBytes = Number(process.env.STORAGE_MAX_BYTES ?? 15 * 1024 * 1024);
    if (buffer.length > maxBytes) throw new BadRequestException('file too large');

    const fileId = randomUUID();
    const storageKey = tenantObjectPath(slug, fileId, originalName);
    const absolute = absoluteStoragePath(storageKey);
    ensureDirForFile(absolute);
    writeFileSync(absolute, buffer);

    return this.registry.withTenant(slug, async (db) => {
      try {
        if (mod === 'crew' && entityId) await this.assertCrewFileEntity(req, db, entityId);
        if (mod === 'crew' && recordId) {
          const doc = await db.query(
            `SELECT id FROM crew.worker_documents
             WHERE id = $1 AND worker_id = $2 AND deleted_at IS NULL`,
            [recordId, entityId],
          );
          if (!doc.rows[0]) throw new BadRequestException('The file must belong to a document of this person');
        }
        const { rows } = await db.query(
          `INSERT INTO storage.files
             (id, module, entity_id, record_id, original_name, mime_type, byte_size, storage_key, uploaded_by, purpose)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id, module, entity_id, record_id, original_name, mime_type, byte_size, created_at::text AS created_at`,
          [
            fileId,
            mod,
            entityId,
            recordId,
            originalName,
            mimeType,
            buffer.length,
            storageKey,
            req.user?.sub ?? null,
            purpose,
          ],
        );
        return rows[0];
      } catch (err) {
        try {
          unlinkSync(absolute);
        } catch {
          /* ignore */
        }
        throw err;
      }
    });
  }

  async download(
    req: HaveRequest,
    id: string,
    intent?: string,
  ): Promise<{ stream: StreamableFile; name: string; mime: string }> {
    const slug = req.tenantSlug;
    if (!slug) throw new BadRequestException('Domain not registered');
    const row = await this.registry.withTenant(slug, async (db) => {
      const { rows } = await db.query(
        `SELECT module, entity_id, original_name, mime_type, storage_key
         FROM storage.files WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      const file = rows[0] as
        | { module: string; entity_id: string | null; original_name: string; mime_type: string; storage_key: string }
        | undefined;
      if (!file) return undefined;
      if (file.module === 'crew' && file.entity_id) {
        await this.assertCrewFileEntity(req, db, file.entity_id);
      }
      if (file.module === 'library' && file.entity_id) {
        const doc = await db.query(
          `SELECT status, audience, allow_download, expires_on::text AS expires_on, uploaded_by
             FROM library.documents WHERE id = $1 AND deleted_at IS NULL`,
          [file.entity_id],
        );
        const document = doc.rows[0];
        if (!document) throw new NotFoundException('File not found');
        const admin = hasProfile(req, 'admin');
        const email = (req.user?.sub ?? '').toLowerCase();
        const expired = libraryLicenseExpired(document.expires_on);
        const published =
          ['current', 'superseded'].includes(String(document.status)) &&
          document.audience === 'organization' &&
          !expired;
        const ownDraft =
          ['draft', 'under_review'].includes(String(document.status)) &&
          String(document.uploaded_by ?? '').toLowerCase() === email;
        if (!admin && !published && !ownDraft) throw new NotFoundException('File not found');
        if (!admin && expired) throw new ForbiddenException('The licence of this original has expired');
        if (intent === 'download' && !admin && !document.allow_download) {
          throw new ForbiddenException('Download is not allowed for this edition');
        }
      }
      if (file.module === 'communication' && file.entity_id) {
        const minutes = await db.query(
          `SELECT m.organizer_email
             FROM comms.minutes mn
             JOIN comms.meetings m ON m.id = mn.meeting_id AND m.deleted_at IS NULL
            WHERE mn.id = $1 AND mn.deleted_at IS NULL
              AND ($2::boolean
                   OR lower(COALESCE(m.organizer_email, '')) = lower($3)
                   OR EXISTS (
                        SELECT 1 FROM comms.meeting_participants p
                        WHERE p.meeting_id = m.id AND lower(p.email) = lower($3)
                      ))`,
          [file.entity_id, hasProfile(req, 'admin'), req.user?.sub ?? ''],
        );
        if (!minutes.rows[0]) throw new NotFoundException('File not found');
      }
      return file;
    });
    if (!row) throw new NotFoundException('File not found');
    assertModule(req, row.module);
    if (!storageKeyBelongsToTenant(slug, row.storage_key)) {
      throw new NotFoundException('File not found');
    }
    const absolute = absoluteStoragePath(row.storage_key);
    const stream = createReadStream(absolute);
    return {
      stream: new StreamableFile(stream, { type: row.mime_type, disposition: `attachment; filename="${row.original_name}"` }),
      name: row.original_name,
      mime: row.mime_type,
    };
  }

  softDelete(req: HaveRequest, id: string) {
    const slug = req.tenantSlug;
    if (!slug) throw new BadRequestException('Domain not registered');
    return this.registry.withTenant(slug, async (db) => {
      const found = await db.query(
        `SELECT module, entity_id FROM storage.files
         WHERE id = $1 AND deleted_at IS NULL
           AND replace(storage_key, E'\\\\', '/') LIKE $2`,
        [id, `${slug}/%`],
      );
      const mod = found.rows[0]?.module as string | undefined;
      if (!mod) throw new NotFoundException('File not found');
      assertModule(req, mod);
      this.assertWriteModule(req, mod);
      const entityId = found.rows[0]?.entity_id as string | null | undefined;
      if (mod === 'crew' && entityId) await this.assertCrewFileEntity(req, db, entityId);
      const { rows } = await db.query(
        `UPDATE storage.files SET deleted_at = now() WHERE id = $1 RETURNING id`,
        [id],
      );
      return { ok: true, id: rows[0]?.id };
    });
  }

  storageSummary() {
    return { root: storageRoot(), maxBytes: Number(process.env.STORAGE_MAX_BYTES ?? 15 * 1024 * 1024) };
  }
}

const STORAGE_PURPOSES = new Set(['photo', 'document', 'attachment']);

function storagePurpose(value: unknown) {
  const purpose = String(value ?? '').trim();
  return STORAGE_PURPOSES.has(purpose) ? purpose : '';
}

function assertStoragePurpose(raw: string, mimeType: string, originalName: string) {
  const purpose = storagePurpose(raw) || 'attachment';
  if (purpose === 'photo' && !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    throw new BadRequestException('photo must be jpeg, png, or webp');
  }
  const pdf = mimeType === 'application/pdf' || originalName.toLowerCase().endsWith('.pdf');
  if (purpose === 'document' && !pdf) throw new BadRequestException('document file must be a PDF');
  return purpose;
}
