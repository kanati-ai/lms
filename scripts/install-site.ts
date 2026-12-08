/**
 * The manual install on Cloudflare and PlanetScale (docs/install.md), one stage at a time:
 *
 *   npm run install:site -- status            what is done, what comes next and what it needs
 *   npm run install:site -- answer --site learn.example.com --domain example.com --region aws-eu-west-2
 *                                               --name "Our Academy" --admin-email you@example.com --admin-name "Your Name"
 *   npm run install:site -- next              run the next stage (safe to repeat)
 *   npm run install:site -- update            after moving to a new version: the database and the site again
 *   npm run install:site -- summary           the site's details, for the person to check (the details stage)
 *   npm run install:site -- disconnect        hand back control: sign out of Cloudflare and forget the PlanetScale token
 *   npm run install:site -- reset             trial installs only: delete the site and everything made for it,
 *                                             keeping the accounts and the web address (never Kanati's own sites)
 *
 * PlanetScale is reached with a service token from the organisation's settings, given once in the environment as
 * PLANETSCALE_SERVICE_TOKEN_ID and PLANETSCALE_SERVICE_TOKEN; the accounts stage keeps it in .env.site until disconnect.
 *
 * Progress and answers are kept in .kanati-site.json, the site's settings in site.wrangler.jsonc and the database
 * address in .env.site: all on this computer only, never in the repository. Nothing secret is ever printed.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolveNs } from "node:dns/promises";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type Answers,
  emptyProgress,
  missing,
  nextStage,
  PAGE_STEP,
  type Progress,
  protectedSite,
  siteConfig,
  slugFor,
  validHost,
} from "./install-plan.ts";
import * as ps from "./planetscale.ts";

const PROGRESS = ".kanati-site.json";
const CONFIG = "site.wrangler.jsonc";
const SECRETS = ".env.site";

const load = (): Progress =>
  existsSync(PROGRESS) ? JSON.parse(readFileSync(PROGRESS, "utf8")) : emptyProgress();
const save = (p: Progress) => writeFileSync(PROGRESS, `${JSON.stringify(p, null, 2)}\n`);
const say = (s: string) => console.log(s);
function stop(message: string): never {
  console.error(`\nNot finished: ${message}`);
  process.exit(1);
}
/** Runs a command; its output is shown only when asked, so nothing secret is echoed. */
function run(
  cmd: string,
  args: string[],
  opts: { show?: boolean; input?: string; env?: Record<string, string | undefined> } = {},
) {
  const env: Record<string, string | undefined> = { ...process.env, ...opts.env };
  for (const [k, v] of Object.entries(opts.env ?? {})) if (v === undefined) delete env[k];
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    input: opts.input,
    stdio: opts.show ? "inherit" : ["pipe", "pipe", "pipe"],
    env: env as NodeJS.ProcessEnv,
  });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}
const secret = (key: string) => {
  const line = existsSync(SECRETS)
    ? readFileSync(SECRETS, "utf8")
        .split("\n")
        .find((l) => l.startsWith(`${key}=`))
    : undefined;
  return line?.slice(key.length + 1);
};
const keep = (key: string, value: string) => {
  const rest = existsSync(SECRETS)
    ? readFileSync(SECRETS, "utf8")
        .split("\n")
        .filter((l) => l && !l.startsWith(`${key}=`))
    : [];
  writeFileSync(SECRETS, `${[...rest, `${key}=${value}`].join("\n")}\n`, { mode: 0o600 });
};

/** The PlanetScale service token: from the environment the first time, then from .env.site. */
function planetscaleToken(): ps.ServiceToken | null {
  const id = process.env.PLANETSCALE_SERVICE_TOKEN_ID || secret("PLANETSCALE_SERVICE_TOKEN_ID");
  const token = process.env.PLANETSCALE_SERVICE_TOKEN || secret("PLANETSCALE_SERVICE_TOKEN");
  return id && token ? { id, token } : null;
}
const needToken = (): ps.ServiceToken =>
  planetscaleToken() ??
  stop(
    "PlanetScale is not connected: set PLANETSCALE_SERVICE_TOKEN_ID and PLANETSCALE_SERVICE_TOKEN (docs/install.md), then run the accounts stage.",
  );
