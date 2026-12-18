import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import type { Guide } from "../../app/config/guides";
import { guides } from "../../app/guides";
import { integrationGuides } from "../../app/integrations/guides";
import { integrationsOn } from "../../app/integrations/switch";
import { HELP_REQUEST_MS } from "../../app/server/form-timing";
import { connectClaudeApp } from "../claude";
import { sql } from "../db";
import { signedIn } from "../helpers";
import { ADMIN, LEAD, LEARNER, REVIEWER } from "../seed";
import type { Director, Line, Video } from "../video.spec";

/**
 * Videos made from a how-to's own steps (decision 0103): the guide's steps, which the guide pictures already carry
 * out at every change, are carried out again with the drawn cursor while the script is said. A line whose id ends
 * in -s<n> carries out the guide's step n; any other line is said over the screen as it is.
 *
 * Each video starts from the sample as the guide pictures leave it at that point: every how-to before it is first
 * carried out without recording, in the order the guide pictures run them, so a video can be made on its own.
 */

// With the Integrations package switched on (KANATI_INTEGRATIONS=on), its how-tos follow the core ones, in the
// order the guide pictures run them, so their videos can be made from their steps too.
const howtos = [
  ...guides,
  ...(integrationsOn(process.env.KANATI_INTEGRATIONS) ? integrationGuides : []),
].filter((g) => g.kind === "howto");
const ACCOUNTS = { learner: LEARNER, admin: ADMIN, lead: LEAD, reviewer: REVIEWER };
/** How-tos that start with Claude connected, as their reader has done it in the how-to before. */
const CLAUDE_CONNECTED = new Set(["AUT-AIS-HT-02"]);

type Step = Guide["steps"][number];
type Target = { role: string; name: string };

/** Puts the sample back as every guide starts it (tests-screens/guides.spec.ts). */
async function startAsGuide(g: Guide) {
  await sql(`update settings set value = value || '{"on":false}' where key = 'claude'`);
  await sql(`delete from oauth_refresh_token where client_id = 'screens-claude-app'`);
  await sql(`delete from oauth_consent where client_id = 'screens-claude-app'`);
  if (CLAUDE_CONNECTED.has(g.id)) {
    await sql(`update settings set value = value || '{"on":true}' where key = 'claude'`);
    const [me] = await sql<{ id: string }>(`select id from "user" where email = $1`, [ADMIN.email]);
    await connectClaudeApp(me?.id as string);
  }
  await sql(`delete from policy_versions where not (doc = 'privacy' and version = 1)`);
}

async function place(path: string) {
  let out = path;
  for (const m of path.matchAll(/\{course:([^}]+)\}/g)) {
    // The newest of that name, if a video has made another.
    const [c] = await sql<{ id: string }>(
      `select id from courses where title = $1 order by created_at desc limit 1`,
      [m[1]],
    );
    if (!c) throw new Error(`No sample course called "${m[1]}"`);
    out = out.replace(m[0], c.id);
  }
  return out;
}

async function atPersonSpeed(page: Page) {
  const stamp = await page
    .locator('input[name="_drawn"]')
    .first()
    .inputValue({ timeout: 200 })
    .catch(() => "");
  const drawn = Number(stamp.split(".")[0]);
  if (!drawn) return;
  await expect.poll(() => Date.now() - drawn, { intervals: [100] }).toBeGreaterThan(HELP_REQUEST_MS + 100);
}

const byRole = (scope: Page | Locator, t: Target, name: string | RegExp = t.name) =>
  scope
    .getByRole(t.role as Parameters<Page["getByRole"]>[0], {
      name,
      exact: typeof name === "string",
    })
    .first();

/**
 * The control a step presses, found as the guide pictures find it: by its exact name, else by the words the
 * guide gives at the start of a longer name (a count after them); a kind the add bar has folded into More is
 * reached through More first.
 */
