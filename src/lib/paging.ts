type Page = { data: unknown; count: number | null; error: { message: string } | null };

const PAGE = 1000;
const ATTEMPTS = 3;

/** For every list query that can grow: `.select(columns, EXACT).order(a unique key).range(from, to)`. */
export const EXACT = { count: "exact" } as const;

/**
 * Every row, page by page: the API cuts one answer short silently (1,000 rows
 * by default). `page` must ask for the exact count, ordered by a unique key.
 * Ends by the count, so a lower limit on the server loses nothing either.
 * Rows added or removed between pages could be skipped or repeated: then it
 * reads again, and after three times it fails. Never a partial answer.
 */
export async function allRows<T>(what: string, page: (from: number, to: number) => PromiseLike<Page>): Promise<T[]> {
  let why = "the rows kept changing while they were read";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const rows: T[] = [];
    let total: number | null = null;
    let steady = true;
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
    } while (steady && rows.length < total);
    if (steady && rows.length === total) return rows;
  }
  throw new Error(`Database error (${what}): ${why}`);
}
