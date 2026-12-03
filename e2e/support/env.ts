import fs from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { JOURNALED, TEST_PROJECT_REF, isTestProject, journalFetch, record, takeJournal } from "./journal.mjs";
import { abortUploads, deleteKeys, listKeys } from "./r2";

/**
 * Marks test rows for the eye and for the pre-run check. Nothing is ever
 * deleted by it: the cleanup deletes only journaled ids (journal.mjs).
 */
export const TAG = "בדיקה-אוטו";

/**
 * Tests keep weekly slots in the test hours (04:00–06:59: 04 at the phone
 * width, 05 at the desktop width, 06 for function-level tests); a slot or
 * lesson left there stops the next run (assertNoForeignRows). Times typed
 * into a form must be whole 5 minutes (the time fields use step=300).
 */
export const TEST_HOUR = "05";
/**
 * Function-level tests (no browser, phone project only) use their own hour,
 * so they never share a time with either width's UI tests (04 / 05).
 */
export const TEST_CORE_HOUR = "06";
export const TEST_WINDOW = { from: "04:00", to: "06:59:59" } as const;
/** A test slot time: 04:mm at the phone width, 05:mm at the desktop width. */
export const testSlotTime = (projectName: string, minute: number) =>
  `${projectName === "desktop-1280" ? "05" : "04"}:${String(minute).padStart(2, "0")}`;
/** A slot found after the app created it. The journal already has it; recording twice is harmless. */
export const recordSeries = (id: string) => record("lesson_series", [id]);

/** A Supabase result that must succeed: cleanup fails loudly instead of reporting a guess. */
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`cleanup failed (${what}): ${r.error.message}`);
  return r.data as T;
}

export function assertTestEnvironment() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!isTestProject(url) || (process.env.PROD_SUPABASE_URL && url === process.env.PROD_SUPABASE_URL)) {
    throw new Error(`E2E refused: NEXT_PUBLIC_SUPABASE_URL is not the test project (${TEST_PROJECT_REF}).`);
  }
  if (!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD) throw new Error("E2E refused: E2E_EMAIL / E2E_PASSWORD missing.");
}

let client: Promise<SupabaseClient> | undefined;

async function signedIn(f: typeof fetch): Promise<SupabaseClient> {
  assertTestEnvironment();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
    global: { fetch: f },
  });
  const { error } = await sb.auth.signInWithPassword({ email: process.env.E2E_EMAIL!, password: process.env.E2E_PASSWORD! });
  if (error) throw error;
  return sb;
}
/** A client signed in as the test user (RLS applies, like the app). Its inserts are journaled. */
export const db = () => (client ??= signedIn(journalFetch(fetch)));
/** The same, unjournaled: only for proving that the cleanup leaves such rows alone. Delete them by id. */
export const unjournaledDb = () => signedIn(fetch);

/** The environment for a script a test spawns: its inserts are journaled too. */
export const journaledEnv = () => ({ ...process.env, NODE_OPTIONS: "--import ./e2e/support/journal-preload.mjs" });

type Row = { id: string } & Record<string, string | null>;
/** Every row of `table` (or those whose `where` column is one of the ids), past the API's row limit. */
async function all(sb: SupabaseClient, table: string, columns: string, where?: [string, string[]]): Promise<Row[]> {
  const out: Row[] = [];
  for (;;) {
    let q = sb.from(table).select(columns).order("id").limit(500);
    if (where) q = q.in(...where);
    if (out.length) q = q.gt("id", out[out.length - 1].id);
    const page = must(await q, `read ${table}`) as unknown as Row[];
    if (!page.length) return out;
    out.push(...page);
  }
}
const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));

/** Marks the seed student's name while a test has it changed. */
export const RENAMED = "שונה-אוטו";

/** Children before parents (a lesson references its slot, a participant her student). */
const DELETE_ORDER = ["media_items", "sessions", "projects", "lessons", "lesson_series", "groups", "songs", "students"];
/** Rows that the database deletes with their parent, or that hold it: parent, child, the child's column. */
const CHILDREN = [
  ["projects", "sessions", "project_id"],
  ["lessons", "media_items", "lesson_id"],
  ["sessions", "media_items", "session_id"],
  ["lesson_series", "lessons", "series_id"],
];

/**
 * Deletes the journaled rows and their files, by id and nothing else, and
 * undoes an unfinished rename of the seed student. Link rows go with their
 * parents. Stops before deleting anything if a journaled row has a child no
 * journal knows. Counts are confirmed deletions; any error throws, and the
 * journal is kept for the next cleanup.
 */