async function control(page: Page, scope: Page | Locator, t: Target) {
  const exact = byRole(scope, t);
  if (
    await exact.waitFor({ state: "visible", timeout: 1200 }).then(
      () => true,
      () => false,
    )
  )
    return { more: null, el: exact };
  const starts = new RegExp(`^${t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
  const more = page.locator("#palette-more");
  if (t.role === "button" && (await more.isVisible()))
    return { more, el: page.locator(".b-pmenu").getByRole("button", { name: starts }).first() };
  return { more: null, el: byRole(scope, t, starts) };
}

/** A hidden input (a styled switch, a file box) is pointed at by its label, which is what a person sees. */
async function seen(el: Locator) {
  const b = await el.boundingBox().catch(() => null);
  if (b && b.width > 6 && b.height > 6) return el;
  const label = el.locator("xpath=ancestor::label[1]");
  if (await label.count()) return label.first();
  const id = await el.getAttribute("id").catch(() => null);
  if (id) {
    const forIt = el.page().locator(`label[for="${id}"]`);
    if (await forIt.count()) return forIt.first();
  }
  return el.locator("xpath=..").first();
}

/** The words of the line the cursor should arrive on: the on-screen name in quotation marks, if the line says it. */
function wordFor(text: string, name: string) {
  if (!name.trim()) return undefined;
  for (const w of [`“${name}”`, `“${name}`, `“${name.split(" ").slice(0, 2).join(" ")}`])
    if (text.includes(w)) return w;
  return undefined;
}

/**
 * Where a line's words fall for something it names: the quotation, else the name in lower case, else a phrase the
 * script's `cues` give for it ({"<line id>": {"<phrase in the line>": "<name>"}}).
 */
function cueFor(text: string, name: string, cues: Cues) {
  // The script's own cue wins over a quotation that only looks like the name.
  for (const [phrase, to] of Object.entries(cues)) if (to === name && text.includes(phrase)) return phrase;
  const quoted = wordFor(text, name);
  if (quoted) return quoted;
  const at = text.toLowerCase().indexOf(name.toLowerCase());
  return at >= 0 && name.length > 3 ? text.slice(at, at + name.length) : undefined;
}

/** A phrase of the line starting at `at`, long enough to be found there and nowhere earlier. */
function phraseAt(text: string, at: number, len: number) {
  let n = len;
  while (text.indexOf(text.slice(at, at + n)) !== at && at + n < text.length) n++;
  return text.slice(at, at + n);
}

/** What a line's script names in quotation marks, with where each falls. */
const quotedIn = (text: string) =>
  [...text.matchAll(/“([^”]+)”/g)].map((m) => ({ name: m[1], at: m.index ?? 0 }));

/** Whether a name a line says is the thing an action or check of the step is about. */
const sameThing = (said: string, name: string) =>
  said === name ||
  name.startsWith(said) ||
  said.startsWith(name) ||
  name.split(" ").slice(0, 2).join(" ") === said;

/** The script's own extra pointers for a line, besides its quotations. */
type Cues = Record<string, string | ((Target | { label: string } | { text: string }) & { click?: boolean })>;

/** Finds, on the screen as it is, the thing a line names, as a person would spot it. */
async function findNamed(page: Page, name: string, to?: Cues[string]): Promise<Locator | null> {
  const tries: Locator[] = [];
  if (to && typeof to === "object") {
    if ("role" in to)
      tries.push(byRole(page, to, new RegExp(`^${to.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)));
    else if ("label" in to) tries.push(page.getByLabel(to.label, { exact: true }));
    else {
      tries.push(page.getByText(to.text));
      // A menu's button is a summary whose words are for screen readers only, such as "Actions for First Aid".
      tries.push(page.locator("summary").filter({ has: page.getByText(to.text) }));
    }
  } else {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Its name and then only a count or a state, such as "Sources 0 documents" or "Design (not finished)".
    const starts = new RegExp(`^[^\\w“]*${esc}(?:$|\\s*[\\d(:·])`);
    const roles = [
      "button",
      "link",
      "tab",
      "heading",
      "checkbox",
      "radio",
      "menuitem",
      "textbox",
      "combobox",
      "switch",
    ];
    for (const role of roles)
      tries.push(page.getByRole(role as Parameters<Page["getByRole"]>[0], { name, exact: true }));
    tries.push(page.getByLabel(name, { exact: true }), page.getByText(name, { exact: true }));
    // A menu's button is a summary named by its label.
    tries.push(page.locator(`summary[aria-label="${name.replace(/"/g, '\\"')}"]`));
    for (const role of roles.slice(0, 4))
      tries.push(page.getByRole(role as Parameters<Page["getByRole"]>[0], { name: starts }));
    // A name of two words or more may go on with what it applies to, such as "See answers for attempt 1".
    if (name.includes(" "))
      for (const role of roles.slice(0, 4))
        tries.push(
          page.getByRole(role as Parameters<Page["getByRole"]>[0], { name: new RegExp(`^${esc}\\b`) }),
        );
    tries.push(page.getByText(starts));
  }
  for (const t of tries) {
    const all = t.locator("visible=true");
    if (await all.count()) return seen(all.first());
    // A styled switch or box hides its input: its label is what is seen.
    if (await t.count()) {
      const label = await seen(t.first());
      if (await label.isVisible()) return label;
    }
  }
  return null;
}

