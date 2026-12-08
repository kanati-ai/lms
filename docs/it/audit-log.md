# The audit log

For security teams: what the audit log of a Kanati LMS site records, what it leaves out, who can read it, how its entries are protected and how long they are kept.

## What each entry holds

Every entry is one row in the database table `audit_events`:

- `occurred_at`: when it happened.
- `actor_kind` and `actor_id`: who did it. A person (shown by their email address), the installer, an add-on, or the site itself for its own scheduled work.
- `action`: what was done, as a fixed code such as `settings.change` or `person.view-as`.
- `target`: what it was done to, usually a name.
- `details`: further facts in JSON, such as the ids involved, the reason a Claude connection ended or how many records a clear-out deleted.

The site adds entries, and changes them only in the two cases under "How entries are protected".

## What it records

Administrative actions across the site, among them:

- Settings: every saved change and every undo. The entry names the section and the fields changed; the values before and after are in Change history.
- People and access: adding people, changing user types, deactivating and reactivating, deleting a person, imports, View as learner (each start and end), signing a device out, signing a person out everywhere, signing everyone out, a person's data downloaded (by an administrator or by the person), requests to delete an account, and the first administrator made by the installer.
- The second sign-in check: setting it up, signing in with a backup code, five wrong codes ending a sign-in, and each reset, whether from a person's page or the command line.
- Groups, courses, question banks, enrolments and reviews: creating, changing, publishing, archiving and deleting; uploading course packages; review decisions.
- Exams: arrangements for a learner, result changes, extra attempts and integrity reviews. An arrangement's entry records that a reason was noted, not the reason, which can be about the person's health; the reason itself is kept encrypted (see Personal data).
- Claude: each connection allowed (with the app's name and the address it returned to), each connection ended (with the reason), and drafts kept or discarded in the course builder.
- AI built into the site: saving or removing the AI provider's key. The key itself is never recorded.
- Learning record connections: made, revoked, and changes to forwarding.
- The site itself: moving to a new version (with the versions before and after), each data retention clear-out that deleted something (with counts), group rules adding or taking out people, resetting a demonstration site, and an add-on that failed or was refused something it did not ask for.

Views and downloads of people's personal data, each as one entry whose action starts `access.`:

- Opening a person's record (each tab, and each of their exam attempts), by an administrator or a group manager. Opening your own is not recorded.
- Opening the people list, a report, the learning records, the email log or the progress resets list.
- Showing a course's exam adjustment notes to its builders.
- Downloading any file that carries people's data: the people list, groups, a report, a person's learning record (file or PDF), the learning records, the terms and privacy acceptances, the email log and the progress resets. Downloading everything held about a person, and the list of purchases, keep their own entries.
- What Claude looks up through a connection: finding people, and a course's learners and progress.

Each names what was opened (a list or report by its name, a person by their id, how many people a download or a look-up held) and never the data itself. On the visitor demo nothing is recorded as pages open. These entries are left out of the changes shown on a person's own page.

A change Claude prepared is recorded under the person who checked and saved it. Change history marks it "prepared by Claude", and the audit entry's details carry the same change's number.

## What it leaves out

- Sign-ins. Each sign-in and each request for a sign-in link is kept separately, per person, with the device and browser but no network address (see Data retention for how long).
- Reading pages that show no personal data, such as settings and course content.
- Learners' own learning, which is kept in their learning records.
- Secrets. Keys and other secrets are stored apart from settings, so they never reach the audit log or Change history.

## Who can read it

People whose user type has the permission "See the audit log". Administrators have it; another user type has it only if an administrator gives it in the permissions matrix. **Audit log** is under Records in the administration menu.

The page shows the newest 100 entries, newest first, each with its date and time (UK time), who did it, what was done and to what. Older entries, and every entry's details, are read from the `audit_events` table in the database.

## How entries are protected

The site offers no way to edit or delete an entry. Two things change entries, both by design:

- Data retention deletes entries older than the period set for "Audit log".
- Deleting a person replaces their name and email address everywhere, the audit log included, with a placeholder such as "Deleted person" followed by the first eight characters of their id. The id in each entry's details stays, so the record of what happened is kept without naming them.

Anyone with direct access to the database can change the table. Limit that access to the people who run the hosting, and if an independent record is needed, copy the table to a system the site cannot write to, such as a log store of your own.

## How long entries are kept

Set by an administrator on **Data retention** (Settings, under Access and privacy), row **Audit log**: 6 months, 1, 2, 3, 5, 6, 7 or 10 years, or Keep. The starting value is 7 years. The site's scheduled jobs delete older entries once an hour, and record each clear-out that deleted anything as a new entry.
