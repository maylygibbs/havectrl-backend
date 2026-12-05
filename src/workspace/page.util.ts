import type { PoolClient } from 'pg';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export type PageParams = {
  page: number;
  pageSize: number;
  offset: number;
  q: string;
};

export type PageResult<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};

function firstQueryValue(value: unknown) {
  if (Array.isArray(value)) return String(value[0] ?? '');
  if (value == null) return '';
  return String(value);
}

export function queryValue(query: unknown, key: string) {
  const raw = query && typeof query === 'object' ? (query as Record<string, unknown>) : {};
  return firstQueryValue(raw[key]).trim();
}

function clampInt(raw: string, min: number, max: number, fallback: number) {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function pageParams(query: unknown): PageParams {
  const raw = query && typeof query === 'object' ? (query as Record<string, unknown>) : {};
  const page = clampInt(firstQueryValue(raw.page), 1, 1_000_000, 1);
  const pageSize = clampInt(firstQueryValue(raw.pageSize), 1, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE);
  const q = firstQueryValue(raw.q).trim().slice(0, 200);
  return { page, pageSize, offset: (page - 1) * pageSize, q };
}

export function pageResult<T>(items: T[], total: number, params: PageParams): PageResult<T> {
  return { items, page: params.page, pageSize: params.pageSize, total };
}

export function searchClause(q: string, columns: string[], paramIndex: number) {
  if (!q) return { sql: 'TRUE', params: [] as unknown[] };
  const pattern = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  return {
    sql: `(${columns.map((column) => `${column} ILIKE $${paramIndex} ESCAPE '\\'`).join(' OR ')})`,
    params: [pattern] as unknown[],
  };
}

export async function pagedSelect(
  db: PoolClient,
  input: {
    select: string;
    from: string;
    where: string;
    order: string;
    params: unknown[];
    page: PageParams;
  },
): Promise<PageResult<Record<string, unknown>>> {
  const limitAt = input.params.length + 1;
  const offsetAt = input.params.length + 2;
  const [count, data] = await Promise.all([
    db.query(`SELECT count(*)::int AS total FROM ${input.from} WHERE ${input.where}`, input.params),
    db.query(
      `SELECT ${input.select} FROM ${input.from} WHERE ${input.where} ORDER BY ${input.order} LIMIT $${limitAt} OFFSET $${offsetAt}`,
      [...input.params, input.page.pageSize, input.page.offset],
    ),
  ]);
  return pageResult(data.rows, Number(count.rows[0]?.total ?? 0), input.page);
}
