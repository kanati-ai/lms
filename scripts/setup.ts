// Prepares a new installation: generates the sign-in secret, updates the database,
// creates the first administrator and runs the checks. Safe to run more than once.
// Usage: npm run setup -- --admin-email name@example.org --admin-name "Full Name"
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { "admin-email": { type: "string" }, "admin-name": { type: "string" } },
});
const envFile = ".env.local";
const env = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";

const step = (label: string) => console.log(`\n> ${label}`);
const run = (args: string[]) => {
  const result = spawnSync("npm", ["run", "--silent", ...args], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

if (!/^DATABASE_URL=/m.test(env) && !process.env.DATABASE_URL) {
  console.error(`Add DATABASE_URL (your PostgreSQL connection) to ${envFile} first, then run setup again.`);
  process.exit(1);
}

step("Sign-in secret");
if (/^BETTER_AUTH_SECRET=/m.test(env) || process.env.BETTER_AUTH_SECRET) {
  console.log("Already set.");
} else {
  appendFileSync(
    envFile,
    `${env.endsWith("\n") || env === "" ? "" : "\n"}BETTER_AUTH_SECRET='${randomBytes(48).toString("base64")}'\n`,
  );
  console.log(`Generated and saved to ${envFile}.`);
}

step("Database");
run(["db:migrate"]);

if (values["admin-email"]) {
  step("First administrator");
  run(["admin:create", "--", values["admin-email"], values["admin-name"] ?? ""]);
}

step("Checks");
run(["doctor"]);
