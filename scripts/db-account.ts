// The site's own limited database account and its changing password (docs/install.md, The site's database account).
//
//   npm run db:account -- create --write FILE [--name lms_site] [--days 120]
//       Makes the account, with the rights the site needs and no more, and writes the site's connection string to
//       FILE (readable by its owner only). Give the site that file as DATABASE_URL_FILE, or its contents as
//       DATABASE_URL. Run it again after a migration that someone other than the owner ran: it is safe to repeat.
//   npm run db:account -- rotate --write FILE [--days 120] [--wait 300]
//       Changes the password: the account's other login gets a new password and end date, FILE gets the new
//       connection string, and once the site has moved to it (a site given DATABASE_URL_FILE moves within 15
//       seconds) the old login is retired. --wait 0 stops after writing FILE, for a host the new string is handed
//       to by hand (Cloudflare Hyperdrive, say); then run retire.
//   npm run db:account -- retire --write FILE [--force]
//       Retires the login FILE does not name, once the site is using the one it does (--force: without waiting
//       to see that).
//
// It connects as the account that owns the tables: MIGRATION_DATABASE_URL, or DATABASE_URL when that is not set.
import { renameSync, writeFileSync } from "node:fs";
import "./network.ts";
import pg from "pg";
import {
  connectionsOf,
  createSiteAccount,
  loginOf,
  PASSWORD_DAYS,
  retireLogin,
  rotateSiteAccount,
  siteUrl,
} from "../server/database-account.ts";
import { databaseUrlFrom } from "../server/database-pool.ts";

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i === -1 ? undefined : (rest[i + 1] ?? "");
};
const has = (name: string) => rest.includes(`--${name}`);

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const ownerUrl = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!ownerUrl) stop("Set MIGRATION_DATABASE_URL (or DATABASE_URL) to the account that owns the tables.");
const file = flag("write");
if (!file) stop("Give --write FILE: where the site's connection string is kept.");
const days = Number(flag("days") ?? PASSWORD_DAYS);
if (!Number.isInteger(days) || days < 1 || days > 400) stop("--days must be a whole number from 1 to 400.");

/** Writes the connection string so that a reader sees the old or the new one, never half of one. */
function save(url: string) {
  const temporary = `${file}.new`;
  writeFileSync(temporary, `${url}\n`, { mode: 0o600 });
  renameSync(temporary, file as string);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const owner = new pg.Client({ connectionString: ownerUrl });
await owner.connect();
try {
  if (command === "create") {
    const name = flag("name") ?? "lms_site";
    const made = await createSiteAccount(owner, { name, days });
    save(siteUrl(ownerUrl, made.login, made.password));
    console.log(`The site's account ${name} is ready; its login ${made.login} is written to ${file}.`);
  } else if (command === "rotate" || command === "retire") {
    const current = loginOf(databaseUrlFrom({ DATABASE_URL_FILE: file }) ?? "");
    const name = current.replace(/_[ab]$/, "");
    if (name === current) stop(`${file} does not name one of the logins npm run db:account makes.`);
    const other = current.endsWith("_a") ? `${name}_b` : `${name}_a`;
    if (command === "rotate") {
      const next = await rotateSiteAccount(owner, { name, current, days });
      save(siteUrl(ownerUrl, next.login, next.password));
      console.log(`New password for ${next.login} (lasts ${days} days), written to ${file}.`);
      const wait = Number(flag("wait") ?? 300);
      let moved = false;
      for (let s = 0; s < wait && !moved; s++) {
        await pause(1000);
        moved = (await connectionsOf(owner, next.login)) > 0 && (await connectionsOf(owner, current)) === 0;
      }
      if (moved) {
        await retireLogin(owner, current);
        console.log(`The site has moved to ${next.login}; ${current} is retired. Done.`);
      } else
        console.log(
          `${current} still works until the site has moved. Once it has, run: npm run db:account -- retire --write ${file}`,
        );
    } else {
      const seen = (await connectionsOf(owner, current)) > 0;
      if (!seen && !has("force"))
        stop(
          `The site is not yet using ${current}, so ${other} was kept. Hand the site the new connection string first, or add --force if you are sure it has it.`,
        );
      await retireLogin(owner, other);
      console.log(`${other} is retired: its password no longer works.`);
    }
  } else stop("Say create, rotate or retire (see the top of scripts/db-account.ts).");
} finally {
  await owner.end();
}
