# Logs and security alerts

For IT and security teams: what the server writes to its log, what it never writes there, how security events are recorded, and how the site raises alerts. The site's own records (the audit log, sign-in history, the email log and the logs kept for connected systems) are described in Audit log.

## Where the log goes

The server writes its log to the hosting's own log service, kept apart from the site's database and code:

- on Cloudflare, to Workers Logs, which keeps it for 3 days on the free plan and 7 days on a paid one;
- on a server or container of the organisation's own, to standard output and standard error, for the container platform or service manager to collect and keep.

From there it can be sent to the organisation's own monitoring system with the host's tools (Cloudflare's Logpush, or the container platform's log forwarding). On Cloudflare, the platform's own record of each request is switched off (`"invocation_logs": false` in the site's `wrangler.jsonc`), because it holds the full address of each request; the site writes its own record of each request instead.

## One format

Every record is one line of JSON, in the same shape on every host:

```json
{"time":"2026-11-27T10:15:02.114Z","level":"warn","event":"sign-in.refused","reason":"sign-in link: INVALID_TOKEN","method":"GET","path":"/api/auth/magic-link/verify","status":302,"person":null,"source":"9f2c41d07a1b6e33"}
```

- `time` is UTC, `level` is `info`, `warn` or `error`, and `event` is a short name such as `request`, `sign-in.refused` or `error.page`. The other fields depend on the event.
- Values are written as JSON, so a line break or anything else a visitor sends stays inside its value and cannot start a line that passes for a record of the site's own.

## What is never written

Before a record is written, every value is cleaned:

- addresses keep their path only: the query, which carries a sign-in link's one-time code, the words someone searched for and any email address used to filter a list, is never written;
- an email address anywhere in a value is written as `[email]`;
- the value of any field named like a secret (password, secret, token, access key, cookie, authorisation, signature, one-time password, email, the recipients of an email) is written as `[hidden]`, as is a value the database reports as clashing, and the code in a `Bearer` or `Basic` credential;
- a long random code in a path, and the session of a course launch, are written as `[hidden]`;
- people are written by their account id, never their name or email, and where a request came from by a short tag made from its address with the site's secret, never the address itself.

The development email sender, which writes emails to the log instead of sending them, refuses to run on a live site.

A proxy or load balancer in front of a server of the organisation's own keeps its own access log, which the site cannot see. Set it to leave out the query of each address, as the site's own log does, or to keep no access log.

## Security events

These are recorded, with when, who (the account id, if anyone was signed in), what (the event and its reason), the page and the answer's status, and the source tag:

- `sign-in.succeeded`: every sign-in, by emailed link, an organisation's own login service or the visitor demo;
- `sign-in.refused`: a sign-in link that did not sign anyone in (unknown, already used, run out, or refused for the person), a wrong code at the multi-factor authentication check, and a sign-in refused by the checks on an organisation's own login service;
- `access.refused`: any page or action refused because the person is not allowed it or must sign in (an answer of 401 or 403), and any change refused because it came from another website;
- `input.rejected`: any form or request refused because what was sent was not acceptable (an answer of 400, 405, 413, 415 or 422);
- `limit.reached`: the first request past one of the site's limits in each period (sign-in emails, sign-in links, connections, course launches and the like), with the limit's name but not the person or network it counts;
- `exam.flagged`: an exam attempt flagged by the integrity checks.

Events are found in one place for each host, from each request and its answer, so every page and action is covered without each one having to record its own.

## Errors

Every error is recorded in the same format, and the visitor sees plain words with nothing technical:

- an error in a page or action is recorded as `error.page` and the site's error page is shown;
- an error that escapes everything else in a request is recorded as `error.request` and answered with a plain page, on both hosts;
- on a server of the organisation's own, a database connection that fails while waiting in the pool is recorded as `database.connection` and replaced, instead of stopping the server; a promise refused with nobody listening is recorded as `error.unhandled` and the server carries on; an error thrown with nobody to catch it is recorded as `error.unhandled` and the server stops, for the host to start it again;
- on Cloudflare, a scheduled run that fails is recorded as `scheduled.run`.

## Security alerts

Administrators set the alerts in Settings, under Access and privacy, on **Security alerts**:

- for each kind of event (refused sign-ins, refused pages and actions, rejected entries, limits reached and flagged exam attempts), how many in an hour raise an alert, or 0 for none. To start with: 20 refused sign-ins, 50 refused pages and actions, 200 rejected entries, 5 limits reached and 5 flagged exam attempts;
- who is told: any of the people who can see the audit log. With nobody chosen, every administrator is told.

When a count passes its number within an hour, the alert is raised once for that hour: the people told get an email with fixed wording that cannot be switched off, and the audit log records the alert with the count. The page lists the ten most recent alerts. Changes to the alerts are kept in Change history and can be undone, like every other setting. The visitor demo counts nothing and sends no alerts.
