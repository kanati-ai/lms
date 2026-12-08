import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { escapeHtml, inline, markdown, titleOf } from "./markdown.ts";
import {
  AREAS,
  type Area,
  type Feature,
  LEVEL_LINES,
  LEVEL_NAMES,
  type Level,
  pagesOf,
  type Term,
} from "./model.ts";
import type { GuideLite } from "./sources.ts";

/**
 * The public help site (docs/features/documentation.md, section 5): the in-app guides for levels 1 to 3, in the
 * standard words, the IT pages the map names, and, only with the Integrations package included, the API reference
 * made from docs/api/openapi.yaml. Static files with a search that runs in the browser and no outside scripts.
 */

/** The levels the help site holds; contributors read the repository itself. */
export const SITE_LEVELS: readonly Level[] = ["learners", "staff", "admins", "it", "integrators"];

const KIND_NAMES: Record<string, string> = {
  answer: "Quick answer",
  howto: "How-to",
  explainer: "Explainer",
  reference: "Reference",
};

/** One page the help site will hold, and what it is made from. */
export type PlannedPage = {
  level: Level;
  area: Area;
  feature: string;
  /** In the Integrations package: only in a build with --include-integrations. */
  integrations: boolean;
  source: { guide: string } | { doc: string } | { api: "reference" };
  slug: string;
  title: string;
  summary: string;
};

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/\*\*/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70);

/**
 * What the help site holds: every map page published to it (guides at levels 1 to 3, documents at level 4), and
 * the API reference when any integrator page names the API reference. Without `includeIntegrations` nothing from
 * a feature in the Integrations package is planned, and nor is the API reference.
 */
