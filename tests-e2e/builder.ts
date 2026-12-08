import { expect, type Page } from "./ready";

/**
 * Driving the course builder (docs/features/course-builder.md) from the browser tests: making a course, moving
 * between stages, and adding and opening items. Tests that used the earlier editor use these.
 */

/**
 * Where to go in the builder (decision 0072). The top bar has three stages, Design, Review and Publish; the earlier
 * seven are places on the Design screen: the Brief is the course home's editor, Look the cover and icon, and
 * Outline, Content and Test the Design screen itself (an item opens in its own editor from there, with `openItem`).
 */
export type Stage = "Brief" | "Outline" | "Design" | "Content" | "Test" | "Look" | "Review" | "Publish";

/** Everything typed has reached the server. */
export const saved = (page: Page) =>
  expect(page.getByText("All changes saved")).toBeVisible({ timeout: 10_000 });

/** The links to the three stages, in the builder's top bar. */
export const stages = (page: Page) => page.getByRole("navigation", { name: "Stages of the course" });

/** The pop-up open over the Design screen, if any. */
export const pop = (page: Page) => page.locator("dialog[data-pop][open]");

/**
 * Closes the pop-up open over the Design screen, if one is. Cover and icon opened from Edit course home goes back
 * there (EN28), so that one is closed too.
 */
export async function closePop(page: Page) {
  const open = pop(page);
  for (let i = 0; i < 3 && (await open.count()) > 0; i++) {
    // The pop-up may close by itself between counting and reading it; then there is nothing left to close.
    const was = await open
      .first()
      .getAttribute("data-pop", { timeout: 3000 })
      .catch(() => null);
    if (was === null) break;
    // Done, as a person would; if the pop-up is redrawn under the pointer while it saves, Escape (which also closes
    // it, spec section 20) rather than waiting out the test's time.
    await open
      .first()
      .getByRole("button", { name: "Done" })
      .click({ timeout: 8000 })
      .catch(() => page.keyboard.press("Escape"));
    await expect(page.locator(`dialog[data-pop="${was}"][open]`)).toHaveCount(0);
    if (was === "look")
      await page
        .locator('dialog[data-pop="home"][open]')
        .waitFor({ timeout: 1000 })
        .catch(() => undefined);
  }
  await expect(open).toHaveCount(0);
}

/**
 * Goes to a stage by its link in the top bar, and waits until it is the one showing. The Brief opens the Design
 * screen with Edit course home, and Look with Cover and icon; Outline, Content and Test open the Design screen.
 */
export async function goStage(page: Page, name: Stage) {
  const top = name === "Review" || name === "Publish" ? name : "Design";
  await closePop(page);
  // Content and Test are an item's editor: their address opens the first item there is, as it always did.
  if (name === "Content" || name === "Test") {
    await saved(page).catch(() => undefined);
    await page.goto(`${builderPath(page)}?stage=${name.toLowerCase()}`);
    await expect(
      page.locator(name === "Content" ? "[data-content-item], [data-start-outline]" : "#content"),
    ).toBeVisible();
    return;
  }
  const link = stages(page).getByRole("link", { name: new RegExp(`^${top}`) });
  // An item's editor is part of Design too: from there the link goes back to the Design screen.
  const want = top.toLowerCase();
  await expect(async () => {
    const now = new URL(page.url()).searchParams.get("stage");
    if ((await link.getAttribute("aria-current")) !== "step" || (now !== want && top === "Design"))
      await link.click({ timeout: 2000 });
    await expect(link).toHaveAttribute("aria-current", "step", {
      timeout: 2000,
    });
    expect(new URL(page.url()).searchParams.get("stage")).toBe(want);
  }).toPass({ timeout: 15_000 });
  if (name === "Brief") await openPop(page, "Edit course home");
  if (name === "Look") await openPop(page, "Cover and icon");
}

/** Opens a pop-up from the course home line: Edit course home, Cover and icon, Outcome map or Preview as a learner. */
export async function openPop(
  page: Page,
  name: "Edit course home" | "Cover and icon" | "Course look" | "Outcome map" | "Preview as a learner",
) {
  const dialog = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await dialog.isVisible())) {
      if (name === "Cover and icon") {
        if (!(await page.getByRole("dialog", { name: "Edit course home" }).isVisible()))
          await page.locator("[data-home-line]").getByRole("button", { name: "Edit course home" }).click();
        await page.locator("#home-icon").click({ timeout: 2000 });
      } else await page.locator("[data-home-line]").getByRole("button", { name }).click({ timeout: 2000 });
    }
    await expect(dialog).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return dialog;
}

/** The address of the builder for the course that is open, without its stage. */
export const builderPath = (page: Page) => new URL(page.url()).pathname;

