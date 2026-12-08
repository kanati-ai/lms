import { escapeHtml } from "./markdown.ts";
import {
  AREA_IDS,
  AREAS,
  type Feature,
  innerStatus,
  LEVEL_NAMES,
  LEVELS,
  type Level,
  type LevelStatus,
  levelStatus,
  OUTPUT_NAMES,
  type Page,
  pageKind,
  pagesOf,
  pageTarget,
} from "./model.ts";
import { isBuilt, ROADMAP_STATUS_WORDS, ROADMAP_STATUSES, type RoadmapItem } from "./roadmap.ts";
import type { GuideLite } from "./sources.ts";

/**
 * The documentation map page (`npm run docs:map -- --out <file>`): one self-contained page with every feature
 * against the six levels, each cell done, a gap, not applicable or hidden until the Integrations package is
 * released, with the counts and a filter by area. It works on a phone and in light and dark.
 *
 * Given the roadmap (read from its folder when the page is made, never stored in this repository), it has a second
 * view, Roadmap features: every roadmap item with its phase and status, the feature it belongs to and that
 * feature's six levels, or "Not built yet".
 */

const STATUS_WORDS: Record<LevelStatus, string> = {
  done: "Written",
  gap: "To write",
  "not-applicable": "Not needed",
  hidden: "Hidden until release",
};

const KIND_WORDS: Record<ReturnType<typeof pageKind>, string> = {
  guide: "Guide",
  doc: "Document",
  api: "API",
  website: "Website",
  tests: "Tests",
};

function pageLine(p: Page, guides: GuideLite[]) {
  const target = pageTarget(p);
  const g = "guide" in p ? guides.find((x) => x.id === p.guide) : undefined;
  const label = g
    ? `${target}: ${g.title.replace(/\*\*/g, "")}`
    : "tests" in p
      ? `Test plan section ${target}`
      : target;
  return `<li><span class="pk">${KIND_WORDS[pageKind(p)]}</span> ${escapeHtml(label)} <span class="po">${p.published
    .map((o) => OUTPUT_NAMES[o])
    .join(", ")}</span></li>`;
}

function cell(f: Feature, level: Level, guides: GuideLite[]) {
  const status = levelStatus(f, level);
  const l = f.levels[level];
  const pages = pagesOf(f, level);
  const inner = l === "not-applicable" ? "not-applicable" : l.gap ? "gap" : "done";
  const count = pages.length ? ` · ${pages.length}` : "";
  const words = status === "hidden" ? `Hidden · ${STATUS_WORDS[inner].toLowerCase()}` : STATUS_WORDS[status];
  const detail =
    l === "not-applicable"
      ? ""
      : `<ul class="pl">${pages.map((p) => pageLine(p, guides)).join("")}</ul>${l.gap ? `<p class="gn"><strong>Needed:</strong> ${escapeHtml(l.gap)}</p>` : ""}`;
  return `<td class="c ${status}" data-status="${status}"><span class="lv">${LEVEL_NAMES[level]}</span>${
    detail
      ? `<details><summary><span class="st">${words}${count}</span></summary>${detail}</details>`
      : `<span class="st">${words}</span>`
  }</td>`;
}

/**
 * The two views as tabs (shown only when the script runs, so without it both views are on the page), opened from
 * the address with #roadmap, and the roadmap view's filters.
 */
const ROADMAP_SCRIPT = `
<script>
(function () {
  var list = document.querySelector(".tabs"), tabs = [].slice.call(list.querySelectorAll('[role="tab"]'));
  function select(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
    history.replaceState(null, "", tab.id === "tab-features" ? "#topics" : location.pathname + location.search);
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { select(t, false); });
    t.addEventListener("keydown", function (e) {
      var to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
      if (to === null) return;
      e.preventDefault();
      select(tabs[(to + tabs.length) % tabs.length], true);
    });
  });
  list.hidden = false;
  select(location.hash === "#topics" ? tabs[1] : tabs[0], false);

  var phase = document.getElementById("rphase"), status = document.getElementById("rstatus"), shown = document.getElementById("rshown");
  var rows = [].slice.call(document.querySelectorAll("#view-roadmap tbody tr"));
  function apply() {
    var n = 0, s = status.value;
    rows.forEach(function (r) {
      var ok = (!phase.value || r.dataset.phase === phase.value) &&
        (!s || (s === "docs-gap" ? r.dataset.docs === "gap" : s === "docs-full" ? r.dataset.docs === "full" : r.dataset.rstatus === s));
      r.hidden = !ok; if (ok) n++;
    });
    shown.textContent = n + (n === 1 ? " feature shown" : " features shown");
  }
  phase.addEventListener("change", apply); status.addEventListener("change", apply);
})();
</script>`;

