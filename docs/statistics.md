# Install statistics: every field a site sends

Kanati LMS is installed by organisations on their own hosting, so its makers cannot see how it is used or where it goes wrong. Once a week each site can send Kanati a short report of counts and versions. This page lists every field that report can hold. A field is added here, and named in the release notes, before any site sends it.

## When a report is sent

- The first as an administrator confirms the choices, then once a week by the site's scheduled jobs, to `https://install.kanati.ai/site-report`, Kanati's own service. No third-party analytics service receives it.
- Only once set-up is finished: set-up's first step, "Choose what the site shares with Kanati", opens Settings, Install statistics, and nothing is sent until an administrator has confirmed the choices there.
- On by default. "Share more" is off until an administrator switches it on.
- The page shows the next report exactly as it would be sent ("See exactly what is sent") and the last 12 reports sent, each with its date, its outcome and its text.

## The weekly report

- `report`: which form of report this is. Always `1`.
- `install`: the site's install number, 32 random characters (0 to 9 and a to f). It is made when the site first needs it and says nothing about the site. An administrator can reset it; the reset is in the change history, and later reports cannot be linked to earlier ones.
- `version`: the version of Kanati LMS the site runs, such as `0.8.0`. A development build gives the version it is built on with `-dev` added.
- `hosting`: `cloudflare`, `node` or `other`.
- `database`: `postgres` or `other`.
- `learners`, `courses`, `groups`: how many, each as one of the bands `0`, `1-99`, `100-999`, `1000-9999` and `10000+`. Never an exact number. Courses are those that are not templates or archived.
- `features`: the names of the features switched on, from this list: `update-check`, `self-sign-up`, `one-group-each`, `group-leads-manage`, `profile-fields`, `own-user-types`, `claude-connect`, `ai`, `demo-site`, `package-hold`, `help-requests`, `first-visit-tour`, `starter-courses`, `support-phone`, `live-chat`, `forum`, `own-skins` and `own-addons`.
- `addons`: each add-on switched on that Kanati publishes, as its id with a full stop for the slash (such as `kanati.example`) and its version (such as `1.2.0`). An organisation's own add-ons are never named, because their names could say whose site it is; that any are switched on is given by the feature `own-addons`.

## With Share more

- `more.responseMs`: how quickly pages answered since the last report, in milliseconds: `p50`, the time within which half answered, and `p95`, the time within which 95 in 100 answered. Each request is only counted into a band of times as it finishes; nothing else about it is kept.
- `more.errors`: how many errors of each kind since the last report, as counts by kind: `http-500` to `http-599` for pages the site could not give, and `browser` for errors reported by a browser. No words from any error are sent.

## Never sent

The site's name or web address, the organisation, anyone's name, email address or record, course titles or content, anything a person typed, and any password, key or other secret. Names in a report are only letters, digits and `. _ + -`, up to 60 characters.

The daily check for new versions (`docs/features/updates.md`) is separate. It carries nothing about the site, and switching statistics off never stops it.

## Purpose, legal basis and keeping

- Purpose: to improve the product, by seeing how many sites there are, which versions they run and where problems cluster. The figures are used for nothing else.
- Legal basis: since the Data (Use and Access) Act 2025, the UK's electronic communications rules (PECR, Schedule A1, paragraph 5) allow information to be collected from a device without consent when its only purpose is improving the service, with clear information and a simple, free way to object. This page, the Settings page and the switch are that information and that way. The report is made to hold no personal data, and Kanati's service drops the sender's IP address on arrival and never logs it.
- Keeping: Kanati keeps each report for 12 months, then only the totals. The totals are published.

## Switching it off

- An administrator: Settings, Install statistics, switch "Send install statistics" off and press Save. "Share more" can be switched off on its own.
- Whoever runs the hosting, for a site nobody can click into: set the environment setting `KANATI_STATISTICS=off`. Both levels are then off whatever the settings say, and the page says so.
- `KANATI_STATISTICS_URL` sends reports somewhere else instead, for testing.
