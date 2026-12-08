/**
 * Add-ons and skins sent in to the catalogue, on the maker's computer (decision 29,
 * docs/features/sending-add-ons-in.md). Someone sends one in as a pull request to the catalogue's repository; its
 * automatic checks run there on GitHub. From here:
 *
 * - listing: each open pull request whose checks all passed, checked again here, is put on the signed list as
 *   Community, with no package, so every site can read about it and none can add it;
 * - review: the material a reviewer needs, gathered in one folder, with a form for Claude's written review;
 * - approval, by Kanati alone: it is published with process 2's publishing (decision 28), which seals it and marks
 *   it Verified, and its pull request is merged at the commit that was reviewed;
 * - asking for changes, turning one down, and telling an author that a release flagged their add-on: each a comment
 *   on its pull request.
 *
 * Code sent in is never run here: it is read. Its build, tests and screens are checked on GitHub's machines. GitHub
 * is reached through `CatalogueRepo`, so the tests use a stand-in. Used by scripts/addon-sent-in.ts; never part of a
 * site.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { accessLabels } from "../config/addons.ts";
import { compareVersions } from "../config/versions.ts";
import { type ProductCheck, readChecks } from "./addon-check.ts";
import {
  type AddonList,
  type CheckResult,
  type CommunityAddon,
  isSafePackagePath,
  SENT_IN_CHECKS,
  type SentIn,
} from "./addon-list.ts";
import { NotPublished, type Published, publishApproved } from "./addon-publish.ts";

// ---- GitHub, as the commands see it ----

export type Pull = {
  number: number;
  url: string;
  /** The GitHub name of the person who sent it in. */
  author: string;
  body: string;
  /** The commit at the top of the pull request. */
  head: string;
  draft: boolean;
  state: "open" | "closed" | "merged";
};
export type Changed = {
  path: string;
  status: "added" | "modified" | "removed" | "renamed";
  previous?: string;
};
export type CheckRun = { name: string; status: string; conclusion: string | null };
export type RepoFile = { path: string; bytes: Uint8Array };

/** The catalogue's repository on GitHub: what the commands read and the few things they do there. */
export interface CatalogueRepo {
  /** Its name, owner/name. */
  name: string;
  openPulls(): Promise<Pull[]>;
  pull(n: number): Promise<Pull | null>;
  changedFiles(n: number): Promise<Changed[]>;
  /** Its commits, each of which must be signed off under the contributor terms. */
  commits(n: number): Promise<{ sha: string; message: string }[]>;
  checkRuns(sha: string): Promise<CheckRun[]>;
  /** Every file under `folder` at a commit, with paths from the top of the repository. */
  folderFiles(sha: string, folder: string): Promise<RepoFile[]>;
  /** The contributor terms on the main branch. */
  termsFile(): Promise<string>;
  comment(n: number, text: string): Promise<void>;
  /** Merges the pull request, only if its top commit is still `sha`. */
  merge(n: number, sha: string): Promise<void>;
  close(n: number): Promise<void>;
}

// ---- The catalogue's own checks ----

/** One of the catalogue's own checks (its repository's checks/sent-in.ts), as it reports it. */
export type ScanCheck = { key: string; ok: boolean; note: string; details?: string[] };
export type ScanResult = {
  folder: string | null;
  id: string | null;
  kind: "add-on" | "skin" | null;
  checks: ScanCheck[];
  ok: boolean;
  /** The version of the contributor terms accepted, when the box was ticked. */
  termsVersion: string | null;
};
export type ScanInput = {
  changed: Changed[];
  files: RepoFile[];
  body: string;
  /** The protected terms for the originality check, one per line; null when none are available. */
  terms: string[] | null;
  termsFile: string;
  commits?: { sha: string; message: string }[];
};
/** The catalogue's own checks, which live in its repository and are loaded from there by the command. */
export type Scan = (input: ScanInput) => ScanResult;

/** The checks GitHub runs on a pull request in the catalogue, by the names of their jobs. */
export const GITHUB_CHECKS = ["Sent-in checks", "Checks with Kanati LMS"] as const;

const today = (now: Date) => now.toISOString().slice(0, 10);

