# The last phase 1 learner items

General functionality, nothing specific to one organisation.

## 1. Notifications inside the site

- The Notifications page lists the same news as the learner's emails, newest first, for the last 90 days: new course, due soon, overdue, nudges, exam results, certificates and certificates expiring (and, for staff, review requests and mentions). Each has a short title, a line of detail, when, and a button to the right place (open the course, carry on, download the certificate, see results).
- A notification appears whenever its email would be sent. An email switched off by an administrator makes no notification either; a learner who turns an email off for themselves still sees the notification here. Test emails never appear.
- New ones are marked until the learner presses "Mark all as read"; an Unread tab lists only those. The menu's Notifications link shows how many are new.
- While an administrator views as a learner, the page shows and nothing is marked as read.

## 2. Help, contact and the first-visit tour

- The Help page shows common questions with their answers, how to contact the organisation (an email address and a note such as when to expect an answer) and "Take the tour again".
- Administrators edit the questions, answers, contact details and whether the tour is on, on a Help page under Settings, through the configuration model (changes listed before saving, Change history, undo). The page is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"): each question is a row of its own (the question, its answer and where it shows in the Help panel), with "+ Add a question" and "Remove question" listed as changes like any edit ("A common question: Nothing becomes …"); each support option is a switch with its own settings indented beneath it, shown while it is on; and First visit holds the tour and the getting-started courses. Questions can be added or removed only once the page's scripts have loaded; everything else works before. A starting set of general questions comes with the site; the contact address starts as the site's support email.
- The tour: four short steps pointing at Home, Learning, the Catalogue and Record (three since `learner-journey.md`, section 8: Home, Learning and Help), shown once at a learner's first visit to their home page when switched on (off by default), and whenever they choose "Take the tour again". Next, Back, Skip the tour; Escape closes it; focus moves into each step and back afterwards. Finishing or skipping is remembered.

## 3. Record downloads

- Record has "Download PDF" and "Download spreadsheet" (under "Take it with you") for the learner's own record: every course with its status, progress, completion date and CPD hours; exam attempts that count with score and result; results by topic; certificates with their numbers; CPD hours this year.
- The PDF is A4 with the site's name and a band in its main colour; the spreadsheet has one row per course and then the exams and certificates, each section headed. Neither includes anything only administrators see (notes, administrator-only profile fields).

## 4. What counts as done

One rule decides whether each item, module and course is done, and every screen reads it: Contents' ticks and the path, the end of a module, the course home, Learning, Home, the plan, the progress counts and the certificate. The server works it out once from the learner's records (`doneFrom` in `app/config/done-rule.ts`); no screen works out its own.

- **Pages, videos, documents, slides, recordings and worked examples** are done once the learner has been through them (reached the end, or pressed Mark as done where the designer chose it). A scenario is done by a good ending, a feedback form once sent, a course package by its own result.
- **Knowledge checks** are practice: never required, so they never hold anything up. A check the learner has answered is gone through, so going back over an earlier page never undoes it (EY5, EY7); one behind the learner's place shows as gone through too. **Exams** are done once passed.
- **Evidence tasks** are done as their designer chose under **Counts as done when**: once staff accept them (**Staff accept it**, the default, and what a task saved before the setting does), or as soon as they are handed in (**The learner hands it in**). Needs more always takes it back.
- **Live sessions** are done only once staff mark the learner Attended. Booking one, or moving past it in the course, never is. Attendance can be marked only once the session has started; until then a booked session is the learner's next step, "Go to Ladder practical on Tuesday 8 December at 10:00 (UK time)." (EY3). A session is held when and where the course's published version sets it, whichever version the learner is on, so a session a newer version moved has one date for the learner, staff and the reminder (EY6).
- **Optional items** never hold up a module or the course, and are not in the course's time. They are never what is next, and say they are optional: "Optional" under the title in Contents, and an optional live session says "Optional: the course does not need it, so book a place only if it helps you." (test ET18).
- A **module** is done when all its required items are; one with none, once its practice check is gone through. The **course** is done when all its modules are (and its exam passed, where its rules ask for one).

### When staff change their minds

If staff mark Did not attend after Attended, or send evidence back for more after it counted (accepted, or handed in where that counts), the item is no longer done. If the course was finished, finishing is taken back: the course is under way again, its certificate is withdrawn, and the change is recorded in the audit log ("course.completion-taken-back") with who made it and the words the learner is told. Home's **Actions** lists it, plainly, for 30 days or until the course is finished again. Accepted evidence can be sent back from its marking page with **Send it back**, which needs a comment.

Marking attendance either way emails the learner and adds it to their notifications (**Your attendance has been marked**, "Your attendance at Ladder practical: did not attend"), with what it means for finishing; the session's staff page shows who has finished the course and, once anyone is marked Attended, says what Did not attend would take back (test ET13). Evidence to mark says a required task counts once accepted, or as soon as it is handed in where its designer chose that (ET19). On a task that counts as soon as it is handed in, of a learner who has finished the course, the marking page warns before the decision that Needs more takes that back: the course is no longer finished and its certificate is withdrawn (EW9). The learner's email and notification about the marking say the same, as the attendance message does (EW10). Evidence sent back for more is listed under Home's Actions, "Your evidence for Photo of your ladder check needs more: add what is asked and hand it in again.", and is what is next wherever the learner's place is (EW5, EW6).

A withdrawn certificate is kept, marked with when and why in plain words ("Attendance at the live session was corrected", "The evidence handed in was sent back for more"). Checking its code (`/check/<number>`) says **Withdrawn certificate**: that the site issued it and withdrew it on that date, the reason, and that it no longer stands, with its details as issued, its expiry among them ("Issued to expire 3 December 2029", test ET21). It is no longer in the learner's Record, Home or downloads, nor counted, reminded about, emailed or passed to other systems. Finishing the course again issues a new certificate with a new code.

## Who can and cannot

- Someone who can change settings can edit Help, its contact details and the first-visit tour; a learner or a reviewer cannot open the Help settings page. Tests: T4.
- A person can see their own notifications and download their own record; these pages show nobody else's, and cannot be asked for another person. Tests: LF34.
- A learner cannot make an evidence task or a live session done themselves; staff who mark evidence or attendance can, and can take it back, which takes back a finished course and its certificate. Tests: ER2, ER4, ER20, ER21.
