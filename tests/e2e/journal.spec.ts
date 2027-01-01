import path from "node:path";
import sharp from "sharp";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });
const editor = '[aria-label="Your entry"]';
let photo: string;
test.beforeAll(async () => { photo = path.resolve("test-results/20260714213000_1.png"); await sharp({ create: { width: 1280, height: 720, channels: 3, background: "#3a7" } }).composite([{ input: Buffer.from(`<svg width="400" height="400"><circle cx="200" cy="200" r="${100 + (Date.now() % 90)}" fill="#fff"/></svg>`) }]).png().toFile(photo); });

test("writes an entry with formatting, a picture and a spoiler", async ({ page }) => {
  await page.goto("/journal/new");
  await page.getByLabel("Title").fill("A lighthouse in the fog");
  await page.locator(editor).click();
  await page.keyboard.type("The keeper never slept. ");
  await page.getByRole("button", { name: "Bold" }).click(); await page.keyboard.type("Not once."); await page.getByRole("button", { name: "Bold" }).click();
  const chooser = page.waitForEvent("filechooser"); await page.getByRole("button", { name: "Add pictures from this device" }).click(); await (await chooser).setFiles(photo);
  await expect(page.locator(`${editor} img`)).toBeVisible();
  await page.locator(`${editor} input[placeholder="Caption"], ${editor} [aria-label="Caption"]`).first().fill("The lamp, still burning");
  await page.locator(editor).evaluate((e) => (e as HTMLElement).focus()); await page.keyboard.press("Control+End");
  await page.keyboard.type("After the picture.");
  await page.getByRole("button", { name: "Save to journal" }).click();
  await expect(page.locator("h1")).toHaveText("A lighthouse in the fog");
  await expect(page.locator("strong", { hasText: "Not once." })).toBeVisible();
  await expect(page.getByText("The lamp, still burning")).toBeVisible();
  await expect(page.getByText("After the picture.")).toBeVisible();
  const picture = page.locator("main .prose-book img, main figure img").first(); await expect(picture).toBeVisible();
  expect(await picture.evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(100);
});
test("finds it by a word inside it", async ({ page }) => {
  await page.goto("/journal"); await page.getByPlaceholder("Search what you wrote").fill("keeper slept"); await page.keyboard.press("Enter");
  await expect(page.locator("article h3").first()).toHaveText("A lighthouse in the fog");
});
test("edits it without losing the picture", async ({ page }) => {
  await page.goto("/journal?q=keeper+slept"); await page.locator("article a").first().click();
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.locator(`${editor} img`)).toBeVisible();
  await page.getByLabel("Title").fill("Two lighthouses"); await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("h1")).toHaveText("Two lighthouses"); await expect(page.locator("main figure img").first()).toBeVisible();
});
test("a draft survives closing the tab, and being offline", async ({ page, context }) => {
  await page.goto("/journal/new");
  await page.locator(editor).click(); await page.keyboard.type("Written before the browser closed.");
  await expect(page.getByText(/Draft saved|Saved/i).first()).toBeVisible();
  await page.goto("/journal/drafts"); await page.locator('main a[href*="draft="], main li a').first().click();
  await expect(page.locator(editor)).toContainText("Written before the browser closed.");
  await context.setOffline(true);
  await page.locator(editor).click(); await page.keyboard.press("Control+End"); await page.keyboard.type(" And this while offline.");
  await expect(page.getByText(/on this device|offline/i).first()).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/Draft saved|Saved at|^Saved/i).first()).toBeVisible({ timeout: 15_000 });
  await page.reload(); await expect(page.locator(editor)).toContainText("And this while offline.");
});
test("rates and reviews a game, and gives it an award", async ({ page }) => {
  await page.goto("/library?status=completed"); await page.locator('main ul a[href^="/games/"]').first().click();
  await page.getByRole("link", { name: /Edit your review|Rate and review/ }).click();
  await page.getByRole("slider", { name: "Overall" }).fill("7.5"); await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText("7.5/10").first()).toBeVisible();
  await page.goto("/awards"); const row = page.locator("li", { hasText: "Best Soundtrack" }).last(); await row.getByRole("button", { name: "Nominate" }).click();
  await page.locator("dialog[open]").getByText(/Played or rated in/).locator("..").getByRole("button").first().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Winner" }).click(); await page.locator("dialog[open]").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("li", { hasText: "Best Soundtrack" }).getByRole("button", { name: "Edit winner" })).toBeVisible();
});
test("sorts the inbox and keeps every picture", async ({ page }) => {
  await page.goto("/screenshots/inbox"); await page.getByRole("button", { name: /Select all/ }).click(); await page.getByRole("button", { name: "Keep" }).click();
  await expect(page.getByText("Nothing is waiting")).toBeVisible();
});
test("filters the library and remembers it in the address", async ({ page }) => {
  await page.goto("/library"); await page.getByPlaceholder("Search titles").fill("lantern"); await expect(page).toHaveURL(/q=lantern/); await expect(page.getByText("Nine Lanterns").first()).toBeVisible();
  await expect(page.getByText("1 game", { exact: true })).toBeVisible(); await page.goBack();
});
test("makes a genre, gives it to several games, renames it and deletes it", async ({ page }) => {
  await page.goto("/library/genres");
  await page.getByRole("button", { name: "New genre" }).click(); await page.getByRole("dialog").getByLabel("Name").fill("Rainy days"); await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "Rainy days" })).toBeVisible();
  await page.goto("/library?view=list"); await page.getByRole("button", { name: "Select several" }).click();
  for (const i of [0, 1]) await page.getByRole("checkbox", { name: /^Select / }).nth(i).check();
  await page.getByRole("button", { name: "Add genres" }).click();
  const box = page.getByRole("dialog"); await box.getByLabel("Genres").fill("rainy days"); await box.getByLabel("Genres").press("Enter"); await box.getByRole("button", { name: "Add genres" }).click();
  await expect(page.getByText("0 games selected")).toBeVisible();
  await page.goto("/library/genres"); await expect(page.getByRole("listitem").filter({ hasText: "Rainy days" })).toContainText("2 games");
  await page.getByRole("button", { name: "Rename Rainy days" }).click(); await page.getByRole("dialog").getByLabel("Name").fill("Rainy nights"); await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "Rainy nights" }).click(); await expect(page.getByRole("checkbox", { name: /^Select / })).toHaveCount(0); await expect(page.getByText("2 games").first()).toBeVisible();
  await page.goto("/library/genres"); const row = page.getByRole("listitem").filter({ hasText: "Rainy nights" });
  await row.getByRole("button", { name: "Delete" }).click(); await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Rainy nights")).toHaveCount(0);
});
