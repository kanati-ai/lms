/**
 * The guided install's plan: its stages in order, what each needs from the
 * person, and the settings file for their site. Kept free of side effects so it can be tested.
 */

export const STAGES = [
  "check",
  "accounts",
  "domain",
  "database",
  "storage",
  "email",
  "details",
  "settings",
  "admin",
  "online",
] as const;
export type Stage = (typeof STAGES)[number];

export type Answers = {
  /** The domain they own on Cloudflare, for example example.com. */
  domain?: string;
  /** The site's own address, for example learn.example.com. */
  site?: string;
  /** Where the database lives, a PlanetScale region such as aws-eu-west-2 (London). */
  region?: string;
  /** The PlanetScale organisation to make the database in, when the service token can see more than one. */
  planetscaleOrg?: string;
  name?: string;
  adminEmail?: string;
  adminName?: string;
  /** The browser they signed up in (on a Mac, its name, such as Safari): approval pages open there. */
  browser?: string;
  /** "yes" once the person has checked the site's name, address and administrator in a summary. */
  confirmed?: string;
};

export type Progress = {
  answers: Answers;
  done: Stage[];
  ids: { database?: string; hyperdrive?: string; bucket?: string };
};

export const emptyProgress = (): Progress => ({ answers: {}, done: [], ids: {} });

/** What each stage needs answered before it can run. */
export const NEEDS: Partial<Record<Stage, (keyof Answers)[]>> = {
  domain: ["domain", "site"],
  database: ["region"],
  details: ["name", "adminEmail", "adminName", "confirmed"],
};

/** Which step of the plan page (docs/install-plan.html) each stage belongs to. Step 9, signing in, follows. */
export const PAGE_STEP: Record<Stage, number> = {
  check: 1,
  accounts: 1,
  domain: 2,
  database: 3,
  storage: 4,
  email: 4,
  details: 5,
  settings: 6,
  admin: 7,
  online: 8,
};

/** Kanati's own sites, which the reset must never touch: nor any account that holds their domain. */
export const protectedSite = (site: string) => /(^|\.)kanati\.ai$/i.test(site);

/** The next stage still to do, or null when the install is complete. */
export function nextStage(p: Progress): Stage | null {
  return STAGES.find((s) => !p.done.includes(s)) ?? null;
}

/** Answers a stage still needs from the person. */
export function missing(p: Progress, stage: Stage): (keyof Answers)[] {
  return (NEEDS[stage] ?? []).filter((k) => !p.answers[k]?.trim());
}

/** A short, safe name for the site's resources, from its address: learn.example.com -> learn-example-com. */
export function slugFor(site: string) {
  return site
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
}

/** The second address SCORM packages run on, beside the site's own (decision 0008). */
export function contentHost(site: string) {
  const [first, ...rest] = site.split(".");
  return [`${first}-content`, ...rest].join(".");
}

const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
export const validHost = (h: string) => HOST.test(h.toLowerCase());

/** The site's own settings file for Cloudflare: never holds secrets. */
export function siteConfig(p: Progress) {
  const { site = "", name = "Kanati LMS" } = p.answers;
  const slug = slugFor(site);
  return {
    $schema: "node_modules/wrangler/config-schema.json",
    name: slug,
    main: "./workers/app.ts",
    compatibility_date: "2026-10-01",
    compatibility_flags: ["nodejs_compat"],
    // Cloudflare's own record of each request holds its address; the site writes its own, by path (docs/it/logs-and-alerts.md).
    observability: { enabled: true, logs: { invocation_logs: false } },
    routes: [
      { pattern: site, custom_domain: true },
      { pattern: contentHost(site), custom_domain: true },
    ],
    workers_dev: false,
    // Background jobs every 15 minutes, so the database can rest in between.
    triggers: { crons: ["*/15 * * * *"] },
    vars: {
      BASE_URL: `https://${site}`,
      CONTENT_URL: `https://${contentHost(site)}`,
      SITE_NAME: name,
      EMAIL_FROM: `noreply@${site}`,
    },
    send_email: [{ name: "EMAIL", allowed_sender_addresses: [`noreply@${site}`] }],
    r2_buckets: [{ binding: "FILES", bucket_name: p.ids.bucket ?? `${slug}-files` }],
    hyperdrive: [{ binding: "HYPERDRIVE", id: p.ids.hyperdrive ?? "" }],
  };
}
