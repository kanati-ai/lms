# Hosting reference

Every environment variable a Kanati LMS site reads, with its default, the jobs it runs on a schedule, and how to back a site up and move it to another host.

Installing is covered in Installing Kanati LMS, and changing the secret in its section "Changing the site's secret". This page is the reference beside it.

## Where the settings go

- On a Node.js server or container: environment variables, or `.env.local` beside the code for the commands run on a computer.
- On Cloudflare: plain values in the `vars` of the site's settings file (`wrangler.jsonc`, or `site.wrangler.jsonc` for a site made with `npm run install:site`), and the secrets with `npx wrangler secret put`. The database, file storage and email are bindings in the same file: `HYPERDRIVE`, `FILES` (an R2 bucket) and `EMAIL` (Cloudflare Email Sending).

A live site checks its settings before it serves anyone. On a Node.js server a problem stops it starting; on Cloudflare it shows a page saying the site is being set up. `npm run doctor` lists each problem and how to fix it.

## The site

| Variable | What it does | Default |
| --- | --- | --- |
| `BASE_URL` | The site's address. Must start `https://` on a live site. | None on a live site; `http://localhost:3000` in development |
| `BETTER_AUTH_SECRET` | The site's secret: signs sign-ins and package links and encrypts sensitive values. At least 32 characters; a live site refuses an example, test or non-random value. Keep a copy somewhere safe. | None: required |
| `BETTER_AUTH_SECRET_PREVIOUS` | The previous secret, only while the secret is being changed. | Not set |
| `SITE_NAME` | The site's starting name; administrators can change it. | `Kanati LMS` |
| `CONTENT_URL` | The second https address that course packages run from (see The content address for course packages). | Not set: SCORM and other package uploads are refused |
| `RELEASE_CHECK_KEY` | Set by a release (the release script) so its checks can tell which version runs: `/health` then shows a mark made from the version with this key, and never the version itself. The key is kept on the releasing computer only (`~/.config/kanati/release-check-key`, or `KANATI_RELEASE_CHECK_KEY`). | Not set: `/health` says nothing about the version |
| `FILE_SCAN` | `cloudmersive` to scan every upload for viruses with Cloudmersive's virus scan service, with its key in `FILE_SCAN_KEY` (keep it as a secret). An upload is then kept only when the service says it is clean; one it can't check is refused too. Any other value except `off` stops the site opening. | Not set: uploads are not scanned |
| `KANATI_TEST_PAGES` | `on` builds in the example pages the browser tests use (`/learn/example`, `/frame/example`). For the tests' own build only; a live build leaves them out. | Not set |
| `KANATI_TEST_LINK_LIMIT` | `off` leaves off the backstop of 600 sign-in links followed a minute from one address, for the browser tests' own site. Honoured only by the Node.js server with `NODE_ENV=test` and a `BASE_URL` of `http://localhost` (or `127.0.0.1`, `[::1]`); ignored on a live site and on Cloudflare. | Not set: the backstop is on |
| `APP_VERSION` | The version the site runs, shown to administrators at the foot of each page and used by the check for new versions (never shown at `/health`). `npm run install:site` sets it when it deploys to Cloudflare (`wrangler deploy --var APP_VERSION:<version>`); a plain `npm run deploy:cloudflare` does not. On a Node.js server, set it to the release you run, such as `1.0.0-beta.2`. | `dev`: the site counts as a development build and shows no new-version notice |
| `NODE_ENV` | `development` or `test` are for this computer only: sign-in links appear in the log, no https is needed and the server listens only on this computer. Anything else is a live site. The container sets `production`. | Not set: a live site |
| `PORT` | The port a Node.js server listens on. | `3000` |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | On a live Node.js server, the certificate (with its chain) and private key it serves HTTPS with, as PEM files. The server answers only over HTTPS, TLS 1.2 and 1.3 with strong methods, and reads the files again every minute. A live site refuses to start without them. | None: required on a live Node.js site |
| `DEMO_MODE` | `visitors` for a visitor demo, where nothing a visitor does is kept and no email is sent. Any other value except `off` is refused. | Not set: an ordinary site |
| `KANATI_INSTALLER` | `hosted` on sites Kanati's hosted installer built, which then offer **Update now in Claude** and **Go back to the previous version in Claude**. | Not set |
| `KANATI_ADDONS` | `on` makes add-ons and skins available: Settings, Add-ons and skins, the add-ons built into the site, and the skin chosen. Only the exact word `on` switches them on. Switching off deletes nothing: the add-ons switched on, their settings and records, and the skin chosen come back as they were when it is on again. | Not set: no add-ons or skins, and the standard look |
| `KANATI_TEST_SIGN_INS` | `on` keeps staff signed in for 7 days, with no sign-out for inactivity, for someone reviewing a test site for hours. For a test site only: never set it on a live site, where staff sign in again after at most 12 hours or 30 minutes idle (ASVS 4.0.3 level 2, V3.3.2). Only the exact word `on` switches it on. Learners keep the site's own rules. | Not set: the site's own sign-in and sessions settings |
| `KANATI_REVIEW_NOTES` | `on` gives administrators **Review notes** on every signed-in page, for stepping through a test site and leaving notes on anything for the developer to answer (`docs/features/review-notes.md`). For a test site only: never set it on a live site. Only the exact word `on` switches them on. Switching off deletes nothing: the notes are kept in the database until deleted. | Not set: no Review notes button, and `/review-notes` is not found |

