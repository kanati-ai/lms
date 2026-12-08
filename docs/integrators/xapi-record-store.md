# The xAPI record store

A reference for the xAPI record store built into every Kanati LMS site: its addresses, how courses and other tools sign in to it, what it accepts, and what a course it launches may do.

## Where it is

Every site has its own xAPI Learning Record Store at `/xapi/` on the site's own address, such as `https://lms.example.com/xapi/`. cmi5 and xAPI courses on the site use it automatically. Other learning tools use it through a connection that an administrator makes.

It accepts xAPI 1.0.3 and 2.0.0. Every request except `about` and cmi5's fetch address must send `X-Experience-API-Version`: `1.0` or any `1.0.x` is treated as 1.0.3, and `2.0` or `2.0.0` as 2.0.0. Anything else is refused with 400. The answer carries the version it was handled as.

The store uses no cookies, only the `Authorization` header, so it answers requests from any origin, including a browser's preflight request.

## Addresses

| Address | Methods | What it is |
| --- | --- | --- |
| `/xapi/about` | `GET` | The versions the store accepts. No sign-in needed. |
| `/xapi/statements` | `GET`, `PUT`, `POST` | Statements: send them, find them, read one by id. |
| `/xapi/activities/state` | `GET`, `PUT`, `POST`, `DELETE` | State documents, by `activityId`, `agent`, optional `registration` and `stateId`. |
| `/xapi/activities/profile` | `GET`, `PUT`, `POST`, `DELETE` | Activity profiles, by `activityId` and `profileId`. |
| `/xapi/agents/profile` | `GET`, `PUT`, `POST`, `DELETE` | Agent profiles, by `agent` and `profileId`. |
| `/xapi/activities` | `GET` | The most recent definition the store has seen for an `activityId`. |
| `/xapi/agents` | `GET` | The Person object for an `agent`. |
| `/xapi/cmi5/fetch/<code>` | `POST` | cmi5's fetch address for one launch, which hands out that launch's token once. |

Any other address under `/xapi/` answers 404. Errors are JSON of the form `{"error": "…"}`, saying what is wrong in plain words.

## Signing in

Every request except `about` and the fetch address uses HTTP Basic credentials in the `Authorization` header. Without valid ones the answer is 401 with `WWW-Authenticate: Basic realm="xAPI"`.

There are two kinds of credentials:

- A launch's token, which the site makes each time a learner, a preview or a test run opens a cmi5 or xAPI course. The course is given it as the launch rules below describe.
- A connection's key and secret, for another learning tool. An administrator makes one under **Learning record connections** (Settings, Integrations, **Learning record connections**), with **Connect a learning tool**: a **Name**, **May send records here** (on to begin with) and **May read every record kept here** (off to begin with), then **Make the connection**. The page shows the **Record store address (endpoint)**, the **Key (username)** and the **Secret (password)**; the secret is shown only once. The button on its line in the list, such as **End Practice app's connection**, stops it at once, for good.

A connection that may only send records gets 403 for a `GET`, and one that may only read gets 403 for anything else.

## Statements

- `POST /xapi/statements` stores one statement or a list of up to 1,000, all or none, and answers 200 with their ids. `PUT` with a `statementId` (a UUID) stores one and answers 204.
- A request body may be at most 5 MB, and each statement at most 100 KB; more is refused with 413.
- A statement whose id is already stored is left alone if it is the same, and refused with 409 if it differs.
- Attachments (`multipart/` bodies) are not supported yet and are refused with 400.
- Each stored statement's `authority` is the site itself, or, for a connection, an agent named after the connection with the account `connection:<key>` on the site's address.
- A statement about a person on the site is linked to them when its actor is their account on the site or uses `mbox` with their email address.
- Voiding follows xAPI: a voiding statement whose target is not stored is accepted and voids nothing, and a voiding statement cannot itself be voided.

