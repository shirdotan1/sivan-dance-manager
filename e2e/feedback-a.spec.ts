import { addDays, formatDate, formatShortDate, todayIso } from "../src/lib/format";
import { attentionText, groupsText, slotsText } from "../src/lib/scheduleText";
import { TAG, db, recordSeries, testSlotTime } from "./support/env";
import { expect, expectNoOverflow, go, main, test, vis } from "./support/fixtures";

/** Feedback round, part A: studio strip + management page, where each material is attached, calendar marks by space. */

const STUDIO = "balance-studio";
const SCHOOL = "new-high-school";
const PRIVATE = "private-lessons";
const must = <R extends { data: unknown; error: { message: string } | null }>(r: R) => {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<R["data"]>;
};

// ---------- Item 1 ----------

test("strip wording: none, one, many", ({}, info) => {
  test.skip(info.project.name !== "phone-390", "function-level: once is enough");
  expect([0, 1, 2].map(slotsText)).toEqual(["אין משבצות שבועיות", "משבצת שבועית אחת", "2 משבצות שבועיות"]);
  expect([0, 1, 2].map(groupsText)).toEqual(["אין קבוצות", "קבוצה אחת", "2 קבוצות"]);
  expect([1, 2].map(attentionText)).toEqual(["תאריך אחד דורש תשומת לב", "2 תאריכים דורשים תשומת לב"]);
});

