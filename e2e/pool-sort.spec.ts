import type { Page } from "@playwright/test";
import { addDays, formatShortDate } from "../src/lib/format";
import { nowInIsrael } from "../src/lib/lessonTime";
import { studentNumbers, studentSortHref } from "../src/lib/studentSort";
import { TAG, db } from "./support/env";
import { expect, expectNoOverflow, go, main, test, vis } from "./support/fixtures";

/** A space's pool: numbers and sort, by the students page's own rules. */

const STUDIO = "balance-studio";
const PRIVATE = "private-lessons";

async function insert(table: string, values: Record<string, unknown>): Promise<string> {
  const { data, error } = await (await db()).from(table).insert(values).select("id").single();
  if (error) throw error;
  return data.id as string;
}
async function link(table: string, values: Record<string, unknown>) {
  const { error } = await (await db()).from(table).insert(values);
  if (error) throw error;
}

const pool = (page: Page) => main(page).getByRole("region", { name: /^מאגר התלמידות/ });
const rows = (page: Page, t: string) => pool(page).getByRole("listitem").filter({ hasText: t });
const chip = (page: Page, name: string) => pool(page).getByRole("navigation", { name: "מיון התלמידות" }).getByRole("link", { name, exact: true });

test("pool numbers: held only, with the last date; the sort's address is the space's", ({}, info) => {
  test.skip(info.project.name !== "phone-390", "function-level: once is enough");
  const r = (date: string, time: string, cancelled?: boolean) => ({ eventId: date + time, kind: "lesson" as const, date, time, ...(cancelled ? { cancelled } : {}) });
  const now = { date: "2026-11-30", time: "12:00" };
  expect(studentNumbers([], now)).toEqual({ held: 0 });
  expect(studentNumbers([r("2026-11-30", "12:01"), r("2026-11-29", "10:00", true)], now)).toEqual({ held: 0 });
  expect(studentNumbers([r("2026-11-20", "10:00"), r("2026-11-30", "12:00"), r("2026-12-02", "10:00")], now)).toEqual({ held: 2, last: "2026-11-30" });
  expect(studentSortHref("name", "/spaces/x")).toBe("/spaces/x");
  expect(studentSortHref("last", "/spaces/x")).toBe("/spaces/x?sort=last");
});

