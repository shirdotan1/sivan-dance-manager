import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RENAMED, SEED, TAG, TEST_CORE_HOUR, assertNoForeignRows, assertTestEnvironment, cleanup, db, foreignRows, unjournaledDb } from "./support/env";
import { expect, go, main, submit, test, vis } from "./support/fixtures";
import { JOURNALED, TEST_PROJECT_REF, isRecorded, journalFetch, record } from "./support/journal.mjs";
import { PNG } from "./support/media";
import { deleteKeys, objectExists, putObject } from "./support/r2";

/** The suite's own safety: what is recorded before it is written, what the cleanup deletes, what stops a run. */
test.beforeEach(({}, info) => test.skip(info.project.name !== "phone-390", "one database for both widths"));

const REST = `https://${TEST_PROJECT_REF}.supabase.co/rest/v1`;
const exists = async (table: string, id: string) => {
  const { data, error } = await (await db()).from(table).select("id").eq("id", id);
  if (error) throw error;
  return data.length === 1;
};

/** Whether the row was in the journal; it is from here on, so a failure of these tests leaves nothing behind. */
function wasRecorded(table: string, id: string) {
  const was = isRecorded(table, id);
  record(table, [id]);
  return was;
}

/** One row of every kind, all tagged (the slot and its lesson in the test hours). Calls `made` the moment each exists. */
async function tree(sb: SupabaseClient, label: string, minute: string, made: (table: string, id: string) => void = () => {}) {
  const ids: Record<string, string> = {};
  const add = async (table: string, values: Record<string, unknown>) => {
    const { data, error } = await sb.from(table).insert(values).select("id").single();
    if (error) throw error;
    ids[table] = data.id;
    made(table, data.id);
  };
  const name = `${TAG} ${label}`;
  const time = `${TEST_CORE_HOUR}:${minute}`;
  await add("students", { space_id: "private-lessons", name });
  await add("groups", { space_id: "balance-studio", name, color: "#7c3aed" });
  await add("songs", { kind: "song", title: name });
  await add("lesson_series", { space_id: "balance-studio", weekday: 1, time, starts_on: "2027-03-01" });
  await add("lessons", { space_id: "balance-studio", date: "2027-03-01", time, notes: name, series_id: ids.lesson_series, series_date: "2027-03-01" });
  await add("projects", { space_id: "private-lessons", name, type: "solo", color: "#7c3aed" });
  await add("sessions", { project_id: ids.projects, date: "2027-03-02", time: "17:00", notes: name });
  await add("media_items", { lesson_id: ids.lessons, kind: "photo", caption: name });
  expect(Object.keys(ids).sort()).toEqual([...JOURNALED].sort());
  return ids;
}

test("cleanup deletes the recorded row of every kind, with its file; a tagged row that was not recorded stays, and stops the next run", async () => {
  test.setTimeout(120_000);
  const sb = await db();
  const raw = await unjournaledDb();
  const made: [string, string][] = []; // deleted by id at the end, whatever the cleanup did
  const keys: string[] = [];
  try {
    const theirs = await tree(raw, "לא-רשום", "52", (t, id) => made.push([t, id]));
    const ours = await tree(sb, "רשום", "51", (t, id) => made.push([t, id]));
    const key = `lessons/${ours.lessons}/e2e-${randomUUID()}.png`;
    keys.push(key);
    await putObject(key, PNG);
    const out = await cleanup(sb);
    for (const t of JOURNALED) {
      expect([t, "recorded", await exists(t, ours[t])]).toEqual([t, "recorded", false]);
      expect([t, "not recorded", await exists(t, theirs[t])]).toEqual([t, "not recorded", true]);
    }
    expect(out.objects).toBeGreaterThanOrEqual(1);
    expect(await objectExists(key)).toBe(false);

    const listed = await foreignRows(sb);
    expect(listed.sort()).toEqual(JOURNALED.map((t) => `${t} ${theirs[t]}`).sort());
    await expect(assertNoForeignRows(sb)).rejects.toThrow(theirs.lesson_series);
    for (const t of JOURNALED) expect([t, await exists(t, theirs[t])]).toEqual([t, true]); // it only stops
  } finally {
    await deleteKeys(keys);
    for (const [t, id] of made.reverse()) {
      const { error } = await raw.from(t).delete().eq("id", id);
      if (error) throw error;
    }
  }
  await assertNoForeignRows(sb);
});

