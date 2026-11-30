import type { Page } from "@playwright/test";
import { FAULT_PORT } from "../playwright.config";
import { calendarDay, destinationOf, quickAddOptions } from "../src/lib/mobileNav";
import { createLookup } from "../src/lib/songs/lookup";
import { completeWords, searchLinks, suggest, titleToFill, youtubeId, type Suggestion } from "../src/lib/songs/suggest";
import { SEED, TAG, db } from "./support/env";
import { expect, expectNoOverflow, go, main, submit, test, vis } from "./support/fixtures";

/**
 * Feedback round, part B: keyless song search and the phone bottom bar.
 * The e2e servers never call Apple or YouTube (E2E_NO_OUTBOUND): the rules are
 * tested on answers Apple really gave (29.11), the page on stood-in answers.
 */

const phoneOnly = (name: string) => test.skip(name !== "phone-390", "function-level: once is enough");
const s = (line: string): Suggestion => {
  const [title, artist] = line.split(" — ");
  return { title, artist };
};
const APPLE: Record<string, string[]> = {
  בואי: ["Bo'ee — The Idan Raichel Project", "בואי — הגר יפת", "בואי — Liran Danino", "Bo'ee (Radio Edit) — The Idan Raichel Project"],
  "טודו בום": ["Tudo Bom — Static & Ben El", "טודו בום (feat. April Mandil) [גרסת מטאל] — Songs I Changed - Yann Selka", "CAFé CON RON — Bad Bunny", "Is This Love — Bob Marley & The Wailers"],
  "עוף ג": ["New Rules — Dua Lipa", "Do I Wanna Know? — Arctic Monkeys", "bellyache — Billie Eilish"],
  עוף: ["עוף מוזר — Peer Tasi", "עוף גוזל — Arik Einstein", "Uf Gozal — Arik Einstein", "עוף גוזל — Gidi Gov & Shlomo Artzi"],
  "Fix Y": ["Fix You — Coldplay", "Speed of Sound — Coldplay", "Million Reasons — Lady Gaga"],
};
const apple = async (term: string) => (APPLE[term] ?? []).map(s);

// ---------- Item 4: rules (function level) ----------

test("song suggestions: whole words, same script must match what was typed, the other script only above a whole-title match", async ({}, info) => {
  phoneOnly(info.project.name);
  expect(completeWords("עוף ג")).toBe("עוף");
  expect(completeWords("עוף ")).toBe("עוף");
  expect(completeWords("עוף")).toBe("");
  // Mid-word: the unrelated answers are dropped, and the whole words find the song.
  expect(await suggest("עוף ג", apple)).toEqual([s("עוף גוזל — Arik Einstein"), s("עוף גוזל — Gidi Gov & Shlomo Artzi")]);
  // A whole Hebrew title: Apple's Latin spelling above it is kept; unrelated Latin songs below it are not.
  expect((await suggest("בואי", apple)).map((x) => x.title)).toEqual(["Bo'ee", "בואי", "בואי"]);
  expect((await suggest("טודו בום", apple)).map((x) => x.title)).toEqual(["Tudo Bom", "טודו בום (feat. April Mandil) [גרסת מטאל]"]);
  expect((await suggest("Fix Y", apple)).map((x) => x.title)).toEqual(["Fix You"]);
  expect(await suggest("אין כזה שיר", apple)).toEqual([]);
  expect(titleToFill("בואי", s("Bo'ee — The Idan Raichel Project"))).toBe("בואי");
  expect(titleToFill("עוף ג", s("עוף גוזל — Arik Einstein"))).toBe("עוף גוזל");
  expect(titleToFill("fix y", s("Fix You — Coldplay"))).toBe("Fix You");
});

