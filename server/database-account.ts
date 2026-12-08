import pg from "pg";

/**
 * The site's own database account (ASVS 1.2.2) and its changing password (ASVS 2.10.1), made by the account that
 * owns the tables (the one migrations use) with `npm run db:account`.
 *
 * - A group role, `<name>`, that cannot sign in, holds the site's rights: read, add, change and remove records in
 *   the site's tables and use their sequences, and read which migrations have run. It cannot create, change or
 *   remove tables, empty them in one go, or make roles. Tables later migrations add get the same rights.
 * - Two logins, `<name>_a` and `<name>_b`, are members of it. One is in use; changing the password brings the other
 *   in with a new random password and an end date, the site moves to it, and the first is then retired. The site
 *   never stops, and a password stops working by itself at its end date if it is not changed in time.
 */

type Queryable = Pick<pg.ClientBase, "query">;

/** How long a new password lasts unless told otherwise: changed every 90 days, with a month to spare. */
export const PASSWORD_DAYS = 120;
/** How close to its end date `npm run doctor` starts saying the password must be changed. */
export const WARN_DAYS = 30;

const NAME = /^[a-z_][a-z0-9_]{0,40}$/;

function checkedName(name: string): string {
  if (!NAME.test(name))
    throw new Error(
      "The account name may have lower-case letters, digits and underscores, up to 41 of them.",
    );
  return name;
}

const ident = (name: string) => pg.escapeIdentifier(name);

/** A new random password: 32 random bytes, in letters, digits, "-" and "_" only, so it is safe in an address. */
export function newPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const until = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

async function roleExists(db: Queryable, name: string) {
  const r = await db.query("select 1 from pg_roles where rolname = $1", [name]);
  return (r.rowCount ?? 0) > 0;
}

/** Gives the group role the site's rights over every table there is now and every table later migrations make. */
async function grantRights(db: Queryable, group: string) {
  const g = ident(group);
  await db.query(`grant usage on schema public to ${g}`);
  await db.query(`grant select, insert, update, delete on all tables in schema public to ${g}`);
  await db.query(`grant usage, select, update on all sequences in schema public to ${g}`);
  await db.query(
    `alter default privileges in schema public grant select, insert, update, delete on tables to ${g}`,
  );
  await db.query(
    `alter default privileges in schema public grant usage, select, update on sequences to ${g}`,
  );
  const drizzle = await db.query("select 1 from pg_namespace where nspname = 'drizzle'");
  if ((drizzle.rowCount ?? 0) > 0) {
    await db.query(`grant usage on schema drizzle to ${g}`);
    await db.query(`grant select on all tables in schema drizzle to ${g}`);
    await db.query(`alter default privileges in schema drizzle grant select on tables to ${g}`);
  }
}

async function setPassword(db: Queryable, login: string, password: string, days: number) {
  // Neither can be sent as a parameter; both are made here from letters, digits, "-", "_", ":" and ".".
  await db.query(`alter role ${ident(login)} login password '${password}' valid until '${until(days)}'`);
}

/**
 * Makes (or brings up to date) the site's account: the group role with its rights and both logins, the first with
 * a new password. Run by the account that owns the tables, after the migrations.
 */
export async function createSiteAccount(
  db: Queryable,
  o: { name: string; days?: number },
): Promise<{ login: string; password: string }> {
  const group = checkedName(o.name);
  if (!(await roleExists(db, group))) await db.query(`create role ${ident(group)} nologin`);
  await grantRights(db, group);
  for (const login of [`${group}_a`, `${group}_b`]) {
    if (!(await roleExists(db, login))) await db.query(`create role ${ident(login)} nologin inherit`);
    await db.query(`grant ${ident(group)} to ${ident(login)}`);
  }
  const password = newPassword();
  await setPassword(db, `${group}_a`, password, o.days ?? PASSWORD_DAYS);
  return { login: `${group}_a`, password };
}

/**
 * Brings in the login not in use, with a new password and end date. The one in use keeps working until it is
 * retired, so the site can move over first. Rights are granted again in case a table was made by someone else.
 */
export async function rotateSiteAccount(
  db: Queryable,
  o: { name: string; current: string; days?: number },
): Promise<{ login: string; password: string }> {
  const group = checkedName(o.name);
  const logins = [`${group}_a`, `${group}_b`];
  if (!logins.includes(o.current))
    throw new Error(`${o.current} is not one of this account's logins (${logins.join(", ")}).`);
  const login = o.current === logins[0] ? (logins[1] as string) : (logins[0] as string);
  await grantRights(db, group);
  const password = newPassword();
  await setPassword(db, login, password, o.days ?? PASSWORD_DAYS);
  return { login, password };
}

