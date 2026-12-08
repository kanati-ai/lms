# Install statistics

The public list of every field a report holds, its purpose, legal basis, keeping and how to switch it off is `docs/statistics.md`. Report a problem, the other half of the decision, is not built.

## The page

Settings, Install statistics (`/admin/statistics`, for people who can change settings), in four groups. It is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"):

- What the site shares: "Send install statistics" (on unless switched off) and "Share more" (off unless switched on), each a row with a switch. Until an administrator presses "Confirm these choices", a row of its own in the group, the group says nothing is sent; confirming saves the switches as they stand and sends the first report. Afterwards a change to a switch is listed in the Changes panel ("Share more: Off becomes On") before it is saved, and the group says when the next report goes. Each save is one entry in the change history, with Undo. With `KANATI_STATISTICS=off` the switches are greyed out and the group says the hosting has switched statistics off.
- The next report: "See exactly what is sent" opens the whole report as the site would send it now, character for character, with its size in bytes; "What each part means" lists every field in plain words.
- Reports sent: the last 12, newest first, each with its date, its outcome (sent, turned down with the service's answer, or not reached) and, opened, exactly what was sent.
- Install number: the site's random number and "Reset install number". The number is made the first time the page is opened (recorded in the change history as made by the site); a reset is recorded as the administrator's change and can be undone.

## Set-up

"Choose what the site shares with Kanati" is the first step of Getting the site ready on the dashboard (`docs/features/dashboard.md`). Nothing is sent until it is done. Confirming sends the first report straight away, so it shows in Reports sent; it counts as done on a site whose hosting has switched statistics off.

## How it works

- Settings: the `statistics` section of the configuration model (`app/config/statistics.ts`): `on`, `more`, `install` (32 lowercase hexadecimal characters, or blank before the first) and `confirmed`. Claude can read it but not prepare changes to it.
- The report: `app/server/statistics.server.ts` builds it (`buildReport`) and turns it into text (`reportText`); the preview and the request use the same text. Sizes go through `band`; names must be plain (letters, digits and `. _ + -`, up to 60 characters). Add-ons are named only when Kanati publishes them; an organisation's own add-ons appear only as the feature `own-addons`.
- Sending: once an hour the scheduled jobs (`workers/app.ts` on Cloudflare, the hourly timer in `server/app.ts` on Node.js) call `statisticsJob`, which sends when the hosting allows it, statistics are on, the choices are confirmed and a week has passed since the last report sent (a day after one that did not go). It posts the JSON to `KANATI_STATISTICS_URL`, or `https://install.kanati.ai/site-report`, which answers 204. It is kept apart from the daily check for new versions, which carries nothing about the site.
- Share more: each request's time is counted into a band and any 500-range answer counted by its code, in memory (`app/server/statistics-samples.server.ts`); a browser error report counts as `browser`. Once a minute or so the counts are added to the database, only while statistics and Share more are on. A report gives the bands' 50th and 95th percentile times and the error counts, then the counts start again. Switching Share more off clears them.
- Environment: `KANATI_STATISTICS=off` (also `false`, `no` or `0`) switches both levels off whatever the settings say; `KANATI_STATISTICS_URL` points reports elsewhere for testing. The browser tests point it at a stand-in of their own.
- The visitor demo makes no install number and can send nothing, since it keeps no change a visitor makes.

## Who can and cannot

- Someone who can change settings can open Install statistics, choose what is shared, see the next report in full and reset the install number; a learner or a reviewer cannot open the page. Tests: T4.
- The site can send only the fields on the public list, with sizes as bands; it cannot send anything about the site's people, courses or words, and nothing is sent before an administrator confirms the choices or while statistics are switched off. Tests: BU1, BU2, BU3, BU4.
- Claude can read the statistics settings; it cannot prepare a change to them. Tests: CF4.
