# Architecture, data flows and trust boundaries

The parts of a Kanati LMS site, the main ways data moves between them, and each point where data passes between parts trusted to different degrees. Written for security reviewers (OWASP ASVS 4.0.3, requirement 1.1.4) and checked against the code by test LF3 in the Level 2 work: a new storage or email adapter, entry point or trust boundary fails that test until it is described here.

The security analysis of each part and each outside service is in `docs/security/design-analysis.md`; what each input and output may carry, and the law that applies, in `docs/security/data-handling.md`; how each kind of record is protected in `docs/security/data-protection-levels.md`; and the keys in `docs/security/key-management.md`.

## The parts

One application, written in TypeScript with React Router, runs the same code on two kinds of host. It depends on three services, each behind a small adapter, and on nothing else to work.

| Part | What it is | Where in the code |
| --- | --- | --- |
| Cloudflare entry point | The Worker that answers every request on Cloudflare, runs the scheduled jobs and serves the content address. | `workers/app.ts` |
| Node.js entry point | The Express server for any other host: request size limit, trusted visitor address, move to https, database time limits, and the same scheduled jobs on timers. | `server.js`, `server/app.ts`, `server/hardening.ts` |
| The application | Pages, actions and the API, each a route listed once in `app/routes.ts`. Every route that reads or changes data checks the signed-in person and their permission on the server. | `app/routes/`, `app/server/session.server.ts`, `app/server/admin.server.ts`, `app/config/permissions.ts` |
| Configuration model | One validated model of every setting, changed only through preview, apply and undo, each change recorded. | `app/config/model.ts`, `app/config/store.server.ts` |
| Sign-in library | Emailed sign-in links, sessions, the second sign-in check, and the OAuth 2.1 provider for Claude's connection. | `app/server/auth.ts`, `app/server/sign-in-check.server.ts` |
| Database adapter | PostgreSQL through `pg` and Drizzle; on Cloudflare through Hyperdrive. | `app/server/db.ts`, `app/db/schema.ts`, `app/db/auth-schema.ts` |
| File storage adapters | R2 on Cloudflare, S3 or the server's disk elsewhere. | `app/server/storage/r2.ts`, `app/server/storage/s3.ts` |
| Email adapters | Cloudflare Email Sending, SMTP, or none (development and the visitor demo). | `app/server/email/cloudflare.ts`, `server/smtp.ts`, `app/server/email/none.ts`, `app/server/email/send.ts`, `app/server/email/templates.ts`, `app/server/email/brand.ts`, `app/server/email/log.ts`, `app/server/email/limits.ts` (the email service's "too fast" and "daily quota used" answers) |
| Content address | A second web address, on the same deployment, that serves only course package files and one holding page each, with no sign-in or cookies. | `app/server/content.server.ts` |
| Learning records | The xAPI statement store and cmi5 launches, and forwarding to an organisation's own record store. | `app/server/xapi/store.server.ts`, `app/server/xapi/launch.server.ts`, `app/routes/xapi.ts` |
| Claude's connection | The MCP server Claude's app talks to, acting as the person who connected it, with their permissions; changes wait for that person to save them. | `app/routes/mcp.ts`, `app/server/mcp-tools.server.ts`, `app/server/claude.server.ts` |
| AI built into the site | Requests to Anthropic with the organisation's own key, when an administrator turns it on. | `app/server/ai.server.ts` |
| Integrations package | Course purchases, connections for other systems, organisation sign-in and webhooks, each absent unless the hosting switches the package on. | `app/integrations/switch.ts`, `app/integrations/registry.server.ts` |
| Add-ons | Code built into the site at build time, run in the site's process and handed one object holding only the access its description file asks for. | `app/server/addons/site.server.ts`, `scripts/addons-plugin.ts` |
| Scheduled jobs | The email queue, automatic emails, group rules, data retention, the check for new versions and install statistics. | `app/server/email-queue.server.ts`, `app/server/notifications.server.ts`, `app/server/retention.server.ts`, `app/server/updates.server.ts` |

## Data-flow diagram

Each dashed box is a trust zone; each `TB` label on an arrow is a trust boundary described in the table below it, and each `DF` label a data flow.

```mermaid
flowchart LR
  subgraph Internet["Untrusted: the internet"]
    Browser["A person's browser"]
    Claude["Claude's app"]
    Other["Other systems: API clients, xAPI clients"]
    Stripe["Stripe"]
    IdP["Organisation's identity provider"]
  end
  subgraph Content["Content address (no sign-in, no cookies)"]
    Pkg["Course package and holding page"]
  end
  subgraph Site["The site (one deployment)"]
    Entry["Entry point: headers, size limit, cross-site refusal, readiness"]
    Routes["Routes: session and permission check"]
    Config["Configuration model: preview, apply, undo, audit"]
    Auth["Sign-in library"]
    MCP["MCP server for Claude"]
    Addons["Add-ons: access object only"]
    Jobs["Scheduled jobs"]
  end
  subgraph Services["Services the hosting provides"]
    DB[("PostgreSQL")]
    Files[("File storage")]
    Mail["Email service"]
  end
  subgraph Out["Outside services the site calls"]
    Anthropic["Anthropic"]
    LRS["Organisation's record store"]
    Hooks["Webhook receivers"]
    DoH["Cloudflare DNS over HTTPS"]
    Kanati["Kanati: versions, add-on list, statistics, feedback"]
  end
  Ops["Hosting operator: settings, secrets, commands"]

  Browser -- "TB1 DF1 DF2 DF3 DF4 DF15" --> Entry
  Entry --> Routes
  Routes -- "TB10" --> Config
  Routes --> Auth
  Browser -- "TB2 DF5" --> Pkg
  Pkg -- "TB2 DF5 DF6" --> Browser
  Claude -- "TB6 DF7" --> MCP
  Other -- "TB7 DF10 DF6" --> Entry
  Stripe -- "TB7 DF11" --> Entry
  Browser -- "TB1 DF12" --> IdP
  IdP -- "TB8 DF12" --> Auth
  Routes -- "TB3" --> DB
  Config -- "TB3" --> DB
  Routes -- "TB4 DF4" --> Files
  Jobs -- "TB5 DF9" --> Mail
  Mail -- "DF1" --> Browser
  Routes -- "TB9" --> Addons
  Routes -- "TB8 DF8" --> Anthropic
  Jobs -- "TB8 DF6" --> LRS
  Jobs -- "TB8 DF13" --> Hooks
  Routes -- "TB8" --> DoH
  Jobs -- "TB8 DF14" --> Kanati
  Routes -- "TB8 DF11" --> Stripe
  Ops -- "TB11 DF16" --> Site
```

## Trust boundaries

| Boundary | Between | What is trusted on each side | What the site does at the boundary | Where |
| --- | --- | --- | --- | --- |
| TB1 | A person's browser and the site's own address | Nothing that arrives is trusted: every header, field, file and cookie is checked on the server. | https only (HSTS), security headers on every answer, at most 100 MB a request counted as it arrives, a change refused when the browser says it came from another site, the visitor's address taken only from the host's own header, the session cookie signed with the site's secret. | `app/server/security.ts`, `server/hardening.ts`, `app/server/request-body.ts`, `app/server/rate-limit.server.ts` |
| TB2 | The site's address and the content address | Course packages are other people's code and are trusted with nothing. | Packages run only on the content address, which has no sign-in, cookies or database. Each package is reached through a link signed with the site's secret that runs out after 24 hours. The holding page and the course page check each other's address on every message. | `app/server/content.server.ts`, `app/config/scorm-runtime.ts`, `app/components/scorm-player.tsx` |
| TB3 | The site and its database | The database is trusted with everything the site holds; the connection is not. | A database on another machine must be reached over an encrypted connection or a live site refuses to start. Queries are built by Drizzle with parameters. Time limits on every query and connection on Node.js. | `app/server/readiness.ts`, `app/server/db.ts`, `server/hardening.ts` |
| TB4 | The site and its file storage | Stored files are trusted to be what the site wrote; their contents are not trusted as pages. | Random names, type decided from the contents, files served only as downloads or with a fixed type, S3 reached over https only. | `app/server/storage/r2.ts`, `app/server/storage/s3.ts`, `app/server/uploads.ts`, `app/routes/files.ts` |
| TB5 | The site and the email service | The email service is trusted to deliver; the inbox is not trusted to be private for long. | Sign-in links are single use, short lived and kept only as hashes; the email log stores each email with sign-in links taken out. | `app/server/email-queue.server.ts`, `app/server/email/log.ts` |
| TB6 | Claude's app and the site | Claude's app is an outside client trusted only as far as the person who approved it. | OAuth 2.1 with the site's own sign-in and approval page; an approval returns only to Claude's own addresses or the person's computer; each tool acts with that person's permissions; every change is a proposal the person checks and saves. | `app/server/auth.ts`, `app/server/auth-paths.ts`, `app/server/mcp-tools.server.ts`, `app/server/claude.server.ts` |
| TB7 | Other systems calling in, and the site | Each caller is trusted only with what its key or signature allows. | API connection keys kept only as SHA-256 hashes, with permissions, course limits and an expiry; xAPI clients by key and secret hash; Stripe's messages by their signature. | `app/integrations/connections/api.server.ts`, `app/server/xapi/store.server.ts`, `app/integrations/payments/webhook.server.ts` |
| TB8 | The site and the outside services it calls | What comes back is untrusted input. | Fixed or administrator-set https addresses, answers read with limits, webhook addresses refused when they lead into a private network, no redirects followed for webhooks and add-ons, identity provider answers checked by signature. | `app/integrations/webhooks/send.ts`, `app/integrations/webhooks/addresses.ts`, `app/integrations/sso/flow.server.ts`, `app/integrations/sso/saml.server.ts`, `app/server/ai.server.ts` |
| TB9 | The site and its add-ons | Add-ons are trusted with the access their description file asks for and an administrator confirmed. | Built in only at build time, never fetched by a running site; an import of the product's server code stops the build; at run time each add-on is handed a frozen object, and any access it did not ask for throws and is recorded. Add-ons run in the site's own process and are not sandboxed. | `scripts/addons-plugin.ts`, `app/server/addons/site.server.ts` |
| TB10 | A signed-in person and what their user type allows | A session proves who someone is, never what they may do. | Every loader and action checks the permission for that page on the server; group managers only for their own groups; view as learner refuses every change; settings change only through the configuration model, with preview, undo and the audit log. | `app/server/admin.server.ts`, `app/server/group-managers.server.ts`, `app/server/view-as.server.ts`, `app/config/store.server.ts` |
| TB11 | The hosting operator and the site | The operator holds the site's secret and its service keys and is trusted with them. | Secrets live only in the hosting's settings, never in the settings model, the database's settings or the repository; a live site refuses unsafe settings before it serves anyone; the commands print counts, never values. | `app/server/readiness.ts`, `scripts/doctor.ts`, `scripts/reencrypt-secrets.ts` |

## Main data flows

| Flow | What moves | Path | Boundaries |
| --- | --- | --- | --- |
| DF1 | Signing in by emailed link | Email address typed on the sign-in page; a single-use link queued and sent; the link opened; a session cookie set; the second sign-in check for user types that have it. | TB1, TB5 |
| DF2 | Reading and changing records | A page's loader or action reads the session, checks the permission and reads or writes the database. | TB1, TB10, TB3 |
| DF3 | Changing settings | Preview of the change, apply, a row in Change history with the values before and after, and an audit log entry; undo the same way. | TB1, TB10, TB3 |
| DF4 | Uploading files | A file sent with a form; its size counted as it arrives, its type read from its contents, stored under a random name. | TB1, TB4 |
| DF5 | Running a course package | The course page asks for a signed link; the package runs on the content address; what it saves is passed back to the course page, which saves it on the site's own address. | TB1, TB2, TB3 |
| DF6 | Learning records | xAPI statements sent by a package with its launch token, or by an xAPI client with its key; stored; copied to the organisation's own record store when forwarding is set up. | TB2, TB7, TB8 |
| DF7 | Claude's connection | Claude's app registers, the person signs in and approves, Claude calls tools that read what the person may see and prepare changes the person saves. | TB6, TB10 |
| DF8 | AI built into the site | An administrator's request and the parts of settings and content that answer it sent to Anthropic with the organisation's key; personal profile fields never sent. | TB8 |
| DF9 | Emails | Queued in the database and sent by the scheduled job through the email service. | TB5 |
| DF10 | Other systems through a connection | An API client with its key enrols people or reads results, within the connection's permissions and courses. | TB7, TB10 |
| DF11 | Buying a course | The buyer goes to Stripe Checkout; Stripe sends a signed message; the site asks Stripe to confirm before giving access. | TB1, TB7, TB8 |
| DF12 | Organisation sign-in | The browser goes to the organisation's identity provider and comes back with a signed answer the site checks. | TB1, TB8 |
| DF13 | Webhooks | An event is queued and sent, signed, to each receiving address that asked for it. | TB8 |
| DF14 | Kanati's services | The site reads the signed list of versions and add-ons, and sends install statistics and feedback where the organisation allows. | TB8 |
| DF15 | A person's own data | A person downloads everything held about them, or asks for their account to be deleted, which an administrator carries out. | TB1, TB10 |
| DF16 | Running the site | The operator sets the environment, runs database changes and the commands, and deploys a released version. | TB11 |
