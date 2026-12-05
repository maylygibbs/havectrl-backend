import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE, pageParams, pageResult, queryValue, searchClause } from './page.util';

describe('pageParams', () => {
  it('defaults to page 1 and the standard size', () => {
    expect(pageParams({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE, offset: 0, q: '' });
  });

  it('reads page, pageSize and q from the query', () => {
    expect(pageParams({ page: '3', pageSize: '10', q: ' ana ' })).toEqual({
      page: 3,
      pageSize: 10,
      offset: 20,
      q: 'ana',
    });
  });

  it('caps pageSize and rejects non-positive pages', () => {
    expect(pageParams({ page: '0', pageSize: '999' })).toMatchObject({ page: 1, pageSize: 100, offset: 0 });
  });

  it('takes the first value when Fastify repeats a key', () => {
    expect(pageParams({ page: ['2', '9'], q: ['sms'] })).toMatchObject({ page: 2, q: 'sms', offset: 20 });
  });
});

describe('pageResult', () => {
  it('keeps the requested page metadata', () => {
    const params = pageParams({ page: '2', pageSize: '5' });
    expect(pageResult([{ id: 'a' }], 12, params)).toEqual({
      items: [{ id: 'a' }],
      page: 2,
      pageSize: 5,
      total: 12,
    });
  });
});

describe('queryValue', () => {
  it('reads a single extra filter and ignores blanks', () => {
    expect(queryValue({ kind: 'fee', base: ['CCS', 'CCS'] }, 'kind')).toBe('fee');
    expect(queryValue({ base: ['CCS', 'CCS'] }, 'base')).toBe('CCS');
    expect(queryValue({}, 'kind')).toBe('');
  });
});

describe('searchClause', () => {
  it('is TRUE when the query is empty', () => {
    expect(searchClause('', ['name'], 2)).toEqual({ sql: 'TRUE', params: [] });
  });

  it('escapes LIKE wildcards', () => {
    const clause = searchClause('a%b_c', ['u.name', 'u.email'], 3);
    expect(clause.params).toEqual(['%a\\%b\\_c%']);
    expect(clause.sql).toBe("(u.name ILIKE $3 ESCAPE '\\' OR u.email ILIKE $3 ESCAPE '\\')");
  });
});
