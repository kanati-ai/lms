# Data retention

For data protection officers: each kind of record a Kanati LMS site deletes automatically, after how long, when the deleting happens, and which records stay until someone deletes them.

## Who sets the periods

An administrator, on **Data retention** (Settings, under Access and privacy). They choose a period for each kind of record, press **Review and save**, check each change listed under **Changes** and press **Save**. The change is recorded in Change history. Undo there puts the old periods back, but it cannot bring back records already deleted.

The starting periods are suggestions only. Set each one to match the organisation's privacy notice.

Sign-ins and learning time have their own period, set on **Sign-in and sessions** under **Keep sign-ins and learning time for**, and shown on Data retention.

## The periods

Each period can be 6 months, 1, 2, 3, 5, 6, 7 or 10 years, or Keep (no automatic deleting). The email log must always have a period.

| Record | What it covers | Starting period | When the period is up |
| --- | --- | --- | --- |
| Learning records and certificates | A person's enrolment on a course, with its progress, exam attempts and certificates | 6 years after the person's last activity on that course | All of it is deleted |
| Accounts not used | Deactivated people who have not signed in, and whose account has not changed, for the period | 2 years | The account is deleted with everything held about it |
| Email log | Every email the site sent or tried to send, with its tries | 1 year after it was made | Deleted |
| Exam answers | The questions drawn for an exam attempt, each answer, and what was recorded during the exam | 6 years after the attempt was submitted | Cleared; the result and score stay |
| Review comments | Comments on draft courses, with what is attached to them, and the reviewers' references for each round | Keep | Deleted, counted from the end of their review round, with their files |
| Audit log | Administrative actions | 7 years | Deleted |
| Sign-ins and learning time | Each sign-in and sign-in link request, with device and browser; time spent on each course each day | 730 days | Deleted |

The last activity on a course is the latest of enrolling, starting, finishing, completing any item and any exam attempt.

For an unused account, the deleting is the same erasure as deleting a person, and goes further: the account row and the learning records kept under it go too. Any Claude connections the person had end first, each recorded in the audit log. Only the person's random id remains, in the audit log and as "who did it" on other people's records.

## Cleared without a setting

- Sessions that can no longer be used, and sign-in links and codes that have expired: every hour.
- The counts behind the limits on asking for sign-in links: after a day. They are kept as one-way hashes, never as the email address or network address.
- Accounts made by people signing themselves up who did not finish within 7 days, unless they already have a course.
- Apps that registered for a Claude connection and were never approved: removed a day later, when the next app registers.

## When deleting happens

The clear-out runs with the site's scheduled jobs once an hour. Each run deletes up to 5,000 learning records, 5,000 unused accounts and 5,000 exam attempts' answers, leaving any more for the next run, and all the email log entries, review comments and audit log entries that are due.

Each run that deletes anything adds an entry to the audit log, "Deleted records past their retention period", with how many of each kind.

The page's **Next clear-out** panel says how many records of each kind are due now, and **See what will go** lists up to 20 of the learning records and 20 of the accounts by name.

## Kept until someone deletes them

Records with no period stay until a person deletes them, or until the person they belong to is deleted. Among them:

- people's accounts, profile fields and group memberships, while the account is in use;
- groups, courses and their versions, and question banks;
- Change history, the record of every settings change with its values before and after;
- help requests and replies, notes administrators write about a person, notifications inside the site, terms and privacy notice acceptances, and copies of feedback sent to Kanati;
- files in file storage. The site never deletes uploaded files.

How deleting a person works, and what they can download about themselves, is in Personal data in Kanati LMS.

## Copies outside the site

Backups and copies of the database (the database provider's own, and any taken before an update) still hold records the site has since deleted, until those copies expire or are deleted. So do copies of emails kept by the email service. Account for both in the privacy notice.
