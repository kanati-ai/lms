# Getting started with the API

How another system makes its first call to a Kanati LMS site's API, and how to repeat a request safely, read results a page at a time and deal with errors.

## Before you start

The API is version 1, at `/api/v1/` on the site's own address, such as `https://lms.example.com/api/v1/`. It exists only on a site whose Integrations package is switched on.

Each system that calls it uses a connection of its own. An administrator makes one in Settings, Integrations, **Let other systems in** (API keys):

1. Give it a **Name**, such as the system it is for.
2. Under **What it may do**, choose **Enrol people on courses**, **Read results** or both. Give a system only what it needs.
3. Under **Courses**, choose **Every published course** or **Only the courses I choose**. The same courses limit what it may enrol people on and whose results it may read.
4. Set **Key expires**, at most two years ahead; a year ahead is filled in. The key stops working at the end of that day. Make a new key before then.
5. Press **Make the connection**. The page shows the **API address** and the key, with a **Copy the key** button, once. The site keeps only a fingerprint of the key, so nobody can see it again.

A key starts `klc_`. Keep it as you would a password, on the calling server only. **Replace the key** gives a new one and stops the old one at once; **Revoke** stops it for good.

The full description of every address, field and answer is the API reference, made from the site's OpenAPI 3.1 file (`docs/api/openapi.yaml`), which most developer tools can read.

## Getting an access token

The key itself opens only one address, `POST /token` (`getAccessToken`). Your system sends the key there and gets back an access token that works for 15 minutes; every other request carries the token. A token that leaks stops working within minutes, and the key travels far less often. This is the OAuth 2.0 client credentials grant (RFC 6749, section 4.4), which most HTTP and OAuth libraries make for you: the client id is the key's first 12 characters (`klc_` and eight more) and the client secret is the whole key.

```sh
curl https://lms.example.com/api/v1/token \
  -u "${KANATI_KEY:0:12}:$KANATI_KEY" \
  -d grant_type=client_credentials
```

```json
{ "access_token": "kat_eyJzdWIiOi…", "token_type": "Bearer", "expires_in": 900 }
```

The client id and key may instead be sent in the form as `client_id` and `client_secret`. Keep the token until it is nearly used up, then ask for a new one; a request with a token that has ended answers `401` (`token-not-accepted`), and asking again is the fix. **Replace the key** and **Revoke** end the connection's tokens at once, as well as its key.

The token address answers errors as OAuth 2.0 does, as JSON with an `error`: `invalid_client` (`401`) for a key that is wrong, revoked or expired, `unsupported_grant_type` (`400`) for any grant other than `client_credentials`, and `invalid_request` (`400`) for a request that is not a form or has no `grant_type`.

## A first call

Send the access token in the `Authorization` header, as `Bearer` and the token, on every request. Never put it in the address. A key sent there instead is refused.

`GET /courses` (`listCourses`) lists the courses the connection may enrol people on. It needs the **Enrol people on courses** permission.

```sh
curl https://lms.example.com/api/v1/courses \
  -H "Authorization: Bearer $KANATI_TOKEN"
```

The answer is JSON, with the courses by title:

```json
{
  "data": [
    { "id": "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9", "title": "Fire safety", "updatedAt": "2026-11-12T09:30:00.000Z" }
  ]
}
```

Times are ISO 8601 in UTC. Answers are never cached.

## Enrolling someone

`POST /enrolments` (`createEnrolment`) enrols one person on a course. The body is JSON with `email`, `name` and `courseId`, and optionally `externalRef` (your own reference for the person, such as a customer number) and `sendWelcome`.

```sh
curl https://lms.example.com/api/v1/enrolments \
  -H "Authorization: Bearer $KANATI_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-10482" \
  -d '{"email":"sam@example.com","name":"Sam Carter","courseId":"1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9","externalRef":"CUST-2201"}'
```

The site finds the person by email address, or makes a learner account for them, and enrols them on the course's published version. A new enrolment emails them a sign-in link that opens the course. Someone who already had an account is sent nothing when the request says `"sendWelcome": false`; someone new always gets their link. The calling system never gets a way into the person's account.

A new enrolment answers `201 Created`, with its address in the `Location` header:

```json
{
  "id": "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70",
  "courseId": "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9",
  "courseTitle": "Fire safety",
  "person": { "email": "sam@example.com", "name": "Sam Carter", "externalRef": "CUST-2201" },
  "state": "enrolled",
  "enrolledAt": "2026-11-20T10:15:00.000Z",
  "dueAt": null,
  "accessEndsAt": null
}
```

