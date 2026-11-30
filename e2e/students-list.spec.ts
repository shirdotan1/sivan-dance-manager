import type { Page } from "@playwright/test";
import { addDays, formatDate, formatShortDate } from "../src/lib/format";
import { nowInIsrael } from "../src/lib/lessonTime";
import { readStudentSort, sortStudents, studentSortHref } from "../src/lib/studentSort";
import { TAG, db } from "./support/env";
import { expect, expectNoOverflow, go, main, test, vis } from "./support/fixtures";

/** Students page: numbers (the card's counting), sort, and the name search together. */

const STUDIO = "balance-studio";
const PRIVATE = "private-lessons";

test("student sort rules: name by default; most first; latest first; no history last; equal by name", ({}, info) => {
  test.skip(info.project.name !== "phone-390", "function-level: once is enough");
  const s = (id: string, name: string, held: number, last?: string) => ({ id, name, held, ...(last ? { last } : {}) });
  const rows = [s("1", "תמר", 0), s("2", "נועה", 3, "2026-11-10"), s("3", "גל", 3, "2026-11-20"), s("4", "אביב", 0), s("5", "בר", 1, "2026-11-20"), s("6", "דנה", 12, "2025-12-31")];
  const names = (sort: Parameters<typeof sortStudents>[1], list = rows) => sortStudents(list, sort).map((r) => r.name);
  expect(names("name")).toEqual(["אביב", "בר", "גל", "דנה", "נועה", "תמר"]);
  expect(names("count")).toEqual(["דנה", "גל", "נועה", "בר", "אביב", "תמר"]); // 12 above 3: a number, not text
  expect(names("last")).toEqual(["בר", "גל", "נועה", "דנה", "אביב", "תמר"]);
  for (const sort of ["name", "count", "last"] as const) expect(names(sort, [...rows].reverse()), sort).toEqual(names(sort));
  const twins = [s("b", "אלה", 1, "2026-11-01"), s("a", "אלה", 1, "2026-11-01")];
  for (const sort of ["name", "count", "last"] as const) expect(sortStudents(twins, sort).map((r) => r.id)).toEqual(["a", "b"]);
  expect(rows[0].name, "the input is not changed").toBe("תמר");
  for (const v of [undefined, "", "name", "x", ["count", "last"]]) expect(readStudentSort(v)).toBe("name");
  for (const v of ["count", "last"] as const) expect(readStudentSort(new URL(studentSortHref(v), "http://x").searchParams.get("sort")!)).toBe(v);
  expect(studentSortHref("name")).toBe("/students");
});

async function insert(table: string, values: Record<string, unknown>): Promise<string> {
  const { data, error } = await (await db()).from(table).insert(values).select("id").single();
  if (error) throw error;
  return data.id as string;
}
async function link(table: string, values: Record<string, unknown>) {
  const { error } = await (await db()).from(table).insert(values);
  if (error) throw error;
}

const list = (page: Page, space: string) => main(page).getByRole("region", { name: space }).getByRole("listitem");
const chip = (page: Page, name: string) => main(page).getByRole("navigation", { name: "מיון התלמידות" }).getByRole("link", { name, exact: true });
const search = (page: Page) => main(page).getByRole("searchbox");