test("a process killed the moment its slot exists, before it learned the id: the cleanup finds the slot", async () => {
  const sb = await db();
  const r = spawnSync("node", ["--input-type=module", "-e", `
    import { createClient } from "@supabase/supabase-js";
    import { journalFetch } from "./e2e/support/journal.mjs";
    const cut = journalFetch(async (u, o) => {
      const res = await fetch(u, o);
      if (String(u).includes("/rest/v1/lesson_series") && res.status === 201) process.kill(process.pid, "SIGKILL");
      return res;
    });
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false }, global: { fetch: cut } });
    const { error } = await sb.auth.signInWithPassword({ email: process.env.E2E_EMAIL, password: process.env.E2E_PASSWORD });
    if (error) process.exit(3);
    await sb.from("lesson_series").insert({ space_id: "balance-studio", weekday: 1, time: "${TEST_CORE_HOUR}:53", starts_on: "2027-03-01" }).select("id").single();
    process.exit(4);`], { env: process.env, encoding: "utf8" });
  expect(r.signal, r.stderr).toBe("SIGKILL");
  const found = async () => (await sb.from("lesson_series").select("id").eq("time", `${TEST_CORE_HOUR}:53`)).data!.map((s) => s.id as string);
  const [id, ...more] = await found();
  expect(more).toEqual([]);
  expect(wasRecorded("lesson_series", id)).toBe(true);
  await cleanup(sb);
  expect(await found()).toEqual([]);
});

test("rows the app's server creates from a form are recorded, though the test never sees the request", async ({ page }) => {
  const name = `${TAG} פרויקט-טופס`;
  await go(page, "/spaces/private-lessons/projects/new");
  await main(page).locator('input[name="name"]').fill(name);
  await main(page).locator('input[name="type"][value="solo"]').check();
  await main(page).locator('input[name="participant"]').first().check();
  await submit(page).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}\?saved=1/);
  expect(wasRecorded("projects", page.url().match(/[0-9a-f-]{36}/)![0])).toBe(true);

  await go(page, "/spaces/private-lessons");
  const student = `${TAG} תלמידה-טופס`;
  await vis(page.getByText("+ הוספת תלמידה למאגר")).click();
  const form = vis(page.getByRole("form", { name: "הוספת תלמידה למאגר" }));
  await form.getByLabel(/^שם התלמידה/).fill(student);
  await form.getByRole("button", { name: "הוספה למאגר" }).click();
  await expect(main(page).getByRole("link", { name: student })).toBeVisible();
  const { data } = await (await db()).from("students").select("id").eq("name", student);
  expect(data).toHaveLength(1);
  expect(wasRecorded("students", data![0].id)).toBe(true);
});

test("the journal: written before the request leaves; an id that already exists is never recorded", async () => {
  const [given, existing] = [randomUUID(), randomUUID()]; // neither is a real row: a failure here must not record one
  const sent: { url: string; body: unknown }[] = [];
  const f = journalFetch(async (u, o) => {
    if (!o?.method || o.method === "GET") return Response.json([{ id: existing }]); // "already in the database"
    const body = JSON.parse(String(o.body));
    for (const r of [body].flat()) if (r.id !== existing) expect(isRecorded("students", r.id)).toBe(true);
    sent.push({ url: String(u), body });
    return new Response("", { status: 201 });
  });
  await f(`${REST}/students`, { method: "POST", body: JSON.stringify({ name: "x" }) });
  await f(`${REST}/students?columns=%22name%22`, { method: "POST", body: JSON.stringify([{ name: "a" }, { name: "b" }]) });
  expect((sent[0].body as { id: string }).id).toMatch(/^[0-9a-f-]{36}$/);
  expect(new Set((sent[1].body as { id: string }[]).map((r) => r.id)).size).toBe(2);
  expect(new URL(sent[1].url).searchParams.get("columns")).toBe('"name","id"');
  await f(`${REST}/students`, { method: "POST", body: JSON.stringify([{ id: given }, { id: existing }]) });
  expect(isRecorded("students", given)).toBe(true);
  expect(isRecorded("students", existing)).toBe(false);
});