/** The add-on's folder a pull request adds to: `addons/<author>/<name>`, from the first file it changes. */
export function folderOf(changed: readonly Changed[]): string | null {
  const first = changed[0]?.path.split("/") ?? [];
  return first[0] === "addons" && first.length >= 4 ? first.slice(0, 3).join("/") : null;
}

/** Why GitHub's checks on a commit do not count as passed, or null when every one of them passed. */
export function githubProblem(runs: readonly CheckRun[]): string | null {
  for (const name of GITHUB_CHECKS) {
    const run = runs.find((r) => r.name === name);
    if (!run) return `GitHub has not run "${name}" on its latest commit.`;
    if (run.status !== "completed") return `GitHub's checks are still running ("${name}").`;
    if (run.conclusion !== "success") return `"${name}" did not pass on GitHub.`;
  }
  const other = runs.find(
    (r) => r.status === "completed" && !["success", "skipped", "neutral"].includes(r.conclusion ?? ""),
  );
  return other ? `"${other.name}" did not pass on GitHub.` : null;
}

/** Writes files read from GitHub into a folder of their own, refusing any name that is not plain. */
function unpack(files: readonly RepoFile[], folder: string): string {
  const dir = mkdtempSync(join(tmpdir(), "kanati-sent-in-"));
  const out = join(dir, "addon");
  mkdirSync(out);
  for (const f of files) {
    const rel = f.path.slice(folder.length + 1);
    if (!f.path.startsWith(`${folder}/`) || !isSafePackagePath(rel)) {
      rmSync(dir, { recursive: true, force: true });
      throw new NotPublished(`${f.path} is not a plain name inside ${folder}.`);
    }
    const path = join(out, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, f.bytes);
  }
  return out;
}

/** One pull request as the commands found it: whether it can be listed, why not, and what it is. */
export type Gathered = {
  pull: Pull;
  folder: string | null;
  files: RepoFile[];
  scan: ScanResult | null;
  product: ProductCheck[];
  github: string | null;
  entry: CommunityAddon | null;
  reasons: string[];
};

/**
 * Gathers one pull request and checks it here: GitHub's checks on its latest commit must all have passed, the
 * catalogue's own checks are run again here (with the protected terms this computer holds), and the product's
 * reading checks run on its files. Its code is never run here.
 */
export async function gather(
  repo: CatalogueRepo,
  pull: Pull,
  scan: Scan,
  options: { version: string; terms: string[] | null; now?: Date },
): Promise<Gathered> {
  const reasons: string[] = [];
  const changed = await repo.changedFiles(pull.number);
  const folder = folderOf(changed);
  const files = folder ? await repo.folderFiles(pull.head, folder) : [];
  const github = githubProblem(await repo.checkRuns(pull.head));
  if (github) reasons.push(github);
  const scanned = scan({
    changed,
    files,
    body: pull.body,
    terms: options.terms,
    termsFile: await repo.termsFile(),
    commits: await repo.commits(pull.number),
  });
  for (const c of scanned.checks.filter((x) => !x.ok)) reasons.push(c.note);
  let product: ProductCheck[] = [];
  let description: ReturnType<typeof readChecks>["description"] = null;
  if (folder && scanned.ok) {
    const dir = unpack(files, folder);
    try {
      const read = readChecks(dir, options.version);
      product = read.results;
      description = read.description;
      for (const r of read.results.filter((x) => !x.ok)) reasons.push(r.note);
    } finally {
      rmSync(dirname(dir), { recursive: true, force: true });
    }
  }
  if (!options.terms)
    reasons.push("This computer has no protected terms, so the originality check could not run here.");
  if (pull.draft) reasons.push("It is a draft pull request.");
  let entry: CommunityAddon | null = null;
  if (reasons.length === 0 && description && scanned.termsVersion) {
    const d = description;
    const now = options.now ?? new Date();
    const sentIn: SentIn = {
      pullRequest: pull.number,
      url: pull.url,
      by: pull.author,
      commit: pull.head,
      date: today(now),
      terms: scanned.termsVersion,
    };
    entry = {
      id: d.id,
      kind: d.kind,
      name: d.name,
      version: d.version,
      summary: d.summary,
      author: { name: d.author.name, ...(d.author.url ? { url: d.author.url } : {}) },
      licence: d.licence,
      ...(d.source ? { source: d.source } : {}),
      worksWith: d.worksWith,
      adds:
        d.kind === "add-on"
          ? d.adds.map((a) => ({
              place: a.place,
              label: a.label,
              ...(a.event ? { event: a.event } : {}),
              ...(a.key ? { key: a.key } : {}),
            }))
          : [],
      needs: d.kind === "add-on" ? [...d.needs] : [],
      sends:
        d.kind === "add-on"
          ? d.sends.map((s) => ({ to: s.to, address: s.address, what: s.what, when: s.when }))
          : [],
      checked: today(now),
      checks: passedChecks(scanned, product, d.kind),
      sentIn,
    };
  }
  return { pull, folder, files, scan: scanned, product, github, entry, reasons };
}

