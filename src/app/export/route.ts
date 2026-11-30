import { createClient } from "@/lib/supabase/server";
import { todayIso } from "@/lib/format";
import { allRows, EXACT } from "@/lib/paging";
import { testFault } from "@/lib/testFaults";

/** Every table and its key, in dependency order (so a restore can insert top to bottom). */
const TABLES = {
  spaces: ["id"],
  students: ["id"],
  groups: ["id"],
  group_members: ["group_id", "student_id"],
  songs: ["id"],
  lesson_series: ["id"],
  lessons: ["id"],
  lesson_participants: ["lesson_id", "student_id"],
  lesson_songs: ["lesson_id", "song_id"],
  projects: ["id"],
  project_participants: ["project_id", "student_id"],
  sessions: ["id"],
  session_payments: ["session_id", "student_id"],
  session_songs: ["session_id", "song_id"],
  media_items: ["id"],
} as const;

/**
 * GET /export — downloads all data as one JSON file (sivan-backup-YYYY-MM-DD.json).
 * Signed-in only: checked here as well as by the proxy and by RLS.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return new Response("נדרשת התחברות.", { status: 401 });

  const tables: Record<string, unknown[]> = {};
  const sourceCounts: Record<string, number> = {};
  for (const [table, keys] of Object.entries(TABLES)) {
    try {
      tables[table] = await allRows(`export ${table}`, (from, to) =>
        keys.reduce((q, k) => q.order(k), supabase.from(table).select("*", EXACT)).range(from, to),
      );
    } catch (e) {
      console.error("export failed", e);
      return new Response(`הייצוא נכשל (${table}).`, { status: 500 });
    }
  }
  if (await testFault("exportShort")) tables.songs.pop();

  // A backup is whole or it fails: every table is counted again in the database after all were read.
  for (const table of Object.keys(TABLES)) {
    const { count, error } = await supabase.from(table).select("*", { count: "exact", head: true });
    if (error || count === null) return new Response(`הייצוא נכשל (ספירת ${table}).`, { status: 500 });
    if (count !== tables[table].length) {
      return new Response(`הייצוא לא הושלם: ב־${table} יש ${count} שורות ונקראו ${tables[table].length}. לא נוצר קובץ; כדאי לנסות שוב.`, { status: 500 });
    }
    sourceCounts[table] = count;
  }

  const date = todayIso();
  const body = JSON.stringify(
    {
      app: "sivan-dance-manager",
      format: 1,
      exportedAt: new Date().toISOString(),
      // Media rows are included; the photo/video files themselves live in R2 and are not.
      note: "קבצי התמונות והסרטונים עצמם אינם כלולים בקובץ הזה: הם שמורים באחסון נפרד (Cloudflare R2). כאן נשמרים רק פרטי הפריטים.",
      // Counted in the database, apart from the rows below (checked by scripts/restore-drill.mjs).
      sourceCounts,
      counts: Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.length])),
      tables,
    },
    null,
    2,
  );
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sivan-backup-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
