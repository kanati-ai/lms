import { defineConfig, devices } from "@playwright/test";

// Screenshots of the product with made-up sample data (tests-screens/), for kanati.ai and guides.
// They run against the site locally on their own database (DEMO_DATABASE_URL), never the test or live one.
const port = 3400;
export const screensURL = `http://localhost:${port}`;
export const screensOutbox = "/tmp/os-lms-screens-outbox.jsonl";

// The tests run against the built site, the code that is deployed. E2E_DEV=1 uses the development server instead,
// which starts sooner while working on one area; E2E_SKIP_BUILD=1 uses a build already made (the local checks
// builds once for all its groups).
const dev = process.env.E2E_DEV === "1";
const webCommand = dev
  ? "node --conditions development server.js"
  : process.env.E2E_SKIP_BUILD === "1"
    ? "node server.js"
    : "npm run build && node server.js";

export default defineConfig({
  testDir: "./tests-screens",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [["list"]],
  globalSetup: "./tests-screens/global-setup.ts",
  use: {
    baseURL: screensURL,
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  },
  webServer: {
    command: webCommand,
    url: `${screensURL}/health`,
    reuseExistingServer: false,
    timeout: dev ? 60_000 : 300_000,
    env: {
      NODE_ENV: dev ? "development" : "test",
      PORT: String(port),
      BASE_URL: screensURL,
      DATABASE_URL: process.env.DEMO_DATABASE_URL ?? "",
      BETTER_AUTH_SECRET: "screens-secret-that-is-long-enough-0123456789",
      EMAIL_PROVIDER: "outbox",
      EMAIL_OUTBOX_FILE: screensOutbox,
      EMAIL_SCHEDULE_MINUTES: "0",
      SITE_NAME: "Northfield Academy",
      AI_TEST_BASE_URL: "http://127.0.0.1:9",
      STORAGE_PROVIDER: "disk",
      STORAGE_DIR: "/tmp/os-lms-screens-storage",
      // Every guide has its pictures taken, those about add-ons and skins too (decision 64).
      KANATI_ADDONS: "on",
    },
  },
});
