# Connections: other systems enrol people and read results

The API itself: `docs/api/openapi.yaml`.

A connection lets another system put people on courses without anyone typing them in: an organisation's own online shop when someone buys a place, its HR system when someone joins, and later a certification body's system. The other system calls the site's API with a key of its own. People who are not on the site yet get a learner account, and everyone newly enrolled is emailed a sign-in link that opens the course. A connection allowed to read results can also read back how people on its courses are getting on, and check certificates.

Connections are the second part of the Integrations package, after course purchases; single sign-on (`single-sign-on.md`) is the third, and webhooks (`webhooks.md`), which tell other systems when something happens, the fourth. They exist only on a site whose hosting sets `KANATI_INTEGRATIONS=on`. Without it there is no Let other systems in page, and every address under `/api/v1/` answers "Page not found", as an address the site has never had.

## Making a connection

Settings, Integrations, Let other systems in (its tile shows the technical term, API keys), for people who can change settings.

1. Give the connection a name, such as the system it is for.
2. Choose what it may do. Enrol people on courses (ticked to begin with): make accounts for people who don't have one, enrol them and email them a sign-in link. Read results (not ticked to begin with): read the progress, final exam results, completions, certificates and CPD hours of people on its courses, and check certificates. Give each system only what it needs: a system that only reads results doesn't need to enrol anyone.
3. Choose its courses: every published course, or only the courses chosen from a list. The same courses limit both what it may enrol people on and whose results it may read.
4. Give the key an expiry date, at most two years ahead (a year ahead is filled in). It stops working at the end of that day in UK time (23:59:59 in London, which is 22:59:59 UTC in summer), the time every date on the site is shown in, so the day shown is always the day chosen.
5. Make the connection. The page shows the API's address and the key, with a Copy button, once. The key is not stored, only a fingerprint of it (a SHA-256 hash), so nobody can see it again, including the site's administrators.

The key starts `klc_` followed by eight characters that the list shows, so an administrator can tell which key a system is using without seeing the whole key.

## Looking after connections

This page is a list of records, not a settings form (`next-gen-look.md`, "Which pages use it"). The connections are a list on the list pattern (`next-gen-look.md`, "The list pages"): each row shows its name, what it may do, the start of its key, when it was last used and whether it is working, expired or revoked, and the list sorts by name, last use and state. Make a connection, the page's one main button, sits above the list with a line saying how many connections there are, and opens the form there (it is open while there are none, and the empty list says what a connection gives). Choosing a connection shows in the panel beside the list, in sentences, when its key was made and when it stops working (or, once revoked, when it was revoked), when it was last used, what it may do and its courses, with:

- Change: opens its form above the list: its name, what it may do, its courses and its expiry date. A connection made before Read results existed does not have it; it gains it only when an administrator ticks it here.
- Replace the key: a new key, shown once; the old key stops working at once, so the other system needs the new one straight away. Asked first, in the site's own pop-up.
- Revoke: the key stops working at once, for good. People it enrolled stay enrolled. Asked first, in the site's own pop-up, whose red button says Revoke.
- Recent calls: the last 20 calls with their time, address, answer and what happened ("Enrolled; account made", "Already enrolled", "12 results listed", "Certificate checked", "Access token issued", "Wrong key", "Key expired", "Access token expired", "Rate limit reached" and so on). It never shows anything a request carried, such as a person's email address, filters, a certificate's number or a person's id (those addresses are shown as `/api/v1/certificates/{number}` and `/api/v1/people/{personId}/results`). Calls are kept for 90 days.

Making, changing, replacing and revoking each go in the audit log with who did it; a change records the values before and after. The key never goes in the audit log. There is no undo: bringing back a revoked or replaced key would defeat the point of stopping it, so the way back is to change the connection again or make a new one.

## The API

Version 1 lives under `/api/v1/`. Everything about it is in `docs/api/openapi.yaml` (OpenAPI 3.1), which a developer's own tools can read.

- `GET /api/v1/courses`: the courses this connection may enrol people on (published, not archived, and among its chosen courses if it has any), with each one's id and title.
- `POST /api/v1/enrolments`: enrol one person. The body is JSON: `email`, `name`, `courseId`, and optionally `externalRef` and `sendWelcome`. Answers 201 with the enrolment and its address in `Location`, or 200 with the existing enrolment if the person was already on the course.
- `GET /api/v1/enrolments/{id}`: one enrolment this connection made, or was told about by a repeat. Another connection's enrolments answer 404.

An enrolment shows its id, the course, the person's email address, name and the connection's reference for them, whether they are enrolled or their enrolment has ended, and its enrolled, due and access-end dates. It shows no progress or results: those are read through the addresses below, with the Read results permission.

With Read results:

