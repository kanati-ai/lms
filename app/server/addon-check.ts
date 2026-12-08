/**
 * The checks of an add-on or skin sent in to the catalogue that need the product itself (decision 29,
 * docs/features/sending-add-ons-in.md): its description file under this version's checks, whether it works with this
 * version, a skin's readability with each of the ready-made colours, and, for an add-on with code, that it builds in,
 * that its own tests pass and that its screens have no accessibility faults. The catalogue's own checks (layout,
 * terms, licence, security, originality) run in the catalogue's repository and need nothing of the product.
 *
 * Code sent in is run only where `code` is asked for: on GitHub's machines, never on the maker's computer, which
 * reads it but does not run it until it has been reviewed. Used by scripts/addon-check.ts and
 * scripts/addon-sent-in.ts; never part of a site.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { textOn } from "../config/accent.ts";
import { checkDescription, type Description } from "../config/addons.ts";
import { READY_COLOURS } from "../config/ready-colours.ts";
import { readability, readabilityProblem, skinProblem } from "../config/skins.ts";
import { rangeInWords, satisfies } from "../config/versions.ts";
import type { CheckResult } from "./addon-list.ts";
import { NotPublished, readApproved } from "./addon-publish.ts";

export type ProductCheck = CheckResult & { key: "description" | "works" | "accessibility" | "tests" };

export type ProductChecks = {
  description: Description | null;
  results: ProductCheck[];
  /** True when every check made passed. */
  ok: boolean;
};

/** Whether a folder holds tests of its own (`*.test.ts` or `*.test.tsx`). */
function hasTests(folder: string): boolean {
  const walk = (dir: string): boolean =>
    readdirSync(dir, { withFileTypes: true }).some((e) =>
      e.isDirectory()
        ? e.name !== "node_modules" && !e.name.startsWith(".") && walk(join(dir, e.name))
        : /\.test\.tsx?$/.test(e.name),
    );
  return walk(folder);
}

/** How a skin reads with each ready-made colour: null, or every failure. */
export function skinWithReadyColours(skin: Description & { kind: "skin" }): string | null {
  const own = skinProblem(skin.skin);
  if (own) return own;
  const problems: string[] = [];
  for (const c of READY_COLOURS) {
    const site = { primaryColour: c.colour, primaryTextColour: textOn(c.colour).colour };
    // The button check belongs to the site's colour, not the skin.
    const p = readabilityProblem(readability(skin.skin, site).filter((x) => x.key !== "button"));
    if (p) problems.push(`With ${c.name}: ${p}`);
  }
  return problems.length ? problems.join(" ") : null;
}

/**
 * The checks that read the folder only: nothing in it is run. Its description file, whether it works with this
 * version, and a skin's readability.
 */
export function readChecks(folder: string, version: string): ProductChecks {
  const results: ProductCheck[] = [];
  const fail = (note: string): ProductChecks => {
    results.push({ key: "description", ok: false, note: note.slice(0, 300) });
    return { description: null, results, ok: false };
  };
  const file = join(folder, "addon.json");
  if (!existsSync(file)) return fail("There is no description file, addon.json, at the top of its folder.");
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fail("addon.json is not valid JSON.");
  }
  const checked = checkDescription(json);
  if (!checked.ok) {
    const first = checked.errors[0] as { field: string; message: string };
    return fail(`addon.json, ${first.field}: ${first.message}`);
  }
  const description: Description = checked.value;
  try {
    readApproved(folder);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // A skin whose words are not readable is the accessibility check's to say.
    if (!message.startsWith("The skin was not published: ")) return fail(message);
  }
  results.push({
    key: "description",
    ok: true,
    note:
      description.kind === "skin"
        ? "Every field, checked with Kanati LMS's own checks"
        : "Every field, the places it adds to and the access it asks for, checked with Kanati LMS's own checks",
  });
  const d = description as Description;
  results.push(
    satisfies(version, d.worksWith)
      ? {
          key: "works",
          ok: true,
          note: `It works with Kanati LMS ${rangeInWords(d.worksWith)}, which includes ${version}`,
        }
      : {
          key: "works",
          ok: false,
          note: `It says it works with Kanati LMS ${rangeInWords(d.worksWith)}, which leaves out ${version}, the current version. Test it with ${version} and widen worksWith.`,
        },
  );
  if (d.kind === "skin") {
    const problem = skinWithReadyColours(d);
    results.push(
      problem
        ? { key: "accessibility", ok: false, note: problem.slice(0, 300) }
        : {
            key: "accessibility",
            ok: true,
            note: "Readable in light and dark with each ready-made colour (WCAG 2.2 AA contrast)",
          },
    );
  } else if (!hasTests(folder)) {
    results.push({
      key: "tests",
      ok: false,
      note: "It has no tests. Add at least one *.test.ts file showing each thing it adds works.",
    });
  }
  return { description: d, results, ok: results.every((r) => r.ok) };
}

