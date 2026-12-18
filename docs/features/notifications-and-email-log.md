# Notifications and email log

The page sits under Messages in the administration menu and needs the "Change settings" permission. It has two tabs: the emails the site sends, and the email log.

## Emails the site sends

Every email the site sends automatically, grouped by who receives it, with when it is sent, whether people can turn it off for themselves, an on/off switch and a link to edit it.

| Email | Sent when | On at first | People can turn it off at first |
| --- | --- | --- | --- |
| Welcome | When an administrator sends welcomes from People (edited in People settings) | Always, when sent | No |
| New course for you | When someone else, or a group's courses, enrols a person | On | Yes |
| Due soon | A set number of days before a due date (7 at first), once per due date | On | Yes |
| Overdue | Once a due date has passed, then every set number of days (7) up to a set number of times (3) while still overdue; can copy the person's group leads into the last one | On | No |
| Lesson reminder | Only to learners who chose a time in their plan for a course (`learner-plan.md`): on working days from that hour, once a day, naming their next lesson, its minutes and the date their plan finishes; not on a day they have already done a lesson; stops when they finish | On | Yes |
| Follow-up quiz | About a week and a month after someone finishes a course, and 3 and 6 months after for outcomes that fade quickly (`learner-plan.md`), once on the day each falls due | On | Yes |
| Exam result | When an exam attempt is marked: passed or not, with the score and results by topic when the exam shows them | Off | Yes |
| Certificate ready | When a certificate is issued, with the certificate attached as a PDF | On | Yes |
| Certificate expiring | A set number of days (30) before a certificate expires, for the latest certificate on that course | On | Yes |
| Group lead welcome | When an administrator sends group lead welcomes (edited in Groups settings) | Always, when sent | No |
| Weekly group summary | Mondays from a set hour (8am, UK time), to group leads and group managers: who in their groups is overdue or due in the next 14 days; not sent when nobody is | On | Yes |
| Please review | When a course is sent for review | On | No |
| Changes asked for | When every reviewer of a round has decided and changes were asked for, to the person who sent the round, with the round, how many comments are open, each reviewer's decision and note, and a link to the review; also in their notifications | On | No |
| Approved, ready to publish | When every reviewer of a round has approved, to the person who sent the round, with each reviewer's decision and note and a link to publish; also in their notifications | On | No |
| Weekly admin summary | Mondays from a set hour (8am), to staff who can manage people: the dashboard's "Needs your attention" in words; not sent when nothing needs them | Off | Yes |
| Sign-in link | When someone asks to sign in. Always on: it is how people sign in | Always | No |
| Security notice: email address changed | When someone's email address is changed, to the old address: who changed it and when, without the new address | Always | No |
| Security notice: Claude connected | When someone allows Claude to work for them: which app, and the address it went back to | Always | No |

- The tab and each email's page are settings forms of the next-gen look (`next-gen-look.md`, "A settings form"; tests DC10 and AF1 to AF3). On the tab each audience is a group, and each email a row: its name, what it is and when it is sent (and whether people can turn it off) on one line under it, then its switch and Edit. An email that is always sent says "Always on" in place of a switch. The Welcome and Group lead welcome rows have Edit only. The daily limit is a row of its own, and Sent from and the last 30 days are rows under the form.
- Switching an email on or off, or changing the daily limit, saves nothing by itself: the row is marked, the bar counts the changes and the Changes panel lists each ("Exam result: Off becomes On") before Save. One Save stores the emails, the add-ons' emails and the limit, each in its own entry in Change history, and Undo puts back all of them. The limit is checked first, so a refused limit saves none of the switches. Earlier the switch saved at once; it is now held like any other setting so a slip of the finger is seen before anyone stops getting an email.
- Editing an email shows its timing, as rows (for the overdue email, Repeat every and Times at most), its switches, its subject and message with the details it can fill in (placeholders, such as `{course}`), and what a sample person would receive, which follows the subject and message as they are typed. Changes are listed before saving, saved with the change history and can be undone. "Put back the original wording" puts the wording the site came with into the form, where it is listed as a change to check and save; it cannot be pressed while the wording is already the original. Unknown placeholders are refused, on the row and in the Changes panel. The sign-in email must keep its `{link}`.
- The page still works before its scripts load: Review and save shows the changes to check with Save and Cancel, and Put back the original wording shows the original as a change to check.
- "Send me a test" sends the email, filled in with sample details, to the administrator. "Send me every email as a test" sends one of each email that is switched on.
- Each email's page lists its recent sends, grouped as they went out.
- Replies go to the site's support email (Settings) when one is set.
- Security notices have fixed wording and cannot be switched off or edited, so nobody who has taken over an account or the site's settings can silence one. They show in the email log and on the person's page like any other email.

