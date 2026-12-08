// Creates (or promotes) an administrator account. Used by the installer for the first administrator.
// Usage: npm run admin:create -- name@example.org "Full Name"
import { randomUUID } from "node:crypto";
import pg from "pg";
import { isEmailAddress } from "../app/config/email-address.ts";
import { sealPersonal, searchHash } from "../app/server/crypto.server.ts";
import { indexTexts } from "../app/server/person-index.ts";

const [emailArg, ...nameParts] = process.argv.slice(2);
const email = emailArg?.trim().toLowerCase();
if (!email || !isEmailAddress(email)) {
  console.error('Usage: npm run admin:create -- name@example.org "Full Name"');
  process.exit(1);
}
const name = nameParts.join(" ").trim() || email;
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
// Names and addresses are stored encrypted, found by the address's keyed hash (decision 0059). Without the site's
// secret here, the account is stored as before and the site's hourly jobs encrypt it.
const secret = process.env.BETTER_AUTH_SECRET;
const hash = secret ? await searchHash(secret, `e:${email}`) : null;
const existing = await client.query(
  `select id, role from "user" where email_hash = $2 or (email not like 'pd:%' and lower(email) = $1)`,
  [email, hash],
);
if (existing.rows[0]?.role === "admin") {
  await client.end();
  console.log(`${email} is already an administrator. Nothing changed.`);
  process.exit(0);
}
const id = (existing.rows[0]?.id as string | undefined) ?? randomUUID();
const result = existing.rows[0]
  ? await client.query(
      `update "user" set role = 'admin', updated_at = now() where id = $1 returning false as created`,
      [id],
    )
  : await client.query(
      `insert into "user" (id, name, email, email_hash, email_verified, role, created_at, updated_at)
       values ($1, $2, $3, $4, true, 'admin', now(), now())
       returning true as created`,
      [
        id,
        secret ? await sealPersonal(secret, name) : name,
        secret ? await sealPersonal(secret, email) : email,
        hash,
      ],
    );
if (secret && result.rows[0]?.created)
  for (const text of new Set(indexTexts(name, email)))
    await client.query(`insert into person_search (user_id, hash) values ($1, $2) on conflict do nothing`, [
      id,
      await searchHash(secret, text),
    ]);
await client.query(
  `insert into audit_events (actor_kind, action, target, details) values ('installer', 'admin.create', $1, $2)`,
  [email, JSON.stringify({ created: result.rows[0]?.created ?? false })],
);
await client.end();
console.log(
  result.rows[0]?.created ? `Administrator ${email} created.` : `${email} is now an administrator.`,
);
