import { createHash, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

const ID = "11111111-1111-4111-8111-111111111111";
const picture = () => sharp(randomBytes(48 * 27 * 3), { raw: { width: 48, height: 27, channels: 3 } }).png().toBuffer();

test("tells strangers nothing", async ({ playwright, baseURL }) => {
  const stranger = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  for (const path of ["status", "games?q=a", "shots", `shots/${ID}`, "export", "push-key", `games/${ID}/context`, "companion/me"]) expect((await stranger.get(`/api/${path}`)).status(), path).toBe(401);
  for (const path of ["upload", "upload-art", "import", "pool", "companion/upload", "companion/check"]) expect((await stranger.post(`/api/${path}`, { data: "x", headers: { origin: baseURL! } })).status(), path).toBe(401);
  expect((await stranger.put("/api/draft", { data: {}, headers: { origin: baseURL! } })).status()).toBe(401);
  await stranger.dispose();
});

test("refuses to act for another website, or on a file that is not a picture", async ({ request, baseURL }) => {
  expect((await request.post("/api/upload?name=a.png", { data: await picture(), headers: { origin: "https://elsewhere.example" } })).status()).toBe(403);
  const fake = await request.post("/api/upload?name=a.png", { data: Buffer.from("<svg onload=alert(1)>"), headers: { origin: baseURL! } });
  expect(fake.status()).toBeGreaterThanOrEqual(400);
  expect(fake.status()).toBeLessThan(500);
  expect((await fake.json()).error).toBeTruthy();
  expect((await request.get(`/api/shots/${ID}`)).status()).toBe(404);
  expect((await request.get("/api/shots/..%2f..%2fetc%2fpasswd")).status()).toBe(404);
});

test("lets a paired PC add screenshots and nothing else, until it is removed", async ({ page, playwright, baseURL }) => {
  await page.goto("/settings/screenshots");
  await page.getByRole("button", { name: "Pair a PC" }).click();
  const code = (await page.getByTestId("pairing-code").innerText()).trim();
  const pc = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const name = `Test PC ${randomBytes(3).toString("hex")}`;
  const paired = await pc.post("/api/companion/pair", { data: { code, name } });
  expect(paired.status()).toBe(200);
  expect((await pc.post("/api/companion/pair", { data: { code, name } })).status(), "a code works once").toBe(400);
  const headers = { authorization: `Bearer ${(await paired.json()).token}` };
  const data = await picture(), hash = createHash("sha256").update(data).digest("hex");
  const send = () => pc.post(`/api/companion/upload?name=shot.png&sha256=${hash}`, { data, headers });
  expect((await (await send()).json()).duplicate).toBe(false);
  expect((await (await send()).json()).duplicate).toBe(true);
  expect((await pc.post(`/api/companion/upload?name=b.png&sha256=${"0".repeat(64)}`, { data, headers })).status(), "damaged on the way").toBe(422);
  expect(await (await pc.post("/api/companion/check", { data: { hashes: [hash, "0".repeat(64)] }, headers })).json()).toEqual({ known: [hash] });
  expect((await pc.get("/api/export", { headers })).status(), "cannot read the library").toBe(401);
  await page.reload();
  const row = page.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);
  expect((await pc.get("/api/companion/me", { headers })).status()).toBe(401);
  await pc.dispose();
});