/**
 * Starts a course from the start screen and names it. `start` is the label of a choice under "Start from scratch"
 * ("Blank course" or "Modules with knowledge checks and a final exam"); templates have a way of their own.
 */
export async function newCourse(page: Page, title: string, start = "Blank course") {
  await page.goto("/admin/courses/new");
  await page.getByLabel("Start from", { exact: true }).selectOption({ label: start });
  await page.getByRole("button", { name: "Start from scratch" }).click();
  await expect(page).toHaveURL(/\/admin\/courses\/[0-9a-f-]{36}\?stage=/);
  await answerStart(page);
  // A new course opens on the Design screen with Edit course home, where the title goes.
  await expect(page.getByRole("dialog", { name: "Edit course home" })).toBeVisible();
  // Typing before the page's scripts have loaded would be lost: wait until the field takes it.
  const field = page.getByLabel("Title", { exact: true });
  await expect(field).toBeEnabled();
  await expect(async () => {
    await field.fill(title);
    await expect(page.locator("#builder-title")).toHaveText(title, {
      timeout: 1500,
    });
  }).toPass({ timeout: 15_000 });
  await saved(page);
  return builderPath(page);
}

/**
 * A new course asks once how it is to be built (docs/features/course-builder.md, section 2): answers it, by
 * default building it yourself.
 */
export async function answerStart(
  page: Page,
  way: "Build it myself" | "Build it with a coach" | "Build it with Claude" = "Build it myself",
) {
  const ask = page.getByRole("dialog", {
    name: "How do you want to build this course?",
  });
  await expect(ask).toBeVisible({ timeout: 15_000 });
  await ask.getByRole("button", { name: new RegExp(`^${way}`) }).click();
  await ask.getByRole("button", { name: "Start building" }).click();
  await expect(ask).toBeHidden();
}

/**
 * Coming back to a course with drafts from Claude waiting, a pop-up says what arrived (DZ10): closes it with Later,
 * which leaves the drafts waiting.
 */
export async function laterArrived(page: Page) {
  const arrived = page.getByRole("dialog", {
    name: /^While you were away, Claude sent/,
  });
  await expect(arrived).toBeVisible({ timeout: 15_000 });
  await arrived.getByRole("button", { name: "Later" }).click();
  await expect(arrived).toBeHidden();
}

/** The toolbar under the builder's top bar. */
export const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Tools" });

const re = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The card of one module on the Design screen, by its title: its own title, or "Module 2" for one with no title of
 * its own (its heading is then "Module 2" alone, and otherwise "Module 2: Its title").
 */
export const part = (page: Page, title: string) =>
  page.locator("article.b-mod").filter({
    has: page.getByRole("heading", {
      name: new RegExp(`(^|: )${re(title)}$`),
    }),
  });

/** An item's row on the Design screen. */
export const row = (page: Page, title: string) =>
  page.locator(".b-it").filter({
    has: page.getByRole("button", { name: new RegExp(`^${re(title)}`) }),
  });

/**
 * Selects a module on the Design screen, by clicking its number: the drag-in bar then adds to it. Its name opens its
 * first item for editing (decision 0092), so the name is not what selects a module that has items.
 */
export async function selectModule(page: Page, partTitle: string) {
  const card = part(page, partTitle).first();
  // A module just renamed takes a moment to show its new name, so wait for it before trying to select it.
  await expect(card).toBeVisible({ timeout: 20_000 });
  const name = card.locator("button.b-modt");
  await expect(async () => {
    if ((await name.getAttribute("aria-pressed")) !== "true")
      await card.locator(".b-modn").first().click({ timeout: 2000 });
    await expect(name).toHaveAttribute("aria-pressed", "true", {
      timeout: 2000,
    });
  }).toPass({ timeout: 15_000 });
  return card;
}

/** The drag-in bar's buttons, those folded into its More included. */
export async function barButton(page: Page, kind: string) {
  const bar = page.getByRole("toolbar", { name: "Add to a module" });
  const tile = bar.getByRole("button", { name: kind, exact: true });
  if (await tile.isVisible()) return tile;
  await bar.locator("#palette-more").click();
  return bar.locator(".b-pmenu").getByRole("button", { name: new RegExp(`^${re(kind)}`) });
}

/** Adds an item of a kind ("Page", "Video", "Document", "Course package", "Knowledge check", "Exam") to a module. */
export async function addItem(page: Page, partTitle: string, kind: string) {
  await goStage(page, "Design");
  const card = await selectModule(page, partTitle);
  const before = await card.locator(".b-it").count();
  await (await barButton(page, kind)).click();
  await expect(card.locator(".b-it")).toHaveCount(before + 1);
}

/** Opens an item's menu on the Design screen and chooses an entry from it. */
export async function itemMenu(page: Page, title: string, entry: string | RegExp) {
  const r = row(page, title).first();
  const menu = r.locator("details:not(.b-pillwrap)");
  await menu.locator("summary").click();
  await expect(menu).toHaveAttribute("open", "");
  await menu.getByRole("button", { name: entry }).click();
}

