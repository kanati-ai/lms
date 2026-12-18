import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { TEST_LIST_PUBLIC_KEY } from "./tests/fixtures/addon-list-test-key.ts";

// Browser tests run against the site locally, on a disposable database (TEST_DATABASE_URL),
// with emails written to an outbox file the tests read. Tests share state, so they run in order.
// E2E_PORT lets several copies of the project test at once (each also needs its own TEST_DATABASE_URL): the port,
// the outbox and the stored files are then each run's own.
const port = Number(process.env.E2E_PORT ?? 3200);
const own = port === 3200 ? "" : `-${port}`;
export const baseURL = `http://localhost:${port}`;
export const outboxFile = `/tmp/os-lms-e2e-outbox${own}.jsonl`;
export const storageDir = `/tmp/os-lms-e2e-storage${own}`;
/** The add-ons built into the site the browser tests run against: the tests' own examples. */
export const addonsDir = "tests/fixtures/addons";
/** Where the site under test sends install statistics: a stand-in on a port of its own. */
export const statisticsURL = `http://127.0.0.1:${port + 17}/site-report`;
/** Where the site under test sends feedback (decision 35): a stand-in on a port of its own. */
export const feedbackURL = `http://127.0.0.1:${port + 18}/feedback`;
/** Where the site under test reaches Stripe (decision 42): a stand-in on a port of its own. */
export const stripeURL = `http://127.0.0.1:${port + 19}`;
/** A stand-in OpenID Connect login service for single sign-on (decision 44), with its own DNS-over-HTTPS answers. */
export const ssoURL = `http://127.0.0.1:${port + 23}`;
/** Where the site under test reaches Cloudflare's and PlanetScale's APIs for Hosting costs (decision 62): a stand-in. */
export const hostingURL = `http://127.0.0.1:${port + 24}`;

// The tests run against the built site, the code that is deployed. E2E_DEV=1 uses the development server instead,
// which starts sooner while working on one area; E2E_SKIP_BUILD=1 uses a build already made (the local checks
// builds once for all its groups).
//
// The build is made as a live site's is, for production (test BD5). Built with the test server's own NODE_ENV=test,
// the pages carried React's development build, which runs every effect twice: a pop-up measured before its layer
// had opened was measured again and came right, so a fault that showed on every live site passed here (FJ1).
const dev = process.env.E2E_DEV === "1";
export const buildCommand = "NODE_ENV=production npm run build";
const webCommand = dev
  ? "node --conditions development server.js"
  : process.env.E2E_SKIP_BUILD === "1"
    ? "node server.js"
    : `${buildCommand} && node server.js`;

