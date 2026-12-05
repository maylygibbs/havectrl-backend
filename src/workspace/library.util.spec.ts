import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertLibraryPublish,
  assertReadyToPublish,
  libraryLicenseExpired,
  nextLibraryStatus,
  normalizeBookmark,
  normalizeLibraryDocument,
} from './library.util';

describe('library', () => {
  it('groups a new edition under the same reference and starts as a draft', () => {
    const row = normalizeLibraryDocument(
      {
        code: ' om-a ',
        title: 'Operations manual',
        category: 'Manual',
        edition: 'Rev 2',
        language: 'ES',
        reference: 'om',
      },
      true,
    );
    expect(row).toMatchObject({ code: 'OM-A', language: 'es', reference: 'OM', status: 'draft', audience: 'organization' });
  });

  it('lets only an administrator publish, and keeps a bookmark on a page', () => {
    expect(() => assertLibraryPublish('piloto', 'current')).toThrow(ForbiddenException);
    expect(() => assertLibraryPublish('admin', 'current')).not.toThrow();
    expect(normalizeBookmark({ documentId: 'doc', page: 12, note: ' Check ' }).note).toBe('Check');
    expect(() => normalizeBookmark({ documentId: 'doc', page: 0 })).toThrow(/page/);
  });

  it('rejects an unofficial URL and a future effective date on publish', () => {
    expect(() => normalizeLibraryDocument({ officialUrl: 'http://example.com' }, false)).toThrow(/HTTPS/);
    expect(() =>
      assertReadyToPublish({
        publisher: 'INAC',
        source: 'Official site',
        license: 'Internal use',
        editionVerified: true,
        hasFile: true,
        effectiveOn: '2099-01-01',
      }),
    ).toThrow(/effective date/);
  });

  it('follows the publication flow and treats an expired licence as closed', () => {
    expect(() => nextLibraryStatus('draft', 'current')).toThrow(BadRequestException);
    nextLibraryStatus('approved', 'current');
    expect(libraryLicenseExpired('2020-01-01', '2026-11-21')).toBe(true);
    expect(libraryLicenseExpired(null, '2026-11-21')).toBe(false);
  });
});
