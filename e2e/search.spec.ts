import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { addDays, formatDate } from "../src/lib/format";
import { nowInIsrael } from "../src/lib/lessonTime";
import { allRows } from "../src/lib/paging";
import { GROUP_CAP, parseQuery, phoneQuality, rank, readSearchParams, searchHref, textQuality, type Searchable } from "../src/lib/search";
import { TAG, db } from "./support/env";
import { expect, expectNoOverflow, go, main, submit, test, vis } from "./support/fixtures";

/** Global search. Every row a test creates carries TAG and a token of its own, per width. */

const STUDIO = "balance-studio";
const PRIVATE = "private-lessons";
const phoneOnly = (name: string) => test.skip(name !== "phone-390", "function-level: once is enough");
const NOW = { date: "2026-11-29", time: "12:00" };

function ready(q: string) {
  const r = parseQuery(q);
  if (r.state !== "ready") throw new Error(`not searchable: ${q}`);
  return r;
}
const row = (title: string, extra: Partial<Searchable> = {}): Searchable => ({
  key: title, href: "/", spaces: [STUDIO], title, context: [], fields: [{ label: "שם", value: title }], ...extra,
});

// ---------- Rules (function level) ----------

test("search rules: whole field above word start above mid-word; Latin case, spaces and quotes don't matter", ({}, info) => {
  phoneOnly(info.project.name);
  const quality = (field: string, q: string) => textQuality(field, ready(q).text);
  expect(quality("Fix You", "  fix   YOU ")).toBe(3);
  expect(quality("Fix You", "you")).toBe(2);
  expect(quality("שיר-ערב", "ערב")).toBe(2);
  expect(quality("(Live)", "live")).toBe(2);
  expect(quality("Prefix", "fix")).toBe(1);
  expect(quality("Prefix fix", "fix")).toBe(2); // the best place in the field
  expect(quality("שלום", "לילה")).toBe(0);
  expect(quality('חנ״ך', 'חנ"ך')).toBe(3);
  expect(quality("ג׳ז", "ג'ז")).toBe(3);
  expect(quality('תנ"כי', "כי")).toBe(1);
  expect(quality("a.b", "a%")).toBe(0);
  const hits = rank(["Prefix", "fix me", "fix", "a fix"].map((t) => row(t)), ready("FIX"), "", NOW).hits;
  expect(hits.map((h) => h.title)).toEqual(["fix", "a fix", "fix me", "Prefix"]);
});

test("search rules: phones by digits, local and +972 alike; minimum lengths", ({}, info) => {
  phoneOnly(info.project.name);
  const quality = (stored: string, q: string) => phoneQuality(stored, ready(q).digits);
  for (const stored of ["050-123-4567", "0501234567", "050 123 4567", "+972-50-123-4567", "+972 (0)50 1234567", "00972501234567"])
    for (const q of ["050-123-4567", "0501234567", "+972 50-123-4567", "(050) 123.4567", "00972501234567", "‪+972 50 123 4567‬"])
      expect(quality(stored, q), `${stored} / ${q}`).toBe(3);
  expect(quality("+972-50-123-4567", "050")).toBe(2);
  expect(quality("050-123-4567", "+972 50")).toBe(2);
  expect(quality("050-123-4567", "3-45")).toBe(1);
  expect(quality("050-123-4567", "999")).toBe(0);
  expect(quality("", "050")).toBe(0);
  for (const q of ["", "  ", "‏"]) expect(parseQuery(q).state).toBe("empty");
  expect(parseQuery("א")).toEqual({ state: "short", phone: false });
  expect(parseQuery("05")).toEqual({ state: "short", phone: true });
  expect(parseQuery("0-5 ")).toEqual({ state: "short", phone: true });
  expect(parseQuery("אב").state).toBe("ready");
  // Text is never compared with numbers; digits are compared with text as well ("1985").
  expect(phoneQuality("050-123-4567", ready("אב 050").digits)).toBe(0);
  expect(rank([row("1985")], ready("1985"), "", NOW).hits).toHaveLength(1);
});