- `GET /api/v1/results`: results of people on the connection's courses, a page at a time. Filters: `courseId`, `personId` (the person's id on the site), `externalRef` (the connection's own reference), `email` and `updatedSince`; `limit` (50 unless given, at most 200) and `cursor`.
- `GET /api/v1/people/{personId}/results`: one person's results on the connection's courses, with the same paging and the `courseId` and `updatedSince` filters.
- `GET /api/v1/certificates/{number}`: check a certificate by its number, including whether it was withdrawn, when and why.

A result is one person on one course. It holds:

- the person: their id on the site, email address and the connection's reference for them (or null);
- the course: its id and title;
- the state: not started, in progress or completed;
- the progress: the percentage of the course's required items done, as the reports show it, and 100 once completed;
- the final exam (the course's last exam), or null for a course without one: passed if any attempt passed, failed if attempts were handed in and none passed, or not taken; the best score handed in; and the attempts used, counted as the exam's attempt limit counts them;
- when it was completed;
- the certificate: its number, when it was issued and when it expires, or null;
- the CPD hours earned, as on the certificate, null until completed;
- when it last changed.

It never holds exam questions or answers, notes, groups, profile fields or anything else about the person.

Who a connection can see: people enrolled on its courses (any of the site's courses when it has no list), while they are enrolled or have completed. Archived courses are included. Someone who left a course or was taken off it is not, and nor is anyone deleted: they are absent, as if they had never been enrolled. Asking about a course outside the connection's list gives an empty page, and asking about a person or certificate it can't see answers 404, the same answer as for one that doesn't exist.

Pages come oldest change first. Each answer has `data` and `nextCursor`; to get the next page, send the same request with `cursor` set to `nextCursor`, until it is null. A cursor is opaque and belongs to its query: one from a different query, address or connection is refused. To keep another system up to date, keep the largest `updatedAt` seen and send it as `updatedSince` next time; a result that changes again comes back again. A result changes when the person is enrolled, starts, makes progress on an item, starts or hands in an exam, has an exam result changed, completes, starts again or gets a certificate, or when the connection's reference for them changes. Someone leaving a course is not a change the list shows, since they drop out of it; webhooks (`webhooks.md`) can tell a system that.

A certificate check gives the facts the site's public check page shows: the name printed on it, the course title, the organisation, CPD hours, when it was completed, when it expires and whether it has expired. Case, spaces and missing dashes in the number are forgiven. It covers only certificates for the connection's courses.

Filtering by email address puts the address in the request's address, which the hosting's request logs may keep. Where the other system has the person's id on the site or its own reference for them, filter by those instead.

How it behaves:

- The key opens one address only, `POST /api/v1/token`, which exchanges it for an access token that works for 15 minutes (the OAuth 2.0 client credentials grant). The client id is the key's first 12 characters and the client secret the whole key, sent with HTTP Basic or in the form. Every other address takes only the token, in the `Authorization: Bearer <token>` header, never in the address; a key sent there is refused and the call log says "Key sent instead of an access token". The token carries the connection's id, a fingerprint of the key it was made with and when it ends, signed with a key derived from the site's secret, so nothing is stored for it; each request still reads the connection, so replacing the key or revoking the connection ends its tokens at once.
- Errors are problem details (RFC 9457): JSON with a `type`, a `title`, the `status` and usually a `detail` saying what to do. An invalid request lists each wrong field as a JSON Pointer with what is wrong; an invalid query (a filter not in its form, one given twice or empty, one the address doesn't take, a page size over 200, a cursor from another query) answers 400 listing each wrong parameter by name.
- Times are ISO 8601 in UTC.
- Enrolling someone who is already on the course answers 200 and changes nothing, so a repeat is safe. A request may also carry an `Idempotency-Key` header (any 1 to 255 visible characters, such as the order number): a repeat with the same key and the same request gets the first answer back, marked `Idempotent-Replayed: true`; the same key with a different request is refused. Keys are remembered for 24 hours.
- Each key may make 120 requests a minute, its token requests included. Twenty refused keys or tokens from one network in ten minutes make that network wait ten minutes. Both answer 429 with `Retry-After`.
- A body may be at most 16 KB and must be `application/json`.
- The API is for servers. A web page on another website can't call it.

## Who is enrolled, and who is emailed

- The person is found by email address, without regard to case. Someone not yet on the site gets a learner account with the name given; at their first sign-in they confirm their name and accept the terms, as anyone who signs themselves up does. An account made this way is kept past the seven-day clear-out of unfinished sign-ups, because the person is on a course.
- The enrolment is an ordinary one on the course's published version, with the course's due date and access end applied from that day.
- A newly enrolled person is emailed a sign-in link that opens the course. It goes inside the site's "New course for you" email, with its wording from Notifications, so one email does both jobs; if that email is switched off, the plain sign-in email carries the link. The site's scheduled "New course for you" is then not sent a second time.
- Someone who already had an account is not emailed when the request says `"sendWelcome": false`. The email log records that the email was not sent, and why. Someone new always gets their link, since they could not sign in without it.
- A repeat of an enrolment that exists sends nothing.
- A deactivated person is enrolled but sent nothing.
- The calling system never gets a way into anyone's account: the only way in is the emailed link.

## The other system's reference for a person

A request may carry `externalRef`, the other system's own reference for the person (a customer number, a licence number). It is kept per person per connection, is changed by a later request for the same person, and is returned with the enrolment, so a later integration can match people. Within one connection a reference names one person: a request that gives a reference already used for someone else is refused (409) before any account is made.

The references are in the person's own data download (Account, Privacy and my data), and are deleted when the person is deleted.

## What is stored

In the connection's own tables, made by one database change that only adds:

- `integration_connections`: each connection's name, the start of its key, the key's hash, what it may do, its courses, its expiry, who made it and when, when it was last used, and when and by whom it was revoked.
- `integration_people`: each connection's reference for a person.
- `integration_enrolments`: which enrolments each connection made or was told about.
- `integration_idempotency`: answers to requests that carried an Idempotency-Key, for 24 hours. Deleting a person deletes any answer that names them.
- `integration_calls`: the log of calls, for 90 days, holding the address, the answer and a few words about what happened, never what the request carried.

Reading results adds no table: results are read from the enrolments, progress, exam attempts and certificates the site already keeps.

## Security

The API is built to OWASP ASVS 4.0.3 level 2, like the rest of the site. The table maps each address to the OWASP API Security Top 10 (2023) and to the ASVS requirements that apply to it; the test IDs prove each line.

| Address | OWASP API Top 10 (2023) | ASVS 4.0.3 | How it is met | Tests |
| --- | --- | --- | --- | --- |
| Every address | API2 Broken Authentication | 2.2.1, 2.10.4, 6.3.1, 8.3.1, 13.1.3 | Bearer key of 256 random bits from the platform's secure random source, shown once, stored only as a SHA-256 hash and compared in constant time; never in an address or a log; refused keys counted per network (20 in 10 minutes) | CK2, CK3, CK6, CK19, CN3 |
| Every address | API2 Broken Authentication | 3.5.2 | The key is exchanged at `POST /api/v1/token` for a signed access token that lasts 15 minutes; the other addresses refuse a key; a replaced key or revoked connection ends its tokens at once | LD11, LD12, LD13 |
| Every address | API5 Broken Function Level Authorization | 4.1.1, 4.1.3, 4.1.5, 13.1.4 | Each address names the permission it needs, checked on the server before anything else; a key without it gets 403 with `insufficient_scope`; any failure refuses | CK5, CN2 |
| Every address | API4 Unrestricted Resource Consumption | 11.1.4 | 120 requests a minute per key in the site's database-backed counters, answering 429 with Retry-After | CK6, CN11 |
| Every address | API8 Security Misconfiguration | 13.2.1, 8.2.1, 7.4.1, 13.2.3 | Only the method each address takes (405 with Allow); `Cache-Control: no-store`; errors say what is wrong without echoing what was sent; no CORS, and a browser's changing request from another website is refused; absent entirely while the release switch is off | CK1, CK16, CK23, CK25 |
| Every address | API9 Improper Inventory Management | (none specific) | One version, under `/api/v1/`, described in full in one OpenAPI file that a test checks against the addresses the code answers | CK22 |
| Every address | (logging) | 7.1.1, 7.1.2, 7.1.3, 7.2.1, 7.2.2 | Every call with a recognised key is logged with its answer, including refused keys, missing permissions and limits, without the key or anything the request carried; administrative changes are audited | CK3, CK4, CK16, CK17 |
| `POST /enrolments` | API3 Broken Object Property Level Authorization | 5.1.2, 5.1.3, 5.1.4, 13.2.2 | A strict schema: required fields, types, lengths, no control characters, and any field not listed refused, so nothing a caller adds is saved | CK7, CK20 |
| `POST /enrolments` | API4 Unrestricted Resource Consumption | 13.1.5, 13.2.5, 11.1.4 | Body at most 16 KB, counted as it arrives (413); only `application/json` (415) | CK7 |
| `POST /enrolments` | API1 Broken Object Level Authorization | 4.2.1, 4.1.2 | The course must be one this connection may enrol on; another site's course id, a course outside its list, a draft and an archived course get one identical answer, so ids can't be probed | CK11 |
| `POST /enrolments` | API6 Unrestricted Access to Sensitive Business Flows | 11.1.3, 11.1.6 | A repeat enrols and emails nobody twice; an Idempotency-Key is claimed in one atomic step, so two requests at once with the same key can't both act; a reference can't be moved to another person | CK9, CK10, CK13 |
| `POST /enrolments` | API2 Broken Authentication (of the person) | 4.1.3 | The caller never gets a way into the account; only the emailed one-time sign-in link opens it | CK8, CK12 |
| `GET /enrolments/{id}` | API1 Broken Object Level Authorization | 4.2.1 | Only enrolments this connection made or was told about; another connection's, an unknown id and a malformed id all answer 404 | CK14 |
| `GET /enrolments/{id}` | API3 Broken Object Property Level Authorization | 4.1.3 | No progress or results, which need a permission still to come | CK14 |
| `GET /courses` | API1 Broken Object Level Authorization | 4.1.3 | Only published, unarchived courses within the connection's list, with id, title and date only | CK15 |
| `GET /results` | API1 Broken Object Level Authorization | 4.2.1, 4.1.2 | Only people enrolled (or completed) on the connection's courses, decided on the server for every page whatever the cursor says; another connection's course gives an empty page; left, removed, template and deleted people are absent; a filter by reference matches only this connection's references | CN4, CN5, CN6 |
| `GET /results` | API3 Broken Object Property Level Authorization | 4.1.3 | Exactly the listed facts; exam questions, answers and notes are never read, let alone returned | CN4 |
| `GET /results` | API4 Unrestricted Resource Consumption | 11.1.4 | At most 200 results a page, a larger page refused (400), and the key's 120 requests a minute | CN7, CN11 |
| `GET /results` | (input validation) | 5.1.3, 5.1.4, 7.4.1 | Each filter checked for its form; unknown, repeated and empty parameters refused, each named, without echoing what was sent | CN8, CN12 |
| `GET /results` | API1 Broken Object Level Authorization | 4.1.2 | The cursor is opaque, bound to its connection, address and filters, and gives no access of its own; one from another query, or altered, is refused | CN7, CN13 |
| `GET /results` | (data protection) | 8.3.1 (partly met) | The `email` filter puts an email address in the request's address, which hosting logs may keep; the site's own call log keeps only the path; the description recommends `personId` or `externalRef` | CN11 |
| `GET /people/{personId}/results` | API1 Broken Object Level Authorization | 4.2.1 | A person not on the connection's courses, one who left, a deleted person, an unknown id and a malformed id all answer the identical 404 | CN5, CN9 |
| `GET /people/{personId}/results` | (logging) | 7.1.2, 8.3.5 | Logged as `/api/v1/people/{personId}/results`, never the id sent | CN11, CN14 |
| `GET /certificates/{number}` | API1 Broken Object Level Authorization | 4.2.1 | Only certificates for the connection's courses whose holder is not deleted; another connection's course, a deleted holder, an unknown and a malformed number answer the identical 404 | CN5 |
| `GET /certificates/{number}` | API3 Broken Object Property Level Authorization | 4.1.3 | Only the facts the public check page shows | CN10 |
| `GET /certificates/{number}` | (logging) | 7.1.2, 8.3.5 | Logged as `/api/v1/certificates/{number}`, never the number sent | CN11, CN14 |
| Read results | API5 Broken Function Level Authorization | 4.1.1, 4.1.3, 4.1.5 | A permission of its own, needed by the three addresses and by nothing else; not ticked for a new connection; one made before it existed gains it only by an audited change; it gives no way to enrol, and enrolling gives no way to read results | CN2, CN14, CN15 |
| (none) | API7 Server Side Request Forgery, API10 Unsafe Consumption of APIs | (none) | The API makes no outbound requests and consumes no other API | Not applicable |

Requirements not met in full, with the reason: 8.3.1 for the `email` filter of `GET /results` (an email address in a query string; see the table), 6.4.1 and 6.4.2 (the site has no key vault; keys are never stored, only their hashes), and 11.1.7 and 11.1.8 (unusual calls are logged per connection but nothing alerts an administrator yet).

## Who can and cannot

- With the Integrations package switched on, someone who can change settings can make, change, replace and revoke connections; a user type without that permission cannot open the page, without the hosting's switch the page and every API address answer "Page not found", and a revoked connection cannot be changed. Tests: CK25, CK1, CK17, CO2.
- Another system can call the API only with a short-lived token exchanged for its connection's key; it cannot call it with the key itself, no token, a wrong key, or a revoked, expired or replaced key, and a key without the permission an address needs gets 403. Tests: CK3, CK4, CK5.
- A connection can enrol people only on published, unarchived courses within its own list, and read back only its own enrolments; it cannot enrol on any other course or see another connection's enrolments, and a reference it gives cannot point at someone else. Tests: CK11, CK14, CK15, CK13.
- A connection with **Read results** can read results only for people on its own courses; one without it is refused, and it cannot see another connection's courses, people or certificates, or exam answers and notes. Tests: CN2, CN4, CN5.
