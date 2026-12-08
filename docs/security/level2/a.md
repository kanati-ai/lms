# ASVS 4.0.3 level 2: sign-in and sessions

The proof that the product meets each requirement below, except 3.3.2, which is met for staff and not met for learners, by decision; its row gives the reason. Each row's proof is the code it describes, confirmed in the Level 2 work by tests that tried what the requirement forbids and were refused (described in `docs/testing/level2-a.md`, their results in the last column); where a row names a Unit Test, that test proves it on every version.

"Before" is the same test file run against the product as it stood on 27 November 2026, before this work began; "after" is the same file against this version, the same day. Times are left out of the output.

| ASVS | Requirement in plain words | How the product meets it | Proof | Evidence |
| --- | --- | --- | --- | --- |
| 4.3.1 | Administration needs multi-factor authentication. | Every user type with administration rights, group managers and the organisation's own types given any right, always passes a second factor after the emailed link, whatever is switched in Settings, or, signing in through the organisation's single sign-on, when the connection trusts the organisation's own check and that sign-in's answer shows one was taken (CL18, CL57): `hasAdminRights` and `checkNeeded` in `app/server/sign-in-check.server.ts`, used by `currentSession` in `app/server/session.server.ts`. Their switches on Sign-in and sessions show on and are fixed (`app/routes/admin/sign-in.tsx`). The visitor demo, whose made-up people enter with no credential and can change nothing, is the one exception. | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rule A7 (`docs/testing/rules.json`). | Before: LA1 `expected { role: 'admin', check: 'passed' } to deeply equal { role: 'admin', check: 'set-up' }`; LA2 `expected 'passed' to be 'set-up'`. After: both pass. |
| 2.2.2 | A weak method such as email is used only with stronger methods offered, or with measures that limit the risk. | The emailed link stays the first way in, with these measures: it works once and for 10 minutes at most (`SIGN_IN_LINK_MINUTES`, `app/server/auth.ts`; `MOST` in `app/config/model.ts`), only a hash of it is kept, requests are limited per address, administration always needs a second factor (4.3.1), every sign-in from a new browser is notified (2.2.3), and passkeys are offered to everyone as a stronger way in (2.3.2). | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rules A1, A7 (`docs/testing/rules.json`). | Before: LA1, LA3, LA8, LA9 fail (see their rows). After: all pass. LA4 and LA17 passed before as well: the sign-in library already refused expired links and used each link once. |
| 2.7.2 | Out-of-band codes and links expire after 10 minutes. | Links last at most 10 minutes; a site may choose 5. Saving more is refused, and a time saved before this rule is brought down to 10 when read (`upgradeStored`, `app/config/model.ts`; `loadSettings`, `app/config/store.server.ts`). The emailed link that confirms identity (4.3.3) also lasts 10 minutes (`emailConfirmLink`, `app/server/fresh-proof.server.ts`). | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rules A1, A12, K1 (`docs/testing/rules.json`). | Before: LA3 `expected 899.998688 to be less than or equal to 600` (first run), and `expected true to be false` (saving 15 minutes was accepted). After: passes. |
| 2.2.3 | People are told when how they sign in changes, including a sign-in from somewhere new. | Security notices with fixed wording that can't be switched off (`securityNotices`, `app/config/notifications.ts`), queued by `tellPerson` (`app/server/sign-in-check.server.ts`): authenticator app set up or reset, backup code used, used code tried again, passkey added or removed, and a sign-in from a browser not used before (`checkDevice`, `app/server/auth.ts`, with a `__Host-` device cookie kept only as a hash in `known_devices`). The existing notice on an email address change goes to the old address. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA5, LA6, LA7, LA8, LA11, LA14, LA23. | Before: LA5 `expected [] to include 'checkSetUp'`; LA6 `expected [] to include 'checkReset'`; LA7 `expected [] to include 'backupCodeUsed'`; LA8 `expected [] to deeply equal [ 'newDevice', 'newDevice' ]`. After: all pass. |
| 2.5.5 | People are told when a way they sign in is changed or replaced. | As 2.2.3: set-up and reset of the authenticator app, a backup code used, a passkey added or removed. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA5, LA6, LA7, LA11, LA23. | As 2.2.3; LA11 before: `Cannot read properties of undefined (reading 'challenge')` (no passkeys). After: all pass. |
| 2.3.2 | People can use their own security devices, such as security keys. | Passkeys and security keys for everyone, built with Web Crypto: `readRegistration` and `checkAssertion` in `app/server/webauthn.ts` check the challenge, the site's address and name, user presence and verification, the signature and the counter; `app/server/passkeys.server.ts` keeps only the public key and takes each challenge once. A key signs in on its own (`app/routes/sign-in-passkey.ts`) and passes the second factor, at sign-in or on the MFA page (`app/routes/sign-in-check.tsx`). Added and removed in Account settings. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA9, LA10, LA11 with a software authenticator built from the standard (`tests/fixtures/software-authenticator.ts`); LA23, LA24, LA25, LA27 with the browser's own authenticator. | Before: LA9, LA10, LA11 `Cannot read properties of undefined (reading 'challenge')`: no passkey could be offered. After: all pass. |
| 2.6.2 | Backup codes have 112 bits of randomness, or are each kept with their own random salt and an approved one-way hash. | Ten codes of 16 characters from 31 (about 79 bits), each kept as PBKDF2-SHA-256 with 100,000 rounds and its own 16-byte salt (`newBackupCodes`, `keepBackup`, `app/server/sign-in-check.server.ts`). | Confirmed in the Level 2 work, 27 and 28 November 2026: LA12, LA13. | Before: LA12 `expected 'C3UUJKZ2' to match /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{16…/`; LA13 `Target cannot be null or undefined` (old codes not replaced). After: both pass. |
| 2.6.3 | Backup codes resist being worked out from a stolen copy of the database. | As 2.6.2: 79 bits behind a salted slow hash, with nothing predictable in them (rejection sampling from the system's random source). Codes kept the older way are replaced at the person's next sign-in and the new ones shown once. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA12, LA13. | As 2.6.2. |
| 2.8.5 | A code used again is recorded and refused, and the person told. | The code's time step is taken in one database step; a right code whose step was already used is refused, counted as a wrong code, recorded as "sign-in-check.code-reused" in the audit log, and a notice sent (`checkCode`, `app/server/sign-in-check.server.ts`). | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rules A8, A10 (`docs/testing/rules.json`). | Before: LA14 `expected [] to have a length of 1 but got +0` (nothing recorded). After: passes. |
| 3.3.1 | Signing out and expiry end the session, so going back does not resume it. | Signing out deletes the session. A session past the site's limits is ended before any request reaches the sign-in library's own addresses (`siteLimitsFirst`, `app/routes/api.auth.ts`), and the library's own record of the session ends with the person's limit when it is made (`databaseHooks.session.create.before`, `app/server/auth.ts`). | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: LA18 `expected { session: { …(9) }, user: { …(11) } } to be null`: the library still gave out a session the site had ended. After: passes. |
| 3.3.2 | People sign in again after 12 hours, or after 30 minutes without activity. | Met for staff; not met for learners, by decision. Staff (administration rights and group managers) sign in again after at most 12 hours, or 30 minutes idle; settings can only shorten these (`MOST`, `app/config/model.ts`; `currentSession`, `app/server/session.server.ts`). A test site's hosting can set `KANATI_TEST_SIGN_INS=on` to keep staff signed in for 7 days while it is reviewed; it is never set on a live site. Learners sign in again after at most 30 days, as decided on 27 November 2026 and confirmed on 28 November 2026, with the risk accepted for this reason: a learner's account sees and changes only that person's own learning and records, not other people's data or the site, and an administrator can also sign learners out after 15 minutes or more idle. | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rules A5, A6 (`docs/testing/rules.json`). | Before: LA19 `expected null to be 'expired'` (a staff session 12 hours old carried on). After: passes. |
| 3.3.4 | People see their sessions and can sign out of any or all, after confirming who they are. | Account settings lists where they are signed in. Signing out one or all other devices asks for fresh proof from the last 10 minutes first (`requireFreshProof`, `app/server/fresh-proof.server.ts`; `app/routes/account/settings.tsx`), on the Confirm it's you page (`app/routes/account/confirm.tsx`): a passkey, a code from the app, or for someone with neither, an emailed link that works once, for 10 minutes, only in the same browser. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA20, LA25, LA26; AD6, N6. | Before: LA20 `expected 200 to be 302`: other devices were signed out with no check. After: all pass. |
| 3.4.4 | Session cookies use the "__Host-" prefix. | On https every cookie of the sign-in library, and the site's device cookie, is named `__Host-…`, Secure, Path=/ and with no Domain (`advanced` in `createAuth`, `app/server/auth.ts`; `deviceCookieName`). | Confirmed in the Level 2 work, 27 and 28 November 2026: LA22. | Before: LA22 `expected '__Secure-better-auth.session_token=…' to match /^__Host-/`. After: passes. |
| 4.3.3 | Extra checks before the riskiest administrative actions. | Giving or changing someone's user type (`app/routes/admin/person.tsx`, `app/routes/admin/people.tsx`), changing what user types may do (`app/routes/admin/people-settings.tsx`), resetting someone's MFA, deleting a person, signing everyone out and saving Sign-in and sessions (`app/routes/admin/sign-in.tsx`), and, added after the Level 2 audit, making or replacing an API connection key, saving webhooks or replacing a webhook's secret, saving an organisation sign-in connection (which includes trusting its own second check) and setting an AI key, each ask for fresh proof from the last 10 minutes, as in 3.3.4. These are on top of the existing separation of duties: changes Claude prepares wait for a person, and a course is published only after its approver signs it off. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA21; security testing summary of 19 November 2026, tests 59 to 70. | Before: LA21 `{ what: "user type", status: 200 }` where `{ status: 302, to: "/account/confirm" }` was expected: the change went through. After: passes. |
| 11.1.6 | No race conditions in sensitive operations. | An app code, a backup code and the app's set-up are each taken in one conditional database update, so two at the same moment pass only one sign-in (`checkCode`, `confirmSetUp`); a passkey's challenge is deleted as it is used, and its counter moved on only if unchanged (`takeChallenge`, `checkPasskey`); a sign-in link is consumed once by the sign-in library. | Confirmed in the Level 2 work, 27 and 28 November 2026: LA15, LA16, LA17; CK1 to CK15 and CM1 to CM31 for the other operations. | Before: LA15 `expected [ { ok: true }, { ok: true } ] to have a length of 1 but got 2` (one code passed two sign-ins), and on a second run `[ { ok: true, backupLeft: 9 }, …(1) ]` (one backup code, two sign-ins); LA16 `expected [ { ok: true, …(1) }, …(1) ] to have a length of 1 but got 2`. After: all pass. LA17 passed before as well. |

## Output

Before, the final test file against the product as it stood before this work, 27 November 2026:

```
     × LA1 every user type with administration rights is asked for MFA, even with it switched off for them
     × LA2 a custom user type given any administration right is asked for MFA too
     × LA3 a sign-in link lasts at most 10 minutes, whatever is saved, and an older saved time is brought down
     ✓ LA4 a link followed after its 10 minutes is refused
     × LA5 setting up the authenticator app sends the person a security notice
     × LA6 an administrator resetting someone's MFA sends that person a security notice
     × LA7 using a backup code sends the person a security notice
     × LA8 a sign-in from a new device sends a security notice; the same browser again does not
     × LA9 anyone can add a passkey or security key, then sign in with it alone, passing MFA
     × LA10 a passkey answer is refused when forged, replayed, for another site, without user verification, or from a copied key
     × LA11 a passkey passes the second check in place of a code, and adding or removing one sends a notice
     × LA12 backup codes are long, and each is kept with its own random salt and a slow one-way hash
     × LA13 backup codes kept the old way are replaced with new ones at the next sign-in
     × LA14 a code used again is refused, recorded in the audit log, and the person is warned
     × LA15 the same code sent twice at once passes only one sign-in
     × LA16 setting up the app twice at once confirms it once, with one set of backup codes
     ✓ LA17 a sign-in link followed twice at once signs in once
     × LA18 a session past its limits is ended at the sign-in library's own addresses too
     × LA19 staff sign in again after 12 hours or 30 minutes idle, learners after 30 days, and settings cannot allow longer
     × LA20 signing out other devices asks the person to confirm who they are first
     × LA21 the riskiest administrative actions ask for fresh proof of identity
     × LA22 on an https site the session cookie carries the __Host- prefix: secure, the whole site, no domain
      Tests  20 failed | 2 passed (22)
```

After, this version, 27 November 2026:

```
     ✓ LA1 every user type with administration rights is asked for MFA, even with it switched off for them
     ✓ LA2 a custom user type given any administration right is asked for MFA too
     ✓ LA3 a sign-in link lasts at most 10 minutes, whatever is saved, and an older saved time is brought down
     ✓ LA4 a link followed after its 10 minutes is refused
     ✓ LA5 setting up the authenticator app sends the person a security notice
     ✓ LA6 an administrator resetting someone's MFA sends that person a security notice
     ✓ LA7 using a backup code sends the person a security notice
     ✓ LA8 a sign-in from a new device sends a security notice; the same browser again does not
     ✓ LA9 anyone can add a passkey or security key, then sign in with it alone, passing MFA
     ✓ LA10 a passkey answer is refused when forged, replayed, for another site, without user verification, or from a copied key
     ✓ LA11 a passkey passes the second check in place of a code, and adding or removing one sends a notice
     ✓ LA12 backup codes are long, and each is kept with its own random salt and a slow one-way hash
     ✓ LA13 backup codes kept the old way are replaced with new ones at the next sign-in
     ✓ LA14 a code used again is refused, recorded in the audit log, and the person is warned
     ✓ LA15 the same code sent twice at once passes only one sign-in
     ✓ LA16 setting up the app twice at once confirms it once, with one set of backup codes
     ✓ LA17 a sign-in link followed twice at once signs in once
     ✓ LA18 a session past its limits is ended at the sign-in library's own addresses too
     ✓ LA19 staff sign in again after 12 hours or 30 minutes idle, learners after 30 days, and settings cannot allow longer
     ✓ LA20 signing out other devices asks the person to confirm who they are first
     ✓ LA21 the riskiest administrative actions ask for fresh proof of identity
     ✓ LA22 on an https site the session cookie carries the __Host- prefix: secure, the whole site, no domain
      Tests  22 passed (22)
```

In the browser, with the browser's own passkey authenticator (and the changed browser tests around them, 83 passed):

```
     ✓:51:1 › LA23 a passkey is added in Account settings, and the person is told
     ✓:76:1 › LA24 the passkey signs in from the sign-in page, without an emailed link
     ✓:89:1 › LA25 signing out other devices asks first to confirm it is them; the passkey confirms it
     ✓:123:1 › LA26 someone with no passkey or app confirms it is them with a link emailed to this browser
     ✓:169:1 › LA27 an administrator uses a passkey in place of the authenticator code
```

The whole unit and database suite with these changes: 1,891 passed, 7 skipped.

## Changelog lines

- Every user type with administration rights, including group managers and an organisation's own types given any right, now always has multi-factor authentication; its switch on Sign-in and sessions shows on and can't be turned off. The setting lists only the other user types also asked.
- Passkeys and security keys: anyone can add them in Account settings and sign in with one from the sign-in page without an emailed link. One also passes multi-factor authentication in place of a code.
- Sign-in links last 10 minutes at most (5 or 10). Staff sign in again after at most 12 hours, or 30 minutes without activity; learners after at most 30 days. Saved times beyond these are brought within them.
- People are emailed a security notice when their authenticator app is set up or reset, a backup code is used, a used code is tried again, a passkey is added or removed, and when they sign in from a browser they have not used before.
- Backup codes are now 16 characters, each kept with its own salt and a slow hash. Codes made before are replaced, and shown once, at the person's next sign-in.
- A code, backup code or app set-up sent twice at the same moment passes only one sign-in; a code used again is recorded in the audit log.
- Confirm it's you: signing out other devices, adding or removing a passkey, and in administration changing user types, resetting MFA, deleting a person, signing everyone out and saving Sign-in and sessions ask for fresh proof from the last 10 minutes.
- Sessions past the site's limits now end at the sign-in library's own addresses too.
- On https sites the sign-in cookies are named with the `__Host-` prefix. Everyone is signed out once when a site moves to this version.
- For the integrator: add the LA section (`docs/testing/level2-a.md`) to the test plan, then add `- { tests: LA, published: [github] }` to the contributors' pages in `docs/map/sign-in-check.yaml` (the documentation check refuses a test section the test plan does not have).
