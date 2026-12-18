# Demonstration site

Rules: `app/config/demo.ts`.

## The switch

- People settings has a Demonstration site switch in a group of its own, seen only by people who can change settings. It is off on every site until an administrator switches it on. Like the page's other settings it is listed in the Changes panel before it is saved, and the change is recorded in the change history with undo.
- It cannot be switched off while anyone has the Demo administrator user type: give them another type first. The refused save says so on the switch's row and in the Changes panel, and nothing else saved with it is kept.

## Demo administrators

- A built-in user type, offered (when adding a person, on a person's page, in an import) only on a demonstration site. On any other site it cannot be given, and anyone who still holds it has no access to administration.
- A demo administrator opens every administration page, with a note at the top of each saying what the demonstration allows.
- They can try courses (building, previews, question banks, reviews), groups and learners (adding, importing, enrolling, progress), categories, reports and help requests.
- Refused, with a plain message ("This is a demonstration site: …"):
  - any change on a settings page, the change history (undo), People settings, profile fields and the Package check rules setting;
  - Claude and AI;
  - deleting people, sending sign-in links, changing user types;
  - giving anyone a staff user type, or changing anyone who is staff: they may give and change only learners;
  - downloads of people's details (people, groups, reports, learning records, the email log, progress resets, terms acceptances). Course content downloads still work.
- Changes are allowed only on the pages listed in `app/config/demo.ts`, so a page added later is refused until someone adds it there on purpose.

## Email

- On a demonstration site, queued emails go out only when a member of staff other than a demo administrator starts them. Emails a demo administrator starts, and automatic emails, are logged as not sent, with the reason.
- Sign-in emails still go to whoever asks for one, so testers can sign in.

## The nightly reset

- On a site hosted on Cloudflare, at 3am UK time every night (summer and winter), a demonstration site's courses, question banks, certificates, groups and learners are deleted and replaced with the example set: six example courses and 100 made-up learners in eight teams, enrolled at every stage. Staff accounts (every user type except Learner) and settings stay as they are. The reset runs in one transaction and is recorded in the audit log as "Reset the demonstration site".
- The same example set loads on any site with `npm run demo:courses`, which keeps the site's people and groups (`app/server/demo/examples.server.ts`).
- Known limit: the reset runs only on Cloudflare, from the site's timer there (`workers/app.ts`). A site on a Node.js server never resets by itself; its example set is loaded again with `npm run demo:courses`.
- Known limit: files uploaded to courses stay in file storage after the reset.

## Visitors: the open demo

Rules: `app/config/demo-visitors.ts`. 

- Switched on only by the site's environment, `DEMO_MODE=visitors`, never by a setting, so nothing a visitor does can switch it off. Off on every other site. A mistaken value stops the site from starting.
- Getting in: the sign-in page has no email box. Four buttons sign the visitor in as a made-up person: Morgan Ellis, an administrator; Priya Shah, the manager of the Sales team; Jordan Reid, a course creator (a content manager, who builds courses and runs their reviews and sees nothing else in administration); Sam Taylor, a learner in that team on all six example courses (one finished, two part done, three not started). No terms or welcome page is shown. A visit ends when the browser closes, or after two hours (30 minutes unused). One network can get in 30 times in 15 minutes. Several visitors may be the same person at once: nothing they do is kept, so they cannot affect each other.
- Every page opens. Nothing a visitor does is kept:
  - Taking a course works on screen: pages read are marked done, checks and exams are marked and their results shown, packages run as in a preview. The course says "Not saved: this is the demo".
  - The course builder opens every stage, and edits show on screen; its top bar says "Not saved: this is the demo", and the edits are lost on leaving. A skin can be previewed on the Skins page.
  - Everything else that would save, change, delete, upload, import, enrol, send or connect is locked: its button shows a lock and "Locked in the demo", pressing it says what a real site would do, and the server refuses it with the same words. This includes account pages, help questions, Claude, add-ons, skins, reviews, settings and undo, and every integration page: selling courses, letting other systems in, organisation sign-in, telling other systems and hosting costs, each saying what it would do with another of the organisation's systems. Where the hosting switches the integrations on, a visitor sees their pages, but nothing on the demo is set up for them, another system's API and sign-in with an organisation's own login are refused even for reading, and no payment, key, webhook or sign-in leaves the demo.
  - Spreadsheet and PDF downloads stay open: everyone in the demo is made up.
- No email of any kind is sent or queued.
- The made-up people are made by the example set (`npm run demo:courses` with `DEMO_MODE=visitors`, and the nightly reset) and only on the visitor demo; elsewhere the example set removes them.
- A course in review (test BS14): on the visitor demo the example set puts Environmental Awareness at Work into review, so the reviewer's tools can be seen at work. Round 1 is open, sent by Jordan Reid two days earlier and due a week from the day the example set is loaded, with Morgan Ellis and Jordan Reid as reviewers, neither decided. Morgan Ellis has left five comments, numbered 1 to 5 and pinned to places in the course: a quoted phrase on the "Which bin?" page (must fix), a suggested rewording on the energy page, a line of the brief (with Jordan Reid's reply), an outcome (must fix) and the course details (resolved). The course keeps its published version, so learners take it as before and all six courses stay live. On Courses it shows "In review" beside its live version; the figures above the list still count it as live, as they do any live course in review. Without the visitor demo every example course is approved, with no reviews.
- The nightly reset at 3am UK time runs as on any demonstration site on Cloudflare, whatever the setting says.
- Locks on the way in: a button or link that opens the form for a locked change (Add person, Import, Add group, New course, Edit, Enrol on a course, Change, the dashboard's set-up steps, an email's Edit, a review's Comment, Help's question box, the team manager's Add person, Add several people and Enrol on a course, and the integrations' Make a connection, Add an organisation sign-in and Add a system to tell) shows the same lock and "Locked in the demo" before anything is filled in. It still opens the form, whose own button is locked. Menus carry no locks. 
- Tours (tests BT1 to BT10): "Take a tour" at the right of the demo's line at the top of every page lists twelve short tours, those for the page first, then the others, then those for the other made-up people. A click outside the list closes it, pressed and let go outside: pressing outside and letting go on the list leaves it open. Seen tours are ticked; the ticks are kept in the visitor's own browser only. Starting a tour on another page goes there first. Each step lights up one thing on the page with a pop-up beside it (the tour's name, "2 of 4", a heading, a sentence or two on what it does on a real site and, for something locked, why, dots, Back, Next or Done, and a close button); a step whose thing is not on the page is left out. The welcome starts by itself the first time a visitor arrives as each person. Escape or the close button ends a tour; the arrow keys and Enter move through it.
  - Welcome (everyone): the demo's line, the lock, the menu, how to be someone else, and the tours.
  - Taking a course (the learner): progress, Contents, "Not saved", a page, Back and Next.
  - Getting help (everyone): common questions, asking (locked), guides, other ways to get help.
  - Your team at a glance (the team manager): the team, its figures, adding people and enrolling (locked), progress and reports.
  - For the administrator and the course creator: Building a course, on the first course by title that is not in review (on a phone or tablet, the builder's note that it needs a bigger screen, preview and comments); Reviewing a draft course, on the course in review, so its comments show and the step on approving or asking for changes is included (test BT10).
  - For the administrator: The dashboard; Adding people and groups; Reports; Your site, your brand; Add-ons and skins; Working with Claude.
- To switch a site into the visitor demo: set `DEMO_MODE=visitors` on its host (for Cloudflare, a variable on the Worker), load the example set with `DEMO_MODE=visitors npm run demo:courses` against its database (or wait for the 3am reset), and release. Real people's accounts should be removed first: they cannot sign in on a visitor demo, which has no email.

## Who can and cannot

- Someone who can change settings can switch the demonstration site on and off in People settings; it cannot be switched off while anyone holds the Demo administrator type. Tests: BG1.
- The Demo administrator type can be given only on a demonstration site; on any other site it cannot be given, by hand or by import. Tests: BG2.
- Someone who still holds the Demo administrator type on a site that is no longer a demonstration site can sign in as a learner would; they cannot open administration. Tests: LF27.
- A demo administrator can open every administration page and try courses, groups, learners, reports and help requests; they cannot change a setting, undo from the change history, delete people, send sign-in links, change user types, use Claude or download people's details, and they can add and change learners only. Tests: BG3, BG4, BG5, BG6.
- On the visitor demo anyone can get in as one of four made-up people and look at every page; nothing they do is kept, a change cannot be saved as the server refuses it, no email is sent, and nobody can sign in there by emailed link. Tests: BS6, BS7, BS10, BS5.
