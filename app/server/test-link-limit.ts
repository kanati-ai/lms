/**
 * How many sign-in links one connection may follow a minute, the sign-in library's backstop (app/server/auth.ts).
 * Links carry a long random single-use token, which is the protection; this only stops one address hammering the
 * address that checks them. The library's count starts again only after a full minute with no requests at all.
 */
export const LINK_FOLLOWS = { window: 60, max: 600 } as const;

/** The name of the setting the browser tests' own site is started with (playwright.config.ts). */
export const TEST_LINK_LIMIT_SETTING = "KANATI_TEST_LINK_LIMIT";

const THIS_COMPUTER = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether the backstop is left off for the browser tests (decision 80). The tests follow well over 600 links in a
 * long run with never a minute's pause, all from one address, so the library would begin refusing them part-way.
 *
 * Only when all three hold: the setting is the exact word "off"; the server runs as a test (NODE_ENV=test, which
 * the browser tests' site sets and a live server never does); and the site's own address is this computer over
 * plain http. A live site has its own https address, so nothing set on its hosting can turn the backstop off. Only
 * the Node.js entry point reads the setting; the Cloudflare one never does.
 */
export function linkLimitOffForTests(env: {
  setting: string | undefined;
  nodeEnv: string | undefined;
  baseURL: string | undefined;
}): boolean {
  if (env.setting !== "off" || env.nodeEnv !== "test") return false;
  try {
    const url = new URL(env.baseURL ?? "");
    return url.protocol === "http:" && THIS_COMPUTER.has(url.hostname);
  } catch {
    return false;
  }
}
