import { type Page as PlainPage, expect as plainExpect } from "@playwright/test";
import { decryptText } from "../app/server/crypto.server";
import { codeFor, fromBase32, stepAt } from "../app/server/totp";
import { sql as e2eSql } from "./db";

/** The site secret the browser tests' site runs with (playwright.config.ts), which encrypts each app's key. */
export const E2E_SECRET = "e2e-test-secret-that-is-long-enough-0123456789"; // gitleaks:allow (test-only value)

type Sql = <T = Record<string, unknown>>(query: string, params?: unknown[]) => Promise<T[]>;

/**
 * Passes the second sign-in check as a person would, when the page is on it: every user type with administration
 * rights always has it (ASVS 4.0.3 V4.3.1). The first time, the app is set up from the key on the page; after that
 * the code comes from the key kept for them, read as the site reads it. Codes already used in this 30-second step
 * are forgotten first, as each test signs in many times a minute. The pictures and guides (tests-screens) use it
 * with their own site's secret and database.
 */
export async function passCheck(page: PlainPage, address: string, secret = E2E_SECRET, sql: Sql = e2eSql) {
  await page.waitForURL((u) => !u.pathname.startsWith("/api/"));
  if (!new URL(page.url()).pathname.startsWith("/sign-in/check")) return;
  const setUp = page.getByRole("heading", { name: "Set up multi-factor authentication" });
  const enter = page.getByRole("heading", { name: "Enter your sign-in code" });
  await plainExpect(setUp.or(enter)).toBeVisible();
  const now = () => new Date();
  if (await setUp.isVisible()) {
    const key = ((await page.locator("code").first().textContent()) ?? "").replace(/\s/g, "");
    await page.getByRole("textbox", { name: "Code" }).fill(await codeFor(fromBase32(key), stepAt(now())));
    await page.getByRole("button", { name: "Check the code" }).click();
    await page.getByRole("link", { name: "I've kept them, continue" }).click();
  } else {
    const [row] = await sql<{ secret: string }>(
      `select c.secret from sign_in_checks c join "user" u on u.id = c.user_id where u.email = $1`,
      [address],
    );
    const key = row ? await decryptText(secret, row.secret, "sign-in-check") : null;
    if (!key) throw new Error(`No authenticator app kept for ${address}`);
    await sql(
      `update sign_in_checks set last_step = null where user_id = (select id from "user" where email = $1)`,
      [address],
    );
    await page.getByRole("textbox", { name: "Code" }).fill(await codeFor(fromBase32(key), stepAt(now())));
    await page.getByRole("button", { name: "Sign in" }).click();
  }
  await plainExpect(page).not.toHaveURL(/\/sign-in\/check/);
}
