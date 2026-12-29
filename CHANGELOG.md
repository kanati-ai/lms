# Changelog

Every release of Kanati LMS, newest first, with the date it was released. Versions follow semantic
versioning: the first number goes up for changes that need an organisation to act, the second for new
features, the third for fixes. Work that is finished but not yet released is listed under "Unreleased".

## Unreleased

## 1.0.0-beta.5

### For administrators

- A CSV file made to be slow to read can no longer freeze the page it is imported on. Rows pasted from a spreadsheet are now read properly when every row has the same number of commas in its cells.

### For IT

- Papa Parse, which reads CSV files and pasted rows in the browser, goes from 5.5.3 to 5.7.2, which closes a published high-severity weakness (GHSA-2m3w-6mh6-8j3w).
- GitHub runs every unit test, every smoke test and the accessibility check on each change before it can be merged.
- Kanati's own test site takes each change as soon as it is merged, so every release has already run there.
- A release goes out from GitHub after one approval. Each of Kanati's own sites has its database copied first, and goes back to the version it had if its check fails.

## 1.0.0-beta.4

The integrations are switched on for every site.

### For administrators

- Five integrations, under Settings, Integrations: selling courses through your organisation's own Stripe account; letting another system, such as your online shop or HR system, enrol people and read their results with a key of its own; organisation sign-in, so people sign in with the login they already use at work; telling another system when something happens, such as a course completed; and hosting costs on the dashboard. Their pages show only to people who look after settings, and nothing happens until one is set up.
- Each integration has its guides, and each how-to has pictures of today's screens and a short video. A course's price is set on its Design screen, and a published course asks before its price changes.
- On the visitor demo the integration pages can be looked at but not used: every change on them says what it would do on a real site.
- A site's only active administrator can no longer be deleted or given another user type, so nobody is ever left unable to run the site.
- When two administrators move the same person between groups at the same moment, on a site that allows one group each, the second change is refused with a message to try again, so nobody ends up in two groups.
- A course title or a name that is a web address shows as plain text in emails and never becomes an email's button or link.

### For IT

- The Kanati installer switches the Integrations package on (`KANATI_INTEGRATIONS=on`) for every site it builds and every site it updates. A site installed another way switches it on in its hosting.
- The API is described in OpenAPI, with keys exchanged for 15-minute tokens (OAuth 2.0 client credentials), idempotency keys and results read in pages. Webhooks are signed as Standard Webhooks describes. Organisation sign-in uses OpenID Connect or SAML, with each email domain proved by a DNS record. The API reference and the integration guides are on the help site.
- Every release checks an integration journey before it goes out: another system enrols a person through the API and is told, by a signed message, when they finish.
- The site refuses to store or serve a file in a folder it does not use.

### Not yet done

- Managing people and groups through the API, ready-made Zapier, Make and n8n apps, SCIM, Open Badges and LTI 1.3 are planned, not built.
- Selling courses has been tested with Stripe's test mode; a real payment is made and refunded once this version is live.

## 1.0.0-beta.3

- A short tour of each main screen, offered once to everyone who uses it. Learners have Your Home and Taking a course; administrators the Dashboard, People and groups, Enrolling people, Reports and Settings; group managers Your group. Each is offered in a small card the first time a person opens that screen.
- How-to videos beside the guides. A guide with a video shows it above its steps, on its own page and in Help beside any screen, and the Guides page has a Videos tab. The videos and their captions play from Kanati's own video store, with no adverts, and nothing is fetched until Play is pressed. An organisation can switch the videos off in Help and support.
- A guide chosen from the Help panel opens in full without leaving the screen, and six course-building guides move from the administrators' guides to the course designers'.
- Pages stay quick at 100,000 learners: learner pages open in about 0.2 seconds, and the Dashboard, People, the reports and the spreadsheet exports finish in under 8 seconds with every name encrypted. The install guide says how many people can use a site at once on each database size.
- The administrator skill built into this version is Kanati's corrected one: Claude sends the person to Update now on the Dashboard to update the site, and a site that cannot reach Kanati gives Claude the same skill as Kanati's published copy.

## 1.0.0-beta.2

- One connection for life. A site the Kanati installer built is now updated, and taken back a version, from the site itself: people who look after settings see Update now on the Dashboard and in Settings, Site and branding, Version and updates. It opens Kanati's update page in the browser, where they sign in with a code, connect their hosting again and watch the update happen. Claude is no longer needed to update, so the installer is used once and then removed, and the site is the one Kanati connection a person keeps in Claude.
- Claude's skills are kept up to date between releases. Each site fetches Kanati's latest signed copy of the skills for its version once a day, sending only its version number, and uses it only when Kanati's seal holds; otherwise it uses the skills it came with. Connect Claude shows which copy is in use.
- An administrator's Claude now knows the eight jobs that get a brand-new site ready, in the Dashboard's order, which of them it can prepare for checking and saving, and which are done on the page.
- A new site's administrators land on the Dashboard after signing in, where the set-up jobs are, until those jobs are done. Everyone else lands where they did before.

## 1.0.0-beta.1

The first public version of Kanati LMS, a learning management system for organisations that train their own staff, members or customers. It is a beta: ready for real use, though screens and features may still change before 1.0.0. Everything below is in this version.

### For learners

