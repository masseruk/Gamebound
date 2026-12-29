import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/** One person's first months, from an empty server: set up, import, choose, change their mind, finish, and let the calendar turn. */
test.describe.configure({ mode: "serial" });
const clock = (iso: string) => writeFileSync(path.join(os.tmpdir(), "gamebound_e2e_3101", "clock"), iso);
let page: Page;
test.beforeAll(async ({ browser }) => { clock("2027-03-10T12:00:00Z"); page = await browser.newPage({ baseURL: "http://127.0.0.1:3101" }); });
test.afterAll(() => page.close());

const choose = async () => {
  await page.getByRole("button", { name: /^(Draw 5 games|Show all)/ }).click();
  const skip = page.getByRole("button", { name: "Skip the reveal" }); await expect(page.getByRole("button", { name: "Look closer" }).first()).toBeVisible(); if (await skip.isVisible()) await skip.click().catch(() => undefined);
  await page.getByRole("button", { name: "Look closer" }).first().click();
  const title = await page.locator("dialog[open] h2").innerText();
  await page.getByRole("button", { name: "Choose this game" }).click(); await expect(page.locator("#hero")).toHaveText(title);
  return title;
};
test("creates the only account", async () => {
  await page.goto("/"); await expect(page).toHaveURL(/setup/);
  await page.getByLabel("What should Gamebound call you?").fill("Ada"); await page.getByLabel("User name").fill("ada");
  await page.getByLabel(/^PasswordAt least/).first().fill("a long enough password"); await page.getByLabel("Password again").fill("a long enough password");
  await page.getByLabel(/Timezone/).selectOption("Europe/London"); await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("h1")).toHaveText("Where things are kept");
});
test("imports a library from a file and says what was played", async () => {
  await page.goto("/setup?step=4");
  const rows = ["Amber Coast", "Basalt Road", "Cinder Hall", "Driftwood", "Ember Lake", "Fathom Deep", "Glade Runner", "Harbour Lights", "Inkwell", "Juniper Hill", "Kestrel Point"].map((t) => `${t},PC`);
  await page.locator('input[type="file"]').setInputFiles({ name: "epic.csv", mimeType: "text/csv", buffer: Buffer.from(["Title,Platform", ...rows].join("\n")) });
  await page.getByRole("button", { name: "Import them" }).click();
  await expect(async () => { await page.goto("/setup?step=10"); await expect(page.getByText("11 games to confirm")).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 25_000 });
  await page.getByRole("button", { name: "Kestrel Point: played before" }).click(); await expect(page.getByText("10 games to confirm")).toBeVisible();
  await page.getByText("Select all 10 shown").click(); await page.getByRole("button", { name: "Never played", exact: true }).first().click();
  await expect(page.getByText("Nothing to confirm")).toBeVisible();
});
let first = "", second = "";
test("draws a shortlist that survives a reload, and chooses the first game", async () => {
  await page.goto("/setup?step=12"); await expect(page.locator("p", { hasText: "could be drawn" })).toContainText("10");
  await page.getByRole("button", { name: "Draw 5 games" }).click(); await expect(page.getByRole("button", { name: "Look closer" })).toHaveCount(5);
  const titles = await page.locator("main li h3").allInnerTexts(); await page.reload(); await expect(page.locator("main li h3").first()).toBeAttached(); expect(await page.locator("main li h3").allInnerTexts()).toEqual(titles); expect(titles).not.toContain("Kestrel Point");
  const skip = page.getByRole("button", { name: "Skip the reveal" }); if (await skip.isVisible()) await skip.click();
  await page.getByRole("button", { name: "Look closer" }).first().click(); await page.getByRole("button", { name: "Choose this game" }).click();
  await expect(page.locator("h1")).toHaveText("Your first Game of the Month"); first = titles[0];
  await page.getByRole("button", { name: "Go to Gamebound" }).click(); await expect(page.locator("#hero")).toHaveText(first);
});
test("uses the one free reroll", async () => {
  await page.getByRole("button", { name: "Change of heart" }).click(); await page.getByText("I have barely played it").click(); await page.getByRole("button", { name: "Use the free reroll" }).click(); await page.getByRole("button", { name: "Draw again" }).click(); await expect(page.locator("#hero")).toHaveText("Your shortlist is waiting");
  await page.goto("/month"); const skip = page.getByRole("button", { name: "Skip the reveal" }); await expect(page.getByRole("button", { name: "Look closer" }).first()).toBeVisible(); if (await skip.isVisible()) await skip.click();
  expect(await page.locator("main li h3").allInnerTexts()).not.toContain(first);
  await expect(page.getByRole("button", { name: "Draw a different shortlist" })).toHaveCount(0);
  await page.getByRole("button", { name: "Look closer" }).first().click(); second = await page.locator("dialog[open] h2").innerText(); await page.getByRole("button", { name: "Choose this game" }).click(); await expect(page.locator("#hero")).toHaveText(second);
});
test("abandons it for two coins and draws a replacement", async () => {
  await page.getByRole("button", { name: "Change of heart" }).click(); await page.getByRole("button", { name: "See what happens" }).first().click(); await page.getByLabel(/Reason/).selectOption("difficult"); await page.getByRole("button", { name: "Abandon and pay 2 coins" }).click();
  await expect(page.locator("#hero")).toHaveText("Draw a replacement"); await page.goto("/month"); await expect(page.locator("p", { hasText: "could be drawn" })).toContainText("9");
  const third = await choose(); expect(third).not.toBe(second);
  await page.getByRole("button", { name: "Change of heart" }).click(); await expect(page.getByText("so this is not possible yet")).toBeVisible(); await page.getByRole("button", { name: "Close" }).click();
});
test("records a session and finishes, earning one coin", async () => {
  clock("2027-03-10T20:00:00Z"); await page.goto("/month");
  await page.getByRole("button", { name: "Record a session" }).click(); await page.getByLabel("How long did you play?, hours").fill("2"); await page.getByRole("button", { name: "Save session" }).click(); await expect(page.getByText("2 h", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Mark as completed" }).first().click(); await page.locator("dialog[open]").getByRole("button", { name: "Mark as completed" }).click(); await expect(page.getByText("You earned 1 coin and now have 1.")).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click(); await expect(page.getByText(/Finished on 10 March/)).toBeVisible(); await expect(page.getByRole("button", { name: /Draw/ })).toHaveCount(0);
});
test("opens a new month at midnight in London, not UTC", async () => {
  clock("2027-03-31T22:59:00Z"); await page.goto("/month"); await expect(page.getByText(/Finished on 10 March/)).toBeVisible();
  clock("2027-03-31T23:01:00Z"); await page.goto("/month"); await expect(page.locator("#hero")).toHaveText("What will April be?");
  await choose();
});
test("closes an unfinished month and skips months nobody visited", async () => {
  clock("2027-07-02T09:00:00Z"); await page.goto("/calendar"); await expect(page.getByText("Unfinished").first()).toBeVisible(); await expect(page.locator('a[href="/month/2027-05"]')).toContainText("Skipped"); await expect(page.locator('a[href="/month/2027-03"]')).toContainText("Completed");
  await page.goto("/month/coins"); await expect(page.locator("tbody tr")).toHaveCount(3);
});
test("signs out, and keeps strangers out", async () => {
  await page.goto("/settings/profile"); await page.getByRole("button", { name: "Sign out", exact: true }).click(); await expect(page).toHaveURL(/login/);
  await page.goto("/journal"); await expect(page).toHaveURL(/login/); expect((await page.request.get("/api/export")).status()).toBe(401); await page.goto("/setup"); await expect(page).toHaveURL(/login/);
});