If the person is already on the course, the answer is `200 OK` with that enrolment, and nothing is sent. `GET /enrolments/{id}` (`getEnrolment`) reads an enrolment this connection made again later. It shows no progress or results: those need **Read results**.

The body must be `application/json` and at most 16 KB. A field the request does not list is refused.

## Sending a request again safely

A network fault can leave you not knowing whether a request arrived. Enrolling someone already on the course changes nothing, so repeating an enrolment is safe on its own. For certainty, send an `Idempotency-Key` header on each `POST`: 1 to 255 visible ASCII characters, unique to the thing you mean to do once, such as an order number.

- A repeat with the same key and the same request gets the first answer back, with the header `Idempotent-Replayed: true`, and changes nothing.
- The same key with a different request is refused with `422` (`idempotency-key-reused`).
- A repeat that arrives while the first is still being dealt with gets `409` (`idempotency-in-progress`) with `Retry-After: 1`.
- An answer of `429` or a fault on the site's side is not remembered, so the same key can be tried again.
- Keys are remembered for 24 hours.

## Reading results a page at a time

With **Read results**, `GET /results` (`listResults`) lists one result for each person on each of the connection's courses: their state, progress, final exam, completion, certificate and CPD hours. `GET /people/{personId}/results` (`listPersonResults`) gives one person's results, and `GET /certificates/{number}` (`checkCertificate`) checks a certificate.

Results come oldest change first, a page at a time. A page holds 50 results unless you pass `limit`, which may be at most 200; a larger number is refused, not cut down. Each answer has `data` and `nextCursor`:

```sh
curl "https://lms.example.com/api/v1/results?courseId=1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9&limit=100" \
  -H "Authorization: Bearer $KANATI_TOKEN"
```

For the next page, send the same request with `cursor` set to `nextCursor`. On the last page `nextCursor` is `null`. A cursor belongs to the query it came from: one sent with other filters, to another address or by another connection is refused.

To keep another system up to date, keep the largest `updatedAt` you have seen and pass it as `updatedSince` next time, in ISO 8601 with a time zone, such as `2026-11-20T09:00:00Z`. A result that changes again comes back again.

`GET /results` also takes `personId` (the person's id on the site), `externalRef` (this connection's reference) and `email`. The email address travels in the request's address, which the hosting's logs may keep, so filter by `personId` or `externalRef` where you can.

## Errors

Every error is JSON in the problem details form (RFC 9457), with the media type `application/problem+json`: a `type`, a `title`, the `status` and usually a `detail` saying what to do. Each `type` is a tag URI of the form `tag:kanati.ai,2026:problems/<name>`, so your code can act on it.

```json
{
  "type": "tag:kanati.ai,2026:problems/invalid-request",
  "title": "The request is not valid",
  "status": 422,
  "errors": [{ "pointer": "#/email", "detail": "This is not an email address." }]
}
```

The ones to expect:

| Status | Type | What it means |
| --- | --- | --- |
| 400 | `unreadable-request` | The body is not valid JSON, or the `Idempotency-Key` is not in its form. |
| 400 | `invalid-parameters` | A query parameter is wrong, given twice, empty or not one the address takes; `errors` names each by `parameter`. |
| 401 | `token-not-accepted` | No access token, a key sent in place of one, or a token that is not valid, has ended or belongs to a key that was replaced or revoked. The answer does not say which. |
| 403 | `not-allowed` | The connection does not have the permission this address needs. An administrator can change it. |
| 404 | `not-found` | No such address, or nothing with this id or number that this connection may see. |
| 409 | `reference-in-use` | The `externalRef` already belongs to someone else on this connection. |
| 413 | `too-large` | The body is larger than 16 KB. |
| 415 | `unsupported-media-type` | The body is not `application/json`. |
| 422 | `invalid-request` | A field is missing or not valid, or the course is not one this connection may enrol on; `errors` points at each field. |
| 429 | `rate-limited` | Too many requests. Wait for the seconds in `Retry-After`. |

An address used with the wrong method answers `405` with an `Allow` header naming the one it takes.

Each key may make 120 requests a minute, counting its token requests. Separately, 20 refused keys or tokens from one network in ten minutes make that network wait. Both answer `429` with `Retry-After` in seconds.

The connection's **Recent calls**, on its card in **Let other systems in**, lists its last 20 calls with when, the request, the answer and what happened, which helps when a call does not do what you expect. It never shows what a request carried.