test("pool: count and last date, sorted three ways; the students page shows the same; edit and remove stay", async ({ page }, info) => {
  test.setTimeout(150_000);
  const t = `בריכה${info.project.name.slice(-3)}`;
  const now = nowInIsrael();
  const d = (n: number) => addDays(now.date, n);
  const student = (name: string, space_id = STUDIO) => insert("students", { space_id, name: `${TAG} ${t} ${name}` });
  const lesson = async (days: number, ids: string[], extra: Record<string, unknown> = {}) => {
    const lesson_id = await insert("lessons", { space_id: STUDIO, date: d(days), time: "07:40", notes: `${TAG} ${t}`, ...extra });
    for (const student_id of ids) await link("lesson_participants", { lesson_id, student_id });
  };
  // Created out of name order, so the default can't pass by creation order.
  const gal = await student("גל");
  const dana = await student("דנה");
  const adi = await student("עדי");
  const bar = await student("בר");
  await lesson(-30, [dana, gal]);
  await lesson(-20, [dana]);
  await lesson(-10, [dana]);
  await lesson(-4, [bar, gal]);
  await lesson(-2, [dana, bar, adi], { cancelled_at: new Date().toISOString() });
  await lesson(6, [dana, adi]);
  const tal = await student("טל", PRIVATE);
  const ori = await student("אורי", PRIVATE);
  await student("שיר", PRIVATE);
  const project = await insert("projects", { space_id: PRIVATE, name: `${TAG} ${t}`, type: "solo", color: "#7c3aed" });
  for (const [days, ids] of [[-12, [tal, ori]], [-8, [tal]], [5, [ori]]] as const) {
    const session_id = await insert("sessions", { project_id: project, date: d(days), time: "07:45", notes: `${TAG} ${t}` });
    for (const student_id of ids) await link("session_payments", { session_id, student_id, amount: 0, paid: false });
  }

  const order = async (names: string[]) => expect(rows(page, t)).toContainText(names.map((n) => `${t} ${n}`));
  const row = (n: string) => rows(page, `${t} ${n}`);
  const path = `/spaces/${STUDIO}`;
  await go(page, path);
  await order(["בר", "גל", "דנה", "עדי"]);
  await expect(chip(page, "שם")).toHaveAttribute("aria-current", "true");
  await expect(row("דנה")).toContainText(`3 שיעורים · אחרון ${formatShortDate(d(-10))}`);
  await expect(row("גל")).toContainText(`2 שיעורים · אחרון ${formatShortDate(d(-4))}`);
  await expect(row("בר")).toContainText(`שיעור אחד · אחרון ${formatShortDate(d(-4))}`);
  await expect(row("עדי")).toContainText("עדיין אין שיעורים שהתקיימו");
  await expect(row("דנה").locator("bdi")).toHaveText(`${TAG} ${t} דנה`);

  let documents = 0;
  page.on("request", (r) => {
    if (r.resourceType() === "document") documents++;
  });
  // An open edit form stays with its student while the order changes.
  await row("גל").getByRole("button", { name: /^עריכה/ }).click();
  const edit = row("גל").locator("input[name=name]");
  await expect(edit).toHaveValue(`${TAG} ${t} גל`);
  await chip(page, "כמות").scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before, "the pool is down the page").toBeGreaterThan(0);
  await chip(page, "כמות").click();
  await page.waitForURL(`**${path}?sort=count`);
  await order(["דנה", "גל", "בר", "עדי"]);
  expect(Math.abs((await page.evaluate(() => scrollY)) - before), "stays at the pool").toBeLessThanOrEqual(2);
  await expect(edit).toHaveValue(`${TAG} ${t} גל`);
  await row("גל").getByRole("button", { name: /^עריכה/ }).click();
  await chip(page, "תאריך אחרון").click();
  await page.waitForURL(`**${path}?sort=last`);
  await order(["בר", "גל", "דנה", "עדי"]); // equal dates by name; no history last
  await page.goBack();
  await order(["דנה", "גל", "בר", "עדי"]);
  expect(documents, "no full page load").toBe(0);

  for (const c of ["שם", "כמות", "תאריך אחרון"]) expect((await chip(page, c).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for (const b of [/^עריכה/, /^הסרה/]) await expect(row("דנה").getByRole("button", { name: b })).toBeVisible();
  await expectNoOverflow(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await expectNoOverflow(page);
  await page.setViewportSize(info.project.use.viewport!);
  await go(page, `${path}?sort=zzz`);
  await order(["בר", "גל", "דנה", "עדי"]);
  await expect(chip(page, "שם")).toHaveAttribute("aria-current", "true");

  // Private: sessions, also for a student who isn't a project member.
  const texts = async () => Object.fromEntries((await rows(page, t).all()).length ? await Promise.all((await rows(page, t).all()).map(async (r) => [(await r.locator("bdi").innerText()).trim(), (await r.locator("bdi + span").innerText()).trim()])) : []);
  const studioTexts = await texts();
  await go(page, `/spaces/${PRIVATE}?sort=count`);
  await order(["טל", "אורי", "שיר"]);
  await expect(row("טל")).toContainText(`2 מפגשים · אחרון ${formatShortDate(d(-8))}`);
  await expect(row("אורי")).toContainText(`מפגש אחד · אחרון ${formatShortDate(d(-12))}`);
  await expect(row("שיר")).toContainText("עדיין אין מפגשים שהתקיימו");
  const privateTexts = await texts();

  // The same numbers as on the students page, for every one of them.
  await go(page, "/students");
  for (const [space, want, n] of [["סטודיו באלאנס", studioTexts, 4], ["שיעורים פרטיים", privateTexts, 3]] as const) {
    const items = vis(main(page).getByRole("region", { name: space }).getByRole("listitem").filter({ hasText: t }));
    const got = Object.fromEntries(await Promise.all((await items.all()).map(async (i) => [(await i.locator("bdi").innerText()).trim(), (await i.locator("a > span").nth(1).innerText()).trim()])));
    expect(Object.keys(got)).toHaveLength(n);
    expect(got).toEqual(want);
  }

  // The radar on the same page still reads the same records.
  await go(page, path);
  await expect(main(page).getByRole("region", { name: /^נעלמו מהרדאר/ })).not.toContainText(`${t} דנה`);

  // Remove: still there, still works, and the row leaves the sorted list.
  await go(page, `${path}?sort=count`);
  await row("עדי").getByRole("button", { name: /^הסרה/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "הסרה מהמאגר" }).click();
  await order(["דנה", "גל", "בר"]);
  await expect(rows(page, `${t} עדי`)).toHaveCount(0);
});
