# Checking a webhook's signature

How a system that receives Kanati LMS webhooks checks that each message came from the site and was not changed on the way, with a worked example and code in Node.js and Python.

## What each message carries

A webhook is an HTTPS `POST` to the receiving address an administrator gave in **Tell other systems** (Settings, Integrations). The site follows the Standard Webhooks specification, so a library made for that specification can check its messages instead of the code on this page.

Each message has these headers:

- `content-type`: `application/json`.
- `user-agent`: `Kanati-LMS-Webhooks/1`.
- `webhook-id`: the message's id, `msg_` and 32 hexadecimal characters. It is the same on every try, including **Send again** from the delivery log.
- `webhook-timestamp`: when this try was signed, in whole seconds since 1970 (UTC).
- `webhook-signature`: one or more entries of the form `v1,<signature>`, separated by spaces.

The body is JSON with four fields: `type` (the event, such as `course.completed`), `timestamp` (when it happened, in ISO 8601 and UTC), `version` (1) and `data`. Each event and its `data` are described in the API reference, under webhooks.

## The signing secret

The site makes a signing secret for each webhook. It starts `whsec_` and is shown once, with a **Copy** button, when the webhook is first saved or when an administrator presses **Make a secret** or **Replace the secret** on the webhook's page. Afterwards the page shows only its last four characters and when it was made. Keep it as you would a password.

## Checking a message

1. Take the signing secret, drop its `whsec_` prefix and decode the rest from base64. Those bytes are the key.
2. Join the `webhook-id` header, a full stop, the `webhook-timestamp` header, a full stop and the body exactly as it arrived, before any parsing.
3. Compute HMAC-SHA256 of that text with the key, and encode the result in base64.
4. Accept the message if any `v1,` entry in `webhook-signature` equals your result, compared in constant time, and the timestamp is within five minutes of your own clock. Refuse it otherwise.
5. Use `webhook-id` to ignore a message you have already dealt with. A message can arrive more than once, and messages are not promised in order.

The body must be the raw text. Parsing the JSON and writing it out again can change spacing or the order of fields, and the signature will no longer match.

## A worked example

Everything below is made up for this page. The secret is not a real one, and the message was signed with the site's own signing code.

The signing secret:

```text
whsec_TUFERS1VUC1TRUNSRVQtRk9SLVRISVMtR1VJREUtMDE=
```

The headers:

```text
webhook-id: msg_2f8e0c4d6b1a4e3f9c7d5b3a1e0f2c4d
webhook-timestamp: 1795169700
webhook-signature: v1,X7vD4pLdh7TtIDbew7XkBiyvPYwqguLPDCyd58XJQic=
```

The body, exactly as sent (one line):

```json
{"type":"course.completed","timestamp":"2026-11-20T10:15:00.000Z","version":1,"data":{"person":{"id":"7f3c2b1e-5d4a-4e1f-9a8b-0c1d2e3f4a5b","email":"sam@example.com"},"course":{"id":"1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9","title":"Fire safety"},"completedAt":"2026-11-20T10:15:00.000Z"}}
```

The text that is signed is the id, the timestamp and the body joined by full stops:

```text
msg_2f8e0c4d6b1a4e3f9c7d5b3a1e0f2c4d.1795169700.{"type":"course.completed","timestamp":"2026-11-20T10:15:00.000Z","version":1,"data":{"person":{"id":"7f3c2b1e-5d4a-4e1f-9a8b-0c1d2e3f4a5b","email":"sam@example.com"},"course":{"id":"1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9","title":"Fire safety"},"completedAt":"2026-11-20T10:15:00.000Z"}}
```

HMAC-SHA256 of that text, with the secret's decoded bytes as the key, encoded in base64, is `X7vD4pLdh7TtIDbew7XkBiyvPYwqguLPDCyd58XJQic=`. It equals the `v1,` entry in the header, so the message is genuine. Changing one character of the body, such as the email address, gives a different result, and the message must be refused.

## Node.js

