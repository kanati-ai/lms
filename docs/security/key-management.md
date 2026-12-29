# Key management policy

How every cryptographic key and secret a Kanati LMS site uses is made, kept, used, changed and ended (OWASP ASVS 4.0.3, requirement 1.6.1). The policy follows NIST SP 800-57 Part 1 Revision 5, *Recommendation for Key Management: Part 1 – General* (May 2020): its key types, its cryptoperiods (section 5.3 and Table 1) and its key states. In the Level 2 work, test LF6 checked it against the code: every encryption purpose in `app/server/crypto.server.ts` and every secret setting the code reads must be listed here, so a new key fails the test until this policy covers it.

The site's own code makes and uses the keys inside the site. The hosting operator holds the site's secret and the service credentials, and carries out the procedures marked as theirs. Where the code does not yet enforce a period this policy sets, the row says so.

## Roles

- The hosting operator: sets the site's secret and the service credentials in the hosting's settings, keeps a copy of the secret somewhere safe (a password manager), changes keys on the schedule below and at once when one may be known to someone else.
- Administrators of the site: set and replace the keys of the services they connect (AI provider, Stripe, organisation sign-in, webhooks, learning record forwarding, API connections), on the site's own pages.
- The product's maker: holds the private key that signs the list of versions and add-ons, and the keys of the tools used to build and release the product.

## Keys and secrets

The cryptoperiod is how long a key may be used to protect new data (the originator-usage period in SP 800-57); after it, a key may still be used to read what it protected until that is re-protected.

