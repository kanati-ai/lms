/**
 * Where a page sits, and Back in the top bar (docs/features/menu-and-page-frame.md, "Back in the top bar";
 * decisions 0026 and 61).
 *
 * The trail says where a page sits. It is worked out the same way on every page: the menu page the address sits
 * under (from the administration menu, the learner menu, the group menu and the account menu), then whatever the
 * page adds through `frame.trail` in its route `handle` (app/lib/frame.ts), then the page itself. A new page gets
 * a trail without doing anything; it declares one only for what the menus cannot know, such as a person's name.
 *
 * Back, beside the page's name in the top bar, leads to the page's parent in that trail (`parentOf`). It never
 * follows where the person came from, so nothing about where people go is kept, in the browser or anywhere else.
 */

/** One step of the trail. The last step is the page being shown and has no address. `self` marks the page itself
 * above one of its parts (a person above their Performance tab). */
export type Crumb = { label: string; to?: string; self?: true };

/** What a page tells the trail about itself (`frame.trail` in its route handle). Every part may be left out. */
export type PageTrail = {
  /** Steps above the menu page, when the trail names the heading it is under (Settings, above Add-ons). */
  above?: Crumb[];
  /** The address of the menu page this page sits under, when its own address does not say (a report reached from Reports). */
  under?: string;
  /** Steps between that menu page and this page, such as the bank a question is in. */
  path?: Crumb[];
  /** The page's own name, when its `title` is not it: a person's name, a course's title. */
  name?: string;
  /** The part of the page being shown, such as a person's Performance tab. Left out on the page's first part. */
  tab?: string;
};

/** A page in one of the menus, with the name the menu gives it. */
export type Place = { label: string; to: string };

