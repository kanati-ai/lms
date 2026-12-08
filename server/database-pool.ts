import { readFileSync } from "node:fs";
import pg from "pg";
import { logError, logEvent } from "../app/server/log.ts";

/**
 * Where a Node.js site finds its database's connection string: DATABASE_URL_FILE, a file the host keeps up to date
 * (a mounted secret, say), or else DATABASE_URL. Read from a file, a new password is taken without a restart
 * (ASVS 2.10.1; RotatingPool below).
 */
export function databaseUrlFrom(env: Record<string, string | undefined>): string | undefined {
  const file = env.DATABASE_URL_FILE?.trim();
  if (file) return readFileSync(file, "utf8").trim() || undefined;
  return env.DATABASE_URL;
}

/**
 * A database pool whose connection string is read from a file and checked again every `checkEveryMs`. When it
 * changes (the database's password has been changed and the new one handed over), new requests use a new pool at
 * once and the old pool closes when its requests have finished, so no request fails and the old password can then be
 * retired (`npm run db:account -- rotate`). The class name ends in "Pool" so the database library treats it as one
 * and gives each transaction a connection of its own.
 */
export class RotatingPool {
  private current: pg.Pool;
  private url: string;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly file: string;
  private readonly options: (connectionString: string) => pg.PoolConfig;

  constructor(
    file: string,
    options: (connectionString: string) => pg.PoolConfig,
    o: { checkEveryMs?: number } = {},
  ) {
    this.file = file;
    this.options = options;
    this.url = this.read();
    this.current = this.open(this.url);
    this.timer = setInterval(() => this.check(), o.checkEveryMs ?? 15_000);
    this.timer.unref();
  }

  private read(): string {
    const url = readFileSync(this.file, "utf8").trim();
    if (!url) throw new Error(`${this.file} is empty: it should hold the database's connection string.`);
    return url;
  }

  private open(url: string): pg.Pool {
    const pool = new pg.Pool(this.options(url));
    // A connection the database closes while it waits (a retired login, a restart) is replaced, never fatal.
    pool.on("error", (error) => logError("database.connection", error, { idle: true }));
    return pool;
  }

  /** Reads the file again; true when the connection string had changed and new requests use it from now on. */
  check(): boolean {
    let next: string;
    try {
      next = this.read();
    } catch (error) {
      // A file half-written by the host is read again at the next check; the current pool carries on.
      logError("database.address-not-read", error);
      return false;
    }
    if (next === this.url) return false;
    const old = this.current;
    this.url = next;
    this.current = this.open(next);
    // The new login is used at once, so whoever changes the password can see the site has moved.
    this.current.query("select 1").catch((error) => logError("database.new-login", error));
    old.end().catch((error) => logError("database.old-pool", error));
    logEvent("database.address-changed", {});
    return true;
  }

  query(...args: Parameters<pg.Pool["query"]>) {
    return (this.current.query as (...a: unknown[]) => unknown)(...args);
  }

  connect() {
    return this.current.connect();
  }

  on(event: string, listener: (...args: unknown[]) => void) {
    this.current.on(event as "error", listener as () => void);
    return this;
  }

  async end() {
    clearInterval(this.timer);
    await this.current.end();
  }
}
