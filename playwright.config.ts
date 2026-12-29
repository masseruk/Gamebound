import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/** Two servers: one starts empty and is taken through a year of use; the other holds the demonstration library. */
const chromium = "/opt/pw-browsers/chromium", launchOptions = existsSync(chromium) ? { executablePath: chromium } : {};
const server = (port: number, demo = "") => ({ command: `node scripts/e2e-server.mjs ${port} ${demo}`, url: `http://127.0.0.1:${port}/api/health`, timeout: 120_000, reuseExistingServer: !process.env.CI, gracefulShutdown: { signal: "SIGTERM" as const, timeout: 3000 } });
const journey = "http://127.0.0.1:3101", demo = "http://127.0.0.1:3102";
export default defineConfig({
  testDir: "tests/e2e", timeout: 45_000, retries: 0, fullyParallel: false, reporter: [["list"]], workers: 4,
  use: { launchOptions, actionTimeout: 8000, trace: "retain-on-failure", locale: "en-GB", timezoneId: "Europe/London" },
  projects: [
    { name: "journey", testMatch: "journey.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: journey } },
    { name: "sign-in", testMatch: "auth.setup.ts", use: { baseURL: demo } },
    { name: "desktop", testMatch: /pages|journal/, dependencies: ["sign-in"], use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: demo, storageState: "test-results/.auth.json" } },
    // Afterwards, because the paired PC leaves a picture in the inbox that the journal tests empty.
    { name: "api", testMatch: "api.spec.ts", dependencies: ["desktop"], use: { baseURL: demo, storageState: "test-results/.auth.json" } },
    { name: "phone", testMatch: /pages/, dependencies: ["sign-in"], use: { ...devices["Pixel 7"], baseURL: demo, storageState: "test-results/.auth.json" } },
  ],
  webServer: [server(3101), server(3102, "demo")],
});
