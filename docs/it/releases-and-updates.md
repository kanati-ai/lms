# Releases and updates

How new versions of Kanati LMS are released and announced, why each goes to a test site first, why database changes only add, and how a site goes back to the version before.

## Versions

Each release has a version number that follows semantic versioning: the first number goes up for changes that need an organisation to act, the second for new features, the third for fixes. A version such as `1.0.0-beta.2` is a pre-release. Every release's notes, with its date, are in `CHANGELOG.md`, and each release is tagged in the code's repository as `v` followed by its number.

Every release is added to a public release list at `https://lms.kanati.ai/releases.json`. For each version it gives the date, the notes, whether it carries an urgent security fix, and the oldest version that can update straight to it. The list is signed with Kanati's private key, and every site checks the signature against the public key built into its code before it believes the list.

## How a site hears of a new version

- Once an hour the site's scheduled jobs run the check for new versions, which reads the release list at most once a day. The request asks for the list only: it carries no cookies and nothing about the site.
- When a newer version exists, people who can change settings see it under **Needs you** on the dashboard, with each newer version's date and notes and how to update. A version with an urgent security fix is marked, and the row turns red.
- **Site and branding**, **Version and updates** shows the version the site runs, the newest version found and when the site last looked. **Check now** reads the list straight away. The switch **Check for new versions** is on unless an administrator turns it off.
- When the site starts running a different released version, the audit log records "Moved the site to a new version", with the versions before and after.
- On a Node.js server, set `APP_VERSION` to the release the site runs. Without it the site counts as a development build and never shows the notice.

The check is separate from install statistics, and switching statistics off never stops it.

## The test site

A test site is a second copy of a site, with its own address, database, file storage and settings, where a new version is tried before it reaches the live site.

Kanati releases this way itself. Work goes to Kanati's test site as it is built, marked as a development version. A release is made only once GitHub's checks have passed on it; it then goes to the test site, whose live checks run against it, and only after that to any live site, with its database brought up to date as it goes.

Organisations running their own site can follow the same steps with their own test site: install a second site the same way as the first, with its own address, update it first, try it, then update the live site to exactly the same version.

## Updating

Before any update, take a copy of the database and file storage (see Hosting reference, Backups).

- Sites built by Kanati's hosted installer: **Update now in Claude** on the new-version notice opens Claude with the request typed in. With the Kanati installer connected, Claude backs the site up, updates it and puts the old version back if anything goes wrong.
- Sites installed with `npm run install:site`: the notice says to ask Claude, in the folder the site was installed from, to "Update Kanati LMS". By hand, `npm run update:site -- check vX.Y.Z` first says what the newer versions bring, and stops if any of the product's own files differ from the release the site runs, if an add-on does not say it works with the new version, or if the new version cannot be reached straight from this one. Then: `git fetch --tags`, `git checkout vX.Y.Z`, `npm ci`, `npm run install:site -- update`, and `npm run install:site -- next` twice (the database is brought up to date, then the site is deployed and checked).
- A Node.js server or container: build the new release, run `npm run db:migrate` against the database, then restart the site with `APP_VERSION` set to the new version.

The site holds no keys to its own hosting, so nothing inside it can replace its code or change its database.

## Database changes only add

Each release brings its database changes as numbered files, applied in order, once each. `npm run db:migrate` applies any not yet applied, and `npm run doctor` says whether the database is up to date.

Every change only adds: new tables, columns and indexes. A change that removes or reshapes something must say so in the change itself, with the line `-- not additive:` and a reason, and the automatic tests fail on one that takes something away without saying so. None of the changes released so far removes or reshapes anything.

Because of this, an earlier version of the code still works with a database a later version has changed. Going back a version therefore needs no database restore, and nothing entered since the update is lost.

## Going back a version

- Sites built by the hosted installer: **Go back to the previous version in Claude**, under **Version and updates**, opens Claude with the request typed in. Claude puts back the code that was online before the last update and checks it; the database stays as it is. It is offered only after an update made with the installer whose database changes all only added.
- Sites installed with `npm run install:site`: check out the earlier release (`git checkout vX.Y.Z`), then `npm ci`, `npm run install:site -- update` and `npm run install:site -- next` twice. The database step finds nothing to do.
- A Node.js server or container: start the earlier release's build again, with `APP_VERSION` set to that version.

Restore the database copy taken before the update only if the newer release's notes say one of its changes did not only add. Restoring loses everything entered since the copy was taken.

After going back, the dashboard shows the newer version as available again.
