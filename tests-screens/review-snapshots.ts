/**
 * The Design Review's live screens (in the design review folder, DESIGN_REVIEW_DIR, kept outside this repository): static copies of the real product, screen by screen,
 * filled with the made-up review data (review-data.ts), so a reviewer can leave notes on what is actually built.
 *
 * To refresh them after more changes, from the repository folder:
 *
 *   npm run review:screens
 *
 * It takes a clean copy of the last commit (so work in progress in the folder is left out), runs it on its own
 * port (3340) against its own local database (lms_review on this computer's Postgres, made if missing, emptied and
 * filled with made-up data), signs in as an administrator, a group manager and a learner, and saves each screen as
 * it is after loading: its page, the site's styles and pictures, with the site's scripts taken out. Links between
 * captured screens lead to each other; the appearance switch and the menu button still work.
 *
 * It also lists the screens at the top of the review's page list (index.html in that folder) and sets its cache
 * stamp, so publishing the review is all that is left.
 *
 * REVIEW_DATABASE_URL overrides the database (it must be on this computer). REVIEW_KEEP=1 leaves the site running at
 * http://localhost:3340 afterwards, for a look.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Browser, type BrowserContext, chromium, type Page } from "@playwright/test";
import pg from "pg";

const ROOT = resolve(import.meta.dirname, "..");
const PORT = 3340;
const BASE = `http://localhost:${PORT}`;
const DB_URL = process.env.REVIEW_DATABASE_URL ?? "postgres://lms:lms@localhost:5432/lms_review";
const SRC = join(tmpdir(), "os-lms-review-src");
const OUTBOX = join(tmpdir(), "os-lms-review-outbox.jsonl");
const STORAGE = join(tmpdir(), "os-lms-review-storage");
/** The design review's folder, kept outside this repository (it holds working mock-ups, not the product). */
const REVIEW = process.env.DESIGN_REVIEW_DIR ? resolve(process.env.DESIGN_REVIEW_DIR) : "";
export const LIVE = join(REVIEW, "live");

// ---- The site, from a clean copy of the last commit ----

function cleanCopy() {
  rmSync(SRC, { recursive: true, force: true });
  mkdirSync(SRC, { recursive: true });
  execFileSync("sh", ["-c", `git archive HEAD | tar -x -C "${SRC}"`], { cwd: ROOT });
  symlinkSync(join(ROOT, "node_modules"), join(SRC, "node_modules"));
}

async function database() {
  const url = new URL(DB_URL);
  if (!["localhost", "127.0.0.1", "::1"].includes(url.hostname))
    throw new Error("The review data goes only into a database on this computer.");
  const name = url.pathname.slice(1);
  const probe = new pg.Client({ connectionString: DB_URL });
  try {
    await probe.connect();
    await probe.end();
  } catch (e) {
    if ((e as { code?: string }).code !== "3D000") throw e;
    // Missing: made by this computer's Postgres owner, belonging to the review's own role.
    execFileSync("createdb", ["-h", url.hostname, "-p", url.port || "5432", "-O", url.username, name]);
  }
  execFileSync("node", ["scripts/migrate.ts"], { cwd: SRC, env: { ...process.env, DATABASE_URL: DB_URL } });
  process.env.DEMO_DATABASE_URL = DB_URL;
  const { seedReview } = await import("./review-data");
  return seedReview();
}

function startSite(): Promise<ChildProcess> {
  writeFileSync(OUTBOX, "");
  rmSync(STORAGE, { recursive: true, force: true });
  const site = spawn("node", ["--conditions", "development", "server.js"], {
    cwd: SRC,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: "development",
      PORT: String(PORT),
      BASE_URL: BASE,
      DATABASE_URL: DB_URL,
      BETTER_AUTH_SECRET: "review-secret-that-is-long-enough-0123456789",
      EMAIL_PROVIDER: "outbox",
      EMAIL_OUTBOX_FILE: OUTBOX,
      EMAIL_SCHEDULE_MINUTES: "0",
      SITE_NAME: "Northfield Academy",
      AI_TEST_BASE_URL: "http://127.0.0.1:9",
      STORAGE_PROVIDER: "disk",
      STORAGE_DIR: STORAGE,
    },
  });
  site.stderr?.on("data", (d) => process.env.REVIEW_VERBOSE && process.stderr.write(d));
  site.stdout?.on("data", (d) => process.env.REVIEW_VERBOSE && process.stdout.write(d));
  return new Promise((ok, fail) => {
    const started = Date.now();
    const poll = async () => {
      try {
        if ((await fetch(`${BASE}/health`)).ok) return ok(site);
      } catch {
        // Not up yet.
      }
      if (Date.now() - started > 90_000) return fail(new Error("The site did not start."));
      setTimeout(poll, 500);
    };
    poll();
  });
}

// ---- Signing in, as a person does: by the emailed link ----

function lastLink(address: string) {
  const mails = readFileSync(OUTBOX, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; text: string; html: string; subject: string })
    .filter((m) => m.to === address);
  return mails.at(-1)?.text.match(/https?:\/\/\S+\/api\/auth\/magic-link\/verify\S+/)?.[0];
}

export function lastMail(address: string) {
  return readFileSync(OUTBOX, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; text: string; html: string; subject: string })
    .filter((m) => m.to === address)
    .at(-1);
}

