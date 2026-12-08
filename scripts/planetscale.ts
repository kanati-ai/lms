/**
 * The manual install's database, on PlanetScale (Postgres), through PlanetScale's REST API
 * (https://planetscale.com/docs/api/reference) with a service token the person creates in their organisation's
 * settings. Every function looks first and creates only what is missing. Kept free of the install's own state so the
 * size choice and connection string can be tested.
 */

export const PLANETSCALE_API = "https://api.planetscale.com/v1";

/** A service token: its id and the token itself, sent together as PlanetScale asks. */
export type ServiceToken = { id: string; token: string };

const enc = encodeURIComponent;

export class PlanetScaleError extends Error {}

async function call<T>(
  t: ServiceToken,
  path: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; body: T | undefined }> {
  const res = await fetch(`${PLANETSCALE_API}${path}`, {
    ...init,
    headers: {
      Authorization: `${t.id}:${t.token}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const text = await res.text();
  let body: T | undefined;
  try {
    body = text ? (JSON.parse(text) as T) : undefined;
  } catch {
    body = undefined;
  }
  return { ok: res.ok, status: res.status, body };
}

function failure(doing: string, status: number, body: unknown): PlanetScaleError {
  const said = (body as { message?: string } | undefined)?.message ?? "";
  if (/payment|billing|card|credit/i.test(said))
    return new PlanetScaleError(
      "PlanetScale needs a payment method on the organisation first (Settings, then Billing).",
    );
  if (status === 401)
    return new PlanetScaleError(
      "PlanetScale did not accept the service token: check PLANETSCALE_SERVICE_TOKEN_ID and PLANETSCALE_SERVICE_TOKEN.",
    );
  if (status === 403 || status === 404)
    return new PlanetScaleError(
      `PlanetScale refused while ${doing}: the service token is missing a permission (see docs/install.md).${said ? ` PlanetScale said: ${said}` : ""}`,
    );
  return new PlanetScaleError(
    `PlanetScale could not finish ${doing} (${status}).${said ? ` It said: ${said}` : ""}`,
  );
}

/** The organisations the token can see. */
export async function organisations(t: ServiceToken): Promise<string[]> {
  const o = await call<{ data?: { name: string }[] }>(t, "/organizations?per_page=100");
  if (!o.ok) throw failure("reading your organisations", o.status, o.body);
  return (o.body?.data ?? []).map((x) => x.name);
}

export type Database = { name: string; ready: boolean; defaultBranch: string };

export async function getDatabase(t: ServiceToken, org: string, name: string): Promise<Database | null> {
  const o = await call<{ name: string; ready?: boolean; state?: string; default_branch?: string }>(
    t,
    `/organizations/${enc(org)}/databases/${enc(name)}`,
  );
  if (o.status === 404) return null;
  if (!o.ok || !o.body) throw failure("looking for the site's database", o.status, o.body);
  return {
    name: o.body.name,
    ready: o.body.ready === true || o.body.state === "ready",
    defaultBranch: o.body.default_branch || "main",
  };
}

export type SizeRow = {
  name?: string;
  enabled?: boolean;
  development?: boolean;
  production?: boolean;
  metal?: boolean;
  provider?: string;
  architecture?: string;
  ram?: number;
  sort_order?: number;
};

/**
 * The smallest production Postgres size on offer in the region, on the region's own cloud, preferring x86 (listed in
 * every region). PlanetScale lists sizes without prices, so the least memory stands for the least cost.
 */
export function pickSmallest(rows: SizeRow[], region: string): string | undefined {
  const cloud = region.startsWith("gcp-") ? "GCP" : "AWS";
  const usable = rows.filter(
    (r): r is SizeRow & { name: string } =>
      typeof r.name === "string" &&
      r.enabled !== false &&
      r.development !== true &&
      r.production !== false &&
      r.metal !== true &&
      (r.provider ?? cloud).toUpperCase() === cloud,
  );
  const byMemory = (a: SizeRow, b: SizeRow) =>
    (a.ram ?? Number.MAX_SAFE_INTEGER) - (b.ram ?? Number.MAX_SAFE_INTEGER) ||
    (a.sort_order ?? 0) - (b.sort_order ?? 0);
  const x86 = usable.filter((r) => r.architecture !== "aarch64").sort(byMemory);
  return (x86[0] ?? [...usable].sort(byMemory)[0])?.name;
}

export async function smallestSize(t: ServiceToken, org: string, region: string): Promise<string> {
  const o = await call<SizeRow[] | { data?: SizeRow[] }>(
    t,
    `/organizations/${enc(org)}/cluster-size-skus?engine=postgresql&region=${enc(region)}`,
  );
  if (!o.ok) throw failure("reading the database sizes", o.status, o.body);
  const rows = Array.isArray(o.body) ? o.body : (o.body?.data ?? []);
  const pick = pickSmallest(rows, region);
  if (!pick) throw new PlanetScaleError(`PlanetScale offers no usable Postgres size in ${region}.`);
  return pick;
}

/** Makes the site's Postgres database (one node, the smallest size), or finds it if it is already there. */
export async function createDatabase(
  t: ServiceToken,
  org: string,
  o: { name: string; region: string; clusterSize: string },
): Promise<Database> {
  const existing = await getDatabase(t, org, o.name);
  if (existing) return existing;
  const made = await call<{ name: string }>(t, `/organizations/${enc(org)}/databases`, {
    method: "POST",
    body: JSON.stringify({
      name: o.name,
      kind: "postgresql",
      region: o.region,
      cluster_size: o.clusterSize,
      replicas: 0,
    }),
  });
  if (!made.ok) throw failure("making the site's database", made.status, made.body);
  return (await getDatabase(t, org, o.name)) ?? { name: o.name, ready: false, defaultBranch: "main" };
}

/** Waits for a new database to start (a few minutes). */
export async function waitReady(t: ServiceToken, org: string, name: string): Promise<Database> {
  for (let i = 0; i < 90; i++) {
    const db = await getDatabase(t, org, name);
    if (db?.ready) return db;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new PlanetScaleError(
    "PlanetScale is still starting the database; run this stage again in a few minutes.",
  );
}

export type Login = { host: string; username: string; password: string; database: string };

/**
 * Makes a login for the site on the database's main branch, able to create and change its tables. PlanetScale shows
 * the password only once, so the caller keeps the connection string straight away.
 */
export async function createLogin(
  t: ServiceToken,
  org: string,
  database: string,
  branch: string,
  name: string,
): Promise<Login> {
  const o = await call<{
    access_host_url?: string;
    username?: string;
    password?: string;
    database_name?: string;
  }>(t, `/organizations/${enc(org)}/databases/${enc(database)}/branches/${enc(branch)}/roles`, {
    method: "POST",
    body: JSON.stringify({ name, inherited_roles: ["postgres"] }),
  });
  const r = o.body;
  if (!o.ok || !r?.access_host_url || !r.username || !r.password)
    throw failure("making the site's database login", o.status, o.body);
  return {
    host: r.access_host_url,
    username: r.username,
    password: r.password,
    database: r.database_name || "postgres",
  };
}

/** The connection string the site's database connection (Hyperdrive) and the table set-up use. */
export function connectionString(l: Login): string {
  return `postgresql://${enc(l.username)}:${enc(l.password)}@${l.host}:5432/${enc(l.database)}?sslmode=verify-full`;
}

/** Deletes the site's database (trial installs only). True when it is gone. */
export async function deleteDatabase(t: ServiceToken, org: string, name: string): Promise<boolean> {
  const o = await call(t, `/organizations/${enc(org)}/databases/${enc(name)}`, { method: "DELETE" });
  return o.ok || o.status === 404;
}
