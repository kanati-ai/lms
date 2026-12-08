# Webhooks: the site tells other systems what happens

The events and how a receiver checks them: `docs/api/openapi.yaml`, under `webhooks`.

A webhook tells another of the organisation's systems when something happens on the site, such as someone completing a course, by sending a short signed message to an address that system gives. The other system doesn't have to keep asking.

Webhooks are the fourth part of the Integrations package, after course purchases (`course-purchases.md`), connections (`integrations-connections.md`) and single sign-on (`single-sign-on.md`). They exist only on a site whose hosting sets `KANATI_INTEGRATIONS=on`. Without it there is no Tell other systems page, every webhook page answers "Page not found", and nothing is queued or sent.

## Adding a webhook

Settings, Integrations, Tell other systems (its tile shows the technical term, Webhooks), for people who can change settings. To add one, Add a system to tell.

1. Add a system to tell. It opens in a pop-up over the list (`kanati-style.md`, "Small pages over their page"), which keeps its address, `/admin/integrations/webhooks/new`; Cancel closes it. Give it a name (shown only to administrators), the receiving address the other system gives for webhooks, starting `https://`, and the events it gets.
2. Preview the change, then Save, in the pop-up. The site makes the webhook's signing secret, a value starting `whsec_`, and shows it once with a Copy button, in a pop-up headed "Copy the signing secret" that a click outside does not close. Go on leads to the list with the new system chosen. The secret is never shown again: afterwards the page shows only its last four characters and when it was made.
3. Give the secret to the other system, which uses it to check each message came from this site.
4. Send a test event from the webhook's panel in the list, or its page. The page says what the other system answered.
5. Switch it on from its panel ("Send these events"), through the preview.

A webhook is saved switched off, and can't be switched on without a signing secret.

## Looking after webhooks

This page is a list of records, not a settings form (`next-gen-look.md`, "Which pages use it"). The webhooks are a list on the list pattern (`next-gen-look.md`, "The list pages"): each is a row with its name, how many events it sends, its last send and whether it is on, off, on and failing, or switched itself off, and the list sorts by name, last send and state. Choosing one shows in the panel beside the list its address, its events, how its last send went, how many messages are waiting, and its switch. With it:

- Change and delivery log: its name, address and events, through Preview the change, Change history and undo; its signing secret, with Replace the secret and Send a test event; and the delivery log.
- Send a test event: a `webhook.test` message, sent there and then, which names nobody.
- Remove, once it is off: the preview says what goes with it. Its signing secret, messages, delivery log and state are removed at once. Undo brings back its settings but not its secret, so make a new one before switching it on again.

Replace the secret asks first, in a pop-up headed "Make a new signing secret for <name>?", with Cancel and a red Make a new secret. It makes a new one, shown once. The old one isn't stopped at once: for 24 hours every message is signed with both, so the other system can change over without refusing any.

The delivery log lists each send in the last 30 days, newest first: the time, the event, whether it was delivered (and if not, why, in plain words) and the response code. Each row has Send again, which sends that message now with the same id, so the other system can tell it is a repeat.

Everything is in the audit log with who did it: adding, changing, switching on and off and removing a webhook, making and replacing its secret (by its last four characters, never its value), test events and Send again. Changes to the webhooks themselves are also in Change history, with undo.

## The events

| Event | When it is sent |
| --- | --- |
| `enrolment.created` | Someone is enrolled on a course, in any way: by an administrator, a group, a rule, themselves, a purchase or a connection |
| `course.completed` | A course's completion rules are met for someone |
| `course.passed` | Someone passes an attempt at a course's final exam (its last exam) |
| `course.failed` | Someone fails an attempt at a course's final exam. Sent for each failed attempt; they may have attempts left |
| `certificate.issued` | A certificate is issued on completing a course |
| `certificate.expiring` | A certificate comes within the days set for the "Certificate expiring" email (Notifications), whether or not that email is on. Sent once for each certificate |
| `purchase.paid` | Stripe first confirms a payment for a course |
| `purchase.refunded` | More of a payment is refunded; it says whether all of it now is |
| `person.created` | An account is made in any way: added, imported, signing up, buying, a connection or single sign-on |
| `person.deleted` | A person is deleted, by an administrator or by data retention. Carries only their id |