async function signIn(browser: Browser, address: string, options: Parameters<Browser["newContext"]>[0] = {}) {
  const { sql } = await import("./db");
  await sql("delete from request_limits; delete from rate_limit");
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 1440, height: 900 },
    ...options,
  });
  const page = await context.newPage();
  // The first pages after the site starts can reload once while it prepares its scripts: tried again if so.
  for (let tries = 1; ; tries++) {
    try {
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Email address").fill(address);
      await page.getByRole("button", { name: "Email me a sign-in link" }).click();
      await page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 10_000 });
      break;
    } catch (e) {
      if (tries === 3) throw e;
    }
  }
  let link: string | undefined;
  for (let i = 0; i < 40 && !link; i++) {
    link = lastLink(address);
    if (!link) await page.waitForTimeout(250);
  }
  if (!link) throw new Error(`No sign-in email for ${address}.`);
  await page.goto(link);
  await page.waitForURL((u) => !u.pathname.startsWith("/api/"));
  // Staff always pass multi-factor authentication (ASVS 4.0.3 V4.3.1): done here as a person would.
  const { passCheck } = await import("../tests-e2e/check");
  await passCheck(page, address, "review-secret-that-is-long-enough-0123456789", sql);
  return { context, page };
}

// ---- Capturing a screen as a static page ----

type Shot = {
  /** The file, without "live-" and ".html". */
  file: string;
  /** Its name in the review's page list, after "Live: ". */
  name: string;
  who: Who;
  /** Where to go; left out when `prep` takes the page there. */
  url?: string | (() => string);
  /** Anything to do once there: open a drawer, answer a question. */
  prep?: (page: Page) => Promise<void>;
  /** What, in the real product, opens on click but is not open in this copy. */
  note?: string;
  /** Buttons that lead to another captured screen in this copy, by selector. */
  go?: { selector: string; to: string }[];
  /** Other screens are not linked here (a second state of a screen linked elsewhere). */
  linked?: false;
  /** Waited for before capturing. */
  ready?: string;
};
type Who = "admin" | "manager" | "learner" | "visitor" | "newcomer" | "returning" | "drawer";

type Captured = { shot: Shot; html: string; at: string };