test("search links and YouTube ids are built, never taken as they are", ({}, info) => {
  phoneOnly(info.project.name);
  expect(searchLinks(" עוף גוזל ", "אריק איינשטיין")).toEqual({
    youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent("עוף גוזל אריק איינשטיין")}`,
    spotify: `https://open.spotify.com/search/${encodeURIComponent("עוף גוזל אריק איינשטיין")}`,
  });
  expect(searchLinks("AC/DC & co?", "")!.spotify).toBe("https://open.spotify.com/search/AC%2FDC%20%26%20co%3F");
  expect(searchLinks(" ", "")).toBeNull();
  for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "https://youtu.be/dQw4w9WgXcQ?si=x", "https://m.youtube.com/shorts/dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ"])
    expect(youtubeId(u), u).toBe("dQw4w9WgXcQ");
  for (const u of ["", "x", "https://vimeo.com/1", "https://evil.example/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/results?search_query=a"])
    expect(youtubeId(u), u).toBeNull();
});

test("lookups: Israel store and no key, cached for a day, limited per minute; any failure is 'nothing found' and is not cached", async ({}, info) => {
  phoneOnly(info.project.name);
  let now = 0;
  let answer: () => Response | Promise<Response> = () => Response.json({ results: [{ trackName: "Fix You", artistName: "Coldplay" }, { artistName: "x" }] });
  const calls: string[] = [];
  const l = createLookup({ now: () => now, fetch: async (url) => (calls.push(url), answer()) });

  expect(await l.songs("a")).toEqual([]);
  expect(calls).toEqual([]);
  expect(await l.songs("Fix You")).toEqual([{ title: "Fix You", artist: "Coldplay" }]);
  const u = new URL(calls[0]);
  expect(u.origin + u.pathname).toBe("https://itunes.apple.com/search");
  expect(Object.fromEntries(u.searchParams)).toEqual({ term: "Fix You", country: "IL", media: "music", entity: "song", limit: "12" });
  await l.songs("Fix You");
  expect(calls).toHaveLength(1);
  now += 24 * 60 * 60 * 1000;
  await l.songs("Fix You");
  expect(calls).toHaveLength(2);

  for (const bad of [() => new Response("x", { status: 500 }), () => new Response("not json"), () => Promise.reject(new Error("network"))]) {
    answer = bad;
    expect(await l.songs("Toy")).toEqual([]);
    expect(await l.videoTitle("dQw4w9WgXcQ")).toBe("");
  }
  answer = () => Response.json({ title: "A video" });
  expect(await l.videoTitle("dQw4w9WgXcQ")).toBe("A video");
  expect(new URL(calls.at(-1)!).searchParams.get("url")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  const n = calls.length;
  for (const id of ["", "short", "https://evil.example", "dQw4w9WgXcQ/../x"]) expect(await l.videoTitle(id)).toBe("");
  expect(calls).toHaveLength(n);

  now += 60 * 1000;
  answer = () => Response.json({ results: [] });
  for (let i = 0; i < 30; i++) await l.songs(`song${i}`);
  expect(calls).toHaveLength(n + 20);
  now += 60 * 1000;
  await l.songs("again");
  expect(calls).toHaveLength(n + 21);
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the lookup and quick-add routes answer 401; no bottom bar on the login page", async ({ request, page }) => {
    for (const p of ["/api/songs/search?q=toy", "/api/songs/youtube?v=dQw4w9WgXcQ", "/api/quick-add"]) expect((await request.get(p)).status(), p).toBe(401);
    await go(page, "/login");
    await expect(vis(page.getByRole("heading", { level: 1 }))).toBeVisible();
    await expect(page.locator(".bottom-nav")).toHaveCount(0);
  });
});

test("the routes answer JSON, uncached, and never fail on odd input", async ({ request }) => {
  for (const [p, body] of [
    ["/api/songs/search", { results: [] }],
    [`/api/songs/search?q=${"א".repeat(500)}`, { results: [] }],
    ["/api/songs/youtube?v=https://evil.example", { title: "" }],
  ] as const) {
    const res = await request.get(p);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(await res.json()).toEqual(body);
  }
  const faulted = await request.get(`http://localhost:${FAULT_PORT}/api/songs/search?q=toy`, { headers: { "x-test-fault": "songLookup" } });
  expect(await faulted.json()).toEqual({ results: [] });
});