test("search rules: one hit per row by its best field; cap of 8 with 'more'; space scope; past before coming", ({}, info) => {
  phoneOnly(info.project.name);
  const two = row("x", { fields: [{ label: "הערה", value: "הזמר" }, { label: "כיתוב מדיה", value: "זמר" }] });
  expect(rank([two], ready("זמר"), "", NOW).hits.map((h) => h.context)).toEqual([["נמצא בכיתוב מדיה"]]);
  expect(GROUP_CAP).toBe(8);
  const many = (n: number) => Array.from({ length: n }, (_, i) => row(`שיר ${i}`));
  expect(rank(many(8), ready("שיר"), "", NOW)).toMatchObject({ more: false });
  expect(rank(many(9), ready("שיר"), "", NOW).more).toBe(true);
  expect(rank(many(9), ready("שיר"), "", NOW).hits).toHaveLength(8);
  const spaced = [row("שיר א"), row("שיר ב", { spaces: [PRIVATE] }), row("שיר ג", { spaces: [] }), row("שיר ד", { spaces: [PRIVATE, STUDIO] })];
  const titles = (space: string) => rank(spaced, ready("שיר"), space, NOW).hits.map((h) => h.title);
  expect(titles("")).toHaveLength(4);
  expect(titles(STUDIO)).toEqual(["שיר א", "שיר ד"]);
  expect(titles(PRIVATE)).toEqual(["שיר ב", "שיר ד"]);
  expect(titles("new-high-school")).toEqual([]);
  // Eight coming weeks must not hide what already happened.
  const at = (date: string, time = "17:00") => row(date, { when: { date, time }, fields: [{ label: "שם הקבוצה", value: "להקה" }] });
  const weeks = Array.from({ length: 8 }, (_, i) => at(addDays(NOW.date, 7 * (i + 1))));
  const r = rank([...weeks, at("2026-11-01"), at("2026-11-15"), at(NOW.date, "18:00")], ready("להקה"), "", NOW);
  expect(r.hits.map((h) => h.title)).toEqual(["2026-11-15", "2026-11-01", NOW.date, ...weeks.slice(0, 5).map((w) => w.title)]);
  expect(r.more).toBe(true);
});

test("search URL: read and written; unknown scope and repeated parameters are harmless", ({}, info) => {
  phoneOnly(info.project.name);
  expect(readSearchParams({ q: " א ב ", space: PRIVATE })).toEqual({ q: "א ב", space: PRIVATE });
  expect(readSearchParams({ q: ["ראשון", "שני"], space: "nope" })).toEqual({ q: "ראשון", space: "" });
  expect(readSearchParams({})).toEqual({ q: "", space: "" });
  expect(readSearchParams({ q: "x".repeat(500) }).q).toHaveLength(100);
  expect(searchHref("", "")).toBe("/search");
  expect(readSearchParams(Object.fromEntries(new URL(searchHref("a&b=ג +1", STUDIO), "http://x").searchParams))).toEqual({ q: "a&b=ג +1", space: STUDIO });
});