/** The list of the course's modules in the left panel beside an item's editor, showing. */
export async function partsList(page: Page) {
  const tab = page.getByRole("button", { name: "Modules", exact: true });
  if ((await tab.getAttribute("aria-pressed")) === "false") await tab.click();
  return page.getByRole("navigation", { name: "Modules of the course" });
}

/**
 * Opens an item where it is worked on, from its card on the Design screen: its editor on Content for pages, video,
 * documents and packages, on Test for the rest.
 */
export async function openItem(page: Page, title: string, stage: "Content" | "Test" = "Content") {
  await goStage(page, "Design");
  await row(page, title).first().locator("button.b-itt").click();
  await expect(page.locator(`[data-${stage === "Content" ? "content" : "test"}-item]`)).toContainText(title);
}

/** Adds a page to a part, opens it in Content and types into its first block. */
export async function addPage(page: Page, partTitle: string, text: string, title = "New page") {
  await addItem(page, partTitle, "Page");
  await openItem(page, title);
  await page.getByRole("textbox", { name: "Text", exact: true }).first().click();
  await page.keyboard.type(text);
}

/** Opens More in the toolbar's Insert group, with the rarer kinds of block (and those add-ons add). */
export async function addMenu(page: Page) {
  const group = toolbar(page).getByRole("group", { name: "Insert" });
  const more = group.locator("summary", { hasText: "More" });
  const menu = group.locator(".b-tmenu");
  await expect(async () => {
    if (!(await menu.isVisible())) await more.click({ timeout: 2000 });
    await expect(menu).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return menu;
}

/**
 * Inserts a block from the toolbar: after the selected block, or at the end of the page. `name` is the old Add
 * menu's ("Add heading") or the kind's own ("Heading"); kinds not shown in the toolbar are under its More.
 */
export async function addBlock(page: Page, name: string) {
  const kind = name.replace(/^Add /, "").replace(/, from .*$/, "");
  const label = kind.charAt(0).toUpperCase() + kind.slice(1);
  const group = toolbar(page).getByRole("group", { name: "Insert" });
  const button = group.getByRole("button", { name: label, exact: true });
  if ((await button.count()) > 0) {
    await button.first().click();
    return;
  }
  await (await addMenu(page)).getByRole("button", { name: label, exact: true }).click();
}

/** In one column, the buttons in the bar at the foot that open the left panel and the right panel as sheets. */
export const leftPaneButton = (page: Page) => page.locator("#toggle-left");
export const rightPaneButton = (page: Page) => page.locator("#toggle-right");

/**
 * Sets how you build this course, Yourself, Coach or Claude, as the builder remembers it (decision 0076): the way
 * decides what opens first beside an item in its pop-up (its settings, the coach or Claude) and which tab the Design
 * screen's panel opens on. There is no Work with any more: choosing a tab beside an item remembers it, so this sets
 * the same two cookies that does and loads the page again, which keeps its place.
 */
export async function workWith(page: Page, way: "Yourself" | "Coach" | "Claude") {
  const id = builderPath(page).split("/")[3] ?? "";
  const letter = { Yourself: "s", Coach: "c", Claude: "a" }[way];
  await page.evaluate(
    ([course, mark, mode]) => {
      const key = course.replace(/-/g, "").toLowerCase();
      const now = /(?:^|; )kanati-builder-way=([0-9a-z.]*)/.exec(document.cookie)?.[1] ?? "";
      const kept = now.split(".").filter((e) => /^[0-9a-f]{32}[sca]$/.test(e) && !e.startsWith(key));
      // biome-ignore lint/suspicious/noDocumentCookie: the test sets the builder's own preference, as the builder does.
      document.cookie = `kanati-builder-way=${[key + mark, ...kept].join(".")}; path=/; max-age=31536000; samesite=lax`;
      // biome-ignore lint/suspicious/noDocumentCookie: as above.
      document.cookie = `kanati-builder-mode=${mode}; path=/; max-age=31536000; samesite=lax`;
    },
    [id, letter, way === "Claude" ? "ai" : "manual"] as const,
  );
  // A pop-up just closed may not have left the address yet: coming back opens none (an item's stays open).
  const back = new URL(page.url());
  back.searchParams.delete("open");
  await page.goto(back.toString());
  await expect(page.locator("#builder-title")).toBeVisible();
}

/**
 * How far anything in the builder runs past its space sideways, in pixels: the window, the workspace, the top bar
 * and each pane. The builder fills the window and each pane scrolls inside itself, so content too wide for a pane
 * shows there, not on the window. (The bar under a page is as wide as what it holds, to a fraction of a pixel, so
 * it is measured by its controls where it is tested, not here.)
 */
export const builderOverflow = (page: Page) =>
  page.evaluate(() => {
    const over = (selector: string) => {
      const el = document.querySelector(selector);
      return el ? el.scrollWidth - el.clientWidth : 0;
    };
    return Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      ...[".cv", "#builder-bar", "#builder-tools", ".b-rail", "#content", ".b-board", ".b-panel"].map(over),
    );
  });

/** The field of one outcome in the Brief, counting from 1. */
export const outcome = (page: Page, n: number) =>
  page.getByRole("textbox", { name: `Outcome ${n}`, exact: true });

/** Opens the More menu in the builder's top bar and chooses from it. */
export async function more(page: Page, entry: string | RegExp) {
  // The top bar is out of reach while a pop-up is open over the Design screen.
  await closePop(page);
  const menu = page.locator("#builder-bar details").last();
  await menu.locator("summary").click();
  await menu.getByRole("button", { name: entry }).click();
}

/**
 * Fills in what the readiness list asks of a blank course: a summary, an outcome, who can see it, and a page
 * with something on it. `partTitle` is the course's one part.
 */
export async function makeReady(page: Page, partTitle = "Module 1") {
  await goStage(page, "Brief");
  await page.getByLabel("Summary", { exact: true }).fill("Plan and carry out work at height safely.");
  await page.getByRole("button", { name: "Add an outcome" }).click();
  await outcome(page, 1).fill("Choose the right access equipment");
  await goStage(page, "Publish");
  await page.getByLabel("Who can see it").selectOption("everyone");
  await addPage(page, partTitle, "Plan, check, then climb.");
  await saved(page);
}

/** Sends the course for review to the named reviewers, from the Review stage. */
export async function sendForReview(page: Page, reviewers: string[]) {
  await goStage(page, "Review");
  for (const name of reviewers) {
    await page.getByLabel("Add a reviewer").fill(name);
    await page.getByRole("button", { name: new RegExp(`^Add ${re(name)}`) }).click();
  }
  await page.getByRole("button", { name: "Send to the reviewers" }).click();
}

/**
 * Chooses the width Preview shows the course at. A click before the page's scripts have loaded does nothing, so
 * it is tried again.
 */
export async function previewWidth(page: Page, name: "Computer" | "Tablet" | "Phone") {
  const button = page.getByRole("button", { name, exact: true });
  await expect(async () => {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click({ timeout: 2000 });
    await expect(button).toHaveAttribute("aria-pressed", "true", {
      timeout: 2000,
    });
  }).toPass({ timeout: 15_000 });
}

/**
 * Opens a module's settings from its menu on the Design screen (decision 0074), as the right panel no longer holds
 * them: the pop-up, with Module title, Introduction, You can now and Opens.
 */
export async function moduleSettings(page: Page, title: string) {
  await goStage(page, "Design");
  const card = part(page, title).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  const menu = card.locator(".b-modh details");
  await menu.locator("summary").click();
  await menu.getByRole("button", { name: "Module settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Module settings" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Renames a module from its settings, and closes them. */
export async function renameModule(page: Page, from: string, to: string) {
  const dialog = await moduleSettings(page, from);
  await dialog.getByLabel("Module title").fill(to);
  await closePop(page);
  await expect(part(page, to)).toHaveCount(1);
}

/** Adds a module at the end with "Add a module", and names it. */
export async function addModule(page: Page, title: string) {
  await goStage(page, "Design");
  const before = await page.locator("article.b-mod").count();
  await page.getByRole("button", { name: "Add a module", exact: true }).click();
  await expect(page.locator("article.b-mod")).toHaveCount(before + 1);
  await renameModule(page, `Module ${before + 1}`, title);
}

/**
 * Opens one of the course's settings on the Design screen, if it is closed: each is a line that opens in place, and
 * opening one closes the one that was open (decision 0088).
 */
export async function openSetting(
  page: Page,
  name: "Course size" | "Order" | "Complete when" | "Certificate" | "New versions",
) {
  const row = page.locator("[data-design-settings] details.b-sline").filter({
    has: page.locator("summary .b-slinen", { hasText: new RegExp(`^${name}$`) }),
  });
  if (!(await row.evaluate((d) => (d as HTMLDetailsElement).open))) await row.locator("summary").click();
  return row;
}

/** Opens Checks on the Design screen, where what is left to put right before review is listed, each with Fix. */
export async function openChecks(page: Page) {
  await goStage(page, "Design");
  await closePop(page);
  await page.locator("#right-checks").click();
}

/** On Review, opens the list of what is left to put right (closed until asked for, decision 0086). */
export async function showLeft(page: Page) {
  const list = page.locator("[data-ready-list]");
  if ((await list.getAttribute("open")) === null) await list.locator("summary").click();
}
