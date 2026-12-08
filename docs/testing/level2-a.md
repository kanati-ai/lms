# Level 2: sign-in and sessions (section LA)

> These tests were run for the Level 2 work of 27 and 28 November 2026; their results are in the security record (`docs/security/level2/`). Where a requirement is also proved on every version, its row there names the Unit Test that does it.

Tests for ASVS 4.0.3 level 2 in sign-in and sessions: multi-factor authentication for administration, passkeys and security keys, sign-in link and session lifetimes, notices when sign-in details change, backup codes, codes taken once, fresh proof before the riskiest actions and cookie names. Each test tries what the requirement forbids. LA1 to LA22 are in and sign in through the emailed link the sign-in library sends; LA23 to LA27 are in with passkeys made by the browser's own authenticator. The proof for each requirement is in `docs/security/level2/a.md`.

The browser tests were retired on 6 December 2026. The entries below whose method is Browser stay as the record of what the product is meant to do and are no longer run; a file named under `tests-e2e/` is where the test was.

| ID | Function | Test | Method | Pass when |
| --- | --- | --- | --- | --- |
| LA1 | MFA for every user type with administration rights | With MFA switched off for every user type, each built-in user type signs in by link | Database | Administrator, content manager, reviewer, reporter and group manager are each held at the MFA page; a learner is not; an administration page sends a held administrator to the MFA page |
| LA2 | MFA for the organisation's own user types with rights | A custom user type with one permission, MFA switched off | Database | Its people are held at the MFA page |
| LA3 | Sign-in links last 10 minutes at most | A link is asked for; 15 minutes is saved; 60 minutes is stored as an older site would have it | Database | The link expires within 10 minutes; saving 15 is refused; the stored 60 is read as 10 or less |
| LA4 | An expired link is refused | A link followed after its 10 minutes | Database | No session is made |
| LA5 | Notice when MFA is set up | A person sets up their authenticator app | Database | A security notice is queued for them |
| LA6 | Notice when MFA is reset | An administrator resets someone's MFA from their page | Database | Their set-up is gone and a security notice is queued for them |
| LA7 | Notice when a backup code is used | A person signs in with a backup code | Database | A security notice is queued for them |
| LA8 | Notice of a sign-in from a new device | First sign-in; again in the same browser; then from two other browsers, one of the same make | Database | Nothing for the first sign-in or the same browser; one notice for each other browser |
| LA9 | Passkeys and security keys | A software authenticator registers a key in Account settings, then signs in with it alone | Database | The key is kept by name; the sign-in makes a session that has passed MFA |
| LA10 | A passkey's answer is checked | Answers with a forged signature, for another site's name, without user verification or presence, with a counter going back, a challenge used twice, and made on another site's page | Database | Each is refused; a right answer works |
| LA11 | A passkey passes MFA, with notices | An administrator with an app adds a key, signs in by link, uses the key at the MFA page, then removes it | Database | MFA is passed by the key; a notice is queued when it is added and when it is removed |
| LA12 | Backup codes are long, salted and slowly hashed | An app is set up | Database | Ten codes of 16 characters; none kept as a plain hash; each kept as PBKDF2-SHA-256 of at least 100,000 rounds with a salt of at least 16 bytes, all salts different |
| LA13 | Older backup codes are replaced | Codes kept the older way, then a sign-in with the app | Database | Ten new codes are given, and every kept code is in the new form |
| LA14 | A reused code is recorded and the person told | The same app code used in two sign-ins | Database | The second is refused, recorded in the audit log, and a notice queued |
| LA15 | A code taken once, even at the same moment | The same app code, then the same backup code, each sent to two sign-ins at once | Database | One sign-in passes each time |
| LA16 | The app set up once, even at the same moment | Two set-up confirmations at once | Database | One succeeds |
| LA17 | A sign-in link used once, even at the same moment | The same link followed three times at once | Database | One session is made |
| LA18 | Expiry ends the session at the sign-in library's addresses | A learner's session older than 30 days, at the library's get-session address | Database | The library answers no session, and the session is deleted |
| LA19 | Staff 12 hours or 30 minutes idle; learners 30 days | Sessions aged past each limit; settings saved beyond them | Database | Each session ends; each setting beyond its limit is refused; a new staff session's own end is at most 12 hours away |
| LA20 | Confirm before signing out other devices | Signing out one or all other devices after the sign-in stopped being fresh; then confirming by an emailed link; then the link in another browser | Database | Both are sent to Confirm it's you and nothing is signed out; after the link it works; the link proves nothing elsewhere |
| LA21 | Fresh proof before the riskiest administrative actions | Changing a user type, resetting MFA, deleting a person, signing everyone out, saving sign-in settings, making or replacing an API key, saving webhooks, saving an organisation sign-in connection and setting an AI key, without fresh proof; then with a code from the app | Database | Each is sent to Confirm it's you and nothing changes; after the code the change is made |
| LA22 | __Host- cookies | Signing in on an https site | Database | Every cookie set starts __Host-, is Secure, has Path=/ and no Domain |
| LA23 | Adding a passkey in a browser | A learner adds a passkey with the browser's authenticator | Browser | It is listed and kept; the person is emailed a notice; the page meets WCAG 2.2 AA |
| LA24 | Signing in with a passkey in a browser | Signed out, Sign in with a passkey on the sign-in page | Browser | Home opens with no emailed link; the page meets WCAG 2.2 AA and fits a phone |
| LA25 | Confirm it's you, with a passkey | Signing out all other devices after the sign-in stopped being fresh | Browser | Confirm it's you opens (WCAG 2.2 AA, fits a phone); the passkey confirms; the devices are then signed out |
| LA26 | Confirm it's you, by an emailed link | A learner with no passkey or app; the link opened in another browser | Browser | The link is emailed; in another browser it is refused |
| LA27 | A passkey in place of the MFA code | An administrator adds a passkey, then signs in by link | Browser | The MFA page offers the passkey, which passes it |
