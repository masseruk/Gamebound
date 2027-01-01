import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const PAGES = ["/", "/month", "/month/themes", "/month/coins", "/library", "/library?view=list", "/library/add", "/library/review", "/library/collections", "/library/genres", "/library/duplicates", "/playing", "/journal", "/journal/new", "/journal/drafts", "/screenshots", "/screenshots/inbox", "/calendar", "/calendar?view=month", "/calendar?view=years",
  "/memories", "/stats", "/awards", "/notifications", "/settings", "/settings/integrations", "/settings/challenge", "/settings/screenshots", "/settings/notifications", "/settings/appearance", "/settings/backup", "/settings/profile"];
const first = async (page: Page, list: string, pattern: string) => { await page.goto(list); return (await page.locator(`main a[href^="${pattern}"]`).first().getAttribute("href"))!; };

async function check(page: Page, path: string) {
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("response", (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(path, { waitUntil: "networkidle" });
  await expect(page.locator("h1").first()).toBeAttached();
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  const axe = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.failureSummary?.split("\n")[1] ?? ""}`).join(" | ")}`), path).toEqual([]);
  expect(problems, path).toEqual([]);
}
test.describe.configure({ mode: "parallel" });
for (const path of PAGES) test(`${path} loads, fits and is accessible`, ({ page }) => check(page, path));
for (const tab of ["", "?tab=journal", "?tab=screenshots", "?tab=achievements", "?tab=sessions"]) test(`a game page ${tab}`, async ({ page }) => check(page, (await first(page, "/library?status=completed", "/games/")) + tab));
for (const part of ["/edit", "/review"]) test(`a game's ${part}`, async ({ page }) => check(page, (await first(page, "/library?status=completed", "/games/")) + part));
test("a journal entry", async ({ page }) => check(page, (await page.goto("/journal"), (await page.locator("article a").first().getAttribute("href"))!)));
test("a past month and the year in review", async ({ page }) => {
  await page.goto(`/calendar?view=year&year=${new Date().getFullYear() - 1}`); await check(page, (await page.locator('main a[href^="/month/2"]').first().getAttribute("href"))!);
  for (const back of [0, 1]) await check(page, `/year/${new Date().getFullYear() - back}`);
});
for (const width of [320, 768, 1024, 2560]) test(`nothing scrolls sideways at ${width} pixels`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  for (const path of ["/", "/library", "/journal/new", "/stats", "/calendar?view=month", "/calendar", "/settings/notifications", "/month/themes", "/awards", "/screenshots"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
});