test("the journal refuses: another project, a merging upsert, a body it can't read; and it doesn't load against another project", async () => {
  let calls = 0;
  const f = journalFetch(async () => (calls++, new Response("[]")));
  const other = "https://aaaaaaaaaaaaaaaaaaaa.supabase.co/rest/v1/students";
  for (const method of ["POST", "PATCH", "DELETE"]) await expect(f(other, { method, body: "{}" })).rejects.toThrow("not the test project");
  await expect(f(`${REST}/students`, { method: "POST", body: "{}", headers: { Prefer: "resolution=merge-duplicates" } })).rejects.toThrow("merging");
  await expect(f(`${REST}/students`, { method: "POST", body: new Blob(["{}"]) })).rejects.toThrow("can't be recorded");
  // Look-alikes of the test project, whatever the request: a sign-in would send them the password.
  for (const base of [`https://${TEST_PROJECT_REF}.supabase.co.attacker.invalid`, `https://${TEST_PROJECT_REF}.attacker.invalid`, `http://${TEST_PROJECT_REF}.supabase.co`])
    for (const [path, method] of [["/auth/v1/token", "POST"], ["/rest/v1/students", "GET"], ["/rest/v1/students", "POST"]])
      await expect(f(base + path, { method, body: method === "GET" ? undefined : "{}" }), base + path).rejects.toThrow("not the test project");
  expect(calls).toBe(0);
  await f("https://files.example/bucket/key", { method: "PUT", body: "x" }); // not Supabase's: passes
  await f(`https://${TEST_PROJECT_REF}.supabase.co/auth/v1/token`, { method: "POST", body: "{}" });
  expect(calls).toBe(2);
  const load = (url: string) =>
    spawnSync("node", ["--import", "./e2e/support/journal-preload.mjs", "-e", "0"], { env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: url }, encoding: "utf8" });
  expect(load("https://aaaaaaaaaaaaaaaaaaaa.supabase.co").status).not.toBe(0);
  expect(load(`https://${TEST_PROJECT_REF}.supabase.co.attacker.invalid`).status).not.toBe(0);
  const real = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${TEST_PROJECT_REF}.supabase.co.attacker.invalid`;
    expect(assertTestEnvironment).toThrow("not the test project");
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = real;
  }
  expect(load(`https://${TEST_PROJECT_REF}.supabase.co`).status).toBe(0);
});

/** A journal of these ids only, instead of the run's own. */
function journal(ids: Record<string, string[]>) {
  const j = { finished: false, ids: { ...Object.fromEntries(JOURNALED.map((t) => [t, [] as string[]])), ...ids }, done: () => void (j.finished = true) };
  return j;
}

test("cleanup refuses a seed row and keeps the journal; a failed delete keeps it too", async () => {
  const sb = await db();
  const seed = journal({ students: [SEED.student.id] });
  await expect(cleanup(sb, seed)).rejects.toThrow("seed row");
  expect(await exists("students", SEED.student.id)).toBe(true);
  expect(seed.finished).toBe(false);
  const broken = journal({ songs: ["not-a-uuid"] });
  await expect(cleanup(sb, broken)).rejects.toThrow("delete songs");
  expect(broken.finished).toBe(false);
});

test("a recorded parent with a child no journal knows: nothing is deleted, and the child's id is given", async () => {
  test.setTimeout(120_000);
  const sb = await db();
  const ids = await tree(sb, "ילד-זר", "54"); // journaled: the run's own cleanup takes it all
  const only = (...tables: string[]) => Object.fromEntries(tables.map((t) => [t, [ids[t]]]));
  for (const [recorded, child] of [[["projects"], "sessions"], [["lessons"], "media_items"], [["lesson_series"], "lessons"]] as const) {
    const j = journal(only(...recorded));
    await expect(cleanup(sb, j), child).rejects.toThrow(`${child} ${ids[child]}`);
    expect(j.finished).toBe(false);
    for (const t of JOURNALED) expect([child, t, await exists(t, ids[t])]).toEqual([child, t, true]);
  }
  const { data: m, error } = await sb.from("media_items").insert({ session_id: ids.sessions, kind: "photo", caption: `${TAG} ילד-זר` }).select("id").single();
  if (error) throw error;
  await expect(cleanup(sb, journal(only("sessions")))).rejects.toThrow(`media_items ${m.id}`);
  expect(await exists("sessions", ids.sessions)).toBe(true);
  // With every child recorded, the same parents go.
  const whole = journal({ ...only(...JOURNALED), media_items: [ids.media_items, m.id] });
  await cleanup(sb, whole);
  expect(whole.finished).toBe(true);
  for (const t of JOURNALED) expect([t, await exists(t, ids[t])]).toEqual([t, false]);
});

