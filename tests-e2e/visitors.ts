import { type ChildProcess, spawn } from "node:child_process";
import type { Browser } from "@playwright/test";
import { VISITOR_ACCOUNTS, type VisitorKind } from "../app/config/demo-visitors";
import { sql, testPool } from "./db";
import { expect } from "./ready";

/**
 * A copy of the built site started with DEMO_MODE=visitors on the test database, with the example set and its
 * made-up people loaded (test plan BS, BT). Each file that needs one starts its own, on its own port.
 */
export async function loadVisitorExamples() {
  // Loaded when the tests run rather than named for the type checks, which do not cover the site's own code here.
  const examples = "examples.server";
  const { loadExamples } = (await import(`../app/server/demo/${examples}.ts`)) as {
    loadExamples: (
      sql: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>,
      o: { keep: "staff"; visitors: boolean },
    ) => Promise<unknown>;
  };
  const pool = testPool();
  const client = await pool.connect();
  try {
    await loadExamples(async (q, p) => (await client.query(q, p)).rows, { keep: "staff", visitors: true });
  } finally {
    client.release();
    await pool.end();
  }
}

export async function startVisitorSite(port: number): Promise<ChildProcess> {
  const base = `http://localhost:${port}`;
  const dev = process.env.E2E_DEV === "1";
  const server = spawn("node", dev ? ["--conditions", "development", "server.js"] : ["server.js"], {
    env: {
      ...process.env,
      NODE_ENV: dev ? "development" : "test",
      PORT: String(port),
      BASE_URL: base,
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      BETTER_AUTH_SECRET: "e2e-visitors-secret-that-is-long-enough-0123456789", // gitleaks:allow (test-only value)
      EMAIL_PROVIDER: "outbox",
      EMAIL_OUTBOX_FILE: `/tmp/os-lms-e2e-visitors-outbox-${port}.jsonl`,
      STORAGE_PROVIDER: "disk",
      STORAGE_DIR: `/tmp/os-lms-e2e-visitors-storage-${port}`,
      SITE_NAME: "Kanati LMS Demo",
      DEMO_MODE: "visitors",
      // Add-ons and skins on, as for the other browser tests (playwright.config.ts, decision 64).
      KANATI_ADDONS: process.env.KANATI_ADDONS ?? "on",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return server;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  server.kill();
  throw new Error("The visitor demo's site did not start.");
}

/** The made-up people exist only on the visitor demo: the shared test database goes back to having none. */
export async function removeVisitors() {
  await sql(`delete from "user" where email = any($1)`, [
    Object.values(VISITOR_ACCOUNTS).map((a) => a.email),
  ]);
}

/** Where the visitor's browser keeps the tours seen (app/config/demo-tours.ts). */
export const SEEN = "oslms.demo.tours";

/**
 * A browser on the visitor demo, signed in as one of its made-up people with that person's button. The welcome tour
 * starts by itself on arrival; unless `welcome` is set it is marked seen first, so it stays out of the way.
 */
export async function visitAs(
  browser: Browser,
  base: string,
  kind: VisitorKind,
  options: {
    colorScheme?: "light" | "dark";
    width?: number;
    welcome?: boolean;
    reducedMotion?: "reduce" | "no-preference";
  } = {},
) {
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width: options.width ?? 1440, height: 900 },
    colorScheme: options.colorScheme,
    reducedMotion: options.reducedMotion,
  });
  if (!options.welcome)
    await context.addInitScript((key) => {
      try {
        if (!window.localStorage.getItem(key))
          window.localStorage.setItem(
            key,
            JSON.stringify(["welcome@admin", "welcome@manager", "welcome@creator", "welcome@learner"]),
          );
      } catch {
        // No storage: the welcome shows, as it would for such a visitor.
      }
    }, SEEN);
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: VISITOR_ACCOUNTS[kind].label }).click();
  await expect(page).toHaveURL(new RegExp(`${VISITOR_ACCOUNTS[kind].lands}(/|$)`));
  return { context, page };
}
