# Personal data in Kanati LMS

A data protection summary: the personal data a Kanati LMS site holds, where it is held, what leaves the site and when, how long it is kept, and how people see and delete their own.

Each organisation runs its own site on hosting it chooses, so it decides where the data is held and how long each kind is kept. This page describes what the product does; the organisation's privacy notice says what it does with it.

## What the site holds

About each person:

- Their account: name, email address, user type, whether it is active, the groups they are in, manage or lead, and when they last signed in.
- Profile fields the organisation adds, such as a membership number. A field marked personal is encrypted with the site's secret.
- Sign-ins: each sign-in and each request for a sign-in link, with the device and browser but no network address. Each session, while it lasts, also holds the browser and the network address it came from.
- The second sign-in check, for user types that have it: the authenticator app's key, encrypted, and the backup codes, kept only as one-way hashes.
- Learning: courses they are enrolled on and their progress, time spent on each course each day, exam attempts with their answers and what was recorded during each exam, practice answers, SCORM, cmi5 and xAPI records, and certificates.
- Messages: the emails sent to them (subject and text, with sign-in links taken out), notifications inside the site, help requests and their replies, review comments, and feedback they sent to Kanati.
- Reviewing courses: what they attached to review comments and gave as references (files, pictures and links), spoken review comments, which are recordings of their voice, and the pages they ticked off as checked.
- What others record: notes administrators write about them, changes to their results and exam arrangements, and audit log entries by or about them. The reason noted for an exam arrangement (extra time, no time limit, another attempt) is encrypted with the site's secret, with a key of its own, as it is often about the person's health.
- Agreements: each version of the terms of use and privacy notice they accepted, and any request to delete their account.
- Claude: their Claude connections, changes Claude prepared for them and course-building jobs.

The site holds no passwords: everyone signs in with an emailed link. The counts behind the limits on sign-in requests are kept for a day as one-way hashes, never as email or network addresses.

## Where it is held

- The database: everything above. On the recommended route it is a PlanetScale Postgres database in the region chosen when installing; on any other host, wherever the organisation puts its PostgreSQL database.
- File storage: files people upload to courses, questions and review comments, recordings of spoken review comments, besides the logo and other branding pictures. On Cloudflare this is an R2 bucket, otherwise an S3 bucket or the server's disk (see File storage).
- The email service: the emails the site sends pass through it, and it keeps its own copies under its own terms.
- The host's logs. A Node.js server writes one line for each request: the method, the page's address, the status, the size and the time it took. On Cloudflare the settings file the installer writes switches on the Worker's logs, which Cloudflare keeps under its own terms.

## What leaves the site, and when

Only what the organisation switches on or a person chooses to send:

- AI built into this site, when an administrator turns it on: requests and the parts of the site's content and settings that answer them go to Anthropic through the organisation's own Anthropic account. Personal profile fields are never sent. How Kanati LMS uses AI covers this in full.
- Your own Claude app, when connections are switched on: what a member of staff's Claude looks up (names, email addresses, user types, groups and progress, limited to what that person may see) goes into their own conversation in Claude. How Claude connects covers this.
- Learning records, when an administrator sets up forwarding: learning records are copied to the organisation's own learning record store.
- Send feedback to Kanati: a member of staff's own words, the page, their browser's description, any screenshot they add, and their email address only if they tick the box to get a reply.
- Install statistics: counts in bands and version numbers, with no personal data (see Install statistics: every field a site sends).
- The check for new versions reads a public list and sends nothing about the site.

## How long it is kept

The organisation sets each period on Data retention. The starting periods: learning records and certificates 6 years after the person's last activity on the course; unused deactivated accounts 2 years; the email log 1 year; exam answers 6 years; the audit log 7 years; sign-ins and learning time 730 days; review comments kept. Records without a period, such as help requests, notes and files, stay until someone deletes them or the person is deleted. The full list, and when the deleting happens, is in Data retention.

## People's own data

- Seeing it: each person can download everything the site holds about them from **Privacy and my data** in their account, with **Download my data**. An administrator downloads the same file from the person's page. It leaves out secrets, other people's names and email addresses, and answer keys. Each download is recorded in the audit log.
- Deleting it: a person asks with **Ask for my account to be deleted**, and an administrator deletes the account from the person's page, typing their email address to confirm. Their name and email address are replaced by a placeholder ("Deleted person" and the first eight characters of a random id) everywhere, including other people's records and the audit log, and their certificates, help requests, notes, sign-in data, Claude connections and the rest are deleted. Their learning records are kept under the placeholder, with nothing linking them to the person, so reports and course figures still add up, and data retention deletes them in time like anyone's.
- Files a person uploaded are not deleted with their account, except recordings of their spoken review comments: their voice identifies them, so the recordings are deleted with the account (the comments' written words stay, under the placeholder). The pages they ticked off in reviews are deleted too.
- Spoken review comments are recorded in the person's own browser and sent only to the site. Nothing is turned into words by a speech service: the reviewer writes what they said.

Copies outside the site, such as database backups and the email service's copies, keep their data until they expire or are deleted.

## Protecting it

Encryption, sign-in, permissions and the audit log are described in the Security overview, and what the audit log records in The audit log. Every view and download of people's records, lists and reports is recorded there.

In the browser: the site keeps nothing about a person in the browser's own storage. The device keeps display choices only (light or dark, text size, menus open or closed, rows per page). Back leads to the page's parent, so no list of pages visited is kept; the tab's storage holds only where each page was scrolled to, by address, with no names. Signing out clears the tab's storage, keeping the display choices, and tells the browser to drop the copies of pages it kept (`Clear-Site-Data`). A session that ended another way (timed out, or signed out from elsewhere) is cleared the same way when the tab next shows the sign-in page.

In the server's memory: the bytes the site makes from its secret, from a value it encrypts or decrypts and from an authenticator key are overwritten as soon as they have been used. The language the site is written in cannot overwrite text, so a decrypted value shown on a page, and the site's secret as the host hands it over, stay in memory until the runtime reuses it.