## The database

| Variable | What it does | Default |
| --- | --- | --- |
| `DATABASE_URL` | On a Node.js server, the PostgreSQL connection string (version 15 or later) of the site's own limited account (`npm run db:account`; docs/install.md, The site's database account). A database on another machine must be asked for an encrypted connection (`sslmode=verify-full`, `verify-ca` or `require`, or `ssl=true`), or a live site refuses to start; there is no setting that lifts this. The commands `doctor`, `admin:create`, `check:reset` and `secret:reencrypt` read it too. | None: required, unless `DATABASE_URL_FILE` is set |
| `DATABASE_URL_FILE` | A file holding the site's connection string, such as a secret the host mounts. Read in place of `DATABASE_URL` and read again every 15 seconds, so a changed database password is taken without a restart. | Not set |
| `MIGRATION_DATABASE_URL` | The connection string of the account that owns the tables, for `db:migrate` and `db:account` only; never given to the site. `db:migrate` uses it only when it names the same database as `DATABASE_URL`. | Not set: `DATABASE_URL` |
| `DATABASE_URL_UNPOOLED` | For the commands only: a direct connection where the host offers a pooled one. `admin:create` and `check:reset` use it whenever it is set; `db:migrate` uses it only when it names the same database. | Not set |

On Cloudflare the site reaches its database through the `HYPERDRIVE` binding, made with caching off. A Node.js server keeps up to 10 connections; each query has 10 seconds and each new connection 10 seconds, and a connection left inside an unfinished transaction is closed after 30 seconds.

## Email

