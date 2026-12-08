# Send feedback to Kanati

What a feedback report from a Kanati LMS site holds, where it goes, what the site keeps of it, and how whoever runs the hosting switches Send feedback off with `KANATI_FEEDBACK`.

## Who can send it

Anyone whose user type has at least one administration permission, whichever it is. Learners, and group managers with no other permission, cannot. They send from **Tell Kanati** on the dashboard, for a quick report, or from **Send feedback to Kanati** under Messages in the administration menu, which also takes a screenshot and lists what will be sent. Nothing goes until the person sends it.

## What a report holds

Only these fields, as one JSON message:

| Field | What it holds |
| --- | --- |
| `kind` | `bug`, `problem` or `idea` |
| `message` | The person's own words, up to 5,000 characters |
| `email` | Their email address, only when "Kanati can reply to me at" is ticked; otherwise empty |
| `site` | The site's address, such as `learn.example.org` |
| `version` | The version of Kanati LMS the site runs |
| `page` | The page it is about: an address on this site only, without anything after a `?` |
| `browser` | The browser's own description of itself |
| `screenshot` | A picture, if one was added: PNG, JPEG, WebP or GIF, up to 1.7 MB |

The report also carries `feedback: 1` and `source: "site"`, which say what form of report it is. Nothing else from the site goes: no learners, courses, groups or settings. Both places ask people not to include learners' personal details.

## Where it goes

To Kanati's feedback service at `https://install.kanati.ai/feedback`, which answers with a reference such as `KF-12` and a check code. If the service cannot be reached within 20 seconds, or refuses the report, the page says so, keeps what was typed and gives Kanati's email address instead.

## What the site keeps

A copy for the person who sent it, so they can see their reports and how each stands: the reference, the kind, their words, the page, the check code (encrypted with the site's secret), and Kanati's latest status and note. The email address, browser and screenshot are not kept.

When the person opens the dashboard or the feedback page, the site asks Kanati at `https://install.kanati.ai/feedback/status` about any of their reports not checked in the last five minutes, in one request with a four-second limit, sending only each report's reference and check code. If Kanati cannot be reached, the last status known is shown.

Deleting a person deletes their copies.

## Switching it off

Whoever runs the hosting sets `KANATI_FEEDBACK=off`: as an environment variable on a Node.js server or container, or in the `vars` of the site's settings file on Cloudflare. Then:

- the dashboard shows no **Tell Kanati** panel;
- **Send feedback to Kanati** says that sending feedback from this site is switched off by its hosting, and gives Kanati's email address instead;
- the site sends nothing to Kanati's feedback service, status checks included.

There is no switch for it inside the site, so nobody signed in can turn it back on.

`KANATI_FEEDBACK_URL` sends reports, and the status checks, to another address instead: for testing, or for an organisation that runs its own receiver.