for (const space of [STUDIO, SCHOOL]) {
  test(`studio strip (${space}): true counts of active slots and groups, one edit button; both sections are on the management page only`, async ({ page }) => {
    const sb = await db();
    const { count: slots } = await sb
      .from("lesson_series")
      .select("id", { count: "exact", head: true })
      .eq("space_id", space)
      .or(`stops_on.is.null,stops_on.gt.${todayIso()}`);
    const { count: groups } = await sb.from("groups").select("id", { count: "exact", head: true }).eq("space_id", space);

    await go(page, `/spaces/${space}`);
    const strip = vis(page.getByRole("region", { name: "משבצות וקבוצות" }));
    await expect(strip.locator("p")).toHaveText(`${slotsText(slots!)} · ${groupsText(groups!)}`);
    const moved = main(page).getByRole("heading", { name: /^(קבוצות|משבצות שבועיות) \(/ });
    await expect(moved).toHaveCount(0);
    // Page order: strip, lessons, radar, students.
    const headings = await main(page).getByRole("heading", { level: 2 }).allInnerTexts();
    expect(headings.map((h) => h.split(" (")[0])).toEqual(["שיעורים", "נעלמו מהרדאר", "מאגר התלמידות"]);
    expect(await strip.evaluate((el) => Boolean(el.compareDocumentPosition(document.getElementById("lessons-heading")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    const edit = strip.getByRole("link", { name: "עריכה של משבצות וקבוצות" });
    const box = (await edit.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    await expectNoOverflow(page);

    await edit.click();
    await page.waitForURL(`**/spaces/${space}/manage`);
    await expect(moved).toHaveCount(2);
    await expect(moved.filter({ hasText: "קבוצות" }).first()).toHaveText(`קבוצות (${groups})`);
    await expect(moved.filter({ hasText: "משבצות שבועיות" })).toHaveText(`משבצות שבועיות (${slots})`);
    await expectNoOverflow(page);
  });
}

test("dates that need attention are counted on the strip and link to the slots that explain them", async ({ page }, info) => {
  const sb = await db();
  const date = addDays(todayIso(), 4);
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const time = testSlotTime(info.project.name, 58);
  for (let i = 0; i < 2; i++) {
    const s = must(await sb.from("lesson_series").insert({ space_id: STUDIO, weekday, time, starts_on: todayIso() }).select("id").single());
    recordSeries(s.id);
  }
  await go(page, `/spaces/${STUDIO}`);
  const link = vis(page.getByRole("region", { name: "משבצות וקבוצות" })).getByRole("link", { name: /תשומת לב/ });
  const text = await link.innerText();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await page.waitForURL(`**/spaces/${STUDIO}/manage`);
  const slots = vis(page.getByRole("region", { name: /^משבצות שבועיות/ }));
  await expect(slots).toContainText(`לא נוצר שיעור ב־${formatDate(date)}`);
  const lines = await slots.getByText(/^לא נוצר שיעור ב־/).allInnerTexts();
  expect(text).toBe(attentionText(new Set(lines.map((l) => l.split(":")[0])).size));
});

test("the management page works on its own: viewing it renews the slots, and a group can be created and deleted", async ({ page }, info) => {
  const sb = await db();
  const weekday = new Date(`${addDays(todayIso(), 5)}T12:00:00Z`).getUTCDay();
  const s = must(
    await sb.from("lesson_series").insert({ space_id: SCHOOL, weekday, time: testSlotTime(info.project.name, 59), starts_on: todayIso() }).select("id").single(),
  );
  recordSeries(s.id);
  const name = `${TAG} קבוצה ${info.project.name}`;
  try {
    await go(page, `/spaces/${SCHOOL}/manage`);
    const { count } = await sb.from("lessons").select("id", { count: "exact", head: true }).eq("series_id", s.id);
    expect(count).toBeGreaterThan(0);

    await vis(page.getByText("+ קבוצה חדשה")).click();
    const form = vis(page.locator("form").filter({ has: page.getByRole("button", { name: "יצירת הקבוצה" }) }));
    await form.getByLabel(/^שם/).fill(name);
    await form.getByRole("button", { name: "יצירת הקבוצה" }).click();
    await expect(vis(page.getByRole("heading", { level: 3, name }))).toBeVisible();
    await vis(page.getByRole("button", { name: `מחיקה של הקבוצה ${name}` })).click();
    await page.getByRole("dialog").getByRole("button", { name: "מחיקת הקבוצה" }).click();
    await expect(vis(page.getByRole("heading", { level: 3, name }))).toHaveCount(0);
  } finally {
    await sb.from("groups").delete().eq("name", name);
  }
});

test("the private space has no strip and no management page", async ({ page }) => {
  await go(page, `/spaces/${PRIVATE}`);
  await expect(vis(page.getByRole("heading", { level: 2, name: /^פרויקטים/ }))).toBeVisible();
  await expect(page.getByRole("region", { name: "משבצות וקבוצות" })).toHaveCount(0);
  await expect(page.locator(`a[href="/spaces/${PRIVATE}/manage"]`)).toHaveCount(0);
});

test("the management page of the private space is not found", async ({ page, consoleErrors }) => {
  await page.goto(`/spaces/${PRIVATE}/manage`);
  await expect(vis(page.getByRole("heading", { level: 1 }))).toBeVisible();
  await expect(page.getByRole("heading", { name: /^(קבוצות|משבצות שבועיות) \(/ })).toHaveCount(0);
  await expect(page.locator("body")).toContainText(/404|לא נמצא/);
  // The browser logs the 404 of the document itself; nothing else.
  expect(consoleErrors.filter((e) => !/404/.test(e))).toEqual([]);
  consoleErrors.length = 0;
});

// ---------- Item 2 ----------

test("bank: where each material is attached — newest first (by time within a day), space and project, cancelled and planned marked, cancelled not counted", async ({ page }, info) => {
  const sb = await db();
  const p = info.project.name;
  const d = (n: number) => addDays(todayIso(), n);
  const song = async (t: string) => must(await sb.from("songs").insert({ kind: "song", title: `${TAG} ${t} ${p}` }).select("id, title").single());
  const [used, onlyCancelled, one, none] = [await song("צירוף"), await song("צירוף-מבוטל"), await song("צירוף-אחד"), await song("צירוף-ריק")];
  const lesson = async (space: string, date: string, time: string, songs: string[], cancelled = false) => {
    const l = must(
      await sb
        .from("lessons")
        .insert({ space_id: space, date, time, notes: `${TAG} צירוף ${p}`, ...(cancelled ? { cancelled_at: new Date().toISOString() } : {}) })
        .select("id")
        .single(),
    );
    must(await sb.from("lesson_songs").insert(songs.map((song_id) => ({ lesson_id: l.id, song_id }))).select("song_id"));
    return `/spaces/${space}/lessons/${l.id}`;
  };
  const early = await lesson(STUDIO, d(-10), "03:11", [used.id]);
  const late = await lesson(STUDIO, d(-10), "03:41", [used.id]);
  const cancelled = await lesson(SCHOOL, d(-5), "03:21", [used.id, onlyCancelled.id], true);
  const cancelledFuture = await lesson(SCHOOL, d(8), "03:21", [used.id], true);
  const future = await lesson(SCHOOL, d(9), "03:21", [used.id]);
  const single = await lesson(STUDIO, d(-3), "03:31", [one.id]);
  const project = must(await sb.from("projects").insert({ space_id: PRIVATE, name: `${TAG} צירוף ${p}`, type: "solo", color: "#7c3aed" }).select("id, name").single());
  const se = must(await sb.from("sessions").insert({ project_id: project.id, date: d(-7), time: "03:21", notes: `${TAG} צירוף` }).select("id").single());
  must(await sb.from("session_songs").insert({ session_id: se.id, song_id: used.id }).select("song_id"));
  const session = `/spaces/${PRIVATE}/projects/${project.id}/sessions/${se.id}`;

  await go(page, "/materials");
  const card = (title: string) => vis(page.locator("li.card").filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) }));
  const c = card(used.title);
  await expect(c.getByText(/^צורף/)).toContainText("צורף ל־3 שיעורים ולמפגש אחד"); // two past, one planned; neither cancelled one
  await c.getByText(/^צורף/).click();
  const links = c.getByRole("listitem").getByRole("link");
  expect(await links.evaluateAll((els) => els.map((e) => e.getAttribute("href")))).toEqual([future, cancelledFuture, cancelled, session, late, early]);
  await expect(links.nth(0)).toContainText("מתוכנן");
  await expect(links.nth(0)).toContainText(`${formatShortDate(d(9))} · תיכון חדש`);
  for (const i of [1, 2]) {
    await expect(links.nth(i)).toContainText("מבוטל");
    await expect(links.nth(i)).not.toContainText("מתוכנן");
  }
  await expect(links.nth(3)).toContainText(`מפגש ${formatShortDate(d(-7))} · ${project.name} · שיעורים פרטיים`);
  for (const i of [3, 4, 5]) await expect(links.nth(i)).not.toContainText(/מבוטל|מתוכנן/);
  await expect(card(onlyCancelled.title).getByText(/^צורף/)).toContainText("צורף לשיעורים מבוטלים בלבד");
  await expect(card(one.title).getByText(/^צורף/)).toContainText("צורף לשיעור אחד");
  await expect(card(none.title)).toContainText("עדיין לא צורף לשיעורים או למפגשים.");
  await expectNoOverflow(page);

  for (const href of [session, single, cancelled]) {
    await go(page, href);
    await expect(main(page)).toContainText("צירוף");
  }
  await go(page, "/materials");
  await c.getByText(/^צורף/).click();
  await links.nth(4).click();
  await page.waitForURL(`**${late}`);
});

// ---------- Item 3 ----------

const MARK = { [STUDIO]: "circle", [SCHOOL]: "square", [PRIVATE]: "diamond" };
const DAY = "2027-03-10";

for (const scheme of ["light", "dark"] as const) {
  test(`calendar (${scheme}): items marked by space — color, shape and contrast; names written; legend of the three spaces`, async ({ page }, info) => {
    const sb = await db();
    const p = `${info.project.name} ${scheme}`;
    const phone = info.project.name === "phone-390";
    const group = must(await sb.from("groups").select("id, name").eq("space_id", STUDIO).limit(1).single());
    const note = `${TAG} לוח ${p}`;
    const rows = [
      { space_id: STUDIO, group_id: group.id, cancelled_at: null },
      { space_id: SCHOOL, group_id: null, cancelled_at: new Date().toISOString() },
    ];
    for (const r of rows) must(await sb.from("lessons").insert({ ...r, date: DAY, time: "03:15", notes: note }).select("id"));
    const project = must(await sb.from("projects").insert({ space_id: PRIVATE, name: `${TAG} לוח ${p}`, type: "solo", color: "#c43d3d" }).select("id, name").single());
    must(await sb.from("sessions").insert({ project_id: project.id, date: DAY, time: "03:16", notes: note }).select("id"));
    try {
      await page.emulateMedia({ colorScheme: scheme });
      await go(page, `/calendar?month=2027-03&day=${DAY}`);
      const read = (sel: string) =>
        vis(page.locator(sel)).evaluateAll((els) => {
          const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
          const rgb = (c: string) => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = c;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data];
          };
          const lum = (c: number[]) =>
            [0.2126, 0.7152, 0.0722].reduce((s, w, i) => s + w * (c[i] / 255 <= 0.04045 ? c[i] / 255 / 12.92 : ((c[i] / 255 + 0.055) / 1.055) ** 2.4), 0);
          return els.map((el) => {
            const s = getComputedStyle(el);
            let bg: Element | null = el.parentElement;
            while (bg && rgb(getComputedStyle(bg).backgroundColor)[3] < 255) bg = bg.parentElement;
            const [a, b] = [lum(rgb(s.borderTopColor)), lum(rgb(getComputedStyle(bg!).backgroundColor))].sort((x, y) => y - x);
            return {
              space: (el as HTMLElement).dataset.space!,
              color: s.borderTopColor,
              shape: s.rotate === "45deg" ? "diamond" : parseFloat(s.borderTopLeftRadius) > 4 ? "circle" : "square",
              hollow: rgb(s.backgroundColor)[3] === 0,
              contrast: (a + 0.05) / (b + 0.05),
            };
          });
        });
      const grid = await read("td[data-selected] .space-mark");
      const legendMarks = await read('section[aria-labelledby="legend-heading"] .space-mark');
      const list = await read('section[aria-labelledby="day-heading"] li .space-mark');
      for (const m of [...grid, ...legendMarks, ...list]) {
        expect(m.shape, m.space).toBe(MARK[m.space as keyof typeof MARK]);
        expect(m.contrast, `${m.space} mark contrast`).toBeGreaterThanOrEqual(3);
        expect(m.color).toBe(legendMarks.find((l) => l.space === m.space)!.color); // same color as in the legend
      }
      for (const set of [grid, legendMarks, list]) expect(new Set(set.map((m) => m.space)).size).toBe(3);
      expect(new Set(legendMarks.map((m) => m.color)).size).toBe(3);
      expect(legendMarks).toHaveLength(3);
      for (const m of [...grid, ...list]) expect(m.hollow, `${m.space}: only the cancelled one is hollow`).toBe(m.space === SCHOOL);

      const legend = vis(page.getByRole("region", { name: /^מקרא/ }));
      expect((await legend.getByRole("listitem").allInnerTexts()).map((t) => t.trim()).sort()).toEqual(["סטודיו באלאנס", "שיעורים פרטיים", "תיכון חדש"]);

      // Names: for screen readers in the cell at every width; short names written in wide cells; full names in the day list.
      const cell = vis(page.locator("td[data-selected] a"));
      await expect(cell).toHaveAccessibleName(new RegExp(`${group.name} · סטודיו באלאנס`));
      await expect(cell).toHaveAccessibleName(/תיכון חדש \(מבוטל\)/);
      await expect(cell).toHaveAccessibleName(/לוח .* · שיעורים פרטיים/);
      const chips = cell.locator(".calendar-chip");
      if (phone) await expect(chips.first()).toBeHidden();
      else {
        await expect(chips.filter({ hasText: group.name })).toContainText("באלאנס");
        await expect(chips.filter({ hasText: project.name })).toContainText("פרטי");
        await expect(chips.filter({ hasText: "תיכון" })).toBeVisible();
      }
      const day = vis(page.getByRole("region", { name: formatDate(DAY) }));
      for (const n of ["סטודיו באלאנס", "תיכון חדש", "שיעורים פרטיים", group.name, project.name]) await expect(day).toContainText(n);
      await expectNoOverflow(page);
    } finally {
      await sb.from("projects").delete().eq("id", project.id);
      await sb.from("lessons").delete().eq("notes", note);
    }
  });
}

test("group and project colors stay outside the calendar: the group card keeps its own color", async ({ page }) => {
  const g = must(await (await db()).from("groups").select("name, color").eq("space_id", STUDIO).order("created_at").limit(1).single());
  await go(page, `/spaces/${STUDIO}/manage`);
  const dot = vis(page.getByRole("heading", { level: 3, name: g.name })).locator("span").first();
  const hex = await dot.evaluate((el) => "#" + getComputedStyle(el).backgroundColor.match(/\d+/g)!.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join(""));
  expect(hex).toBe(g.color.toLowerCase());
});
