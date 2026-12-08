// Resets someone's second sign-in check (decision 0034), for when the only administrator has lost both their phone
// and their backup codes. They set up their authenticator app again at their next sign-in.
// Usage: npm run check:reset -- name@example.org
import pg from "pg";
import { isEmailAddress } from "../app/config/email-address.ts";
import { openPersonal, searchHash } from "../app/server/crypto.server.ts";

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !isEmailAddress(email)) {
  console.error("Usage: npm run check:reset -- name@example.org");
  process.exit(1);
}
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
// Addresses are stored encrypted and found by their keyed hash, with the site's secret (decision 0059).
const secret = process.env.BETTER_AUTH_SECRET;
const hash = secret ? await searchHash(secret, `e:${email}`) : null;
const found = await client.query(
  `select id, name from "user" where email_hash = $2 or (email not like 'pd:%' and lower(email) = $1)`,
  [email, hash],
);
const row = found.rows[0] as { id: string; name: string } | undefined;
const opened = row && secret ? await openPersonal(secret, row.name) : row?.name;
const person = row ? { id: row.id, name: typeof opened === "string" ? opened : "" } : undefined;
if (!person) {
  await client.end();
  console.error(`No one signs in with ${email}.`);
  process.exit(1);
}
const gone = await client.query(`delete from sign_in_checks where user_id = $1`, [person.id]);
if (gone.rowCount)
  await client.query(
    `insert into audit_events (actor_kind, action, target, details) values ('system', 'sign-in-check.reset', $1, $2)`,
    [person.name, JSON.stringify({ userId: person.id, from: "command line" })],
  );
await client.end();
console.log(
  gone.rowCount
    ? `${email}'s multi-factor authentication is reset. They set up their app again when they next sign in.`
    : `${email} hasn't set up multi-factor authentication. Nothing changed.`,
);