- Sign in with a link emailed to you or a passkey, with no password to remember, or with your organisation's own work login where the site has it set up.
- Home names your next lesson, how many lessons are done and when you will finish, with anything waiting on you listed under Actions.
- Before a course starts, up to three quick questions make your plan: your role, what you already know (a short check can skip the modules you know) and a time for a reminder. The plan gives a finish date at a steady pace.
- A course is made of modules and lessons: pages with text, pictures, tables and video, worked examples, branching scenarios, slides, audio, documents and course packages, with knowledge checks along the way and an exam at the end. Each lesson ends on Lesson done, and Done for today takes you back to Home.
- Evidence tasks take photos, PDFs or documents and a note, from a phone or a computer. Live sessions can be booked, added to your calendar and cancelled until they start.
- Exams can be timed and drawn differently for each person, and can show your results by learning outcome, each linking back to what teaches it.
- After a course, short follow-up quizzes a week and a month later, and at three and six months for what fades fastest, help it stay with you. They never change your certificate.
- Learning lists what is left to do, Catalogue the courses you can take and Record what you have finished, with certificates anyone can check by QR code and downloads as a PDF or spreadsheet.
- Help is on every page: ask a question and see the replies, short hints beside the harder parts of a page, guided tours and written guides.
- Notifications on the site and by email, each email one you can turn off, apart from security notices. You can download your own data and ask for your account to be deleted.
- Works on a phone, a tablet or a computer, in light and dark, by keyboard and with a screen reader.

### For course designers and reviewers

- The course builder has one Design screen: the course's modules as cards, items dragged in from a bar, and each item edited in a pop-up beside a live preview of what learners will see.
- Course home sets out the goal at work, the learning outcomes (with advice where an outcome can't be seen happening), the level and who the course is for. The Outcome map shows each outcome against what teaches, practises and tests it, with the gaps in words.
- Course size (Quick, Standard or In depth) sets sensible lengths for lessons and modules, how many outcomes and when follow-up quizzes come.
- Course look: the site's colours, a ready-made colour scheme or your own (saved for every course), a logo, a background, and an icon and cover from built-in pictures, drawn by Claude or uploaded.
- Questions are kept in question banks, with versions, and written in the test's own pop-up. An exam can set a pass mark for each outcome. Papers differ from one candidate to the next, each attempt is recorded, and answer patterns are checked afterwards to flag attempts for a person to look at, never to fail anyone on their own.
- SCORM 1.2, SCORM 2004, cmi5 and xAPI packages play inside a course, and each is checked for accessibility and safety when it is uploaded.
- Checks lists what to fix before review. Find and replace, Undo and Redo, Change history, templates, copies, versions and a recycle bin that keeps deleted courses for 30 days.
- Review in rounds: reviewers comment on any item, or on an area of a picture, reading the whole course on one page or as a learner page by page. The designer replies and asks questions, and a comment is marked done when the place it is about changes. A course can also need a final sign-off by a named approver, as the site's settings require.
- Build it yourself, with the coach or with your own Claude: Claude works only from the course's own sources and sends drafts that change nothing until you keep them, and Keep all can be undone. A reviewer's Claude can draft comments for one review. Claude is briefed for your role, and anything it sends that looks like a conversation or holds personal details is refused.

### For administrators

- The dashboard opens on Actions, the key figures and the site's activity by week, month, quarter or year.
- People: add one person or import many from a spreadsheet, checked row by row with undo; a page for each person with their learning, exam attempts and activity; view the site as a learner.
- Groups with leads and managers, filled by hand or by rules on profile fields of your own. User types decide who may do what, with a grid of permissions.
- Enrol people and groups with due dates; give one person more time, another attempt or a later date; reset progress; certificates that expire.
- Evidence to mark and Live sessions, for accepting evidence and recording who attended.
- Reports on enrolments, progress, completions and scores, by course, group and date, exam results by topic and outcome, and every learning record, downloadable as a spreadsheet, a PDF or a file for AI.
- Help requests in one place; every automatic email with its own switch and wording; an email log with resend, and a daily limit so a fault cannot run up the email bill.
- Branding from one main colour, a logo, a sign-in picture and a tab icon, carried into emails and certificates; labels in your organisation's own words; the site at your own web address.
- Sign-in and sessions settings, multi-factor authentication always on for anyone with administration rights, security alerts, terms and privacy notices with a record of who accepted which version and when, data retention, Change history with undo, and an audit log.
- Connect your own Claude to look things up and prepare changes; nothing changes until you check and save it on the site.
- New versions are announced on the site with their notes; Send feedback to Kanati reports a bug, a problem or an idea.

### For IT

- Runs on Cloudflare with a PlanetScale database (the recommended route, installed by the Kanati installer in Claude or by one command run stage by stage), or on any server with Node.js 24, PostgreSQL 15 or later, file storage and email, with the same behaviour.
- Built to OWASP ASVS 4.0.3 level 2 and WCAG 2.2 AA, with the proof requirement by requirement in `docs/security/level2/` and `docs/accessibility/wcag-2.2-aa.md`.
- People's names, email addresses and results are encrypted at rest, every connection is encrypted, every script runs under a strict content security policy, and refused sign-ins, refused requests and limits reached are logged as security events.
- The Integrations package, available where the hosting sets `KANATI_INTEGRATIONS=on`: single sign-on (OpenID Connect or SAML), an API described in OpenAPI with OAuth 2.0 keys, signed webhooks, selling courses through the organisation's own Stripe account, and hosting costs on the dashboard.
- Each site has its own xAPI record store and can forward a copy of every record to another.
- Add-ons and skins, available where the hosting sets `KANATI_ADDONS=on`.
- Sites learn of new versions from a signed release list, and updates copy the database first and put it back if the new version fails its checks.

### Not yet done

- Planned for later: end dates for accounts, merging duplicate people, enrolment codes, a file library and announcements.
- Selling courses is built and tested on the site, but not yet tried against Stripe itself.
- A staff sign-in ends 12 hours after it began, whatever the activity: the one WCAG 2.2 AA point not met, by decision, as the accessibility statement explains.