// ---------- Item 4: in the forms (both widths) ----------

async function standIn(page: Page, results: Suggestion[], title = "") {
  const asked: string[] = [];
  await page.route("**/api/songs/search?*", (r) => (asked.push(new URL(r.request().url()).searchParams.get("q")!), r.fulfill({ json: { results } })));
  await page.route("**/api/songs/youtube?*", (r) => (asked.push(new URL(r.request().url()).searchParams.get("v")!), r.fulfill({ json: { title } })));
  return asked;
}
async function bankForm(page: Page) {
  await go(page, "/materials");
  await vis(page.getByText("+ הוספת חומר לבנק")).click();
  return vis(page.getByRole("form", { name: "הוספת חומר לבנק" }));
}

test("bank form: choosing a suggestion fills the title and artist (Latin as it comes), a Hebrew title stays; search links follow; saved", async ({ page }, info) => {
  const typed = `${TAG} בואי ${info.project.name}`;
  const asked = await standIn(page, [s("Bo'ee — The Idan Raichel Project"), s("בואי — הגר יפת")]);
  const form = await bankForm(page);
  const title = form.getByLabel(/שם השיר/);
  await expect(form.getByRole("link", { name: /חיפוש ב/ })).toHaveCount(0);
  await title.pressSequentially(typed, { delay: 10 });
  const options = form.getByRole("option");
  await expect(options).toHaveCount(2);
  expect(asked, "typing pauses before asking").toEqual([typed]);
  await expect(title).toHaveAttribute("aria-expanded", "true");
  expect((await options.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
  await title.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await title.press("Enter"); // chooses; doesn't submit
  await expect(options).toHaveCount(0);
  await expect(title).toHaveValue(typed);
  await expect(form.getByLabel("מבצע/ת")).toHaveValue("The Idan Raichel Project");
  const q = encodeURIComponent(`${typed} The Idan Raichel Project`);
  const yt = form.getByRole("link", { name: /חיפוש ביוטיוב/ });
  await expect(yt).toHaveAttribute("href", `https://www.youtube.com/results?search_query=${q}`);
  await expect(yt).toHaveAttribute("target", "_blank");
  await expect(form.getByRole("link", { name: /חיפוש בספוטיפיי/ })).toHaveAttribute("href", `https://open.spotify.com/search/${q}`);
  await form.getByRole("button", { name: "הוספה לבנק" }).click();
  await expect(vis(page.getByRole("status").filter({ hasText: "נוסף לבנק" }))).toBeVisible();
  const { data } = await (await db()).from("songs").select("artist, artist_lang, title_lang").eq("title", typed).single();
  expect(data).toEqual({ artist: "The Idan Raichel Project", artist_lang: "en", title_lang: "he" });
  await expect(form.getByRole("link", { name: /חיפוש ב/ })).toHaveCount(0); // the cleared form offers no stale search
});

test("bank form: Escape closes the suggestions; a click chooses; other kinds never ask", async ({ page }) => {
  const asked = await standIn(page, [s("Fix You — Coldplay")]);
  const form = await bankForm(page);
  const title = form.getByLabel(/שם השיר/);
  await title.fill("fix y");
  await expect(form.getByRole("option")).toHaveCount(1);
  await title.press("Escape");
  await expect(form.getByRole("option")).toHaveCount(0);
  await title.fill("fix yo");
  await form.getByRole("option").click();
  await expect(title).toHaveValue("Fix You");
  await expect(form.getByLabel("מבצע/ת")).toHaveValue("Coldplay");
  const n = asked.length;
  await form.getByRole("radio", { name: "הערה" }).check();
  await form.getByLabel(/כותרת/).fill("fix you again");
  await page.waitForTimeout(800);
  expect(asked).toHaveLength(n);
});

for (const failure of ["fails", "finds nothing", "never answers"] as const) {
  test(`search ${failure}: the form saves by hand, as before`, async ({ page, consoleErrors }, info) => {
    const name = `${TAG} ידני ${failure} ${info.project.name}`;
    await page.route("**/api/songs/**", (r) => (failure === "fails" ? r.abort() : failure === "finds nothing" ? r.fulfill({ json: { results: [] } }) : undefined));
    const form = await bankForm(page);
    await form.getByLabel(/שם השיר/).fill(name);
    await page.waitForTimeout(700);
    await expect(form.getByRole("option")).toHaveCount(0);
    await form.getByLabel("מבצע/ת").fill("ידני");
    await form.getByRole("button", { name: "הוספה לבנק" }).click();
    await expect(vis(page.getByRole("status").filter({ hasText: "נוסף לבנק" }))).toBeVisible();
    const { data } = await (await db()).from("songs").select("artist").eq("title", name).single();
    expect(data!.artist).toBe("ידני");
    if (failure === "fails") {
      expect(consoleErrors.every((e) => /Failed to load resource/.test(e))).toBe(true); // the browser's own note of the aborted request
      consoleErrors.length = 0;
    }
  });
}

test("inside a lesson: the suggestion fills title and artist, Enter doesn't add or submit, and the artist reaches the bank", async ({ page }, info) => {
  const name = `${TAG} בשיעור ${info.project.name}`;
  await standIn(page, [s(`${name} — Coldplay`)]);
  await go(page, "/spaces/new-high-school/lessons/new");
  const mats = vis(page.getByRole("group", { name: /חומרים בשיעור/ }));
  const title = mats.getByLabel("שם השיר");
  await title.fill(name.slice(0, -1));
  await expect(mats.getByRole("listbox", { name: "הצעות" }).getByRole("option")).toHaveCount(1);
  await title.press("ArrowDown");
  await title.press("Enter");
  await expect(title).toHaveValue(name);
  await expect(mats.getByLabel(/מבצע/)).toHaveValue("Coldplay");
  await expect(mats.getByRole("link", { name: /חיפוש בספוטיפיי/ })).toBeVisible();
  await expect(mats.getByText("(חדש)")).toHaveCount(0);
  await expectNoOverflow(page);
  await mats.getByRole("button", { name: "הוספת החומר" }).click();
  await expect(mats.getByText("(חדש)")).toHaveCount(1);
  await expect(mats.getByLabel(/מבצע/)).toHaveValue("");
  await vis(page.getByLabel("הערות לשיעור")).fill(`${TAG} מבצע ${info.project.name}`);
  await submit(page).click();
  await page.waitForURL(/\/lessons\/[0-9a-f-]{36}\?saved=1/);
  const { data } = await (await db()).from("songs").select("kind, artist, artist_lang").eq("title", name).single();
  expect(data).toEqual({ kind: "song", artist: "Coldplay", artist_lang: "en" });
});

for (const how of ["Enter", "the add button (Safari leaves the focus in the field)"]) {
  test(`inside a lesson: adding without choosing, by ${how}, closes the suggestions`, async ({ page }) => {
    await standIn(page, [s("Fix You — Coldplay")]);
    await go(page, "/spaces/new-high-school/lessons/new");
    const mats = vis(page.getByRole("group", { name: /חומרים בשיעור/ }));
    const title = mats.getByLabel("שם השיר");
    const options = mats.getByRole("listbox", { name: "הצעות" }).getByRole("option");
    await title.fill("Fix Yo");
    await expect(options).toHaveCount(1);
    if (how === "Enter") await title.press("Enter");
    else await mats.getByRole("button", { name: "הוספת החומר" }).evaluate((b: HTMLButtonElement) => b.click()); // a click that moves no focus
    await expect(mats.getByText("(חדש)")).toHaveCount(1);
    await expect(title).toHaveValue("");
    await expect(title).toBeFocused();
    await expect(options).toHaveCount(0);
  });
}

test("a pasted YouTube link: a video's empty title is filled, a typed one is kept; for a song it is only offered", async ({ page }) => {
  const asked = await standIn(page, [], "Artist - Song (Official Video)");
  const form = await bankForm(page);
  const link = form.getByLabel(/לינק/);
  const status = form.getByText("השם מולא מיוטיוב");
  await form.getByRole("radio", { name: "סרטון" }).check();
  await link.fill("https://youtu.be/dQw4w9WgXcQ");
  await expect(form.getByLabel(/כותרת/)).toHaveValue("Artist - Song (Official Video)");
  await expect(status).toBeVisible();
  expect(asked).toEqual(["dQw4w9WgXcQ"]);
  await form.getByLabel(/כותרת/).fill("שם שלי");
  await link.fill("https://youtu.be/AAAAAAAAAAA");
  await expect.poll(() => asked.length).toBe(2);
  await page.waitForTimeout(300);
  await expect(form.getByLabel(/כותרת/)).toHaveValue("שם שלי");
  await form.getByRole("radio", { name: "שיר" }).check();
  const offer = form.getByRole("button", { name: /שם מיוטיוב/ });
  await expect(offer).toBeVisible();
  await expect(form.getByLabel(/שם השיר/)).toHaveValue("שם שלי");
  await offer.click();
  await expect(form.getByLabel(/שם השיר/)).toHaveValue("Artist - Song (Official Video)");
  await expect(offer).toHaveCount(0);
  await expectNoOverflow(page);
});

// ---------- Item 5 ----------

test("bottom bar rules: which destination is current, and what '+' puts first", ({}, info) => {
  phoneOnly(info.project.name);
  const at = { "/": "today", "/calendar": "calendar", "/students": "students", "/students/x": "students", "/materials": "more", "/spaces/balance-studio": "more", "/spaces/private-lessons/payments": "more" };
  for (const [p, d] of Object.entries(at)) expect(destinationOf(p), p).toBe(d);
  const projects = [{ id: "p1", name: "א" }, { id: "p2", name: "ב" }];
  const first = (p: string, q = "") => quickAddOptions(p, q, "2026-11-29", projects)[0].href;
  expect(first("/spaces/balance-studio")).toBe("/spaces/balance-studio/lessons/new");
  expect(first("/spaces/balance-studio/lessons/x/edit")).toBe("/spaces/balance-studio/lessons/new");
  expect(first("/spaces/private-lessons")).toBe("/spaces/private-lessons/projects/new");
  expect(first("/spaces/private-lessons/projects/new")).toBe("/spaces/private-lessons/projects/new");
  expect(first("/spaces/private-lessons/projects/p2/sessions/y")).toBe("/spaces/private-lessons/projects/p2/sessions/new");
  expect(quickAddOptions("/", "", "2026-11-29", projects).map((o) => o.href)).toEqual([
    "/spaces/new-high-school/lessons/new",
    "/spaces/balance-studio/lessons/new",
    "/spaces/private-lessons/projects/p1/sessions/new",
    "/spaces/private-lessons/projects/p2/sessions/new",
    "/spaces/private-lessons/projects/new",
  ]);
  for (const [q, day] of [["", "2026-11-29"], ["?month=2026-12", "2026-12-01"], ["?day=2027-01-05", "2027-01-05"], ["?month=2026-12&day=2027-01-05", "2026-12-01"], ["?day=x", "2026-11-29"]])
    expect(calendarDay("/calendar", q, "2026-11-29"), q).toBe(day);
  expect(first("/calendar", "?day=2027-01-05")).toBe("/spaces/new-high-school/lessons/new?date=2027-01-05");
  expect(calendarDay("/", "", "2026-11-29")).toBeUndefined();
});

const bar = (page: Page) => page.getByRole("navigation", { name: "סרגל תחתון" });
const PAGES = ["/", "/calendar", "/students", "/materials", "/spaces/balance-studio", "/spaces/balance-studio/manage", "/spaces/balance-studio/summary", "/spaces/private-lessons", "/spaces/private-lessons/payments", `/spaces/private-lessons/projects/${SEED.project}`, `/spaces/new-high-school/lessons/${SEED.lesson}`, "/spaces/new-high-school/lessons/new", `/students/${SEED.student.id}`];

test("phone: the bar is pinned on every page with five labelled 44px targets, the current one marked; nothing hides behind it", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "phones only; the desktop test is below");
  test.setTimeout(120_000);
  for (const p of PAGES) {
    await go(page, p);
    const b = bar(page);
    await expect(b, p).toBeVisible();
    const box = (await b.boundingBox())!;
    expect(Math.round(box.y + box.height), `${p}: pinned to the bottom`).toBe(844);
    const items = b.locator(".bottom-nav-item");
    expect((await items.allInnerTexts()).map((t) => t.trim())).toEqual(["היום", "לוח שנה", "הוספה", "תלמידות", "עוד"]);
    for (const it of await items.all()) {
      const i = (await it.boundingBox())!;
      expect(Math.min(i.width, i.height), p).toBeGreaterThanOrEqual(44);
      await expect(it.locator("span")).toBeVisible();
    }
    const current = b.locator("[aria-current]");
    await expect(current).toHaveCount(1);
    const want = { today: "היום", calendar: "לוח שנה", students: "תלמידות", more: "עוד" }[destinationOf(p)];
    await expect(current).toHaveText(want);
    expect(await current.evaluate((e) => [getComputedStyle(e).fontWeight, getComputedStyle(e).borderTopColor])).not.toEqual(
      await items.filter({ hasNotText: want }).first().evaluate((e) => [getComputedStyle(e).fontWeight, getComputedStyle(e).borderTopColor]),
    );
    // Scrolled to the end: the last content is above the bar (and so is an action bar).
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const lowest = await vis(page.locator("main")).last().evaluate((m) => Math.max(...[...m.querySelectorAll("*")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((r) => r.height && r.width).map((r) => r.bottom)));
    expect(lowest, `${p}: content end above the bar`).toBeLessThanOrEqual(box.y + 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const a of await vis(page.locator(".action-bar")).all()) {
      const r = (await a.boundingBox())!;
      expect(r.y + r.height, `${p}: action bar above the bar`).toBeLessThanOrEqual(box.y + 1);
    }
    await expect(page.getByRole("navigation", { name: "ראשי" })).toBeHidden();
    await expectNoOverflow(page);
  }
  for (const p of ["/spaces/balance-studio", "/spaces/private-lessons", `/spaces/private-lessons/projects/${SEED.project}`]) {
    await go(page, p);
    await expect(vis(page.locator(".action-bar")), `${p}: the '+ new' bar is gone`).toHaveCount(0);
  }
});

test("phone: keyboard focus is never hidden behind the bars", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "phones only");
  await go(page, "/spaces/new-high-school/lessons/new");
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const covered = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (!el || !el.closest("main") || el.closest(".action-bar")) return null;
      const r = el.getBoundingClientRect();
      const tops = [...document.querySelectorAll(".bottom-nav, .action-bar")].filter((b) => (b as HTMLElement).checkVisibility({ visibilityProperty: true })).map((b) => b.getBoundingClientRect().top);
      return r.top >= Math.min(...tops, innerHeight) ? el.outerHTML.slice(0, 120) : null;
    });
    expect(covered).toBeNull();
  }
});

