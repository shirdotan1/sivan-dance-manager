type Page = { data: unknown; count: number | null; error: { message: string } | null };

const PAGE = 1000;

/**
 * Every row, page by page: the API cuts one answer short silently (1,000 rows
 * by default). `page` must ask for the exact count, in a fixed order. Ends by
 * the count, so a lower limit on the server loses nothing either.
 */
export async function allRows<T>(what: string, page: (from: number, to: number) => PromiseLike<Page>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, count, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(`Database error (search ${what}): ${error.message}`);
    const got = data as T[];
    rows.push(...got);
    if (!got.length || rows.length >= (count ?? 0)) return rows;
  }
}