/** The checks it passed, in the order the Catalogue tab shows them, each with what it covered. */
export function passedChecks(
  scan: ScanResult,
  product: ProductCheck[],
  kind: "add-on" | "skin",
): CheckResult[] {
  const note = (key: string): string => {
    const p = product.find((x) => x.key === key);
    if (p) return p.note;
    const s = scan.checks.find((x) => x.key === key);
    if (s) return s.note;
    if (key === "accessibility" && kind === "add-on")
      return "Every screen it draws, checked automatically on GitHub with its examples (WCAG 2.2 AA)";
    return "";
  };
  return SENT_IN_CHECKS.map((key) => ({ key, ok: true, note: note(key).slice(0, 300) }));
}

export type ListingReport = {
  number: number;
  url: string;
  id: string | null;
  listed: boolean;
  reasons: string[];
};

/**
 * The Community entries for a list: every open pull request whose checks all passed, checked again here. The
 * Community entries before are replaced, so one whose pull request was closed, merged or no longer passes comes off.
 * One already published at the same or a newer version is not listed; of two pull requests for the same add-on, the
 * newer version is.
 */
export async function listCommunity(
  list: AddonList,
  repo: CatalogueRepo,
  scan: Scan,
  options: { version: string; terms: string[] | null; now?: Date },
): Promise<{ list: AddonList; report: ListingReport[] }> {
  const report: ListingReport[] = [];
  const found: CommunityAddon[] = [];
  for (const pull of await repo.openPulls()) {
    let g: Gathered;
    try {
      g = await gather(repo, pull, scan, options);
    } catch (e) {
      if (!(e instanceof NotPublished)) throw e;
      report.push({ number: pull.number, url: pull.url, id: null, listed: false, reasons: [e.message] });
      continue;
    }
    const reasons = [...g.reasons];
    const e = g.entry;
    if (e) {
      const published = list.addons.find((a) => a.id === e.id);
      if (published && compareVersions(e.version, published.version) <= 0)
        reasons.push(
          `${e.name} ${published.version} is already published as Verified; send in a newer version.`,
        );
      const other = found.find((x) => x.id === e.id);
      if (other && compareVersions(other.version, e.version) >= 0)
        reasons.push(`Pull request ${other.sentIn.pullRequest} sends in ${e.id} at ${other.version}.`);
      else if (other) {
        found.splice(found.indexOf(other), 1);
        const r = report.find((x) => x.number === other.sentIn.pullRequest);
        if (r) {
          r.listed = false;
          r.reasons.push(`Pull request ${pull.number} sends in a newer version.`);
        }
      }
    }
    const listed = Boolean(e) && reasons.length === 0;
    if (listed && e) found.push(e);
    report.push({ number: pull.number, url: pull.url, id: e?.id ?? g.scan?.id ?? null, listed, reasons });
  }
  const now = options.now ?? new Date();
  return {
    list: {
      ...list,
      updated: now.toISOString(),
      community: found.sort((a, b) => (a.id < b.id ? -1 : 1)),
    },
    report,
  };
}

// ---- Review ----

