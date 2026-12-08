# A person's page

Opened from the People list by the person's name. For people whose user type can manage people.

## Overview

- Name, email, user type, groups, status, when they joined and last signed in.
- Actions: edit name and email; enrol on a course; send a sign-in link; change user type; deactivate or reactivate.
- Warning signs: a course overdue, inactive on a course for 14 days or more, two or more failed attempts at an exam, access ending within 7 days.
- Figures: courses, completed, overdue, average exam score (latest attempt at each exam), time learning in the last 30 days, CPD hours this year.
- Courses, each with: open in the course's Learners page, change the due date, give another exam attempt, reset progress, remove from the course.
- Certificates, with their PDFs.

## Performance

- Strengths and gaps: the person's score in each topic across their latest attempt at every exam, beside the average for their group; topics under the exam's pass mark are marked, with published courses whose exams draw on those topics and that they are not on.
- Practice: knowledge check answers, the share right first time, and the share right by topic.
- Every exam attempt: exam, attempt number, when handed in, score, result, time taken (and whether time ran out), weakest topic, and its exact questions and answers.

## Activity

- Recorded from the day this is released (nothing earlier exists):
  - Sign-ins: when, the device and browser, and sign-in links asked for. No address or location is kept.
  - Time learning: time on course pages, counted only while the person is active (the page is visible and they have used it in the last minute), per course per day.
- Shown: a chart of time learning each week over the last 26 weeks, time and sessions per course with when last active, sign-ins, and the warning signs.
- Kept for 2 years, then deleted automatically. The period becomes adjustable when the Sign-in and sessions page is built. The privacy notice must say this is recorded.

## Notes and record

- Notes about the person, seen by administrators only, each with its author and date.
- Emails sent to the person: welcome emails and sign-in links.
- Changes administrators made to the person (from the audit log).
- Their whole record (courses, results, certificates, CPD hours) as a PDF, a spreadsheet and a file for AI.
- Data protection: export everything held about the person as a file; delete the person. See "Seeing and deleting a person's data" below.

## Seeing and deleting a person's data

The code is `app/server/personal-data.server.ts`.

### The export

The same file is downloaded by an administrator here and by the person from their account's privacy page. It holds every kind of record about the person: their account and activity, profile fields (personal ones included), terms accepted, requests to delete, groups they are in, manage or lead, sign-ins, sign-in methods and current sessions (browser and network address), whether a second sign-in check is set up, time learning, courses and progress, exam attempts, practice answers, SCORM and cmi5 attempts, xAPI statements, documents and launches, certificates, exam arrangements, changes to their results, what was recorded during their exams and the integrity checks on them, help requests and their replies, review comments and review decisions, what they attached to reviews and the pages they ticked off as checked, notes administrators wrote, emails sent to them, emails they turned off, learner settings, connected apps, changes Claude prepared for them, course-building jobs and drafts, feedback they sent, and the audit log entries by or about them.

It leaves out:

- Secrets: session tokens, sign-in links, passwords, the authenticator key and backup codes, launch tokens and connected apps' tokens.
- Answer keys: exam questions are given as shown, never with the right answers or marks, and the right answers a SCORM package or xAPI statement keeps beside the person's answers are taken out.
- Other people's personal data: who wrote a note, enrolled them, closed a request, queued an email or replied to a help request; other candidates named by an integrity check ("the same as another candidate"); a reviewer's note on an integrity check, which can name other candidates; and the audit log's details, which can name other people (the file gives what was done, when, and whether by them, a person, Claude or the site).
- Sign-in request counters, which hold only a one-way hash of the email address and last a day.

### Deleting

Deleting needs their email address typed to confirm and is recorded in the audit log as "Deleted person" with the first eight characters of their id, and their id in the details. Afterwards their account is shown everywhere as that placeholder.

Removed:

