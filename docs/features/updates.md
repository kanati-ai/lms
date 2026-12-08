# New versions and updates

How a site learns of a new version of Kanati LMS, and how it is updated.

## The notice

- Once an hour the site's scheduled jobs run the update check, which reads the public release list at most once a day (`app/config/releases.ts`, `app/server/updates.server.ts`). The list carries the maker's seal; a list without it is not used, and the versions found last time are kept.
- The request asks for the list only. It carries no cookies, no address of the site and no version. On Cloudflare, Cloudflare itself adds the site's web address to every request a site makes; the check adds nothing of its own.
- When a newer version exists, people who can change settings see a row in Actions on the dashboard, "1 new version of Kanati LMS available" with See what's new, whose panel is headed "Kanati LMS 1.2.0 is available. This site runs 1.1.0." and gives each newer version's date and notes and how to update. A version carrying an urgent security fix is marked, and turns the row red.
- With it, the site reads the list of published add-ons (`docs/features/published-add-ons.md`), under the same switch and on the same day.
- Settings, Site and branding, Version and updates: the version the site runs, the newest version found, when the site last looked and why a look failed, and the switch Check for new versions (on unless switched off). Switching it off stops the daily check. Check now, beside the newest version, reads the list straight away whether or not the switch is on, and says what it found.
- The check is separate from the weekly install statistics (`docs/features/install-statistics.md`): it carries nothing about the site, and switching statistics off never stops it.
- When the site starts running a different released version, the move is recorded in the audit log ("Moved the site to a new version", with the versions before and after). Development builds are left out.
- A release sets the version a site runs (`APP_VERSION`) when it deploys. A site installed by hand, on Node.js or Cloudflare, has none and counts as the version in its `package.json`, the release it was installed from, so it sees the notice too (`app/server/app-version.ts`). Only a development or test server counts as a development build.

## Updating a site the hosted installer built

Sites installed with Kanati's hosted installer (install.kanati.ai) say so to the site (`KANATI_INSTALLER=hosted`). Since 1.0.0-beta.2 they are updated from the site itself, with no Claude connection: the installer is used once, to install, and the site then becomes the person's one Kanati connection in Claude. People who look after settings see **Update now** under Actions on the dashboard and in Settings, Site and branding, Version and updates (rule L13). It opens Kanati's update page, `https://install.kanati.ai/update?site=<the site's address>`, carrying the site's address and nothing else. There the person signs in with the email the site was installed with, or its first administrator's, and a six-digit code, and sees the version the site moves to with its notes. The installer then:

1. Works out the version the site runs (its `/health`, which shows the version only on sites the hosted installer built, until the installer sets its own release key: `docs/it/hosting-reference.md`, `RELEASE_CHECK_KEY`) and the newest release, and asks the person to connect Cloudflare and PlanetScale again, to the same account and organisation the site is in.
2. Backs up the database in PlanetScale, kept for two weeks. If the connection doesn't allow backups, it says the site relies on PlanetScale's scheduled backups.
3. Applies the release's database changes, all or nothing, through a helper Worker it puts into the account for a few seconds, bound to the site's own database connection. The helper is deleted straight after; no password changes.
4. Notes the version of the site's code that is online, then puts the new version online. The site's own settings in Cloudflare and its private key are kept.
5. Checks the site answers with the new version and its first page loads. If not, it puts the noted version back online as it was, tells Kanati by email, and says so in the plan. The database changes stay: they only add to the database, so the previous version still works with it.
6. Withdraws its access to both accounts again.

Each step shows on the page as it happens, as the plan does in Claude.

### Going back to the previous version

After an update made this way, Settings, Version and updates offers **Go back to the previous version**, which opens the same page for going back (`&back=1`). The installer asks for Cloudflare again, puts the code that was online before the update back, checks it and withdraws its access. The database stays as it is, so nothing entered since is lost; this is safe because releases only add to the database. It isn't offered after an update whose database changes didn't only add.

## The guided update

For sites people install themselves. Claude follows the install guide's "Updating later" steps (`docs/install.md`), which use `npm run update:site` (`scripts/update-site.ts`, `app/server/update-checks.ts`):

1. `check vX.Y.Z` says what the newer versions bring and stops if any of the product's own files differ from the release the site runs (an organisation's add-ons, in `addons/`, and its ignored settings files are not counted), if an add-on's `worksWith` does not include the new version, or if the new version cannot be reached straight from the one the site runs.
2. `backup vX.Y.Z` makes a copy of the database on Neon, as a branch named for the move, and checks it is there. Nothing has changed until it has.
3. The update: the new release, its database changes, then the site, whose own checks run.
4. If that fails, `restore` puts the database back from the copy, keeping the failed state under its own name, and the old release is deployed again.

Adding a published add-on with code is the same update with no new version: `add <id>` downloads it, checks Kanati's seal and puts it in the add-ons folder, then `backup`, the update and its checks (`docs/features/published-add-ons.md`).

## Kanati's own sites

`npm run release:site` copies the site's database with `pg_dump` before it changes anything, into `~/kanati-backups` (or `KANATI_BACKUP_DIR`), reads the copy back to prove it can be restored, and stops the release if either fails. To put a copy back: empty the database first (`drop schema public cascade; drop schema drizzle cascade; create schema public;`), so that tables a newer version added go too, then `pg_restore --no-owner --no-acl -d <the database's address> <the file>`. A copy taken from Neon restores only into Neon. Tested on an empty database: a copy taken, the database changed (a row added, a table made, the record of database changes left as it was), emptied and restored; afterwards it matched the copy exactly.

## Who can and cannot

- People who can change settings can see a new version in Actions, with its notes and how to update; a learner cannot see it. Tests: BO2.
- The site can ask for the public list of versions; the request cannot carry anything about the site, and a list without the maker's seal is not used. Tests: BO3, BO2.
- Someone who can change settings can switch the daily check off or press Check now on Site and branding; a learner or reviewer cannot open that page. Tests: D1, D3.