test("a file the storage did not delete stops the cleanup before any row goes, and the journal is kept", async () => {
  const errors = async () => ({ Errors: [{ Key: "lessons/x/y.png", Code: "InternalError" }] });
  await expect(deleteKeys(["lessons/x/y.png"], errors)).rejects.toThrow("lessons/x/y.png (InternalError)");
  expect(await deleteKeys(["lessons/x/y.png"], async () => ({}))).toBe(1);

  const sb = await db();
  const { data, error } = await sb.from("lessons").insert({ space_id: "new-high-school", date: "2027-03-03", time: "09:00", notes: `${TAG} קובץ-שנשאר` }).select("id").single();
  if (error) throw error;
  const key = `lessons/${data.id}/e2e-${randomUUID()}.png`;
  await putObject(key, PNG);
  const failing = { "an error": async () => Promise.reject(new Error("storage down")), "a silent no-op": async (keys: string[]) => keys.length };
  for (const [how, remove] of Object.entries(failing)) {
    const j = journal({ lessons: [data.id] });
    await expect(cleanup(sb, j, remove), how).rejects.toThrow(how === "an error" ? "storage down" : key);
    expect([how, await exists("lessons", data.id), j.finished]).toEqual([how, true, false]);
  }
  await cleanup(sb, journal({ lessons: [data.id] }));
  expect([await exists("lessons", data.id), await objectExists(key)]).toEqual([false, false]);
});

test("an unfinished rename: only the seed student is restored, by id; a failure keeps the journal; another renamed student stops the run", async () => {
  const sb = await db();
  const raw = await unjournaledDb();
  const name = async (id: string) => (await raw.from("students").select("name").eq("id", id).single()).data!.name as string;
  const mark = `${RENAMED} phone-390|${SEED.student.name}`;
  const other = randomUUID();
  record("students", [other]); // so that a kill here leaves nothing: the run's cleanup knows it
  try {
    const up = await raw.from("students").update({ name: mark }).eq("id", SEED.student.id);
    if (up.error) throw up.error;
    const ins = await raw.from("students").insert({ id: other, space_id: "private-lessons", name: `${RENAMED} אחרת|שם` });
    if (ins.error) throw ins.error;

    const broken = new Proxy(sb, {
      get: (o, k) =>
        k !== "from" ? Reflect.get(o, k) : (t: string) => Object.assign(o.from(t), t === "students" ? { update: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: "update failed" } }) }) }) } : {}),
    });
    const j = journal({});
    await expect(cleanup(broken, j)).rejects.toThrow("update failed");
    expect(j.finished).toBe(false);

    const out = await cleanup(sb, journal({}));
    expect(out.restoredNames).toBe(1);
    expect(await name(SEED.student.id)).toBe(SEED.student.name);
    expect(await name(other)).toBe(`${RENAMED} אחרת|שם`);
    expect(await foreignRows(sb)).toContain(`students ${other}`);
  } finally {
    const back = await raw.from("students").update({ name: SEED.student.name }).eq("id", SEED.student.id);
    const gone = await raw.from("students").delete().eq("id", other);
    if (back.error || gone.error) throw back.error ?? gone.error;
  }
});

test("the pre-run check reads past the API's row limit, and a slot or lesson is foreign by its hour alone", async () => {
  const rows = (n: number, extra: (i: number) => object) => Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(5, "0"), ...extra(i) }));
  const tables: Record<string, { id: string }[]> = {
    songs: rows(2300, (i) => ({ title: i === 2299 ? `${TAG} אחרון` : "שיר" })),
    lessons: rows(4, (i) => ({ notes: "", time: ["03:59:00", "04:00:00", "06:59:00", "07:00:00"][i] })),
    lesson_series: rows(2, (i) => ({ time: ["06:25:00", "17:00:00"][i] })),
  };
  const stub = { from: (t: string) => {
    let after = "", n = 1000;
    const q = { select: () => q, order: () => q, limit: (x: number) => ((n = Math.min(x, 1000)), q), gt: (_: string, id: string) => ((after = id), q),
      then: (ok: (r: object) => void) => ok({ data: (tables[t] ?? []).filter((r) => r.id > after).slice(0, n), error: null }) };
    return q;
  } };
  expect(await foreignRows(stub as unknown as SupabaseClient)).toEqual(["songs 02299", "lessons 00001", "lessons 00002", "lesson_series 00000"]);
});
