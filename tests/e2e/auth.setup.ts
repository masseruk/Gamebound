import { expect, test } from "@playwright/test";
test("sign in to the demonstration library", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/login/);
  await page.getByLabel("User name").fill("demo");
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("do not match")).toBeVisible();
  await page.getByLabel("Password").fill("demo-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await expect(page).toHaveURL("/");
  await page.context().storageState({ path: "test-results/.auth.json" });
});
