# Third-party components

How the outside packages Kanati LMS is built from are kept up to date, listed and kept to the parts the site needs (OWASP ASVS 4.0.3, requirements 14.2.1, 14.2.5 and 14.2.6). The checks named below run in GitHub's checks on every change; the tests named were run in the Level 2 work.

## Keeping components up to date

- Every package and version is fixed in `package-lock.json`, and every install, on a computer, in the checks and in the production image, is made from it with `npm ci`.
- Each week GitHub proposes the available updates as pull requests: one for the week's minor and patch updates of the site's packages, one for each major update, and one for the actions GitHub's checks use (`.github/dependabot.yml`, test LF9). Security updates are proposed as soon as a weakness is published. Each proposed update runs the full checks before it is taken, and is taken by the usual change process (`docs/security/change-control.md`). GitHub reads this file from the main branch.
- The dependency check (`npm run audit:site`, `scripts/audit-production.ts`) runs in GitHub's checks on every change and reports any high or critical weakness in a package a site installs (test BX1). A release is refused while there is one: the release script runs the same check before it changes anything (the release script).
- The licence check (`npm run licences`) fails on any package under a licence the product cannot carry.

## The component list

- `npm run sbom` writes the component list (software bill of materials) in CycloneDX 1.5 JSON: every package a site installs, with its version, package address (purl), licence, the hash of its published file and where it came from (`scripts/sbom.ts`, test LF10). It lists exactly what the production install (`npm ci --omit=dev --omit=optional`) gives a site, the same set the dependency check counts; build and test tools are left out.
- Each release writes it as `sbom.cdx.json` in the release commit, so every tagged version carries its own list (the release script, `prepare`).
- GitHub's checks write it for every version they check and keep it with the run for 90 days, as `component-list-<commit>`.

## Outside libraries wrapped

The site reaches each utility library through one small file that exposes only the parts it uses, so a library's other abilities are not reachable from the rest of the code, and a library can be replaced or updated in one place. In the Level 2 work, test LF11 failed when any other file imported a wrapped library, when a wrapper exposed a part nothing used, or when a package a site runs was in none of the lists below.

| Library | What the site uses it for | The only file that imports it | What it exposes |
| --- | --- | --- | --- |
| fast-xml-parser | Reading course package manifests and organisation sign-in answers | `app/lib/outside/xml.ts` | The parser |
| fflate | Unzipping course packages and sources, inflating sign-in requests and PDF streams | `app/lib/outside/zip.ts` | Three functions |
| pdf-lib | Making certificates and learning records, reading a course source's text | `app/lib/outside/pdf.ts` | The document, font, colour and object parts used |
| qrcode-generator | QR codes drawn by the site, for certificates and the second sign-in check | `app/lib/outside/qr.ts` | The code maker |
| papaparse, read-excel-file, write-excel-file | Reading and making spreadsheets in the browser | `app/lib/outside/sheets.ts` | Three functions, each loading its library only when used |
| isbot | Telling automated visitors from people when a page is first drawn | `app/lib/outside/bots.ts` | One function |
| @anthropic-ai/sdk | AI built into the site | `app/server/ai.server.ts` | The adapter's own functions |
| aws4fetch | Signing requests to S3 file storage | `app/server/storage/s3.ts` | The storage adapter |
| nodemailer | Sending email over SMTP | `server/smtp.ts` | The email adapter |
| pg | The database connection | `app/server/db.ts`, `server/app.ts`, `server/database-account.ts`, `server/database-pool.ts`, `server/hardening.ts`, `workers/app.ts` | The database adapter, the two entry points, the pool that takes a changed password, and the site's own account tool |
| express, compression | The Node.js server | `server.js`, `server/app.ts`, `server/logging.ts` | The Node.js entry point |
| better-auth and its plugins | Sign-in, sessions, Claude's connection and organisation sign-in | `app/server/auth.ts`, `app/server/reencrypt.server.ts`, `app/server/people-store.server.ts`, `app/routes/mcp.ts`, `app/routes/well-known.ts`, `app/integrations/sso/flow.server.ts` | The sign-in adapter |
| @modelcontextprotocol/server | The MCP server for Claude | `app/server/mcp-tools.server.ts`, `app/routes/mcp.ts` | Claude's tools |

The framework the site is written in is used throughout, by design: React and React Router (`react`, `react-dom`, `react-router`, `@react-router/node`, `@react-router/express`), Drizzle for database queries (`drizzle-orm`) and zod for checking data. Wrapping them would mean writing the framework again. They are kept up to date and checked like every other package.

`@better-auth/cimd` is installed for the sign-in library's use and is not imported by the site.

`@fontsource-variable/inter` holds only font files and their style sheet. The site's main style sheet (`app/app.css`) loads it, so the site serves the font itself; no code imports it.

The libraries run with the site's own rights: the wrappers limit which parts the site calls, not what a library could do if its own code were changed. That is why every package version is fixed by the lock file and its published hash, and why the dependency check and the weekly updates exist. Code that is not the site's own and does need to be kept apart runs apart: course packages on the content address, and add-ons with only the access they asked for.