## How the emails read

Every email shares one layout and one house style, so they read as a set. The standard wording follows these rules; an administrator's own wording is used as written.

- The subject says what the email is about in sentence case, under 78 characters. It names the site only when the email is about the site itself: signing in, a welcome, the weekly admin summary and security notices.
- The text opens with "Hello" and the person's first name, then the key fact. The sign-in email has no greeting, because it can go to an address with no account.
- Only the site's own links ({link}, {courseLink} and the other placeholders ending in "Link") become links, or a button when one stands alone in its paragraph. A name or a course title that is a web address is shown as text, so it can never become the email's button (rule J14).
- A short line ending in a colon (two to six words, at most 40 characters) just before a link on its own line gives the button its words: "Carry on where you left off:" becomes a button saying "Carry on where you left off". The line stays in the plain-text version, above the address. A longer line is kept as written and the button takes its standard words, such as "Open the course".
- There is no sign-off. The foot of every email gives the site's name and address and why the email came: emails people may turn off link to their Notification preferences, security notices say they are always sent, welcomes say an account was set up for them, and the rest say they have an account on the site.
- Plain British English, no exclamation marks and no long dashes.
- `{contact}`, available in every email, is the site's support email, or "the people who run" the site when none is set. The overdue email tells people to contact it if they need more time.
- A hidden preview line, which mail apps show beside the subject in the inbox: the first paragraph after the greeting.
- A plain-text version with the same words, every link written out in full and the same foot.
- The layout is tables with inline styles, at most 560 pixels wide (Outlook on Windows included), with every colour set so a mail app's dark mode cannot leave dark words on a dark ground, the logo given a text alternative, links in a colour that reads on white, and the button keeping its size in Outlook.

Changing the standard wording does not change wording a site has already saved. Saving any email's switch or wording stores the whole section, so such a site keeps the wording it had until "Put back the original wording" is used for each email.

Every email is written to these rules, in both looks.

## Email log

- The log is a list on the list pattern (`next-gen-look.md`, "The list pages"). Above it a strip counts the emails the search and the other filters leave by where they stand (Sent, Waiting, Failed, Not sent), in the period chosen; pressing a part shows only those, and pressing it again shows them all. While any have failed, the tools row offers to try every failed one again.
- A list of every email, newest first, 50 to a page: which email, who to, when, its status (Sent, Waiting, Failed, Not sent with the reason) and who sent it (automatic, the person who asked to sign in, or the administrator who sent it). The log keeps its newest-first order. On a phone each row is the email over who it went to and when, with its status at the right.
- Filters: search by name or email address (whole words of a name; any part of an address as the log keeps it), status, email, group and period (7, 30, 90 or 365 days). The list downloads as a spreadsheet.
- Choosing an email shows it in the panel beside the log: what happened (each try and its answer from the email service), the likely cause in plain words (such as a mistyped address), how its batch went, and the email as it was sent, with Correct the email address and Send again. What is chosen is in the address (`?sel=`); an earlier address that opened an email with `?open=` is taken to the same email chosen.
- Ticking emails turns the panel into Send again for all of them, or for every email that matches on every page with "Select all" (up to 500 at a time). Sign-in emails are never sent again.
- The log keeps 12 months. Sign-in emails are logged without their link, so the log can never be used to sign in as someone.

## Elsewhere

- Dashboard: the overdue card's panel shows when each person was last reminded or that their email failed. For the people ticked, "Remind them" shows the overdue email and how many it goes to, then sends it under the administrator's name; "Email their group leads" sends each of their group leads the weekly group summary now.
- Dashboard, a deadline: "Remind" sends the Due soon email now to those due who have not started, or to everyone still to finish, under the administrator's name, after showing it. Anyone reminded about that course in the last 24 hours is left out, as is anyone who turned Due soon emails off where the site lets them (logged as not sent); the daily limit holds (`dashboard.md`, "Reminding people before a deadline").
- A person's page has an Emails tab: the emails sent to them and the ones they have turned off, linking to the log.
- Learners choose, under Notification preferences in their account, which emails they get, among those switched on that people can turn off; the weekly group summary only shows to group leads and managers, and the weekly admin summary only to staff who receive it. The page says which emails they always get. An email someone has turned off is logged as "Not sent: turned off by them".

## Sending