export function planSite(
  root: string,
  features: Feature[],
  guides: GuideLite[],
  opts: { includeIntegrations: boolean },
): PlannedPage[] {
  const out: PlannedPage[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    if (f.integrations && !opts.includeIntegrations) continue;
    for (const level of SITE_LEVELS)
      for (const p of pagesOf(f, level)) {
        if ("guide" in p && p.published.includes("help-site")) {
          const g = guides.find((x) => x.id === p.guide);
          if (!g || seen.has(`guide:${g.id}`)) continue;
          seen.add(`guide:${g.id}`);
          out.push({
            level,
            area: f.area,
            feature: f.id,
            integrations: f.integrations,
            source: { guide: g.id },
            slug: `${slugify(g.title)}-${g.id.toLowerCase()}`,
            title: g.title.replace(/\*\*/g, ""),
            summary: g.summary.replace(/\*\*/g, ""),
          });
        } else if ("doc" in p && p.published.includes("help-site")) {
          const file = p.doc.split("#")[0] ?? p.doc;
          if (seen.has(`doc:${file}`)) continue;
          seen.add(`doc:${file}`);
          const text = readFileSync(join(root, file), "utf8");
          const title = titleOf(text) || file;
          const firstPara = text
            .split("\n\n")
            .find((b) => b.trim() && !b.startsWith("#") && !b.startsWith(">"))
            ?.replace(/\s+/g, " ")
            .replace(/[`*]/g, "")
            .trim();
          out.push({
            level,
            area: f.area,
            feature: f.id,
            integrations: f.integrations,
            source: { doc: file },
            slug: slugify(title),
            title,
            summary: (firstPara ?? "").slice(0, 220),
          });
        } else if ("api" in p && p.published.includes("api-reference") && !seen.has("api")) {
          seen.add("api");
          out.push({
            level: "integrators",
            area: f.area,
            feature: f.id,
            integrations: f.integrations,
            source: { api: "reference" },
            slug: "api-reference",
            title: "API reference",
            summary: "Every address other systems call, and every webhook event the site sends.",
          });
        }
      }
  }
  if (!opts.includeIntegrations) return out.filter((p) => !p.integrations && !("api" in p.source));
  return out;
}

/** Where a planned page is written, from the site's root. */
export const pagePath = (p: PlannedPage) => `${p.level}/${p.slug}/index.html`;

/* ------------------------------------------------------------------------------------------------------------ */

const CSS = `:root{
  /* Layout: a top bar with the name, search and theme; then a level's areas and pages; one column on phones */
  color-scheme:light;
  --bg:#FAF8F5;--bg2:#F1EDE7;--card:#FFFFFF;--line:#E3DED6;--ink:#1B1A18;--ink2:#56524C;--ink3:#6B665F;
  --accent:#B24716;--accent-soft:#FBEDE4;--focus:#B24716;--code:#F3EFE9;
  --sans:'DM Sans','Helvetica Neue',Helvetica,Arial,system-ui,sans-serif;--mono:ui-monospace,'SF Mono',Menlo,Consolas,monospace;
}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;
  --bg:#0D0D10;--bg2:#131317;--card:#17171B;--line:#2A2A30;--ink:#F3F0EA;--ink2:#B4B0A9;--ink3:#A29E97;
  --accent:#F0915F;--accent-soft:#2A1A12;--focus:#EE7A45;--code:#1E1E23}}
:root[data-theme="dark"]{color-scheme:dark;
  --bg:#0D0D10;--bg2:#131317;--card:#17171B;--line:#2A2A30;--ink:#F3F0EA;--ink2:#B4B0A9;--ink3:#A29E97;
  --accent:#F0915F;--accent-soft:#2A1A12;--focus:#EE7A45;--code:#1E1E23}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-underline-offset:2px}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:2px solid var(--focus);outline-offset:3px;border-radius:4px}
.skip{position:absolute;left:-999px;top:8px;background:var(--card);color:var(--ink);padding:8px 14px;border-radius:8px;z-index:9}
.skip:focus{left:16px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}
.wrap{max-width:1040px;margin:0 auto;padding:0 max(16px,env(safe-area-inset-left,0px)) 0 max(16px,env(safe-area-inset-right,0px))}
header.bar{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
header.bar .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding-top:12px;padding-bottom:12px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font-weight:600;letter-spacing:-.01em}
.brand .mark{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#F08A5B,#E0682F);color:#160B05;font-weight:700;font-size:15px}
.brand small{font-weight:500;color:var(--ink2)}
.ver{font:500 12px var(--mono);letter-spacing:.06em;color:var(--ink2);border:1px solid var(--line);border-radius:99px;padding:3px 9px}
.find{flex:1 1 260px;position:relative;min-width:0}
.find input{width:100%;font:inherit;font-size:15px;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:9px 12px;min-height:44px}
.find input:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
.results{position:absolute;left:0;right:0;top:calc(100% + 6px);background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.18);max-height:60vh;overflow:auto;padding:6px;margin:0;list-style:none}
.results[hidden]{display:none}
.results a{display:block;padding:9px 11px;border-radius:9px;text-decoration:none;color:var(--ink)}
.results a:hover,.results a:focus-visible{background:var(--accent-soft)}
.results small{display:block;color:var(--ink2)}
.theme{font:inherit;font-size:14px;color:var(--ink);background:transparent;border:1px solid var(--line);border-radius:99px;padding:0 14px;min-height:44px;cursor:pointer}
main{padding:28px 0 64px}
h1{font-size:clamp(28px,4.2vw,42px);line-height:1.1;letter-spacing:-.03em;margin:0 0 10px;text-wrap:balance}
h2{font-size:22px;letter-spacing:-.02em;margin:34px 0 10px;text-wrap:balance}
h3{font-size:18px;margin:26px 0 8px}
h4,h5,h6{font-size:16px;margin:20px 0 6px}
p,ul,ol{margin:0 0 12px}
.lead{font-size:18px;color:var(--ink2);max-width:680px}
.meta{font-size:14px;color:var(--ink2);margin-bottom:18px}
.crumbs{font-size:14px;color:var(--ink2);margin-bottom:14px}
.crumbs a{color:var(--ink2)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;margin:18px 0 0;padding:0;list-style:none}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px}
.card a.big{font-weight:600;font-size:18px;color:var(--ink);text-decoration:none}
.card a.big:hover{color:var(--accent)}
.card p{color:var(--ink2);margin:6px 0 0;font-size:15px}
.list{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.list li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.list a{font-weight:600}
.list p{margin:2px 0 0;color:var(--ink2);font-size:15px}
.kind{display:inline-block;font:500 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink2);margin-left:6px}
.steps{list-style:none;padding:0;counter-reset:s;display:grid;gap:14px}
.steps li{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px 18px}
.steps .n{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--accent-soft);color:var(--accent);font-weight:700;margin-right:10px;flex:none}
.steps .say{display:flex;align-items:flex-start}
.steps img{display:block;width:100%;height:auto;margin-top:12px;border-radius:12px;border:1px solid var(--line)}
.prose{max-width:760px}
.prose li{margin:4px 0}
code{font:14px var(--mono);background:var(--code);border-radius:6px;padding:1px 5px;overflow-wrap:anywhere}
pre{background:var(--code);border:1px solid var(--line);border-radius:12px;padding:12px 14px;overflow-x:auto;max-width:100%}
pre code{background:none;padding:0;overflow-wrap:normal}
blockquote{margin:0 0 12px;padding:4px 16px;border-left:3px solid var(--accent);color:var(--ink2)}
.table{overflow-x:auto;max-width:100%;margin:0 0 14px}
table{border-collapse:collapse;font-size:15px;min-width:100%}
th,td{border:1px solid var(--line);padding:7px 10px;text-align:left;vertical-align:top}
th{background:var(--bg2)}
.op{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px 18px;margin:0 0 16px}
.op h3{margin-top:0;font-family:var(--mono);font-size:16px;overflow-wrap:anywhere}
.method{display:inline-block;font:700 12px var(--mono);letter-spacing:.06em;padding:2px 8px;border-radius:6px;background:var(--accent-soft);color:var(--accent);margin-right:8px}
dl.terms{display:grid;gap:10px;margin:0}
dl.terms div{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
dl.terms dt{font-weight:600}
dl.terms dd{margin:2px 0 0;color:var(--ink2)}
footer{border-top:1px solid var(--line);padding:20px 0 36px;color:var(--ink2);font-size:14px}
@media (max-width:600px){h2{font-size:20px}.lead{font-size:17px}header.bar{position:static}}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
`;

const JS = `(function(){
  var root=document.documentElement;
  try{var saved=localStorage.getItem('help-theme');if(saved)root.dataset.theme=saved;}catch(e){}
  var themeBtn=document.querySelector('[data-theme-toggle]');
  function dark(){return root.dataset.theme?root.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;}
  function label(){if(themeBtn)themeBtn.textContent=dark()?'Light':'Dark';if(themeBtn)themeBtn.setAttribute('aria-label',dark()?'Use the light theme':'Use the dark theme');}
  if(themeBtn){label();themeBtn.addEventListener('click',function(){root.dataset.theme=dark()?'light':'dark';try{localStorage.setItem('help-theme',root.dataset.theme);}catch(e){}label();});}
  var input=document.getElementById('find'),list=document.getElementById('find-results'),status=document.getElementById('find-status');
  if(!input||!window.HELP_INDEX)return;
  var base=document.body.getAttribute('data-base')||'';
  function words(s){return s.toLocaleLowerCase('en-GB').split(/\\s+/).filter(Boolean);}
  function show(){
    var q=words(input.value);list.innerHTML='';
    if(!q.length){list.hidden=true;status.textContent='';return;}
    // Pages whose title holds every word come first, then those whose words do.
    function inTitle(p){var t=p.title.toLocaleLowerCase('en-GB');return q.every(function(w){return t.indexOf(w)!==-1;});}
    var hits=window.HELP_INDEX.filter(function(p){return q.every(function(w){return p.text.indexOf(w)!==-1;});})
      .map(function(p,i){return {p:p,i:i,t:inTitle(p)?0:1};}).sort(function(a,b){return a.t-b.t||a.i-b.i;})
      .map(function(x){return x.p;}).slice(0,12);
    hits.forEach(function(p){var li=document.createElement('li');var a=document.createElement('a');a.href=base+p.url;a.textContent=p.title;var s=document.createElement('small');s.textContent=p.where;a.appendChild(s);li.appendChild(a);list.appendChild(li);});
    list.hidden=hits.length===0;
    status.textContent=hits.length?hits.length+(hits.length===1?' page found':' pages found'):'Nothing found for “'+input.value+'”';
  }
  input.addEventListener('input',show);
  input.addEventListener('keydown',function(e){if(e.key==='Escape'){input.value='';show();}if(e.key==='ArrowDown'){var f=list.querySelector('a');if(f){e.preventDefault();f.focus();}}});
  list.addEventListener('keydown',function(e){var links=[].slice.call(list.querySelectorAll('a'));var i=links.indexOf(document.activeElement);
    if(e.key==='ArrowDown'&&i<links.length-1){e.preventDefault();links[i+1].focus();}
    if(e.key==='ArrowUp'){e.preventDefault();(i>0?links[i-1]:input).focus();}
    if(e.key==='Escape'){input.focus();list.hidden=true;}});
})();
`;

type Ctx = { version: string; depth: number };

const up = (depth: number) => (depth === 0 ? "./" : "../".repeat(depth));

function shell(ctx: Ctx, title: string, body: string, crumbs: { label: string; href?: string }[] = []) {
  const base = up(ctx.depth);
  const trail = crumbs.length
    ? `<nav class="crumbs" aria-label="Breadcrumb"><a href="${base}index.html">Help</a>${crumbs
        .map(
          (c) =>
            ` › ${c.href ? `<a href="${base}${c.href}">${escapeHtml(c.label)}</a>` : `<span aria-current="page">${escapeHtml(c.label)}</span>`}`,
        )
        .join("")}</nav>`
    : "";
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | Kanati LMS Help</title>
<meta name="description" content="Help for Kanati LMS, version ${escapeHtml(ctx.version)}.">
<link rel="stylesheet" href="${base}assets/help.css">
</head>
<body data-base="${base}">
<a class="skip" href="#main">Skip to the page</a>
<header class="bar"><div class="wrap">
<a class="brand" href="${base}index.html"><span class="mark" aria-hidden="true">K</span><span>Kanati LMS <small>Help</small></span></a>
<span class="ver">Version ${escapeHtml(ctx.version)}</span>
<div class="find" role="search">
<label for="find" class="sr">Search help</label>
<input id="find" type="search" placeholder="Search help" autocomplete="off" aria-controls="find-results" aria-describedby="find-status">
<ul id="find-results" class="results" hidden></ul>
<p id="find-status" class="sr" role="status" aria-live="polite"></p>
</div>
<button type="button" class="theme" data-theme-toggle>Dark</button>
</div></header>
<main id="main" tabindex="-1"><div class="wrap">
${trail}
${body}
</div></main>
<footer><div class="wrap">Kanati LMS ${escapeHtml(ctx.version)}. Every how-to here is carried out on a sample site before each release, so its steps match the screens.</div></footer>
<script src="${base}assets/search-index.js"></script>
<script src="${base}assets/help.js"></script>
</body>
</html>
`;
}

/** Guide text: **names on screen** in bold, everything else escaped. */
const guideText = (s: string) => escapeHtml(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

function guidePage(g: GuideLite, ctx: Ctx, p: PlannedPage) {
  const steps = g.steps.length
    ? `<h2>Steps</h2><ol class="steps">${g.steps
        .map(
          (s, i) =>
            `<li><p class="say"><span class="n" aria-hidden="true">${i + 1}</span><span><span class="sr">Step ${i + 1}. </span>${guideText(s.say)}</span></p>${
              s.shot
                ? `<img src="${up(ctx.depth)}pictures/${g.id}-${i + 1}.jpg" alt="${escapeHtml(s.shot)}" width="1280" height="800" loading="lazy">`
                : ""
            }</li>`,
        )
        .join("")}</ol>`
    : "";
  return shell(
    ctx,
    p.title,
    `<h1>${guideText(g.title)}</h1>
<p class="meta">${KIND_NAMES[g.kind] ?? g.kind} for ${escapeHtml(LEVEL_NAMES[p.level].toLowerCase())} · ${escapeHtml(AREAS[p.area])} · Checked against version ${escapeHtml(ctx.version)}</p>
<p class="lead">${guideText(g.summary)}</p>
${g.paragraphs.map((x) => `<p class="prose">${guideText(x)}</p>`).join("\n")}
${steps}`,
    [{ label: LEVEL_NAMES[p.level], href: `${p.level}/index.html` }, { label: p.title }],
  );
}

function docPage(root: string, file: string, ctx: Ctx, p: PlannedPage) {
  const text = readFileSync(join(root, file), "utf8");
  return shell(
    ctx,
    p.title,
    `<h1>${inline(p.title)}</h1>
<p class="meta">${escapeHtml(LEVEL_NAMES[p.level])} · ${escapeHtml(AREAS[p.area])} · Version ${escapeHtml(ctx.version)}</p>
<div class="prose">${markdown(text, { dropTitle: true, shift: 0 })}</div>`,
    [{ label: LEVEL_NAMES[p.level], href: `${p.level}/index.html` }, { label: p.title }],
  );
}

/* The API reference, made from the OpenAPI description. */

type Schema = {
  $ref?: string;
  type?: string | string[];
  format?: string;
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  allOf?: Schema[];
  enum?: unknown[];
  const?: unknown;
};
type Api = {
  info: { title: string; description?: string };
  paths: Record<string, Record<string, Operation>>;
  webhooks?: Record<string, Record<string, Operation>>;
  components?: {
    schemas?: Record<string, Schema>;
    parameters?: Record<string, Param>;
    responses?: Record<string, { description: string }>;
  };
};
type Param = {
  $ref?: string;
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: Schema;
};
type Operation = {
  operationId?: string;
  summary?: string;
  description?: string;
  parameters?: Param[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { $ref?: string; description?: string }>;
};

const refName = (ref: string) => ref.split("/").at(-1) ?? ref;

function typeOf(s: Schema | undefined, api: Api): string {
  if (!s) return "";
  if (s.$ref) return refName(s.$ref);
  if (s.allOf) return s.allOf.map((x) => typeOf(x, api)).join(" and ");
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum) return s.enum.map((e) => JSON.stringify(e)).join(" or ");
  const t = Array.isArray(s.type) ? s.type.join(" or ") : (s.type ?? "");
  if (t === "array") return `array of ${typeOf(s.items, api)}`;
  return s.format ? `${t} (${s.format})` : t;
}

function resolve(s: Schema | undefined, api: Api): Schema | undefined {
  if (!s) return s;
  if (s.$ref) return resolve(api.components?.schemas?.[refName(s.$ref)], api);
  if (s.allOf) {
    const parts = s.allOf.map((x) => resolve(x, api) ?? {});
    return {
      type: "object",
      description: s.description,
      required: parts.flatMap((p) => p.required ?? []),
      properties: Object.assign({}, ...parts.map((p) => p.properties ?? {})),
    };
  }
  return s;
}

function fields(s: Schema | undefined, api: Api, depth = 0): string {
  const r = resolve(s, api);
  if (!r?.properties || depth > 2) return "";
  const rows = Object.entries(r.properties).map(([name, p]) => {
    const nested = p.$ref || p.type === "object" || p.allOf ? fields(p, api, depth + 1) : "";
    const desc = p.description ?? resolve(p, api)?.description ?? "";
    return `<tr><td><code>${escapeHtml(name)}</code>${r.required?.includes(name) ? " <small>(required)</small>" : ""}</td><td>${escapeHtml(typeOf(p, api))}</td><td>${inline(desc)}${nested}</td></tr>`;
  });
  return `<div class="table" tabindex="0"><table><thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">What it is</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

function operation(method: string, path: string, op: Operation, api: Api, idPrefix: string) {
  const params = (op.parameters ?? []).map((p) =>
    p.$ref ? (api.components?.parameters?.[refName(p.$ref)] as Param) : p,
  );
  const body = op.requestBody?.content ? Object.values(op.requestBody.content)[0]?.schema : undefined;
  const responses = Object.entries(op.responses ?? {}).map(([code, r]) => {
    const d = r.$ref ? api.components?.responses?.[refName(r.$ref)]?.description : r.description;
    return `<li><code>${escapeHtml(code)}</code> ${inline(d ?? "")}</li>`;
  });
  return `<section class="op" id="${idPrefix}${escapeHtml(op.operationId ?? path)}" aria-labelledby="h-${escapeHtml(op.operationId ?? path)}">
<h3 id="h-${escapeHtml(op.operationId ?? path)}"><span class="method">${method.toUpperCase()}</span>${escapeHtml(path)}</h3>
<p><strong>${inline(op.summary ?? "")}</strong></p>
${op.description ? markdown(op.description, { shift: 3 }) : ""}
${
  params.length
    ? `<h4>Parameters</h4><div class="table" tabindex="0"><table><thead><tr><th scope="col">Name</th><th scope="col">In</th><th scope="col">Type</th><th scope="col">What it is</th></tr></thead><tbody>${params
        .map(
          (p) =>
            `<tr><td><code>${escapeHtml(p.name)}</code>${p.required ? " <small>(required)</small>" : ""}</td><td>${escapeHtml(p.in)}</td><td>${escapeHtml(typeOf(p.schema, api))}</td><td>${inline(p.description ?? "")}</td></tr>`,
        )
        .join("")}</tbody></table></div>`
    : ""
}
${body ? `<h4>${idPrefix === "event-" ? "Message body" : "Request body"}</h4>${fields(body, api)}` : ""}
${responses.length ? `<h4>Answers</h4><ul>${responses.join("")}</ul>` : ""}
</section>`;
}

function apiPage(root: string, ctx: Ctx) {
  const api = parse(readFileSync(join(root, "docs/api/openapi.yaml"), "utf8")) as Api;
  const ops = Object.entries(api.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([m, op]) => operation(m, `/api/v1${path}`, op, api, "op-")),
  );
  const events = Object.entries(api.webhooks ?? {}).flatMap(([name, methods]) =>
    Object.entries(methods).map(([m, op]) => operation(m, name, op, api, "event-")),
  );
  return shell(
    ctx,
    "API reference",
    `<h1>API reference</h1>
<p class="meta">Integrators · Version ${escapeHtml(ctx.version)} · Made from the OpenAPI description</p>
<div class="prose">${markdown(api.info.description ?? "", { shift: 1 })}</div>
<h2 id="addresses">Addresses</h2>
${ops.join("\n")}
<h2 id="events">Webhook events</h2>
${events.join("\n")}`,
    [{ label: LEVEL_NAMES.integrators, href: "integrators/index.html" }, { label: "API reference" }],
  );
}

/**
 * A level's line on the help site. Without the Integrations package the integrators' line leaves out the package's
 * words (webhook events, sign-in set-up): what that level then holds is add-ons and learning records.
 */
const levelLine = (level: Level, includeIntegrations: boolean) =>
  level === "integrators" && !includeIntegrations
    ? "Making add-ons, and the addresses of the learning record store."
    : LEVEL_LINES[level];

function levelPage(level: Level, pages: PlannedPage[], ctx: Ctx, line: string) {
  const areas = [...new Set(pages.map((p) => p.area))];
  return shell(
    ctx,
    LEVEL_NAMES[level],
    `<h1>${escapeHtml(LEVEL_NAMES[level])}</h1>
<p class="lead">${escapeHtml(line)}</p>
${areas
  .map(
    (a) => `<h2 id="${a}">${escapeHtml(AREAS[a])}</h2>
<ul class="list">${pages
      .filter((p) => p.area === a)
      .map(
        (p) =>
          `<li><a href="${up(ctx.depth)}${pagePath(p)}">${escapeHtml(p.title)}</a><p>${escapeHtml(p.summary)}</p></li>`,
      )
      .join("")}</ul>`,
  )
  .join("\n")}`,
    [{ label: LEVEL_NAMES[level] }],
  );
}

function glossaryPage(terms: Term[], ctx: Ctx) {
  return shell(
    ctx,
    "Words used in Kanati LMS",
    `<h1>Words used in Kanati LMS</h1>
<p class="lead">The words on the screens, the technical term each is known by, and what it means. Words marked as Labels can be changed by an organisation, so its site may use its own word instead.</p>
<dl class="terms">${[...terms]
      .sort((a, b) => a.plain.localeCompare(b.plain, "en-GB"))
      .map(
        (t) =>
          `<div id="${t.id}"><dt>${escapeHtml(t.plain)}${t.technical ? ` <span class="kind">${escapeHtml(t.technical)}</span>` : ""}</dt><dd>${escapeHtml(t.meaning)}${t.variable ? ` An organisation can use its own word (${escapeHtml(t.variable.changedBy)}).` : ""}</dd></div>`,
      )
      .join("")}</dl>`,
    [{ label: "Words used" }],
  );
}

/** Every file of the help site, by its path from the site's root. Pictures are copied by the caller. */
export function buildSite(
  root: string,
  plan: PlannedPage[],
  guides: GuideLite[],
  terms: Term[],
  opts: { version: string; includeIntegrations: boolean },
): { files: Map<string, string>; pictures: string[] } {
  const files = new Map<string, string>();
  const pictures: string[] = [];
  const shownTerms = terms.filter((t) => opts.includeIntegrations || !t.integrations);
  const levels = SITE_LEVELS.filter((l) => plan.some((p) => p.level === l));
  const index: { title: string; where: string; url: string; text: string }[] = [];

  for (const p of plan) {
    const ctx = { version: opts.version, depth: 2 };
    let html = "";
    let text = `${p.title} ${p.summary}`;
    if ("guide" in p.source) {
      const id = p.source.guide;
      const g = guides.find((x) => x.id === id);
      if (!g) continue;
      html = guidePage(g, ctx, p);
      text += ` ${[...g.paragraphs, ...g.steps.map((s) => s.say)].join(" ")}`.replace(/\*\*/g, "");
      g.steps.forEach((s, i) => {
        if (s.shot) pictures.push(`${g.id}-${i + 1}.jpg`);
      });
    } else if ("doc" in p.source) {
      html = docPage(root, p.source.doc, ctx, p);
      text += ` ${readFileSync(join(root, p.source.doc), "utf8").replace(/[#*`|>-]/g, " ")}`;
    } else html = apiPage(root, ctx);
    files.set(pagePath(p), html);
    index.push({
      title: p.title,
      where: `${LEVEL_NAMES[p.level]} · ${AREAS[p.area]}`,
      url: pagePath(p),
      text: text.toLocaleLowerCase("en-GB").replace(/\s+/g, " ").slice(0, 4000),
    });
  }
  for (const l of levels)
    files.set(
      `${l}/index.html`,
      levelPage(
        l,
        plan.filter((p) => p.level === l),
        { version: opts.version, depth: 1 },
        levelLine(l, opts.includeIntegrations),
      ),
    );
  files.set("glossary/index.html", glossaryPage(shownTerms, { version: opts.version, depth: 1 }));
  index.push(
    ...shownTerms.map((t) => ({
      title: t.plain,
      where: "Words used",
      url: `glossary/index.html#${t.id}`,
      text: `${t.plain} ${t.technical ?? ""} ${t.meaning}`.toLocaleLowerCase("en-GB"),
    })),
  );

  const home = { version: opts.version, depth: 0 };
  files.set(
    "index.html",
    shell(
      home,
      "Help",
      `<h1>Kanati LMS Help</h1>
<p class="lead">Guides for everyone who uses Kanati LMS, from learners to the IT team that runs it. Pages are in the standard words: a site may use its own words for some things, such as Department for Group.</p>
<ul class="cards">${levels
        .map((l) => {
          const n = plan.filter((p) => p.level === l).length;
          return `<li class="card"><a class="big" href="${l}/index.html">${escapeHtml(LEVEL_NAMES[l])}</a><p>${escapeHtml(levelLine(l, opts.includeIntegrations))}</p><p>${n} ${n === 1 ? "page" : "pages"}</p></li>`;
        })
        .join(
          "",
        )}<li class="card"><a class="big" href="glossary/index.html">Words used</a><p>Every term on the screens, with its technical name and what it means.</p></li></ul>`,
    ),
  );
  files.set("assets/help.css", CSS);
  files.set("assets/help.js", JS);
  files.set(
    "assets/search-index.js",
    `window.HELP_INDEX=${JSON.stringify(index).replace(/</g, "\\u003c")};\n`,
  );
  return { files, pictures };
}