Every message has the same shape: `type` (the event), `timestamp` (when it happened, ISO 8601 in UTC), `version` (1) and `data`. The data names the person by their id on the site and their email address, and the course by its id and title, with the few facts the event is about (an enrolment's id and date, an attempt's number, a certificate's number and dates, a purchase's amount). It never carries names, answers, scores or profile details.

```json
{
  "type": "course.completed",
  "timestamp": "2026-11-20T10:15:00.000Z",
  "version": 1,
  "data": {
    "person": { "id": "7f3c2b1e-5d4a-4e1f-9a8b-0c1d2e3f4a5b", "email": "sam@example.org" },
    "course": { "id": "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9", "title": "Fire safety" },
    "completedAt": "2026-11-20T10:15:00.000Z"
  }
}
```

## For the receiving system

Messages follow the Standard Webhooks specification, so libraries for it in most languages can check them. Each is an HTTPS POST of the JSON body with three headers: `webhook-id`, `webhook-timestamp` and `webhook-signature`. To check one:

1. Drop `whsec_` from the signing secret and decode the rest from base64: those bytes are the key.
2. Compute HMAC-SHA256, with the key, of `{webhook-id}.{webhook-timestamp}.{body}`, using the body exactly as it arrived, before parsing it. Encode it in base64.
3. Accept the message if any `v1,` entry in `webhook-signature` (they are separated by spaces) matches it, compared in constant time, and the timestamp is within five minutes of your own clock.
4. Use `webhook-id` to ignore a message already dealt with. A message can arrive more than once, and messages are not promised in order.

Answer with any 2xx code within 10 seconds, then do the work. The site doesn't follow redirects and reads at most 1 KB of the answer, which it ignores.

## How sending works

- Nothing is sent while a person waits. Each event is written to a queue, one message for each webhook that is on and asks for it, and sent from there: on Node.js half a second later, and every 15 seconds; on Cloudflare once the request that raised it has been answered, and by the hourly run. Retries due on a Cloudflare site go with the next request (at most once a minute) or at the hourly run, so on a quiet site they can be later than the schedule.
- Only a 2xx answer counts as delivered. Anything else, or no answer within 10 seconds, is tried again 5 seconds, 5 minutes, 30 minutes, 2 hours, 5 hours, 10 hours and 14 hours later: eight tries over about 31 hours. After that the message is given up, and can still be sent again from the log.
- A webhook that has failed every send for 3 days switches itself off. So does one whose receiver answers 410 Gone. It then shows on the dashboard's Actions, and in the list and its panel, until it is switched back on. While it is off, nothing is queued for it and what was waiting is not sent.
- Each webhook is sent at most 120 messages a minute; more wait for the next minute.
- Messages and the delivery log are kept for 30 days. A message still waiting is kept until it is sent or given up.

## What is stored

In the webhooks' own tables, made by one database change that only adds:

- `webhook_messages`: each message, with its exact body, the person it names (by id), where it stands, how many tries it has had and what the last one found.
- `webhook_attempts`: the delivery log, each try with its time, event, result in words, response code and how long it took. Never what the receiver answered.
- `webhook_state`: since when each webhook has been failing, and when and why it switched itself off.

The webhooks themselves are in the settings (section `webhooks`); their signing secrets are in the site's secrets, encrypted, under their own purpose.

Deleting a person cancels any message about them still to be sent and removes their email address from every message kept; `person.deleted` is then sent with their id only. The messages that named a person are listed in their own data download (Account, Privacy and my data).

## Security

Webhooks are built to OWASP ASVS 4.0.3 level 2, like the rest of the site. Sending a request to an address someone types is a way into the hosting's own network (server side request forgery), so most of this is about where the site will and won't send. The table maps each part to the OWASP API Security Top 10 (2023) and the ASVS requirements that apply; the test IDs prove each line.

