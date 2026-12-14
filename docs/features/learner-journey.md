# The learner journey

General functionality; nothing specific to one organisation.

## 1. One welcome screen at first sign-in

- A person's first visit shows one screen: "Welcome, {first name}", their name to check (as it will appear on certificates), any required profile fields they fill in themselves, and one tick to accept the terms of use and confirm reading the privacy notice (each readable in a panel without leaving). Acceptance is recorded with each document's version, as before.
- Nothing else opens until it is done. Later, when the terms or privacy notice change, the existing consent page asks again; a required field added later is asked for on its own, as before.
- Afterwards: Home, where their first course waits under Start here. Going straight into a course put its own starting questions in front of someone who had not yet seen the site.

## 2. Search

- The search box at the top of every page (the strip when scrolled; full screen from the top bar on phones) suggests results after two letters: the person's own courses (with progress), courses they may join, and Help answers. Never other people's details.
- Arrow keys move through suggestions, Enter opens one, Escape closes. "See all results" opens a results page with the same groups.

## 3. Waiting for the sign-in email

- "Check your email" offers "Open Gmail" and "Open Outlook" (web), a tip to look in spam or junk and the address emails come from, and "Send it again", available after 30 seconds.

## 4. Back to where you were going

- Anyone sent to sign in from a page (for example by a reminder email's link) returns to that page after signing in, including the place in a course. Only addresses on the site itself are allowed.

## 5. Help in the menu, and help that knows where you are

- Help has its own place in the menu (Support) and on phones, where it is the last of the five places in the bottom bar (Account is in the top row).
- A Help button on pages where people commonly get stuck (a course, an exam, a SCORM package, Record) opens a panel beside the page with the questions for that place, the support channels that are on, and "Back to …", which closes the panel without losing anything. In an exam the panel says the clock keeps running and answers are saved.
- Help answers can be given a place (courses, exams, SCORM, certificates, account) so they appear in the right panel.
- Every page in the frame also has "Need help?" at its foot, which opens the same panel, and help hints beside the tricky parts of a page (`context-help.md`).

## 6. Finishing a course

- Completing a course shows a finishing screen: congratulations, the exam result if any, CPD hours earned, the certificate to download (if the course gives one), "Share" (copies the certificate's link), and "Next for you": the next assigned course not finished, or a course they may join.

## 7. A home page that fits where you are

- A person with nothing started sees "Start here" with their first course. Someone returning sees the course to carry on with first, its modules done and the time left, and anything overdue in "Actions" under it (`learner-design.md`, section 9). The line of the record, certificates to renew and exam topics appear only once there is something to show.

## 8. The tour

- Your Home and Taking a course each have a short tour (decision 0102). Each is offered once, in a small card at the foot of the screen, the first time the person opens it; finishing, skipping or saying no is remembered for that person on every device. Help on the screen starts it at any time, and the Help page starts Your Home's. On phones it points at the bottom tabs.
- The site's first-visit tour setting (on by default) governs the offers: off, nothing is offered, and each tour still starts from Help.

## 9. Support options

- On the Help page under Settings, administrators switch on any of: help requests in the LMS; email (a support address, which can differ from the site's own); phone (number and opening hours); live chat (a link to the organisation's own chat service, opening in a new window); a community forum (a link). An AI helper is listed as coming later.
- They choose who answers help requests: administrators, or each group's lead with administrators as a fallback. Each option's own settings (who answers, the address and note, the number and hours, the links) show beneath its switch while it is on.
- A learner always has a way to reach a person: with none of these switched on, help requests are offered anyway and go to the administrators by email, and the dashboard's Getting the site ready shows "Give learners a way to reach you" until one is set up.
- Learners only ever see the channels that are on, in the Help page, the Help panel and the finishing screen.

The sign-in page shows the organisation's welcome heading and text (Settings, Site and branding) above the form.

## 10. Help requests

- "Ask for help" opens a short form; the page, course and item it came from are attached automatically. The person gets a confirmation, and the reply as a notification and an email.
- Administrators (and group leads, when chosen) see Help requests under Messages: new, answered and closed, with the place it came from and the person's record one click away; they reply, and close. An administrator can also read and reply to a request waiting from the dashboard's Actions panel, through the same reply (`dashboard.md`, "Replying to a help request").
- Help requests is a list that selects (`next-gen-look.md`, "The list pages"): New, Answered and Closed are a Show control beside a search of names, places and questions, and the list sorts by name, place and last change. Choosing a request shows the question in full, who asked, from where and when beside the list, with Open and answer (Open, once answered) as the panel's main button.

## How a help request's page is laid out

A help request's page for staff is a detail page of the next-gen look (`next-gen-look.md`, "Detail pages"). The top bar names who asked with its status, and Close this request while it is open. The summary says where it was asked from, with links to that page and to the person's record. The messages are rows, a reply set in from the left, and the reply box follows them with Send, as it acts on the conversation in the page.

The learner's own question opens over Help, in a pop-up headed "Your question" (`kanati-style.md`, "Small pages over their page"): its status and where it was asked from with Go back there, the messages as rows, and the reply box with Close and Send reply at its foot. A reply sent stays in the pop-up. It keeps its address, `/help/requests/<id>`, so the link in a reply's email and notification opens Help with the question open; closing it leaves Help where it was.

## Who can and cannot

- A signed-in person can search courses, pages and guides; other people cannot be found through it. Tests: AM2.
- After signing in a person can be returned to the page they were going to on this site; an address on any other site cannot be used, and is refused. Tests: AM4.
- A learner can ask for help and follow up their own requests; they cannot open someone else's request. Tests: LF33.
- Administrators, or group leads where the site chooses them, can answer help requests; someone who may not answer, such as a reporter, cannot see a request or reply to it. Tests: DR3.
