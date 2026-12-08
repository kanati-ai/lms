# Security analysis of the design and of each outside service

How the overall design was analysed for security, and, for every service outside the site that it talks to, what crosses, what could go wrong and how the design answers it (OWASP ASVS 4.0.3, requirement 1.1.5). The parts and boundaries named here are those of `docs/security/architecture.md`.

In the Level 2 work, test LF4 checked this page against the code: every source file that calls out of the site (a `fetch`, the SMTP, S3 or Anthropic client, or a Cloudflare binding) must be named below, and every service must say what crosses, its threats and its answers. A new outside call fails the test until it is analysed here.

## The design as a whole

The design is one application with three dependencies (a PostgreSQL database, file storage and email), each behind its own small adapter, so the same code and the same security behaviour run on Cloudflare Workers and on any Node.js host. Its security does not depend on the host: what Cloudflare gives a Worker for free (a request size limit, the visitor's address from a trusted header, the move to https, time limits) the Node.js server adds itself (`server/hardening.ts`).

The analysis that shaped it, threat by threat, is in the Threats section of each decision record in, each threat with its answer and the tests that prove it (test LF1). The main conclusions:

- The browser is untrusted (TB1). Every permission is checked on the server for each request, never only in the menu, and a change from another site is refused (`app/server/security.ts`, `crossSiteRefusal`).
- People never have passwords to steal. Sign-in is by single-use emailed link kept only as a hash, with a second sign-in check for chosen user types.
- Code the site does not control is kept apart. Course packages run only on the content address (TB2); add-ons are built in, never fetched, and get only the access they asked for (TB9); AI never writes to the database directly, and every change Claude prepares waits for a person (TB6).
- Secrets are kept out of everything that is copied or shown: not in settings, Change history, undo, exports or logs. Sensitive values are encrypted with a key for each purpose.
- A live site refuses to run unsafely: an http address, a weak or example secret, no email, no file storage, a database reached without encryption, or a content address that could share cookies with the site (`app/server/readiness.ts`).
- The Integrations package (purchases, connections, organisation sign-in, webhooks) is absent unless the hosting switches it on, so a site that does not use it has none of its routes.

Known limits of the design, stated where they apply: add-ons run in the site's own process and are not sandboxed; on Cloudflare a webhook address is checked by a DNS lookup that fetch then repeats, so a name that answers differently the second time is not caught there; encryption of the database and file storage as a whole is the hosting provider's.

## Outside services

### PostgreSQL database

What crosses: everything the site holds, in both directions, over the database connection.

Threats: someone on the network reads or changes the traffic; a query is built from typed input (SQL injection); a slow or stuck query holds every connection; on Cloudflare a cached read shows stale data.

Answers: a database on another machine must be reached over an encrypted connection or a live site refuses to start (`databaseEncryptionProblem`); every query is built by Drizzle with parameters; the Node.js server sets 10-second query and connection limits and closes a connection left in an unfinished transaction after 30 seconds; Hyperdrive is made with caching off. The site's own database account and its rights are the hosting's; the installer makes one account for the site.

Code: `app/server/db.ts`, `server/hardening.ts`, `workers/app.ts`, `server/app.ts`, `app/server/readiness.ts`.

### File storage (R2, S3 or the server's disk)

What crosses: uploaded files, branding pictures, course package files, review attachments and recordings.

Threats: a stored file is served as a web page and runs script on the site's address; a file name chosen by the uploader reaches another file; the storage keys leak; traffic to S3 is read on the way.

Answers: random names, the type read from the file's contents, files served only as files with a fixed type, package files only from the content address; S3 must be reached over https and its keys are hosting settings, never in the database; requests to S3 are signed by `aws4fetch`.

Code: `app/server/storage/r2.ts`, `app/server/storage/s3.ts`, `app/server/uploads.ts`, `app/routes/files.ts`.

### Email service (Cloudflare Email Sending or SMTP)

What crosses: every email the site sends, including single-use sign-in links.

Threats: a sign-in link read from a mailbox or the log is used to take over an account; the SMTP password leaks; an email address typed into a form adds headers or recipients; the service is down and sign-in stops.

Answers: links work once, for 10 minutes unless an administrator chooses 5, and are stored only as hashes; the email log keeps each email with sign-in links taken out; addresses are handed to the email service's own interface as separate fields (`to`, `from`), never written into the message's headers by the site, and an address where no email can arrive is not sent to; the SMTP password is a hosting setting; emails are queued in the database and retried, so a short outage delays rather than loses them.

Code: `server/smtp.ts`, `app/server/email/cloudflare.ts`, `app/server/email/send.ts`, `app/server/email-queue.server.ts`, `app/server/email/log.ts`.

### Anthropic (AI built into the site)

What crosses: an administrator's request and the parts of the site's settings and content that answer it, sent with the organisation's own Anthropic key; the model's reply comes back.

Threats: personal data is sent to the AI provider; the reply is trusted and changes the site directly; the key leaks; a slow reply holds a request open.

Answers: off until an administrator turns it on and saves a key; personal profile fields are never sent; the reply only ever becomes a proposed change shown with a preview, applied through the configuration model with undo; the key is encrypted under its own purpose (`v2/ai-key`) and only its last four characters are shown; the client makes no retries and gives up after 15 seconds.

Code: `app/server/ai.server.ts`.

### Claude's app (connections a member of staff makes)

What crosses: Claude's app calls the site's MCP server with an OAuth access token; the site answers with what that person may see and records the changes Claude prepares.

Threats: a stolen or replayed token; an approval sent to an attacker's address; Claude doing more than the person may; a change made without the person seeing it.

Answers: OAuth 2.1 with the site's own sign-in and approval page, and refresh tokens ending after 90 days unused; an approval returns only to Claude's own addresses or the person's computer (`claudeReturnAllowed`); every tool acts with that person's permissions; every change is a proposal the person checks and saves; signing out everywhere or losing access ends the connection.

Code: `app/server/auth.ts`, `app/server/auth-paths.ts`, `app/routes/mcp.ts`, `app/server/mcp-tools.server.ts`, `app/server/claude.server.ts`.

### Stripe (course purchases)

What crosses: the site asks Stripe's API to start a Checkout and to read a payment's state; Stripe sends signed messages to the site's webhook address.

Threats: a forged or replayed message gives a course away; a message for test mode acts on live; the Stripe key leaks; card details pass through the site.

Answers: the webhook reads at most 64 KB, checks the Stripe-Signature against the exact bytes with five minutes' tolerance, refuses the other mode, ignores a message already handled, and only prompts the site to ask Stripe for the payment's current state; the key and webhook secret are encrypted under `v2/payments`; card details are entered on Stripe's own page and never reach the site.

Code: `app/integrations/payments/stripe.server.ts`, `app/integrations/payments/webhook.server.ts`.

### Organisation sign-in (OpenID Connect and SAML identity providers)

What crosses: the browser is sent to the organisation's identity provider and returns with a signed answer; the site reads the provider's published details.

Threats: a forged or replayed answer signs someone in as another person; the provider's details point the site at a private address; an answer for one organisation signs in a person from another; the client secret leaks.

Answers: the sign-in library checks each answer's signature, times and one-use request; the site's own SAML checks only ever refuse more, and read the person only from what the signature covers; metadata is read from public https only, without redirects, within ten seconds and half a megabyte; discovery addresses that are not public are left out; a connection tied to email domains cannot be switched on until each domain is proved, and a connection not tied to domains is a separate choice an administrator makes; client secrets are encrypted under `v2/sso`.

Code: `app/integrations/sso/flow.server.ts`, `app/integrations/sso/saml.server.ts`, `app/integrations/sso/domains.server.ts`.

### Cloudflare DNS over HTTPS

What crosses: a domain name the site needs to look up, to prove an organisation's email domain for sign-in, and on Cloudflare to check a webhook address before sending.

Threats: a false answer proves a domain the organisation does not hold, or lets a webhook reach a private address.

Answers: Cloudflare's public resolver at a fixed https address; a domain is proved only by the random token the site gave, checked again over time and lost when it goes missing; on Node.js webhook addresses are checked inside the connection instead, and on Cloudflare the remaining gap is stated in decision 0045.

Code: `app/integrations/sso/domains.server.ts`, `app/integrations/webhooks/send.ts`.

### Webhook receivers

What crosses: signed event messages naming a person by id and email address and a course by id and title.

Threats: an administrator's address points the site into a private network (server side request forgery); a redirect sends the message elsewhere; a receiver cannot tell a real message from a forged one; a slow receiver holds the site.

Answers: https only, with private, local, link-local, reserved and internal names and addresses refused when saved and again at every send; no redirects followed; Standard Webhooks signatures with a secret the site makes, encrypted under `v2/webhooks`, replaced with 24 hours' overlap; ten seconds a send and at most 1 KB of the answer read; at most 120 sends a minute for each webhook.

Code: `app/integrations/webhooks/send.ts`, `app/integrations/webhooks/addresses.ts`, `app/integrations/webhooks/deliver.server.ts`.

### Hosting providers' APIs (Hosting costs)

What crosses: the organisation's read-only tokens, sent to Cloudflare's and PlanetScale's APIs over https; their answers about the accounts' use, plans and bills.

Threats: a stolen token used to change the organisation's hosting; a token shown to someone who should not see it; an odd or hostile answer breaking the site or being taken for the bill.

Answers: only read permissions asked for, and a Cloudflare token that can write refused where Cloudflare says so; tokens encrypted under `v2/hosting`, never returned to a page or logged, only administrators who can change settings reach the page; answers read field by field as JSON, without redirects, within 15 seconds, a fault leaving a figure unread with a reason; every amount marked Invoiced, the provider's figure or Our estimate. Nothing is sent to either provider but the requests for figures.

Code: `app/integrations/hosting/call.ts`, `app/integrations/hosting/cloudflare.ts`, `app/integrations/hosting/planetscale.ts`, `app/integrations/hosting/daily.server.ts`, `app/integrations/hosting/secrets.server.ts`.

### The organisation's learning record store (xAPI forwarding)

What crosses: copies of learning records, sent to an address and with a key and secret an administrator sets.

Threats: the secret leaks; the address points into a private network; a slow store holds the site.

Answers: the secret is encrypted under `v2/xapi-forwarding` and never shown again; the address must start https, holds no name or password, and is refused when saved and again at every send if it leads into a private or internal network; each send goes through the checked sender (`app/server/outgoing.ts`), which connects only to an address it has checked is public (on Node.js) or checks the name over DNS over HTTPS first (on Cloudflare), follows no redirect, gives up after five seconds and reads at most 64 KB of the answer; a failure records only a short reason; only an administrator with Change settings can set the address.

Code: `app/server/xapi/store.server.ts`, `app/server/xapi/admin.server.ts`, `app/server/outgoing.ts`.

### Other systems calling in (API connections and xAPI clients)

What crosses: requests from an organisation's other systems to enrol people and read results, and xAPI statements from outside clients.

Threats: a stolen key used for more than it should; a key guessed; a request repeated to enrol twice.

Answers: each key is shown once and kept only as a SHA-256 hash, with its own permissions, course limits and expiry, and can be revoked; idempotency keys refuse the same key with a different request; xAPI clients by key and a hashed secret, each allowed to read, write or both.

Code: `app/integrations/connections/api.server.ts`, `app/server/xapi/store.server.ts`.

### Kanati's services (versions, add-on list, statistics, feedback)

What crosses: the site reads the public list of versions and the list of published add-ons; when allowed, it sends install statistics (counts in bands and version numbers) and the feedback a member of staff chooses to send.

Threats: a changed list offers a harmful version or add-on; personal data leaves in statistics or feedback; a redirect sends data elsewhere.

Answers: the lists are signed with Kanati's Ed25519 key and checked against the public key in the code before use; an add-on package is downloaded without following redirects, within a size and time limit, and refused if its seal does not match; statistics carry no personal data and can be switched off by the hosting (`KANATI_STATISTICS=off`); feedback carries the person's own words, and their email address only if they tick the box, and can be switched off by the hosting (`KANATI_FEEDBACK=off`); the list of versions and install statistics are read and sent without following redirects, within ten seconds. Feedback is sent with a 20-second limit and does follow a redirect.

Code: `app/server/updates.server.ts`, `app/server/addons/published.server.ts`, `app/server/addon-install.ts`, `app/server/statistics.server.ts`, `app/server/feedback.server.ts`.

### Add-ons' own outside calls

What crosses: whatever an add-on sends to the addresses its description file lists.

Threats: an add-on sends the site's data somewhere it did not declare, or follows a redirect elsewhere.

Answers: the `fetch` an add-on is handed reaches only the https addresses in its `sends`, at or under the declared path, never follows a redirect, and a refused address is written to the audit log without what was sent; an administrator sees what an add-on sends before switching it on.

Code: `app/server/addons/site.server.ts`, `app/server/addons/built.server.ts`.

### Virus scanning (Cloudmersive)

What crosses: only when the hosting sets `FILE_SCAN=cloudmersive`, each file uploaded as course files, a SCORM package's files, a question bank import or a course source, with its name (characters other than letters, digits, spaces and `.()-` replaced, cut to 100), sent to Cloudmersive's fixed https address with the service's key, `FILE_SCAN_KEY`, in its `Apikey` header. The answer says whether the file is clean and names any viruses found.

Threats: the file's contents, which can hold personal data, are seen by the service; the key leaks; the service is down or its answer cannot be read, and an unchecked file is kept; a redirect sends the file elsewhere; a slow service holds an upload.

Answers: off unless the hosting chooses it, and a value other than `cloudmersive` or `off`, or `cloudmersive` without a key, stops the site opening; the key is read from the hosting's settings only and never shown or logged; the address is fixed in the code, no redirect is followed and each scan gives up after 30 seconds; a file is kept only when the service answers that it is clean, so a file with a virus, a service that cannot be reached, an error answer or one that cannot be read all refuse the upload; a refusal is written to the log with the virus names or the reason, never the file.

Code: `app/server/file-scan.ts`.

### The hosting platform (Cloudflare or a Node.js host)

What crosses: every request and answer, the environment settings and secrets, and the scheduled runs.

Threats: the hosting's settings are wrong or weak; a proxy's header is trusted for the visitor's address; the site is reached over http.

Answers: the readiness checks refuse to serve a live site with unsafe settings; the visitor's address is taken only from the host's own header (`cf-connecting-ip`, or the one `TRUST_PROXY` names); HSTS for two years and a move from http to https on Node.js behind a proxy.

Code: `workers/app.ts`, `server/app.ts`, `server/hardening.ts`, `app/server/readiness.ts`.
