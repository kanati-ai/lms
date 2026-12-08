// After the site's secret is changed (decision 0039): writes every encrypted value again under the new secret, so
// the previous one can be removed. Needs the database address and both secrets; nothing secret is printed.
// Usage: BETTER_AUTH_SECRET=<new> BETTER_AUTH_SECRET_PREVIOUS=<old> DATABASE_URL=<address> npm run secret:reencrypt
import "./network.ts";
import pg from "pg";
import { rememberPreviousSecret } from "../app/server/crypto.server.ts";
import { reencryptAll } from "../app/server/reencrypt.server.ts";

const secret = process.env.BETTER_AUTH_SECRET;
const previous = process.env.BETTER_AUTH_SECRET_PREVIOUS;
// DATABASE_URL only: an address given for this run must never be swapped for another database's unpooled address.
const url = process.env.DATABASE_URL;
if (!secret || !url) {
  console.error(
    "Set BETTER_AUTH_SECRET (the new secret) and DATABASE_URL, and BETTER_AUTH_SECRET_PREVIOUS (the old one).",
  );
  process.exit(1);
}
if (!previous)
  console.log("BETTER_AUTH_SECRET_PREVIOUS is not set, so only values in the older form are rewritten.");
rememberPreviousSecret(secret, previous);

const client = new pg.Client({ connectionString: url });
await client.connect();
let unreadable = 0;
try {
  for (const r of await reencryptAll(client, secret)) {
    unreadable += r.unreadable;
    console.log(
      `  ${r.name}: ${r.rewritten} rewritten, ${r.alreadyCurrent} already up to date${r.unreadable ? `, ${r.unreadable} unreadable` : ""}${r.retired ? `, ${r.retired} unreadable and retired (a new one is made when Claude next connects)` : ""}`,
    );
  }
} finally {
  await client.end();
}
if (unreadable > 0) {
  console.log(
    `\n${unreadable} value(s) could be read with neither secret and were left as they are. Check BETTER_AUTH_SECRET_PREVIOUS is the old secret; if it is, those values were already unreadable and must be entered again.`,
  );
  process.exit(2);
}
console.log("\nEverything is under the current secret. BETTER_AUTH_SECRET_PREVIOUS can now be removed.");
