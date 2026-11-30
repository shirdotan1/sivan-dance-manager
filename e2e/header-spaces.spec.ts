import type { Page } from "@playwright/test";
import { SEED } from "./support/env";
import { expect, expectNoOverflow, go, main, test, vis } from "./support/fixtures";

const SPACES = [["תיכון חדש", "/spaces/new-high-school"], ["סטודיו באלאנס", "/spaces/balance-studio"], ["שיעורים פרטיים", "/spaces/private-lessons"]] as const;
const header = (page: Page) => page.getByRole("banner");
const button = (page: Page) => header(page).getByRole("button", { name: "המרחבים שלי" });
const menu = (page: Page) => header(page).getByRole("list", { name: "המרחבים שלי" });
const link = (page: Page, name: string) => menu(page).getByRole("link", { name, exact: true });
const isPhone = (info: { project: { name: string } }) => info.project.name === "phone-390";

test("the spaces menu opens on click under its button, lists the three spaces, and goes straight to one", async ({ page }) => {
  await go(page, "/calendar");
  await expect(menu(page)).toBeHidden();
  await expect(button(page)).toHaveAttribute("aria-expanded", "false");
  for (const [name, path] of SPACES) {
    await button(page).click();
    await expect(button(page)).toHaveAttribute("aria-expanded", "true");
    await expect(menu(page).getByRole("link")).toHaveText(SPACES.map(([n]) => n));
    const b = (await button(page).boundingBox())!;
    const m = (await menu(page).boundingBox())!;
    expect(Math.abs(m.y - (b.y + b.height)), "right under the button").toBeLessThanOrEqual(2);
    expect(Math.abs(m.x + m.width - (b.x + b.width)), "aligned to its start edge").toBeLessThanOrEqual(2);
    expect(m.x).toBeGreaterThanOrEqual(0);
    for (const l of await menu(page).getByRole("link").all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectNoOverflow(page);
    // Straight there: home is never requested or shown on the way.
    const paths: string[] = [];
    const seen = (f: { url(): string }) => paths.push(new URL(f.url()).pathname);
    page.on("framenavigated", seen);
    await link(page, name).click();
    await page.waitForURL(`**${path}`);
    page.off("framenavigated", seen);
    expect(paths.filter((p) => p !== path)).toEqual([]);
    await expect(menu(page)).toBeHidden();
    await expect(vis(main(page).getByRole("heading", { level: 1 })).first()).toContainText(name);
  }
});

test("the current space is marked, also on its inner pages; outside a space nothing is", async ({ page }) => {
  for (const [path, name, value] of [
    ["/spaces/balance-studio", "סטודיו באלאנס", "page"],
    ["/spaces/private-lessons/payments", "שיעורים פרטיים", "true"],
    [`/spaces/new-high-school/lessons/${SEED.lesson}`, "תיכון חדש", "true"],
  ]) {
    await go(page, path);
    await expect(button(page)).toHaveAttribute("aria-current", "true");
    await button(page).click();
    await expect(menu(page).locator("[aria-current]")).toHaveCount(1);
    await expect(link(page, name)).toHaveAttribute("aria-current", value);
    const look = (n: string) => link(page, n).evaluate((e) => [getComputedStyle(e).fontWeight, getComputedStyle(e).borderInlineStartColor]);
    const other = SPACES.find(([n]) => n !== name)![0];
    const [mine, theirs] = [await look(name), await look(other)];
    expect(mine[0], "not by color alone").not.toBe(theirs[0]);
    expect(mine[1]).not.toBe(theirs[1]);
    await page.keyboard.press("Escape");
  }
  for (const path of ["/", "/calendar", "/students"]) {
    await go(page, path);
    await expect(button(page)).not.toHaveAttribute("aria-current");
    await button(page).click();
    await expect(menu(page).locator("[aria-current]")).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
});

test("closes on Escape, on an outside click, on a second click, when focus leaves, and on back", async ({ page }) => {
  await go(page, "/calendar");
  await go(page, "/materials");
  const open = async () => {
    await button(page).click();
    await expect(menu(page)).toBeVisible();
  };
  await open();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
  await open();
  await button(page).click();
  await expect(menu(page)).toBeHidden();
  await open();
  await page.mouse.click(200, 600);
  await expect(menu(page)).toBeHidden();
  await expect(button(page)).toHaveAttribute("aria-expanded", "false");
  // Keyboard: opens, Tab walks the three links in order, and leaving them closes it.
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeVisible();
  for (const [name] of SPACES) {
    await page.keyboard.press("Tab");
    await expect(link(page, name)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(menu(page)).toBeHidden();
  await button(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/spaces/new-high-school");
  await expect(menu(page)).toBeHidden();
  // The space she is already in: no navigation, and it still closes.
  await button(page).click();
  await link(page, "תיכון חדש").click();
  await expect(menu(page)).toBeHidden();
  await button(page).click();
  await page.goBack();
  await page.waitForURL("**/materials");
  await expect(menu(page)).toBeHidden();
});

test("phone: an icon next to the logo, in the same row; no 'students' link added", async ({ page }, info) => {
  test.skip(!isPhone(info), "phones only");
  await go(page, "/");
  const icon = (await button(page).boundingBox())!;
  const logo = (await header(page).getByRole("link", { name: "השיעורים של סיון" }).boundingBox())!;
  expect(Math.min(icon.width, icon.height)).toBeGreaterThanOrEqual(44);
  expect(logo.x - (icon.x + icon.width), "beside the logo").toBeLessThanOrEqual(8);
  expect(logo.x - (icon.x + icon.width)).toBeGreaterThanOrEqual(0);
  for (const width of [320, 360, 390, 639]) {
    await page.setViewportSize({ width, height: 844 });
    expect((await header(page).boundingBox())!.height, `${width}`).toBeLessThanOrEqual(54);
    await expectNoOverflow(page);
  }
  await expect(header(page).getByRole("link", { name: "תלמידות" })).toBeHidden();
});

test("desktop: 'students' links to the directory; one row at every width, whichever item is current", async ({ page }, info) => {
  test.skip(isPhone(info), "desktop only");
  for (const path of ["/", "/spaces/balance-studio", "/calendar", "/students", "/materials", "/search"]) {
    await go(page, path);
    for (const width of [640, 660, 700, 719, 720, 767, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect((await header(page).boundingBox())!.height, `${path} ${width}`).toBeLessThanOrEqual(70);
      const items = await page.getByRole("navigation", { name: "ראשי" }).locator("ul:not([popover]) > li").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
      expect(new Set(items).size, `${path} ${width}`).toBe(1);
      await expectNoOverflow(page);
    }
  }
  await go(page, "/");
  const nav = page.getByRole("navigation", { name: "ראשי" });
  await expect(nav.locator("[aria-current]")).toHaveCount(0);
  await nav.getByRole("link", { name: "תלמידות" }).click();
  await page.waitForURL("**/students");
  await expect(nav.getByRole("link", { name: "תלמידות" })).toHaveAttribute("aria-current", "page");
  await go(page, `/students/${SEED.student.id}`);
  await expect(nav.getByRole("link", { name: "תלמידות" })).toHaveAttribute("aria-current", "page");
  // Home is still one click away.
  await header(page).getByRole("link", { name: "השיעורים של סיון" }).click();
  await page.waitForURL((u) => u.pathname === "/");
});

test("no anchor positioning in the browser: the menu still opens under its button, inside the viewport", async ({ page }) => {
  await page.addInitScript(() => {
    const real = CSS.supports.bind(CSS);
    CSS.supports = ((...a: [string, string]) => (a[0] === "position-area" ? false : real(...a))) as typeof CSS.supports;
  });
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>.spaces-menu{position-area:none !important}</style>")));
  await go(page, "/calendar");
  await button(page).click();
  const b = (await button(page).boundingBox())!;
  const m = (await menu(page).boundingBox())!;
  expect(Math.abs(m.y - (b.y + b.height))).toBeLessThanOrEqual(2);
  expect(Math.abs(m.x + m.width - (b.x + b.width))).toBeLessThanOrEqual(2);
  expect(m.x).toBeGreaterThanOrEqual(0);
});