- Everything that lets them sign in or reach the site: sessions, sign-in methods, sign-in links waiting to be used, the second sign-in check, connected apps and their tokens, and the sign-in request counters for their email address. They are signed out at once.
- Everything about them alone: sign-ins, first and last sign-in, profile fields, notes about them, group memberships and management (and being a group's lead), email preferences, learner settings, their help requests with all the replies, terms they accepted, changes Claude prepared for them, their course-building jobs and drafts, feedback they sent, exam arrangements (which can hold health information), integrity checks on their attempts, emails sent to them (to any address they have had), xAPI statements, documents and launches about them, add-on records kept under their id or email address, the recordings of their spoken review comments (a voice identifies the person; the comments' written words stay, as other comments do), with their files deleted from storage, and the pages they ticked off as checked in reviews.
- Their certificates. A certificate exists to prove a named person's achievement; with the name removed it proves nothing, and its number, printed on copies already given out, would lead back to them on the public certificate check. The completion itself is kept on the course record. The person is told to download any certificates they want before asking for deletion.
- Their name and email address wherever someone else's record mentions them, including names and addresses they had before an edit: the audit log, emails to other people, help requests and replies, review comments and decisions (and being @mentioned), results changes, other candidates' integrity checks, exam arrangements, notes, closed requests to delete, a package's accepted checks and add-on records. Each is replaced by the placeholder. Names are matched as whole words, and names under three letters are not searched for.

Kept, under their id only, for a stated reason:

- Their learning records (courses and progress, time learning, exam attempts with their answers, what was recorded during exams, result changes, practice answers, SCORM and cmi5 attempts), so course figures, question statistics and reports still add up. The id is random and, once the account is renamed, nothing on the site links it to them. A name a SCORM package saved is taken out. The data retention settings delete these when their time comes, as for anyone.
- Who did something, on other people's records and in the audit log (for example who enrolled someone, wrote a comment, replied to a help request, published a course or changed a setting), so the record of what happened stays complete. It shows as the placeholder.
- The closed request to delete, as the record that the request was received and carried out.

### Unused accounts

The data retention clear-out (Settings, Data retention, "Accounts not used") removes each unused account through the same erasure: their Claude connections end first, each recorded in the audit log as done by the site, then everything above is removed or replaced. Unlike deleting a person, the account row and the learning records kept under it go too, as the setting says ("deleted, with their records"), so only the audit log and "who did it" on other people's records keep the id, as the record of what happened.

Not changed: site settings an administrator typed (such as a contact address) are configuration, and course content people wrote is not searched. If either names the person, change it in Settings or the course builder. Copies of feedback already sent to Kanati are held by Kanati, not the site.

## Resetting progress

Resetting a person's progress on a course clears what they have done since enrolling, so they take it again: pages and documents are no longer done, earlier exam and SCORM attempts no longer count (and no longer use up attempts), and a completed course becomes in progress. Every earlier record is kept, and the reset is in the audit log.

## How the page is laid out

The page is a detail page of the next-gen look (`next-gen-look.md`, "Detail pages"; tests in section DE). The top bar carries the person's name, with their user type and groups beside it, and their actions: Send a sign-in link, Edit, More and Enrol on a course, the one main button. More holds View as learner and the user type, with Deactivate last, under a fine line, in red words, still asking first. Under the trail, the summary gives their email address with Copy, Status, User type, Groups (each a link to the group's page), Joined and Last signed in as rows. The views are the shared segmented control. On Overview the figures are tiles: Courses (split into finished, under way, not started and overdue, with a key in words), Overdue, Average exam score (a half ring), Time learning in the last 30 days and CPD hours this year; then Courses, Certificates and Details as sections of rows. On a phone the page opens with the person's name and the same buttons. A group manager sees the same page with Send a sign-in link and Enrol on a course only, and Send a sign-in link alone on their own record. An exam attempt is laid out the same way: the bar names the person and the attempt, with when it was handed in and its result; tiles for the score and the questions right; then each question with the answer given and the right answer.

## Who can and cannot

- Someone who can manage people can open any person's page, its attempts and its downloads; a content manager, a reporter or a learner cannot open a person's page or download their record. Tests: Y11.
- Someone who can manage people can edit, deactivate, delete and sign out people whose user type is within their own rights; they cannot do any of these to someone whose type holds rights they do not have. Tests: BE5.
- Someone who can manage people can use **View as learner** for a learner, for 30 minutes, recorded in the audit log; they cannot view as a member of staff or as themselves, and nothing can be changed while viewing. Tests: AK2, AK1.
- A group manager can open the pages of people in their group, without administrators' actions; they cannot open anyone else's page, attempts or files, or delete or export everything about a person. Tests: Z7, Z9.
- A demo administrator can open a person's page and try changes to learners; they cannot delete a person or download their personal data. Tests: BG3.