| Part | OWASP API Top 10 (2023) | ASVS 4.0.3 | How it is met | Tests |
| --- | --- | --- | --- | --- |
| Receiving address | API7 Server Side Request Forgery | 5.2.6, 12.6.1 | https only; no user name, password or `#`; no IP address or name for this computer, a private, link-local (including the cloud metadata address 169.254.169.254), shared, reserved, documentation or multicast range, in IPv4 or IPv6 (and IPv4 inside IPv6); no `localhost`, `.local`, `.internal` or dotless names. Checked when saved. The one exception, for the tests' stand-in receivers, is a plain `http` address on this computer while the site itself runs on this computer; an `https` address on this computer is refused even then, in plain words ("That address isn't on the public internet, so this site won't send to it") | CM1, CM2, CM23, DX30 |
| Each send | API7 Server Side Request Forgery | 5.2.6, 12.6.1 | The name is looked up and every address checked before connecting. On Node.js the connection goes only to an address that passed, which stops DNS rebinding; on Cloudflare the check is made over DNS-over-HTTPS and fetch looks the name up again, so rebinding there is not caught | CM9, CM23 |
| Each send | API7 Server Side Request Forgery, API4 Unrestricted Resource Consumption | 12.6.1, 11.1.4 | No redirects followed; given up after 10 seconds; at most 1 KB of the answer read; at most 120 sends a minute per webhook | CM17, CM18, CM19, CM24 |
| Each message | API10 Unsafe Consumption of APIs | 9.2.1, 13.1.3 | Sent over https; nothing in the receiver's answer is used, stored or shown beyond its response code | CM16, CM19 |
| Each message | API2 Broken Authentication (of the site, to the receiver) | 2.9.1, 6.2.1, 6.2.5 | Signed with HMAC-SHA256 over id, time and body (Standard Webhooks), with a secret of 256 random bits made by the site; the time lets a receiver refuse a replay and the id a repeat | CM3, CM16, CM27 |
| Signing secret | (secrets) | 2.10.4, 6.4.1, 8.3.4 | Shown once; stored encrypted with the site's secret under its own purpose (v2/webhooks); afterwards shown only by its last four characters; never logged or put in the audit log; replaced with 24 hours' overlap; removed with the webhook | CM11, CM27, CM28 |
| What a message carries | API3 Broken Object Property Level Authorization | 8.3.1, 8.3.5 | The person's id and email address and the course's id and title only, never names, answers, scores or profile details; `person.deleted` carries only the id; a deleted person's pending messages are not sent and their email address is removed from those kept | CM12, CM13 |
| Settings pages | API5 Broken Function Level Authorization | 4.1.1, 4.1.3 | Only people who can change settings; absent while the release switch is off | CM10, CM30 |
| Settings pages | API6 Unrestricted Access to Sensitive Business Flows | 4.1.5, 1.6.2 | Every change previewed and recorded in Change history with undo; switching on needs a secret; Send a test event and Send again count against the rate limit | CM11, CM24, CM26 |
| Delivery | API6 Unrestricted Access to Sensitive Business Flows | 11.1.3, 11.1.6 | Each message claimed before it is sent, so two runs never send it twice; retries on a fixed schedule; a webhook failing for 3 days, or answered 410, switches itself off | CM20, CM21, CM22, CM25 |
| Everything | (logging) | 7.1.1, 7.1.2, 7.1.3, 7.2.1 | Every send in the delivery log with its result; every administrative change in the audit log with who made it; a webhook switching itself off audited as the site's own action | CM11, CM16, CM21, CM26 |
| Everything | API9 Improper Inventory Management | (none specific) | Every event described in the OpenAPI file's `webhooks` section, which a test checks against the events the code has | CM8 |

Requirements not met in full, with the reason: 12.6.1 asks for an allow list of the systems the site may send to; an administrator chooses the address, so the site instead refuses every address not on the public internet. 5.2.6 is met in full on Node.js and only partly on Cloudflare, for the reason above. 11.1.7 and 11.1.8 (alerts for unusual activity): a failing webhook shows in the list and its panel and, once it switches itself off, on Actions, but nothing alerts an administrator sooner.

## Who can and cannot

- With the Integrations package switched on, someone who can change settings can add, change, test, switch and remove webhooks; a user type without that permission cannot open the page, and without the hosting's switch nothing is queued or sent and every page answers "Page not found". Tests: CM10, CM30, CO2.
- A webhook's secret can be seen once, when it is made; it cannot be read again, as it is kept encrypted and audited without its value. Tests: CM11.
- The site can send events only to a public address; it cannot send to this computer or a private address once its own address is public, and it does not follow a redirect. Tests: CM23, CM17.
- A receiving system can be told about a person by their id and email address only; once the person is deleted it cannot be sent anything more about them except that they were deleted, by id. Tests: CM12, CM13.