export default defineConfig({
  testDir: "./tests-e2e",
  fullyParallel: false,
  workers: 1,
  // A red result is never tried again in the hope of a green one: a test that passes only on a second go is at
  // fault and is put right (decision 0098).
  retries: 0,
  // Long enough that a busy machine does not stop a journey part-way: the journeys take seconds, and the old
  // suite's failures were nearly all whole tests stopped by the default 30 seconds (decision 0097).
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-results.json" }]],
  globalSetup: "./tests-e2e/global-setup.ts",
  use: { baseURL, ...devices["Desktop Chrome"], trace: "retain-on-failure" },
  webServer: {
    command: webCommand,
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: dev ? 60_000 : 300_000,
    env: {
      NODE_ENV: dev ? "development" : "test",
      PORT: String(port),
      BASE_URL: baseURL,
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      // GitHub's checks run the site on its own limited database account, read from a file as a host hands over a
      // changing password (LD7): made by `node scripts/db-account.ts create`. The tests themselves keep using
      // TEST_DATABASE_URL, the account that owns the tables, to set up and look.
      DATABASE_URL_FILE: process.env.E2E_SITE_DATABASE_URL_FILE ?? "",
      BETTER_AUTH_SECRET: "e2e-test-secret-that-is-long-enough-0123456789", // gitleaks:allow (test-only value)
      EMAIL_PROVIDER: "outbox",
      EMAIL_OUTBOX_FILE: outboxFile,
      // The site's own sending address; the outbox confirms any address on its domain, as Cloudflare's service does.
      EMAIL_FROM: "noreply@lms.example.test",
      // An address set up to send as well, as whoever runs the hosting would list it.
      EMAIL_SENDER_ADDRESSES: "training@lms.example.test",
      EMAIL_SCHEDULE_MINUTES: "0",
      SITE_NAME: "Kanati LMS Test",
      // A released-looking version, so the dashboard can say when a newer one exists (test plan BO2).
      APP_VERSION: `${JSON.parse(readFileSync("package.json", "utf8")).version}-dev+e2e`,
      // The AI connection check talks to a closed local port, never to a real provider.
      AI_TEST_BASE_URL: "http://127.0.0.1:9",
      STORAGE_PROVIDER: "disk",
      STORAGE_DIR: storageDir,
      // The tests' own example add-ons are built into the site under test. Each is
      // off until a test switches it on, so every other test meets the site as it is with no add-on in use. An
      // ordinary build reads the site's own `addons` folder, which the product keeps empty.
      KANATI_ADDONS_DIR: addonsDir,
      // The example pages the tests use are built in; a live build leaves them out (app/routes.ts, ASVS 14.2.2).
      KANATI_TEST_PAGES: "on",
      // A long run follows more sign-in links than the sign-in library's backstop allows without a minute's pause;
      // honoured only by a test server at a localhost address, never by a live site (decision 80).
      KANATI_TEST_LINK_LIMIT: process.env.KANATI_TEST_LINK_LIMIT === "on" ? "on" : "off",
      // The site serves a test list of published add-ons from its own storage and reads it from itself, signed with
      // the tests' own key. It never reads Kanati's list.
      ADDON_LIST_SERVE: "on",
      ADDON_LIST_URL: `${baseURL}/add-ons/list.json`,
      ADDON_LIST_KEY: TEST_LIST_PUBLIC_KEY,
      // Install statistics go to a stand-in the tests run themselves, never to Kanati.
      KANATI_STATISTICS_URL: statisticsURL,
      // Feedback goes to a stand-in too.
      KANATI_FEEDBACK_URL: feedbackURL,
      // Set to "hosted" for a run that shows what sites the hosted installer built see (BY5, BZ4).
      KANATI_INSTALLER: process.env.KANATI_INSTALLER ?? "",
      // On, as installed sites have it from 1.0.0-beta.4, so the smoke tests meet the site as people do and SM126
      // can walk an integration journey. KANATI_INTEGRATIONS=off starts it without the package.
      KANATI_INTEGRATIONS: process.env.KANATI_INTEGRATIONS ?? "on",
      // Add-ons and skins (decision 64) are on for the browser tests, as on Kanati's test site, so their tests meet
      // them; KANATI_ADDONS=off gives a site with them off.
      KANATI_ADDONS: process.env.KANATI_ADDONS ?? "on",
      // Review notes (decision 65) are off, as on every live site, so every other test meets the site without them;
      // KANATI_REVIEW_NOTES=on gives a site with them on.
      KANATI_REVIEW_NOTES: process.env.KANATI_REVIEW_NOTES ?? "",
      // Stripe's address for the site under test: a stand-in the purchase tests run themselves, never Stripe.
      STRIPE_TEST_BASE_URL: stripeURL,
      // Where the site under test looks up the DNS records that prove a domain for single sign-on: the stand-in
      // login service's own answers, never real DNS.
      SSO_TEST_DNS_URL: `${ssoURL}/dns-query`,
      // Where Hosting costs reads the hosting providers: a stand-in with recorded answers, never Cloudflare or
      // PlanetScale.
      HOSTING_TEST_BASE_URL: hostingURL,
    },
  },
});
