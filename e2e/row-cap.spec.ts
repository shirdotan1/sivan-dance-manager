import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FAULT_PORT } from "../playwright.config";
import { addDays } from "../src/lib/format";
import { nowInIsrael } from "../src/lib/lessonTime";
import { allRows } from "../src/lib/paging";
import { TAG, db, journaledEnv } from "./support/env";
import { expect, go, main, test, vis } from "./support/fixtures";

/**
 * The API answers with at most 1,000 rows, silently. Everything that can grow
 * is read page by page, and a backup is whole or it fails.
 */
test.beforeEach(({}, info) => test.skip(info.project.name !== "phone-390", "data, not layout: once is enough"));

const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

test("paging: reads again when rows change between pages, and never returns a partial answer", async () => {
  const table = Array.from({ length: 2350 }, (_, i) => i);
  const page = (rows: number[], from: number, to: number) => ({ data: rows.slice(from, to + 1), count: rows.length, error: null });
  // A row removed after the first page: without reading again, one row would be skipped.
  let calls = 0;
  expect(await allRows("x", async (from, to) => page(++calls === 1 ? table : table.slice(1), from, to))).toEqual(table.slice(1));
  // One row removed and another added after the first page: the same count, but row 1000 would be skipped.
  const swapped = [...table.slice(1), 9999];
  calls = 0;
  expect(await allRows("x", async (from, to) => page(++calls === 1 ? table : swapped, from, to))).toEqual(swapped);
  // Replaced before every read, always the same count: fails.
  calls = 0;
  await expect(allRows("x", async (from, to) => {
    if (!from) calls++;
    return page(table.map((v) => v + calls * 10_000), from, to);
  })).rejects.toThrow("kept changing");
  // Nested rows have no fixed order: a different order is not a change.
  calls = 0;
  const nested = async (from: number, to: number) => {
    const flip = ++calls > 3;
    const rows = table.map((id) => ({ id, in: flip ? [{ a: 2 }, { a: 1 }] : [{ a: 1 }, { a: 2 }] }));
    return { data: rows.slice(from, to + 1), count: rows.length, error: null };
  };
  expect(await allRows("x", nested)).toHaveLength(2350);
  expect(calls, "two full reads of three pages").toBe(6);
  // One page is one statement: read once.
  calls = 0;
  expect(await allRows("x", async (from, to) => (calls++, page(table.slice(0, 1000), from, to)))).toHaveLength(1000);
  expect(calls).toBe(1);
  // Always changing: fails.
  let n = 0;
  await expect(allRows("x", async (from, to) => ({ ...page(table, from, to), count: table.length + n++ }))).rejects.toThrow("kept changing");
  // The count says more than arrives: fails.
  await expect(allRows("x", async (from, to) => ({ ...page(table.slice(0, 1000), from, to), count: 2350 }))).rejects.toThrow("Database error (x)");
  await expect(allRows("x", async (from, to) => ({ ...page(table, from, to), count: null }))).rejects.toThrow("no row count");
  // An error on a later page is reported as itself.
  await expect(allRows("x", async (from, to) => (from ? { data: null, count: null, error: { message: "boom" } } : page(table, from, to)))).rejects.toThrow("boom");
});

