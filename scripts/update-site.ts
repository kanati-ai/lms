/**
 * The guided update of an installed site (decision 27; the install guide in `docs/install.md`
 * follows these steps with the person). Run in the folder the site was installed from, after the install finished:
 *
 *   npm run update:site -- check vX.Y.Z     before anything changes: what the newer versions bring, the product's
 *                                           own files that differ from the release the site runs, and add-ons that
 *                                           do not work with vX.Y.Z. Stops (exit 1) if either would be lost or break.
 *   npm run update:site -- backup vX.Y.Z    a copy of the site's database, taken on Neon as a branch named for the
 *                                           move, before the update changes it. Stops if the copy is not there.
 *   npm run update:site -- restore          puts the database back from the last copy, keeping the failed state
 *                                           under its own name, for when the new version fails its checks.
 *   npm run update:site -- add <id>         a published add-on (docs/features/published-add-ons.md): downloads it,
 *                                           checks Kanati's seal on the list and on the add-on, refuses a changed
 *                                           copy, and puts it in the add-ons folder. Nothing is written if any
 *                                           check fails. The site is then backed up and updated as below.
 *
 * The update itself is then: check out the release, `npm ci`, `npm run install:site -- update`, and
 * `npm run install:site -- next` twice (the database, then the site, which runs the site's own checks). If that
 * fails: restore, check out the old release again, `npm ci`, and the same three install commands.
 *
 * Adding a published add-on is the same update with no new version: `add <id>`, `backup <the release it runs>`,
 * then `npm run install:site -- update` and `npm run install:site -- next` twice. If that fails: restore, take the
 * add-on's folder out of the add-ons folder (and put back the earlier version, if `add` kept one), and run the
 * three install commands again.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { accessLabels } from "../app/config/addons.ts";
import { addPublishedAddon, NotAdded } from "../app/server/addon-install.ts";
import { addonListSource } from "../app/server/addon-list.ts";
import { compareVersions, releasesFromChangelog } from "../app/server/release-list.ts";
import { addonsReadyFor, changedProductFiles, runningRelease } from "../app/server/update-checks.ts";

const PROGRESS = ".kanati-site.json";
const LAST_BACKUP = ".kanati-update.json";
const say = (s: string) => console.log(s);
function stop(message: string): never {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

/** Neon's command line, with this install's own sign-in when one is set; output kept back so nothing secret shows. */
const NEON_DIR = process.env.KANATI_NEON_CONFIG;
function neon(args: string[]) {
  const r = spawnSync(
    "npx",
    ["-y", "neonctl@2", ...args, "-o", "json", ...(NEON_DIR ? ["--config-dir", NEON_DIR] : [])],
    {
      encoding: "utf8",
    },
  );
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout) as unknown;
  } catch {
    return null;
  }
}

function projectId(): string {
  if (!existsSync(PROGRESS)) stop("this folder has no finished install (.kanati-site.json is missing).");
  const p = JSON.parse(readFileSync(PROGRESS, "utf8")) as {
    ids?: { neonProject?: string; database?: string };
  };
  const id = p.ids?.neonProject;
  // Installs made since the manual install moved to PlanetScale record a PlanetScale database, which this command
  // cannot copy yet: say so plainly, before anything is changed, rather than ask for a Neon project.
  if (!id && p.ids?.database)
    stop(
      `this site's database (${p.ids.database}) is on PlanetScale, and this command can only back up a database on Neon. Nothing has changed. Do not update until the database has a backup.`,
    );
  if (!id) stop("the install did not record its Neon project.");
  return id;
}

function defaultBranch(project: string): { id: string; name: string } {
  const list = neon(["branches", "list", "--project-id", project]) as
    | { id: string; name: string; default?: boolean }[]
    | null;
  const main = Array.isArray(list) ? list.find((b) => b.default) : undefined;
  if (!main) stop("Neon did not answer; sign in to Neon (npx neonctl@2 auth) and try again.");
  return main;
}

const [command, target = ""] = process.argv.slice(2);
const version = (tag: string) => tag.replace(/^v/, "");