/** True when `pathname` is the page at `to` or one of its own pages (the Dashboard and Home match only themselves). */
export function isUnder(pathname: string, to: string): boolean {
  const path = pathOf(to);
  if (path === "/admin") return pathname === "/admin" || pathname === "/admin/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** An address without what follows its question mark. */
export const pathOf = (to: string) => to.split(/[?#]/)[0] || "/";

/**
 * The trail for the page at `pathname`. `title` is the page's name from its handle (already in the organisation's
 * Labels). Returns the steps, the last being the page itself, and the page's name (for another page's Back link).
 */
export function buildTrail({
  pathname,
  places,
  title,
  page = {},
}: {
  pathname: string;
  places: Place[];
  title?: string;
  page?: PageTrail;
}): { steps: Crumb[]; name: string } {
  const section = page.under
    ? places.find((p) => pathOf(p.to) === pathOf(page.under ?? ""))
    : places
        .filter((p) => isUnder(pathname, p.to))
        .sort((a, b) => pathOf(b.to).length - pathOf(a.to).length)[0];
  const atSection = !!section && pathOf(section.to) === pathname && !page.under;
  const name = page.name || (atSection ? section.label : title) || "";
  // A page with no name (one showing an error before its data) has no trail.
  if (!name) return { steps: [], name };
  const steps: Crumb[] = [...(page.above ?? [])];
  if (section && !atSection) steps.push({ label: section.label, to: section.to });
  for (const step of page.path ?? []) {
    const last = steps[steps.length - 1];
    if (last?.to && step.to && pathOf(last.to) === pathOf(step.to)) continue;
    steps.push(step);
  }
  if (page.tab) steps.push({ label: name, to: pathname, self: true }, { label: page.tab });
  else steps.push({ label: name });
  return { steps, name };
}

// ---- Steps that several pages share ----

/** Question banks, then the bank itself when there is one: the steps above a bank's own pages. */
export const bankPath = (bank?: { id: string; title: string }): Crumb[] => [
  { label: "Question banks", to: "/admin/courses/banks" },
  ...(bank ? [{ label: bank.title, to: `/admin/courses/banks/${bank.id}` }] : []),
];

/**
 * The trail of a page reached from the Integrations home (decision 47): Settings, then Integrations, then any steps
 * given, then the page. The menu lists Integrations, not these pages, so each says it sits under it.
 */
export function integrationsTrail(path: Crumb[] = [], name?: string): PageTrail {
  return {
    above: [{ label: "Settings", to: "/admin/settings" }],
    under: "/admin/integrations",
    path,
    ...(name ? { name } : {}),
  };
}

/** The course in the builder: the step above each of a course's own pages (its learners, its review). */
export const courseStep = (course: { id: string; title: string }): Crumb => ({
  label: course.title || "Untitled course",
  to: `/admin/courses/${course.id}`,
});

// ---- Back: the page's parent ----

/**
 * A heading of the administration menu that stands for its pages as their parent: People for Groups and Profile
 * fields, Courses for Reviews, Settings for each of its pages. `to` is where Back leads for it; `pages` are the
 * addresses listed under it, the first being the heading's own page. `list` marks a heading whose pages have a list
 * of their own beside them (Settings), which a phone shows as a screen by itself at the page's own address with
 * `?list=1`, the page being left marked in it.
 */
export type Heading = { label: string; to: string; pages: string[]; list?: true };

/**
 * Where Back leads: a step of the trail, or a heading. `phoneTo` is where it leads on a phone when that differs (the
 * list of Settings pages); `phone` when it is offered on a phone only.
 */
export type Parent = { label: string; to: string; phoneTo?: string; phone?: true };

/**
 * Where Back leads from the page at `pathname` (decision 61): always the page's parent where the menus and the trail
 * place it, never wherever the person came from, so it means the same thing every time. That is the closest step
 * above the page in its trail with a page of its own (a person's page leads to People, a question to its bank; a
 * tab of a page leads above the page, not to its first tab). A step that names a heading rather than its first page
 * ("Settings" above Add-ons) leads where the heading does. A page with nothing above it in its trail leads to the
 * heading it is listed under, when that heading stands for it (Groups to People, Security alerts to Settings). The
 * heading's own first page has nothing above it, except on a phone, where a heading with a list of its own
 * (Settings) is that list. Null when there is nowhere to go up to (Home, Learning, People, the Dashboard).
 */
export function parentOf(steps: Crumb[], pathname: string, headings: Heading[] = []): Parent | null {
  const up = (h: Heading): Parent => ({
    label: h.label,
    to: h.to,
    ...(h.list ? { phoneTo: `${pathname}?list=1` } : {}),
  });
  for (let i = steps.length - 2; i >= 0; i--) {
    const s = steps[i];
    if (!s?.to || s.self) continue;
    const to = pathOf(s.to);
    const heading = headings.find((h) => h.label === s.label && pathOf(h.pages[0] ?? "") === to);
    return heading ? up(heading) : { label: s.label, to: s.to };
  }
  const listed = headings.find((h) => h.pages.some((p) => pathOf(p) === pathname));
  if (!listed) return null;
  if (pathOf(listed.pages[0] ?? "") !== pathname) return up(listed);
  // The heading's own first page: up only to a list of its own, which a phone shows by itself.
  return listed.list ? { label: listed.label, to: `${pathname}?list=1`, phone: true } : null;
}

/**
 * What a signed-in session leaves in the tab's storage (ASVS 8.2.3): everything in its session storage, and in the
 * device's own storage everything except display choices (light or dark, text size, menus open or closed, rows
 * per page, tours seen). Called when the person signs out, and by any page shown signed out.
 */
export function forgetAll(win: Pick<Window, "sessionStorage" | "localStorage"> | undefined) {
  safely(() => win?.sessionStorage.clear());
  safely(() => {
    const local = win?.localStorage;
    if (!local) return;
    const keys = Array.from({ length: local.length }, (_, i) => local.key(i)).filter((k): k is string => !!k);
    for (const k of keys) if (!DISPLAY_CHOICE.test(k)) local.removeItem(k);
  });
}

function safely<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}

/** Keys in the device's storage that hold display choices only, never anything about a person. */
export const DISPLAY_CHOICE =
  /^oslms\.(theme|textSize|reduceMotion|menu\.|panel\.|rail\.|course\.contents|review\.|size\.|demo\.tours$)/;