/** Runs a PlanetScale step, turning its problems into a plain stop. */
async function planetscale<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (e) {
    stop(e instanceof Error ? e.message : String(e));
  }
}
/** Cloudflare's own interface, signed in as wrangler is. */
async function cloudflare(path: string, init: RequestInit = {}) {
  const r = run("npx", ["wrangler", "auth", "token", "--json"]);
  const token = JSON.parse(r.out.slice(r.out.indexOf("{"))).token as string;
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  return (await res.json()) as { success: boolean; result: unknown; result_info?: { cursor?: string } };
}

const stages: Record<string, (p: Progress) => Promise<void> | void> = {
  check() {
    const major = Number(process.versions.node.split(".")[0]);
    if (major < 24)
      stop(`this computer has Node.js ${process.versions.node}; version 24 or later is needed (nodejs.org).`);
    if (!run("git", ["--version"]).ok) stop("git is not installed on this computer.");
    if (!existsSync("node_modules")) {
      say("Installing the parts Kanati LMS is built from (a few minutes)...");
      if (!run("npm", ["ci"], { show: true }).ok) stop("installing the parts did not finish.");
    }
    say("This computer has everything needed.");
  },
  async accounts(p) {
    // Approval pages must open in the browser they signed up in: an approval finished in another is refused.
    const env: Record<string, string | undefined> = {};
    const browser = p.answers.browser ?? "";
    if (browser && !/^[A-Za-z0-9 .-]{2,40}$/.test(browser)) stop("that browser name doesn't look right.");
    if (process.platform === "darwin" && browser) {
      const dir = mkdtempSync(join(tmpdir(), "kanati-open-"));
      writeFileSync(join(dir, "open"), `#!/bin/sh\nexec /usr/bin/open -a "${browser}" "$@"\n`);
      chmodSync(join(dir, "open"), 0o755);
      env.PATH = `${dir}:${process.env.PATH}`;
    }
    if (!run("npx", ["wrangler", "whoami"]).out.includes("You are logged in")) {
      say(`A Cloudflare page will open in ${browser || "the browser"}: sign in and approve.`);
      if (!run("npx", ["wrangler", "login"], { show: true, env }).ok) stop("Cloudflare was not connected.");
    }
    const token = needToken();
    const orgs = await planetscale(() => ps.organisations(token));
    const org = p.answers.planetscaleOrg ?? (orgs.length === 1 ? orgs[0] : undefined);
    if (!org || !orgs.includes(org))
      stop(
        `the PlanetScale token can see ${orgs.length ? orgs.join(", ") : "no organisation"}; say which to use with: npm run install:site -- answer --planetscale-org <name>.`,
      );
    p.answers.planetscaleOrg = org;
    keep("PLANETSCALE_SERVICE_TOKEN_ID", token.id);
    keep("PLANETSCALE_SERVICE_TOKEN", token.token);
    save(p);
    say(`Cloudflare and PlanetScale (${org}) are connected.`);
  },
  async domain(p) {
    const { domain = "", site = "" } = p.answers;
    if (!validHost(domain) || !validHost(site))
      stop("the domain or the site address does not look like a web address.");
    if (!site.endsWith(`.${domain}`))
      stop(`the site address must be part of ${domain}, for example learn.${domain}.`);
    const ns = await resolveNs(domain).catch(() => [] as string[]);
    if (!ns.some((n) => n.endsWith("cloudflare.com")))
      stop(
        `${domain} is not managed by Cloudflare yet. Buy it in Cloudflare (Domain Registration), or move it there, then try again.`,
      );
    say(`${domain} is on Cloudflare; the site will be at https://${site}.`);
  },
  async database(p) {
    const token = needToken();
    const org = p.answers.planetscaleOrg ?? stop("PlanetScale is not connected yet: run the accounts stage.");
    const name = slugFor(p.answers.site ?? "");
    const region = p.answers.region ?? "";
    let db = await planetscale(() => ps.getDatabase(token, org, name));
    if (!db) {
      const clusterSize = await planetscale(() => ps.smallestSize(token, org, region));
      say(`Making the database (${clusterSize}, ${region}); it takes a few minutes to start...`);
      db = await planetscale(() => ps.createDatabase(token, org, { name, region, clusterSize }));
    }
    p.ids.database = name;
    save(p);
    db = await planetscale(() => ps.waitReady(token, org, name));
    // The password is shown once: keep the connection straight away. Running again makes a fresh login.
    if (!secret("SITE_DATABASE_URL")) {
      const branch = db.defaultBranch;
      const login = await planetscale(() =>
        ps.createLogin(token, org, name, branch, `kanati-${Date.now().toString(36)}`),
      );
      keep("SITE_DATABASE_URL", ps.connectionString(login));
    }
    say(
      "The database is ready: PlanetScale Postgres, the smallest size, with PlanetScale's automatic backups.",
    );
  },
  storage(p) {
    const slug = slugFor(p.answers.site ?? "");
    p.ids.bucket = `${slug}-files`;
    const r = run("npx", ["wrangler", "r2", "bucket", "create", p.ids.bucket]);
    if (/enable R2|10042/i.test(r.out))
      stop(
        "Cloudflare's file storage (R2) is not switched on yet: it needs switching on once in the dashboard.",
      );
    if (!r.ok && !/already exists/i.test(r.out)) stop("file storage could not be created.");
    if (!p.ids.hyperdrive) {
      const h = run("npx", [
        "wrangler",
        "hyperdrive",
        "create",
        slug,
        `--connection-string=${secret("SITE_DATABASE_URL")}`,
        "--caching-disabled",
        // PlanetScale's smallest database allows 25 connections; Cloudflare's default pool of 60 overbooks it.
        "--origin-connection-limit=15",
      ]);
      const id = h.out.match(/[0-9a-f]{32}/)?.[0];
      if (!h.ok || !id) stop("the database connection on Cloudflare could not be created.");
      p.ids.hyperdrive = id;
    }
    save(p);
    say("File storage and the database connection are ready.");
  },
  email(p) {
    const r = run("npx", ["wrangler", "email", "sending", "enable", p.answers.site ?? ""]);
    if (!r.ok && !/already/i.test(r.out)) stop("email sending could not be switched on.");
    say(`Sign-in emails will come from noreply@${p.answers.site}.`);
  },
  details(p) {
    say(
      `Confirmed: ${p.answers.name}, at https://${p.answers.site}, run by ${p.answers.adminName} (${p.answers.adminEmail}).`,
    );
  },
  settings(p) {
    writeFileSync(CONFIG, `${JSON.stringify(siteConfig(p), null, 2)}\n`);
    const key = randomBytes(48).toString("base64url");
    const r = run("npx", ["wrangler", "secret", "put", "BETTER_AUTH_SECRET", "--config", CONFIG], {
      input: key,
    });
    if (!r.ok) stop("the site's private key could not be stored.");
    say("The site's settings and private key are in place.");
  },
  admin(p) {
    const env = { DATABASE_URL: secret("SITE_DATABASE_URL"), DATABASE_URL_UNPOOLED: undefined };
    if (!run("node", ["scripts/migrate.ts"], { env }).ok) stop("the database could not be prepared.");
    if (
      !run("node", ["scripts/create-admin.ts", p.answers.adminEmail ?? "", p.answers.adminName ?? ""], {
        env,
      }).ok
    )
      stop("the administrator could not be created.");
    say(`${p.answers.adminEmail} is the administrator.`);
  },
  async online(p) {
    const env = { KANATI_SITE_CONFIG: CONFIG };
    if (!run("npm", ["run", "build:cloudflare"], { env }).ok) stop("the site could not be built.");
    const version = JSON.parse(readFileSync("package.json", "utf8")).version;
    if (!run("npx", ["wrangler", "deploy", "--var", `APP_VERSION:${version}`]).ok)
      stop("the site could not be put online.");
    say("Waiting for the site to answer (new addresses can take a few minutes)...");
    for (let i = 0; i < 40; i++) {
      const ok = await fetch(`https://${p.answers.site}/health`)
        .then(async (r) => r.ok && (await r.json()).status === "ok")
        .catch(() => false);
      if (ok) {
        const checks = run("npm", ["run", "test:live"], {
          env: { LIVE_URL: `https://${p.answers.site}`, KANATI_SITE_CONFIG: CONFIG },
        });
        if (!checks.ok) stop("the site is online but did not pass all of its safety checks.");
        say(`Kanati LMS is online at https://${p.answers.site}. Sign in with ${p.answers.adminEmail}.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 15_000));
    }
    stop("the site did not answer within ten minutes; run this stage again shortly.");
  },
};

/**
 * For trial installs only: deletes the site and everything made for it, keeping the accounts, their plans and the
 * web address, so the install can be run again from step 3. Refuses Kanati's own sites and any Cloudflare account
 * holding Kanati's domain, and asks for --yes.
 */
async function reset(p: Progress) {
  const { site = "", domain = "" } = p.answers;
  if (!site) stop("there is no install here to reset.");
  if (protectedSite(site)) stop(`${site} is one of Kanati's own sites; the reset never touches those.`);
  if (!process.argv.includes("--yes"))
    stop("this deletes the site, its files and its database. Add --yes to go ahead.");
  const zones = (await cloudflare("/zones?per_page=50")).result as {
    id: string;
    name: string;
    account: { id: string };
  }[];
  if (!Array.isArray(zones)) stop("could not read the Cloudflare account.");
  if (zones.some((z) => protectedSite(z.name)))
    stop("this Cloudflare account holds Kanati's own domain; the reset refuses to run in it.");
  const account = zones.find((z) => z.name === domain)?.account.id;
  if (!account) stop(`${domain} is not in the Cloudflare account signed in here.`);
  const slug = slugFor(site);
  const removed: string[] = [];
  if (run("npx", ["wrangler", "delete", slug, "--force"]).ok) removed.push("the site");
  const bucket = p.ids.bucket ?? `${slug}-files`;
  for (;;) {
    const list = await cloudflare(`/accounts/${account}/r2/buckets/${bucket}/objects?per_page=1000`);
    const keys = ((list.result as { key: string }[] | null) ?? []).map((o) => o.key);
    if (!list.success || keys.length === 0) break;
    for (const k of keys)
      await cloudflare(`/accounts/${account}/r2/buckets/${bucket}/objects/${encodeURIComponent(k)}`, {
        method: "DELETE",
      });
  }
  if (run("npx", ["wrangler", "r2", "bucket", "delete", bucket]).ok) removed.push("its file storage");
  if (p.ids.hyperdrive && run("npx", ["wrangler", "hyperdrive", "delete", p.ids.hyperdrive]).ok)
    removed.push("its database connection");
  // Its question goes unanswered here and counts as "no", so --force; and success is read from what it says.
  if (
    /Email Sending disabled/i.test(
      run("npx", ["wrangler", "email", "sending", "disable", site, "--force"]).out,
    )
  )
    removed.push("its email sending");
  const token = planetscaleToken();
  const org = p.answers.planetscaleOrg;
  if (
    p.ids.database &&
    token &&
    org &&
    (await ps.deleteDatabase(token, org, p.ids.database).catch(() => false))
  )
    removed.push("its database");
  else if (p.ids.database)
    say(
      `The database ${p.ids.database} was not deleted (the service token needs the delete_databases permission): delete it in PlanetScale.`,
    );
  for (const f of [PROGRESS, CONFIG, SECRETS]) rmSync(f, { force: true });
  say(`Reset: removed ${removed.join(", ") || "nothing"}, and this computer's notes about the install.`);
  say("Kept: the Cloudflare and PlanetScale accounts, their plans and the web address.");
  // Switching email sending off leaves its DMARC record behind, and Cloudflare's command line cannot read or change
  // DNS, so the person deletes it.
  say(
    `In Cloudflare's DNS page for ${domain}, delete the TXT record _dmarc.${site} if it is there: email sending leaves it behind.`,
  );
}

const [command] = process.argv.slice(2);
const p = load();
if (command === "answer") {
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      ...Object.fromEntries(
        ["domain", "site", "region", "planetscale-org", "name", "admin-email", "admin-name", "browser"].map(
          (k) => [k, { type: "string" as const }],
        ),
      ),
      confirmed: { type: "boolean" as const },
    },
  });
  // Changing any detail the person checked means checking them again.
  if (Object.keys(values).some((k) => ["site", "name", "admin-email", "admin-name"].includes(k)))
    delete p.answers.confirmed;
  if (values.confirmed) p.answers.confirmed = "yes";
  const map: Record<string, keyof Answers> = {
    "admin-email": "adminEmail",
    "admin-name": "adminName",
    "planetscale-org": "planetscaleOrg",
  };
  for (const [k, v] of Object.entries(values) as [string, string | boolean | undefined][]) {
    if (typeof v !== "string") continue;
    // Addresses and regions are lower case; names keep their capitals.
    p.answers[map[k] ?? (k as keyof Answers)] =
      k === "name" || k === "admin-name" || k === "browser" ? v.trim() : v.trim().toLowerCase();
  }
  save(p);
  say("Saved.");
} else if (command === "status" || !command) {
  const next = nextStage(p);
  say(`Done: ${p.done.join(", ") || "nothing yet"}.`);
  say(
    next
      ? `Next: ${next}.${missing(p, next).length ? ` It needs: ${missing(p, next).join(", ")}.` : ""}`
      : "The install is complete.",
  );
  say(`Plan page: ${next ? `step ${PAGE_STEP[next]}` : "step 9, signing in"}.`);
} else if (command === "summary") {
  const a = p.answers;
  say(`Site name: ${a.name ?? "(not chosen)"}`);
  say(`Address: https://${a.site ?? "(not chosen)"}`);
  say(`First administrator: ${a.adminName ?? "(not chosen)"}, ${a.adminEmail ?? "(not chosen)"}`);
  say(`Sign-in emails come from: noreply@${a.site ?? "(the address)"} (it receives no replies)`);
  say(
    a.confirmed
      ? "Confirmed by the person."
      : "Not yet confirmed: npm run install:site -- answer --confirmed",
  );
} else if (command === "disconnect") {
  // Hand back control: nothing on this computer stays signed in to their accounts.
  // Cloudflare's sign-out also cancels the access on Cloudflare's side.
  run("npx", ["wrangler", "logout"]);
  // The PlanetScale token is forgotten here; only PlanetScale can cancel it, so the person deletes it there.
  if (existsSync(SECRETS))
    writeFileSync(
      SECRETS,
      readFileSync(SECRETS, "utf8")
        .split("\n")
        .filter((l) => !l.startsWith("PLANETSCALE_SERVICE_TOKEN"))
        .join("\n"),
      { mode: 0o600 },
    );
  say(
    "Signed out of Cloudflare and forgot the PlanetScale token on this computer. Delete the token in PlanetScale too: your organisation's Settings, then Service tokens.",
  );
} else if (command === "reset") {
  await reset(p);
} else if (command === "next") {
  const next = nextStage(p);
  if (!next) say("The install is complete.");
  else {
    const need = missing(p, next);
    if (need.length)
      stop(`the ${next} stage needs: ${need.join(", ")} (npm run install:site -- answer ...).`);
    await stages[next]?.(p);
    p.done.push(next);
    save(p);
  }
} else if (command === "update") {
  if (nextStage(p)) stop("the install is not complete yet; carry on with: npm run install:site -- next.");
  p.done = p.done.filter((s) => s !== "admin" && s !== "online");
  save(p);
  say("Ready to update: run npm run install:site -- next twice (the database, then the site).");
} else {
  stop("say status, answer, summary, next, update, disconnect or reset.");
}