All emails go through one queue, checked every 15 minutes on Cloudflare (each time the site's timer runs) and every 20 seconds on Node.js, each run sending as many as it can (below, "How fast emails go"). Every five minutes the site looks for emails that are due (new enrolments, due dates, results, certificates, weekly summaries) and queues each one only once: a person never gets the same reminder twice. Emails are filled in when they are sent, with the wording current then. A deactivated person, or an email switched off after it was queued, is not sent and is logged with the reason. The sign-in email is sent straight away and then logged.

A daily limit (1,000 automatic emails a day unless an administrator changes it, between 50 and 100,000, on the Emails the site sends tab) guards against a fault or a mistake running up the email provider's bill. Once a day's limit is reached (counted from midnight UTC), further automatic emails wait in the queue and go the next day; none are dropped. Sign-in links are not counted and never held back. The tab shows how many have been sent today. Changing the limit is listed in Change history and can be undone.

### How fast emails go

Each run of the queue sends as many due emails as it can, instead of at most 50. A run stops at the first of: nothing more is due; a minute has passed (15 seconds on Node.js, whose runs come every 20 seconds); 1,000 have gone; the daily limit is reached; or the email service says it is sending too fast or that its daily quota is used. On Cloudflare's usual 15-minute schedule that is up to 4,000 an hour, so 10,000 reminders take about two and a half hours where the daily limit allows (they took 50 hours at 50 a run).

- "Sending too fast": the email being sent and the rest the run had picked up go back in the queue untouched, due at once, with no try counted, and the run stops. The next run sends half as many as this one managed (never fewer than 10), and each run after that goes well doubles it, back to the full amount. Notifications says "The email service asked the site to send more slowly at 10:42, so it is sending fewer at a time and building back up." for an hour after.
- "Daily quota used": nothing more is sent or tried, by the timer or by any page, until midnight UTC. Notifications says "Sending is paused until tomorrow: the email service says today's sending allowance on its account is used. The waiting emails go from midnight (UTC)."
- Nothing is sent twice: each email is claimed before it is sent, a run stops between two emails when its time is up, and what it claimed but did not send goes back in the queue (tests DL8 and DL12).
- When emails are waiting, the email log and the Daily limit on the Emails the site sends tab say how many, any pause and its reason, and roughly when they will all have gone: "At the current pace (about 4,000 an hour) and the daily limit of 1,000, they will all have gone by about 10 December 2026." The pace is the last run's most (less if it ran out of time) times the runs an hour of the site's schedule; the daily limit is named only when it is what holds them back.
- A reminder from the dashboard that will not all have gone within the hour, because it is big or because many emails are waiting before it, says "Reminder queued for 10,000 people." with how many are waiting, any pause, when they will have gone and that the email log under Notifications shows how far sending has got. A smaller one reads "Reminder sent to …" as before. Sending the welcome email from People or Groups shows sent so far and waiting as it goes, with any pause and the same estimate.

- Addresses that cannot exist are never sent to: example.com, example.net, example.org and anything under them, and addresses ending .test, .example, .invalid or .localhost (domains set aside for examples and testing). The email log shows each such email as not sent, with the reason, and it is not tried again. Sample and test people often have these addresses, and every email to them would bounce; an email service counts bounces against the sending address and pauses it if there are too many, which would stop sign-in links (tests DF1 and DF2).

## Not included

- In-site notifications (the bell) and announcements are separate items (learner Notifications page; announcements in phase 2).
- Choosing a real person for the preview: the preview uses a sample person.

## Emails from add-ons

An add-on switched on may list emails under From add-ons, each with its own switch and wording, changed on its own page (`/admin/notifications/add-ons/<id>/<key>`) and kept in the add-ons settings with the change history and undo (`docs/features/add-ons.md`, section 8). People cannot turn them off for themselves. In the email log they are listed as "From an add-on". Its switch on the list is a change like the others, named with "(add-on)" in the Changes panel. Its own page is a settings form in the same way as a site email's: whether it is sent, the subject and the message are rows, the sample follows the wording as it is typed, and "Put back the add-on's wording" puts the add-on's own wording in the form as a change to check.

The email log is a list, not a form: its totals, filters, Details, Send again, Send the ticked ones again and Try them all again act at once, as before, and say what they did above the list.

## Who can and cannot

- Someone who can change settings can switch emails on and off, change their wording and timing, and open the email log and its download; a reporter or a learner cannot open the page or the log, and signed out nobody can. Tests: AF13.
- Someone editing an email can send a test; it goes only to them, marked as a test, and cannot be sent to anyone else. Tests: AF3.
- A person can turn off the emails they may choose; they cannot turn off reminders for overdue courses, which always come. Tests: AF8.
- The email log can show each email sent; a sign-in link cannot be read from it, as sign-in emails are logged without their link. Tests: AF10.
- On a demonstration site a demo administrator can start emails; those emails cannot go out, and no automatic emails are sent there. Tests: BG7.