/** Retires a login: it can no longer sign in and has no password. Requests already under way finish. */
export async function retireLogin(db: Queryable, login: string): Promise<void> {
  await db.query(`alter role ${ident(checkedName(login))} nologin password null`);
}

/** How many connections a login has open now (pg_stat_activity). */
export async function connectionsOf(db: Queryable, login: string): Promise<number> {
  const r = await db.query("select count(*)::int as n from pg_stat_activity where usename = $1", [login]);
  return (r.rows[0]?.n as number) ?? 0;
}

/** Removes the account and its rights altogether (used when an account was made by mistake, and by the tests). */
export async function dropSiteAccount(db: Queryable, name: string): Promise<void> {
  const group = checkedName(name);
  const g = ident(group);
  for (const login of [`${group}_a`, `${group}_b`])
    if (await roleExists(db, login)) await db.query(`drop role ${ident(login)}`);
  if (!(await roleExists(db, group))) return;
  await db.query(`alter default privileges in schema public revoke all on tables from ${g}`);
  await db.query(`alter default privileges in schema public revoke all on sequences from ${g}`);
  await db.query(`revoke all on all tables in schema public from ${g}`);
  await db.query(`revoke all on all sequences in schema public from ${g}`);
  await db.query(`revoke all on schema public from ${g}`);
  const drizzle = await db.query("select 1 from pg_namespace where nspname = 'drizzle'");
  if ((drizzle.rowCount ?? 0) > 0) {
    await db.query(`alter default privileges in schema drizzle revoke all on tables from ${g}`);
    await db.query(`revoke all on all tables in schema drizzle from ${g}`);
    await db.query(`revoke all on schema drizzle from ${g}`);
  }
  await db.query(`drop role ${g}`);
}

/**
 * PlanetScale's Postgres hosts route each connection to a database branch named in the login: every login is
 * written `{role}.{branch id}`, roles made inside the database with CREATE ROLE included
 * (https://planetscale.com/docs/postgres/connecting/roles).
 */
const branchedHost = (url: URL) => url.hostname.endsWith(".psdb.cloud");

/**
 * The site's connection string: the owner's, with the site's login and password in place of the owner's. On a
 * host that names the branch in the login, the site's login carries the owner's branch too.
 */
export function siteUrl(ownerUrl: string, login: string, password: string): string {
  const u = new URL(ownerUrl);
  const branch = branchedHost(u) ? /\.([^.]+)$/.exec(decodeURIComponent(u.username))?.[1] : undefined;
  u.username = encodeURIComponent(branch ? `${login}.${branch}` : login);
  u.password = encodeURIComponent(password);
  return u.toString();
}

/** The login a connection string uses: the database's own name for it, without a branch the host routes by. */
export function loginOf(url: string): string {
  const u = new URL(url);
  const name = decodeURIComponent(u.username);
  return branchedHost(u) ? name.replace(/\.[^.]+$/, "") : name;
}

/**
 * What is wrong with the database account a site connects as, for `npm run doctor`: rights to change the
 * database's design (1.2.2), and a password with no end date or close to it (2.10.1). Empty when all is well.
 */
export async function accountProblems(db: Queryable, now = new Date()): Promise<string[]> {
  const r = await db.query(`
    select r.rolsuper as super, r.rolcreaterole as roles, r.rolcreatedb as databases,
      r.rolvaliduntil as until, has_schema_privilege('public', 'CREATE') as create_tables,
      exists (select 1 from pg_tables t where t.schemaname = 'public' and pg_has_role(t.tableowner, 'USAGE'))
        as owns_tables
    from pg_roles r where r.rolname = current_user`);
  const a = r.rows[0] as
    | {
        super: boolean;
        roles: boolean;
        databases: boolean;
        until: Date | number | null;
        create_tables: boolean;
        owns_tables: boolean;
      }
    | undefined;
  if (!a) return ["The site's database account could not be read."];
  const problems: string[] = [];
  if (a.super || a.roles || a.databases || a.create_tables || a.owns_tables)
    problems.push(
      "The site's database account can change the database's design (it owns or can create tables, or can create roles or databases). Give the site its own limited account: npm run db:account -- create (docs/install.md, The site's database account).",
    );
  const end = a.until instanceof Date ? a.until.getTime() : Number.NaN;
  if (!Number.isFinite(end))
    problems.push(
      "The site's database password has no end date, so it would never have to change. Use the account npm run db:account makes, whose password is changed on a schedule.",
    );
  else if (end - now.getTime() < WARN_DAYS * 86_400_000)
    problems.push(
      `The site's database password stops working on ${new Date(end).toISOString().slice(0, 10)}: change it with npm run db:account -- rotate (docs/install.md).`,
    );
  return problems;
}