| Key or secret | SP 800-57 type | Algorithm and size | Where it is kept | Cryptoperiod set by this policy | Enforced by |
| --- | --- | --- | --- | --- | --- |
| The site's secret, `BETTER_AUTH_SECRET` | Symmetric key-derivation key | At least 32 characters, random; a live site refuses an example, test, repeated or library fallback value | The hosting's settings only | 1 year, and at once on suspicion | Operator procedure below; the length and example checks by `app/server/readiness.ts`, `unsafeSecret` |
| The previous secret, `BETTER_AUTH_SECRET_PREVIOUS` | Symmetric key-derivation key, recipient use only | As above | The hosting's settings, only while a change is under way | Until `npm run secret:reencrypt` reports nothing left under it; at most 7 days | Operator procedure; `npm run doctor` reminds while it is set |
| Personal profile fields, `v2/profile-field` | Symmetric data-encryption key, derived | AES-256-GCM, 96-bit random nonce, key from HKDF-SHA-256 | Derived in memory from the site's secret, never stored | 1 year, with the site's secret | `encryptText`, `readStored` |
| The AI provider's key, `v2/ai-key` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| The learning record forwarding secret, `v2/xapi-forwarding` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Authenticator app keys, `v2/sign-in-check` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Feedback status checks, `v2/feedback-check` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Stripe key and webhook secret, `v2/payments` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Organisation sign-in client secrets, `v2/sso` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Webhook signing secrets, `v2/webhooks` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Hosting account keys (Hosting costs), `v2/hosting` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| The reason noted for an exam adjustment, `v2/exam-adjustment-note` | Symmetric data-encryption key, derived | AES-256-GCM, as above | Derived in memory | 1 year, with the site's secret | As above |
| Words searched for in a page's address, `v2/search-address` | Symmetric data-encryption key, derived | AES-256-GCM, as above; bound to one sign-in and never stored | Derived in memory | 1 year, with the site's secret; each sealed search lasts as long as the sign-in | `sealSearch`, `openSearch` |
| People's names, addresses and results, and their copies in other records, `v2/personal-data` | Symmetric data-encryption key, derived | AES-256-GCM, 96-bit random nonce, key from HKDF-SHA-256 | Derived in memory from the site's secret, never stored | 1 year, with the site's secret | `sealPersonal`, `sealPersonalJson`, `openPersonal`; the database layer (`app/server/db.ts`) |
| Search index of people, and the hashes emails, purchases and other systems' references are found by, `v2/person-search` | Symmetric authentication key, derived | HMAC-SHA-256, key from HKDF-SHA-256 under its own label | Derived in memory from the site's secret, never stored | 1 year, with the site's secret; the index is made again when it changes | `searchHash`, `searchHashes`; `reindexPeople` in `app/server/reencrypt.server.ts` |
| Key id of a secret | Not a key: a public fingerprint | 48 bits from HKDF-SHA-256 under its own label | Written in front of each stored value | Changes with the secret | `keyIdFor` |
| Session cookie signature | Symmetric authentication key | HMAC with the site's secret, by the sign-in library | Derived from the site's secret | 1 year, with the site's secret; changing it signs everyone out | The sign-in library (`app/server/auth.ts`) |
| Content address links | Symmetric authentication key | HMAC-SHA-256 with the site's secret and its own label; each link lasts 24 hours | Derived from the site's secret | 1 year, with the site's secret; each link 24 hours | `app/server/content.server.ts`, `packageToken` |
| Claude connection token signing key | Private signature key | EdDSA (Ed25519), the sign-in library's default | The `jwks` table, the private key encrypted by the sign-in library with the site's secret | 2 years: each key is made with an end date two years on, and once it has passed the sign-in library makes the next and keeps the old one 30 days only to check tokens it signed; keys made before end dates were kept are given one by the hourly jobs (`app/server/signing-keys.server.ts`, test LD16) | Re-encrypted with the secret by `app/server/reencrypt.server.ts`; replaced every two years |
| Webhook signing secret itself | Symmetric authentication key | HMAC-SHA-256 (Standard Webhooks), 32 random bytes | `site_secrets`, encrypted under `v2/webhooks` | 2 years, and at once on suspicion; the old one keeps signing beside the new one for 24 hours | Administrators, on the webhook's page; the overlap by `app/integrations/webhooks/secrets.server.ts` |
| Authenticator app key of a person | Symmetric authentication key | TOTP, 160 random bits | `sign_in_checks`, encrypted under `v2/sign-in-check` | While the person keeps the check set up; replaced when it is reset | `app/server/totp.ts`, `app/server/sign-in-check.server.ts` |
| Backup codes | Not stored as keys: one-way hashes | SHA-256 of each code | `sign_in_checks` | Each used once; 10 at set-up | `app/server/sign-in-check.server.ts` |
| Sign-in links | Authentication secret | Random token, stored as a hash by the sign-in library | `verification` | 10 minutes by default, or 5; single use | `app/server/auth.ts` |
| API connection keys | Symmetric authentication key | 32 random bytes, kept only as SHA-256 | `integration_connections` | An end date the administrator chooses, required and at most 2 years ahead (a year ahead is offered); keys made before it was required are given one two years after they were made (test LD17) | `app/integrations/connections/store.server.ts` |
| xAPI client secrets | Symmetric authentication key | 24 random bytes, kept only as SHA-256 | `xapi_connections` | An end date the administrator chooses, required and at most 2 years ahead (a year ahead is offered), after which the record store refuses it; ended sooner by revoking; secrets made before it was required are given one two years after they were made (test LD18) | `app/server/xapi/admin.server.ts` |
| xAPI and cmi5 launch tokens | Symmetric authentication key | Random, kept only as a hash | `xapi_sessions` | One launch | `app/server/xapi/launch.server.ts` |
| Service keys an administrator enters (AI provider, Stripe, organisation sign-in client secrets, learning record forwarding) | Symmetric authentication keys of the outside service | Set by each provider | `site_secrets` or their own table, encrypted under their purpose; only the last four characters shown | The provider's own rule, and at most 1 year by this policy | Administrators |
| SMTP password, `SMTP_PASSWORD` | Symmetric authentication key of the service | Set by the email service | The hosting's settings | 1 year | Operator |
| S3 keys, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` | Symmetric authentication key of the service | Set by the storage service | The hosting's settings | 1 year | Operator |
| Database password, inside `DATABASE_URL` | Symmetric authentication key of the service | Random, made by `npm run db:account` | The hosting's settings | 120 days: each login's password has an end date, changed with `npm run db:account -- rotate` | `server/database-account.ts`; `npm run doctor` warns 30 days before |
| A self-hosted site's TLS private key, `TLS_KEY_FILE` (with its certificate, `TLS_CERT_FILE`) | Private key-transport and authentication key | As issued with the site's certificate (RSA or ECDSA) | A file on the server, readable by the site only | The certificate's own life, at most 1 year by this policy | A live Node.js site refuses to start without it and reads it again every minute (`server/hardening.ts`); `npm run tls:check` |
| API access tokens | Symmetric authentication key, derived | HMAC-SHA-256 under its own HKDF label from the site's secret; each token lasts 15 minutes | Derived in memory, never stored | 1 year, with the site's secret; each token 15 minutes | `app/integrations/connections/tokens.server.ts` |
| Form stamps | Symmetric authentication key, derived | HMAC-SHA-256 keyed with `form-timing:` and the site's secret; a stamp is the time a page was drawn with the first 16 bytes of its HMAC, and is refused after 24 hours | Derived in memory, never stored | 1 year, with the site's secret; each stamp 24 hours | `app/server/form-timing.ts` |
| Release check key, `RELEASE_CHECK_KEY` on a site and `KANATI_RELEASE_CHECK_KEY` (or the file `~/.config/kanati/release-check-key`) on the releasing computer; GitHub's `test-site` and `release` environments hold a copy as `RELEASE_CHECK_KEY` | Symmetric authentication key | 256 random bits made by the release script; `/health` shows the first 16 bytes of HMAC-SHA-256 of `kanati-release:<version>` with it | The hosting's settings, set by a release; on the releasing computer, a file readable by its owner only, outside the repository | 2 years, and at once on suspicion: the releasing computer's key is replaced, and every release sets the key afresh on the site it deploys to. Not replaced on a schedule by the code: an open point | the release script, `app/server/app-version.ts` |
| The maker's test site keys on GitHub: its Cloudflare key `CLOUDFLARE_API_TOKEN` and database address `TEST_SITE_DATABASE_URL` | Symmetric authentication keys of the services | Set by each service; the Cloudflare key opens the test site's Worker alone | GitHub's `test-site` environment, given only to a run of main and never shown again | 1 year | The maker |
| The maker's release keys on GitHub: the Cloudflare key `CLOUDFLARE_API_TOKEN`, the database addresses `DEMO_SITE_DATABASE_URL` and `LIVE_DATABASE_URL`, and the public code's `PUBLIC_CODE_TOKEN` | Symmetric authentication keys of the services | Set by each service; the Cloudflare key opens the demo, the live site, the website and the installer's store, and reads how the databases are connected; it can't set a web address; the public code's key opens that one repository | GitHub's `release` environment, given only to a run of main that the owner has approved, one step at a time, and never shown again | 1 year | The maker |
| The key that opens copies of the databases made by a release, and its certificate `BACKUP_CERTIFICATE` | Private key-transport key, with its public certificate | RSA-3072; each copy has its own AES-256 key, wrapped with the certificate | The private key on the maker's computer only; the certificate, which only locks, is a setting on GitHub | 3 years, and kept for as long as a copy locked with it | The maker; the release script |
| Virus scanning service key, `FILE_SCAN_KEY` | Symmetric authentication key of the service | Set by Cloudmersive | The hosting's settings | The provider's own rule, and at most 1 year by this policy | Operator |
| Release and add-on list signing key, `RELEASE_SIGNING_KEY_FILE` | Private signature key | Ed25519 | The maker's computer and, as `RELEASE_SIGNING_KEY`, GitHub's `release` environment; never in a repository | 3 years | The maker; sites hold only the public key (`app/config/releases.ts`, `RELEASE_PUBLIC_KEY`) |
| Release list public key, and `ADDON_LIST_KEY` for a test list | Public signature-verification key | Ed25519 | In the code, or the hosting's settings for a test list | As long as the private key it matches | `app/server/addon-list.ts` |
| Test add-on list signing key, `ADDON_TEST_KEY_FILE` | Private signature key, for tests only | Ed25519 | The maker's computer | 3 years | The maker |
| Installer and tool tokens: `PLANETSCALE_SERVICE_TOKEN`, `PLANETSCALE_SERVICE_TOKEN_ID`, `ELEVENLABS_API_KEY` | Symmetric authentication keys of the service | Set by each service | The person's own computer, in a git-ignored file | 1 year, and removed when the work is done | The person running the tool |

## Making keys

- Every key and secret the site makes comes from the Web Crypto random generator (`crypto.getRandomValues`), the same on Cloudflare and Node.js. Nothing is made from a password, a time or a counter.
- The site's secret is made by the operator or the installer, at least 32 characters with at least 10 different characters; `npm run install:site` makes it from 48 random bytes of Node.js's own generator (`scripts/install-site.ts`).
- Encryption keys are never stored: each is derived when needed from the site's secret with HKDF-SHA-256, salt `os-lms` and its own label, so a value kept for one purpose cannot be read as another.
- Secrets the site makes for others (webhook signing secrets, API connection keys, xAPI client secrets, backup codes) are shown once, at the moment they are made, and never again.

## Keeping keys

- The site's secret and the service credentials are kept only in the hosting's settings (environment variables, or Cloudflare secrets), never in the database's settings, the configuration model, Change history, undo, exports, logs or any repository. Every commit is scanned for keys and tokens (`scripts/check-secrets.sh`).
- Keys entered on the site's pages are stored encrypted under their own purpose and shown only by their last four characters.
- Keys used only to check something (API keys, xAPI secrets, backup codes, sign-in links, launch tokens) are kept only as one-way hashes.
- Encrypted values carry the key id of the secret that wrote them, so the site can tell which secret to read them with.
- What the site prints about keys, in its log and its commands, is the purpose and a reason, never a key or a value (`decryptText`, `scripts/reencrypt-secrets.ts`).

## Changing keys

- The site's secret, every year: the operator keeps the old value as `BETTER_AUTH_SECRET_PREVIOUS`, sets the new one, runs `npm run secret:reencrypt` until it reports everything is under the current secret, then removes the previous one (`docs/install.md`, Changing the site's secret). Everyone signs in again. A year after a secret came into use, the dashboard reminds the people who manage the site's settings, with the guide to changing it (ADM-SEC-EX-02); the site keeps only a keyed fingerprint of the secret and the day it first saw it (`app/server/secret-age.server.ts`, test LD19).
- Webhook signing secrets: an administrator presses **Replace the secret** on the webhook's page; the new one is shown once and the old one keeps signing beside it for 24 hours.
- Service keys entered on the site: an administrator enters the new key; the old one is overwritten.
- API connection keys and xAPI secrets: an administrator makes a new connection or key and revokes the old one.
- The release signing key: the maker makes a new key pair, releases a version carrying the new public key, and signs with the new key once sites run that version.

## When a key may be known to someone else

The response to a key compromise, as SP 800-57 section 5.5 asks for:

1. Treat the key as compromised from the earliest time it could have been seen.
2. Replace it at once, by the procedure above, without waiting for its cryptoperiod. For the site's secret, also press **Sign everyone out (except you)** on **Sign-in and sessions** and ask people who use Claude to connect again.
3. Revoke what the key gave: end API connections and xAPI clients that used it; replace the service's own key at the service.
4. Read the audit log for what was done with it, and tell the organisation's data protection officer where personal data may have been reached.

## Ending a key

- A key is ended by removing it from where it is kept: the previous secret from the hosting's settings once nothing is left under it; a revoked connection's hash marked revoked and refused at once; a webhook's secret deleted with the webhook; a person's authenticator app key and backup codes deleted when the check is reset or the person is deleted.
- A signing key of Claude's connection that neither secret can read is retired by the re-encrypt script, and the sign-in library makes a new one.
- Values that only an ended secret could read can no longer be read; the site reports them and they are entered again.
- Copies of keys outside the site, such as database backups holding encrypted values, keep them until those copies expire; they are useless without the secret that wrote them.
