# Courses



Phases follow the roadmap: P1 before launch, P2 phase 2, P3 later. This document describes Kanati LMS's own design.

## Shape

A course holds modules; a module holds items. An item is one of:

| Item | Phase | What it is |
| --- | --- | --- |
| Page | P1 | Built in the editor from blocks: heading, text, image, video, embed, callout, accordion |
| Video | P1 | Hosted video with captions and a transcript |
| Document | P1 | A PDF or slide deck shown in the page, with a download |
| SCORM package | P1 | A SCORM 1.2 or 2004 package, run inside the page |
| Knowledge check | P1 | Practice questions with instant feedback; does not count |
| Exam | P1 | Questions drawn from banks by topic; counts towards completion |
| Survey | P2 | Questions with no right answer, such as an end-of-course evaluation |
| Observation checklist | P2 | A practical task signed off by an assessor |
| Assignment | P3 | Work uploaded by the learner and marked by a trainer |
| Live session | P3 | A booked session with attendance |

A course can therefore be a single SCORM package, a mix, or built entirely in Kanati LMS.

## Course details (P1 unless marked)

Title; short description; full description; image (optional: shown in the administration's list of courses and to reviewers, while learners see the course's icon and cover); learning outcomes (each linkable to questions); category; tags; course code (optional, unique); estimated time; course size (quick, standard or in depth: `course-builder.md`, "Course size"); language; level; CPD hours; owner, editors and reviewers; who can see it (everyone, chosen groups, nobody while draft). P2: administrator-defined course fields; terms to accept before starting.

Added with the learner design (`docs/features/learner-design.md`, sections 2 to 4):