/** A menu link that leads to `path`, if the menu has one, so the screen moves as a person would. */
async function menuLink(page: Page, path: string) {
  const menu = page.getByRole("navigation", { name: "Main" });
  const link = menu.locator(`a[href="${path}"]`).first();
  return (await link.count()) ? link : null;
}

async function openFromMenu(d: Director, page: Page, link: Locator, word?: string) {
  if (!(await link.isVisible())) {
    const section = link.locator("xpath=ancestor::details[1]/summary");
    // The section opens just before the voice names the page in it, so the page is clicked as it is said.
    if (await section.count()) await d.click(section.first(), word, undefined, 1.2);
  }
  await d.click(link, word);
  await page.waitForLoadState("networkidle");
}

/**
 * Opens a course's page as a person would, rather than jumping to it: Courses from the menu, the course, Open, then
 * the stage or the page from More for this course. Anything it cannot reach this way is opened directly, and the
 * check reports it.
 */
async function walkTo(
  d: Director,
  page: Page,
  go: string,
  to: string,
  text: string,
  walked: Set<string>,
  see?: Step["see"],
) {
  for (const n of ["Courses", "More for this course", "Sources", "Edit course home"])
    if (wordFor(text, n)) walked.add(n);
  const want = new URL(to, page.url());
  // A page open over the screen (an item being edited) is closed, as a person would, before moving on.
  const over = page.getByRole("dialog").locator("visible=true").first();
  for (let i = 0; i < 3 && (await over.count()); i++) {
    const close = over.getByRole("button", { name: /^(Close|Done|Back)\b/ }).first();
    const word = ["Back on", "Back to"].find((w) => text.includes(w));
    if (await close.count()) await d.click(close, word);
    else await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  }
  let reached = false;
  const title = go.match(/\{course:([^}]+)\}/)?.[1];
  const course = want.pathname.match(/^\/admin\/courses\/([^/]+)(\/[^/]+)?$/);
  const arrived = () => {
    const now = new URL(page.url());
    const stage = want.searchParams.get("stage");
    // A page that opens one of its own, such as a group's pages from /manage, counts as reached.
    const within = !title && now.pathname.startsWith(`${want.pathname}/`);
    return (now.pathname === want.pathname || within) && (!stage || now.searchParams.get("stage") === stage);
  };
  // A page reached from another: its link on the screen, else on the page above it in the menu. The course builder
  // has no menu: its way back to Courses is taken first.
  if (!title && !(await page.getByRole("navigation", { name: "Main" }).count())) {
    const back = page.getByRole("link", { name: "Back to Courses", exact: true }).first();
    if (await back.isVisible()) {
      await d.click(back);
      await page.waitForLoadState("networkidle");
    }
  }
  if (!title) {
    const link = () =>
      page.locator(`a[href="${want.pathname}${want.search}"]`).locator("visible=true").first();
    if (!(await link().count())) {
      const up = want.pathname.replace(/\/[^/]+$/, "");
      const parent = await menuLink(page, up);
      if (parent && new URL(page.url()).pathname !== up)
        await openFromMenu(d, page, parent, wordFor(text, ((await parent.textContent()) ?? "").trim()));
      else {
        // Else the menu page the line tells the viewer to select, such as “Integrations”, or the one it says the
        // page is under, such as "under Settings", whose page then has the link.
        const menu = page.getByRole("navigation", { name: "Main" });
        const under = text.match(/(?:under|in) (?:the )?([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)?)\b(?!”)/)?.[1];
        const host = under
          ? menu.getByRole("link", { name: under, exact: true, includeHidden: true }).first()
          : null;
        const hostAt = host && (await host.count()) ? await host.getAttribute("href") : null;
        if (host && hostAt && new URL(page.url()).pathname !== hostAt) {
          await openFromMenu(d, page, host, undefined);
        }
        for (const q of host && (await host.count()) ? [] : quotedIn(text)) {
          const item = menu.getByRole("link", { name: q.name, exact: true, includeHidden: true }).first();
          if (await item.count()) {
            await openFromMenu(d, page, item, phraseAt(text, q.at, q.name.length + 2));
            walked.add(q.name);
            break;
          }
        }
      }
    }
    // One page further, where the line names it: “Integrations” on Settings, then the link from there.
    // The page just opened may still be drawing: one short wait for the whole page, not one for each name.
    if (!arrived() && !(await link().count())) await page.waitForTimeout(800);
    if (!arrived() && !(await link().count()))
      for (const q of quotedIn(text)) {
        const next = page.getByRole("link", { name: q.name, exact: true }).locator("visible=true").first();
        if (walked.has(q.name) || !(await next.count())) continue;
        // Only a link within the same part of the site, so a learner's Help is not taken for the settings' Help.
        const area = want.pathname.split("/").slice(0, 2).join("/");
        if (!((await next.getAttribute("href")) ?? "").startsWith(`${area}/`)) continue;
        await d.click(next, phraseAt(text, q.at, q.name.length + 2));
        walked.add(q.name);
        await page.waitForLoadState("networkidle");
        break;
      }
    // A link in a closed menu on the page, such as the views of Courses: the menu is opened first.
    const tucked = page.locator(`a[href="${want.pathname}${want.search}"]`).first();
    if (!(await link().count()) && (await tucked.count())) {
      const name = ((await tucked.textContent()) ?? "").trim();
      const opener = tucked.locator("xpath=ancestor::details[1]/summary");
      if (await opener.count()) await d.click(opener.first(), wordFor(text, name), undefined, 1.2);
    }
    // The page just opened may still be drawing it.
    const seenLink = arrived()
      ? false
      : await link()
          .waitFor({ state: "visible", timeout: 2500 })
          .then(
            () => true,
            () => false,
          );
    if (seenLink) {
      const name = (await link().innerText()).trim();
      // The line may name it shorter than it reads, such as “Help” for "Help and support".
      const said = quotedIn(text).find((q) => name.toLowerCase().includes(q.name.toLowerCase()));
      await d.click(
        link(),
        said
          ? phraseAt(text, said.at, said.name.length + 2)
          : (wordFor(text, name) ?? cueFor(text, name, {})),
      );
      if (said) walked.add(said.name);
      if (wordFor(text, name)) walked.add(name);
      // The page changes in place: wait for its address before deciding whether it was reached.
      await page.waitForURL((u) => u.pathname === want.pathname, { timeout: 5000 }).catch(() => {});
      await page.waitForLoadState("networkidle");
    }
  }
  if (title && course) {
    const id = course[1];
    // In the course only on its builder or the page of its own that is wanted: its review, say, is a page apart,
    // left as a person would to reach the builder.
    const here = new URL(page.url()).pathname;
    const inCourse =
      here === `/admin/courses/${id}` || (!!course[2] && here.startsWith(`/admin/courses/${id}${course[2]}`));
    if (!inCourse) {
      // A page just left (a review closed with its Back link) may still be loading its menu.
      await page.waitForLoadState("networkidle").catch(() => {});
      let list = await menuLink(page, "/admin/courses");
      const back = page.getByRole("link", { name: "Back to Courses", exact: true }).first();
      // A page with no menu, such as a review: its own way back first, to a page that has the menu.
      const out = page
        .getByRole("link", { name: /^Back to / })
        .locator("visible=true")
        .first();
      if (!list && !(await back.isVisible()) && (await out.count())) {
        await d.click(out);
        await page
          .getByRole("navigation", { name: "Main" })
          .waitFor({ timeout: 5000 })
          .catch(() => {});
        list = await menuLink(page, "/admin/courses");
      }
      if (list) await openFromMenu(d, page, list, wordFor(text, "Courses"));
      else if (await back.isVisible()) {
        // From another course's builder, its way back to Courses.
        await d.click(back, wordFor(text, "Courses"));
        await page.waitForLoadState("networkidle");
      } else await d.jump("/admin/courses");
      await d.click(
        page.getByText(title, { exact: true }).locator("visible=true").first(),
        wordFor(text, title),
      );
      await d.click(
        page.getByRole("link", { name: `Open ${title}`, exact: true }).first(),
        wordFor(text, "Open"),
      );
      await page.waitForLoadState("networkidle");
    }
    const sub = course[2];
    // A page of the course's own, such as Sources or Drafts from Claude: from More for this course in the top bar.
    const inMore = page.locator(`a[href^="/admin/courses/${id}${sub}"]`).locator("visible=true").first();
    const moreMenu = page.locator('summary[aria-label="More for this course"]').first();
    if (sub && !arrived() && (await moreMenu.isVisible())) {
      // Its pages are drawn when the menu opens: opened as a person would, then the page chosen in it.
      const said = wordFor(text, "More for this course");
      await d.click(moreMenu, said, undefined, said ? 0 : 1.2);
      const there = await inMore.waitFor({ state: "visible", timeout: 2000 }).then(
        () => true,
        () => false,
      );
      if (there) {
        const name = ((await inMore.textContent()) ?? "").replace(/\s*\d+\s*documents?$/, "").trim();
        await d.click(inMore, wordFor(text, name));
        if (wordFor(text, name)) walked.add(name);
        await page.waitForLoadState("networkidle");
      } else if (sub === "/drafts") {
        // With none waiting, Claude's drafts are reached from Build with Claude, by See every draft.
        const build = page.locator(`a[href="/admin/courses/${id}/build"]`).locator("visible=true").first();
        if (await build.count()) {
          await d.click(build, wordFor(text, "Build with Claude"));
          if (wordFor(text, "Build with Claude")) walked.add("Build with Claude");
          await page.waitForLoadState("networkidle");
          const all = page.getByRole("link", { name: "See every draft", exact: true }).first();
          if (await all.isVisible()) {
            await d.click(all, wordFor(text, "Drafts from Claude"));
            walked.add("Drafts from Claude");
            await page.waitForLoadState("networkidle");
          }
        } else await page.keyboard.press("Escape");
      } else await page.keyboard.press("Escape");
    }
    const stage = want.searchParams.get("stage");
    // From another of the course's pages, such as its review, back to the builder by the page's own link.
    if (!sub && new URL(page.url()).pathname !== `/admin/courses/${id}`) {
      const toBuilder = page
        .locator(`a[href="/admin/courses/${id}"], a[href^="/admin/courses/${id}?"]`)
        .locator("visible=true")
        .first();
      const out = page
        .getByRole("link", { name: /^Back to / })
        .locator("visible=true")
        .first();
      if (await toBuilder.count()) await d.click(toBuilder);
      else if (title && (await out.count())) {
        // A page of its own, such as the course's review: back out, then Courses, the course and Open.
        await d.click(out);
        await page.waitForLoadState("networkidle");
        const list = await menuLink(page, "/admin/courses");
        if (list) {
          await openFromMenu(d, page, list, undefined);
          await d.click(page.getByText(title, { exact: true }).locator("visible=true").first());
          await d.click(page.getByRole("link", { name: `Open ${title}`, exact: true }).first());
        } else await d.jump(`/admin/courses/${id}`);
      } else await d.jump(`/admin/courses/${id}`);
      await page.waitForLoadState("networkidle");
    }
    if (!sub && stage && ["design", "review", "publish", "brief", "look", "test"].includes(stage)) {
      const top = ["review", "publish"].includes(stage) ? stage : "design";
      const label = top[0].toUpperCase() + top.slice(1);
      const tab = page.locator(`#stage-${top}`);
      if ((await tab.getAttribute("aria-current").catch(() => null)) !== "step" && (await tab.isVisible())) {
        await d.click(tab, wordFor(text, label));
        if (wordFor(text, label)) walked.add(label);
        await page.waitForLoadState("networkidle");
      }
      if (stage === "brief" || stage === "look") {
        const home = page.getByRole("button", { name: "Edit course home", exact: true }).first();
        if (await home.isVisible()) {
          await d.click(home, wordFor(text, "Edit course home"));
          await page.waitForTimeout(500);
        }
      }
      if (stage === "look") {
        const icon = page.locator("#home-icon");
        if (await icon.isVisible()) {
          await d.click(icon, cueFor(text, "icon", {}));
          await page.waitForTimeout(500);
        }
      }
      reached = true;
    }
  }
  if (reached || arrived()) return;
  // A page opened in place may take a moment to draw what the step checks for.
  const there = see
    ? await ("text" in see ? page.getByText(see.text) : byRole(page, see))
        .first()
        .waitFor({ state: "visible", timeout: 3000 })
        .then(
          () => true,
          () => false,
        )
    : false;
  if (!there) await d.jump(to);
}