if (command === "check") {
  if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(target))
    stop("say which release: npm run update:site -- check vX.Y.Z.");
  const from = runningRelease();
  if (!from) stop("this folder is not on a released version of Kanati LMS.");
  if (compareVersions(version(target), version(from)) <= 0) stop(`this site already runs ${from}.`);
  // What the newer versions bring, from the release's own notes.
  const spawn = spawnSync("git", ["show", `${target}:CHANGELOG.md`], { encoding: "utf8" });
  if (spawn.status !== 0) stop(`${target} is not here yet; run git fetch --tags first.`);
  const releases = releasesFromChangelog(spawn.stdout).filter(
    (r) => compareVersions(r.version, version(from)) > 0 && compareVersions(r.version, version(target)) <= 0,
  );
  const newest = releases[0];
  if (newest && compareVersions(version(from), newest.updatesFrom) < 0)
    stop(`${target} can only be reached from ${newest.updatesFrom} or later; update to that first.`);
  say(`This site runs ${from}. ${target} brings:`);
  for (const r of releases) {
    say(`\n${r.version} (${r.date})${r.urgent ? ", with an urgent security fix" : ""}`);
    for (const n of r.notes) say(`- ${n}`);
  }
  const changed = changedProductFiles(from);
  const addons = addonsReadyFor(version(target));
  const notReady = addons.filter((a) => !a.ready);
  say(
    changed.length
      ? `\nThe product's own files that differ from ${from} (they would be lost unless carried across):\n${changed.map((f) => `- ${f}`).join("\n")}`
      : `\nNone of the product's own files differ from ${from}.`,
  );
  say(
    addons.length
      ? `\nAdd-ons:\n${addons.map((a) => `- ${a.name}: ${a.ready ? `works with ${version(target)}` : a.problem}`).join("\n")}`
      : "\nNo add-ons.",
  );
  if (changed.length) stop("decide with the person, file by file, whether each change is carried across.");
  if (notReady.length) stop("update or switch off the add-ons that are not ready, then check again.");
  say("\nReady: back up next (npm run update:site -- backup " + target + ").");
} else if (command === "backup") {
  if (!/^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(target))
    stop("say which release: npm run update:site -- backup vX.Y.Z.");
  const project = projectId();
  const main = defaultBranch(project);
  const from = runningRelease() ?? "unknown";
  const name = `before-${from}-to-${target}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
  const made = neon(["branches", "create", "--project-id", project, "--name", name, "--parent", main.id]) as {
    branch?: { id: string; name: string };
  } | null;
  const id = made?.branch?.id;
  if (!id) stop("the copy of the database could not be made; nothing has changed.");
  const check = neon(["branches", "get", id, "--project-id", project]) as { id?: string } | null;
  if (check?.id !== id)
    stop("the copy of the database could not be found after making it; nothing has changed.");
  writeFileSync(
    LAST_BACKUP,
    `${JSON.stringify({ project, branch: { id, name }, main, from, to: target, at: new Date().toISOString() }, null, 2)}\n`,
  );
  say(`A copy of the database is kept on Neon as "${name}". The update can go ahead.`);
} else if (command === "restore") {
  if (!existsSync(LAST_BACKUP)) stop("there is no copy of the database from an update to put back.");
  const b = JSON.parse(readFileSync(LAST_BACKUP, "utf8")) as {
    project: string;
    branch: { id: string; name: string };
    main: { id: string; name: string };
    from: string;
  };
  const keep = `failed-update-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
  const done = neon([
    "branches",
    "restore",
    b.main.id,
    b.branch.id,
    "--project-id",
    b.project,
    "--preserve-under-name",
    keep,
  ]);
  if (!done)
    stop("Neon did not put the database back. The copy is still there, named " + b.branch.name + ".");
  say(
    `The database is back as it was before the update (from "${b.branch.name}"). The failed state is kept as "${keep}". ` +
      `Now check out ${b.from} again, run npm ci, then npm run install:site -- update and npm run install:site -- next twice.`,
  );
} else if (command === "add") {
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/.test(target))
    stop("say which add-on, by its id: npm run update:site -- add <author>/<name>.");
  const from = runningRelease();
  if (!from) stop("this folder is not on a released version of Kanati LMS.");
  const source = addonListSource(process.env);
  if (source.test) say(`Reading the test list of published add-ons at ${source.url}.`);
  try {
    const added = await addPublishedAddon({ id: target, source, siteVersion: version(from) });
    const e = added.entry;
    say(`${e.name} ${e.version}, by ${e.author.name}, is in the add-ons folder (addons/${added.folder}).`);
    say("Its seal was checked: it is exactly the copy Kanati published.");
    say(`\nWhat it adds: ${e.adds.map((a) => a.label).join("; ")}.`);
    say(
      e.needs.length
        ? `What it needs:\n${e.needs.map((n) => `- ${accessLabels[n as keyof typeof accessLabels] ?? n}`).join("\n")}`
        : "It asks for no access to the site's data.",
    );
    if (e.sends.length)
      say(
        `What it sends off the site:\n${e.sends.map((x) => `- ${x.what} to ${x.to}, ${x.when}`).join("\n")}`,
      );
    if (added.replaced)
      say(`\nIt replaced version ${added.replaced.version}, which is kept in ${added.replaced.keptIn}.`);
    say(
      `\nNext: npm run update:site -- backup ${from}, then npm run install:site -- update and npm run install:site -- next twice. ` +
        "It arrives switched off; switch it on in Settings, Add-ons once the update has passed.",
    );
  } catch (e) {
    if (e instanceof NotAdded) stop(e.message);
    throw e;
  }
} else {
  stop("say check vX.Y.Z, backup vX.Y.Z, restore or add <id>.");
}
