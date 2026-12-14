# Installing Kanati LMS

There are two ways to install Kanati LMS yourself:

- **With Claude, for anyone.** Add the Kanati installer to Claude as a connector, then ask Claude to install Kanati LMS. A plan in the chat shows each step; Kanati does the technical work and asks only for what nobody else can do (creating accounts, paying, choosing the address). Instructions: install.kanati.ai. How it works: decision 33.
- **Manual, for technical people.** Follow this guide. The recommended route (Cloudflare and PlanetScale) is a single command run stage by stage; other hosts are covered below it.

## What every installation needs

- A web address (domain) of your own: sign-in links are emailed from it. On the recommended route it must be on Cloudflare; you can buy one there (Domain Registration).
- A PostgreSQL database (version 15 or later).
- File storage for logos and course files.
- A way to send email.
- A long random secret for sign-in (generated for you).

The site refuses to run until these are in place, and `npm run doctor` says what is missing.

## The recommended route: Cloudflare and PlanetScale

Needs Node.js 24 or later and git. Running costs: Cloudflare's Workers paid plan ($5 a month, with R2 file storage switched on in the dashboard) and PlanetScale's smallest Postgres database (about $5 a month), plus whatever the registrar charges for the web address.

1. In PlanetScale, create an account and an organisation, add a payment method (Settings, then Billing), and create a service token (Settings, then Service tokens). Give it a short expiry and these permissions:
   - Organisation access: `read_organization`, `read_databases`, `create_databases` and, for trial installs you will reset, `delete_databases`.
   - Permissions for all databases: `read_database`, `read_branch`, `connect_production_branch` and, for resets, `delete_database`.

   Copy its ID and token (PlanetScale shows the token once) into the terminal you will install from:

   ```
   export PLANETSCALE_SERVICE_TOKEN_ID=...
   export PLANETSCALE_SERVICE_TOKEN=...
   ```