test("more than 1,000 rows: the export, the bank, usage, the list, the cards, the summary and payments are whole", async ({ page, request }) => {
  test.setTimeout(240_000);
  const N = 1050;
  const sb = await db();
  const now = nowInIsrael();
  const ids = (n = N) => Array.from({ length: n }, () => randomUUID());
  const [songs, lessons, sessions, [studio, priv, project]] = [ids(), ids(), ids(), ids(3)];
  const add = async (table: string, rows: object[]) => {
    for (const c of chunks(rows, 350)) {
      const { error } = await sb.from(table).insert(c);
      if (error) throw error;
    }
  };
  const count = async (table: string) => {
    const { count: c, error } = await sb.from(table).select("*", { count: "exact", head: true });
    if (error) throw error;
    return c!;
  };
  const TABLES = ["students", "songs", "lessons", "lesson_participants", "lesson_songs", "projects", "sessions", "session_payments", "session_songs"];
  const before: Record<string, number> = {};
  for (const t of TABLES) before[t] = await count(t);
  // Every lesson in the previous month, so one month's summary holds them all.
  const day = addDays(`${now.date.slice(0, 7)}-01`, -5);
  try {
    await add("students", [
      { id: studio, space_id: "balance-studio", name: `${TAG} תקרה-סטודיו` },
      { id: priv, space_id: "private-lessons", name: `${TAG} תקרה-פרטי` },
    ]);
    await add("songs", songs.map((id, i) => ({ id, title: `${TAG} תקרה ${i}` })));
    await add("lessons", lessons.map((id) => ({ id, space_id: "balance-studio", date: day, time: "06:59", notes: `${TAG} תקרה` })));
    await add("lesson_participants", lessons.map((lesson_id) => ({ lesson_id, student_id: studio })));
    await add("lesson_songs", lessons.map((lesson_id, i) => ({ lesson_id, song_id: songs[i] })));
    await add("projects", [{ id: project, space_id: "private-lessons", name: `${TAG} תקרה`, type: "solo", color: "#7c3aed" }]);
    await add("sessions", sessions.map((id) => ({ id, project_id: project, date: day, time: "06:59", notes: `${TAG} תקרה` })));
    await add("session_payments", sessions.map((session_id) => ({ session_id, student_id: priv, amount: 1, paid: false })));
    await add("session_songs", sessions.map((session_id, i) => ({ session_id, song_id: songs[i] })));
    // The limit is real here: a plain query is cut short.
    expect((await sb.from("songs").select("id")).data).toHaveLength(1000);

    const res = await request.get("/export");
    expect(res.status()).toBe(200);
    const backup = await res.json();
    for (const t of Object.keys(backup.tables)) {
      const inDb = await count(t);
      expect([t, backup.tables[t].length, backup.counts[t], backup.sourceCounts[t]]).toEqual([t, inDb, inDb, inDb]);
      expect(new Set(backup.tables[t].map((r: unknown) => JSON.stringify(r))).size, `${t}: no row twice`).toBe(inDb);
    }
    const exported = new Set(backup.tables.songs.map((s: { id: string }) => s.id));
    expect(songs.every((id) => exported.has(id))).toBe(true);

    // Soft: each reader is reported on its own.
    const bank = await (await request.get("/materials")).text();
    expect.soft(bank.replace(/<!-- -->/g, "")).toContain(`${before.songs + N} חומרים בבנק`);
    const usedIn = new Set(bank.match(/\/lessons\/[0-9a-f-]{36}/g));
    expect.soft(lessons.every((id) => usedIn.has(`/lessons/${id}`)), "usage: lessons").toBe(true);
    const usedInSessions = new Set(bank.match(/\/sessions\/[0-9a-f-]{36}/g));
    expect.soft(sessions.every((id) => usedInSessions.has(`/sessions/${id}`)), "usage: sessions").toBe(true);

    await go(page, "/students");
    const row = (name: string) => main(page).getByRole("listitem").filter({ hasText: `${TAG} ${name}` });
    await expect.soft(row("תקרה-סטודיו")).toContainText(`${N} שיעורים`);
    await expect.soft(row("תקרה-פרטי")).toContainText(`${N} מפגשים`);

    const value = (dt: string) => vis(page.locator("dt", { hasText: dt })).first().locator("xpath=following-sibling::dd[1]");
    await go(page, `/students/${studio}`);
    await expect.soft(value("שיעורים שהייתה בהם")).toHaveText(String(N));
    await go(page, `/students/${priv}`);
    await expect.soft(value("מפגשים בפרויקט")).toHaveText(String(N));
    await expect.soft(value("פתוח")).toContainText(`${N} מפגשים`);

    await go(page, `/spaces/balance-studio/summary?month=${day.slice(0, 7)}`);
    await expect.soft(main(page).getByRole("row").filter({ hasText: "תקרה-סטודיו" })).toContainText(String(N));
    await go(page, `/spaces/private-lessons/summary?month=${day.slice(0, 7)}`);
    await expect.soft(main(page).getByRole("row").filter({ hasText: "תקרה-פרטי" })).toContainText(String(N));

    const pay = await (await request.get("/spaces/private-lessons/payments")).text();
    const owed = new Set(pay.match(/\/sessions\/[0-9a-f-]{36}/g));
    expect.soft(sessions.every((id) => owed.has(`/sessions/${id}`)), "open payments").toBe(true);

    const space = await (await request.get("/spaces/balance-studio")).text();
    const listed = new Set(space.match(/\/lessons\/[0-9a-f-]{36}/g));
    expect.soft(lessons.every((id) => listed.has(`/lessons/${id}`)), "the space's lessons").toBe(true);
  } finally {
    // Exactly the rows created here, children first (by their recorded ids).
    const remove = async (table: string, col: string, keys: string[]) => {
      for (const c of chunks(keys, 100)) {
        const { error } = await sb.from(table).delete().in(col, c);
        if (error) throw error;
      }
    };
    await remove("sessions", "id", sessions);
    await remove("projects", "id", [project]);
    await remove("lessons", "id", lessons);
    await remove("songs", "id", songs);
    await remove("students", "id", [studio, priv]);
  }
  for (const t of TABLES) expect([t, await count(t)]).toEqual([t, before[t]]);
});

