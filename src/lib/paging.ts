type Page = { data: unknown; count: number | null; error: { message: string } | null };

const PAGE = 1000;
const ATTEMPTS = 4;

/** For every list query that can grow: `.select(columns, EXACT).order(a unique key).range(from, to)`. */
export const EXACT = { count: "exact" } as const;

/** A row's content, whatever order its nested rows came in (they are not sorted by the database). */
const content = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(content).sort().join()}]`
    : v && typeof v === "object"
      ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${content(x)}`).join()}}`
      : JSON.stringify(v);

/**
 * Every row, page by page: the API cuts one answer short silently (1,000 rows
 * by default). `page` must ask for the exact count, ordered by a unique key.
 * Ends by the count, so a lower limit on the server loses nothing either.
 * One page is one statement, so it is whole. With more, rows replaced between
 * pages could be skipped even when the count stays the same: an answer counts
 * only when two full reads in a row are identical, and after four reads it
 * fails. Never a partial answer.
 */
export async function allRows<T>(what: string, page: (from: number, to: number) => PromiseLike<Page>): Promise<T[]> {
  let why = "the rows kept changing while they were read";
  let previous: string[] | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const rows: T[] = [];
    let total: number | null = null;
    let steady = true;
    let pages = 0;
    do {
      const { data, count, error } = await page(rows.length, rows.length + PAGE - 1);
      if (error) {
        if (!rows.length) throw new Error(`Database error (${what}): ${error.message}`);
        why = error.message; // a later page: rows removed meanwhile, or a real error that the next attempt repeats
        break;
      }
      if (count === null) throw new Error(`Database error (${what}): no row count`);
      steady = total === null || total === count;
      total = count;
      const got = data as T[];
      if (!got.length) break;
      rows.push(...got);
      pages++;
    } while (steady && rows.length < total);
    if (!steady || rows.length !== total) {
      previous = null;
      continue;
    }
    if (pages <= 1) return rows;
    const now = rows.map(content);
    if (previous?.length === now.length && now.every((row, i) => row === previous![i])) return rows;
    previous = now;
  }
  throw new Error(`Database error (${what}): ${why}`);
}