/** Carries out one guide step, with the cursor when a Director is given, or straight away when it is not. */
async function runStep(page: Page, s: Step, d?: Director, text = "", cues: Cues = {}) {
  const scope = s.within ? page.getByRole(s.within.role, { name: s.within.name, exact: true }).first() : page;
  // What the line names that the step does not act on is outlined as it is said, in the order it is said.
  const acted = s.do.flatMap((a) =>
    "click" in a
      ? [a.click.name]
      : "fill" in a
        ? [a.fill.label]
        : "check" in a
          ? [a.check.label]
          : "choose" in a
            ? [a.choose.label]
            : "upload" in a
              ? [a.upload.label]
              : [],
  );
  const checked = s.see ? ["name" in s.see ? s.see.name : s.see.text] : [];
  const pending = d ? mentions(text, [...acted, ...checked], cues) : [];
  // The step's check, if the line names it before the step's actions end and it is already on the screen, is boxed
  // as it is said, in order, rather than after everything else.
  // A check with the same name as what the step clicks (a button that opens a form of that name) is already outlined
  // by the click, so it is not outlined a second time after the words have moved on.
  let seeBoxed = !!(s.see && "name" in s.see && acted.includes(s.see.name));
  if (d && s.see && "name" in s.see) {
    const w = cueFor(text, s.see.name, cues);
    const el = byRole(page, s.see);
    if (w && (await el.isVisible().catch(() => false))) {
      pending.push({
        name: s.see.name,
        at: text.indexOf(w),
        word: w,
        to: { role: s.see.role, name: s.see.name },
      });
      pending.sort((a, b) => a.at - b.at);
      seeBoxed = true;
    }
  }
  const free = s.do.length === 0;
  // What the walk to a page already pointed at, as it was said.
  const walked = new Set<string>();
  const sayUpTo = async (word: string | undefined) => {
    if (!d) return;
    const until = word ? text.indexOf(word) : -1;
    while (pending.length && (until < 0 ? false : pending[0].at < until))
      await mention(d, page, pending.shift() as Said, walked, free);
  };
  for (const [i, a] of s.do.entries()) {
    const named =
      "click" in a
        ? a.click.name
        : "fill" in a
          ? a.fill.label
          : "check" in a
            ? a.check.label
            : "choose" in a
              ? a.choose.label
              : "upload" in a
                ? a.upload.label
                : null;
    if (named) await sayUpTo(cueFor(text, named, cues));
    if ("go" in a) {
      const to = await place(a.go);
      // Already there: nothing to open.
      if (d && new URL(to, page.url()).href === new URL(page.url()).href) continue;
      const next = s.do[i + 1];
      // A step that opens a page and then presses a link the menu already shows goes straight to that link.
      if (d && next && "click" in next && next.click.role === "link") {
        const named = page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: next.click.name, exact: true });
        if (await named.count()) continue;
      }
      const link = d && !to.includes("?") ? await menuLink(page, to) : null;
      if (d && link) {
        // A link in a closed section has no visible text: its words are read as they are written.
        const name = ((await link.textContent()) ?? "").replace(/\s+\d+.*$/, "").trim();
        await openFromMenu(d, page, link, wordFor(text, name));
        if (wordFor(text, name)) walked.add(name);
      } else if (d) await walkTo(d, page, a.go, to, text, walked, i === s.do.length - 1 ? s.see : undefined);
      else await page.goto(to, { waitUntil: "networkidle" });
    } else if ("click" in a) {
      await atPersonSpeed(page);
      const menuOnly = page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: a.click.name, exact: true })
        .first();
      if (
        d &&
        a.click.role === "link" &&
        (await menuOnly.count()) &&
        !(await byRole(scope, a.click).isVisible())
      ) {
        await openFromMenu(d, page, menuOnly, cueFor(text, a.click.name, cues));
        continue;
      }
      const { more, el } = await control(page, scope, a.click);
      if (more) {
        if (d) await d.click(more, cueFor(text, a.click.name, cues));
        else await more.click();
      }
      if (d) await d.click(el, cueFor(text, a.click.name, cues));
      else await el.click();
    } else if ("fill" in a) {
      const el = scope.getByLabel(a.fill.label, { exact: true }).first();
      if (!d) await el.fill(a.fill.value);
      else {
        await d.click(el, cueFor(text, a.fill.label, cues), async (t) => {
          await t.click();
          await t.fill("");
        });
        await page.keyboard.type(a.fill.value, { delay: Math.min(30, 1200 / a.fill.value.length) });
      }
    } else if ("check" in a) {
      const el = scope.getByLabel(a.check.label, { exact: true }).first();
      if (d) await d.click(await seen(el), cueFor(text, a.check.label, cues), () => el.check());
      else await el.check();
    } else if ("choose" in a) {
      const el = scope.getByLabel(a.choose.label, { exact: true }).first();
      if (d)
        await d.click(el, cueFor(text, a.choose.label, cues), async (t) => {
          await t.selectOption(a.choose.option);
        });
      else await el.selectOption(a.choose.option);
    } else if ("upload" in a) {
      const el = page.getByLabel(a.upload.label, { exact: true }).first();
      const file = `tests-screens/files/${a.upload.file}`;
      if (d) await d.click(await seen(el), cueFor(text, a.upload.label, cues), () => el.setInputFiles(file));
      else await el.setInputFiles(file);
    }
    if (d) await page.waitForTimeout(250);
    // The step's check that only came into view with this action (a section of the page just opened, say) joins
    // what the line names, so it is boxed as it is said rather than after every action.
    if (d && !seeBoxed && s.see && "name" in s.see) {
      const w = cueFor(text, s.see.name, cues);
      if (
        w &&
        (await byRole(page, s.see)
          .isVisible()
          .catch(() => false))
      ) {
        pending.push({
          name: s.see.name,
          at: text.indexOf(w),
          word: w,
          to: { role: s.see.role, name: s.see.name },
        });
        pending.sort((a, b) => a.at - b.at);
        seeBoxed = true;
      }
    }
  }
  // The course builder saves as it goes, so its page may never fall quiet: the step's own check below is what counts.
  if (s.do.some((a) => "click" in a))
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  if (s.see) {
    // A check the line does not speak of waits for what the line does say first (a cue may open what it checks).
    const said = d && ("name" in s.see ? cueFor(text, s.see.name, cues) : cueFor(text, s.see.text, cues));
    if (d && !said) while (pending.length) await mention(d, page, pending.shift() as Said, walked, free);
    if (d && said) await sayUpTo(said);
    const shown =
      "text" in s.see ? page.getByText(s.see.text).locator("visible=true").first() : byRole(page, s.see);
    await expect(shown, `should show ${JSON.stringify(s.see)}`).toBeVisible({ timeout: 10_000 });
    // Outlined only where the line speaks of it: an outline on something the voice does not mention misleads.
    const w = d && ("name" in s.see ? cueFor(text, s.see.name, cues) : cueFor(text, s.see.text, cues));
    if (d && w && !seeBoxed) {
      await sayUpTo(w);
      await d.show(shown, w);
    }
  }
  if (d) while (pending.length) await mention(d, page, pending.shift() as Said, walked, free);
}