test("phone: hidden while typing, and the tap on Save that ends the typing still lands", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "phones only");
  await go(page, "/spaces/new-high-school/lessons/new");
  const notes = vis(page.getByLabel("הערות לשיעור"));
  await notes.fill(`${TAG} הקלדה ${info.project.name}`);
  await notes.blur();
  await expect(bar(page)).toBeVisible();
  // A field mid-page, where the save bar is really stuck to the bottom (and so really moves).
  const title = vis(page.getByRole("group", { name: /חומרים בשיעור/ })).getByLabel("שם השיר");
  const actionBottom = async () => {
    const r = (await vis(page.locator(".action-bar")).boundingBox())!;
    return Math.round(r.y + r.height);
  };
  await title.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await expect.poll(actionBottom).toBe(Math.round((await bar(page).boundingBox())!.y));
  await title.focus();
  await expect(bar(page)).toBeHidden();
  const save = (await submit(page).boundingBox())!;
  expect(await actionBottom(), "save bar at the bottom while typing").toBe(844);
  // A slow real tap: press, wait past the bar's return, release.
  await page.mouse.move(save.x + save.width / 2, save.y + save.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForURL(/\/lessons\/[0-9a-f-]{36}\?saved=1/);
  await expect(bar(page)).toBeVisible();
  // A checkbox or a closed picker is not typing: the bar stays.
  await go(page, "/materials");
  await vis(page.getByRole("radio", { name: /^סרטון/ })).focus();
  await expect(bar(page)).toBeVisible();
});

