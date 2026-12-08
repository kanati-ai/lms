// Checks an installation is complete and safe: settings, database, migrations, first administrator.
// Usage: npm run doctor            (reads .env.local when present)
import { readFileSync } from "node:fs";
import pg from "pg";
import { isLocalHostname, readinessProblems } from "../app/server/readiness.ts";
import { accountProblems } from "../server/database-account.ts";
import { databaseUrlFrom } from "../server/database-pool.ts";
import { tlsFilesFrom, trustProxyFrom } from "../server/hardening.ts";
import { probeTls } from "../server/tls-probe.ts";

const production = process.env.NODE_ENV !== "development";
let failures = 0;
const ok = (msg: string) => console.log(`  ok    ${msg}`);
const fail = (msg: string) => {
  failures++;
  console.log(`  FIX   ${msg}`);
};

console.log(`Checking Kanati LMS (${production ? "live site" : "development"} settings)\n`);
const provider = process.env.EMAIL_PROVIDER ?? "";
const storageProvider = process.env.STORAGE_PROVIDER ?? (production ? "" : "disk");
const problems = readinessProblems({
  production,
  baseURL: process.env.BASE_URL ?? (production ? undefined : "http://localhost:3000"),
  secret: process.env.BETTER_AUTH_SECRET,
  emailConfigured: provider === "smtp" || (!production && provider === "log"),
  contentURL: process.env.CONTENT_URL,
  demoMode: process.env.DEMO_MODE,
  databaseURL: databaseUrlFrom(process.env),
  tls: tlsFilesFrom(process.env),
  ...(storageProvider === "s3" ? { s3Endpoint: process.env.S3_ENDPOINT ?? "" } : {}),
});
const tlsFiles = tlsFilesFrom(process.env);
for (const [name, file] of [
  ["TLS_CERT_FILE", tlsFiles.cert],
  ["TLS_KEY_FILE", tlsFiles.key],
] as const)
  if (file) {
    try {
      readFileSync(file);
    } catch (error) {
      problems.push(`${name} names ${file}, which cannot be read: ${(error as Error).message}`);
    }
  }
const trust = trustProxyFrom(process.env);
if (typeof trust === "string") problems.push(trust);
else if (production && !trust.header)
  console.log(
    "  note  TRUST_PROXY is not set, so each visitor is counted by the address that connects to this server. Behind a load balancer or proxy, set it, or every visitor shares one sign-in limit (see docs/install.md).",
  );
if (process.env.DATABASE_TLS !== undefined)
  console.log(
    "  note  DATABASE_TLS is set, but it no longer does anything: the database connection is always encrypted. Remove it.",
  );
if (production && !process.env.CONTENT_URL)
  console.log("  note  CONTENT_URL is not set, so SCORM packages cannot be uploaded (see docs/install.md).");
if (provider === "smtp") {
  for (const name of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "EMAIL_FROM"]) {
    if (!process.env[name]) problems.push(`${name} is not set, but EMAIL_PROVIDER is smtp.`);
  }
}
if (storageProvider === "s3") {
  for (const name of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
    if (!process.env[name]) problems.push(`${name} is not set, but STORAGE_PROVIDER is s3.`);
  }
} else if (storageProvider !== "disk") {
  problems.push(
    'STORAGE_PROVIDER must be "disk" (a folder on this server) or "s3" (Amazon S3 or compatible).',
  );
}
if (problems.length === 0) ok("Site address, secret, email and file storage settings");
for (const p of problems) fail(p);
if (process.env.BETTER_AUTH_SECRET_PREVIOUS)
  console.log(
    "  note  BETTER_AUTH_SECRET_PREVIOUS is set: run `npm run secret:reencrypt`, then remove it (docs/install.md, Changing the site's secret).",
  );

// The live address answers only with TLS 1.2 or 1.3 and strong methods (ASVS 9.1.2, 9.1.3). It is checked from
// here as a visitor meets it, through whatever proxy or CDN stands in front of the site.
const site = (() => {
  try {
    return new URL(process.env.BASE_URL ?? "");
  } catch {
    return null;
  }
})();
if (production && site?.protocol === "https:" && !isLocalHostname(site.hostname)) {
  const tls = await probeTls(site.hostname, Number(site.port || 443));
  if (tls.problems.length === 0) ok(`${site.host} accepts only TLS 1.2 and 1.3 with strong methods`);
  for (const p of tls.problems) fail(`${site.host}: ${p} (docs/it/hosting-checks.md)`);
}

// The site's own account (DATABASE_URL), never the owner's address the migrations use.
const url = databaseUrlFrom(process.env);
if (!url) {
  fail("DATABASE_URL is not set.");
} else {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    ok("Database reachable");
    const account = production ? await accountProblems(client) : [];
    if (production && account.length === 0)
      ok("The site's database account is limited to records, and its password has an end date");
    for (const p of account) fail(p);
    const journal = JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")) as {
      entries: unknown[];
    };
    const applied = await client
      .query("select count(*)::int as n from drizzle.__drizzle_migrations")
      .then((r) => r.rows[0].n as number)
      .catch(() => 0);
    if (applied >= journal.entries.length) ok(`Database up to date (${applied} migrations)`);
    else
      fail(
        `Database needs updating: ${applied} of ${journal.entries.length} migrations applied. Run "npm run db:migrate".`,
      );
    const admins = await client
      .query(`select count(*)::int as n from "user" where role = 'admin'`)
      .then((r) => r.rows[0].n as number)
      .catch(() => 0);
    if (admins > 0) ok(`${admins} administrator${admins === 1 ? "" : "s"}`);
    else fail('No administrator yet. Run: npm run admin:create -- name@example.org "Full Name"');
  } catch (error) {
    fail(`Database not reachable: ${(error as Error).message}`);
  } finally {
    await client.end().catch(() => {});
  }
}

console.log(
  failures === 0 ? "\nAll checks passed." : `\n${failures} thing${failures === 1 ? "" : "s"} to fix.`,
);
process.exit(failures === 0 ? 0 : 1);