This uses only Node.js's own `crypto` module. `headers` are the request's headers with lower-case names, as Node.js gives them, and `rawBody` is the body as text.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function checkSignature(secret, headers, rawBody, nowSeconds = Math.floor(Date.now() / 1000)) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  const signatures = headers["webhook-signature"];
  if (!id || !/^\d+$/.test(timestamp ?? "") || !signatures) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > 300) return false;

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest();

  return signatures.split(" ").some((entry) => {
    if (!entry.startsWith("v1,")) return false;
    const given = Buffer.from(entry.slice(3), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

A receiver built on Node.js's `http` module reads the whole body before parsing it, checks it, answers at once and then does its work:

```js
import { createServer } from "node:http";

const SIGNING_SECRET = process.env.SIGNING_SECRET;

createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const rawBody = Buffer.concat(chunks).toString("utf8");
    if (!checkSignature(SIGNING_SECRET, req.headers, rawBody)) {
      res.writeHead(400).end();
      return;
    }
    res.writeHead(204).end();
    const message = JSON.parse(rawBody);
    // Ignore message.type you don't use, and a webhook-id you have seen before; then do the work.
  });
}).listen(8080);
```

With the worked example above, `checkSignature` returns true. It returns false when the body is changed, when the secret is wrong, and when the clock is more than five minutes from the timestamp.

## Python

This uses only Python's standard library (Python 3.9 or later). `raw_body` is the body as bytes, exactly as received.

```python
import base64
import hashlib
import hmac
import time

def check_signature(secret, headers, raw_body, now=None):
    msg_id = headers.get("webhook-id")
    timestamp = headers.get("webhook-timestamp", "")
    signatures = headers.get("webhook-signature")
    if not msg_id or not timestamp.isdigit() or not signatures:
        return False
    now = int(time.time()) if now is None else now
    if abs(now - int(timestamp)) > 300:
        return False

    key = base64.b64decode(secret.removeprefix("whsec_"))
    content = f"{msg_id}.{timestamp}.".encode() + raw_body
    expected = base64.b64encode(hmac.new(key, content, hashlib.sha256).digest()).decode()

    return any(
        entry.startswith("v1,") and hmac.compare_digest(entry[3:], expected)
        for entry in signatures.split(" ")
    )
```

`headers` must be read with lower-case names, or with a mapping that ignores case. It gives the same answers as the Node.js version for the worked example.

## While a secret is replaced

**Replace the secret** does not stop the old secret at once. For 24 hours every message is signed with both, the new one first, so the header holds two entries:

```text
webhook-signature: v1,iqhkiVCw8cSqE3ll8fOIU/xx6zTaZCj37JRlK/vUZNk= v1,X7vD4pLdh7TtIDbew7XkBiyvPYwqguLPDCyd58XJQic=
```

This is the worked example's message, signed with a second made-up secret (`whsec_TUFERS1VUC1ORVctU0VDUkVULUZPUi1HVUlERS0wMDI=`) as well as the first. The code above accepts it with either secret, because it accepts a message when any entry matches. Change the receiving system to the new secret within the 24 hours.

## Answering

- Answer with any 2xx code as soon as the message is checked, within 10 seconds, and do the work afterwards. Anything in the answer is ignored, and the site reads no more than 1 KB of it.
- The site follows no redirects. A 3xx answer counts as not delivered.
- Anything other than 2xx, or no answer within 10 seconds, is tried again 5 seconds, 5 minutes, 30 minutes, 2 hours, 5 hours, 10 hours and 14 hours later, each wait with up to a tenth added at random: eight tries in all, over about 31 hours.
- A webhook whose every send has failed for 3 days switches itself off. So does one answered `410 Gone`. An administrator can switch it on again.
- Each webhook is sent at most 120 messages a minute; more wait for the next minute.

## Testing your receiver

**Send a test event**, on the webhook's card and on its page, sends a message of type `webhook.test` straight away. Its `data` holds the webhook's `id` and `name` and a sentence saying it names nobody. It is signed like any other message and tried only once. The delivery log on the webhook's page (**Change and delivery log**) shows each try with its time, event, result and response code.