test("search reads the specified columns only: no payment amount or status", ({}, info) => {
  phoneOnly(info.project.name);
  const code = readFileSync("src/lib/data/search.ts", "utf8");
  const selects = [...code.matchAll(/\.select\(\s*"([^"]+)"/g)].map((m) => m[1]);
  expect(selects).toHaveLength(6);
  for (const s of selects) expect(s).not.toMatch(/amount|paid|\*|link|style/);
  expect(code.match(/\.from\("(\w+)"\)/g)!.sort()).toEqual(["groups", "lessons", "projects", "sessions", "songs", "students"].map((t) => `.from("${t}")`));
});

test("search reads every row past the API's row limit, and an error is never an empty answer", async ({}, info) => {
  phoneOnly(info.project.name);
  const table = Array.from({ length: 2350 }, (_, i) => i);
  for (const limit of [1000, 400]) {
    const rows = await allRows<number>("x", async (from, to) => ({ data: table.slice(from, Math.min(to + 1, from + limit)), count: table.length, error: null }));
    expect(rows, `limit ${limit}`).toEqual(table);
  }
  expect(await allRows("x", async () => ({ data: [], count: 0, error: null }))).toEqual([]);
  await expect(allRows("x", async () => ({ data: null, count: null, error: { message: "boom" } }))).rejects.toThrow("boom");
});

// ---------- In the app (both widths) ----------

async function insert(table: string, values: Record<string, unknown>): Promise<string> {
  const { data, error } = await (await db()).from(table).insert(values).select("id").single();
  if (error) throw error;
  return data.id as string;
}
async function link(table: string, values: Record<string, unknown>) {
  const { error } = await (await db()).from(table).insert(values);
  if (error) throw error;
}
async function removeGroup(id: string) {
  const { data, error } = await (await db()).from("groups").delete().eq("id", id).select("id");
  if (error) throw error;
  expect(data).toHaveLength(1);
}

const url = (q: string, space = "") => searchHref(q, space);
const group = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const hits = (page: Page, name: string) => group(page, name).getByRole("link");
const box = (page: Page) => main(page).getByRole("searchbox");
const chip = (page: Page, name: string) => main(page).getByRole("navigation", { name: "היקף החיפוש" }).getByRole("link", { name, exact: true });
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

test("students: by name, parent and either phone; archived marked; the link opens her card", async ({ page }, info) => {
  const t = `תלמידונת${info.project.name.slice(-3)}`;
  const n = info.project.name === "phone-390" ? "390" : "128";
  const name = `${TAG} ${t}`;
  const id = await insert("students", { space_id: STUDIO, name, phone: `050-77${n[0]}-${n[1]}${n[2]}41`, parent_name: `הורית${t}`, parent_phone: `+972-54-88${n[0]}-${n[1]}${n[2]}42` });
  await insert("students", { space_id: PRIVATE, name: `${name} ותיקה`, archived_at: new Date().toISOString() });

  await go(page, url(t));
  await expect(hits(page, "תלמידות")).toHaveCount(2);
  await expect(hits(page, "תלמידות").filter({ hasText: "ותיקה" })).toContainText("בארכיון");
  await expect(hits(page, "תלמידות").filter({ hasNotText: "ותיקה" })).not.toContainText("בארכיון");
  for (const [q, where] of [
    [`הורית${t}`, "נמצא בשם ההורה"],
    [`+972 50 77${n}41`, "נמצא בטלפון"],
    [`054-88${n}42`, "נמצא בטלפון ההורה"],
    [`8${n}42`, "נמצא בטלפון ההורה"],
  ]) {
    await go(page, url(q));
    await expect(hits(page, "תלמידות"), q).toHaveCount(1);
    await expect(hits(page, "תלמידות")).toContainText(`סטודיו באלאנס · ${where}`);
  }
  expect((await hits(page, "תלמידות").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
  await hits(page, "תלמידות").click();
  await page.waitForURL(`**/students/${id}`);
});

test("materials: title, artist and note; the bank opens on the item, expanded, also over a leftover filter; not the style or link", async ({ page }, info) => {
  const t = `Zumzum${info.project.name.slice(-3)}`;
  const now = nowInIsrael();
  const song = await insert("songs", { title: `${TAG} שיר`, artist: `The ${t}`, style: `style${t}`, note: `הערה${t}`, link: `https://example.com/link${t}` });
  const main_ = await insert("songs", { title: `${TAG} main${t}` });
  const loose = await insert("songs", { title: `${TAG} loose${t}` });
  const project = await insert("projects", { space_id: PRIVATE, name: `${TAG} פרויקט-חומר ${info.project.name}`, type: "solo", color: "#7c3aed", main_song_id: main_ });
  const lesson = await insert("lessons", { space_id: STUDIO, date: addDays(now.date, -3), time: "07:10", notes: `${TAG} שיעור` });
  await link("lesson_songs", { lesson_id: lesson, song_id: song });

  // Scope: attached to a lesson / a project's main material / nowhere (only under "all").
  for (const [space, want] of [["", 3], [STUDIO, 1], [PRIVATE, 1], ["new-high-school", 0]] as const) {
    await go(page, url(t, space));
    await expect(hits(page, "חומרים"), space).toHaveCount(want);
  }
  for (const q of [`style${t}`, `link${t}`]) {
    await go(page, url(q));
    await expect(hits(page, "חומרים"), q).toHaveCount(0);
  }
  await go(page, url(`הערה${t}`));
  await expect(hits(page, "חומרים")).toContainText("נמצא בהערה");

  // Leave a search in the bank that hides the item, then arrive from the results.
  await go(page, "/materials");
  await box(page).fill("אין-כזה-חומר");
  await (info.project.name === "phone-390" ? vis(page.getByRole("banner").getByRole("link", { name: "חיפוש" })) : page.getByRole("navigation", { name: "ראשי" }).getByRole("link", { name: "חיפוש" })).click();
  await page.waitForURL("**/search");
  await box(page).fill(`the ${t}`.toUpperCase());
  await expect(hits(page, "חומרים")).toContainText(`The ${t} · נמצא באמן`);
  await hits(page, "חומרים").click();
  await page.waitForURL(`**/materials?item=${song}`);
  const card = main(page).locator(`#item-${song}`);
  await expect(card.getByRole("heading")).toBeFocused();
  await expect(box(page)).toHaveValue("");
  await expect(card).toBeInViewport();
  const use = card.locator("details[data-usage]").getByRole("link");
  await expect(use).toBeVisible();
  await expectNoOverflow(page);
  await use.click();
  await page.waitForURL(`**/lessons/${lesson}`);

  // Again, after hiding it by hand: every arrival opens it.
  await go(page, `/materials?item=${main_}`);
  await expect(main(page).locator(`#item-${main_}`).getByRole("link", { name: `חומר מרכזי של ${TAG} פרויקט-חומר ${info.project.name}`, exact: true })).toHaveAttribute("href", `/spaces/private-lessons/projects/${project}`);
  await expect(main(page).locator(`#item-${main_}`).locator("summary").first()).toContainText(`חומר מרכזי של ${TAG} פרויקט-חומר ${info.project.name}`);
  await go(page, `/materials?item=${loose}`);
  await expect(main(page).locator(`#item-${loose}`)).toContainText("עדיין לא צורף");
  await go(page, "/materials?item=00000000-0000-0000-0000-000000000000");
  await expect(main(page)).toContainText("החומר הזה כבר לא נמצא בבנק.");
});

test("lessons: note, group, participant and media caption (not an unfinished upload); cancelled marked; links", async ({ page }, info) => {
  const t = `קפיצת${info.project.name.slice(-3)}`;
  const now = nowInIsrael();
  const student = await insert("students", { space_id: STUDIO, name: `${TAG} משת${t}` });
  const g = await insert("groups", { space_id: STUDIO, name: `${TAG} קב${t}`, color: "#7c3aed" });
  try {
    const lesson = (days: number, notes: string, extra = {}) => insert("lessons", { space_id: STUDIO, date: addDays(now.date, days), time: "07:20", notes: `${TAG} ${notes}`, ...extra });
    const noted = await lesson(-4, `הערונת${t}`, { cancelled_at: new Date().toISOString() });
    const grouped = await lesson(-5, "א", { group_id: g });
    const coming = await lesson(5, "ב", { group_id: g });
    const attended = await lesson(-6, "ג");
    const filmed = await lesson(-7, "ד");
    await link("lesson_participants", { lesson_id: attended, student_id: student });
    await link("media_items", { lesson_id: filmed, kind: "video", caption: `${TAG} סרטונון${t}` });
    await link("media_items", { lesson_id: filmed, kind: "video", caption: `${TAG} תלוי${t}`, storage_key: `lessons/${filmed}/e2e-pending-${info.project.name}.mp4` });
    const events = hits(page, "שיעורים ומפגשים");
    for (const [q, id, where] of [
      [`הערונת${t}`, noted, "נמצא בהערה"],
      [`משת${t}`, attended, "נמצא בשם משתתפת"],
      [`סרטונון${t}`, filmed, "נמצא בכיתוב מדיה"],
    ]) {
      await go(page, url(q));
      await expect(events, q).toHaveCount(1);
      await expect(events).toHaveAttribute("href", `/spaces/${STUDIO}/lessons/${id}`);
      await expect(events).toContainText(`שיעור · סטודיו באלאנס · ${where}`);
    }
    await go(page, url(`תלוי${t}`));
    await expect(events).toHaveCount(0);
    await go(page, url(`קב${t}`));
    await expect(events).toHaveCount(2);
    expect(await events.evaluateAll((els) => els.map((e) => e.getAttribute("href")!.split("/").pop()))).toEqual([grouped, coming]);
    await expect(events.first()).toContainText("נמצא בשם הקבוצה");
    await expect(events.first()).not.toContainText("מבוטל");
    const place = hits(page, "קבוצות ופרויקטים");
    await expect(place).toContainText("קבוצה · סטודיו באלאנס");
    await place.click();
    await page.waitForURL(`**/spaces/${STUDIO}/manage#group-${g}`);
    await expect(main(page).locator(`#group-${g}`)).toBeFocused();
    await expect(main(page).locator(`#group-${g}`)).toBeInViewport();

    await go(page, url(`הערונת${t}`));
    await expect(events).toContainText("מבוטל");
    await expect(events).toContainText(formatDate(addDays(now.date, -4)));
    await expectNoOverflow(page);
    await events.click();
    await page.waitForURL(`**/lessons/${noted}`);
  } finally {
    await removeGroup(g);
  }
});

test("sessions: note, project, caption, and a FORMER project member by her payment row (a member without a row is not found there)", async ({ page }, info) => {
  const t = `סשן${info.project.name.slice(-3)}`;
  const now = nowInIsrael();
  const former = await insert("students", { space_id: PRIVATE, name: `${TAG} לשעבר${t}` });
  const current = await insert("students", { space_id: PRIVATE, name: `${TAG} נוכחית${t}` });
  const project = await insert("projects", { space_id: PRIVATE, name: `${TAG} פרוי${t}`, type: "group", color: "#7c3aed" });
  await link("project_participants", { project_id: project, student_id: current });
  const session = await insert("sessions", { project_id: project, date: addDays(now.date, -2), time: "07:30", notes: `${TAG} הער${t}` });
  await link("session_payments", { session_id: session, student_id: former, amount: 73519, paid: false });
  await link("media_items", { session_id: session, kind: "photo", caption: `${TAG} תמונ${t}` });
  const events = hits(page, "שיעורים ומפגשים");
  const href = `/spaces/${PRIVATE}/projects/${project}/sessions/${session}`;
  for (const [q, where] of [[`לשעבר${t}`, "שם משתתפת"], [`הער${t}`, "הערה"], [`פרוי${t}`, "שם הפרויקט"], [`תמונ${t}`, "כיתוב מדיה"]]) {
    await go(page, url(q));
    await expect(events, q).toHaveCount(1);
    await expect(events).toHaveAttribute("href", href);
    await expect(events).toContainText(`נמצא ב${where}`);
  }
  await go(page, url(`נוכחית${t}`));
  await expect(hits(page, "תלמידות")).toHaveCount(1);
  await expect(events).toHaveCount(0);
  await go(page, url("73519")); // amounts are never searched
  await expect(main(page).getByRole("status")).toContainText("לא נמצאו תוצאות");
  await go(page, url(`פרוי${t}`, STUDIO));
  await expect(main(page).getByRole("status")).toHaveText("לא נמצאו תוצאות. אפשר לנסות ניסוח אחר, או לחפש בהכל.");
  await go(page, url(`פרוי${t}`, PRIVATE));
  await expect(hits(page, "קבוצות ופרויקטים")).toHaveAttribute("href", `/spaces/${PRIVATE}/projects/${project}`);
  await events.click();
  await page.waitForURL(`**${href}`);
});

test("a member REMOVED in the project's edit form: her payment row stays, and her name still finds the session she was in", async ({ page }, info) => {
  const t = `הוסרה${info.project.name.slice(-3)}`;
  const sb = await db();
  const leaving = await insert("students", { space_id: PRIVATE, name: `${TAG} עוזבת${t}` });
  const staying = await insert("students", { space_id: PRIVATE, name: `${TAG} נשארת${t}` });
  const project = await insert("projects", { space_id: PRIVATE, name: `${TAG} פרויקט${t}`, type: "group", color: "#7c3aed" });
  for (const student_id of [leaving, staying]) await link("project_participants", { project_id: project, student_id });
  const members = async () => {
    const { data, error } = await sb.from("project_participants").select("student_id").eq("project_id", project);
    if (error) throw error;
    return data.map((r) => r.student_id as string).sort();
  };

  // The session, as Sivan creates it: the form writes a payment row per member.
  await go(page, `/spaces/${PRIVATE}/projects/${project}/sessions/new`);
  const form = main(page);
  await form.locator('input[name="date"]').fill(addDays(nowInIsrael().date, -3));
  await form.locator('input[name="time"]').fill("07:40");
  await form.locator(`[name="amount_${leaving}"]`).fill("120");
  await form.locator('textarea[name="notes"]').fill(`${TAG} מפגש`);
  await submit(page).click();
  await page.waitForURL(/\/sessions\/[0-9a-f-]{36}\?saved=1$/);
  const session = new URL(page.url()).pathname.split("/").pop()!;
  const payments = async () => {
    const { data, error } = await sb.from("session_payments").select("student_id, amount, paid").eq("session_id", session);
    if (error) throw error;
    return data.sort((a, b) => a.amount - b.amount);
  };
  const before = await payments();
  expect(before).toEqual([
    { student_id: staying, amount: 0, paid: false },
    { student_id: leaving, amount: 120, paid: false },
  ]);

  // The removal, in the project's edit form.
  await go(page, `/spaces/${PRIVATE}/projects/${project}/edit`);
  const box_ = main(page).getByRole("checkbox", { name: `${TAG} עוזבת${t}` });
  await expect(box_).toBeChecked();
  await box_.uncheck();
  await submit(page).click();
  await page.waitForURL(`**/projects/${project}?saved=1`);
  expect(await members(), "really removed").toEqual([staying]);
  expect(await payments(), "every payment row stays as it was").toEqual(before);

  const events = hits(page, "שיעורים ומפגשים");
  for (const who of ["עוזבת", "נשארת"]) {
    await go(page, url(`${who}${t}`));
    await expect(events, who).toHaveCount(1);
    await expect(events).toHaveAttribute("href", `/spaces/${PRIVATE}/projects/${project}/sessions/${session}`);
    await expect(events).toContainText("נמצא בשם משתתפת");
  }
});

test("the page: hints, live results in the URL, chips push, Back and forward, a pasted link, the cap, Enter", async ({ page }, info) => {
  const t = `המונית${info.project.name.slice(-3)}`;
  for (let i = 0; i < 9; i++) await insert("students", { space_id: i ? STUDIO : PRIVATE, name: `${TAG} ${t} ${i}` });
  const status = main(page).getByRole("status");
  await go(page, "/");
  await main(page).getByRole("link", { name: "חיפוש תלמידה, שיר, הערה או טלפון" }).click();
  await page.waitForURL("**/search");
  await expect(status).toContainText("אפשר לחפש");
  await expect(box(page)).toBeFocused();
  let documents = 0;
  page.on("request", (r) => {
    if (r.resourceType() === "document") documents++;
  });
  await box(page).fill("א");
  await expect(status).toHaveText("החיפוש מתחיל משני תווים.");
  await box(page).fill("05");
  await expect(status).toHaveText("חיפוש מספר מתחיל משלוש ספרות.");
  const before = await page.evaluate(() => history.length);
  await box(page).pressSequentially("x", { delay: 20 });
  await box(page).fill("");
  await box(page).pressSequentially(t, { delay: 30 });
  await expect(hits(page, "תלמידות")).toHaveCount(8);
  await expect(group(page, "תלמידות")).toContainText("יש עוד תוצאות — כדאי לצמצם את החיפוש");
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["תלמידות"]); // empty groups are not shown
  await expect(box(page)).toHaveValue(t);
  expect(params(page)).toEqual({ q: t });
  expect(await page.evaluate(() => history.length), "typing adds no history").toBe(before);

  await chip(page, "פרטי").click();
  await expect(hits(page, "תלמידות")).toHaveCount(1);
  expect(params(page)).toEqual({ q: t, space: PRIVATE });
  await expect(chip(page, "פרטי")).toHaveAttribute("aria-current", "true");
  await expect(group(page, "תלמידות")).not.toContainText("יש עוד");
  for (const c of ["הכל", "באלאנס", "תיכון חדש", "פרטי"]) expect((await chip(page, c).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
  await page.goBack();
  await expect(hits(page, "תלמידות")).toHaveCount(8);
  await expect(chip(page, "הכל")).toHaveAttribute("aria-current", "true");
  await page.goForward();
  await expect(hits(page, "תלמידות")).toHaveCount(1);

  // A result and back: the same results. Enter: at once, without a page load.
  await hits(page, "תלמידות").click();
  await page.waitForURL("**/students/*");
  await page.goBack();
  await expect(hits(page, "תלמידות")).toHaveCount(1);
  await expect(box(page)).toHaveValue(t);
  await box(page).fill("אין-תוצאה-כזאת");
  await box(page).press("Enter");
  await expect(status).toContainText("לא נמצאו תוצאות");
  expect(params(page)).toEqual({ q: "אין-תוצאה-כזאת", space: PRIVATE });
  expect(documents, "no full page load").toBe(0);

  const pasted = await page.context().newPage();
  await go(pasted, url(t, STUDIO));
  await expect(box(pasted)).toHaveValue(t);
  await expect(hits(pasted, "תלמידות")).toHaveCount(8);
  await expect(chip(pasted, "באלאנס")).toHaveAttribute("aria-current", "true");
  await pasted.close();
});

test("typing: a chip takes the text in the field at once; a late answer doesn't overwrite newer typing; leaving is not undone", async ({ page }, info) => {
  const t = `מהירונת${info.project.name.slice(-3)}`;
  await insert("students", { space_id: PRIVATE, name: `${TAG} ${t}` });
  await go(page, "/search");
  await box(page).fill(t);
  await chip(page, "פרטי").click(); // before the pause is over
  await expect(hits(page, "תלמידות")).toHaveCount(1);
  expect(params(page)).toEqual({ q: t, space: PRIVATE });

  // The answer to the first text arrives while she is still typing (no pause
  // long enough to search again): what she typed meanwhile stays.
  const isSearch = (u: URL) => u.pathname === "/search";
  let held = 0;
  await page.route(isSearch, async (route) => {
    held++;
    await new Promise((r) => setTimeout(r, 500));
    await route.continue();
  });
  await box(page).fill("מהי");
  await expect.poll(() => held).toBe(1);
  await box(page).press("End");
  await box(page).pressSequentially("רונת" + "x".repeat(16), { delay: 150 });
  await expect(box(page)).toHaveValue("מהירונת" + "x".repeat(16));
  await expect.poll(() => params(page).q).toBe("מהירונת" + "x".repeat(16));
  await page.unroute(isSearch);
  await box(page).fill(t);

  // A waiting search must not pull her back from the page she opened.
  await expect(hits(page, "תלמידות")).toHaveCount(1);
  await page.route("**/students/**", async (route) => {
    await new Promise((r) => setTimeout(r, 900));
    await route.continue();
  });
  await box(page).fill("משהו אחר");
  await hits(page, "תלמידות").click();
  await page.waitForURL("**/students/*");
  await page.waitForTimeout(700);
  expect(new URL(page.url()).pathname).toMatch(/^\/students\//);
  await page.unroute("**/students/**");
});

test("entry points: header at every width without a second row, home, and 'עוד'", async ({ page }, info) => {
  await go(page, "/");
  if (info.project.name === "phone-390") {
    const icon = page.getByRole("banner").getByRole("link", { name: "חיפוש" });
    const b = (await icon.boundingBox())!;
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    expect((await page.getByRole("banner").boundingBox())!.height).toBeLessThanOrEqual(54);
    await page.getByRole("navigation", { name: "סרגל תחתון" }).getByRole("button", { name: "עוד" }).click();
    await page.getByRole("dialog", { name: "עוד" }).getByRole("link", { name: "חיפוש" }).click();
    await page.waitForURL("**/search");
    await expect(page.getByRole("dialog", { name: "עוד" })).toBeHidden();
    await expect(page.getByRole("banner").getByRole("link", { name: "חיפוש" })).toHaveAttribute("aria-current", "page");
  } else {
    for (const width of [640, 700, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect((await page.getByRole("banner").boundingBox())!.height, `${width}`).toBeLessThanOrEqual(70);
      await expectNoOverflow(page);
    }
    await page.getByRole("navigation", { name: "ראשי" }).getByRole("link", { name: "חיפוש" }).click();
    await page.waitForURL("**/search");
  }
  await expect(box(page)).toBeVisible();
});

test("signed out: the search page answers with the login gate, and keeps the search for after it", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL });
  const path = url("אלה", PRIVATE);
  const res = await context.request.get(path, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  const to = new URL(res.headers().location, baseURL);
  expect(to.pathname).toBe("/login");
  expect(to.searchParams.get("next")).toBe(path);
  // Also as the router asks for it (RSC), the way results are refreshed.
  const rsc = await context.request.get(path, { maxRedirects: 0, headers: { RSC: "1" } });
  expect(rsc.status()).toBe(307);
  expect(await rsc.text()).not.toContain("אלה ברק");
  const page = await context.newPage();
  await page.goto(path);
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(vis(page.locator("#email"))).toBeVisible();
  await context.close();
});
