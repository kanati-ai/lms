# Send feedback to Kanati

Staff send feedback from two places: Tell Kanati on the dashboard, for a quick report, and the page Send feedback to Kanati, under Messages in the administration menu, which adds a screenshot and lists everything the person has sent. Anyone whose user type has at least one administration permission can use both, whichever permission it is (an administrator, a course author or reviewer, a reporter); learners cannot, and nor can a group lead whose user type has no administration permission.

## Tell Kanati on the dashboard

A panel at the top of the dashboard, above Actions, in the accent's tint. It starts closed, as one line with an Open button; on a pre-release (a beta or a development build) it is marked Beta, says it is for beta testers and links to the beta tester guide at https://kanati.ai/beta/. Opened, the person picks Bug, Problem or Idea, writes a few words and sends, without leaving the dashboard; the reference appears in the panel and the box empties. Kanati replies to their email address. "Add a screenshot or more detail" opens the full page. Beside the form (below it on a phone), Your feedback lists their last three reports, with a link to all of them.

## What the person does

- Chooses what it is: a bug (something doesn't work), a problem (something is hard or unclear) or an idea.
- Writes what happened or what they would like. The hint asks them not to include learners' personal details.
- Can correct the page it is about. It starts as the page they came from, as an address on this site only and without anything after a `?`.
- Can add one screenshot (PNG, JPEG, WebP or GIF, up to 1.7 MB).
- Leaves "Kanati can reply to me at" ticked to get a reply and a copy of what they sent, or unticks it to send without their address.

## What is sent

The page lists it before anything is sent, and only these go:

| Field | Value |
| --- | --- |
| Kind | Bug, problem or idea |
| Message | Their words |
| Email | Their address, only when the reply box is ticked |
| Site | This site's address, such as `learn.example.org` |
| Version | The version of Kanati LMS the site runs |
| Page | The page it is about |
| Browser | The browser's own description of itself |
| Screenshot | The picture, if added |

Nothing else from the site goes: no learners, courses, groups or settings.

## What happens next

Kanati's receiving service (`https://install.kanati.ai/feedback`) keeps the report, gives it a reference such as `KF-12`, emails it to Kanati with replies going to the sender, and sends the sender a copy when they asked for a reply. It does not keep the sender's IP address and takes at most ten reports an hour from one address. It keeps each report for two years from when it was sent, then deletes it. The page shows the reference.

If the service can't be reached or refuses the report, the page says so in plain words, keeps what was typed and gives Kanati's email address instead.

## Your feedback

Each person sees the reports they sent, newest first, on the full page (all of them) and on the dashboard (the last three): the reference, the kind, when, the first words, and how Kanati says it stands, with Kanati's note when there is one. On the full page it is a list (`next-gen-look.md`, "The list pages"): choosing a report shows it in the panel beside the page, as What you sent, with its status, the person's words in full and Kanati's reply.

| Kanati's status | Shown as |
| --- | --- |
| new | Received |
| fixing | Being worked on |
| fixed | Done |
| wont-do | Not planned |

The site keeps a copy of each report for the person who sent it, with the check code Kanati gave it, encrypted with the site's secret. When the person opens the dashboard or the page, the site asks Kanati (`https://install.kanati.ai/feedback/status`) about any report not checked in the last five minutes, in one request with a four-second limit, sending only each report's reference and check code. If Kanati can't be reached, the last status known is shown. Removing a person removes their copies.

## For the hosting

| Setting | Effect |
| --- | --- |
| `KANATI_FEEDBACK=off` | The page explains that feedback goes by email and sends nothing |
| `KANATI_FEEDBACK_URL` | Sends reports to another address, for testing or for an organisation that runs its own receiver |

The receiving service is not part of this repository.

## Who can and cannot

- Every member of staff can send feedback to Kanati, from the dashboard or its own page; a learner cannot open the page. Tests: BW1.
- Each person can see the reports they have sent and how they stand; they cannot see another person's reports there. Tests: BW10, BW11.
- The person sending can see exactly what goes before it is sent; nothing else from the site, such as learners, courses, groups or settings, can go with it, and the report cannot carry other people's names or any secret. Tests: BW3.
