# Hosting checks

Three checks whoever runs a Kanati LMS site's hosting makes on a schedule, with the commands that make them. Each command reads the real setting, from outside or from the database, and says what to fix. Keep the dated output with the site's working records.

| Check | How often | Command |
| --- | --- | --- |
| Address records | Every month | `npm run dns:check` |
| TLS versions and methods | Every quarter, and after any change to the hosting | `npm run tls:check` |
| The database password | Every 90 days (`npm run doctor` warns 30 days before it stops working) | `npm run db:account -- rotate` |

## Address records

A DNS record that still points at a service the organisation no longer has (a deleted app, storage bucket, mail service or name server) lets whoever next claims that service's name serve pages, or receive mail, under the organisation's own address. Once a month:

1. Export the zone from the DNS provider. In Cloudflare: the domain, DNS, Records, then Import and Export, Export.
2. `npm run dns:check -- --zone-file <the export>`. Without an export, `npm run dns:check -- <address> <address> …` checks named addresses through the public DNS.
3. Remove every record it lists under REMOVE: each points at a name that does not exist. For each address it lists under CONFIRM, check it is still the organisation's own server or service, and remove the record if it is not.
4. Keep the dated output. The command ends with exit code 1 while anything is listed under REMOVE.

When a site, content address or service is retired, remove its records the same day rather than waiting for the check.

## TLS versions and methods

Visitors' connections must use TLS 1.2 or 1.3 only, with forward secrecy and authenticated encryption (AES-GCM or ChaCha20-Poly1305), TLS 1.3 preferred. `npm run tls:check -- <site address> <content address>` connects as an old or careless client would and lists what the address accepts: TLS 1.0, TLS 1.1, TLS 1.2 with weak methods (no forward secrecy, CBC or SHA-1), TLS 1.2 with strong methods and TLS 1.3. It passes only when the first three are refused and the last two accepted. `npm run doctor` makes the same check of `BASE_URL` on a live Node.js site.

Where the settings are:

- A Node.js server sets them itself, for its own HTTPS server (`TLS_CERT_FILE`, `TLS_KEY_FILE`). A load balancer or CDN in front has settings of its own, which the check sees, since it connects as visitors do: choose its TLS 1.2 policy with only ECDHE and GCM or ChaCha20 methods (for example the "TLS 1.2 or later, forward secrecy" policies cloud load balancers offer).
- On Cloudflare, the zone that holds the site's addresses: SSL/TLS, Edge Certificates, **Minimum TLS Version** set to TLS 1.2, and **TLS 1.3** on. Both are on every plan. Limiting TLS 1.2 to the strong methods is Cloudflare's cipher suites setting, which needs its Advanced Certificate Manager; without it, Cloudflare's TLS 1.2 still accepts some CBC methods, which the check reports.

## The database password

The site's database login has a password with an end date, and the database refuses it after that date. Change it every 90 days, and at once if it may have been seen, as Installing Kanati LMS describes under Changing the database password. The site keeps working while it changes. `npm run doctor` says when the end date is less than 30 days away.

The provider's own controls for the database's owner account (Neon's Reset password, PlanetScale's Reset credentials) are for that account only; the owner's string is used for migrations and nothing else.

## What the hosting must not do

- Turn database encryption off. The site refuses to start with an unencrypted connection to a database on another machine, and no setting lifts that.
- Reach a Node.js site over plain HTTP. It answers only over HTTPS, so the link from the load balancer or proxy is encrypted too.
- Give the site the owner's database account.