test("students page: held only, last date, as on her card; sorted three ways, together with the name search; sort in the URL", async ({ page }, info) => {
  test.setTimeout(120_000);
  const t = `מיון${info.project.name.slice(-3)}`;
  const now = nowInIsrael();
  const d = (n: number) => addDays(now.date, n);
  const student = (name: string, space_id = STUDIO) => insert("students", { space_id, name: `${TAG} ${t} ${name}` });
  const lesson = async (days: number, ids: string[], extra: Record<string, unknown> = {}) => {
    const lesson_id = await insert("lessons", { space_id: STUDIO, date: d(days), time: "07:50", notes: `${TAG} ${t}`, ...extra });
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
  await lesson(-4, [bar, gal]); // bar and gal: an equal last date
  await lesson(-2, [dana, bar, adi], { cancelled_at: new Date().toISOString() }); // never counted
  await lesson(6, [dana, adi]); // nor what hasn't happened
  // Private: by payment rows, also when she isn't a project member.
  const priv = await student("פרטית", PRIVATE);
  const project = await insert("projects", { space_id: PRIVATE, name: `${TAG} ${t}`, type: "solo", color: "#7c3aed" });
  const session = await insert("sessions", { project_id: project, date: d(-8), time: "07:55", notes: `${TAG} ${t}` });
  await link("session_payments", { session_id: session, student_id: priv, amount: 0, paid: false });

  await go(page, "/students");
  await search(page).fill(t);
  const rows = list(page, "סטודיו באלאנס");
  const order = async (names: string[]) => expect(rows.getByRole("link")).toContainText(names.map((n) => `${t} ${n}`));
  await order(["בר", "גל", "דנה", "עדי"]);
  await expect(chip(page, "שם")).toHaveAttribute("aria-current", "true");
  const row = (n: string) => rows.filter({ hasText: `${t} ${n}` });
  await expect(row("דנה")).toContainText(`3 שיעורים · אחרון ${formatShortDate(d(-10))}`);
  await expect(row("גל")).toContainText(`2 שיעורים · אחרון ${formatShortDate(d(-4))}`);
  await expect(row("בר")).toContainText(`שיעור אחד · אחרון ${formatShortDate(d(-4))}`);
  await expect(row("עדי")).toContainText("עדיין אין שיעורים שהתקיימו");
  await expect(list(page, "שיעורים פרטיים")).toContainText(`מפגש אחד · אחרון ${formatShortDate(d(-8))}`);

  let documents = 0;
  page.on("request", (r) => {
    if (r.resourceType() === "document") documents++;
  });
  await chip(page, "כמות").click();
  await page.waitForURL("**/students?sort=count");
  await order(["דנה", "גל", "בר", "עדי"]);
  await expect(search(page), "the search stays").toHaveValue(t);
  await chip(page, "תאריך אחרון").click();
  await page.waitForURL("**/students?sort=last");
  await order(["בר", "גל", "דנה", "עדי"]); // equal dates by name; no history last
  await expect(search(page)).toHaveValue(t);
  await search(page).fill(`${t} ד`);
  await order(["דנה"]);
  await search(page).fill(t);
  await order(["בר", "גל", "דנה", "עדי"]);
  await page.goBack();
  await order(["דנה", "גל", "בר", "עדי"]);
  await expect(chip(page, "כמות")).toHaveAttribute("aria-current", "true");
  expect(documents, "no full page load").toBe(0);

  // A pasted link: every student, sorted; an unknown sort is the default.
  await go(page, "/students?sort=count");
  await expect(chip(page, "כמות")).toHaveAttribute("aria-current", "true");
  const counts = (await rows.allInnerTexts()).map((x) => (/שיעור אחד/.test(x) ? 1 : Number(/(\d+) שיעורים/.exec(x)?.[1] ?? 0)));
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  await go(page, "/students?sort=zzz");
  await expect(chip(page, "שם")).toHaveAttribute("aria-current", "true");

  for (const c of ["שם", "כמות", "תאריך אחרון"]) expect((await chip(page, c).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await row("דנה").getByRole("link").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);

  // An English name is isolated, so it can't reorder the Hebrew line.
  await expect(row("דנה").locator("bdi")).toHaveText(`${TAG} ${t} דנה`);

  // The same numbers as on the card: a studio student, and a private one.
  for (const [name, id, label, held, last] of [
    ["דנה", dana, "שיעורים שהייתה בהם", "3", d(-10)],
    ["פרטית", priv, "מפגשים בפרויקט", "1", d(-8)],
  ]) {
    await go(page, "/students");
    await main(page).getByRole("listitem").filter({ hasText: `${t} ${name}` }).getByRole("link").click();
    await page.waitForURL(`**/students/${id}`);
    const glance = vis(page.getByRole("region", { name: "במבט אחד" }));
    const value = (dt: string) => glance.locator("dt", { hasText: dt }).locator("xpath=following-sibling::dd[1]");
    await expect(value(label)).toHaveText(held);
    await expect(value(label.startsWith("מפגשים") ? "מפגש אחרון" : "שיעור אחרון")).toHaveText(formatDate(last));
  }
});