test("phone: '+' offers what fits the page first; projects are loaded on opening, and a failure leaves the rest", async ({ page, consoleErrors }, info) => {
  test.skip(info.project.name !== "phone-390", "phones only");
  const { data: projects } = await (await db()).from("projects").select("id").order("created_at").order("id");
  const add = () => bar(page).getByRole("button", { name: "הוספה מהירה" }).click();
  const sheet = page.getByRole("dialog", { name: "הוספה מהירה" });
  const hrefs = () => sheet.getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")));

  await go(page, `/spaces/private-lessons/projects/${SEED.project}`);
  await add();
  await expect(sheet.getByRole("link")).toHaveCount(projects!.length + 3);
  expect((await hrefs())[0]).toBe(`/spaces/private-lessons/projects/${SEED.project}/sessions/new`);
  for (const l of await sheet.getByRole("link").all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await go(page, "/calendar?month=2027-03&day=2027-03-10");
  await add();
  await expect(sheet.getByRole("link").first()).toHaveAttribute("href", "/spaces/new-high-school/lessons/new?date=2027-03-10");
  await sheet.getByRole("link", { name: "שיעור חדש בסטודיו באלאנס" }).click();
  await page.waitForURL("**/spaces/balance-studio/lessons/new?date=2027-03-10");
  await expect(sheet).toBeHidden();
  await expect(vis(page.getByLabel(/^תאריך/))).toHaveValue("2027-03-10");

  await page.route("**/api/quick-add", (r) => r.abort());
  await go(page, "/spaces/balance-studio");
  await add();
  await expect(sheet.getByRole("status")).toContainText("הפרויקטים לא נטענו");
  expect(await hrefs()).toEqual(["/spaces/balance-studio/lessons/new", "/spaces/new-high-school/lessons/new", "/spaces/private-lessons/projects/new"]);
  expect(consoleErrors.every((e) => /Failed to load resource/.test(e))).toBe(true);
  consoleErrors.length = 0;
});

test("phone: 'עוד' reaches the spaces, bank, payments, export and sign-out; the bar's links navigate", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "phones only");
  await go(page, "/");
  const more = () => bar(page).getByRole("button", { name: "עוד" }).click();
  const sheet = page.getByRole("dialog", { name: "עוד" });
  await more();
  expect((await sheet.getByRole("listitem").allInnerTexts()).map((t) => t.trim())).toEqual(["חיפוש", "תיכון חדש", "סטודיו באלאנס", "שיעורים פרטיים", "בנק חומרים", "תשלומים פתוחים", "ייצוא כל הנתונים", "יציאה"]);
  for (const i of await sheet.locator(".sheet-item").all()) expect((await i.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(sheet.getByRole("button", { name: "יציאה" })).toHaveAttribute("type", "submit"); // not pressed: it would end the suite's session
  await page.mouse.click(195, 20); // outside: closes
  await expect(sheet).toBeHidden();
  for (const [name, path] of [["תיכון חדש", "/spaces/new-high-school"], ["בנק חומרים", "/materials"], ["תשלומים פתוחים", "/spaces/private-lessons/payments"]]) {
    await more();
    await sheet.getByRole("link", { name }).click();
    await page.waitForURL(`**${path}`);
    await expect(sheet).toBeHidden();
  }
  await more();
  const [download] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("link", { name: "ייצוא כל הנתונים" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  for (const [name, path] of [["לוח שנה", "/calendar"], ["תלמידות", "/students"], ["היום", "/"]]) {
    await bar(page).getByRole("link", { name }).click();
    await page.waitForURL((u) => u.pathname === path);
    await expect(bar(page).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
});

test("desktop: no bottom bar, and the header, action bar and page end as before", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop only");
  for (const p of PAGES) {
    await go(page, p);
    await expect(page.locator(".bottom-nav")).toBeHidden();
    await expect(page.getByRole("navigation", { name: "ראשי" }).getByRole("listitem")).toHaveText(["המרחבים שלי", "לוח שנה", "תלמידות", "בנק חומרים", "חיפוש", "יציאה"], { useInnerText: true });
    const m = vis(page.locator("main")).last();
    expect(await m.evaluate((e) => [getComputedStyle(e).paddingBottom, getComputedStyle(document.documentElement).scrollPaddingBottom, getComputedStyle(document.body).getPropertyValue("--nav-size")])).toEqual(["40px", "80px", ""]);
    for (const a of await vis(page.locator(".action-bar")).all()) expect(await a.evaluate((e) => getComputedStyle(e).bottom)).toBe("0px");
  }
  await go(page, "/spaces/balance-studio");
  await expect(vis(page.getByRole("link", { name: "+ שיעור חדש" }))).toBeVisible();
});

test("the breakpoint is 640px: the bar shows at 639 and not at 640", async ({ page }) => {
  for (const [width, shown] of [[639, true], [640, false]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await go(page, "/materials");
    await expect(bar(page)).toBeVisible({ visible: shown });
    await expect(page.getByRole("navigation", { name: "ראשי" })).toBeVisible({ visible: !shown });
  }
});

test("students page: active students by space, searched by name, each linking to her card; read only", async ({ page }, info) => {
  const sb = await db();
  const p = info.project.name;
  const add = async (space_id: string, name: string, archived = false) => {
    const { data, error } = await sb.from("students").insert({ space_id, name: `${TAG} ${name} ${p}`, ...(archived ? { archived_at: new Date().toISOString() } : {}) }).select("id").single();
    if (error) throw error;
    return data.id as string;
  };
  const studio = await add("balance-studio", "מדריך-סטודיו");
  await add("private-lessons", "מדריך-פרטי");
  await add("balance-studio", "מדריך-מאורכבת", true);
  await go(page, "/students");
  const m = main(page);
  await expect(m.getByRole("heading", { level: 2 })).toHaveText(["תיכון חדש", "סטודיו באלאנס", "שיעורים פרטיים"]);
  await expect(m).not.toContainText("מדריך-מאורכבת");
  const { count } = await sb.from("students").select("id", { count: "exact", head: true }).is("archived_at", null);
  await expect(m.getByRole("listitem")).toHaveCount(count!);
  await expect(m.getByRole("button")).toHaveCount(0);
  await m.getByRole("searchbox").fill(`מדריך-פרטי ${p}`);
  await expect(m.getByRole("heading", { level: 2 })).toHaveText(["שיעורים פרטיים"]);
  await expect(m.getByRole("listitem")).toHaveCount(1);
  await m.getByRole("searchbox").fill("אין כזאת");
  await expect(m).toContainText("לא נמצאה תלמידה בשם ״אין כזאת״");
  await m.getByRole("searchbox").fill(`מדריך-סטודיו ${p}`);
  const link = m.getByRole("listitem").getByRole("link");
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectNoOverflow(page);
  await link.click();
  await page.waitForURL(`**/students/${studio}`);
});