test("the export is whole or fails: a missing row gives an error, not a file", async ({ request }) => {
  const url = `http://localhost:${FAULT_PORT}/export`;
  const short = await request.get(url, { headers: { "x-test-fault": "exportShort" } });
  expect(short.status()).toBe(500);
  expect(await short.text()).toContain("הייצוא לא הושלם: ב־songs");
  expect(short.headers()["content-disposition"]).toBeUndefined();
  expect((await request.get(url)).status()).toBe(200);
});

test("restore drill: a file that doesn't match the source's counts, or an older one cut at 1,000 rows, never passes and inserts nothing", async () => {
  const student = (n: number) => ({ id: randomUUID(), space_id: "private-lessons", name: `${TAG} תרגיל-שלם ${n}`, phone: "", parent_name: "", parent_phone: "", archived_at: null, created_at: new Date().toISOString() });
  const spaces = [{ id: "new-high-school" }, { id: "balance-studio" }, { id: "private-lessons" }];
  const drill = (doc: object) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "drill-")), "export.json");
    fs.writeFileSync(file, JSON.stringify({ app: "sivan-dance-manager", format: 1, exportedAt: new Date().toISOString(), ...doc }));
    return spawnSync("node", ["scripts/restore-drill.mjs", file], { env: journaledEnv(), encoding: "utf8" });
  };
  const sb = await db();
  const none = async (rows: { id: string }[]) => {
    for (const c of chunks(rows.map((r) => r.id), 100)) expect((await sb.from("students").select("id").in("id", c)).data).toHaveLength(0);
  };
  const empty = Object.fromEntries(["groups", "group_members", "songs", "lesson_series", "lessons", "lesson_participants", "lesson_songs", "projects", "project_participants", "sessions", "session_payments", "session_songs", "media_items"].map((t) => [t, []]));
  const zero = Object.fromEntries(Object.keys(empty).map((t) => [t, 0]));
  const two = [student(1), student(2)];

  const short = drill({ tables: { spaces, students: two, ...empty }, sourceCounts: { spaces: 3, students: 3, ...zero } });
  expect(short.status).toBe(1);
  expect(short.stdout).toContain("2 rows in the file, 3 in the source");
  await none(two);

  const noTable = drill({ tables: { spaces, ...empty }, sourceCounts: { spaces: 3, students: 2, ...zero } });
  expect(noTable.status).toBe(1);
  expect(noTable.stdout).toContain("no rows in the file, 2 in the source");

  const cut = Array.from({ length: 1000 }, (_, i) => student(i));
  const old = drill({ tables: { spaces, students: cut } });
  expect(old.status).toBe(1);
  expect(old.stdout).toContain("probably cut short");
  await none(cut);

  const whole = drill({ tables: { spaces, students: two, ...empty }, sourceCounts: { spaces: 3, students: 2, ...zero } });
  expect(whole.status, whole.stdout + whole.stderr).toBe(0);
  expect(whole.stdout).toContain("RESTORE DRILL: PASS");
  await none(two);
});