type Said = { name: string; word: string; at: number; to?: Cues[string] };

/** The things a line names that no action or check of its step covers, in the order they are said. */
function mentions(text: string, covered: string[], cues: Cues): Said[] {
  // A quotation inside a cue's phrase is that cue's, not a second thing to outline.
  const cued = Object.keys(cues).map((p) => [text.indexOf(p), text.indexOf(p) + p.length] as const);
  const out: Said[] = quotedIn(text)
    .filter((q) => !covered.some((c) => sameThing(q.name, c)))
    .filter((q) => !cued.some(([a, b]) => a >= 0 && q.at >= a && q.at < b))
    .map((q) => ({ name: q.name, at: q.at, word: phraseAt(text, q.at, q.name.length + 2) }));
  for (const [phrase, to] of Object.entries(cues)) {
    const at = text.indexOf(phrase);
    if (at < 0) throw new Error(`The cue "${phrase}" is not in the line: ${text}`);
    if (typeof to === "string" && covered.includes(to)) continue;
    out.push({ name: typeof to === "string" ? to : phrase, at, word: phraseAt(text, at, phrase.length), to });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Outlines something the line names, as it is said; the check reports it if it is not on the screen. */
async function mention(d: Director, page: Page, m: Said, walked: Set<string>, free = false) {
  if (walked.has(m.name)) return;
  let el = await findNamed(page, m.name, m.to);
  // Something that appears once the page has answered, such as Undo after an import: a moment's grace.
  for (let i = 0; !el && i < 4; i++) {
    await page.waitForTimeout(500);
    el = await findNamed(page, m.name, m.to);
  }
  // Something named behind a pop-up still open from the step before, on a line that does nothing else: the pop-up is
  // closed first, as a person would.
  const over = page.getByRole("dialog").locator("visible=true").first();
  if (
    free &&
    el &&
    (await over.count()) &&
    !(await el.evaluate((e) => !!e.closest("dialog,[role=dialog]")))
  ) {
    const close = over.getByRole("button", { name: /^(Close|Done)\b/ }).first();
    if (await close.count()) await d.click(close);
    else await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    el = await findNamed(page, m.name, m.to);
  }
  if (!el) d.note("unseen", m.name, m.word);
  else if (m.to && typeof m.to === "object" && m.to.click) {
    await d.click(el, m.word);
    await page.waitForTimeout(300);
  } else await d.show(el, m.word);
}

/**
 * How-tos already carried out on the sample in this run, so each is done once, in order. Kept in a file, since a
 * failed video starts a fresh worker; the run's set-up (global-setup.ts) clears it as it loads the sample afresh.
 */
export const GUIDES_DONE = "/tmp/os-lms-video/guides-done.json";
export const done = {
  has: (id: string) =>
    existsSync(GUIDES_DONE) && (JSON.parse(readFileSync(GUIDES_DONE, "utf8")) as string[]).includes(id),
  add(id: string) {
    const all = existsSync(GUIDES_DONE) ? (JSON.parse(readFileSync(GUIDES_DONE, "utf8")) as string[]) : [];
    mkdirSync(dirname(GUIDES_DONE), { recursive: true });
    writeFileSync(GUIDES_DONE, JSON.stringify([...all, id]));
  },
};

/** Carries out, without recording, every how-to before `id` not yet done in this run. */
async function catchUp(browser: Browser, id: string) {
  for (const g of howtos) {
    if (g.id === id) return;
    if (done.has(g.id)) continue;
    await startAsGuide(g);
    const { context, page } = await signedIn(browser, ACCOUNTS[g.as].email, {
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    // A step that cannot be done gives up quickly rather than holding the video up.
    page.setDefaultTimeout(15_000);
    done.add(g.id);
    try {
      for (const s of g.steps) await runStep(page, s);
    } catch (e) {
      // Reported, not fatal: the video being made says for itself if the sample is not as it needs.
      console.warn(`Getting the sample ready: ${g.id} could not be carried out: ${(e as Error).message}`);
    } finally {
      await context.close();
    }
  }
}

/** Where each kind of reader starts, before the first step moves them. */
const START = { learner: "/home", admin: "/admin", lead: "/home", reviewer: "/home" };

function video(g: Guide): Video {
  const script = JSON.parse(readFileSync(`tests-screens/videos/${g.id}.json`, "utf8")) as {
    lines: Line[];
    cues?: Record<string, Cues>;
    before?: Record<string, "connect-claude">;
    /** Settings the video changes on screen, put back as they were once it is recorded. */
    keepSettings?: string[];
  };
  const kept: { key: string; value: unknown }[] = [];
  for (const [i] of g.steps.entries())
    if (!script.lines.some(([id]) => id.endsWith(`-s${i + 1}`)))
      throw new Error(`${g.id}: no line carries out step ${i + 1}`);
  return {
    id: g.id,
    as: ACCOUNTS[g.as],
    start: START[g.as],
    async setup(browser) {
      await catchUp(browser, g.id);
      await startAsGuide(g);
      kept.length = 0;
      for (const key of script.keepSettings ?? []) {
        const [row] = await sql<{ value: unknown }>(`select value from settings where key = $1`, [key]);
        kept.push({ key, value: row?.value });
      }
      // A video whose first step is on a course's page, and whose words start there ("In the course builder"),
      // starts on that page, rather than jumping to it as it begins.
      const first = g.steps[0]?.do[0];
      const said = script.lines.find(([id]) => id.endsWith("-s1"))?.[1] ?? "";
      if (
        first &&
        "go" in first &&
        first.go.includes("{course:") &&
        !said.includes("“Courses”") &&
        !/^Open the course\b(?!.s review)/.test(said)
      ) {
        const to = await place(first.go);
        // The course builder itself, so the walk shows the stage or page the line names being opened; a page of
        // its own, such as a course's review, as it is.
        const builder = /^\/admin\/courses\/[^/?]+(\/sources)?(\?.*)?$/.test(to);
        this.start = builder ? to.replace(/^(\/admin\/courses\/[^/?]+).*$/, "$1") : to;
      }
    },
    async after() {
      for (const k of kept)
        if (k.value === undefined) await sql(`delete from settings where key = $1`, [k.key]);
        else await sql(`update settings set value = $2 where key = $1`, [k.key, JSON.stringify(k.value)]);
    },
    async play(d, page, line) {
      // Counted as done even if the recording fails part way, so the videos after it are still made.
      done.add(g.id);
      // A step that cannot be done fails within half a minute, naming what it waited for.
      page.setDefaultTimeout(30_000);
      for (const [id, text] of script.lines) {
        if (id === "signoff") continue;
        const n = id.match(/-s(\d+)$/)?.[1];
        const cues = script.cues?.[id] ?? {};
        // What the sample needs before a line that shows a later state, such as a Claude app already connected.
        if (script.before?.[id] === "connect-claude") {
          const [me] = await sql<{ id: string }>(`select id from "user" where email = $1`, [
            ACCOUNTS[g.as].email,
          ]);
          await connectClaudeApp(me?.id as string);
          await page.reload({ waitUntil: "networkidle" });
        }
        await d.say(line(id), async () => {
          await runStep(page, n ? g.steps[Number(n) - 1] : { say: "", do: [] }, d, text, cues);
        });
      }
      // A video that publishes new terms ends on the page asking to accept them, as the guide says: they are
      // accepted, so the closing line can point to Help on the site itself.
      const accept = page.getByLabel("I accept the terms of use", { exact: true });
      if (await accept.isVisible()) {
        await d.click(accept, undefined, (t) => t.check());
        await d.click(page.getByRole("button", { name: "Get started" }).first());
        await page.waitForLoadState("networkidle");
      }
    },
  };
}

/** The how-tos whose video is made from their steps: those with a script marked `fromGuide`. */
export const guideVideos: Video[] = howtos
  .filter((g) => {
    try {
      return JSON.parse(readFileSync(`tests-screens/videos/${g.id}.json`, "utf8")).fromGuide === true;
    } catch {
      return false;
    }
  })
  .map(video);