/** Fully documented: no level of the feature has a gap (the Integrations package counted as if released). */
export const fullyDocumented = (f: Feature) => LEVELS.every((l) => innerStatus(f, l) !== "gap");

function roadmapView(features: Feature[], items: RoadmapItem[]): string {
  const owner = (id: number) => features.find((f) => f.roadmap.includes(id));
  const phases = [...new Set(items.map((i) => i.phase))].sort();
  const sorted = [...items].sort((a, b) => phases.indexOf(a.phase) - phases.indexOf(b.phase));
  const built = items.filter((i) => isBuilt(i.status));
  const full = built.filter((i) => {
    const f = owner(i.id);
    return f !== undefined && fullyDocumented(f);
  }).length;
  const by = (s: RoadmapItem["status"]) => items.filter((i) => i.status === s).length;

  const rows = sorted
    .map((i) => {
      const f = owner(i.id);
      const builtNow = isBuilt(i.status);
      const docs = builtNow && f ? (fullyDocumented(f) ? "full" : "gap") : "";
      const featureCell = f
        ? `<span class="fn">${escapeHtml(f.name)}</span><span class="fa">${escapeHtml(AREAS[f.area])}${f.integrations ? " · Integrations package" : ""}${builtNow ? "" : " · to extend when built"}</span>`
        : `<span class="muted">No topic yet</span>`;
      const levels =
        builtNow && f
          ? LEVELS.map((l) => {
              const status = levelStatus(f, l);
              const words =
                status === "hidden"
                  ? `Hidden · ${STATUS_WORDS[innerStatus(f, l)].toLowerCase()}`
                  : STATUS_WORDS[status];
              return `<td class="c ${status}" data-level="${status}"><span class="lv">${LEVEL_NAMES[l]}</span><span class="st">${words}</span></td>`;
            }).join("")
          : `<td class="c nb" colspan="${LEVELS.length}"><span class="lv">Documentation</span><span class="st">Not built yet</span></td>`;
      return `<tr data-phase="${escapeHtml(i.phase)}" data-rstatus="${i.status}" data-docs="${docs}">
<th scope="row"><span class="ri">Item ${i.id}</span><span class="fn">${escapeHtml(i.text)}</span>${i.note ? `<span class="fs">${escapeHtml(i.note)}</span>` : ""}</th>
<td class="m"><span class="lv">Phase</span>Phase ${escapeHtml(i.phase)}<span class="fa">${escapeHtml(i.area)}</span></td>
<td class="m"><span class="lv">Status</span><span class="rs ${i.status}">${ROADMAP_STATUS_WORDS[i.status]}</span></td>
<td class="m mf"><span class="lv">Topic</span>${featureCell}</td>
${levels}
</tr>`;
    })
    .join("\n");

  return `<section class="card" aria-labelledby="rcounts-h">
  <h2 id="rcounts-h">Roadmap features</h2>
  <div class="counts">
    ${ROADMAP_STATUSES.map((s) => `<p class="count r-${s}"><b>${by(s)}</b>${ROADMAP_STATUS_WORDS[s]}</p>`).join("\n    ")}
    <p class="count docs"><b>${full} of ${built.length}</b>Built features fully documented</p>
  </div>
  <p class="muted">Each built roadmap feature belongs to one documentation topic, and is fully documented when that topic has every page its readers need. A feature not built yet shows the topic it will join, when that is known.</p>
</section>
<section class="card" aria-labelledby="road-h">
  <h2 id="road-h">Every roadmap feature</h2>
  <div class="tools">
    <label for="rphase">Phase</label>
    <select id="rphase"><option value="">Every phase</option>${phases.map((p) => `<option value="${escapeHtml(p)}">Phase ${escapeHtml(p)}</option>`).join("")}</select>
    <label for="rstatus">Showing</label>
    <select id="rstatus"><option value="">Every feature</option>${ROADMAP_STATUSES.map((s) => `<option value="${s}">${ROADMAP_STATUS_WORDS[s]}</option>`).join("")}<option value="docs-gap">Built, with pages to write</option><option value="docs-full">Built and fully documented</option></select>
    <p id="rshown" role="status" class="muted">${items.length} features shown</p>
  </div>
  <div class="tablewrap" tabindex="0" role="region" aria-label="Roadmap features table">
  <table class="rm">
    <caption class="muted" style="text-align:left;padding:8px 10px">Every roadmap feature, its documentation topic and that topic's pages for each kind of reader.</caption>
    <thead><tr><th scope="col">Roadmap feature</th><th scope="col">Phase</th><th scope="col">Status</th><th scope="col">Documentation topic</th>${LEVELS.map((l) => `<th scope="col">${LEVEL_NAMES[l]}</th>`).join("")}</tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
  </div>
</section>`;
}