export async function cleanup(sb: SupabaseClient, { ids, done } = takeJournal(), removeFiles: (keys: string[]) => Promise<number> = deleteKeys) {
  const seed = fs.readFileSync("supabase/seed.sql", "utf8");
  for (const t of JOURNALED) for (const id of ids[t]) if (seed.includes(id)) throw new Error(`cleanup refused: ${t} ${id} is a seed row.`);
  const strangers: string[] = [];
  for (const [parent, child, column] of CHILDREN) {
    const known = new Set(ids[child]);
    for (const c of chunks(ids[parent]))
      for (const r of await all(sb, child, `id,${column}`, [column, c])) if (!known.has(r.id)) strangers.push(`${child} ${r.id} (of ${parent} ${r[column]})`);
  }
  if (strangers.length) throw new Error(`cleanup refused: rows that no journal knows hang on recorded ones. Nothing was deleted:\n${strangers.join("\n")}`);

  const out: Record<string, number> = {};
  // Storage first: what lies under the journaled lessons and sessions, and the journaled media rows' files.
  const owned = new Set([...ids.lessons.map((id) => `lessons/${id}`), ...ids.sessions.map((id) => `sessions/${id}`)]);
  const ours = (key: string) => owned.has(key.split("/").slice(0, 2).join("/"));
  out.openUploads = await abortUploads("", ours);
  const keys = new Set((await listKeys()).filter(ours));
  for (const c of chunks(ids.media_items))
    for (const m of must(await sb.from("media_items").select("storage_key").in("id", c), "media keys")) if (m.storage_key) keys.add(m.storage_key);
  out.objects = await removeFiles([...keys]);
  const kept = (await listKeys()).filter((k) => keys.has(k));
  if (kept.length) throw new Error(`cleanup: still in the storage: ${kept.join(", ")}`);

  for (const t of DELETE_ORDER) {
    out[t] = 0;
    for (const c of chunks(ids[t])) {
      out[t] += must(await sb.from(t).delete().in("id", c).select("id"), `delete ${t}`).length;
      const left = must(await sb.from(t).select("id").in("id", c), `confirm ${t}`);
      if (left.length) throw new Error(`cleanup: still there in ${t}: ${left.map((r) => r.id).join(", ")}`);
    }
  }
  // The only row a test renames is the seed student.
  const [student] = must(await sb.from("students").select("name").eq("id", SEED.student.id), "read the seed student");
  out.restoredNames = 0;
  if (student?.name.includes(RENAMED)) {
    const back = must(await sb.from("students").update({ name: SEED.student.name }).eq("id", SEED.student.id).select("id"), "restore the seed student's name");
    if (back.length !== 1) throw new Error("cleanup: the seed student's name was not restored.");
    out.restoredNames = 1;
  }
  done();

  // Orphans: objects in the test bucket with no media row (should be 0).
  const known = new Set((await all(sb, "media_items", "id,storage_key")).map((m) => m.storage_key));
  out.orphanObjects = (await listKeys()).filter((k) => !known.has(k)).length;
  return out;
}

/** The text a test marks, per table. */
const TAGGED: Record<string, string> = { students: "name", groups: "name", songs: "title", lessons: "notes", projects: "name", sessions: "notes", media_items: "caption" };

/** Rows that look like a test's: tagged, a student still renamed, or a slot or lesson in the test hours. */
export async function foreignRows(sb: SupabaseClient): Promise<string[]> {
  const inWindow = (t: string | null) => !!t && t >= TEST_WINDOW.from && t <= TEST_WINDOW.to;
  const out: string[] = [];
  for (const [table, col] of Object.entries(TAGGED))
    for (const r of await all(sb, table, table === "lessons" ? "id,notes,time" : `id,${col}`))
      if (r[col]?.includes(TAG) || (table === "students" && r.name?.includes(RENAMED)) || (table === "lessons" && inWindow(r.time))) out.push(`${table} ${r.id}`);
  for (const r of await all(sb, "lesson_series", "id,time")) if (inWindow(r.time)) out.push(`lesson_series ${r.id}`);
  return out;
}

/** After the cleanup nothing of a test's may be left. If something is, the run stops; nothing is deleted. */
export async function assertNoForeignRows(sb: SupabaseClient) {
  const rows = await foreignRows(sb);
  if (rows.length) throw new Error(`E2E refused: ${rows.length} row(s) that no journal knows. Nothing was deleted; delete them only with approval:\n${rows.join("\n")}`);
}

/** Seed rows (fixed ids from supabase/seed.sql) the tests read and restore. */
export const SEED = {
  lesson: "aface269-81f7-5d80-adb4-5d25e626d3f6",
  session: "6d5111b2-74bd-51cd-bff3-414685393b94",
  project: "f4035a1e-3e09-5cbb-b3a1-44d8ae946546",
  student: { id: "496c744f-85db-5390-aa6c-c871fccb8922", name: "אלה ברק" },
} as const;