async function cssFile(
  context: BrowserContext,
  sheets: { href?: string; text?: string; media: string }[],
  base: string,
) {
  const parts: string[] = [];
  for (const s of sheets) {
    let text = s.text ?? "";
    let from = base;
    if (s.href) {
      from = s.href;
      const r = await context.request.get(s.href);
      text = r.ok() ? await r.text() : "";
    }
    const rewritten = await replaceAsync(
      text,
      /url\(\s*(['"]?)([^'")]+)\1\s*\)/g,
      async (_m, _q, u: string) => {
        if (u.startsWith("data:") || u.startsWith("#")) return `url("${u}")`;
        return `url("${await asset(context, new URL(u, from).href)}")`;
      },
    );
    parts.push(s.media ? `@media ${s.media} {\n${rewritten}\n}` : rewritten);
  }
  const css = parts.join("\n");
  if (!css.trim()) return "";
  const name = `style-${createHash("sha1").update(css).digest("hex").slice(0, 10)}.css`;
  if (!existsSync(join(LIVE, name))) writeFileSync(join(LIVE, name), css);
  return name;
}

async function replaceAsync(s: string, re: RegExp, fn: (...m: string[]) => Promise<string>) {
  const jobs: Promise<string>[] = [];
  s.replace(re, (...m) => {
    jobs.push(fn(...(m as string[])));
    return "";
  });
  const done = await Promise.all(jobs);
  let i = 0;
  return s.replace(re, () => done[i++] as string);
}

const EXT: Record<string, string> = {
  "image/svg+xml": "svg",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "font/woff2": "woff2",
  "font/woff": "woff",
};
const assets = new Map<string, string>();

/** A picture or font the page uses, saved once into live/assets/ by what is in it. */
async function asset(context: BrowserContext, url: string) {
  const known = assets.get(url);
  if (known) return known;
  const r = await context.request.get(url);
  if (!r.ok()) {
    assets.set(url, "");
    return "";
  }
  const body = await r.body();
  const type = (r.headers()["content-type"] ?? "").split(";")[0]?.trim() ?? "";
  const ext = EXT[type] ?? url.split("?")[0]?.split(".").pop()?.slice(0, 5) ?? "bin";
  const name = `assets/${createHash("sha1").update(body).digest("hex").slice(0, 12)}.${ext}`;
  mkdirSync(join(LIVE, "assets"), { recursive: true });
  writeFileSync(join(LIVE, name), body);
  assets.set(url, name);
  return name;
}

/** The page as it is now: its markup with form state written in, styles gathered, pictures and links marked. */
async function capture(page: Page, shot: Shot): Promise<Captured> {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (shot.ready) await page.locator(shot.ready).first().waitFor();
  await page.waitForTimeout(400);
  // The function below runs in the page; the helper the TypeScript loader adds to named functions goes with it.
  await page.evaluate("globalThis.__name ??= (f) => f");
  // Parts of some pages are drawn for light or dark by the site's scripts (the branding previews): their styles are
  // kept for both, and the copy switches between them.
  const theme = await page.evaluate(() => {
    const was = document.documentElement.dataset.theme ?? "light";
    const styles = new Map<Element, string | null>();
    for (const el of document.querySelectorAll("body [style]")) styles.set(el, el.getAttribute("style"));
    (window as unknown as { liveStyles: typeof styles }).liveStyles = styles;
    document.documentElement.dataset.theme = was === "dark" ? "light" : "dark";
    return was;
  });
  await page.waitForTimeout(300);
  await page.evaluate((was) => {
    const styles = (window as unknown as { liveStyles: Map<Element, string | null> }).liveStyles;
    for (const el of document.querySelectorAll("body [style]")) {
      const now = el.getAttribute("style");
      const before = styles.get(el);
      if (before === undefined || before === now) continue;
      el.setAttribute(`data-live-${was}-style`, before ?? "");
      el.setAttribute(`data-live-${was === "dark" ? "light" : "dark"}-style`, now ?? "");
    }
    document.documentElement.dataset.theme = was;
  }, theme);
  await page.waitForTimeout(300);
  const got = await page.evaluate(
    ({ go }) => {
      for (const el of document.querySelectorAll("input")) {
        if (el.type === "checkbox" || el.type === "radio") el.toggleAttribute("checked", el.checked);
        else if (el.type !== "file" && el.type !== "password") el.setAttribute("value", el.value);
      }
      for (const el of document.querySelectorAll("textarea")) el.textContent = el.value;
      for (const el of document.querySelectorAll("select"))
        for (const o of el.options) o.toggleAttribute("selected", o.selected);
      for (const d of document.querySelectorAll("dialog[open]"))
        d.setAttribute("data-live-modal", d.matches(":modal") ? "1" : "0");
      for (const c of document.querySelectorAll("canvas")) {
        try {
          const img = document.createElement("img");
          img.src = c.toDataURL();
          img.className = c.className;
          img.setAttribute(
            "style",
            `${c.getAttribute("style") ?? ""};width:${c.clientWidth}px;height:${c.clientHeight}px`,
          );
          img.alt = c.getAttribute("aria-label") ?? "";
          c.replaceWith(img);
        } catch {
          // A canvas that cannot be read stays as it is, empty.
        }
      }
      for (const g of go)
        for (const el of document.querySelectorAll(g.selector)) el.setAttribute("data-live-go", g.to);
      const sheets: { href?: string; text?: string; media: string }[] = [];
      for (const el of document.querySelectorAll("style, link[rel~='stylesheet']")) {
        if (el.closest("svg")) continue;
        const media = el.getAttribute("media") ?? "";
        sheets.push(
          el.tagName === "STYLE"
            ? { text: el.textContent ?? "", media }
            : { href: (el as HTMLLinkElement).href, media },
        );
      }
      const root = document.documentElement.cloneNode(true) as HTMLElement;
      for (const el of root.querySelectorAll("style, link")) if (!el.closest("svg")) el.remove();
      // Only the script that sets light or dark and the menu before the page is drawn stays.
      for (const el of root.querySelectorAll("script"))
        if (el.src || !(el.textContent ?? "").includes("oslms.theme")) el.remove();
      root.removeAttribute("data-hydrated");
      root.removeAttribute("data-theme");
      root.removeAttribute("data-k-menu");
      root.removeAttribute("data-k-keys");
      const abs = (u: string) => new URL(u, location.href).href;
      const plain = (u: string | null) => !u || /^(data:|blob:|#|javascript:|mailto:|tel:)/.test(u);
      const mark = (u: string) =>
        plain(u) ? u : `__LIVE_ASSET__${encodeURIComponent(abs(u)).replace(/_/g, "%5F")}__`;
      for (const el of root.querySelectorAll("[src]")) {
        if (el.tagName === "IFRAME") {
          el.removeAttribute("src");
          el.setAttribute(
            "srcdoc",
            "<p style='font:14px system-ui;color:#888;padding:16px'>In the product this shows the file itself.</p>",
          );
        } else el.setAttribute("src", mark(el.getAttribute("src") ?? ""));
      }
      for (const el of root.querySelectorAll("[srcset]"))
        el.setAttribute(
          "srcset",
          (el.getAttribute("srcset") ?? "")
            .split(",")
            .map((part) => {
              const [u, ...rest] = part.trim().split(/\s+/);
              return [mark(u ?? ""), ...rest].join(" ");
            })
            .join(", "),
        );
      for (const el of root.querySelectorAll("[poster]"))
        el.setAttribute("poster", mark(el.getAttribute("poster") ?? ""));
      for (const el of root.querySelectorAll("image, use")) {
        for (const at of ["href", "xlink:href"]) {
          const v = el.getAttribute(at);
          if (v && !v.startsWith("#")) el.setAttribute(at, mark(v));
        }
      }
      for (const el of root.querySelectorAll("[style*='url(']"))
        el.setAttribute(
          "style",
          (el.getAttribute("style") ?? "").replace(
            /url\(\s*(['"]?)([^'")]+)\1\s*\)/g,
            (_m, _q, u) => `url("${mark(u)}")`,
          ),
        );
      for (const a of root.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href") ?? "";
        if (plain(href)) continue;
        const url = new URL(href, location.href);
        if (url.origin !== location.origin) continue;
        a.setAttribute("data-live-href", url.pathname + url.search);
        a.setAttribute(
          "href",
          `__LIVE_LINK__${encodeURIComponent(url.pathname + url.search).replace(/_/g, "%5F")}__${url.hash}`,
        );
      }
      for (const f of root.querySelectorAll("form")) f.removeAttribute("action");
      return { html: root.outerHTML, sheets, base: location.href };
    },
    { go: shot.go ?? [] },
  );
  const context = page.context();
  const css = await cssFile(context, got.sheets, got.base);
  let html = await replaceAsync(got.html, /__LIVE_ASSET__([^_]+)__/g, async (_m, u) =>
    asset(context, decodeURIComponent(u as string)),
  );
  const note = [
    "A copy of the real product, as it was on the day it was captured, with made-up data. Buttons and forms do nothing here; links lead to the other live screens.",
    shot.note ? `In the product: ${shot.note}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const foot = `<p class="live-note" data-live-note="" style="margin:28px 16px 12px;font:12px/1.45 system-ui,sans-serif;opacity:.62;max-width:720px">${escapeHtml(note)}</p>`;
  if (css) html = html.replace(/<head>/, `<head><link rel="stylesheet" href="${css}">`);
  html = html.includes('id="content"')
    ? html.replace(
        /(<main\b[^>]*id="content"[^>]*>)([\s\S]*?)(<\/main>)/,
        (_m, a, b, c) => `${a}${b}${foot}${c}`,
      )
    : html;
  if (!html.includes("data-live-note")) html = html.replace(/<\/body>/, `${foot}</body>`);
  html = html.replace(
    /<\/body>/,
    `<script src="live.js"></script><script src="../review-frame.js" data-page="live-${shot.file}.html"></script></body>`,
  );
  const u = new URL(page.url());
  return { shot, html: `<!doctype html>\n${html}`, at: u.pathname + u.search };
}

function escapeHtml(s: string) {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );
}

/** Links between captured screens lead to each other; any other link goes nowhere. */
function linkUp(all: Captured[]) {
  const map = new Map<string, string>();
  for (const c of all) {
    if (c.shot.linked === false) continue;
    const file = `live-${c.shot.file}.html`;
    if (!map.has(c.at)) map.set(c.at, file);
    const asked = typeof c.shot.url === "function" ? c.shot.url() : c.shot.url;
    if (asked && !map.has(asked)) map.set(asked, file);
  }
  for (const c of all) {
    const html = c.html
      .replace(/__LIVE_LINK__([^_]+)__/g, (_m, u) => {
        const at = decodeURIComponent(u as string);
        return map.get(at) ?? map.get(at.replace(/\?.*$/, "")) ?? "#";
      })
      // The site ran at a local address; the copies show the address an academy's site would have.
      .replaceAll(BASE, "https://learn.northfield.example")
      .replaceAll(BASE.replace("http://", ""), "learn.northfield.example");
    writeFileSync(join(LIVE, `live-${c.shot.file}.html`), html);
  }
}

/** The small script each copy runs: light, dark or match this device; the menu button; dialogs as they were. */
const LIVE_JS = `/* Runs in each live screen of the Design Review: only the appearance switch, the menu button, dialogs that were open,
   and buttons that lead to another captured screen. Everything else is a still copy of the product. */
(function () {
  var d = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)');
  function saved() { try { var t = localStorage.getItem('oslms.theme'); return t === 'light' || t === 'dark' ? t : 'device'; } catch (e) { return 'device'; } }
  function key(b) { var k = b.getAttribute('aria-label'); return k === 'Light mode' ? 'light' : k === 'Dark mode' ? 'dark' : 'device'; }
  function apply() {
    var t = saved();
    d.dataset.theme = t === 'device' ? (mq.matches ? 'dark' : 'light') : t;
    document.querySelectorAll('.k-theme button').forEach(function (b) { b.setAttribute('aria-pressed', String(key(b) === t)); });
    document.querySelectorAll('[data-live-dark-style]').forEach(function (el) { el.setAttribute('style', el.getAttribute('data-live-' + d.dataset.theme + '-style') || ''); });
  }
  mq.addEventListener('change', apply);
  addEventListener('storage', apply);
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target : e.target.parentElement;
    var b = el.closest('.k-theme button');
    if (b) { try { var k = key(b); if (k === 'device') localStorage.removeItem('oslms.theme'); else localStorage.setItem('oslms.theme', k); } catch (err) {} apply(); return; }
    var t = el.closest('.k-tgl');
    if (t) { var close = d.dataset.kMenu !== 'closed'; d.dataset.kMenu = close ? 'closed' : 'open'; t.setAttribute('aria-expanded', String(!close)); return; }
    if (el.closest('.k-scrim')) { d.dataset.kMenu = 'closed'; return; }
    var g = el.closest('[data-live-go]');
    if (g) { e.preventDefault(); var v = new URLSearchParams(location.search).get('v'); location.href = g.getAttribute('data-live-go') + (v ? '?v=' + v : ''); return; }
    var a = el.closest('a[href="#"]');
    if (a) e.preventDefault();
  });
  function start() {
    apply();
    document.querySelectorAll('dialog[data-live-modal="1"]').forEach(function (dl) { try { dl.removeAttribute('open'); dl.showModal(); } catch (err) {} });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
`;

// ---- The screens, in the order they appear in the review ----

type Ids = Awaited<ReturnType<typeof database>> & Record<string, string>;

const setMode = async (page: Page, mode: "Manual" | "With Claude") => {
  const button = page
    .getByRole("group", { name: "Work with" })
    .getByRole("button", { name: mode === "Manual" ? /^Yourself/ : /^Claude/ });
  for (let i = 0; i < 20; i++) {
    if ((await button.getAttribute("aria-pressed")) === "true") return;
    await button.click({ timeout: 2000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
  throw new Error(`Could not switch the builder to ${mode}.`);
};

const STAGES = [
  ["brief", "1 Brief"],
  ["outline", "2 Outline"],
  ["content", "3 Content"],
  ["test", "4 Test"],
  ["look", "5 Look"],
  ["review", "6 Review"],
  ["publish", "7 Publish"],
] as const;

/** A short made-up document for the course's Sources, as a PDF. */
async function sourcePdf(title: string, lines: string[]) {
  const { PDFDocument, rgb, StandardFonts } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText(title, { x: 56, y: 770, size: 18, font: bold, color: rgb(0.12, 0.37, 0.29) });
  lines.forEach((line, i) => {
    page.drawText(line, { x: 56, y: 730 - i * 18, size: 11, font });
  });
  return Buffer.from(await pdf.save());
}

function screens(id: Ids): Shot[] {
  const b = `/admin/courses/${id.buildingId}`;
  const L = `/learn/${id.laddersId}`;
  const g = id.operations;
  const builder: Shot[] = [
    { file: "builder-start", name: "Course builder: start", who: "admin", url: "/admin/courses/new" },
    {
      file: "builder-sources",
      name: "Course builder: Sources",
      who: "admin",
      url: `${b}/sources`,
      prep: async (page) => {
        if ((await page.getByRole("list", { name: "Sources" }).locator("li").count()) > 0) return;
        await page.getByLabel("Files").setInputFiles([
          {
            name: "Work at height policy.pdf",
            mimeType: "application/pdf",
            buffer: await sourcePdf("Northfield Academy: work at height policy", [
              "1. Avoid. Do the job from the ground wherever you can: long-handled tools, extension poles.",
              "2. Choose. Stepladders for short jobs of up to 30 minutes with three points of contact.",
              "3. Check. Before every use: feet, stiles, rungs or treads, and locking bars.",
              "4. Report. Take faulty equipment out of use, label it, and tell your team leader.",
            ]),
          },
          {
            name: "Ladder inspection checklist.pdf",
            mimeType: "application/pdf",
            buffer: await sourcePdf("Ladder and stepladder: pre-use check", [
              "Feet: present, not worn or split. Stiles: not bent, cracked or split.",
              "Rungs and treads: not bent, missing or loose. Locking bars: work and lock fully.",
            ]),
          },
        ]);
        await page.getByRole("button", { name: "Upload", exact: true }).click();
        await page.getByRole("list", { name: "Sources" }).locator("li").nth(1).waitFor();
      },
    },
  ];
  for (const [stage, label] of STAGES) {
    const url = `${b}?stage=${stage}${stage === "content" ? "&item=page-why" : ""}`;
    builder.push({
      file: `builder-${stage}`,
      name: `Course builder ${label}, by hand`,
      who: "admin",
      url,
      prep: (page) => setMode(page, "Manual"),
    });
    builder.push({
      file: `builder-${stage}-claude`,
      name: `Course builder ${label}, with Claude`,
      who: "admin",
      url,
      linked: false,
      prep: (page) => setMode(page, "With Claude"),
      note: "the hand-over button opens the sheet for Claude (its own live screen).",
      go: [{ selector: "button[aria-haspopup='dialog'].b-wide", to: "live-builder-handover.html" }],
    });
  }
  builder.push(
    {
      file: "builder-handover",
      name: "Course builder: the hand-over sheet open",
      who: "admin",
      url: `${b}?stage=content&item=page-why`,
      linked: false,
      prep: async (page) => {
        await setMode(page, "With Claude");
        await page.getByRole("button", { name: /^(Hand over to Claude|Show the request again)/ }).click();
        await page.locator("dialog.b-sheet[open]").waitFor();
      },
      go: [
        {
          selector: "dialog.b-sheet .b-sheeth button, dialog.b-sheet button.k-btn",
          to: "live-builder-content-claude.html",
        },
      ],
    },
    {
      file: "builder-drafts",
      name: "Course builder: drafts from Claude waiting",
      who: "admin",
      url: `${b}/drafts`,
    },
    { file: "builder-build", name: "Course builder: Build with Claude", who: "admin", url: `${b}/build` },
    {
      file: "builder-preview",
      name: "Course builder: Preview",
      who: "admin",
      url: `/learn/${id.buildingId}/about?preview=draft`,
    },
  );

  return [
    // ---- The administrator ----
    { file: "dashboard", name: "Dashboard", who: "admin", url: "/admin" },
    { file: "people", name: "People", who: "admin", url: "/admin/people" },
    { file: "person", name: "A person: Overview", who: "admin", url: `/admin/people/${id.amira}` },
    ...(
      [
        ["performance", "Performance"],
        ["activity", "Activity"],
        ["emails", "Emails"],
        ["record", "Notes and record"],
      ] as const
    ).map(
      ([tab, label]): Shot => ({
        file: `person-${tab}`,
        name: `A person: ${label}`,
        who: "admin",
        url: `/admin/people/${id.amira}?tab=${tab}`,
      }),
    ),
    {
      file: "person-attempt",
      name: "A person: an exam attempt",
      who: "admin",
      url: `/admin/people/${id.amira}/attempts/${id.attempt}`,
    },
    {
      file: "people-import",
      name: "People: import from a spreadsheet",
      who: "admin",
      url: "/admin/people/import",
    },
    { file: "groups", name: "Groups", who: "admin", url: "/admin/groups" },
    { file: "group", name: "A group", who: "admin", url: `/admin/groups/${g}` },
    { file: "progress-resets", name: "Progress resets", who: "admin", url: "/admin/progress-resets" },
    { file: "courses", name: "Courses", who: "admin", url: "/admin/courses" },
    {
      file: "courses-templates",
      name: "Courses: templates",
      who: "admin",
      url: "/admin/courses?tab=templates",
    },
    {
      file: "course-learners",
      name: "A course's learners",
      who: "admin",
      url: `/admin/courses/${id.fire}/learners`,
    },
    ...builder,
    { file: "categories", name: "Categories and tags", who: "admin", url: "/admin/categories" },
    { file: "reviews", name: "Reviews", who: "admin", url: "/admin/reviews" },
    {
      file: "course-review",
      name: "A course in review",
      who: "admin",
      url: `/admin/courses/${id.leading}/review`,
    },
    { file: "reports", name: "Reports", who: "admin", url: "/admin/reports" },
    {
      file: "report-learners",
      name: "Report: Learners",
      who: "admin",
      url: "/admin/reports?report=learners",
    },
    { file: "report-exams", name: "Report: Exam results", who: "admin", url: "/admin/reports?report=exams" },
    {
      file: "report-topics",
      name: "Report: Results by topic",
      who: "admin",
      url: "/admin/reports?report=topics",
    },
    {
      file: "report-integrity",
      name: "Report: Exam integrity",
      who: "admin",
      url: "/admin/reports/integrity",
    },
    { file: "learning-records", name: "Learning records", who: "admin", url: "/admin/learning-records" },
    { file: "help-requests", name: "Help requests", who: "admin", url: "/admin/help-requests" },
    {
      file: "help-request",
      name: "A help request",
      who: "admin",
      url: `/admin/help-requests/${id.helpRequest}`,
    },
    { file: "notifications", name: "Notifications", who: "admin", url: "/admin/notifications" },
    {
      file: "email-log",
      name: "Notifications: email log",
      who: "admin",
      url: "/admin/notifications?tab=log",
    },
    { file: "email", name: "Notifications: one email", who: "admin", url: "/admin/notifications/overdue" },
    { file: "settings", name: "Settings: Site and branding", who: "admin", url: "/admin/settings" },
    { file: "sign-in-settings", name: "Settings: Sign-in and sessions", who: "admin", url: "/admin/sign-in" },
    { file: "terms-settings", name: "Settings: Terms and privacy", who: "admin", url: "/admin/terms" },
    { file: "labels", name: "Settings: Labels", who: "admin", url: "/admin/labels" },
    { file: "retention", name: "Settings: Data retention", who: "admin", url: "/admin/retention" },
    { file: "ai", name: "Settings: AI", who: "admin", url: "/admin/ai" },
    { file: "claude", name: "Settings: Connect Claude", who: "admin", url: "/admin/claude" },
    { file: "claude-check", name: "Settings: Check before saving", who: "admin", url: id.checkPath },
    { file: "help-settings", name: "Settings: Help", who: "admin", url: "/admin/help" },
    { file: "add-ons", name: "Settings: Add-ons", who: "admin", url: "/admin/add-ons" },
    { file: "skins", name: "Settings: Skins", who: "admin", url: "/admin/add-ons/skins" },
    { file: "feedback", name: "Send feedback to Kanati", who: "admin", url: "/admin/feedback" },
    {
      file: "xapi-connections",
      name: "Settings: Learning record connections",
      who: "admin",
      url: "/admin/xapi-connections",
    },
    {
      file: "people-settings",
      name: "Settings: People settings",
      who: "admin",
      url: "/admin/people/settings",
    },
    { file: "profile-fields", name: "Settings: Profile fields", who: "admin", url: "/admin/profile-fields" },
    { file: "group-settings", name: "Settings: Group settings", who: "admin", url: "/admin/groups/settings" },
    {
      file: "package-rules",
      name: "Courses: Package check rules",
      who: "admin",
      url: "/admin/courses/package-rules",
    },
    { file: "banks", name: "Question banks", who: "admin", url: "/admin/courses/banks" },
    { file: "bank", name: "A question bank", who: "admin", url: `/admin/courses/banks/${id.fireBank}` },
    {
      file: "question",
      name: "A question",
      who: "admin",
      url: `/admin/courses/banks/${id.laddersBank}/questions/${id.question}`,
    },
    { file: "history", name: "Change history", who: "admin", url: "/admin/history" },
    { file: "audit", name: "Audit log", who: "admin", url: "/admin/audit" },

    // ---- The group manager ----
    { file: "manage", name: "Group manager: your groups", who: "manager", url: "/manage" },
    { file: "manage-group", name: "Group manager: a group", who: "manager", url: `/manage/${g}` },
    {
      file: "manage-person",
      name: "Group manager: a person",
      who: "manager",
      url: `/manage/${g}/people/${id.amira}`,
    },
    {
      file: "manage-progress",
      name: "Group manager: progress",
      who: "manager",
      url: `/manage/${g}/progress`,
    },
    { file: "manage-reports", name: "Group manager: reports", who: "manager", url: `/manage/${g}/reports` },
    { file: "manage-add", name: "Group manager: add people", who: "manager", url: `/manage/${g}/add` },
    {
      file: "manage-integrity",
      name: "Group manager: exam integrity",
      who: "manager",
      url: `/manage/${g}/integrity`,
    },

    // ---- The learner ----
    { file: "home", name: "Learner: Home", who: "learner", url: "/home" },
    { file: "learning", name: "Learner: Learning", who: "learner", url: "/learning" },
    {
      file: "learning-drawer",
      name: "Learner: Learning, a course's drawer open",
      who: "drawer",
      url: "/learning",
      linked: false,
      prep: async (page) => {
        await page
          .getByRole("region", { name: "Courses to do" })
          .locator("button[data-course]")
          .first()
          .click();
        await page.locator("[data-course-details='drawer']").waitFor();
      },
      go: [
        { selector: "[data-course-details='drawer'] button[aria-label^='Close']", to: "live-learning.html" },
      ],
    },
    { file: "record", name: "Learner: Record", who: "learner", url: "/record" },
    { file: "catalogue", name: "Learner: Catalogue", who: "learner", url: "/catalogue" },
    { file: "notifications-learner", name: "Learner: Notifications", who: "learner", url: "/notifications" },
    { file: "search", name: "Learner: Search", who: "learner", url: "/search?q=ladder" },
    { file: "course-page", name: "Course: the course home", who: "learner", url: `${L}/about` },
    {
      file: "course-resume",
      name: "Course: carry on or start again",
      who: "learner",
      url: L,
      ready: "[data-resume]",
    },
    {
      file: "course-view",
      name: "Course: a page",
      who: "learner",
      url: `${L}?at=page-ladders-choose`,
      go: [{ selector: "#play-bar button[aria-label='Contents']", to: "live-course-contents.html" }],
      note: "Contents is the panel on the left; its button in the bar folds it away (its own live screen). Help opens the help panel on the right.",
    },
    {
      file: "course-contents",
      name: "Course: Contents folded away",
      who: "learner",
      url: `${L}?at=page-ladders-choose`,
      linked: false,
      prep: async (page) => {
        await page.locator("#play-bar").getByRole("button", { name: "Contents" }).click();
        await page.locator("#contents").waitFor({ state: "hidden" });
      },
      go: [{ selector: "#play-bar button[aria-label='Contents']", to: "live-course-view.html" }],
    },
    {
      file: "course-check",
      name: "Course: a knowledge check, a wrong answer explained",
      who: "learner",
      url: `${L}?at=check-ladders-one`,
      prep: async (page) => {
        await page.locator("[data-check]").getByText("A stepladder").click();
        await page.locator("[data-check-action]").click();
        await page.locator("[data-feedback='wrong']").waitFor();
      },
    },
    {
      file: "course-part-end",
      name: "Course: the end of a part",
      who: "learner",
      prep: async (page) => {
        const action = page.locator("[data-check-action]");
        await action.click();
        await page.locator("[data-check]").getByText("A tower with guard rails").click();
        await action.click();
        await page.locator("[data-feedback='right']").waitFor();
        await action.click();
        await page.locator("[data-check]").getByText("False", { exact: true }).click();
        await action.click();
        await page.locator("[data-feedback='right']").waitFor();
        await page.getByRole("link", { name: "Finish Module 1" }).click();
        await page.locator("[data-part-end]").waitFor();
      },
    },
    { file: "course-test", name: "Course: the exam", who: "learner", url: `${L}?at=exam-ladders` },
    {
      file: "course-test-question",
      name: "Course: an exam question",
      who: "learner",
      linked: false,
      prep: async (page) => {
        await page.getByRole("button", { name: "Start the exam" }).click();
        await page.getByText("Question 1 of 2").waitFor();
      },
    },
    {
      file: "course-result",
      name: "Course: the exam result",
      who: "learner",
      linked: false,
      prep: async (page) => {
        for (let i = 0; i < 2; i++) {
          await page.getByText(`Question ${i + 1} of 2`).waitFor();
          if (await page.getByLabel("A stepladder").isVisible())
            await page.getByLabel("A stepladder").check();
          else await page.getByLabel("False", { exact: true }).check();
          if (i === 0) await page.getByRole("button", { name: "Next question" }).click();
        }
        await page.getByRole("button", { name: "Hand in" }).click();
        await page.getByRole("button", { name: "Hand in now" }).click();
        await page.locator("[data-exam-result]").waitFor();
      },
    },
    {
      file: "course-finished",
      name: "Course: finished, with the certificate",
      who: "learner",
      prep: async (page) => {
        await page.locator("[data-exam-result]").getByRole("link", { name: "Get your certificate" }).click();
        await page.locator("[data-finished]").waitFor();
      },
    },
    { file: "help", name: "Learner: Help", who: "learner", url: "/help" },
    {
      file: "help-request-learner",
      name: "Learner: a help request",
      who: "learner",
      url: `/help/requests/${id.helpRequest}`,
    },
    { file: "guides", name: "Learner: Guides", who: "learner", url: "/guides" },
    { file: "guide", name: "Learner: a guide", who: "learner", url: () => id.guide ?? "/guides" },
    { file: "account", name: "Account: My profile", who: "learner", url: "/account" },
    { file: "account-settings", name: "Account: Account settings", who: "learner", url: "/account/settings" },
    {
      file: "account-notifications",
      name: "Account: Notification preferences",
      who: "learner",
      url: "/account/notifications",
    },
    { file: "account-language", name: "Account: Language", who: "learner", url: "/account/language" },
    {
      file: "account-accessibility",
      name: "Account: Accessibility settings",
      who: "learner",
      url: "/account/accessibility",
    },
    {
      file: "account-privacy",
      name: "Account: Privacy and my data",
      who: "learner",
      url: "/account/privacy",
    },

    // ---- Before signing in, and pages anyone can reach ----
    { file: "sign-in", name: "Sign in", who: "visitor", url: "/" },
    {
      file: "check-email",
      name: "Sign in: check your email",
      who: "visitor",
      url: "/",
      linked: false,
      prep: async (page) => {
        const { sql } = await import("./db");
        await sql("delete from request_limits; delete from rate_limit");
        await page.getByLabel("Email address").fill("amira.hassan@northfield.example");
        await page.getByRole("button", { name: "Email me a sign-in link" }).click();
        await page.getByRole("heading", { name: "Check your email" }).waitFor();
      },
    },
    {
      file: "sign-in-email",
      name: "Sign in: the email",
      who: "visitor",
      linked: false,
      prep: async (page) => {
        const mail = lastMail("amira.hassan@northfield.example");
        await page.setContent(mail?.html ?? "<p>No email.</p>");
      },
    },
    { file: "welcome", name: "Welcome, at first sign-in", who: "newcomer", url: "/welcome" },
    { file: "consent", name: "Accept the new terms", who: "returning", url: "/consent" },
    {
      file: "check-certificate",
      name: "Check a certificate",
      who: "visitor",
      url: `/check/${id.certNumber}`,
    },
    { file: "check", name: "Check a certificate: the form", who: "visitor", url: "/check" },
    { file: "terms", name: "Terms of use", who: "visitor", url: "/terms" },
    { file: "privacy", name: "Privacy notice", who: "visitor", url: "/privacy" },
    { file: "accessibility", name: "Accessibility statement", who: "visitor", url: "/accessibility" },
    { file: "ai-statement", name: "How the site uses AI", who: "visitor", url: "/ai" },
    { file: "not-found", name: "Page not found", who: "learner", url: "/no-such-page", linked: false },
  ];
}

// ---- The review's page list ----

function updateShell(captured: Captured[]) {
  const file = join(REVIEW, "index.html");
  let html = readFileSync(file, "utf8");
  const m = html.match(/const PAGES = (\[.*?\]);/);
  if (!m?.[1]) throw new Error("No page list in the review's index.html.");
  // From 1.0.0 the review is of the product as built: its own screens only, no mock-ups.
  const pages = captured.map((c) => ({ path: `live-${c.shot.file}.html`, name: c.shot.name }));
  const stamp = String(Math.floor(Date.now() / 1000));
  html = html
    .replace(m[0], `const PAGES = ${JSON.stringify(pages)};`)
    .replace(/const V = '\d+';/, `const V = '${stamp}';`)
    .replace(/src="(app|live)\/[\w-]+\.html\?v=\d+"/, `src="live/live-dashboard.html?v=${stamp}"`);
  writeFileSync(file, html);
}

// ---- The run ----

async function ids(seeded: Awaited<ReturnType<typeof database>>): Promise<Ids> {
  const { sql } = await import("./db");
  const one = async (q: string, p: unknown[] = []) => (await sql<{ v: string }>(q, p))[0]?.v as string;
  return {
    ...seeded,
    amira: await one(`select id as v from "user" where email = 'amira.hassan@northfield.example'`),
    operations: await one(`select id::text as v from groups where name = 'Operations'`),
    fire: await one(`select id::text as v from courses where title = 'Fire Safety Essentials'`),
    leading: await one(`select id::text as v from courses where title = 'Leading Safe Teams'`),
    fireBank: await one(`select id::text as v from question_banks where title = 'Fire safety question bank'`),
    laddersBank: await one(`select id::text as v from question_banks where title = 'Ladders question bank'`),
    question: await one(
      `select q.id::text as v from questions q join question_banks b on b.id = q.bank_id where b.title = 'Ladders question bank' and q.format = 'single'`,
    ),
    attempt: await one(
      `select a.id::text as v from exam_attempts a join "user" u on u.id = a.user_id where u.email = 'amira.hassan@northfield.example'`,
    ),
    helpRequest: await one(
      `select h.id::text as v from help_requests h join "user" u on u.id = h.user_id where u.email = 'amira.hassan@northfield.example'`,
    ),
    certNumber: await one(
      `select c.number as v from certificates c join "user" u on u.id = c.user_id where u.email = 'amira.hassan@northfield.example' order by c.completed_at desc`,
    ),
  };
}

async function run() {
  cleanCopy();
  const seeded = await database();
  const site = await startSite();
  const browser = await chromium.launch();
  const failed: string[] = [];
  try {
    const id = await ids(seeded);
    const { sql } = await import("./db");
    // Amira was last in the ladders course two days ago, on her phone: the carry-on screen shows.
    await sql(
      `update enrolments set place_item_id = 'page-ladders-choose', place_at = now() - interval '2 days', place_device = 'iPhone, Safari'
       where course_id = $1 and user_id = $2`,
      [id.laddersId, id.amira],
    );
    const pages = new Map<Who, Page>();
    const pageFor = async (who: Who) => {
      const known = pages.get(who);
      if (known) return known;
      let page: Page;
      if (who === "visitor") {
        const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
        page = await context.newPage();
      } else {
        const email = {
          admin: "priya.shah@northfield.example",
          manager: "tom.okafor@northfield.example",
          learner: "amira.hassan@northfield.example",
          drawer: "amira.hassan@northfield.example",
          newcomer: "ella.thompson@northfield.example",
          returning: "ben.carter@northfield.example",
        }[who];
        page = (
          await signIn(
            browser,
            email,
            who === "drawer"
              ? { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }
              : {},
          )
        ).page;
      }
      page.on("pageerror", (e) => console.log(`  page error (${who}): ${e.message}`));
      pages.set(who, page);
      return page;
    };
    // The first guide, for "a guide".
    const learner = await pageFor("learner");
    await learner.goto("/guides");
    id.guide = (await learner.locator("main a[href^='/guides/']").first().getAttribute("href")) ?? "/guides";
    // The pages of the ladders course before its exam are done, so passing the test finishes it.
    if (!process.env.REVIEW_ONLY) rmSync(LIVE, { recursive: true, force: true });
    mkdirSync(LIVE, { recursive: true });
    const captured: Captured[] = [];
    // REVIEW_ONLY=<start of a screen's name> captures just those screens (for looking into one), and leaves the list alone.
    for (const shot of screens(id).filter(
      (x) => !process.env.REVIEW_ONLY || x.file.startsWith(process.env.REVIEW_ONLY),
    )) {
      const page = await pageFor(shot.who);
      try {
        if (shot.file === "course-test")
          await sql(
            `insert into item_progress (enrolment_id, item_id)
             select e.id, x from enrolments e, unnest(array['page-ladders-choose', 'page-ladders-inspect']) x
             where e.course_id = $1 and e.user_id = $2 on conflict do nothing`,
            [id.laddersId, id.amira],
          );
        const url = typeof shot.url === "function" ? shot.url() : shot.url;
        if (url) await page.goto(url);
        if (shot.prep) await shot.prep(page);
        captured.push(await capture(page, shot));
        console.log(`  ${shot.file}`);
      } catch (e) {
        failed.push(`${shot.file}: ${(e as Error).message.split("\n")[0]}`);
        // What the page showed when it failed, to see why (REVIEW_FAILED_DIR).
        if (process.env.REVIEW_FAILED_DIR)
          await page
            .screenshot({ path: join(process.env.REVIEW_FAILED_DIR, `${shot.file}.png`), fullPage: true })
            .catch(() => undefined);
        console.log(`  ${shot.file} FAILED: ${(e as Error).message.split("\n")[0]}`);
      }
    }
    linkUp(captured);
    writeFileSync(join(LIVE, "live.js"), LIVE_JS);
    if (!process.env.REVIEW_ONLY) updateShell(captured);
    console.log(`${captured.length} live screens saved in ${LIVE}.`);
    if (failed.length) console.log(`Not captured:\n${failed.join("\n")}`);
  } finally {
    await browser.close();
    if (!process.env.REVIEW_KEEP) site.kill();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  if (!REVIEW || !existsSync(REVIEW)) {
    console.error("Set DESIGN_REVIEW_DIR to the design review's folder (kept outside this repository).");
    process.exit(1);
  }
  await run();
}

export { database, signIn, startSite };