export function mapPage(
  features: Feature[],
  guides: GuideLite[],
  opts: { version: string; date: string; roadmap?: RoadmapItem[] },
): string {
  const roadmap = opts.roadmap;
  const sorted = [...features].sort(
    (a, b) => AREA_IDS.indexOf(a.area) - AREA_IDS.indexOf(b.area) || a.name.localeCompare(b.name, "en-GB"),
  );
  const cells = sorted.flatMap((f) => LEVELS.map((l) => levelStatus(f, l)));
  const total = (s: LevelStatus) => cells.filter((c) => c === s).length;
  const builtItems = roadmap ? roadmap.filter((i) => isBuilt(i.status)) : [];
  const builtCount = builtItems.length;
  const fullCount = builtItems.filter((i) => {
    const f = features.find((x) => x.roadmap.includes(i.id));
    return f !== undefined && fullyDocumented(f);
  }).length;
  const pageCount = features.reduce((n, f) => n + LEVELS.reduce((m, l) => m + pagesOf(f, l).length, 0), 0);
  const gapsByLevel = LEVELS.map((l) => ({
    l,
    n: features.filter((f) => levelStatus(f, l) === "gap").length,
  }));
  const screenGaps = features.reduce((n, f) => n + f.screens.filter((s) => s.gap).length, 0);
  const screensDone = features.reduce((n, f) => n + f.screens.filter((s) => s.guides).length, 0);
  const areas = AREA_IDS.filter((a) => features.some((f) => f.area === a));

  const rows = sorted
    .map(
      (f) => `<tr data-area="${f.area}"${f.integrations ? ' data-hidden=""' : ""}>
<th scope="row"><span class="fn">${escapeHtml(f.name)}</span><span class="fa">${escapeHtml(AREAS[f.area])}${f.integrations ? " · Integrations package" : ""}</span><span class="fs">${escapeHtml(f.summary)}</span>${
        f.screens.length
          ? `<span class="fsc">Screens: ${f.screens.filter((s) => s.guides).length} of ${f.screens.length} open Help on a guide</span>`
          : ""
      }</th>
${LEVELS.map((l) => cell(f, l, guides)).join("\n")}
</tr>`,
    )
    .join("\n");

  return `<html lang="en-GB">
<title>Kanati LMS Documentation Map</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Every Kanati LMS feature against the six levels of documentation: what exists, where it is published and what is still to write.">
<style>
:root {
  /* Layout: one column; the counts, then the filter, then every feature against the six levels (cards on phones) */
  --ground: #edf2fa; --card: #ffffff; --ink: #14171f; --muted: #5a6273; --line: #d9e0ec;
  --accent: #0753c0; --accent-soft: #e3edfd;
  --done: #1a7a43; --done-soft: #e2f4e9; --gap: #9a5b00; --gap-soft: #fbefdc; --na: #5f6778; --na-soft: #eef1f6; --hid: #6d43b5; --hid-soft: #efe7fb;
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --ground: #131316; --card: #1e1e22; --ink: #eceef3; --muted: #a0a6b4; --line: #30323a;
  --accent: #4c97ff; --accent-soft: #1b2a44;
  --done: #5fd08e; --done-soft: #17301f; --gap: #f0a83c; --gap-soft: #3a2a12; --na: #a3a9b6; --na-soft: #26272d; --hid: #c2a3f7; --hid-soft: #2c2240;
  color-scheme: dark; } }
:root[data-theme="dark"] {
  --ground: #131316; --card: #1e1e22; --ink: #eceef3; --muted: #a0a6b4; --line: #30323a;
  --accent: #4c97ff; --accent-soft: #1b2a44;
  --done: #5fd08e; --done-soft: #17301f; --gap: #f0a83c; --gap-soft: #3a2a12; --na: #a3a9b6; --na-soft: #26272d; --hid: #c2a3f7; --hid-soft: #2c2240;
  color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--ground); color: var(--ink); font: 15px/1.5 var(--font); }
.wrap { max-width: 1240px; margin: 0 auto; padding-block: 28px 64px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); display: grid; gap: 20px; }
h1, h2 { margin: 0; text-wrap: balance; letter-spacing: -0.01em; }
h1 { font-size: 2rem; line-height: 1.1; font-weight: 700; }
h2 { font-size: 1.15rem; font-weight: 650; }
p { margin: 0; }
.muted { color: var(--muted); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 18px; display: grid; gap: 12px; min-width: 0; }
header.top { background: var(--card); border: 1px solid var(--line); border-radius: 22px; padding: 24px 22px; display: grid; gap: 8px; }
.facts { display: flex; flex-wrap: wrap; gap: 8px; }
.fact { font-size: .82rem; padding: 4px 11px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.count { border-radius: 14px; padding: 12px 14px; border: 1px solid var(--line); }
.count b { display: block; font-size: 1.6rem; line-height: 1.1; }
.key { display: grid; gap: 8px; margin: 12px 0 0; }
.key div { display: grid; grid-template-columns: minmax(9rem, max-content) minmax(0, 1fr); gap: 12px; align-items: center; }
.key dt { padding: 6px 10px; font-weight: 600; }
.key dd { margin: 0; }
@media (max-width: 520px) { .key div { grid-template-columns: 1fr; gap: 4px; } }
.count.done { background: var(--done-soft); color: var(--done); } .count.gap { background: var(--gap-soft); color: var(--gap); }
.count.not-applicable { background: var(--na-soft); color: var(--na); } .count.hidden { background: var(--hid-soft); color: var(--hid); }
.bylevel { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: .85rem; color: var(--muted); }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
.tools label { font-weight: 600; }
select { font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; min-height: 44px; max-width: 100%; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tablewrap { overflow-x: auto; }
table { width: 100%; border-collapse: separate; border-spacing: 0; background: var(--card); border: 1px solid var(--line); border-radius: 18px; }
thead th { position: sticky; top: 0; background: var(--card); font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); text-align: left; padding: 10px; border-bottom: 1px solid var(--line); }
tbody th, td { padding: 10px; border-bottom: 1px solid var(--line); vertical-align: top; text-align: left; }
tbody tr:last-child > * { border-bottom: 0; }
tbody th { font-weight: 400; min-width: 220px; max-width: 300px; }
.fn { display: block; font-weight: 650; }
.fa, .fsc { display: block; font-size: .8rem; color: var(--muted); }
.fs { display: block; font-size: .85rem; color: var(--muted); margin-top: 2px; }
td.c { min-width: 118px; }
.st { display: inline-block; font-size: .8rem; font-weight: 650; padding: 3px 9px; border-radius: 999px; }
.done .st { background: var(--done-soft); color: var(--done); } .gap .st { background: var(--gap-soft); color: var(--gap); }
.not-applicable .st { background: var(--na-soft); color: var(--na); } .hidden .st { background: var(--hid-soft); color: var(--hid); }
details summary { cursor: pointer; list-style: none; min-height: 24px; }
details summary::-webkit-details-marker { display: none; }
details[open] summary { margin-bottom: 6px; }
.pl { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; font-size: .8rem; }
.pl li { overflow-wrap: anywhere; }
.pk { font-weight: 650; }
.po { display: block; color: var(--muted); }
.gn { font-size: .8rem; margin-top: 6px; overflow-wrap: anywhere; }
.lv { display: none; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: .85rem; }
tr[hidden] { display: none; }
.tabs { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; background: var(--card); border: 1px solid var(--line); border-radius: 999px; width: fit-content; max-width: 100%; }
.tabs[hidden], .view[hidden] { display: none; }
.tabs button { font: inherit; font-weight: 600; color: var(--muted); background: none; border: 0; border-radius: 999px; padding: 8px 18px; min-height: 44px; cursor: pointer; }
.tabs button[aria-selected="true"] { background: var(--accent-soft); color: var(--accent); }
.view { display: grid; gap: 20px; min-width: 0; }
.ri { display: block; font-size: .8rem; font-weight: 600; color: var(--muted); }
.rm thead th { letter-spacing: .02em; padding-inline: 7px; }
.rm tbody th, .rm td { padding-inline: 7px; }
.rm tbody th { min-width: 196px; max-width: 300px; }
.rm td.m { min-width: 76px; } .rm td.mf { min-width: 130px; } .rm td.c { min-width: 88px; }
.rs { display: inline-block; font-size: .8rem; font-weight: 650; padding: 3px 9px; border-radius: 999px; }
.rs.done, .count.r-done { background: var(--done-soft); color: var(--done); }
.rs.part, .count.r-part { background: var(--accent-soft); color: var(--accent); }
.rs.not, .rs.moved, .count.r-not, .count.r-moved { background: var(--na-soft); color: var(--na); }
.rs.moved { outline: 1px dashed var(--na); outline-offset: -1px; }
.nb .st { background: none; color: var(--muted); border: 1px dashed var(--muted); }
@media (max-width: 860px) {
  caption { display: block; }
  .rm tbody th { max-width: none; min-width: 0; }
  .rm td.mf, .rm td.nb { grid-column: 1 / -1; }
  .rm td.m { border-bottom: 1px solid var(--line); }
  .rm td.m:nth-of-type(2) { border-left: 1px solid var(--line); }
}
@media (max-width: 420px) { .rm td.m:nth-of-type(2) { border-left: 0; } }
@media (max-width: 860px) {
  .tablewrap { overflow: visible; }
  table, thead, tbody, tr, th, td { display: block; }
  table { background: none; border: 0; }
  thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  tbody { display: grid; gap: 12px; }
  tbody tr { background: var(--card); border: 1px solid var(--line); border-radius: 16px; display: grid; grid-template-columns: 1fr 1fr; }
  tbody tr[hidden] { display: none; }
  tbody th { grid-column: 1 / -1; max-width: none; min-width: 0; border-bottom: 1px solid var(--line); }
  td.c { min-width: 0; border-bottom: 1px solid var(--line); }
  td.c:nth-of-type(odd) { border-left: 1px solid var(--line); }
  .lv { display: block; font-size: .75rem; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; }
}
@media (max-width: 420px) { tbody tr { grid-template-columns: 1fr; } td.c:nth-of-type(odd) { border-left: 0; } }
</style>
<div class="wrap">
<header class="top">
  <p class="muted">Kanati LMS ${escapeHtml(opts.version)} · ${escapeHtml(opts.date)}</p>
  <h1>Documentation map</h1>
  <p>Every roadmap feature, the documentation topic it belongs to, and which pages each kind of reader has or still needs. The page is rebuilt from the product's own records, so it is always up to date.</p>
  <div class="facts">${roadmap ? `<span class="fact">${roadmap.length} roadmap features</span><span class="fact">${builtCount} built or partly built</span><span class="fact">${fullCount} of those fully documented</span>` : ""}<span class="fact">${total("gap")} pages to write</span><span class="fact">${features.length} documentation topics</span></div>
</header>${
    roadmap
      ? `
<div class="tabs" role="tablist" aria-label="Views" hidden>
  <button type="button" role="tab" id="tab-roadmap" aria-controls="view-roadmap" aria-selected="true">Roadmap features</button>
  <button type="button" role="tab" id="tab-features" aria-controls="view-features" aria-selected="false" tabindex="-1">Documentation topics</button>
</div>`
      : ""
  }
<div class="view" id="view-features"${roadmap ? ' role="tabpanel" aria-labelledby="tab-features"' : ""}>
<section class="card" aria-labelledby="counts-h">
  <h2 id="counts-h">Pages, by topic and reader</h2>
  <div class="counts">
    ${(["done", "gap", "not-applicable", "hidden"] as const).map((s) => `<p class="count ${s}"><b>${total(s)}</b>${STATUS_WORDS[s]}</p>`).join("\n    ")}
  </div>
  <p class="bylevel"><strong>Pages to write, by reader:</strong> ${gapsByLevel.map(({ l, n }) => `<span>${LEVEL_NAMES[l]} ${n}</span>`).join("")}<span>Screens without a guide ${screenGaps}</span></p>
  <p class="muted">Each square is one topic for one kind of reader, for example Reports, for administrators.</p>
  <dl class="key">
    <div><dt class="count done">Written</dt><dd>A page exists for that reader, such as an administrator's how-to for running a report.</dd></div>
    <div><dt class="count gap">To write</dt><dd>That reader needs a page and there is none yet: these are the pages to write.</dd></div>
    <div><dt class="count not-applicable">Not needed</dt><dd>That reader never uses the feature, so no page is needed. Learners never see the Labels setting, for example.</dd></div>
    <div><dt class="count hidden">Hidden until release</dt><dd>The page exists but stays private, because the feature is part of the Integrations, which are not released yet.</dd></div>
  </dl>
</section>
<section class="card" aria-labelledby="grid-h">
  <h2 id="grid-h">Topics by reader</h2>
  <div class="tools">
    <label for="area">Area</label>
    <select id="area"><option value="">Every area</option>${areas.map((a) => `<option value="${a}">${escapeHtml(AREAS[a])}</option>`).join("")}</select>
    <label for="status">Showing</label>
    <select id="status"><option value="">Every topic</option><option value="gap">Topics with pages to write</option><option value="hidden">The Integrations package</option></select>
    <p id="shown" role="status" class="muted">${features.length} topics shown</p>
  </div>
  <div class="tablewrap">
  <table>
    <caption class="muted" style="text-align:left;padding:8px 10px">Select a cell to see its pages, where each is published and what is needed.</caption>
    <thead><tr><th scope="col">Topic</th>${LEVELS.map((l) => `<th scope="col">${LEVEL_NAMES[l]}</th>`).join("")}</tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
  </div>
</section>
</div>${
    roadmap
      ? `
<div class="view" id="view-roadmap" role="tabpanel" aria-labelledby="tab-roadmap">
${roadmapView(features, roadmap)}
</div>`
      : ""
  }
</div>
<script>
(function () {
  var area = document.getElementById("area"), status = document.getElementById("status"), shown = document.getElementById("shown");
  var rows = [].slice.call(document.querySelectorAll("#view-features tbody tr"));
  function apply() {
    var n = 0;
    rows.forEach(function (r) {
      var ok = (!area.value || r.dataset.area === area.value) &&
        (!status.value || (status.value === "hidden" ? r.hasAttribute("data-hidden") : r.querySelector('[data-status="gap"]')));
      r.hidden = !ok; if (ok) n++;
    });
    shown.textContent = n + (n === 1 ? " topic shown" : " topics shown");
  }
  area.addEventListener("change", apply); status.addEventListener("change", apply);
})();
</script>${roadmap ? ROADMAP_SCRIPT : ""}
`;
}