| Variable | What it does | Default |
| --- | --- | --- |
| `EMAIL_PROVIDER` | On a Node.js server, `smtp` for a live site. `log` and `outbox` (with `EMAIL_OUTBOX_FILE`) are for development and tests. | None on a live site, which then refuses to start; `log` in development |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` | The SMTP service and the account the site sends with. | None: required with `smtp` |
| `SMTP_PORT` | 587 or 465. | `587` |
| `EMAIL_FROM` | The site's own sending address. On Cloudflare it must be one of the `EMAIL` binding's `allowed_sender_addresses`. | None: required |
| `EMAIL_SENDER_ADDRESSES` | Further addresses, or whole domains, the email service is set up to send from, separated by commas. Site and branding can then use one as the sender address. | Not set |
| `EMAIL_SCHEDULE_MINUTES` | On a Node.js server, how often the site looks for automatic emails that are due (reminders, certificates, weekly summaries). `0` turns them off. | `5` |

How email is sent, and what to check when it does not arrive: Sending email.

## File storage

| Variable | What it does | Default |
| --- | --- | --- |
| `STORAGE_PROVIDER` | On a Node.js server, `s3` or `disk`. | None on a live site, which then refuses to start; `disk` in development |
| `STORAGE_DIR` | The folder for `disk`. | `./storage` |
| `S3_ENDPOINT` | The S3 service's https address. | None: required with `s3` |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | The bucket and the keys the site uses for it. | None: required with `s3` |
| `S3_REGION` | The bucket's region. | `auto` |

What is kept, and how: File storage.

## Behind a proxy

| Variable | What it does | Default |
| --- | --- | --- |
| `TRUST_PROXY` | On a Node.js server behind a load balancer or proxy, the header it sets with the visitor's address, usually `x-forwarded-for`. The site then takes the visitor's address from that header only, and moves a visitor the proxy says came over plain http to https. | Not set: the address that connects is the visitor's |
| `TRUST_PROXY_HOPS` | How many proxies stand in front of the site, from 1 to 10. | `1` |

The site accepts at most 100 MB in one request, on every host.

## Kanati's services

| Variable | What it does | Default |
| --- | --- | --- |
| `KANATI_STATISTICS` | `off` stops install statistics, whatever the settings say (see Install statistics: every field a site sends). | Not set |
| `KANATI_STATISTICS_URL` | Sends install statistics to another address, for testing. | Kanati's own service |
| `KANATI_FEEDBACK` | `off` stops Send feedback to Kanati (see Send feedback to Kanati). | Not set |
| `KANATI_FEEDBACK_URL` | Sends feedback to another address. | Kanati's own service |
| `ADDON_LIST_URL`, `ADDON_LIST_KEY` | Read a test list of published add-ons, signed with another key. | Kanati's list and key |
| `ADDON_LIST_SERVE` | `on` makes the site serve a list of published add-ons from its own file storage. Only Kanati's own site needs it. | Not set |

## Jobs on a schedule

A Node.js server runs its own timers: the email queue every 20 seconds; the search for automatic emails that are due every `EMAIL_SCHEDULE_MINUTES`; group rules every minute; and once an hour the data retention clear-out, the check for new versions and the weekly install statistics when due.

On Cloudflare the same jobs run on the Worker's schedule (`triggers`), which `npm run install:site` sets to every 15 minutes. Each run sends as many queued emails as it can within a minute, up to 1,000, and brings group rules up to date; runs on a minute divisible by five look for automatic emails that are due; the run on the hour does the hourly jobs.

## Health

`/health` answers `{"status":"ok","database":"ok","clock":"ok"}` with status 200, or `"status":"degraded"` with status 503 when the database cannot be reached or its clock is more than 30 seconds from the server's (`docs/it/time.md`). It is never cached. The container checks it every 30 seconds.

## Backups

Kanati LMS does not make backups on a schedule itself. A site is its database, its file storage, its secret and its settings, and each needs a copy:

- The database: the database provider's own backups (on the recommended route, PlanetScale backs it up automatically), and a copy of your own before every update.
- File storage: a copy of the bucket or folder, taken with the database copy. The database refers to files by name.
- `BETTER_AUTH_SECRET`: kept somewhere safe, such as a password manager. Without it, the values the site keeps encrypted cannot be read.
- The site's settings: the environment variables, or on Cloudflare the site's settings file.

To copy the database by hand, with PostgreSQL's own tools:

```
pg_dump --format=custom --no-owner --file=site-backup.dump "<the database's address>"
pg_restore --list site-backup.dump
```

The second command reads the copy back, to show it can be restored. To put a copy back, empty the database first, so that tables a newer version added go too, then restore:

```
drop schema public cascade; drop schema drizzle cascade; create schema public;
pg_restore --no-owner --no-acl -d "<the database's address>" site-backup.dump
```

Run the first line in a database session (with `psql`, for example), and keep the address out of any file in the repository.

## Moving a site to another host

1. Set up the new hosting as in Installing Kanati LMS: a database, file storage, email and the content address. Skip creating an administrator: the people come with the database.
2. Run the same release of Kanati LMS on the new host as on the old one.
3. Choose a quiet time: changes made on the old site after the copy are not carried across.
4. Copy the database into the new, empty database with `pg_dump` and `pg_restore`, as under Backups, then run `npm run db:migrate` against it (it changes nothing when the versions match).
5. Copy every file in file storage to the same name. A site moving off Cloudflare can instead keep its R2 bucket through R2's S3 interface (`S3_ENDPOINT` set to the account's R2 address, `S3_REGION=auto`).
6. Give the new site the same `BETTER_AUTH_SECRET`. With a new one, everything kept encrypted is lost; Installing Kanati LMS, "If the old secret is not known", says what that means.
7. Set `BASE_URL` and `CONTENT_URL` for the new host, then run `npm run doctor`, open `/health` and sign in.

If the address changes too:

- Everyone signs in again, and sign-in links already emailed lead to the old address.
- Each person who uses Claude adds the new connection address to their Claude app.
- Certificates already downloaded or emailed carry the old address in their check link. Keep the old address sending visitors to the new one. On Cloudflare, an old address routed to the same Worker sends every visitor to the same page at `BASE_URL`.
- Set up email sending for the new address, and change `EMAIL_FROM` if it was on the old one.