`GET /xapi/statements` takes `statementId` or `voidedStatementId` on their own, or any of `agent`, `verb`, `activity` (with `related_activities=true` to match context activities too), `registration`, `since`, `until`, `limit`, `ascending` and `format=ids`. A page holds at most 500 statements, newest first unless `ascending=true`, and `more` gives the address of the next page, or is empty on the last one. Answers carry `X-Experience-API-Consistent-Through`.

## Documents

State, activity profiles and agent profiles follow xAPI. `PUT` replaces a document and `POST` merges two JSON objects. Answers carry `ETag` and `Last-Modified`; `If-Match` and `If-None-Match` are honoured, a mismatch answers 412, and a `PUT` over an existing profile needs one of them. `GET` without a document id lists the ids, optionally `since` a time. `DELETE` on state without a `stateId` deletes all the state for that activity, agent and registration. A document may be at most 1 MB.

## How the site launches a course

The site names the learner to a course by their account on the site, never by their name or email address:

```json
{ "objectType": "Agent", "account": { "homePage": "https://lms.example.com", "name": "<the person's id on the site>" } }
```

For a learner, the registration is their attempt at the course item, so it stays the same each time they come back to that attempt. A preview or test run gets a registration of its own and counts towards nobody's result.

An xAPI course (one with a `tincan.xml`) is opened with these added to its launch address: `endpoint` (the store's address), `auth` (the launch's Basic credentials), `actor`, `registration` and `activity_id` (the activity id in its `tincan.xml`).

A cmi5 course (one with a `cmi5.xml`) is opened as cmi5 sets out, with `endpoint`, `fetch`, `actor`, `registration` and `activityId`. The activity id the site gives it is `<site>/xapi/activity/<place>`, which differs from the course's own id, as cmi5 requires. Before the course opens, the site records "launched", writes the launch data (`LMS.LaunchData`, with the move-on rule and, when the course has one, its mastery score) and sets learner preferences. The fetch address answers a `POST` with `{"auth-token": "…"}` once; asked again, or after the session has ended, it answers 200 with cmi5's `error-code` and `error-text`. Launching the same registration again abandons an earlier session left open, and the site records "abandoned". The site records "satisfied" once the move-on rule is met.

A cmi5 statement that breaks cmi5's rules is refused with 400, such as one sent before "initialized" or after "terminated", a second "completed" or "passed", "failed" after "passed", a score on the wrong side of the mastery score, or, in Browse or Review mode, anything but "initialized" and "terminated". A test run shows what was refused and why.

## What a launched course may do

Each launch's token is kept to its own learner, registration and activity, so one course, tool or person cannot change another's result.

- Statements: a launch sends statements only about its own learner, and only for its own registration. A statement may leave the registration out, and then never counts towards a result; cmi5's own statements must carry it. Anything else is refused with 403.
- Reading: a launch reads only its own learner's statements in its own registration.
- Results: a learner's result, and cmi5's rules about what is already recorded, come only from statements sent by launches of that registration for that learner, and those the site writes itself. Statements from connections are kept, reported and forwarded, but never count towards a result.
- State: only for the launch's own learner, and only in its own registration, or, when a request names no registration, for its own activity only.
- Launch data: a cmi5 course can read `LMS.LaunchData` but not change or delete it. Deleting all of a cmi5 launch's state leaves it in place.
- Activity profiles, which every learner of an activity shares: read, but not changed.
- Agent profiles: read and saved, for the launch's own learner only.
- Voiding: an xAPI course voids only statements it sent itself. A cmi5 course cannot void at all. A connection voids only statements it sent.
- Limits: a launch may send at most 600 statements and document changes a minute, and 20,000 in all. Past either limit the answer is 429 with `Retry-After: 60`. Connections have no such limits, as they may load records in bulk; the size limits apply to them.
- End of a session: a launch's token stops working 60 seconds after the course ends its session ("terminated", and for xAPI courses also "exited" or "suspended"), and at once if the session is abandoned. It never lasts longer than 12 hours.

## Not supported yet

Statement attachments and signed statements, the alternative request syntax for very old browsers, waiving a unit for a learner, and courses with several separately tracked parts. The store implements what courses and tools use, and the site does not claim full conformance with the xAPI test suite.
