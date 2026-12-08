# Level 2 proof: personal data (stream B)

OWASP ASVS 4.0.3, Level 2. One row per requirement. Each row's proof is the code it describes, confirmed in the Level 2 work of 27 and 28 November 2026. Each test was written first and run against the version before the change (the product as it stood on 27 November 2026), where it failed for the reason shown, then against the changed version, where it passed. The tests are listed in `docs/testing/level2-b.md`; where a row names a Unit Test, that test proves it on every version.

| ASVS | Requirement in plain words | How the product meets it | Proof | Evidence |
| --- | --- | --- | --- | --- |
| 6.1.1 | Regulated personal data is encrypted where it is stored. | People's names and email addresses, and their results, are stored encrypted with AES-GCM under the purpose `personal-data`, a key derived from the site's secret (`sealPersonal`, `sealPersonalJson` in `app/server/crypto.server.ts`). Names and addresses are sealed by every step that stores them (`sealedPerson` in `app/server/people-store.server.ts`, and `sealingAdapter` for the sign-in library). Results (exam answers, marks, scores, highest scores, percentages and passes, result changes, answers to questions with their marks, what SCORM courses saved and their scores, learning record results, and the name printed on certificates) are in columns declared sealed (`app/db/sealed.ts`), encrypted by the database layer before any query is sent (`sealParams` in `app/server/db.ts`). The database layer opens every sealed value a query returns (`openResult`). An account is found by a keyed hash of its address (`user.email_hash`, HMAC-SHA-256 under the separate purpose `person-search`; `emailIs`, `emailIn`), and people are searched by keyed hashes of the words of their name, their address and its domain (`person_search`, `peopleMatching`); lists are put in name order, and totals, averages and pass rates worked out, in the server. Rows stored before are encrypted by the hourly jobs (`encryptPlainPeople`, `encryptPlainResults`, from `pruneActivity`); changing the site's secret re-encrypts everything and makes the search index again (`ENCRYPTED_PLACES` and `reindexPeople` in `app/server/reencrypt.server.ts`). Already encrypted before: profile fields marked personal, exam adjustment notes (6.1.2), authenticator keys and the site's other secrets. Copies of names and addresses kept by other records (the audit log, the email log, help, reviews, notes, the change history, purchases, other systems' references and answers, webhook messages, sign-in link records) are stored encrypted too: text columns declared `sealedText`, JSON records `sealedLeaves`, which keeps the ids records are found by readable (`app/db/sealed.ts`; the places in `COPY_PLACES`, `app/server/copy-places.ts`). Emails, purchases and references are found by keyed hashes beside them (`to_hash`, `buyer_hash`, `ref_hash`); erasure reads each such table opened (`scrubTable` in `app/server/personal-data.server.ts`); copies stored before are encrypted by the hourly jobs (`encryptPlainCopies`) and re-encrypted with the secret. Not encrypted: see "6.1.1: what is not encrypted". | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rule I1 (`docs/testing/rules.json`). | See "Evidence" below |
| 6.1.2 | Regulated health data is encrypted where it is stored. | The reason noted for an exam adjustment is the one place the product itself asks for words that can be about health. It is encrypted with AES-GCM under its own key derived from the site's secret (`app/server/adjustment-notes.server.ts`, `sealNote`; purpose `exam-adjustment-note` in `app/server/crypto.server.ts`) whenever it is written (`grantAdjustment` in `app/server/exams.server.ts`; the site's own notes in `reviewFlag` and `extraAttempt`), and the audit entry records that a reason was given, not the reason. Notes stored before this are encrypted by the hourly jobs (`encryptPlainNotes`, called from `pruneActivity` on both hosts). Notes are decrypted only for course builders (`listAdjustments`) and the person's own data export (`heldAbout`); erasure takes a deleted person's name out of encrypted notes (`scrubSealedNotes`); changing the site's secret re-encrypts them (`ENCRYPTED_PLACES` in `app/server/reencrypt.server.ts`). Profile fields an organisation adds for health data can be marked personal and are encrypted the same way (already so). | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rule I12 (`docs/testing/rules.json`). | See "Evidence" below |
| 8.2.2 | The browser's own storage holds no sensitive data. | The only personal data the site kept in the browser was the list of pages a tab visited, for Back: page names (a person's name) and addresses (a search for them). It was first kept encrypted for the one sign-in; since 30 November 2026 Back leads to the page's parent (`parentOf` in `app/lib/trail.ts`), so no list of pages visited is kept at all and its key is gone. The tab's session storage holds only where the main pane was scrolled to on each visit (by the visit's key and the page's address, no names). The device's own storage holds display choices only; the site sets no cookie a page can read. | Confirmed in the Level 2 work, 27 and 28 November 2026. | See "Evidence" below |
| 8.2.3 | What a signed-in session left in the browser is cleared when the session ends. | Signing out (account page, consent and welcome screens, the second sign-in check) sends `Clear-Site-Data: "cache"`, so the browser drops its copies of the site's pages (`SIGNED_OUT_CLEAR` in `app/server/session.server.ts`; `app/routes/account/profile.tsx`, `app/routes/sign-in-check.tsx`). The sign-in page, the only page shown signed out, clears the tab's session storage and everything but display choices in the device's storage (`forgetAll` in `app/lib/trail.ts`, called from `app/routes/home.tsx`), so a session that timed out or was ended elsewhere is cleared too. The Back list's key belongs to the ended session, so anything left could not be read by a later sign-in. | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rule I11 (`docs/testing/rules.json`). | See "Evidence" below |
| 8.3.3 | People are told clearly how their data is used before it is used, and agree where that is asked. | Until a privacy notice is published, people without administration permissions cannot use the site: the frame sends them to a page saying it is not open yet (`app/routes/app/layout.tsx`, `privacyPublished` in `app/server/policies.server.ts`; `app/routes/not-open.tsx`). People who can change settings are asked for one first on their dashboard (`attentionFor` in `app/server/dashboard.server.ts`). Terms and privacy offers the standard privacy notice (`app/config/standard-privacy.ts`), published as version 1 in one step (`adoptStandardPrivacy`) and edited as a new version like any other. Self sign-up makes no account while there is no notice (`selfSignUp` in `app/server/sign-in.server.ts`). Whether people confirm they have read a notice stays the organisation's choice: a first privacy notice can be published without asking (`publish`), and every acceptance is recorded with its version, as before. | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rules B45, I16 (`docs/testing/rules.json`). | See "Evidence" below |
| 8.3.5 | Access to sensitive personal data is recorded, without recording the data itself. | Every view and download of people's personal data is one audit entry, action `access.…`, naming what was opened (a list or report by name, a person by id, counts) and never the data (`recordAccess` in `app/server/access-log.server.ts`). Recorded: a person's record and each tab and exam attempt (administrators and group managers), the people list, reports, learning records, email log, progress resets, a course's exam adjustment notes, every file carrying people's data (people, groups, reports, a learning record as file or PDF, learning records, terms acceptances, email log, progress resets), and Claude's look-ups of people and course progress. Downloading everything held about a person and the purchases list were already recorded. Nothing is recorded on the visitor demo, which writes nothing as pages open. | Confirmed in the Level 2 work, 27 and 28 November 2026. | See "Evidence" below |
| 8.3.6 | Sensitive information in memory is overwritten as soon as it is no longer needed. | The bytes the site makes from its secret (`hkdfBase`), from a value it encrypts (`seal`) and from a value it decrypts (`open`), and from an authenticator key (`matchingStep`, `codeFor`, `newSecret`, `fromBase32` in `app/server/totp.ts`) are overwritten with zeros in `finally` blocks once used (`wipe` in `app/server/crypto.server.ts`). Derived keys are Web Crypto keys that cannot be exported, cached under the secret string itself rather than a new string built from it. What JavaScript cannot guarantee: text cannot be overwritten, so the site's secret as the host hands it over, decrypted values once turned into text (a note shown on a page, a key sent to a provider) and request bodies stay in memory until the runtime reuses it; the runtime may copy buffers while it moves them; and Web Crypto's own copies are managed by the runtime, not the site. | Confirmed in the Level 2 work, 27 and 28 November 2026. | See "Evidence" below |
| 3.1.1 (with 13.1.3, 8.1.3, 8.3.1) | No session tokens or other credentials, and no personal data, in web addresses. | The site's own session token is only ever in a cookie. A cmi5 course is launched with a one-time address it fetches its credential from once it has opened (`launch` and `fetchToken` in `app/server/xapi/launch.server.ts`), so no credential is in the address it opens at. The older xAPI launch, which puts the credential in that address, is refused unless an administrator switches it on under Package check rules (`olderXapiLaunch` in `app/config/package-checks.ts`, off by default; `app/routes/admin/package-rules.tsx`), where it is described as an exception to the standard; when on, the credential is good for that one launch only. Either way the learner is named to the course by an account id on the site, never their name or email address (`actorFor`). The people list's search is sent in the request's body and comes back in the list's address only sealed for that one sign-in (AES-GCM under the purpose `search-address`, with the session's id inside; `sealSearch` and `openSearch` in `app/server/crypto.server.ts`; `app/routes/admin/people.tsx`), so the address, the host's request log and the browser's history hold no name; paging, sorting, the status and standing links and the Filters keep it, and "all matching" actions and the download open it only to find the people. An old address with the words in it is sealed straight away. Since the Level 2 audit, every other search that can hold a person's name or address works the same way through one address, /search-words (`app/routes/search-words.ts`, `searchWords` in `app/server/search-address.server.ts`): a group's people, a group manager's people, the audit log, the change history, a course's learners, progress resets, learning records, the email log and help requests, with their downloads; the reports' search (`app/components/report-view.tsx`, read by the two reports pages, a group manager's progress page and both report downloads); the purchases list's person search and its download (`app/integrations/payments/routes/purchases.tsx`, `purchases-file.ts`); and the review rounds' search (`app/routes/admin/reviews.tsx`). LB31 also reads every form on the site sent by GET: those left with a search field look up courses, question banks, groups, record store connections and the site's own search of courses, help and guides, never people. The API's `email` filter, used by other systems over an encrypted connection with a token, still takes an address in its query. | Confirmed in the Level 2 work, 27 and 28 November 2026; on every version: Unit Tests for rules I7, I20, N8 (`docs/testing/rules.json`). | See "Evidence" below |

## 6.1.1: what is not encrypted

Places where something about a person is kept readable, and why:

- Course completion: an enrolment's status and its dates, and the items a learner has finished (`item_progress`). Every list, reminder, due date and report selects and counts by them in SQL, so encrypting them would move all of that into the server and slow every list on a large site. They name nobody: each row points to an account by id, whose name and address are encrypted, and says that someone finished, not how they did. Scores, passes and answers are encrypted.
- The ids that link records to people and courses, inside the audit log's and the change history's details among them (`keptClear` in `app/db/sealed.ts`), and whether a result exists (an empty value stays empty).
- An add-on's own records (`addon_records`), which are the add-on's to keep.
- The first administrator made by the hosted installer, stored in the clear until the site's first hourly run (the installer writes plain SQL without the site's secret). `npm run admin:create` stores them encrypted.

## 6.1.1: what it changes for people using the site

- A search finds whole words of a name, a whole address or a domain, not part of a word.
- Going back to an earlier version after this one is refused, as earlier versions cannot read the encrypted values.
- The email log and the purchases list find an address only whole; the resets list finds a person by whole words of their name.
- Deleting a person reads every row of the audit log, the email log and the other records that may mention them, so it takes longer on a site with a large log.
- On a site of 50,000 people the people list takes about 1.3 seconds to show a page, as every matching person's name is opened to sort them; a search takes milliseconds (measured, see "Evidence").

## Evidence

All runs on 27 November 2026, on a local PostgreSQL 16 database reset and migrated before each run. "Before" is the product as it stood on 27 November 2026, before the Level 2 work began, with only the new test files added; "after" is this version.

### 6.1.2 (LB1 to LB4)

Before (`npx vitest run), each test failed for the reason it tests:

```
FAIL LB1 ... AssertionError: expected 'Extra time agreed after a dyslexia as…' not to contain 'dyslexia'
FAIL LB2 ... AssertionError: expected 'Hearing impairment: written instructi…' not to contain 'Hearing'
FAIL LB3 ... AssertionError: expected 'Agreed with Deleted person u-lb-zed a…' to match /^v2:/
FAIL LB4 ... AssertionError: expected undefined to match object { rewritten: 2, unreadable: +0 }
```

After:

```
✓ LB1 an exam adjustment's note is stored encrypted, kept out of the audit log, and shown to course builders
✓ LB2 a note stored before encryption is encrypted by the site's hourly jobs, and still reads the same
✓ LB3 the person's own data export shows their note; deleting someone named in a note takes their name out of it
✓ LB4 changing the site's secret re-encrypts the notes under the new one
```

### 8.2.2 (LB6; BM3 and BM12)

Before (`npx playwright test):

```
✘ LB6 the browser's storage holds no personal data, and Back still names the person
  Error: the browser's storage holds "Lee"
  Received string: "{\"local\":{},\"session\":{\"oslms.visits\":\"[{\\\"path\\\":\\\"/home\\\",...\\\"label\\\":\\\"Lee Learner\\\"}..."
```

After:

```
✓ LB6 the browser's storage holds no personal data, and Back still names the person
✓ BM3 ... reads only well-formed visits to this site's own pages
✓ BM12 ... visits kept for one sign-in are not read for another who signs in later in the same tab
```

The trail's other browser tests (BM4 to BM10), which check Back across reloads and on a phone, passed after the change.

Since 30 November 2026 Back leads to the page's parent, so the list, its sealing and its key are removed; LB6 now reads "the browser's storage holds no personal data" and checks the same storage after opening a person, searching for them and opening them again, and BM7 checks the tab's storage holds no page names or addresses visited.

### 8.2.3 (LB9)

Before:

```
✘ LB9 signing out clears what the session left in the browser, and tells the browser to drop its copies
  Error: expect(received).toContain(expected)
  Expected substring: "\"cache\""
  Received string:    ""
```

After:

```
✓ LB9 signing out clears what the session left in the browser, and tells the browser to drop its copies
```

### 8.3.5 (LB5, LB10)

Before:

```
FAIL LB5 ... AssertionError: expected [] to deeply equal [ 'access.claude-people', …(1) ]
✘ LB10 every view and download of people's records, reports and lists is recorded in the audit log, without the data
  Error: access.person overview
  Expected value: "access.person overview"
  Received array: []
```

After:

```
✓ LB5 what Claude looks up about people is recorded in the audit log, without the details themselves
✓ LB10 every view and download of people's records, reports and lists is recorded in the audit log, without the data
```

### 8.3.6 (LB7, LB8)

Before (`npx vitest run):

```
FAIL LB7 ... overwrites the bytes made from the secret and from the value being encrypted
  AssertionError: bytes of "level2-memor…": expected false to be true
FAIL LB7 ... overwrites the decrypted bytes once they are turned into the value
  AssertionError: expected false to be true
FAIL LB7 ... keeps no new string carrying the secret: the key cache holds Web Crypto keys under the secret itself
  AssertionError: expected [ …(2) ] to deeply equal []
  + "v2/ai-key\u0000level2-memory-secret-…", "v2/webhooks\u0000level2-memory-secret-…"
FAIL LB8 ... overwrites the key's bytes after checking, and still accepts the right code
  AssertionError: expected false to be true
```

After:

```
✓ LB7 ... overwrites the bytes made from the secret and from the value being encrypted
✓ LB7 ... overwrites the decrypted bytes once they are turned into the value
✓ LB7 ... keeps no new string carrying the secret: the key cache holds Web Crypto keys under the secret itself
✓ LB8 ... overwrites the key's bytes after checking, and still accepts the right code
```

The full unit and database suite (1,884 tests) and the browser suites for the areas changed (exams, person page, reports, courses, sessions, account, sign-in check, page scrolling, people, integrity, the visitor demo's tours, list pages, logo, the trail: 100 tests) passed on this version.

### 8.3.3 (LB11, LB12)

Before (the product as it stood on 27 November 2026, before the Level 2 work began, with only the new tests added):

```
FAIL LB11 ... TypeError: privacyPublished is not a function
✘ LB12 learners cannot use the site until a privacy notice is published; the standard one is adopted in one step
  Error: expect(page).toHaveURL(expected) failed
  Expected pattern: /\/not-open$/
  Received string:  "http://localhost:3520/home"
```

After:

```
✓ LB11 no notice: the site says so and the dashboard asks for one; the standard notice is adopted in one step
✓ LB11 asking people to confirm a first privacy notice is the organisation's choice
✓ LB12 learners cannot use the site until a privacy notice is published; the standard one is adopted in one step
```

### 3.1.1 group (LB13)

Before:

```
FAIL LB13 the default launch carries no credential, name or email address; the older launch is off by default
  AssertionError: expected true to be false
✓ LB13 an administrator's switch allows the older launch, as the standard's exception, still without names
```

(The second test already passed: the older launch was always allowed, and learners were already named by account id.)

After:

```
✓ LB13 the default launch carries no credential, name or email address; the older launch is off by default
✓ LB13 an administrator's switch allows the older launch, as the standard's exception, still without names
```

### 8.3.3, self sign-up (LB14), and the people list's search (LB15)

Before:

```
✘ LB14 self sign-up makes no account until a privacy notice is published
✘ LB15 a search for a person never puts their name in an address; paging, filters and 'all matching' still use it
```

```
LB14: Error: expect(received).toBe(expected)  Expected: 0  Received: 1   (the account was made with no notice)
LB15: Error: expect(page).toHaveURL(expected) failed
      Expected pattern: /[?&]q=s\./
      Received string:  "http://localhost:3520/admin/people?size=50&status=&q=Lee+Learner&welcome=&type=&group="
```

The unit test of LB15 could not run before: `sealSearch` did not exist.

After:

```
✓ LB14 self sign-up makes no account until a privacy notice is published
✓ LB15 a search for a person never puts their name in an address; paging, filters and 'all matching' still use it
✓ LB15 a search sealed for an address holds no word of the search, opens for the same sign-in, and for no other
```

The people list's other browser tests (S1 to S14 in AW20 in CW8 and CW9 in) pass with the search sealed; two of them now expect the sealed form in the address.

### 6.1.1 (LB16 to LB25)

"Before" for LB16 to LB18 is the version of 27 November 2026 that added the proof for LB14 and LB15, with only the new test file added; for LB21 it is the version of 27 November 2026 with names and addresses encrypted with only the results test added; for LB24 it is the version of 27 November 2026 with results stored encrypted, with only that test added; for LB25 it is this version with the demo loader as it was before its change.

Before:

```
FAIL LB16 a person added, made or edited by the site is stored with no name or email address in the clear
  AssertionError: expected '{"id":"16a99688-…' not to contain 'nia'
✓ LB17 the people list and Claude still find people by a whole word of their name or their email address
✓ LB18 signing in by email still finds the account, and the download of the people list names them
FAIL LB21 an exam's answers, marks, score and pass, and answers to questions, are stored with nothing readable
  - StringMatching /^"?pdj:v2:[A-Za-z0-9_-]{8}:/
  + "{\"295a8e4c-…\": {\"format\": \"single\", \"optionId\": \"b\"}}"
FAIL LB24 the name printed on a certificate is stored encrypted, and old ones are encrypted by the hourly jobs
  AssertionError: expected 'Lee Lbresults' to match /^pdj:v2:/
FAIL LB25 the visitor demo's nightly reset finds its made-up people once they are encrypted, making no second account
  + [ "Morgan Ellis", "admin" ]   (a second administrator account, made because the first was no longer found by its address)
```

(LB17 and LB18 passed before: they check that search, sign-in and the download keep working once names are encrypted. LB19, LB20, LB22 and LB23 test the hourly jobs and the re-encrypt command on encrypted values, which did not exist before.)

After:

```
✓ LB16 a person added, made or edited by the site is stored with no name or email address in the clear
✓ LB17 the people list and Claude still find people by a whole word of their name or their email address
✓ LB18 signing in by email still finds the account, and the download of the people list names them
✓ LB19 people stored before encryption are encrypted by the hourly jobs, safely run twice, and still found
✓ LB20 changing the site's secret re-encrypts names and addresses and makes the search index again
✓ LB21 an exam's answers, marks, score and pass, and answers to questions, are stored with nothing readable
✓ LB22 results stored before encryption are encrypted by the hourly jobs, safely run twice, and still counted
✓ LB23 changing the site's secret re-encrypts results under the new one
✓ LB24 the name printed on a certificate is stored encrypted, and old ones are encrypted by the hourly jobs
✓ LB25 the visitor demo's nightly reset finds its made-up people once they are encrypted, making no second account
✓ AR6 cmi5's rules: refused statements, then completed and passed update the attempt and satisfy the course (with LB21's check of learning record results)
```

The full unit and database suite passed on this version (one test elsewhere, the plain sign-in email's subject in fails on this Mac only when another file has left a site name in the settings first; it passes alone and on GitHub). Tests that read the database directly now find people by the hash of their address and read values opened (`tests/people.ts`, `tests-e2e/people.ts`). The browser tests for the areas changed passed: sign-in, people and settings, imports, lists, reports and personal data (45 tests, after the two that read the database directly were changed to find people by their address's hash), then sign-in, SCORM, exams, reports, a person's page, integrity, the dashboard, learning records and personal data with results encrypted (51 tests).

Measured on 27 November 2026 on a site of 50,000 people (local PostgreSQL 16 on this Mac, a test written for the purpose and not kept): encrypting 50,000 people stored before encryption, with their index, took 32 seconds; the first page of the people list took 1.3 seconds sorted by name and 1.2 seconds sorted by last sign-in (every matching person's name is opened and sorted); a search by one word took 26 milliseconds.

## New key purposes (for key-management.md and data-protection-levels.md)

Each is derived from the site's secret with HKDF under its own label (`app/server/crypto.server.ts`), and re-encrypted by `npm run reencrypt-secrets` where it is stored:

- `exam-adjustment-note`: the reason noted for an exam adjustment, `exam_adjustments.note`. Health data, so it is in the most protected level. Re-encrypted (`ENCRYPTED_PLACES`).
- `search-address`: words searched for, sealed in a page's address for one sign-in. Not stored; useless once the session ends.
- `personal-data`: people's names and email addresses (`user.name`, `user.email`), results (`exam_attempts` answers, score, max_score, percent, passed and results; `exam_result_changes` before and after; `question_responses` response, correct and score; `scorm_attempts` data and score_percent; the result inside `xapi_statements.statement`) and the name on a certificate (`certificates.learner_name`). AES-256-GCM, as the others. Re-encrypted (`ENCRYPTED_PLACES`). Row for the key policy: | People's names, addresses and results, `v2/personal-data` | Symmetric data-encryption key, derived | AES-256-GCM, 96-bit random nonce, key from HKDF-SHA-256 | Derived in memory from the site's secret, never stored | 1 year, with the site's secret | `sealPersonal`, `sealPersonalJson`, `openPersonal`; the database layer (`app/server/db.ts`) |
- `person-search`: the key of the keyed hashes (HMAC-SHA-256) in `user.email_hash` and `person_search`, label `v2/person-search`, separate from every encryption key. Made again with the new secret by `npm run secret:reencrypt`. Row for the key policy: | Search index of people, `v2/person-search` | Symmetric authentication key, derived | HMAC-SHA-256, key from HKDF-SHA-256 under its own label | Derived in memory from the site's secret, never stored | 1 year, with the site's secret; the index is made again when it changes | `searchHash`, `searchHashes`; `reindexPeople` in `app/server/reencrypt.server.ts` |
- New table for the protection levels: | `person_search` | Personal | Keyed hashes of the words of each person's name, their email address and its domain, for search; no words. | The rows for `user`, `certificates`, `exam_attempts`, `exam_result_changes`, `question_responses`, `scorm_attempts` and `xapi_statements` stay Personal, with "stored encrypted" added to what they hold.
- Back's list key: `sessionBrowserKey`, 256 bits from HKDF with the label `browser-visits:` and the session's id, given to the page and never stored; it sealed the tab's list of pages visited in the browser's session storage. Removed on 30 November 2026 with the list.

## Not done yet

- Nothing for these streams. The copies of names and addresses are encrypted (6.1.1), the key-management rows are in `docs/security/key-management.md` and `docs/security/data-protection-levels.md`, and the migrations are numbered in one sequence.

## Changelog lines

- Exam adjustment notes, which can be about a person's health, are stored encrypted with a key of their own; notes stored before are encrypted by the hourly jobs; the audit log records that a reason was noted, not the reason (ASVS 6.1.2; tests LB1 to LB4).
- The pages a tab visited, which Back uses, are kept in the browser encrypted with a key for the one sign-in, so the browser's storage holds no names or searches; signing out clears the tab's storage, keeping display choices, and tells the browser to drop its copies of pages (ASVS 8.2.2, 8.2.3; tests LB6, LB9).
- Every view and download of people's records, lists, reports and exam adjustment notes, and Claude's look-ups of people, is recorded in the audit log without the data (ASVS 8.3.5; tests LB5, LB10).
- The bytes made from the site's secret, from values being encrypted or decrypted and from authenticator keys are overwritten once used (ASVS 8.3.6; tests LB7, LB8).
- Learners cannot use a site until it has a published privacy notice, and are shown a page saying it is not open yet; the dashboard asks for one; Terms and privacy offers a standard privacy notice to publish in one step and edit; a first privacy notice can be published without asking people to confirm it (ASVS 8.3.3; tests LB11, LB12).
- The older xAPI launch, which puts a credential in the course's address, runs only when an administrator switches it on under Package check rules, off by default and described as an exception to the standard; cmi5 courses are unaffected (ASVS 3.1.1; test LB13).
- Self sign-up makes no account until the site has a privacy notice (ASVS 8.3.3; test LB14).
- A search of the people list is sent in the request's body and kept in the list's address only sealed for the sign-in, so no name is in any address, request log or browser history; paging, sorting, filters and "all matching" keep working (ASVS 8.3.1; test LB15).
- People's names and email addresses, and their results (exam answers, marks, scores and passes, answers to questions, what SCORM courses save, learning record results) and the name on each certificate, are stored encrypted; an account is found by a keyed hash of its address, and people are searched by keyed hashes of whole words of their name, their address and its domain; names and addresses stored before are encrypted by the hourly jobs; going back to an earlier version is refused (ASVS 6.1.1; tests LB16 to LB25).