/** Where each kind of access shows in an add-on's code, read without running it. */
const ACCESS_USE: Record<string, RegExp> = {
  "people.names": /\.people\.names\s*\(/,
  "people.contact": /\.people\.contact\s*\(/,
  "groups.read": /\.groups\.list\s*\(/,
  "courses.read": /\.courses\.(list|outline|content|look)\s*\(/,
  "enrolments.read": /\.enrolments\.(list|progress)\s*\(/,
  "enrolments.write": /\.enrolments\.(enrol|setDue)\s*\(/,
  "completions.read": /\.completions\.list\s*\(/,
  "results.read": /\.results\.list\s*\(/,
  "certificates.read": /\.certificates\.list\s*\(/,
  "email.send": /\.email\.send\s*\(/,
  "storage.own": /\.(storage\.(get|set|remove|keys)|files\.(put|get|remove|list))\s*\(/,
};
const FETCH = /\bsite\.fetch\s*\(/;

type Use = { file: string; line: number; text: string };

function uses(files: readonly RepoFile[], folder: string, pattern: RegExp): Use[] {
  const out: Use[] = [];
  for (const f of files) {
    if (!/\.(ts|tsx)$/.test(f.path) || /\.test\.tsx?$/.test(f.path)) continue;
    const lines = new TextDecoder().decode(f.bytes).split("\n");
    lines.forEach((text, i) => {
      if (pattern.test(text))
        out.push({ file: f.path.slice(folder.length + 1), line: i + 1, text: text.trim().slice(0, 160) });
    });
  }
  return out;
}

export type Review = {
  /** What the review folder records, so approval can tell the pull request has not changed since. */
  record: {
    pullRequest: number;
    commit: string;
    folder: string;
    id: string;
    version: string;
    prepared: string;
  };
  material: string;
  form: string;
  /** Kinds of access it asks for that its code does not appear to use. */
  unused: string[];
};

/**
 * The material for reviewing one pull request: what it is, how it was sent in, the checks, each kind of access it
 * asks for with where its code uses it, each address it sends to with where it is contacted, and every file; and a
 * form for Claude's written review. Only reading: nothing it holds is run.
 */
export async function prepareReview(
  repo: CatalogueRepo,
  n: number,
  scan: Scan,
  options: { version: string; terms: string[] | null; now?: Date },
): Promise<Review & { gathered: Gathered }> {
  const pull = await repo.pull(n);
  if (!pull) throw new NotPublished(`There is no pull request ${n} in ${repo.name}.`);
  if (pull.state !== "open")
    throw new NotPublished(`Pull request ${n} is ${pull.state}, so there is nothing to review.`);
  const g = await gather(repo, pull, scan, options);
  if (!g.folder || !g.scan?.id)
    throw new NotPublished(`Pull request ${n} does not add one add-on's folder. ${g.reasons.join(" ")}`);
  const folder = g.folder;
  let d: Record<string, unknown> = {};
  try {
    d = JSON.parse(new TextDecoder().decode(g.files.find((f) => f.path === `${folder}/addon.json`)?.bytes));
  } catch {
    d = {};
  }
  const needs = Array.isArray(d.needs) ? (d.needs as string[]) : [];
  const sends = Array.isArray(d.sends)
    ? (d.sends as { to: string; address: string; what: string; when: string }[])
    : [];
  const unused: string[] = [];
  const now = options.now ?? new Date();
  const lines: string[] = [];
  const add = (...l: string[]) => lines.push(...l);
  add(
    `# Review material: pull request ${n}`,
    "",
    `Prepared ${now.toISOString()} for ${repo.name} pull request ${n} (${pull.url}), at commit ${pull.head}.`,
    "Nothing here was run. Read every file before trying it anywhere.",
    "",
    "## What it is",
    "",
    `- ${String(d.name ?? "?")} (${g.scan.id}), version ${String(d.version ?? "?")}, ${String(d.kind ?? "?")}`,
    `- ${String(d.summary ?? "")}`,
    `- By ${String((d.author as { name?: string } | undefined)?.name ?? "?")}, sent in by GitHub user ${pull.author}`,
    `- Licence ${String(d.licence ?? "?")}; works with Kanati LMS ${String(d.worksWith ?? "?")}`,
    `- Contributor terms: ${g.scan.termsVersion ? `accepted (${g.scan.termsVersion})` : "NOT accepted"}`,
    "",
    "## Checks",
    "",
    `- GitHub: ${g.github ?? "every check passed on its latest commit"}`,
    ...g.scan.checks.map(
      (c) =>
        `- ${c.key}: ${c.ok ? "passed" : "FAILED"}. ${c.note}${c.details?.length ? ` (${c.details.join("; ")})` : ""}`,
    ),
    ...g.product.map((c) => `- ${c.key}: ${c.ok ? "passed" : "FAILED"}. ${c.note}`),
    "",
  );
  if (d.kind === "add-on") {
    add(
      "## What it asks for, and where its code uses it",
      "",
      "Found by reading the code for each part of `site`; check each by eye.",
      "",
    );
    for (const need of needs) {
      const found = ACCESS_USE[need] ? uses(g.files, folder, ACCESS_USE[need] as RegExp) : [];
      const label = accessLabels[need as keyof typeof accessLabels] ?? need;
      if (found.length === 0) unused.push(need);
      add(
        `- ${need} (${label}): ${found.length ? `used in ${found.length} place${found.length === 1 ? "" : "s"}` : "NOT USED anywhere in its code"}`,
        ...found.slice(0, 10).map((u) => `  - ${u.file}:${u.line}: \`${u.text}\``),
      );
    }
    for (const [need, pattern] of Object.entries(ACCESS_USE)) {
      if (needs.includes(need)) continue;
      const found = uses(g.files, folder, pattern);
      if (found.length)
        add(
          `- Uses ${need} without asking for it (it would be refused): ${found.map((u) => `${u.file}:${u.line}`).join(", ")}`,
        );
    }
    add("", "## What it sends, and where it contacts", "");
    const fetches = uses(g.files, folder, FETCH);
    if (sends.length === 0) add("- Nothing is declared in sends.");
    for (const s of sends) add(`- To ${s.to} (${s.address}): ${s.what}, ${s.when}`);
    add(
      fetches.length
        ? `- site.fetch is called in: ${fetches.map((u) => `${u.file}:${u.line}`).join(", ")}`
        : "- site.fetch is not called anywhere.",
      "",
    );
  }
  add(
    "## Its files",
    "",
    ...g.files.map((f) => `- ${f.path.slice(folder.length + 1)} (${f.bytes.length} bytes)`),
    "",
  );
  add("The files are in the `files` folder beside this one, exactly as sent in.", "");

  const form = [
    `# Review of ${String(d.name ?? g.scan.id)} ${String(d.version ?? "")} (pull request ${n})`,
    "",
    "Written by Claude for Kanati's decision. Only Kanati approves; this review recommends.",
    "",
    "## What I read",
    "",
    "(Every file, and what each does.)",
    "",
    "## What I tried",
    "",
    "(How it was tried, and what happened. Try it only after reading all of its code, on a site of this computer's own with no real data.)",
    "",
    "## The access it asks for",
    "",
    ...(unused.length
      ? [`(Its code does not appear to use: ${unused.join(", ")}. Say whether it needs them.)`]
      : ["(Whether it needs each kind of access it asks for.)"]),
    "",
    "## What it sends",
    "",
    "(Each address, what goes there and why; anything sent that is not declared.)",
    "",
    "## Originality, licence and accessibility",
    "",
    "(Anything the automatic checks cannot see.)",
    "",
    "## Recommendation",
    "",
    "(Approve, ask for changes (and which), or turn it down (and why).)",
    "",
  ].join("\n");

  return {
    record: {
      pullRequest: n,
      commit: pull.head,
      folder,
      id: g.scan.id,
      version: String(d.version ?? ""),
      prepared: now.toISOString(),
    },
    material: lines.join("\n"),
    form,
    unused,
    gathered: g,
  };
}

// ---- Approval, changes, turning down and telling ----

export const approvedWords = (name: string, version: string) =>
  `Approved by Kanati and published as Verified: ${name} ${version}. Every site sees it in its Catalogue with its next daily check, or straight away with Check now. Thank you for sending it in.`;

export const changesWords = (name: string, version: string, reason: string) =>
  `Kanati has reviewed ${name} ${version} and asks for changes before it can be approved:\n\n${reason.trim()}\n\nPush the changes to this pull request. The checks run again, and it is reviewed again. Until then it stays listed as Community.`;

export const turnedDownWords = (name: string, version: string, reason: string) =>
  `Kanati has reviewed ${name} ${version} and has decided not to publish it:\n\n${reason.trim()}\n\nThis pull request is closed, and it comes off the Community list. Thank you for sending it in.`;

export const flaggedWords = (name: string, version: string, product: string, reason: string) =>
  `${name} ${version} did not pass Kanati's checks with Kanati LMS ${product}:\n\n${reason}\n\nFrom Kanati LMS ${product} on, sites cannot add it, and the Catalogue says why. Send in a new version that works with ${product} as a new pull request.`;

/**
 * Approves a pull request that was reviewed: it must still be open at the commit the review was prepared from, with
 * every check passing again. It is then published with process 2's publishing, sealed with the key given (which the
 * command has already checked is the one the site trusts), carrying how it was sent in and the checks it passed.
 * The caller writes the list, then merges the pull request at that commit and tells the author.
 */
export async function approveSentIn(
  list: AddonList,
  repo: CatalogueRepo,
  record: Review["record"],
  scan: Scan,
  privateKey: string,
  options: { version: string; terms: string[] | null; now?: Date; notes?: string[] },
): Promise<Published & { pull: Pull }> {
  const pull = await repo.pull(record.pullRequest);
  if (pull?.state !== "open")
    throw new NotPublished(`Pull request ${record.pullRequest} is not open, so it cannot be approved.`);
  if (pull.head !== record.commit)
    throw new NotPublished(
      `Pull request ${record.pullRequest} has changed since its review (it was ${record.commit.slice(0, 7)}, it is now ${pull.head.slice(0, 7)}). Prepare the review again.`,
    );
  const g = await gather(repo, pull, scan, options);
  if (!g.entry || g.reasons.length)
    throw new NotPublished(
      `Pull request ${record.pullRequest} cannot be approved: ${g.reasons.join(" ") || "it did not pass its checks."}`,
    );
  if (g.folder !== record.folder || g.entry.id !== record.id || g.entry.version !== record.version)
    throw new NotPublished(
      `Pull request ${record.pullRequest} no longer sends in what was reviewed. Prepare the review again.`,
    );
  const dir = unpack(g.files, g.folder);
  try {
    const r = await publishApproved(list, dir, privateKey, {
      ...(options.now ? { now: options.now } : {}),
      notes: options.notes?.length ? options.notes : [],
      sentIn: g.entry.sentIn,
      checks: g.entry.checks,
    });
    if (!r.package) throw new NotPublished(`${g.entry.name} ${g.entry.version} is already published.`);
    return { ...r, pull };
  } finally {
    rmSync(dirname(dir), { recursive: true, force: true });
  }
}

/** Asks for changes on a pull request, or turns it down and closes it: a comment in plain words with the reason. */
export async function answerSentIn(
  repo: CatalogueRepo,
  n: number,
  how: "changes" | "turn-down",
  reason: string,
  what: { name: string; version: string },
): Promise<string> {
  if (!reason.trim()) throw new NotPublished("Enter a reason. The author sees this text.");
  const pull = await repo.pull(n);
  if (pull?.state !== "open") throw new NotPublished(`Pull request ${n} is not open.`);
  const text =
    how === "changes"
      ? changesWords(what.name, what.version, reason)
      : turnedDownWords(what.name, what.version, reason);
  await repo.comment(n, text);
  if (how === "turn-down") await repo.close(n);
  return text;
}

/** Tells the author of a published add-on that a release flagged it, on the pull request it was sent in with. */
export async function tellFlagged(list: AddonList, id: string, repo: CatalogueRepo): Promise<string> {
  const e = list.addons.find((a) => a.id === id);
  if (!e) throw new NotPublished(`${id} is not published.`);
  if (!e.flagged) throw new NotPublished(`${e.name} has not been flagged by a release.`);
  if (!e.sentIn)
    throw new NotPublished(
      `${e.name} was not sent in through the catalogue, so there is no author to tell there.`,
    );
  const text = flaggedWords(e.name, e.version, e.flagged.product, e.flagged.reason);
  await repo.comment(e.sentIn.pullRequest, text);
  return text;
}