- **Course icon**: every course has one: one white symbol on a rich colour. In the editor's Course details, "Course icon" offers a picture from the built-in set and a background colour (or two colours of your own, one for the top and one for the bottom), with a preview at three sizes with the progress ring. A choice that breaks a rule is shown with what is wrong and how to fix it, and is not saved; advice is shown and saves. Until someone chooses, the course has an automatic icon that never changes. An icon Claude drew is shown as "Drawn for this course" and can be replaced from the set.
- **Cover**: the large picture on the catalogue card and the course home. It is made from the icon (the course's symbol in fine lines on its colour, with faint rings) unless one was drawn for the course.
- **Short name** (optional, shown under the icon) and **Who it's for** (optional, shown on the course home).
- **Advice on the words**: the editor shows the guideline lengths as hints and gives advice, which never stops a save, when the title is over 40 characters, the short name over 22, the short description over 70 or more than one sentence, there are fewer than three or more than five outcomes, an outcome is over 70 or does not start with a verb, or there is no category.

## Rules (P1 unless marked)

- Order: any order, module by module, or strictly in sequence.
- Opening rules: an item or module opens after another is completed or passed, or from a date.
- Each item is required or optional. Completion: all required items, the final exam passed, or both.
- Due date (fixed, or days after enrolment); access end date.
- After failing an exam: try again after a waiting time, or repeat chosen modules first.
- Per-person changes (more time, another attempt, a later due date), recorded in the audit log.
- Every set of rules is read back as a plain-English sentence beside the settings.
- P2: prerequisite courses; re-enrolment when a certificate expires; actions on completion or failure through automation rules. (How long certificates last, and the reminder before one expires, are built: see "On completion".)

## SCORM packages (P1 unless marked)

- Upload a .zip, by choosing it on a SCORM item or by dropping it on the outline. The browser unpacks it and the manifest is read: the version (1.2 or 2004) is detected, the start page found, and a package that cannot run is refused with a plain reason (a damaged .zip, no manifest, the manifest inside a folder, a missing start page, several separately tracked parts, unsafe file names, over the size limits). The server checks the manifest and the file list again and accepts the package only once every file has arrived.
- Limits: up to 5,000 files and 500 MB unpacked, with no single file over 50 MB.
- Packages run from a separate content address, never the site's own, so a package cannot reach a learner's account. Without that address set up, uploads are refused with a plain reason.
- The full runtime: completion and pass or fail kept separately (1.2's single status mapped to both), score, bookmark, saved progress, session time, interactions, objectives, comments and preferences, with the standard error codes and value checks. No supported data element answers "not implemented". SCORM 1.2 saved progress is kept up to 256,000 characters, well past the standard's 4,096, and anything refused is reported, never cut off silently.
- An attempt stays open to resume unless the package finishes it; a package that leaves without saying so is resumed, so progress is not lost.
- Counts as done when the package reports a pass, completion, or either; an optional pass mark set on the item overrides the package's own and is applied to earlier attempts too.
- Attempts allowed (or no limit); which score counts (best, latest, first). Every attempt is kept. With no attempts left, the last one opens for review and nothing is saved.
- Runs inside the page, never in a pop-up, on phones and desktops.
- Replace a package, choosing whether learners keep their progress (for corrections to the same course) or start again (earlier attempts stay on record).
- A SCORM item can be the whole course or sit in any module alongside other items.
- In the author's preview, progress is kept only while the page is open, so nothing is recorded. Learners' attempts are recorded once enrolment is built (step 5); the attempt rules above are in place and tested now.
- P2: packages with several parts, tracked separately and combined.

## Questions and question banks

Questions live in banks and are reused across knowledge checks and exams.

Each question has: format, question text (with optional image or video), answers or other response data, feedback (per answer and overall), topic, learning outcome, points, status (draft or ready) and a version history. A question changed after learners have answered it becomes a new version; earlier attempts keep the version they saw.

Formats:

| Format | Phase | Notes |
| --- | --- | --- |
| Single choice | P1 | One right answer |
| Multiple response | P1 | Several right answers; scoring all-or-nothing or partial |
| True or false | P1 | |
| Fill the gap | P1 | Typed words with accepted variants, or picked from a list |
| Matching | P1 | Pairs; works by choosing, never by dragging only |
| Put in order | P1 | Steps; move buttons alongside dragging |
| Short answer | P2 | Typed words with accepted variants and case rules |
| Number | P2 | A value with a tolerance and units |
| Dropdown in text | P2 | Choices inside a sentence |
| Picture choice | P2 | The answers are images, with alt text |
| Sort into groups | P2 | Place items into categories, without dragging only |
| Rating scale | P2 | For surveys and confidence ratings; no right answer |
| Picture hotspot | P3 | Choose a place on an image, with an accessible alternative |
| Written answer | P3 | Marked by a person |
| File upload | P3 | Evidence marked by a person |
| Audio or video answer | P3 | Recorded response marked by a person |

Question banks are reached from the Courses page (Courses, Templates, Question banks), so the administration menu is unchanged. Each question is a draft until it is complete and set to ready; only ready questions appear to learners. A live preview beside the question editor shows it as a learner sees it on a phone, and marks it. A question that has been answered keeps that version unchanged: editing it saves a new version, and an answered question cannot be deleted (set it to draft instead). Every change to a bank or its questions is in the change history and the audit log, and can be undone.

Banks can be filled by typing, by importing from a spreadsheet (one Excel template per format, with an example row; every row is checked, and nothing is added until every row is right; the whole import can be undone in one step), and (P3) by importing and exporting the standard question exchange format. P2: question statistics (how hard each question is, how well it separates strong from weak candidates).

## Knowledge checks and exams (P1 unless marked)

- A knowledge check takes chosen questions or a fresh random draw from a bank (and topic) each try; instant feedback with the right answer after a wrong one; unlimited tries; never counts towards completion (it cannot be made required). The editor warns when a topic has fewer ready questions than the check draws.
- How it works (built in step 4): the server draws each attempt's questions with a secure random source and sends the exam page only what a learner needs to answer them (no right answers, feedback or pairings); it keeps the clock, refuses answers after the time limit (with 15 seconds' grace for answers already on their way) and answers to questions already left in a forward-only exam, hands in an attempt whose time ran out while the learner was away, and does all the marking. The warning comes 5 minutes before the end, or halfway through a short exam, and again with a minute left. Each attempt keeps the full questions it drew and every answer. The site's own code can change a result afterwards only with a reason, which is kept with the before and after values and audited; no screen offers changing a result yet. In the author's preview, attempts are kept only while the page is open. Learners take exams once enrolment is built (step 5).
- An exam is defined by a plan: how many questions to draw from each topic. Each attempt draws afresh; questions and answers are shuffled. The plan warns when a topic has fewer ready questions than it draws.
- Pass mark, with a note of how it was set; attempts; waiting time between attempts; time limit with a warning before it runs out; save and return; free or forward-only movement.
- Handing in always asks first, in a dialog that takes focus: it lists each question as answered or not, and offers Hand in now or a way back to the questions with every answer kept (Escape goes back too). In a forward-only exam, Next question asks first as well, as the answer cannot be changed after moving on: Move on, or Stay on this question. The clock keeps running while either is open, and an attempt whose time runs out is handed in as before.
- Extra time or no time limit granted per person as a recorded reasonable adjustment (WCAG 2.2.1 and good assessment practice).
- What learners see afterwards and when: pass or fail; score and results by topic; their answers and the right answers.
- Results by topic and learning outcome, for the learner, their organisation and reports, so an exam works as a gap analysis.
- Integrity for unsupervised tests: identity from sign-in, random drawing, every attempt logged with its questions and answers, results changed only with a record.
- Once anyone has started an exam, its plan and settings change only through a new course version.
- P2: sections and weighted scoring; study and test modes. P3: supervised (proctored) exams.

## Enrolment (P1 unless marked)

Built in step 5: administrators enrol people by email address (one or many) and enrol groups from a course's Learners page; a group's later members are enrolled when they next open their learning. Learners enrol themselves from the catalogue when the course allows it and they can see it (Start on the course's card, or "Enrol and start" on its course home), and leave a course when it allows that; their record is kept and reopens if they enrol again. Each enrolment records the published version it uses. Administrators can change one person's due date, give them another exam attempt or remove them, each recorded in the audit log. Arrival from a linked certification platform comes with that link (a separate roadmap item).

A course's Learners page is a list (`next-gen-look.md`, "The list pages"). A strip counts its learners by where they stand (not started, in progress, due soon, overdue, complete, left) and pressing a part shows only those; the search and the status are in the address, and the list can be put in order by learner, group, status, progress, due date or how they were enrolled. Choosing a learner shows, beside the list, their status, progress, due date, group, how they were enrolled and the version they are on, with a new due date, another attempt at each exam (with a reason) and Remove from the course, and Open full page for someone who can manage people. Enrol people, the page's one main button, opens enrolling by email address and the groups whose people are enrolled, with the way to stop one.

Assigned by an administrator (one person, in bulk, a group); automatic through group membership; chosen by learners from the catalogue when allowed; arrival from a linked certification platform. Whether learners may leave a course. P2: requests approved by an administrator; enrolment codes; prices.

## On completion (P1 unless marked)

Built in step 5: a course completes when its rules are met (every required item, the final exam passed, or both; knowledge checks never count). A certificate is issued at that moment with a unique 12-character number, and everything printed on it (learner, course, date, CPD hours, organisation, number) is fixed then. It downloads as an A4 PDF in the site's colours with its logo, and is listed on Record, beside its course. Certificates are available only to the learner and to staff who manage people or courses. The certification platform link comes later, as listed below.

Expiry: a course may say how long its certificates last ("Certificate validity (months)" in the builder's Publish stage, blank for never), saved, previewed in the rules summary and undone like every other course setting. A certificate issued from a version published with it expires that many calendar months after completion (31 January plus one month is the end of February), and the date is fixed on the certificate when it is issued. A certificate issued before that keeps no expiry date unless it is issued again. One rule (`app/config/certificate-expiry.ts`) decides whether a certificate has expired, and a certificate with no date never has: the certificate says "Does not expire", the check page, Record, Home and the course home say the same, and the "Certificate expiring" email, the `certificate.expiring` webhook and the dashboard's "certificates expiring in the next 30 days" pass it by. The look of a certificate (logo, colour, signer and signature) is drawn when it is downloaded, so a change to it shows on certificates already issued; the rest of its wording is fixed.

A certificate from a branded template chosen per course, showing learner, course, date, CPD hours, organisation, a unique number and any expiry, downloadable as PDF. The result goes on the learner's record and to a linked certification platform. Each certificate carries a QR code and the address of a public check page (/check/(number)), where anyone can confirm it is genuine and current without signing in; the page shows only what is printed on the certificate and asks search engines not to index it. P3: badges.

## Life of a course (P1 unless marked)

- States: draft (invisible to learners), in review, approved, published, archived (no new enrolments; current learners can finish).
- Versions: publishing creates a version. Learners keep the version they started, or move at a safe point (between modules) if the author chooses. Earlier versions can be compared and restored.
- Duplicate a course or module; copy items from another course.
- A course with learner records is archived, never deleted.
- Every change is saved as it is made, can be undone, and appears in the change history and the audit log.

### The recycle bin

Deleting a course never published, a template or a question bank asks first ("Delete this course?"), then puts it in the Recycle bin, the fourth view of the Courses area (`/admin/courses/bin`). While it is there it is left out of every list, review, report and choice, and cannot be opened or changed; nothing of it is removed, so its reviews, comments, sources, files and any enrolments come back with it. The bin lists each thing with its kind, when and by whom it was deleted, and the day it will be deleted for good. Restore puts it back as it was; Delete for good asks first and deletes it at once. Whatever has been there 30 days is deleted for good by the hourly clean-up, as the site. A course's stored files are listed for the file clean-up below only when it is deleted for good, and go at its next run. A published course is never deleted: Archive this course (offered for every course) and Unarchive this course; the strip's Archived part lists the archive. A question bank whose questions a course uses, or a learner has answered, is kept. People never go in the bin: deleting a person is a real deletion, for data protection. Every move into the bin, out of it and every final deletion is in the audit log. Tests DZ1 to DZ22.

### Deleting a course from Change history

A deletion can be undone from Change history for 30 days ("Undo it from the change history within 30 days."); after that Undo is not offered, and if pressed from an older page it is refused: "A deleted course can be brought back for 30 days only. This one was deleted longer ago, and its files have gone."

While the deletion can be undone, the course's stored files are kept: its uploads (pictures, videos, captions, documents), its SCORM packages, the files of its source documents and what reviewers attached. Bringing it back makes its uploads and packages its own again; its source documents and reviewers' attachments go with the deletion, as before, and cannot come back. A day after Undo ends, the hourly clean-up deletes the files from storage, a batch at a time (at most two minutes and 1,000 files a run, so a run stays inside the hosting's limits), and the audit log records how many went ("Removed the stored files of courses deleted too long ago to bring back", by the site). Any file something else still uses is kept: a copy of the course or a course made from a template that names the same picture or video, a published version, a review round's copy, a review comment's picture, a question, or a package another course names. Tests DL14 to DL17.
- P2: export and import between Kanati LMS sites; an accessibility check before publishing.

## Copies and templates (P1)

- Copy a course from the courses list (the panel beside the list, once the course is chosen) or from the editor's More menu. The copy is a new draft called "Copy of …", with all details, modules, items, pages and files, and no versions, learners or results.
- Save a course as a template, from the same places, or start an empty one with New template on Templates. A template is a course shape kept for reuse: its details, modules, items and pages, without versions, learners or results. Templates are listed on their own view of the Courses area, where they can be renamed, edited, copied and deleted (to the recycle bin).
- New course lists the drafts to carry on with first, then the ways to start: from scratch (a blank course or a built-in shape), Start from a template (the organisation's templates, or a line saying there are none and how to make one), importing packages, with Claude, or copying a published course; then the seven stages, each with its icon. A course made from a template is independent of it: later changes to either do not affect the other.
- The Courses list has an Author column: who made the course (`courses.created_by`), or Not recorded for courses made before it was kept, by the site, or by a person since deleted.
- Courses, Templates, Question banks and the Recycle bin share one top: the view's name, count and main button in the top bar (New course, New template, New question bank, none for the bin), Back to Courses on the other three views, then the switch between the views and one line about the view. The status strip on Courses is in the status colours its marks use: grey for draft, amber in review, the accent approved, green live and pale grey archived, as People's strip is.

## The editor: easy for the person building the course

Courses are built in the course builder (`course-builder.md`). Everything listed below is still there; section 14 of that document says where each thing went. The rest of this document (what a course is, its rules, packages, questions and life) is unchanged.

- Outline on the left (course details, modules, items), the selected item in the centre, its settings on the right; on a phone the three stack.
- Drag and drop for modules, items and page blocks, always with an alternative: move up, move down and move to another module, by button and by keyboard (WCAG 2.5.7).
- Drop files on the outline: a SCORM .zip, PDF, video or image becomes the right kind of item (a .zip is checked and uploaded as a package).
- Add anywhere with the + button; type "/" in a page to choose a block.
- Start from a shape: blank, a single SCORM package, or modules with knowledge checks and a final exam.
- Saves as you go, with undo and redo; no Save button.
- Preview as a learner on a phone or desktop at any time, including taking the exam, with nothing recorded.
- A ready-to-publish check lists what is missing in plain words (an empty module, too few questions in a topic, a video without captions) and jumps to each. Every course has an icon and a cover.
- Each settings panel shows the common choices with sensible defaults; "More settings" holds the rest.
- A live preview beside each question shows it as a learner will see it on a phone.
- Alt text is asked for when an image is added; captions are checked on videos.
- Review comments appear in place, pinned to the block or question they are about. Built with the review cycle: see `course-reviews.md`.

## The player: easy for the person taking the course

Built in step 5 for enrolled learners: progress is recorded as they go. Pages count as done when the learner reaches the end (or marks them done, if the author chose that), documents when read to the end, and videos when watched to the end. SCORM attempts and exam attempts are kept on the server. Locked modules and items say why and when they open. The due date shows above the content, and a completed course shows the certificate download. Learners on an older version move to the newest one between modules when the course says so. Home, Learning, the catalogue and Record show real courses once the site has a published course; until then they show labelled example content. Example content never sits beside real work: someone with a course waiting for their review sees their real Home, with the review under Actions, before any course is published. Each course also has a course page at `/learn/<course>/about`, reached from its catalogue card and from "Course home" on Learning, which says what the course is, what is in it and what it gives, under the same rules for who may see it as the course itself (`docs/features/learner-design.md`, section 5).

Mobile first; outline with ticks and a progress bar; Previous and Next; resume where they left off; keyboard throughout, visible focus, 24-pixel targets, captions and transcripts, clear errors, adjustable time; every drag interaction has a non-drag way to do it.

## Build order

1. Course records and the editor shell: details, modules, items, ordering, states, versions, preview. Pages, videos and documents.
2. SCORM packages.
3. Question banks (P1 formats, spreadsheet import) and knowledge checks.
4. Exams with plans, attempts, timing, adjustments and results by topic.
5. Rules, completion and certificates; enrolment.

## How a question's page is laid out

A question in a bank is a detail page of the next-gen look (`next-gen-look.md`, "Detail pages"). The top bar names the question's kind with its bank and version; the summary gives the bank (a link to it), the kind, the version and the status; the editor follows as a section, with Save question at its foot, and beside it the question as a learner sees it on a phone. How often it has been shown in exams, with Bring back to start the count again, is a section of its own.

## Who can and cannot

- Someone who can build and edit courses can create, edit, copy, publish and archive courses and keep question banks; a reviewer can open only the courses they were asked to review, read-only, and cannot save a change or preview any other course. Tests: V22, BK1.
- Someone who can build courses can undo course changes from the change history; a user type without that permission cannot. Tests: V22.
- A learner can see a course while it is published, not archived and open to them, or while they are on it; they cannot open a draft, an archived course they are not on, a course not open to them, or any course page in administration. Tests: AV6, V22.
- A learner can enrol themselves from the catalogue and leave a course only where the course allows it; nobody can be enrolled on an unpublished course, and a course that does not allow leaving cannot be left. Leaving is not asked about first: Learning then says the course was left, with Undo, which for 30 minutes puts the learner back on the same enrolment exactly as it was (version, due date, progress and place); after that, enrolling again from the catalogue is the way back where the course allows it. Tests: V21, DI5.
- A learner can take a course with what their page is given; the page cannot hold right answers, staff settings, or the content of parts not open to them yet. Tests: CA8, CA3.
