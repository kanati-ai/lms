import { defineConfig, devices } from "@playwright/test";

// The accessibility check (tests-a11y/, docs/accessibility/wcag-2.2-aa.md): every page each kind of person reaches,
// in light and dark at a phone's and a desktop's width, checked with axe-core against WCAG 2.2 A and AA. The push
// check runs it on every version (the push check). It runs against the built site, on its own database
// (A11Y_DATABASE_URL), filled with the made-up sample the screenshots use.
const port = 3500;
export const a11yURL = `http://localhost:${port}`;
const database = process.env.A11Y_DATABASE_URL ?? "postgres://lms:lms@localhost:5432/lms_a11y";
// The sample is loaded through the screenshots' own loader, which reads this name.
process.env.DEMO_DATABASE_URL = database;

export default defineConfig({
  testDir: "./tests-a11y",
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 600_000,
  reporter: [["list"]],
  globalSetup: "./tests-a11y/global-setup.ts",
  use: { baseURL: a11yURL, ...devices["Desktop Chrome"], deviceScaleFactor: 1 },
  webServer: {
    command: process.env.E2E_SKIP_BUILD === "1" ? "node server.js" : "npm run build && node server.js",
    url: `${a11yURL}/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NODE_ENV: "test",
      PORT: String(port),
      BASE_URL: a11yURL,
      DATABASE_URL: database,
      BETTER_AUTH_SECRET: "screens-secret-that-is-long-enough-0123456789", // gitleaks:allow (test-only value)
      EMAIL_PROVIDER: "outbox",
      EMAIL_OUTBOX_FILE: "/tmp/os-lms-screens-outbox.jsonl",
      EMAIL_SCHEDULE_MINUTES: "0",
      SITE_NAME: "Northfield Academy",
      AI_TEST_BASE_URL: "http://127.0.0.1:9",
      STORAGE_PROVIDER: "disk",
      STORAGE_DIR: "/tmp/os-lms-a11y-storage",
      KANATI_ADDONS: "on",
    },
  },
});