/**
 * Builds an add-on with code into the product as it is now and runs its own tests and the check of its screens
 * (scripts/addon-retest/). This runs the add-on's code, so it is used only on GitHub's machines.
 */
export function codeChecks(folder: string, id: string, root: string): ProductCheck[] {
  const base = join(root, "test-results", "addon-check");
  mkdirSync(base, { recursive: true });
  const work = mkdtempSync(join(base, "run-"));
  const dir = join(work, "addons");
  try {
    cpSync(folder, join(dir, id.replace("/", "--")), { recursive: true, dereference: false });
    const r = spawnSync(
      process.execPath,
      ["node_modules/vitest/vitest.mjs", "run", "--config", "scripts/addon-retest/vitest.config.ts"],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          KANATI_RETEST_ADDONS: relative(root, dir),
          KANATI_RETEST_ID: id,
          KANATI_RETEST_SCREENS: "1",
        },
        timeout: 600_000,
      },
    );
    return codeResults(r.status, `${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * The codes a test run wraps round words when it prints in colour (in a terminal, and on machines that force colour
 * on): taken out before reading, so a coloured run is read exactly as a plain one.
 */
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const colourCodes = new RegExp(
  `${ESC}\\[[0-?]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`,
  "g",
);

/** Reads what the test run said into plain results, whether or not it printed in colour. */
export function codeResults(status: number | null, printed: string): ProductCheck[] {
  const said = printed.replace(colourCodes, "");
  const refused = /cannot be built in\.([^\n]*)/.exec(said);
  if (refused)
    return [
      {
        key: "tests",
        ok: false,
        note: `It does not build in with this version:${refused[1]}`.trim().slice(0, 300),
      },
    ];
  const faults = [...said.matchAll(/^Accessibility: (.+)$/gm)].map((m) => m[1] ?? "");
  const failed = [...said.matchAll(/FAIL\s+(\S+\.test\.tsx?)/g)].map((m) => m[1] ?? "");
  const own = failed.filter((f) => !/addon-retest\/(builds|screens)\.test\.tsx?$/.test(f));
  const built = !failed.some((f) => f.endsWith("addon-retest/builds.test.ts"));
  const screens = failed.some((f) => f.endsWith("addon-retest/screens.test.tsx"));
  if (status !== 0 && !built)
    return [{ key: "tests", ok: false, note: "It does not build in with this version." }];
  return [
    own.length
      ? {
          key: "tests",
          ok: false,
          note: `Its own tests failed with this version: ${[...new Set(own)].join(", ")}`.slice(0, 300),
        }
      : status !== 0 && !screens
        ? { key: "tests", ok: false, note: "Its tests did not finish with this version." }
        : { key: "tests", ok: true, note: "It builds in, and its own tests pass with this version" },
    faults.length
      ? { key: "accessibility", ok: false, note: [...new Set(faults)].join(" ").slice(0, 300) }
      : screens
        ? {
            key: "accessibility",
            ok: false,
            note: "The check of its screens could not be run with this version.",
          }
        : {
            key: "accessibility",
            ok: true,
            note: "Every screen it draws, with its examples, has no accessibility faults found by the automatic check (WCAG 2.2 AA)",
          },
  ];
}

/** Every check that needs the product: the reading checks, and with `code` the build, tests and screens. */
export function productChecks(
  folder: string,
  options: { version: string; root: string; code: boolean },
): ProductChecks {
  const read = readChecks(folder, options.version);
  if (!read.description || read.description.kind === "skin" || !options.code) return read;
  if (!read.results.every((r) => r.ok)) return read;
  const results = [...read.results, ...codeChecks(folder, read.description.id, options.root)];
  return { description: read.description, results, ok: results.every((r) => r.ok) };
}

export { NotPublished };