2. `git clone` the repository and `cd` into it.
3. Give your answers (they are kept in `.kanati-site.json` on your computer only):

   ```
   npm run install:site -- answer --domain example.com --site learn.example.com --region aws-eu-west-2 \
     --name "Our Academy" --admin-email you@example.com --admin-name "Your Name"
   ```

   `--region` is the PlanetScale region nearest your learners (`aws-eu-west-2` is London; PlanetScale's documentation lists the others). If the token can see more than one organisation, add `--planetscale-org <name>`.
4. Run `npm run install:site -- next` until it says the install is complete. Each run does one stage and can be repeated safely; `npm run install:site -- status` shows where you are. The stages:
   - **check**: Node.js, git and the code's dependencies.
   - **accounts**: connects Cloudflare (`wrangler login` opens a browser page to approve) and checks the PlanetScale token, keeping it in `.env.site` until you disconnect.
   - **domain**: confirms the domain is on Cloudflare and the site address is part of it.
   - **database**: creates a PlanetScale Postgres database in your region at the smallest production size, waits for it to start (a few minutes) and makes the site's own login; its address goes into `.env.site`, never printed. PlanetScale backs it up automatically.
   - **storage**: an R2 bucket for files, and a Hyperdrive connection to the database with caching off.
   - **email**: switches on Email Sending for the site's address; mail comes from `noreply@` that address.
   - **details**: records that the site's name, address and first administrator have been checked (`npm run install:site -- summary` shows them; `answer --confirmed` records the check).
   - **settings**: writes the site's own settings file, `site.wrangler.jsonc`, and stores its private key as a Cloudflare secret.
   - **admin**: brings the database up to date and creates the first administrator.
   - **online**: builds and deploys the site, waits for it to answer and runs the safety checks against it.
5. Sign in at your site's address with the administrator's email.
6. Set spending alerts with both providers (Cloudflare budget alerts; PlanetScale's billing settings), then `npm run install:site -- disconnect` signs this computer out of Cloudflare and forgets the PlanetScale token. Delete the token in PlanetScale too (Settings, then Service tokens): only PlanetScale can cancel it.

For trial installs, `npm run install:site -- reset --yes` deletes the site and everything made for it, its database included, keeping the accounts and the web address; it refuses Kanati's own sites. Run it before `disconnect`: it needs both connections. Afterwards, delete the TXT record `_dmarc.` followed by the site's address in Cloudflare's DNS page: switching email sending off leaves it behind, and Cloudflare's command line cannot change DNS.

To update later: `git fetch --tags`, `git checkout vX.Y.Z` (the release you want), `npm ci`, then `npm run install:site -- update` and `npm run install:site -- next` twice (the database is brought up to date, then the site is deployed and checked).

## Other hosts

### A Node.js server or container (AWS, Azure, any host)

1. Create a PostgreSQL database and put the connection string of the account that owns it in `.env.local` as `DATABASE_URL` (on a host, set it as an environment variable instead). A database on another machine must be reached over an encrypted connection: end the string with `?sslmode=verify-full` (or `sslmode=require`), or the site refuses to start. There is no way to switch this off, even for a database container beside the site's: give the database server a certificate (PostgreSQL's `ssl = on` with `ssl_cert_file` and `ssl_key_file`). Each database question has 10 seconds, and making a connection 10 seconds, before the site gives up on it.
2. Run `npm ci`, then `npm run setup -- --admin-email you@example.org --admin-name "Your Name"`. Then make the site's own limited database account (see [The site's database account](#the-sites-database-account)): `npm run db:account -- create --write site-database-url`. From then on the owner's string is `MIGRATION_DATABASE_URL`, used only by `npm run db:migrate` and `npm run db:account`, and the site is given the file as `DATABASE_URL_FILE` (or its contents as `DATABASE_URL`).
3. Set the remaining environment variables on the host:
   - `TLS_CERT_FILE` and `TLS_KEY_FILE`: the certificate (with its chain) and private key the site serves HTTPS with, as PEM files. A live site answers only over HTTPS, so even the link from the host's load balancer or proxy is encrypted, and it refuses to start without them. The certificate can be the site's public one or one the host's load balancer is set to trust (for a load balancer that does not check, `openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=lms -keyout site.key -out site.crt` makes one). The site accepts only TLS 1.2 and 1.3, with forward secrecy and authenticated encryption, and reads the files again every minute, so a renewed certificate is taken without a restart. Point the load balancer's health check at `https://…/health`.
   - `BASE_URL`: the site's https address.
   - `BETTER_AUTH_SECRET`: the value setup generated.
   - `EMAIL_PROVIDER=smtp`, with `SMTP_HOST`, `SMTP_PORT` (587 or 465), `SMTP_USER`, `SMTP_PASSWORD` and `EMAIL_FROM`. Amazon SES and Microsoft 365 both offer SMTP. Other addresses the account is allowed to send as (a verified identity in Amazon SES, "send as" rights in Microsoft 365) can be listed in `EMAIL_SENDER_ADDRESSES`, so Site and branding can use one of them as the sender address.
   - Optional: `EMAIL_SCHEDULE_MINUTES` (default 5), how often the site looks for automatic emails that are due (reminders, certificates, weekly summaries); `0` turns them off.
   - `STORAGE_PROVIDER`: `s3` for Amazon S3 or any S3-compatible service, with `S3_ENDPOINT` (an https address), `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`; or `disk` with `STORAGE_DIR` for a single server with a permanent disk.
   - `TRUST_PROXY`, when the site sits behind a load balancer or proxy (almost every host): the header it sets with the visitor's address, usually `x-forwarded-for`. Behind more than one proxy, `TRUST_PROXY_HOPS` says how many (default 1). The site then takes the visitor's address from that header only, and sends a visitor the proxy says came over plain http to the https address. Left out, each visitor is counted by the address that connects to the server, so behind a proxy every visitor would share one sign-in limit; `npm run doctor` reminds you.
   - `CONTENT_URL`: a second https address for the same server, used only to run SCORM packages. It must not be the site's own address or a parent of it, for example `https://content.academy-files.example.org` beside `https://academy.example.org`. Without it, the site runs but SCORM uploads are refused.
   - `SITE_NAME` (optional): the starting site name; administrators can change it later.
4. Build and start: `npm run build`, then `npm start` (or build the container from `Dockerfile`). Put it behind the host's HTTPS load balancer, set to reach the site over HTTPS. The site accepts at most 100 MB in one request, the same as on Cloudflare. The container runs as an ordinary user rather than root, holds only the packages the site runs on, and includes the database changes, so `npm run db:migrate`, `npm run doctor` and `npm run admin:create` can be run inside it. With `STORAGE_PROVIDER=disk`, mount the permanent disk at `/app/storage`.
5. Check: `npm run doctor`, then open `/health`, which should report `"status":"ok"`. On a live site the doctor also checks that the site's address accepts only TLS 1.2 and 1.3 with strong methods (as visitors reach it, through any proxy or CDN in front), and that the site's database account is the limited one with a password that has an end date.
6. Book the monthly and quarterly checks in `docs/it/hosting-checks.md`: the address records, TLS and the database password.

### Cloudflare Workers with another database, by hand

1. Create a PostgreSQL database with any provider and note its direct (unpooled) connection string.
2. `npx wrangler login`, then `npx wrangler hyperdrive create <name> --connection-string="<connection string>" --caching-disabled true --origin-connection-limit=15` and put the returned id in `wrangler.jsonc`. Caching must be off: with it on, Hyperdrive returns copies of earlier reads for up to 60 seconds, so a change (a new group, a new setting) does not show straight away. The connection limit keeps Cloudflare from opening more connections than the database allows: PlanetScale's smallest size allows 25, and Cloudflare's default of 60 makes busy moments fail. Set it a few below your database's own limit. The number of connections, not the site's own work, sets how many people can use the site at once: with 100,000 learners on PlanetScale's smallest size and 15 connections, pages opened in under half a second with 250 people at once, while the database itself sat idle. For more people at once, choose a larger database size, which allows more connections, and raise this limit to match.
3. Enable email sending for a domain on the account: `npx wrangler email sending enable <subdomain>`, then set `EMAIL_FROM` in `wrangler.jsonc` and its `allowed_sender_addresses`. If the organisation wants its emails to come from another address (Site and branding, Emails, Sender address), set that address's domain up for sending the same way, add the address to `allowed_sender_addresses` and list it in `EMAIL_SENDER_ADDRESSES` (addresses or whole domains, separated by commas); until then the site keeps sending from `EMAIL_FROM` and says so on that page.
4. Create a file storage bucket: `npx wrangler r2 bucket create <name>` and put its name in the `r2_buckets` entry of `wrangler.jsonc`.
5. Set `BASE_URL`, `SITE_NAME` and `CONTENT_URL` in `wrangler.jsonc` (add the content address as a second custom domain in `routes`), and the secret with `npx wrangler secret put BETTER_AUTH_SECRET`.
6. With `DATABASE_URL` in `.env.local` (the owner's string): `npm run db:migrate` and `npm run admin:create -- you@example.org "Your Name"`. Then make the site's own limited account, `npm run db:account -- create --write site-database-url`, and give Hyperdrive that string in place of the owner's: `npx wrangler hyperdrive update <id> --connection-string="$(cat site-database-url)"`. Keep the owner's string for migrations only (`MIGRATION_DATABASE_URL`).
7. `npm run deploy:cloudflare`, then open `/health`.
8. In the Cloudflare dashboard, for the zone that holds the site's addresses: SSL/TLS, Edge Certificates, set **Minimum TLS Version** to TLS 1.2 and leave **TLS 1.3** on. Then `npm run tls:check -- <site address> <content address>` shows what is accepted. Book the checks in `docs/it/hosting-checks.md`.

## After installing

Sign in with your administrator email and open Administration to set the site name, branding and welcome page.

Keep a copy of the site's secret (`BETTER_AUTH_SECRET`) somewhere safe, such as a password manager: changing it later without losing data needs the old value, and Cloudflare never shows a stored secret again.

## The site's database account

The site connects to its database with an account of its own that can read, add, change and remove records, and nothing more: it cannot create, change or remove tables, empty a table in one go, or make other accounts. Changing the database's design is done only by `npm run db:migrate`, with the account that owns the tables. A fault or attack in the site then cannot change the database's design or the record of its migrations. How it works: decision 58.

`npm run db:account -- create --write FILE`, run with the owner's string as `MIGRATION_DATABASE_URL` (or `DATABASE_URL`), makes it after the first migration:

- a group, `lms_site` (`--name` chooses another), holding the site's rights over every table there is and every table later migrations add;
- two logins, `lms_site_a` and `lms_site_b`, members of the group. One is in use at a time, which lets the password change without the site stopping.

The site's connection string is written to FILE, readable by its owner only. On PlanetScale, whose logins name the database branch (`role.branch-id`), the site's login carries the owner's branch id. Give the site the file as `DATABASE_URL_FILE` (a Node.js site reads it again every 15 seconds), or its contents as `DATABASE_URL`, or, on Cloudflare, to Hyperdrive. Running `create` again is safe; it puts back any rights that are missing. `npm run doctor` on a live site says so if the site's account can change the database's design.

### Changing the database password

The password of the site's login has an end date, 120 days after it was set (`--days` chooses another, up to 400), after which the database refuses it. Change it every 90 days, or at once if it may have been seen. `npm run doctor` says so from 30 days before the end date. The site does not stop while it changes.

On a Node.js server given `DATABASE_URL_FILE`:

1. `npm run db:account -- rotate --write FILE`, with the owner's string set, and FILE the file the site reads (or a copy the host's secret store hands to the site). The other login gets a new password and end date and FILE gets the new string.
2. Within 15 seconds new requests use the new login, while requests under way finish on the old one. The command waits to see the site move, then retires the old login: its password no longer works. If the site has not moved within five minutes (`--wait` sets the seconds), the old login is kept and the command says how to retire it later.

On Cloudflare:

1. `npm run db:account -- rotate --write site-database-url --wait 0`, with the owner's string set.
2. `npx wrangler hyperdrive update <id> --connection-string="$(cat site-database-url)"`. Cloudflare makes new connections with the new login and leaves the ones it holds until they are replaced.
3. Once the site has been used for a few minutes, `npm run db:account -- retire --write site-database-url`. It retires the old login only when the site is seen using the new one; `--force` retires it without that check. Requests already under way on the old login finish.

A site given its string directly as `DATABASE_URL` takes the new one when it restarts: on a host that replaces its servers one at a time, rotate with `--wait 0`, change the setting, let the host restart the servers, then `retire`.

## Changing the site's secret

Change the secret if it may have been seen by someone who should not have it, or as routine. A live site refuses an example or test value, or one that is not random; make a new one with `openssl rand -base64 48`. How it works: decision 39.

What people notice:

- Everyone is signed out and signs in again. Sign-in links already emailed still work.
- Nothing kept encrypted is lost (multi-factor authentication keys, personal profile fields, the AI key, the xAPI forwarding secret), as long as the old secret is kept as `BETTER_AUTH_SECRET_PREVIOUS` until step 3 has run.
- A SCORM package someone has open keeps loading while the old secret is kept; once it is removed, a package opened before the change stops loading and is opened again. xAPI and cmi5 courses already running carry on.
- Until step 3 has run, Claude's connection cannot renew its access, so run it straight away.

### On a Node.js server

1. Set `BETTER_AUTH_SECRET_PREVIOUS` to the current secret and `BETTER_AUTH_SECRET` to the new one, then restart the site.
2. `npm run doctor` (it notes that the previous secret is set).
3. With `DATABASE_URL` and both secrets set: `npm run secret:reencrypt`. It prints how many values it rewrote in each place.
4. When it says everything is under the current secret, remove `BETTER_AUTH_SECRET_PREVIOUS` and restart.

### On Cloudflare

Add `--config site.wrangler.jsonc` to each `wrangler` command for a site built with `npm run install:site`. Each `secret put` takes effect straight away.

1. `npx wrangler secret put BETTER_AUTH_SECRET_PREVIOUS` and paste the current secret. Do this first, so the site never runs with the new secret alone.
2. `npx wrangler secret put BETTER_AUTH_SECRET` and paste the new secret.
3. On a computer with the code, set `BETTER_AUTH_SECRET` (new), `BETTER_AUTH_SECRET_PREVIOUS` (old) and `DATABASE_URL` (the database's connection string from its provider) in the terminal, not in a file in the repository, then `npm run secret:reencrypt`.
4. When it says everything is under the current secret, `npx wrangler secret delete BETTER_AUTH_SECRET_PREVIOUS`.

### If the old secret is not known

Set the new `BETTER_AUTH_SECRET` alone and run step 3 with only the new secret and the database address. Values only the old secret could read are lost, and the script counts them. People who use multi-factor authentication sign in with one of their backup codes, and an administrator resets their check (Reset MFA on the person's page, or `npm run check:reset -- name@example.org`) so they set up their app again. The AI key and the xAPI forwarding secret are entered again, and personal profile fields are filled in again. Claude's connection gets a new signing key.
