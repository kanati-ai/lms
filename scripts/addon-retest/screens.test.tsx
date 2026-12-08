import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { screens } from "virtual:kanati-addons/screens";
import { addons } from "virtual:kanati-addons/server";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it } from "vitest";
import type { AddonScreens } from "../../app/config/addon-interface";

/**
 * The accessibility check of an add-on sent in to the catalogue (decision 29): each screen it draws is drawn with
 * the data in its `examples.json` (by the screen's name, such as "AdminPage" or "Blocks.flip.View"; an empty object
 * where none is given, a block's `blank` for its form), inside the page's frame, and checked for WCAG 2.2 A and AA
 * faults: names, labels, roles, structure and any colours it sets itself. It is drawn without the site's styles, so
 * the sizes of controls are left to the product's own classes and to the review. Each fault is reported on a line starting "Accessibility:", which app/server/addon-check.ts reads.
 */
const dir = process.env.KANATI_RETEST_ADDONS as string;
const id = process.env.KANATI_RETEST_ID as string;

function examples(): Record<string, unknown> {
  const folder = readdirSync(dir).find((f) => f === id.replace("/", "--"));
  try {
    return JSON.parse(readFileSync(join(dir, folder ?? "", "examples.json"), "utf8"));
  } catch {
    return {};
  }
}

type Drawn = { name: string; element: () => React.ReactElement };

function drawnScreens(s: AddonScreens, given: Record<string, unknown>): Drawn[] {
  const out: Drawn[] = [];
  const data = (name: string, fallback: unknown = {}) => (name in given ? given[name] : fallback);
  const page = (name: string, C: ComponentType<{ data: unknown }>) =>
    out.push({ name, element: () => <C data={data(name)} /> });
  if (s.AdminPage) page("AdminPage", s.AdminPage);
  if (s.LearnerPage) page("LearnerPage", s.LearnerPage);
  if (s.DashboardPanel) page("DashboardPanel", s.DashboardPanel);
  for (const [group, parts] of [
    ["AdminPages", s.AdminPages],
    ["LearnerPages", s.LearnerPages],
    ["DashboardPanels", s.DashboardPanels],
  ] as const)
    for (const [key, C] of Object.entries(parts ?? {})) page(`${group}.${key}`, C);
  for (const [key, b] of Object.entries(s.Blocks ?? {})) {
    const Edit = b.Edit;
    const View = b.View;
    const edit = `Blocks.${key}.Edit`;
    const view = `Blocks.${key}.View`;
    out.push({
      name: edit,
      element: () => (
        <Edit
          data={data(edit, b.blank ?? {}) as Record<string, unknown>}
          onChange={() => {}}
          disabled={false}
          idPrefix={`block-${key}`}
        />
      ),
    });
    out.push({
      name: view,
      element: () => <View data={data(view, b.blank ?? {}) as Record<string, unknown>} />,
    });
  }
  for (const [key, l] of Object.entries(s.Looks ?? {})) {
    const Edit = l.Edit;
    const name = `Looks.${key}.Edit`;
    out.push({
      name,
      element: () => (
        <Edit
          data={data(name) as Record<string, unknown>}
          onChange={() => {}}
          disabled={false}
          idPrefix={`look-${key}`}
        />
      ),
    });
  }
  return out;
}

/** One screen as the site frames it: a page in English with its own main heading. */
function html(name: string, body: string) {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${name}</title></head><body><main><h1>${name}</h1>${body}</main></body></html>`;
}

it("draws every screen with its examples, with no accessibility faults", { timeout: 120_000 }, async () => {
  const [addon] = addons;
  const s = addon ? (screens as Record<string, AddonScreens>)[addon.description.id] : undefined;
  if (!s) return;
  const given = examples();
  const faults: string[] = [];
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    for (const screen of drawnScreens(s, given)) {
      let body: string;
      try {
        const router = createMemoryRouter([{ path: "/", element: screen.element() }]);
        body = renderToStaticMarkup(<RouterProvider router={router} />);
      } catch (e) {
        faults.push(
          `${screen.name} could not be drawn (${e instanceof Error ? e.message : String(e)}). Give an example of its data in examples.json.`,
        );
        continue;
      }
      await page.setContent(html(screen.name, body));
      const found = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        // Drawn without the site's styles, sizes say nothing: the product's own classes give its controls their size.
        .disableRules(["target-size"])
        .analyze();
      for (const v of found.violations)
        faults.push(
          `${screen.name}: ${v.help} (${v.nodes.length === 1 ? "1 place" : `${v.nodes.length} places`}).`,
        );
    }
  } finally {
    await browser.close();
  }
  for (const f of faults) console.log(`Accessibility: ${f}`);
  expect(faults).toEqual([]);
});
