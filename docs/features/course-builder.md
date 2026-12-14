# The course builder



The course builder replaces the course editor described in `courses.md` ("The editor"). What a course is, its rules, its packages, its questions and its life from draft to published are unchanged and stay defined in `courses.md`, `course-reviews.md`, `package-checks.md`, `xapi-and-cmi5.md` and `learner-design.md`. This document covers the screens a person builds a course on. The server half of the hand-over to Claude is in `course-builder-claude.md`.

The sections below still describe what each of the seven holds; sections 19 to 24 say where each now is.

## 1. One workflow for every course

Every course is built in the same seven stages, whichever way it starts. The first five are now parts of Design (section 19).

| Stage | What it holds |
| --- | --- |
| Brief | Who the course is for and what people will be able to do afterwards |
| Outline | The modules, and what sits in each |
| Content | Pages, video, documents and course packages |
| Test | Knowledge checks and the exam |
| Look | Icon, cover and the words on the card |
| Review | The readiness list, a preview and reviewers |
| Publish | Who gets it, how it is completed, and the action that publishes it |

The stages are shown in the builder's top bar, on every builder page, and are the only way between them. From the left the bar holds: the way back to Courses; the course's icon, its title, its state and whether everything is saved; the seven stages; Compare, once a version is live; More, which holds Sources with how many documents the course has and Preview; and the way on to the next stage, the screen's one main button. Under it is the toolbar, with Help at its right (section 16).

Each stage shows one of three states, in words for screen readers and as a mark for everyone else:

- done (a tick): nothing on the readiness list belongs to it.
- needs attention (an exclamation mark): something that is there has something wrong with it, such as a picture with no description, or an exam whose plan draws more questions than its bank has ready.
- not finished (the stage's number): something is not there yet, such as a page with nothing on it.

The Brief is done only when its four sections are: a title of its own and a summary, who it is for, at least one outcome with no box left empty, and a target length. Its mark in the step bar follows this one rule. Look is not finished while the course still has its automatic icon. That never holds a course back. Review is done once the reviewers have approved the course; Publish is done once a version is live and nothing is waiting.

A person can go to any stage at any time. Moving between stages changes only the address of the page (`?stage=outline`, and `&item=` or `&part=` for what is selected): the course is not loaded again, so nothing being typed is lost and Undo still reaches back. Every stage is laid out the same way (section 16): the top bar with the stages, the toolbar with the stage's tools, then three panels. The left one lists the course's parts on Outline, Content and Test, with the library beside them, and is the library on the other stages; the middle one holds the work; the right one holds what goes with the way of working. Each of the three scrolls inside itself, so the top bar never covers what is scrolled to or focused.

The builder's own top bar gives the course's title, its state and whether everything is saved. The browser's tab names the page "Course builder".

## 2. Three ways of working

There is no Work with (section 24): beside an item its tabs show its settings, the coach and Claude, and the one chosen is remembered as the way you build. The coach and Claude offer:

- Yourself: an inspector for whatever is selected, with its settings.
- Coach: what holds this stage back from review, then advice, and on Content the page step by step (section 17).
- Claude: the jobs for this stage and the drafts that arrived for it (section 10).

A count on Claude says how many drafts from Claude are waiting, and one on Coach how many things on this stage there are to put right.

A new course, one with no name and nothing written in it, asks once: "How do you want to build this course?", with Build it myself, Build it with a coach and Build it with Claude. The answer, and any change made under Work with later, is remembered for that course in a cookie (`kanati-builder-way`), so the next page and the next visit arrive the same way round. A course with no answer of its own opens the way the person last worked.

## 3. Sources

Sources are the course's document repository (`course-reviews.md`, "Course sources"): policies, guidance, slides and notes. They are listed in the left panel's Library on every stage, which leads to the Sources page, as does Sources in More. The Sources page lists them with search and a filter by use and by kind, adds files, and for each source renames it, changes its use, uploads a newer version, downloads any version and removes it. "Built from" still records which versions each review round was built from. Learners never see sources.

Each source says whether Claude can read it, using the server's own reasons (`course-builder-claude.md`, section 5): "Claude can read this: 14 pages of text" once it has been read, "Claude can read this kind of file" before, or "Claude cannot read this" with the reason. "Check what Claude can read" reads the file there and then.

## 4. Starting a course

"New course" opens the start screen (`/admin/courses/new`), with four ways in and the drafts to carry on with.

- Start from scratch: a blank course, the built-in shape with knowledge checks and a final exam, or a template. It opens on the Brief.
- Import a course: one or several packages (SCORM 1.2, SCORM 2004, cmi5, xAPI), dropped or chosen. A course is made, the Outline opens, and each package is checked, uploaded and added as an item. More can be added there at any time.
- Build with Claude: asks for the course's title, because Claude is told the course by name, then opens section 11.
- Copy one of yours: a copy of a course that has been published, taken from its draft as it stands (changes not yet published included), opened on its Brief.

"Carry on with a draft" lists the four drafts changed most recently that have never been published, each with the first stage that is not done, how many of its items are finished and when it was last changed.

## 5. The stages

### Brief

The course (title, short name, category, summary, full description); who it is for (audience, and what they should already know); what people will be able to do (the outcomes, as a list that can be added to, re-ordered and removed from, and one line on what the course is for, shown above them on the course home); size and level (course size, target length, level, CPD hours, course code, tags). A new course's Title box starts empty, with "Untitled course" as its grey hint; the course is listed under that name until it has one. Leaving the Title empty says that a course needs one, and that until it has one it is saved and shown as "Untitled course". With no categories on the site, the Category's hint and advice say to add one on the Categories and tags page, which the hint links to. Add an outcome puts the cursor in the new box; with the last box still empty it goes back to that box and adds none. An empty outcome is flagged once the cursor leaves it, and the section is not done while one is left. The guidance on each outcome is not ticked until there is an outcome to check. Each field has its name on the left with its length against the guideline under the name, where it has one, and the wording advice from `learner-design.md` section 4 under it. Working by yourself, the right panel gives guidance for the field in focus: what it is for, the guidelines it meets or misses, and where it shows.

Each outcome shows how many items cover it and how many questions were written for it, once either is more than none.

#### Course size

Every course is quick, standard or in depth. "Course size", at the head of Size and level, offers the three, each with its line:

- Quick (S): up to 15 minutes, one module, designed for phones, with a short check.
- Standard (M): 30 to 90 minutes, a few modules of 2 to 5 minute lessons, knowledge checks, a final exam and a certificate.
- In depth (L): half a day or more, designed for larger screens, with longer reading, slides, live sessions and evidence tasks.

Until the designer chooses, the size the course's length suggests is shown chosen, and the line under the choices says it is a suggestion: up to 15 minutes quick, up to 90 standard, more in depth. The length is the time the items add up to when every one is known, otherwise the target length, otherwise an estimate from the outline; a course with nothing to go on is standard. Once a size is chosen it is kept, and a different suggestion is still mentioned. The size changes only when the designer changes it: the first change to a course still on its suggested size keeps the size it showed, in the builder and again on saving, so adding items never moves a course from Standard to In depth by itself; the line under the choices then says what the length suggests. The choice is saved and undone like every other field, kept by copies, templates and published versions, and named in Compare and Change history.

Each size carries house defaults (`app/config/course-size.ts`): lessons of 2 to 5 minutes and modules of 10 to 20; outcomes 1 to 3 (quick), 3 to 8 (standard) or up to 12 (in depth); the screen it is designed for; how learning is checked; whether it gives a certificate; and when a follow-up quiz is offered. `courseSize(course)` gives the size and its defaults, and is the one place the course checks, Claude's briefing and the learner's journey read them from.

### Outline

Modules and items. Every screen, guide and help text calls the top-level sections of a course modules; earlier dated notes in this file that say part mean the same. The course still stores them as `modules`, and some code still names them parts. An item is a page, a video, a document, a course package, a knowledge check or an exam; a course can hold several packages, anywhere.

- Add a module; add any kind of item to the module in use; drop files (a video, a PDF, a picture or a package) to make items from them.
- Re-order by dragging a module or an item by its handle. Everything a drag does can be done without one: each module's menu has Move up and Move down; each item's menu has Move up, Move down and Move to module; and with an item in focus, Alt with the up or down arrow moves it. Each move is announced.
- An item's menu also opens it in Content or Test, duplicates it and removes it.
- Working by yourself, the right panel is the inspector for the selected module (title, introduction, its "You can now" lines for the end of the module, when it opens, remove) or item (title, required, finished when, time, the question topics it teaches, the outcomes it covers, a package's settings), with how well the outcomes are covered below it. What these show learners is in `course-view.md`.
- The left side lists the modules with the minutes they add up to against the target length, and how many outcomes are covered.
- "Moving through the course" holds the order rule.

### Content

The selected item's editor. The modules list in the left panel is the way between items, with the library a tab beside it; with the coach, the right panel has the page step by step (section 17).

- A page is shown as the learner will see it, at a desktop's, tablet's or phone's width. Its title and each block are edited in place. Choosing a block selects it; the toolbar's Format and Block tools and the inspector follow the kind of block (section 16), and with Claude the jobs offered are for that block. A text or callout block has bold, italic, link, a bulleted list and numbered steps; a text block can be turned into another kind of text block in the inspector; any block can be moved up or down, copied and removed from the toolbar, and a selected block can be dragged by its handle. New blocks come from Insert in the toolbar (after the selected block, or at the end of the page), from the plus between blocks, or by typing "/" in an empty text block. A page also has its key point, under its title. Besides text, headings, pictures and callouts, a page can hold numbered steps, a worked example (with its key step marked) and a quick question that never counts; each is shown as the learner sees it, and edited under it when selected. A callout's kind (a note, a key point or "If you find a fault") and bold lead are set in the inspector. A picture's file, alt text, caption, written description and whether it sits beside the next block are edited under it (`course-view.md`, section 9).
- A video has its file, a preview, captions and a transcript. A document has its file, a description and a preview.
- A course package shows what was read from it (its kind, its files and size, and its own pass mark if it has one), is replaced here (keeping learners' progress, or starting them again), opens in Preview at that item to be tried, and links to its checks, where a test run shows what it reports.
- Knowledge checks and exams are listed here too, and open in Test.

### Test

The course's knowledge checks and its exam on the left, with the question banks they use. In the middle, the selected one's set-up exactly as `courses.md` defines it (a check's chosen questions or draw, and the page its "Go over it" leads to; an exam's plan, pass mark, attempts, wait, time limit, navigation, feedback, retakes, integrity and adjustments), and the questions it can use, each with its topic, format and whether it is ready. A course with no test can add a knowledge check or an exam from here.

Working by yourself, the right panel shows, for an exam, each row of its plan against the ready questions its bank holds, marked when the bank cannot fill it.

### Look

The icon (background colour, your own colours, the picture, the automatic icon) shown large and at the three sizes learners see it; the cover; and how learners will see it: the real Catalogue card and the icon as it sits on Learning, both drawn by the learner's own components and updated as anything changes. The summary and short name can be changed here as well as in the Brief. Working by yourself, the right panel lists the findings of the icon checks (`learner-design.md`, section 2) and what the checks look for. A choice of icon with a problem is shown and not saved.

### Review

The designer's command centre for a course's review, round by round (section 23).

- Rounds, the site's rule with See the rule, and, while the course is a draft, Ready to send?: the readiness list, grouped by stage. A stage with nothing to put right says so in a line. Each thing to put right has a Fix button that goes to its stage with its item or module selected. The list is the same one the server uses to decide whether a course may go for review, with one addition: an exam whose plan asks for more ready questions than its bank holds.
- Reviewers for this course: sending for review (reviewers, the final approver where the rule asks for one, a brief for reviewers and a date), taking the course out of review, returning it to draft, and the review report. Then Claude for this review, the brief for the final approver, and each reviewer of the latest round with their comments (section 23). The reviewing itself stays on the review page (`course-reviews.md`). Try it as a learner opens Preview (section 7) at a phone's, a tablet's or a desktop's width.
- Working by yourself, the right panel lists the open comments, each with its number and writer, the place it is about (the page and the block), Must fix and its label in words, a suggestion as "Now" struck through and "Suggested" underlined, its words, and what else it carries ("With 2 files", a spoken comment, links), so the designer can see what each asks before opening the review page. The list of what to put right names an item's part when another item has the same title ("The page "Introduction" in part 2 is empty").

### Publish

A summary of what is about to go out; who gets it (who can see it, groups or a rule, enrolling themselves, leaving, the due date, when access ends, and the way to Learners and enrolment); completion and certificate (complete when, certificate, how many months certificates last, what happens to people on an earlier version, CPD hours); published versions, each of which can be viewed or restored as the draft.

The publish action is held back until the site's rule (section 23) allows it: by default until the course is approved; with a final sign-off, until its final approver has signed the version off; with no review needed, a draft whose checks are done. Beside it is the reason: how many things there are to fix in Review, that it is in review, that reviewers have not approved this version yet, or that it waits for the final approver (or for one to be named). The server checks the same rule when anyone publishes. A template shows "New course from this template" in its place.

## 6. More

The More menu in the top bar holds what applies to the whole course: Find and replace, Preview as a learner, Sources, Build with Claude, Learners, Reviews, Change history, Copy, Save as a template (or New course from this template), and Archive or Restore from the archive. Undo and Redo are first in the toolbar, on every stage.

## 7. Preview

Preview, and "Try it as a learner", open the learner's own pages: the course home (`/learn/{course}/about?preview=draft`) and then the course view (`/learn/{course}?preview=draft`, `docs/features/course-view.md`), with the course on its own page, its bar, Contents, the end of each part and the finished screen. They are the same pages and the same components a learner uses, given the draft in place of an enrolment, so Preview follows whatever those pages become. A banner on every screen says it is a preview and leads back to the builder; on the course home it also leads to the carry-on screen. Nothing is recorded: no enrolment, progress, attempt, time or certificate. Only people who can build or review courses can open a preview. `?preview=3` shows published version 3. The earlier address (`/admin/courses/{course}/preview`) leads to the player.

At Phone or Tablet the preview is the same page in a frame of that device's width (390 or 820 pixels), so it lays out exactly as it would on that device. The framed page carries `frame=preview`, which is the only case in which the site lets a page be framed, and then only by its own pages (`app/server/security.ts`).

## 8. Every screen size

The builder works from 320 pixels wide upwards and on touch screens, so it also works for anyone who zooms in (WCAG 2.2 1.4.4 and 1.4.10). Below 1100 pixels it is one column that scrolls as a page: the top bar wraps onto rows (the course, then the stages, More and Next), the stage's tools are one menu in the toolbar, and the two side panels become sheets that rise from the foot of the window, opened from a bar there (Parts or Library, and Checks and feedback, Coach or Claude: the right sheet is named by what it holds), each with a heading and a close button. At a phone's width (900 pixels and below) the stages are one menu at the top ("Content · 3 of 7") and View as shows its icons, each named. While a sheet is open, focus is inside it, the page behind is dimmed and cannot be reached, and Escape or the dimmed area closes it, putting focus back on its button. On a touch screen the drag handles are hidden; Move up and Move down in the toolbar do the same. Whatever the keyboard reaches is scrolled clear of the bar at the foot.

## 9. The courses list

Courses, templates and question banks are three views of one area, each a list on the next-gen look's list pattern (`docs/features/next-gen-look.md`, "The list pages"; tests DB5 to DB8). The list shows each course's icon, title, category, parts and when it changed, its state and any live version; the headings sort it, and the search narrows it. Above the courses (not the templates) a strip shows how many are draft, in review, approved, live or archived, each course in one part, and a part pressed lists only those. Choosing a course shows it in the right panel: its state, live version, category, parts and last change, with Open (to the builder) and Preview as learner at the foot, and its actions: copy it, save it as a template, archive or restore it, and delete it while it has never been published. A template's panel offers Copy this template, New course from this template and Delete this template. "New course" opens the start screen.

Question banks is a list of banks with their ready and draft questions, which sort; choosing one shows it in the panel with Open and, while it is empty, Delete. Naming a new bank above the list stays the page's one main action. A bank's own page lists its questions with a strip of ready and draft, a search, and topic and kind behind Filters, all in the address; the headings sort. Choosing a question shows it in the panel with Open and Delete; with no question chosen the panel holds the bank's name and description to change, and its topics with how many are ready and in draft (on a phone these follow the list). Add a question, in the top bar, is the bank's one main button and offers every kind of question; Import from a spreadsheet sits beside it.

## 10. With Claude

The hand-over sheet below is replaced by Send to Claude, and the panel is the four steps of section 24; what it shows about the connection and the drafts is as described here.

Claude works in the person's own Claude app. The site cannot start it and cannot see what it is doing. So Claude's panel (Work with, Claude) shows only what is true on the site, and only for the stage on screen:

- Whether the person's Claude app is connected, and when it is not, why and where to put it right. It says "Connect Claude to this site first", with "Add to Claude", which opens Claude with this site filled in (`admin-assistant.md`, section 2), and "Connect Claude", the page with every step and whether the person is connected. Starting a course with Build with Claude says the same. Once connected, the builder sees it when the person comes back to it, with nothing else to do. While connections are switched off for the site it says so, and that an administrator can switch them on in Connect Claude.
- While the Claude app is not connected, the panel says to connect it first, with the ways to, and that Yourself or Coach carry on without it; drafts already waiting are still shown.
- Jobs for this stage: jobs that fit the stage and whatever is selected. A plus adds one to the list; it then shows a cross, which removes it.
- For Claude: the jobs on the list for this stage, and how many more are on other stages. Each job says where it points; a job Claude has collected says so. The whole list is handed over at once.
- Hand over to Claude: opens a sheet with four steps (check the list; copy the one-line request; paste it into your Claude app and send; come back here). Copying records the hand-over, after which the side shows the time it was handed over. With nothing on the list the button is off.
- Arrived from Claude: each draft for this stage with Claude's note, what keeping it would do, and Keep and Discard, then how many are waiting on other stages with a way to each. A note from Claude has "Got it" in place of Keep. A draft for one block of the page that is open is shown on the page, under the block it is for, so the two can be compared.

Keep first saves anything not yet saved, then applies the draft on the server and loads the course again.

Coming back to a course with drafts waiting, a pop-up says, once a visit, what arrived ("the outline, 3 pages and questions for 1 test") and that nothing is in the course until it is kept. Keep all keeps them one after another in order, the brief and the outline first so the pages and questions have their places, through the same Keep; icons sent to choose between are left for the person, and one that cannot be kept is left waiting while the rest are kept. Review one by one opens Claude's panel on the first stage with a draft; Later closes the pop-up.

Claude is told (`app/server/claude-course-tools.server.ts`) to work only from the course's own sources, to ask the person rather than use general knowledge where they do not cover something, to name in each draft's note the source each fact came from, and to end by checking with `read_course` that its drafts are waiting and telling the person that nothing is in the course until they keep it. Nothing shows as "being written", no button claims to open or start Claude, and a draft has no "try again".

Jobs are offered on Sources, Brief, Outline, Content, Test and Look. Review offers one (a check of the whole course against the brief). Publish offers none: Review and Publish stay with the person.

## 11. Build with Claude

A page of steps (`/admin/courses/{course}/build`): whether Claude is connected; put your material in Sources; copy the starting request; check each stage as it arrives. Beside them, "Arrived from Claude" lists the five stages Claude drafts, each with how many drafts have arrived, when the latest came and how many are waiting. Under it, "Waiting for you" shows each draft waiting with Claude's note, what keeping it would do, and Keep and Discard, as the With Claude side does, so they are decided there rather than on a page of their own. See every draft leads to the drafts page (`/admin/courses/{course}/drafts`), which keeps its address: it works at every screen size and lists the drafts already decided. An example conversation is shown, marked as an example.

## 12. What changed in the course model

Three things were added, all optional, so every course saved before still loads and saves unchanged (no migration).

- `details.prerequisites`: what people should already know.
- On every item, `covers`: the outcomes it covers, by their place in the brief's list. Removing or moving an outcome in the Brief moves these with it.
- On every item, `minutes`: the time it takes. Without it a page's time is worked out from its words at 200 a minute.

`details.size`: the course size, `S`, `M` or `L`, left out until the designer chooses; read through `courseSize()`, which suggests one from the course's length while it is left out.

`readiness()` now says which stage each check belongs to and whether it is something missing or something wrong. What it checks is unchanged.

## 13. Accessibility

Built to WCAG 2.2 AA.

- Everything works by keyboard, in the order it appears: the stages are links, the current one is marked (`aria-current="step"`) and each says its state in words.
- Every drag has a menu entry and a key that does the same (2.5.7), and each move is announced.
- The hand-over sheet is a modal dialog: focus stays inside it, Escape closes it and focus returns to the button that opened it.
- Icon-only buttons have names. Selected things are marked as current or pressed.
- Contrast holds in light and dark, including on the glass bars. Nothing is told by colour alone: a stage's state, how far an item has got and a draft from Claude each have a mark or a shape and words.
- Targets are at least 24 by 24 pixels.
- With "prefers reduced motion", or the site's own setting, nothing animates. With "prefers more contrast" the glass is solid.
- A folded pane cannot be reached with Tab and is hidden from screen readers; its button says whether the pane is open and names it. The skip link leads to the middle pane.

## 14. Where everything from the earlier editor went

Nothing the earlier editor and course pages could do has been dropped.

| Capability | Where it is now |
| --- | --- |
| Title, short name, short description, full description, category, tags | Brief, The course and Size and level (summary and short name also in Look) |
| Outcomes | Brief, as a list |
| Who it is for | Brief, Who it is for |
| Estimated time, CPD hours, level, course code | Brief, Size and level |
| Wording advice on the card's words | Under each field in Brief; again in Look |
| Course image and its description | Look, Cover |
| Icon: picture, background, own colours, automatic icon, checks, a choice with a problem not saved | Look, Icon |
| Cover, and going back to the one made from the icon | Look, Cover |
| Who can see it, groups, the rule editor with its count, self-enrolment, leaving | Publish, Who gets it |
| Due date, access ending | Publish, Who gets it |
| Order | Outline, Moving through the course |
| Complete when, certificate, how long certificates last, what happens on a new version | Publish, Completion and certificate |
| The rules read back as a sentence | Publish, the right panel |
| Modules: add, title, introduction, when it opens, move, remove | Outline (the module and its inspector) |
| Items: add each of the six kinds, title, required, duplicate, remove | Outline |
| Items: move by button, by Alt and an arrow key, by dragging, between modules | Outline, plus Move to module |
| Files dropped to make items (video, PDF, picture, package) | Outline |
| Page blocks: heading, text, picture, callout; add, insert between, "/" in an empty block | Content |
| Page blocks: move, drag, remove; picture upload, description, caption | Content |
| Bold, italic, lists and links in text | Content, the bar at the foot of the page |
| A page's "done when" | Outline and Content, the item's settings |
| Video: file, preview, captions, transcript | Content |
| Document: file, description, preview | Content |
| Package: upload, replace keeping progress or starting again, link to its checks | Content |
| Package: done when, pass mark, attempts, score that counts | Outline and Content, the item's settings |
| Package test run and checks (`package-checks.md`) | The package's checks page, reached from Content and Review |
| Knowledge check: introduction, chosen questions or a draw, bank, topic, how many | Test |
| Exam: introduction, plan, pass mark and how it was set, attempts, wait, time limit, navigation, feedback, when answers show, retake modules, integrity, adjustments | Test |
| Question banks and question editing | Their own pages, reached from Test (each question, each bank, Add question) |
| Saving as you type, the saved state, a conflict and Reload, the warning on leaving with unsaved changes | Every stage; the state is in the top bar |
| Undo and Redo | More, and the bar at the foot of a page |
| The readiness list with Fix | Review |
| Send for review, changes asked for, open the review, take out of review, return to draft | Review |
| Review rounds, comments and the report | The review pages, reached from Review and More; open comments listed in Review |
| Publish | Publish |
| Published versions: view and restore | Publish |
| Copy, save as a template, new course from a template, archive and restore | More (new course from a template also in Publish) |
| Sources | The Sources button on every stage |
| Learners and enrolment | Publish and More, to the Learners page |
| Preview as learner, at a phone's width | Preview on the stage bar; Try it as a learner in Review (phone, tablet, desktop) |
| New course from a shape or a template | The start screen; the single-package shape became Import a course |
| Package checks: findings, exceptions, holding a course back | Unchanged: the server still holds a course back at send for review and at publish. The course kit that also built packages was |
| Locked while in review or approved | Every stage, with the reason at the top |
| Templates | Built in the same stages; Review says what a course made from it would still need |

## 15. Choices made in building it

The builder shows only what the product records: where it has no true figure for something, it shows the nearest true thing or leaves it out. (The choices made for its look are in section 16.)

- The whole-course actions are in a More menu in the top bar, so the bar keeps to the stages and the next step.
- Block kinds: text, heading, picture, callout, steps, a worked example, a quick question, and a video or a document inside a page (section 18).
- No reading age, which the product does not measure. The page and the selected block show their word counts.
- No "draws on" link from a page to a source, and no "used in" on a source. The product does not record which source a page was written from.
- Questions belong to topics. An exam draws by bank and topic, so Test shows the plan against the questions ready for each topic. Each outcome's question count in the Brief comes from the outcome written on the question.
- Questions were first edited on their bank's pages, opened from Test. Since section 25 they are also written in the test's own pop-up and kept in the same bank.
- The icon guidelines show the findings of the real checks and a plain list of what they look for, so a tick always means a check that ran.
- Card wording: the label, first line and second line are shown as they are worked out, and are changed where they come from, so the card never disagrees with the course.
- No renewal reminder or "refresher due" in the builder. How long certificates last is one setting, "Certificate validity (months)"; the reminder before a certificate expires is a site-wide email (Notifications), so every course reminds people the same way.
- No "schedule for later" on publishing and no "tell them" setting: a version goes live when the designer publishes it. No count of people who will be enrolled, as the product cannot know in advance who will enrol. Each version's "What's new" note was added with the builder's own functions (section 17).
- Review shows no "reading level" row, as nothing measures it. Reminding and replacing reviewers came with the Review stage (section 23).
- Jobs for Claude on Review are limited to one (checking the whole course against the brief), and Publish offers none, as Claude never publishes.
- Links cannot be sources: a source is a file kept with the course, with its version, so the course can always be checked against what it was written from.
- "Copy one of yours" offers courses that have been published, and copies each as its draft stands now, not its published version. A course never published is copied from More.

## 16. The builder in the next-gen look

How the builder looks and where its controls sit.

### A workspace of its own

The builder fills the window, like the course view, with no site menu and no site top bar: a person building a course works in it for a long stretch, and every pixel of width goes to the course. It keeps to the look's fixed rules (`next-gen-look.md`): panes that meet edge to edge with a fine line between them, bars of glass, 13 pixel text with 11 pixel labels and 17 pixel headings, neutral shades in light and in dark, and the accent kept for the next step, the place you are and the focus ring. The stage marks, the dots that say how far an item has got, the kinds of item, the tags and Claude's part lost their own colours: each is told apart by a mark, a shape or its words.

The builder has one way around (tests: section DZ): the step bar as the only way between stages, a toolbar under it, one list of the course's parts on the left and Work with at the head of the right panel. This section describes it as it now is.

- **The top bar** is for the course. From the left: Back to Courses; the course's icon and title, with one quiet line under the title: its state, "Saved", "Saving…" or "Not saved" and, once a version is live, "Version n is live", which opens the versions; the seven stages, the only way between them; Compare, once a version is live; More; and the next stage as the one button in the accent on the screen. A stage shows a tick when it is done, an exclamation mark when it needs attention and its number while it is not finished, and says the same in words. Every stage keeps its name and its mark (its number, a tick or an exclamation mark) at every width, so the stages read as steps in order; with less room they sit closer together. The title has the width the bar can give it: a title of 40 characters reads in full at 1300 pixels and wider, and of 25 at 1100; one still too long ends in an ellipsis and is whole in its tip and for a screen reader. To make that room, below 1440 pixels Compare is its mark alone, named in its tip and for a screen reader, the stages sit closer together and, below 1300, the next stage's button reads "Next", still named in full for a screen reader. Nothing in the bar runs into anything else at any width the builder works at. A course with nothing in it has no stage ticked: Test is done only once the course has something in it and needs no test, or its tests are in order.
- **The toolbar**, under the top bar like a word processor's, starts with Undo and Redo, then has the tools for the stage on screen in named groups, the rarer ones under More, and at its right View as (on Content, with a page open) and Help, which opens the Help panel on the builder's guides. Every tool is one of the builder's own actions, and one that needs something selected is greyed out with a hint saying so ("Select a block to change it"). Content: Insert (Text, Heading, Picture, Video, Callout; Document, Steps, Worked example, Quick question and add-ons' blocks under More), a new block going after the selected one or at the end of the page; Format (Turn into, Bold, Italic, Bulleted list, Numbered steps, Link, or a picture's, video's or document's width); and Block (Move up, Move down, Copy, Copy to another page, Remove). Outline: Add (Module, Page, Knowledge check, Exam; Video, Document and Course package under More), to the selected module or the last, and Move for the selected item or module. Test: Add question (Single choice, Multiple response, True or false; the other kinds under More), written in the bank the test draws on, and Question bank. Brief: Add an outcome. Look, Review and Publish: the tools that take you to their modules (Choose icon, Cover picture, Card wording; Ready to publish?, Choose reviewers; Who gets it, Published versions) and Preview as a learner. Comparing, the toolbar has Marked up, Side by side and Done. Below 1300 pixels the tools show their icons, each named in its tip and for a screen reader; below 1180 the groups' names go; in one column the stage's tools are one menu.
- **View as**: Computer, Tablet or Phone, in words, shows the page in the middle at that width (840, 640 or 390 pixels).
- **The left panel**, on Outline, Content and Test, is one list of the course's modules: the course's time against its target, each module with its minutes and each item with its own, a mark for something to put right, a spark for a draft from Claude waiting, and while comparing which changed. Choosing an item opens it where it is worked on, in Content or in Test. "Where is it taught?" has a numbered button for each outcome in the Brief: pressing one outlines the items that cover it, and a screen reader hears how many. The Library (the course's sources and media) is a tab beside Modules; on the other stages the left panel is the Library. A course with no modules says so, with Add a module.
- **The middle pane** holds the work. On six of the seven stages, and for a video, a document or a course package in Content, it is a form or a list in one column no wider than 800 pixels: each section is a heading over a fine line, a field is a row with its name on the left and the field on the right, and a list has rows 44 pixels high with a fine line between them. Nothing is on a card.
- **The right panel** starts with Work with: Yourself, Coach or Claude (section 2), with the count of things to put right on Coach and of drafts waiting on Claude. It shows only what belongs to the stage on screen. With nothing selected it says how to select something. In one column its button in the bar at the foot carries a count: the drafts from Claude waiting, or on Review, working by yourself, the open comments.
- **One blue button per screen: Next.** Everything else (Keep, Hand over to Claude, Copy request, Upload, Send to the reviewers and the stages' other buttons) is drawn as the quieter button. A pop-up that asks something keeps a blue button for its own answer.
- A message about the whole course (what an action did, a save that failed, that the course is locked and why) is a strip under the toolbar.

### A page on its pasteboard

In Content a page is edited on a pasteboard, as a sheet drawn the way learners will see it: the course view's reading column, its type and its own blocks (`course-view.md`, section 4a). The module is named over the title, the key point has the mark in the course's colour at its side, a callout is the outlined box with its kind in words, and a picture sits in the media frame. The sheet is as wide as a desktop's, a tablet's or a phone's page, and at a phone's width it lays out as a phone does, with media edge to edge. Above the sheet is one line saying what is open, where it sits in the course and how many words the page has, with the buttons to the item before and after.

What acts on the page and on the selected block is in the toolbar (Insert, Format and Block), and the width the page is shown at is View as. The selected block has an outline in the accent with its kind on a small tab. The plus between two blocks shows in the gap as the pointer or the keyboard reaches it. A course that cannot be changed has its tools greyed out, and View as still works.

### The start screen and the drafts page

Both stay in the site's own frame and are drawn in the same language: the four ways in are cells divided by fine lines, the seven stages and the drafts to carry on with are sections on the pane, and nothing is on a card.

The functions that change what a course stores are in sections 17 and 18.

### Choices made in the look

- The stages other than Content have no heading of their own in the middle pane: the step bar names the stage, and each section keeps its heading.
- The pasteboard is the window's own shade, one of the shades the look already checks words against, so no new shade needs its own contrast checks.

### Choices made in the way around

- The toolbar calls the block Callout, the name it has everywhere else in the builder; a callout's kinds are Note, Key point and If you find a fault.
- Outline adds an Exam, the kind's name everywhere else, rather than a "exam".
- Brief's Fill from sources and Suggest outcomes, and Look's Upload picture, are not toolbar tools: drafting from the sources is one of Claude's jobs in the right panel, and the cover's upload is on the page, which Cover picture leads to. The Brief's tool is Add an outcome.
- View as is on Content only, as the other stages' middles are not pages as learners see them; there it would change nothing.
- The Format and Block groups hold the selected block's tools that were in the bar under the page (the text styles, and Move, Copy, Copy to another page and Remove); Turn into is in the inspector only, where it already was, which leaves the toolbar room for View as with its words.
- Below 1100 pixels (not 900) the builder is one column with the bar at the foot, as it already was, so it works on a laptop zoomed in; the step bar becomes a menu at 900 pixels and below.

## 17. The builder's own functions

### The course map

The course map's work is done by the parts list in the left panel (section 16): each part and item with its minutes, the marks for something to put right and for a draft from Claude waiting, the item open marked as current, each item's name saying all of it in words, and "Where is it taught?" for the outcomes. It is drawn from the draft as it is edited, so it follows the Outline at once, and choosing an item opens it in Content, or in Test for a knowledge check or an exam.

The review's Overview still draws the course as bars (`app/components/review/course-map.tsx`): each as long and as tall as its minutes, in the accent where a page changed since the last round, with a dot over a page that has open comments, a key in words, and each bar opening its page.

### The page step by step

Every setting is always shown, and the page step by step is in the coach (Work with, Coach) on Content:

- Give the page a title; say the one thing to remember (the key point); explain it in plain words; show it (a picture, a video or a document); describe what it shows in words (a picture's description, a video's captions and transcript); check they have understood (a quick question). Each is ticked when it is done, and the next one has the way to do it: Write it now puts the cursor where it is written, Choose from the library opens the library, Add a quick question adds one.
- Start a new page from a layout: Explain an idea (words, a picture, more words), Show the steps (words, numbered steps, the key point) and Watch and check (a video, words, a quick question). The page goes after the one open, in the same part, and opens.
- The way to the library, and at the foot which page this is, how many pages are still to write, and Next page to write.

### Layouts to start from

As well as from the coach, a page with nothing written on it offers the three layouts under its blocks: choosing one puts its blocks on the page, ready to be written. Undo takes them back.

### The media library

The left panel's Library, a tab beside Modules on Outline, Content and Test and the whole panel on the other stages. Sources lists the course's sources (background for the designer and Claude; learners never see them), each leading to the Sources page. Media in this course lists every file the course's file storage counts, newest first, whether the draft uses it or not: its pictures, videos, documents, recordings, captions files, uploaded icon and course packages, each with what it is and where it is used ("on this page", "Module 2", "the course picture", "the course icon", "not used yet"; a captions file is used where its video is); a long name or place wraps onto another line, never cut off. On Content the plus adds a picture, video or document to the page that is open, after the selected block. The plus at the library's head uploads more, through the same upload checks as every other course file (random names, the content checked, size limits), and anything uploaded on a page joins the library at once.

### Course storage

The library ends with File storage: how much file storage the course uses against what the site's hosting plan includes. One bar has three parts: the site's other files (solid), this course (striped) and the space left (the empty track), with a key naming each part and its size. Under it a line in words, for example "This course uses 240 MB. The site's plan includes 10 GB, and 3.1 GB is already used by other files, so 6.7 GB is left." From 80% used a warning says the storage is nearly full; over the plan the bar is full, the line says by how much, and the warning says files beyond it may cost extra or be refused by the host. The bar is a meter whose value is said in words, so nothing depends on colour, in light and dark. A file uploaded in the builder is counted at once.

A course's files are its pictures, videos, captions and documents, its icon and course picture, its packages and every version of its sources. The site's total adds review attachments, learners' evidence, other courses' files and add-ons' files. The sizes come from the site's own records of each file stored, so they are the same on every host.

The allowance is File storage on Site and branding, "File storage your hosting plan includes", in GB and empty until an administrator gives it. Without it the library says only how much the course uses and how much the site holds in all, with a link to the setting for an administrator. The bar is advice: the upload limits on each person and on the site still decide what may be stored. Tests: EV1 to EV12.

### The coach

Coach is the middle choice at the head of the right pane, with a count of the things to put right. It lists first what holds the course back from review, the same list as the readiness list, each with a sentence saying whether it needs adding or correcting and in which stage, and Fix, which goes to its stage with its item or part selected. Under that, "Worth a look": advice worked out from the course that never holds it back (`app/config/course-coach.ts`):

- an item much longer than the rest (six minutes or more, and more than two and a half times the usual);
- an outcome no item covers, or one covered but with no question written for it;
- a page of more than 1,000 words, sentences of more than 25 words on average, a page with no key point, a page of words alone;
- the course's minutes far from its target length;
- and, for the page that is open with nothing to say about it, that it reads well.

Each piece of advice about an item has Open it.

### Copy a block to another page

The toolbar's Block group has Copy to another page for the selected block, listing the course's other pages by module. The copy goes at the end of the page chosen, with ids of its own; the notice says where, and Undo takes it back.

### Find and replace

Find and replace, in More, opens a dialog: what to find, what to replace it with, Match capitals and Whole words only. It says how many times and in how many places the words are, lists each place (a part's title or introduction, an item's title, a page's key point, any block's words, a picture's caption and descriptions, a video's caption and transcript, a check's introduction) with Go to it, and replaces on the page that is open or everywhere. A replace is one change, so Undo takes all of it back; what is typed as the replacement is used as it is.

### Versions and Compare

Once a version is live, "Version n is live" on the line under the course's title opens the versions: the draft (how many changes since the live version, and Compare with version n), the live version (when and by whom it was published, how many people are on it, and View) and earlier ones (View, Restore as draft, and the first line of their "What's new" note), with the way to Published versions in Publish.

Compare, in the top bar, sets the draft against the live version (`app/config/course-compare.ts`). Everything is compared by the ids the course gives its modules, items and blocks:

- The map marks each changed item "•" and each new one "+" and dims the rest; each item's name says it changed.
- The middle pane shows the page marked up, with words taken out struck through and words put in underlined (and said for a screen reader), each changed block outlined and labelled ("Changed", "New in the draft", "Taken out in the draft"), or Side by side, the live version and the draft lined up block by block. The bar at its foot chooses between them and has Done.
- The left pane lists the items that changed; the right pane lists each change in plain words: on this item, then elsewhere in the course (the brief's fields, who gets it, the rules, modules added, taken out, renamed or changed, items added, taken out or moved, and for a page its title, key point, settings, each block added, taken out or changed, and blocks moved). Each has Put it back, or Take it out for something new, which changes only that in the draft, as a change Undo takes back.

Leaving Content, or Done, ends comparing.

### What's new

On Publish, once a version is live, "What's new since version n" is made from Compare's list (several changes on one page are one line) and can be changed. Publishing keeps the note with the version (`course_versions.notes`, up to 4,000 characters), and the versions list shows its first line.

### Choices made in building it

- Coach lists the readiness list as it is; "an outcome taught but never tested" is advice, because the readiness list, which the server also uses, does not hold a course back for it.
- The library's sources say their version and file, not whether Claude can read them; that is on the Sources page, which is where it can be put right.
- The tooltip on the map is the browser's own (the item's name in words), which screen readers and zoom already handle.
- Learners are not shown the "What's new" note; it is kept with the version and shown in the builder.
- "People part-way through" a version counts everyone enrolled on that version and not finished, the one figure the product records for it.

## 18. Media inside a page

A page can hold a video and a document between its words, as well as pictures. Add has Video and Document; the library adds any of the course's files. Each is drawn on the page as the learner will see it, in the course view's media frame (`docs/features/course-view.md`, section 4a), with its fields under it while it is selected:

- A picture: its file (PNG, JPEG or WebP, up to 5 MB); "Alt text", a sentence a screen reader reads in its place (required; for a picture that is only decoration, say so); a caption; and a written description, the picture's detail in words for anyone who wants it, which learners open with Description under the picture. Authors see it called a picture throughout.
- A video: its file (MP4 or WebM, up to 50 MB), the title shown under it, a captions file and a transcript. The captions file field says what it is (the words spoken in the video, timed to show as it plays, saved as a .vtt file) and that most video editing and captioning tools can save one; until there is one it adds that it is needed before the course can go for review. Without captions or a transcript the video is something to put right on the readiness list; without a file, something not there yet.
- A document: its file (a PDF, up to 20 MB) and what it is called on the page (its file's name when left empty). On the page it has Open and Download, as learners see it. Without a file it is something not there yet.

Every file field (a picture's, a video's, its captions', a document's, and the course picture's in Look) is one line naming the file in use by the name it was uploaded with, or "No file yet", with a button beside it: Choose a file, or Replace once there is one. The browser's own file control is kept for the keyboard and screen readers but not drawn. A file being uploaded says so on the line; a file that cannot be used says why under it, in the words of the field (a captions file that is not one: "the .vtt file your video editing or captioning tool saved"). The readiness list names a video by its title, or its file's name, so two videos on one page can be told apart. A video's line gives its length, read from the file. The library's "on this page" means the page open in Content, however it was reached. In Guided a page counts as still to write while any of its steps is to do, and the layouts are rows, each name on one line.

The width a picture, a video or a document is drawn at is chosen in the toolbar's Format group while it is selected: Column (the reading column), Wide (wider than the column, where the pane has room) or Full (the whole pane). Without a choice a picture and a document sit in the column and a video is wide, as before. On a phone every width runs edge to edge. The selected block's outline and its name wrap the media at the width chosen; edge to edge the outline is drawn just inside it, with the handle for dragging above its top right corner. The selected block's name is drawn over the plus line of the block above it, so the line never strikes through it.

Fix on the readiness list leads to the block that needs putting right when the check is about one (a video without captions, a picture without a description): the page opens with that block selected and its fields in view. The kinds of block opened from the plus between blocks come fully into view.

What a course stores: two new kinds of block, `video` (`fileKey`, `fileName`, `captionsKey`, `transcript`, `caption`, `width`) and `document` (`fileKey`, `fileName`, `caption`, `width`), and `width` on a picture. Each is optional, so every course saved before loads and saves unchanged. A video or a document with a file counts as half a minute in the page's time, as a picture does. Claude reads their words and can keep one where it is, by its id, but cannot add one or change it; add-ons read a video's caption and transcript and a document's caption and file name. A video and a document can still be items of their own.

## 19. The Design screen

### The top bar

From the left: the way back to Courses, and the course's icon, title, state and whether it is saved; in the middle, Design, Review and Publish; at the right, for someone who can build and review courses, "You're the designer", a menu that opens the review screen; Help (on Design); Compare once a version is live; More; and the stage's own main button: none on Design, Send for review on Review, Publish version n on Publish. Publish shows a lock while the course is not approved (and always for a template), and can still be opened. An item open in its editor counts as Design. On a phone the three stages are a menu at the top.

The seven stages' addresses still work: `?stage=brief` opens Design with Edit course home, `?stage=look` with Cover and icon, `?stage=outline` opens Design, and Content or Test open an item's editor (the one named, or else the first there is). The Design screen's own address is `?stage=design`, with `&open=home`, `look`, `map` or `preview` while a pop-up is open, and `&part=` for the selected module.

### The course home

One line: the icon, the title, then the summary, the time, who it is for and how many outcomes. Beside it:

- Preview as a learner: the learner's course home for the draft, in a frame on a computer's width or a phone's, with a way to open it in full.
- Outcome map: each outcome against the items that teach it (pages, videos, documents, packages that cover it), the knowledge checks that practise it and the exams that test it (marked as covering it, or holding questions written for it), with the number of such questions; a gap is said in words (Not taught, No practice, Not tested) and its row is tinted. Items that teach no outcome are listed. Every name opens the item.
- Edit course home: the course home's fields beside a preview of the learner's course home that follows what is typed. First the goal at work (the change wanted at work, what people must do on the job, "Is a course the answer?" as Not decided yet, Yes, Partly or No, and a note), seen only by the designer and reviewers; then the course (title, summary, short name, category, language, full description, and Cover picture and Icon, which open Cover and icon); who it is for; what people will be able to do; and length and level (target length, level, CPD hours, course code, tags). An outcome with a word nobody can see happen (know, understand, be aware of, appreciate, learn about, be familiar with) has advice under it saying to name what people will do instead.
- Cover and icon (from Edit course home): Automatic; Claude draws three, where Claude is connected to the builder, which adds the request to those for Claude and shows the three icons to keep or discard when they arrive; Upload your own, an SVG or a square PNG (section 25); the background colour or your own colours and a picture, as Look had; the cover; and the course picture, JPEG, PNG or WebP of at least 1,600 × 900 pixels (16:9) and up to 5 MB, shown to reviewers; a smaller one is refused with its own size, by the same picture rules the site's other pictures are checked by (`app/config/picture-rules.ts`). Beside them the Catalogue card, the icon at the sizes learners see, the short name and the icon's checks.

Each pop-up is a native dialog: the page behind is out of reach, Escape or Done closes it, and focus returns to where it was.

### Settings and Library

The left panel's Settings: Course size; Moving through the course (module by module, any order, strictly in sequence); Completion and certificate (complete when, the certificate, how many months it lasts, and what happens to people on an earlier version, as two choices written out in full); and Price, while course purchases are on (whether learners buy it, the price, the currency and the public page). The settings' headings are all in the same case, and a help mark stays on the line with its heading's last word. A price can be set while the course is designed, before learners may enrol themselves: the panel says so, and it is offered once a published version lets them (section 26). Once a version is published, Save the price asks first; Price history lists each change from Change history, newest first, with the date and who made it. The buy link and the button for the organisation's own website are in Publish. Library holds the course's sources and media.

### Modules and the drag-in bar

The modules are numbered cards, three to a row on a wide screen, two on a laptop, one where there is less room. Each card has its number (in the module's colour where one is chosen, with a band along the card's top, section 25), its title (or "Module n" alone while it has none of its own), how many items and minutes, and a menu (Move earlier, Move later, Remove this module, which asks first when the module holds anything, section 26); and each item in it its kind, its title, its line (such as "Page · 3 min"), a "!" where the readiness checks find something to fix, and a pill: Required or Optional (Counts for an exam), a menu that changes it, or Practice for a knowledge check, which never counts. Clicking an item opens its editor; its menu opens it, moves it up, down or to another module, duplicates it and removes it. A click on a card selects it and outlines it, and the right panel shows its settings. Cards or Compact switches between cards with their items and cards alone, remembered in the browser. "+ Add a module" adds one at the end, selected.

The drag-in bar sits above the modules and stays there as the page scrolls, tinted so it is not mistaken for the top bar: "Drag into a module, or click to add to Module n", then Structure (Module), Content (Page, Video, Document, Course package), Activities (Knowledge check, Exam) and Changes (Undo, Redo). A tile clicked adds to the selected module; dragged, it adds where it is dropped. Every tile is the same width; with less room the least used fold into More (n), in this order: Course package, Document, Exam, Video, Knowledge check, Page. Upload files makes each file chosen (a video, a PDF, a picture or a course package) an item in the selected module; files dropped on a card go into that module. Modules are dragged by their top, items between and within modules; each move can also be made from the menus, and Alt with the up or down arrow moves the item in focus. Each move is announced and focus stays on what moved.

Since stage 3 the bar also has Worked example, Slides and Audio under Content, and Scenario, Evidence task, Live session and Feedback form under Activities (section 20); they fold into More first, least used first: Feedback form, Course package, Live session, Audio, Evidence task, Slides, Scenario, Worked example, then Document, Exam, Video, Knowledge check and Page.

### Below a laptop's width

Below 1,000 pixels wide, the Design screen says "Designing a course needs a bigger screen", and that reviewing and signing off still work there. Review and Publish work at every width.

### Built since

- Since stages 3 and 4 an item is edited in a pop-up and the right panel is Checks, Comments and Claude; the choices made there are in section 22. The review rounds, the reviewer's view and the approver's page are section 23.
- Since section 25 an icon can be uploaded (an SVG made into the icon's own shapes, or a square PNG) beside the automatic icon and Claude's, and each module can take one of the site's six colours from its menu; a module without one keeps the site's own.
- The bar holds the product's thirteen kinds of item (section 20).

## 20. Editing in pop-ups, and the new kinds of item

### An item's pop-up

A click on an item on its module card opens it in a pop-up over the Design screen. Its head names the module and the item, says whether it is saved, and has Full screen (Exit full screen to go back) and Close. Under it the item's own toolbar: Undo and Redo, then for a page Insert, Format and Block with View as Computer, Tablet or Phone, and for a knowledge check or an exam a new question of each kind and the question bank. Then the editor, the one section 5 describes for that kind, and beside it the item's settings (Required, Finished when, Teaches, minutes and topics), with Library as a tab beside them on a page, to add a picture, video or document from the course's media. Previous item and Next item at the foot go through the course in order without closing it; Done, Escape or Close go back to the Design screen with the item's module selected, and focus goes back to where it was. The Design screen stays behind, out of reach. Below 1,000 pixels the settings sit under the editor.

An open item's address is `?stage=design&item=<id>`. The old addresses still land in the right place: `?stage=content&item=<id>` and `?stage=test&item=<id>` open that item, and `?stage=content` or `?stage=test` alone the first item of that kind. An item that no longer exists opens nothing.

A module's settings (title, introduction, You can now, and when it opens) are a pop-up too, from Settings on the module's card or Module settings in its menu.

### Tests and exams

Beside the set-up section 5 describes, a test's pop-up has:

- Questions for each outcome: each of the course's outcomes with how many ready questions the test can draw that were written for it, against an aim of three to five for an exam (so a retake rarely meets the same question) and two or three for practice, marked where there are fewer, and how many ready questions name no outcome of the course.
- For an exam, Pass mark for each outcome (optional): a whole number from 1 to 100 per outcome. An attempt then passes only when the questions it drew for each such outcome reach its mark, as well as the overall pass mark; an outcome it drew no questions for is not held against it. Learners are told an outcome has a mark of its own.
- Learners see afterwards has Pass or fail, score and results by outcome: the result lists each outcome with how many were right, and an outcome to go over links to the items that cover it.
- Each question in the list shows its outcome, and a choice question its answers with the right one marked; a single choice with more than three answers says three is usually enough. A new single choice question starts with three answers, one right.

### Fade risk

Each outcome in Edit course home has Fade risk: High (rarely used), Medium or Low (used every day), Medium unless chosen. It moves with its outcome and goes when the outcome is removed, and decides the follow-ups learners get (`learner-plan.md`).

### The new kinds of item

Each is in the drag-in bar, has its editor in the pop-up and is checked by the readiness list. Since evidence is handed in on the site and marked, live sessions take bookings and record attendance, and scenarios branch (`course-view.md`, section 13).

| Kind | The editor | What learners see | Done when |
| --- | --- | --- | --- |
| Worked example | The task; each step with why; how many of the last steps learners work out first | The steps with their reasons; in a faded example the last steps shown one at a time when asked | Every step is shown |
| Scenario | The situation; up to twelve decisions, each with two to four choices, the best one marked, what happens after each and, where it branches, where it leads (After choice n, go to: another decision or an ending); up to six endings, each with its title, what happened and whether it is good; what they are told at the end, when it has no endings | One decision at a time: a choice shows what happens, then whether it was the best. Without branching they can choose again and go on; with branching a choice is final and leads on, and any ending but a good one offers Try the scenario again | The last decision is made, or, with branching, a good ending is reached (the server follows the choices made from the first decision) |
| Slides | A PDF of the deck and its notes | The deck on its plate with Open, and the notes under it | The end of the item is reached |
| Audio | An MP3 or M4A recording (up to 30 MB) and its transcript, which the readiness list asks for | The player, which never starts by itself, and the transcript | The recording ends |
| Evidence task | What learners do and show, what it is judged against, how to hand it in, and **Counts as done when**: **Staff accept it** (the default) or **The learner hands it in** | The task, the criteria and who marks it; Add files, A short note, Hand it in and Save for later; then waiting, Accepted, or Needs more with the marker's comment | Once accepted in Evidence to mark (`/admin/evidence`) by someone who builds courses, or once handed in where the designer chose so; Needs more takes it back |
| Live session | When it starts, how long, where, an https link to join, what to bring, and how many places (or no limit) | When, how long, where, the link and the places left; Book a place, Cancel my place until it starts, and Add to calendar | The organiser marks them Attended in Live sessions (`/admin/sessions`), once it has started |
| Feedback form | An introduction, up to eight questions each with two to six answers in words, and whether learners can comment; Use the readiness survey; Answers so far | The questions as choices and the comment box; Send your answers | They send it |

The readiness list asks of a branching scenario that every choice leads somewhere that exists, every ending has its words and a good ending can be reached. Its editor is a list of decisions with a Go to for each choice, and a list of endings, rather than a diagram, so it can be built and checked from the keyboard and read by a screen reader.

The readiness survey fills a form with four questions: how well the learner understands what was covered, how ready they are to use it at work, how likely they are to do things differently, and what support they will need, each with three answers in words rather than a score, and a comment. A feedback form is optional when added; every other kind counts. Answers are checked against the form (each must be one of its question's answers, every question answered, the comment at most 1,000 characters), stored encrypted, replaced if the learner sends the form again, included in the learner's own data export, deleted with their place on the course, and shown in the editor's Answers so far as counts and unattributed comments only.

## 21. The right panel: Checks, Comments and Claude

The Design screen's right panel has three tabs, each with its count when it has one.

- **Checks** (the count is what must be fixed): Must fix before review lists what on Design holds the course back from review, with a measure of how much is done and Fix on each, which opens the item, module or pop-up it is about. Worth doing lists the outcome map's gaps (an outcome not taught, with no practice, or not tested) and the coach's advice, each with Add for Claude, and Open it where it is about an item. Outcomes covered says how many items each outcome is linked to; an outcome no item is linked to says Link items to this outcome, which opens the Outcome map.
- **Comments** (the count is the open comments): the review rounds, then every reviewer comment as a thread: where it is, who said what, the replies under it, its round, Must fix where marked, done once resolved, and Go to it to open the item. Comments are answered on the review page, which View reviewer comments leads to; on Review the comments end with Read and answer comments, which leads there, so the panel does not repeat it. A box marks where the questions for reviewers will go.
- **Claude** (the count is what is for Claude and not sent, and the drafts back from Claude): the whole course's work with your own Claude, in four steps, described in section 24. Someone building with Claude opens on this tab.

Design, Review and Publish have the same three tabs (section 24). Beside an item in its pop-up, the coach (the page step by step) or Claude's jobs for the item show in place of its settings when that is the way chosen.

## 22. Choices made in building stages 3 and 4

- The item's toolbar has Style, bold, italic, underline, text colour, highlight, alignment, lists, link and table since section 25. There is no choice of font or size: a course takes its fonts and sizes from the site's look and skin, so every course reads alike and text can be enlarged evenly. There is no Quote style; a callout does that job.
- The pop-up's settings are the item's existing settings (Required, Finished when, Teaches, minutes, topics), so an item means the same wherever it is edited; a knowledge check is always practice, as before.
- The test editor's tools are named after the formats (Single choice, Multiple response, True or false, with the rest under More). Since section 25 each opens a new question in the pop-up, written there and kept in the question bank.
- A module's settings are a pop-up from a Settings button on its card and from its menu, so the card stays short.
- Add for Claude kept its list in the browser until Send to Claude was built (section 24).
- Comments shows threads read-only: Ask a question, Resolve and the questions tray with Send are on Review, under each reviewer (section 23), so each is done in one place, and Comments says how many questions wait with a way there. Rounds are numbered, not versioned, as the course's published versions have numbers of their own. Each module can take a colour since section 25; one without keeps the site's own.
- The new kinds' learner views were first kept simple; since decision 0077 evidence, live sessions and branching scenarios work end to end (section 20).
- While an item's pop-up is open the top bar (Compare, the versions, More) is out of reach, as the page behind a dialog is: close the item first. Since section 25 the pop-up lists the module's items down its left side, for moving between them.

## 23. The Review stage

### The site's rule

Settings, Review and sign-off (`/admin/review-rules`, for administrators; course designers can read it) sets what every course needs before it is published: No review needed, A review (the default) or A review and a final sign-off. It is one setting in the configuration model, with Change history and Undo. The Review stage says which applies in a line, with See the rule: a pop-up listing all three with this site's marked, and, for an administrator, the way to the setting. The server holds every publish to it.

### Rounds

Each round of the course with the day it was sent, how it ended (in review, changes asked for, approved, approved and signed off, sent back at sign-off, taken out of review) and how many of its comments are done. The latest has a strip saying where it has got to: Sent, Reviewing, Back with you, then Next round or publish (Final sign-off where the rule asks for one), the current step marked for a screen reader too. Then what comes next, and the rules of a round in plain lines.

### Sending, and the final approver

Send for review takes the reviewers, the Final approver (only where the rule asks for one, and required then: one person whose user type can review courses, who can also be a reviewer), a Brief for reviewers and a date to review by. While a round is open, or once its reviewers have approved and before the approver's verdict, the designer can change the final approver. The approver's brief carries on from the round before.

### Each reviewer

Round n · by reviewer has a card for each reviewer of the latest round: their name, whom they took over from, their note once the round has closed, their progress (pages ticked off as checked out of the round's pages, as a progress bar with its value in words), and their verdict or standing (Not started, Reviewing, Approved, Changes asked for). While the round is open the designer has Remind (until they finish), Replace and Withdraw, each opening an "are you sure" box that says what will happen; Replace also asks who takes over. Reviewers taken off the round are listed under the cards: replaced by whom, or withdrawn, and how many of their comments are kept. Work through them in Design goes to the Design screen, whose Comments tab reads the same comments.

Under each card are the reviewer's comments in the round (and those of the one they took over from), each as a conversation: the comment, then each reply with "You" for the designer's. A comment not resolved has Go to it (the item's editor), Ask a question and Resolve; a resolved one says Resolved, and "Resolved automatically when you edited this block" when a save of the designer's changed the block, item, details or rules it is about; Reopen takes it back.

### Questions

Ask a question opens a box under the comment; the question waits, seen only by the designer, and the comment says "Question waiting to send". The questions tray above the cards says how many wait for each reviewer, with Send to them (asked first): one email lists them all with the comments they are about, and they show on the comments. The reviewer answers beside the comment, in the review, even after their round has come back.

### Claude for this review, and the approver's brief

Off until the designer turns it on (for the latest round). On, the designer asks their own Claude to summarise the round; Claude reads the comments and prepares the summary (points raised twice, disagreements, what it can fix from the sources, what to ask) as a prepared change, which the designer checks and saves on Check before saving. Only then is it shown here. Sign-off brief is a box the designer writes in and saves; their Claude can prepare it the same way from the review record.

### Emails

Review reminder, Review no longer needed (to someone withdrawn or replaced), Questions about your comments, A reviewer has finished (to the designer as each reviewer finishes while the round stays open, and when the final approver gives their verdict) and Ready for your sign-off (to the final approver when every reviewer approves). Each has its switch and wording in Notifications, and shows in the person's notifications on the site.

### Choices made in building it

- A round has no version number of its own ("Round 2 · v1.1"): rounds are numbered, and the course's published versions are numbered separately, so a number never means two things.
- The course stays locked while it is in review, as before, so reviewers read what will be published; work on the next version waits until the round ends. Approvals do not carry forward to the next round: each round asks every reviewer again, as anything may have changed.
- The rule holds for every course on the site, so a designer cannot turn it off for their own course.
- Reviewers are chosen with tick boxes, as before, so each is picked from a list rather than typed.
- Go to it opens the item's editor with the comment above it and its block, or the area of a picture it is on, outlined (section 38); the Design screen's Comments tab, built alongside, is where comments sit beside the items.
- Claude's summary and the approver's brief are prepared by the designer's own Claude when they ask it, and saved by them on Check before saving; nothing on the page starts Claude, as the work is done by the designer's own Claude.
- The reviewer's comments panel keeps Here and All open (every reviewer's open comments) beside Claude, so a reviewer sees what others have raised on the same page.
- The switch between the whole course and as a learner is at the top of the whole course and in the list of pages, not in the review screen's top bar, which it pushed wider than a tablet with larger text.
- The reviewer's whole course lists the modules and their items, each with Comment and Read it, rather than repeating the Design screen read-only; commenting on a sentence or a picture is done on the page, in Preview as a learner.
- The decision page and its confirm step stay at the end of the review; Finish my review in the panel is a second way to the same decision.

## 24. Claude's panel: For Claude, Send to Claude, With Claude and Back from Claude

Claude's panel is one flow, the same in the Design screen's Claude tab, beside an item in its pop-up when you build with Claude, and on Review, Publish and Sources. The Design screen shows the whole course's work, as it holds the whole course; an item's pop-up only that item's; the other places their own, with how many more there are elsewhere.

- **How Kanati works with Claude**, at the top, opens a pop-up with a picture of the four steps: collect what you need (in Kanati), work it through in your own chat (in your Claude), Claude sends the work back (from your Claude), keep what you want (in Kanati), with Send to Claude and Drafts come back drawn between the two sides. Under it: your conversation never reaches Kanati, with a link to What Kanati receives from your Claude (`/admin/claude/sent`).
- **For Claude**, with its count: what you have asked for and not sent, each with Remove. Jobs come from Add for Claude under Checks and from the jobs offered under Add for Claude for what is selected (the course home, the modules and the cover on Design; the page, the block or the test beside an item). The list is kept on the server for you and the course (`course_claude_jobs`), so it is the same on every computer.
- **Send to Claude** sends the whole list. The first time, it asks where you use Claude: the Claude app or your web browser, remembered in this browser and changed with Change under the button. It then opens a new Claude chat with your request typed in (`claude://claude.ai/new?q=` for the app, which asks once whether to add it; `https://claude.ai/new?q=` in a new browser tab) and records that it was sent. You press send in Claude. The words name the course and its jobs and tell Claude to read its briefing with `get_briefing`, collect the requests, use only the course's sources (asking you where they fall short) and send each piece back through the connection as a draft; they are at most 1,000 characters, counting the jobs that do not fit, which Claude collects anyway (`app/config/claude-send.ts`). How sending works shows the words, with Copy it instead. Once sent, the line under the button says when, and Send to Claude again sends anything added since. Without a connection the panel offers Connect Claude first (Add to Claude and Connect Claude) in place of the button.
- **With Claude**, while anything is out with Claude: each job, sent and not yet picked up, or being worked on. Claude's last message tells you when its drafts are waiting, with a link back to the course.
- **Back from Claude**, with its count: each draft with Claude's note, what keeping it would do, Show me (the item it is for, Edit course home for the brief and card, the cover for an icon), Keep and Discard; with two or more, Keep all, in order, the outline first. After Keep all, Undo takes them all back and they wait again. A block's draft beside its page is shown under the block, and named here.

A new course's first question offers **Start in Claude** once you choose Build it with Claude: a new Claude chat opens, the same way as Send to Claude, with the whole build typed in, and the build is recorded as sent. Until your Claude is connected, one line above the buttons says how to add the site to it, with Add to Claude, and Start in Claude waits. Every request typed into Claude tells it to check its drafts landed, by reading the course back with `read_course`, before it says it is done.

Coming back to a course with drafts waiting, a pop-up says what arrived, once a visit: Keep all, Review one by one (the Design screen's Claude tab) or Later. After Keep all it says how many were kept, with Undo and Done. Nothing changes until a draft is kept, and Undo puts the course back exactly, or, when the course has changed since, takes nothing back and says why.

Review and Publish have the same right panel as the Design screen: Checks, Comments and Claude, Review opening on Comments, with Claude showing only that stage's own work (on Review, checking the whole course against the brief; on Publish, nothing, as Claude never publishes) and Claude's notes; Publish's Checks starts with what publishing does. Work with is gone: beside an item in its pop-up, its tabs are This item, Library (for a page), Coach and Claude, and the one you choose is remembered as the way you build the course. Review's Not ready yet list is grouped as Course home, Modules, Items and Who can take it, and each line to put right names its place (the item and its module, Module n, the course home, the cover and icon), with Fix opening it there.

### Choices made in building it

- All four steps show together, each when it has something, so work at different steps can be seen at once; the count on the Claude tab is what is for Claude and not sent plus the drafts back.
- The words typed into Claude carry the briefing, the sources and the way back, so they run to several lines; they are under How sending works, folded, with Copy it instead for a Claude that cannot be opened from the site.
- With Claude says whether each job has been picked up or is being worked on; it does not count jobs done, as Claude finishing a job is shown by its draft under Back from Claude. There is no Open Claude again: your chat is in your Claude's recent chats.
- The diagram's colours are the site's own (the accent for Kanati, the neutral for your Claude), so it follows the site's look in light and dark.

## 25. The pop-up's richer toolbar, questions in place, an uploaded icon and module colours

### Formatting text

A page's toolbar in its pop-up has, in Format: Style (Body text, Heading, Subheading or Callout, for the line the cursor is on or the lines chosen: in a run of several lines the block is cut round them, and the lines before and after stay as they were, with their marks), Bold, Italic, Underline, Text colour, Highlight, Alignment (left, centre, right), Bulleted list, Numbered steps and Link. Insert shows Picture, Video, Callout, Table and Quick question, with Text, Heading, Document, Steps and Worked example under its More; the plus between blocks and "/" offer every kind. In one column all of these are in the one Tools menu, the colours and alignments as entries of their own.

- The site's own six colours (Teal, Blue, Purple, Orange, Red, Green; `TEXT_COLOURS` in `app/config/markup.ts`) are the colours that read in both looks (any other colour is as section 36 describes). Each has a shade for the light look and one for the dark, each at least 4.5 to 1 against every ground of its look and against the highlight. The menu says colour adds emphasis only, so what matters is in the words too (WCAG 1.4.1). No colour takes a colour off.
- Highlight puts the site's one highlight behind the words chosen, and takes it off when they already have it. Underline is drawn finer than a link's, and links keep their own colour.
- Link opens the product's own Link pop-up: the address for the chosen words, or on words already in a link its address with Save the link and Remove the link. An address that is not https (or mailto) is refused there, saying why, never dropped silently.
- A heading wraps onto further lines as it is typed, as it does for learners, rather than being cut off at the page's edge.
- Alignment is for a heading or a run of text, never justified.
- A subheading is a real third-level heading for learners, under the page's headings, so the list of headings a screen reader gives follows the page.
- A table has a caption, a first row of column headings (on unless switched off), up to 20 rows and 8 columns, and cells of up to 500 characters with the same marks as text. Its editor under it adds or removes a row or a column. Learners get a real table, its headings marked as column headers, inside a frame named by its caption that scrolls sideways on a narrow screen and can be reached from the keyboard. The readiness list holds a table back while a column has no heading or the table has nothing in it.

Text is still stored as plain text with a small markup, never HTML (`app/config/markup.ts`): `++underlined++`, `==highlighted==` and `{teal}coloured{/}` join `**bold**`, `*italic*` and links, and can hold one another. The server makes every piece of course text tidy as it is read: characters that are not text go, and a colour the site does not have loses its marks but keeps its words. What learners see is built from that markup as text, so nothing typed or pasted can run in their browser.

### Writing questions in the pop-up

A knowledge check's or exam's pop-up lists its questions with, under the list's heading, Write a new question in each format; the toolbar's Add question opens the same. A true or false question shows True and False with the right one marked, as a choice question shows its answers. Each question has Edit (in place), Another version (a copy for the same outcome, saved as a draft, so a retake rarely meets the same question) and In the bank; a check whose questions are chosen one by one moves them up and down, while drawn questions come in a fresh order each sitting. While none of the course's tests uses a question bank yet, the pop-up offers Create a question bank, whether or not the site holds other courses' banks: the bank is made at once, named after the course, taken up by the test it was made from, and its questions are written there without leaving the item. A new test starts on a bank the course already uses and never on another course's; one of the site's other banks can still be chosen. The form has the question, its answers or statement, steps, pairs or sentence with its gaps, The outcome it tests (starting on the outcome the test covers that has fewest questions so far, or of all the course's outcomes when it covers none; or no outcome), a topic, and Ready to use, with what still stops it being ready listed as it is ticked. Save to the question bank keeps it in the bank the test draws on, through the bank's own checks, versions and change history; a new question on a check chosen one by one joins its list. Open in the question bank shows the whole bank.

### An uploaded icon

Cover and icon has Upload your own beside Automatic and Claude draws three: an SVG or a PNG, square, at least 256 by 256, on a plain or see-through background, up to 1 MB.

- An SVG is never kept as a file. The server takes only its shapes and their measurements, in the icon's one colour, fitted to the middle half of the tile; scripts, styles, links, images, text, filters, gradients and anything inside them are left behind, and a file that declares a document type or entities is refused. What is left is checked against the icon guidelines like any other picture.
- A PNG is checked by its bytes (a PNG, square, 256 to 2,048 pixels, up to 1 MB), scanned where the hosting scans, and kept as one of the course's files. It is drawn over the background colours in the tile's rounded corners; a new background keeps it. The cover made from the icon is then its colours and rings.

### Colours for modules

A module's menu has Colour: the site's colour, or one of the six. The module's number on its card is drawn in it (white on the light shade, near-black on the dark one, each at least 4.5 to 1) with a band along the card's top; learners see it on the module's number on the course home and beside the module in Contents. It is decoration only: the number and title say which module it is.

### The module's items beside an item

An item's pop-up lists its module's items down its left side, the open one marked, each a button to open it there. Previous item and Next item at its foot still go through the whole course. Below 1,000 pixels the list sits above the editor.

### Choices made in building it

- No font or size choice, and no Quote style (section 22).
- Text colour is a menu of named colours, so each is named for a screen reader and the menu can say colour adds emphasis only.
- The test pop-up lists questions with their answers and an Edit button, so a long test stays readable and one question is edited at a time.

## 26. What a walk through the builder changed

Where the walk found a choice to make, the plainest behaviour a designer would expect was chosen; each is said here.

- **More (n) in the drag-in bar** opens its list under the bar, over the modules, inside the bar's width, so every kind folded into it can be added by mouse as well as by keyboard.
- **A module's number is never its title.** A module has a title of its own or none; without one it is called by its place, "Module 2", on its card, in its settings, beside an item and on every learner page. New modules start with no title, and the course model reads a stored title that is only a number ("Module 2", as earlier versions gave new modules) as none, so courses saved before show correctly wherever the module has moved. A number typed as a title is not kept, and the module's settings say so. A module needs no title of its own before review: the checks name it by its number ("Module 1 has nothing in it").
- **Removing a module** that holds anything asks first, in the product's own pop-up: "Remove Module 2?", naming what goes with it and that its questions stay in their question bank, with Cancel and Remove the module. Undo still brings it back. An empty module goes at once, with Undo.
- **Closing an item** (Done, Close or Escape) puts focus on that item's name on its module's card, whichever item the pop-up was opened from; Cover and icon opened from Edit course home goes back to Edit course home, with focus on the button that opened it.
- **A module's card** puts its count of items and minutes under its name, so "Module 1" stays on one line beside the "!" and the card's buttons.
- **Outcomes in Edit course home** take the whole width of the row, with their order, Remove and Fade risk on a line under them where the row is narrow. Add an outcome puts the cursor in the new box before anything else happens, so what is typed straight after goes into it, and it stays under the pointer; Enter in an outcome goes on to the next, adding one after the last. Advice about one outcome's words (no doing word at its start, too long, or something nobody can see happen) sits under that outcome; advice about how many there are sits under the list.
- **A price** can be saved while the course is designed, before learners may enrol themselves on it. It is kept, and nobody is offered Buy until a published version lets learners enrol themselves and selling is on (`docs/features/course-purchases.md`). The Price panel says this up front, naming Enrolling themselves under Who gets it, in Publish.
- **Tick boxes** with words beside them (the table's heading row, Find and replace, keeping an add-on's block, Ready to use, and a true or false question's answer) show their words and whether they are ticked.
- **Preview as a learner** shows only what a learner would see: the learner's menu, with no administration, group pages, counts or the designer's own name and initials, and the sample certificate made out to "Your name".
- **A pop-up inside an item's pop-up** (Link, or Remove this module's question) closes without closing the item's pop-up.
- **Words**: the coach and Claude's jobs speak of modules and Edit course home, not parts, the Outline or the Brief; "1 minute", never "1 minutes"; the course home line gives the target length until the items have times of their own; a module that holds a test says what it holds by kind ("2 pages and 1 knowledge check"), and the course home counts items rather than pages once a test or an activity is among them; the Claude tab says to connect Claude once, not twice; a refused SVG says to save it again as a plain SVG, without naming document types or entities; how long certificates last says what happens to certificates already issued in plain words; each item beside an open item is named "Introduction, page", in one piece; Added for Claude's name starts with the words it shows.
- **When a new version is published** is two choices written out in full, rather than a list box the narrow panel cut short.

## 27. What a second walk through the builder changed

- **A heading on a page** keeps its height whenever its page is opened: from its module's card, the Outcome map or its address. It was measured before the item's pop-up had opened, when it had no size, and so drawn 0 pixels tall; it is now measured again once it is shown and whenever its width changes.
- **Pop-ups inside the builder** (Remove Module 2?, Add a link) keep the room under their heading, and their words keep clear of the close button.
- **A test's questions** each have the list's width for their words, with the outcome, topic and kind on a line under them.
- **A question with no words** is not saved from a test's pop-up: "Write the question before saving it", said where it is written, and refused by the server too. One already in a bank and chosen for a knowledge check is named under Checks ("has a question with no words: write it, or take it out").
- **Checks are the same for everyone.** A reviewer opening Design sees what the designer sees under Checks: the checks are worked out from how many questions each bank has, ready or not, for which topic and outcome, which a reviewer now gets without the questions' words or answers.
- **One count of what is left.** The Checks tab lists everything that must be put right before review, wherever it is put right (Design or Publish), and its count is the number Review's Ready to send gives as "n things to put right", from the same list. The ring is the share of checks met; the separate "Ready to publish: n of m" line is gone.
- **A reviewer's card** on Review spans the section, says "Reviewing" once they have commented or checked a page, and says "n of m pages checked" beside its bar. Its line says that Remind, Replace and Withdraw ask first and that Resolve is taken back with Reopen.
- **Take out of review** asks first, in the page: it ends the round now and makes the course a draft again.
- **Work through them in Design** opens Design on its Comments tab, where the comments are; your own replies there are "You", as on Review.
- **Focus** stays in place: Cancel in Remove Module 2? goes back to the module's name; removing an item goes to the item that takes its place (or the one before, or the module's name); removing a job from For Claude goes to the next job, or to the list's heading.
- **Claude draws three** is offered only where Claude can be connected: with Claude connections off on the site, or for a role that cannot connect Claude, it is greyed out and says why. Uploading an icon of your own takes back a request for Claude's three.
- **A saved price** says when it is paid: "New buyers pay it from now" only where a published version lets learners enrol themselves and selling is on, and otherwise "Nobody can buy the course yet", with the reason. The message goes once the price is changed again.
- **A module's colours** are named in words beside their swatches; the site's own colour is a ring, so it never looks like Blue.
- **In review**, nothing can be added, and the drag-in bar and the cards look it: the Module tile is greyed out like the rest, and no card says it is ready to take what is dropped. A reviewer is told she can read the course and comment on it in the review, with Open the review; a designer is told to take it out of review on Review.
- **Preview as a learner** has the learner's Back (to the Catalogue, or Learning once enrolled); the way back to the builder is the preview's own note when it is opened in full.
- **A test's toolbar** names its two menus by what they hold: More kinds (of question) and Other banks. In a page's toolbar, Escape closes an open menu and leaves the item open, and moving to the next item finds it closed.
- **A reviewer's verdict** starts with nothing chosen, and Finish my review waits for a choice; once they have marked a comment Must fix, Ask for changes is chosen for them.
- **A pass mark for an outcome** outside 1 to 100 is refused where it is typed, in words, and not kept; it was changed to 100 without a word.
- **In the bank** is named by its own words first, for speech control.
- **Words**: an evidence task is described as learners handing in proof to be marked, and a live session as learners booking a place, as both now work (section 20).

## 28. What a third walk through the builder changed

- **One time for the course.** The modules' line, the course home line, the preview beside Edit course home, Review's Modules line, Publish, the reviewer's map and the reviewer's course home all give the course's time as learners are told it, "about 30 minutes": required items and practice checks, an item nobody timed taking what such an item usually takes (`learner-plan.md`). The target length is never given in its place, and "9 of 45 minutes" is gone; while the course has nothing in it the builder says "target 45 minutes", and the reviewer's brief, what the course was asked to do, says "Target 45 minutes". A module's minutes on its card are the learner's for that module. The coach compares the target with the same time.
- **Worth doing lists each gap once.** Each outcome's gap is one card, as the Outcome map gives it ("Outcome 4: Not taught"), with one Add for Claude; the coach's own lines saying the same are left out.
- **A number typed as a module title** is said where it is typed: while it is typed, "A number alone cannot be used as a title", and once it is not kept, "“Module 7” is not kept as a title: a module is called by its place, Module 2", until the title is changed again.
- **In review** the drag-in bar's More is greyed out with the tiles and opens nothing, an item's toolbar menus are greyed out with the tools beside them, and the Settings panel's choices are drawn greyed, the chosen one outlined in grey rather than the accent.
- **An item in a course that cannot be changed** says why in the banner's words, with what to do: "This course is in review and cannot be edited. To edit the course, take it out of review on the Review stage."
- **What was said stays on its stage.** The status line read out after an action, and a message from the server above the stage, belong to the stage they were said on; moving to another stage leaves them behind.
- **Who can see it.** Publish's When you publish says "Nobody can see it yet: choose its groups, or make it visible to everyone", with no tick, while the course is for chosen groups and none is chosen (or for a rule with no condition). Fix on its check leaves focus on Who can see it.
- **A new course's first question** says that Start building opens Edit course home first; closing Edit course home then puts focus on its button.
- **Smaller fixes**: the course home line keeps "4 outcomes" together; a new page's empty block shows "Type here. To add a picture, video or table, select + below." before it is clicked; a subheading is named Subheading on the page and beside it, Turn into offers it, and its box is its own height; an http link is refused because "the page they open comes over a secure connection"; the Outcome map names each item's module ("New page · Module 2"); Checks say "in Module 2"; the price's parts are spaced apart and a saved price says "Nobody can buy the course yet: it is not published."; Review's hint under Send to the reviewers names the list above it, its Comments tab has no Open Review, and the Rounds list's Then says "Round 2, once you send it again" after changes are asked for; the start screen lists every kind of item under Start from scratch and says Claude's drafts wait under Back from Claude; a file uploaded into an item is in the library on every stage at once; removing the last job for Claude puts focus on the list's heading; the outcome a new question tests takes the whole row; a reviewer answering the designer's question on her own comment replies to the designer, and never sees her own name on the box.
- **Outside the builder**: the courses list mentions Archived only while there is an archive, and an empty list offers Start your first course; Home shows a reviewer's real work, with no example courses, even before any course is published (`courses.md`, section on learning pages).

## 29. What a fourth walk through the builder changed

- **Recordings upload.** An MP3 or M4A for an audio item is stored and played back; every kind of file the builder takes is stored under an extension the storage accepts, from one list.
- **Ready means it can be sent.** A course package that failed its checks, has not been checked or cannot be found is a line under Checks and in Ready to send ("The course package for "Using a trolley" failed 1 check: fix it in the tool that made it, or an administrator can accept an exception on its checks page"), from the same list the send step reads.
- **Numbers are refused in words.** Every number box (target length, CPD hours, places, a live session's length, an item's time, a worked example's steps, a test's questions, pass mark, attempts, wait and time limit, a package's pass mark and attempts) keeps what is typed while it is allowed; anything else is said under the box with what the setting stays at, and nothing is changed to the nearest allowed value without a word. A save the server refuses is said inside the pop-up.
- **A question for a reviewer can always be answered.** Once the designer's change resolves a comment, a question the designer asked on it stays listed under All open and answerable for its reviewer; the email and the notification's Answer open the review at that comment; after the reviewer has finished, Home lists it under Actions and Reviews under Waiting for me ("A question to answer"). Comments stops offering Resolve as soon as a change resolves a comment.
- **Formatting.** Bold, Italic, Underline and Highlight act on the words chosen in a table's cell, and say whether they are on for the words at the cursor, to a screen reader too. The Text colour button greys out with its swatches. A subheading's box is at least 24 pixels tall; the link pop-up's hint sits clear of the focus ring.
- **Words.** A comment names the words it is on without their formatting marks; a bare number typed as a module title is treated like "Module 7"; the Catalogue card preview gives the course's time; a course whose known time runs past its target is sized by that time; Write the question first goes once the question has words; each scenario choice's best-choice button is named by its choice; in one column the right sheet is Checks and feedback; a course package's details show once the course has saved it; a file of the wrong kind is refused with what to do; Undo and Redo say what they took back or put back; Claude's last word and "Comment added." stay where they were said; Site colour has a row of its own; the reviewer's overview says how each outcome is taught, practised and tested; a knowledge check lists the outcomes it covers; two items of one title in a module are told apart by their place; Review's Comments has one link to the review page; Publish says "an exam of 2 questions"; a module's time is said in hours and minutes.
- **Work not saved.** Moving to another item while a question is being written asks first.

## 30. What a fifth walk through the builder changed

- **Tables show their words formatted.** A table's cell shows bold, underlined and highlighted words as learners see them, never their marks, and Bold, Italic, Underline and Highlight say whether the words at the cursor there have them, to a screen reader too. A cell holds one line: Enter adds none, and what is pasted comes in as plain words.
- **One box for every limited number.** How long certificates last and an outcome's pass mark use the shared number box: what cannot be kept is said under the box with what the setting stays at, and nothing is sent to be refused. A price that cannot be kept says why under its box (below the smallest amount Stripe takes, not a number, less than nothing, more than 100,000, more than two figures after the point), with the price it stays at.
- **The course picture keeps its size rule.** A picture under 1,600 × 900 pixels is refused with its own size, from the same picture rules as the site's other pictures.
- **Exams and their plan.** An exam whose plan draws from no bank says so above its questions; the first question written for it adds a plan row for the bank it went into, so it is listed and can be drawn, and the builder says so.
- **One time everywhere.** The reviewer's course map gives each item and module the learner's minutes (an item nobody timed takes what such an item usually takes), so it agrees with the module cards, and each module's name and minutes are read in full. The course's size is suggested from the same time, and its line always says how the chosen size compares, with the course's time.
- **In review.** An item opened while the course cannot be changed says why at the top of its pop-up, over its toolbar. The left panel takes the keyboard so it can be scrolled when nothing in it can be pressed. Arriving at Review or Publish reads the course again, so a reviewer's answer given meanwhile is there without a reload.
- **Words.** Undo and Redo say what a move took back or put back ("“Feet” moved down in Module 1", or two side by side that swapped places), under Undo and Redo as well as to a screen reader, and the size kept with a first change is not named as a change. The library lists every file its storage counts. Each scenario ending's tick box is named by its ending; two items of one title in a module are told apart in Go over it; one CPD hour is "1 CPD hour". Claude's offers say course home and modules, as the builder does, and Claude's icons are not offered while Claude cannot be connected. The outcome map does not list a feedback form among the items that teach no outcome. With no module, More in the drag-in bar is greyed out with the tiles.

## 31. What a test of every Design feature changed

- **A course's own question bank.** A new knowledge check or exam starts on the course's own question bank, never another course's. It starts on a bank the course's tests already use; with none, the pop-up offers Create a question bank and lists no questions until a bank is made or chosen. A question written in the pop-up goes to that bank.
- **Nothing empty for learners.** A block with nothing in it (a heading or text with no words, a picture, video or document with no file, a callout with no words) is left out of the learner's page, as the page's time already left it out. In the builder it stays, to be filled in. A picture with no file is listed under Checks with the page it is on, as a video with no file is.
- **Advice an ad blocker cannot hide.** Advice under an outcome, and two other parts of the site, had style names ending in "-ad" or "-adv", which ad blockers hide as adverts. No style name ends that way now, and a test keeps it so.
- **Find and replace.** The list of places holds one row for each place, also where two places on a page are described alike (two cells of one table, two steps): rows from the search before are never left in it. Find reads the words as a learner sees them, so it does not find a colour's name inside its mark or a mark itself, shows each place without marks, and Replace keeps every mark round the words it changes.
- **Text colour.** Coloured words chosen again take the new colour in place of the old, where before the old colour stayed underneath; No colour takes off all there is in one go.
- **The course home's exam line.** An exam set to show results by outcome says so on the course home ("Your score and results by outcome, with pages to go over"), where it said by topic.

## 32. The builder's words

About 350 hints, tips, empty-screen messages and pieces of advice in the builder were rewritten to the rules in `docs/features/kanati-style.md`, "Words on screen": the terms other software uses, things named by their on-screen names, one sentence saying what to do. Earlier sections of this document quote some of the builder's words as they were when each section was written; the screens now read as below.

- **Named, not described.** The tips on Undo and Redo read Undo and Redo. The link to the storage setting reads Set file storage limit. A video is a video and a recording is an audio recording.
- **Labels that changed.** A picture's description is Alt text. A check's or exam's "Go over it" box is Default review lesson. An item's "Teaches" list is Topics taught in this lesson. A worked example's "Steps learners work out first" is Hidden steps. A document block's name is Display name. "Certificates last for (months)" is Certificate validity (months). An exam's "What the draw needs" is Question selection.
- **Shorter hints.** A hint says what to do or what happens: "Leave blank to use the pass mark set in the package.", "Select a block to edit its settings.", "Drag to reorder modules and items. With the keyboard, press Alt + Up or Alt + Down." A hint that only repeated its label is gone (the introduction of a check or exam; Find and replace's note on Undo).
- **Questions and tests.** Questions are selected at random for each attempt, from questions marked Ready. The offer of a bank reads Create a question bank.
- **Comments tab.** With no comments it reads "No comments yet." The questions box is shown once there is a comment or a question waiting. Its button reads Go to Review stage, and the button to the reviewers' page reads View reviewer comments. A round in progress reads "Review round 1: in progress".
- **Messages elsewhere that began "Say".** They now begin Enter, Describe, Specify or State.

## 33. Settings as lines that open in place

The Settings panel on the left of the Design screen lists the course's settings one to a line: Course size, Order, Complete when, Certificate and New versions. Each line gives what is chosen now, for example "Certificate: Standard, 12 months". Pressing a line opens it in place with its choices as a list, each with a line of description where it has one; choosing one changes the line at once and is saved like any other change. Opening another line closes the one that was open. Certificate validity (months) is under Certificate while the course has a certificate. Each setting keeps its help. Where the course is sold, its price card stays under the lines. Earlier sections describe the panel with every choice opened out; this section replaces that.

## 34. Course look

Course look is opened from the course home on the Design screen, beside Edit course home. It holds what applies to the whole course.

**Colour scheme.** Site colours (no scheme), seven ready-made schemes, or Your own. A scheme is a main colour and a heading colour. The main colour is used for buttons, links, progress, the mark beside a key point and the place in the contents; the heading colour for the page's title and its headings. Your own starts from the scheme chosen last and takes each colour from the browser's colour picker or as #rrggbb. Beside the choices, "How learners see it" shows the course's first page in the scheme: its module, title, the first outcome as a key point, the summary with a link, and the button to the next page.

The shades learners see are worked out from the two colours for the light look and the dark look, so that marks keep at least 3 to 1 and words at least 4.5 to 1 on the page; a pale colour is deepened on a light page and a dark one lifted on a dark page. A main colour on which button text cannot be read (neither white nor near-black reaches 4.5 to 1) is refused: "Main colour: button text cannot be read on this colour. Choose a darker or a lighter colour." The course then keeps the scheme it had.

**Saved for every course.** Under Your own, once the two colours can be used, a Name and "Save for every course" save the scheme for the whole site: it is then offered in every course's Course look, after the ready-made schemes, and is the choice on this course under its name. "Saved for every course" lists the saved schemes, each with Remove. A name already offered is refused; saving under a saved scheme's name replaces its colours. A course that uses a saved scheme keeps its colours when the scheme is replaced or removed. Anyone who can build courses saves and removes them, and each change is in Change history ("Saved colour schemes") with undo.

**Course logo.** One picture, uploaded once: a PNG or JPEG at least 64 pixels tall, up to 1 MB (a PNG with a see-through background looks best). It has Alt text (the organisation's name, as on the logo), "Show the logo", and "Remove the logo". While it is shown, learners see it at the top of every page of the course and on the course home; in the dark look it sits on a white plate. A certificate carries the logo the course had when the certificate was issued. The Library lists the file as used by "the course logo". A change to the logo is listed under what changed as "Course logo changed", and can be put back on its own.

**Background.** None, Colour or Picture. Colour is a soft tint of the main colour. Picture takes one upload (JPEG, PNG or WebP, wider than it is tall, at least 1,200 pixels across, up to 5 MB), drawn faintly behind the words under a veil of the page's own colour, so that words keep their contrast in the light look and the dark look. "Use on" is The whole course, or Modules and pages I choose, which lists the course's modules with their pages to tick; a module ticked takes in every page in it. A line under the choices says where the background is used ("Colour, on 1 module and 1 page"), and the page beside is drawn on it. Learners see the background behind the pages it is used on; the course home and the end of a course with a chosen-pages background are drawn plain. The Library lists a background picture as used by "the course background". A change is listed under what changed as "Course background changed", and can be put back on its own.

Learners see the scheme on the course home and on every page of the course, and so do Preview as a learner and reviewers. The catalogue's card and everything outside the course keep the site's colours. A change of scheme is listed under what changed since the live version as "Course look changed", and can be put back.

## 35. Edit course home in the order of the learner's course home

Edit course home lists its fields in the order of the learner's course home, which is shown beside them:

1. **Cover and icon**: the two buttons that open Cover and icon.
2. **The course**: Category, Title, Summary, Short name (optional).
3. **Learning outcomes**: What this course is for (optional), then the outcomes.
4. **Good to know**: Audience, Roles learners choose from (optional), What they should already know, Level, CPD hours.
5. **Goal at work**: visible only to the designer and reviewers.
6. **Not shown to learners**: Target length (minutes), Course code (optional), Tags, Language, Full description. Target length says that learners see the time worked out from the course's content; Full description says it is shown to reviewers and to someone who opens the course before they are enrolled.

The course home lists Level under Good to know when one is set. Earlier sections describe the pop-up beginning with Goal at work and with the sections Who it is for and Length and level; this section replaces that.

## 36. Any colour for text

The toolbar's Text colour menu, for the words chosen in a page's text:

- **Automatic** takes the colour off.
- **Course colours**: the site's six (Teal, Blue, Purple, Orange, Red, Green), each with a shade for the light look and one for the dark, then the main colour and heading colour of the course's scheme where it has one.
- **Standard colours**: twenty squares, ten that read on a light page and ten that read on a dark one, each named.
- **More colours**: the browser's colour picker and a box for the colour's code (#rrggbb), with Apply; Enter in the box applies too.
- **Used in this course**: the picked colours already in the course.

A picked colour (anything but the six) is used exactly as picked, the same in the light look and the dark look. No colour reads on both a white page and a near-black one, so each is hard to read in at least one. The menu says so for a code before it is applied; once applied, a line above the page says it ("#ffd84d is hard to read on a light page. It is used as picked, and listed under Checks.") and a screen reader is told. Under Checks, Worth doing lists one line for each item with such colours ("A text colour is hard to read"), naming each colour and the look; it does not hold the course back. The six site colours are never flagged. Earlier sections say colours come only from the site's six; this section replaces that.

## 37. A page beside its live preview

A page's pop-up, in a window at least 1,180 pixels wide:

- **The editor on the left, Live preview on the right.** The preview is the page as learners see it, in the course's look and background, drawn from the course as it stands in the builder: it changes as you type, before anything is saved. A block nobody has filled is left out, as it is for learners. The width chosen in the toolbar (computer, tablet, phone) sets how wide the page is drawn, and the page lays out for the width it has: a picture set beside the next block sits beside it only with 900 pixels or more, and is stacked above it otherwise.
- **Pressing a block in the preview chooses it in the editor.** The block chosen in the editor is outlined in the preview and brought into view. Links, players and questions in the preview are not for use there; Preview opens the page to try.
- **The rail on the right edge** has This item, Library, Coach and Claude. A button opens its panel over the preview, and shuts it again; the panel's Close gives focus back to the button. **Pin** keeps the panel open as a column beside the preview, and is remembered in your browser.
- **Items in this module**, in the title bar, lists the module's items and opens the one chosen.
- **Live preview**, in the title bar, switches the preview off and on, and is remembered in your browser. Off gives the list of items on the left, the editor, and the panel on the right.

A video, document, knowledge check or any other kind of item has no page to preview and keeps the list, editor and panel. So does a page in a narrower window.

On the Design screen a module's name opens its first item for editing. In Compact, pressing anywhere on a module's card does the same. A module with nothing in it is selected. In Cards, pressing the card away from its name selects the module, and its settings button opens Module settings.

**Add for Claude** has, under its ready-made requests, a box to type a request in your own words, with Add to the list. The line under the box says what the request is about: the block chosen, the item open, or on the Design screen the whole course. It joins the For Claude list, shown in full, and is sent with the rest. A request can be up to 2,000 characters. The same request about the same thing is not added twice. Sources has the box too; Review and Publish do not.

## 38. Go to it shows the comment and its place

Go to it, on a reviewer's comment on Review or on the Design screen's Comments tab, opens the comment's item with:

- **The comment above the item**: its number and who wrote it, Must fix where marked, where it is, the words it quotes, what it says and any replies. **Resolve** resolves it there and then, as on Review; **Hide** puts the card away.
- **The block it is on, outlined** with a dashed line and the comment's number, in the editor and in the live preview, chosen and brought into view.
- **The area of a picture it is on, drawn on the picture** where the reviewer drew it, with the comment's number, in the editor and in the live preview.

The card and the outline stay while that item is open and go when it is closed. A comment whose block has since been removed says so. A course in review cannot be edited in the builder; its comments can still be read in place and resolved.

## 39. One set of screens for every role

- **The role menu** ("You're the designer") is at the right of the top bar. It lists every role the person has on the course: Designer, Reviewer (for someone who can review courses) and Final approver (for the person named for the latest round). The same menu is on the reviewer's screen and the final approver's page, with that screen's role ticked. Escape closes it. Someone with one role has no menu.
- **The reviewer's screen has the same top bar**, across the window, with its panels beneath (`docs/features/course-reviews.md`, "The review screen").
- **How learners see it**, in Edit course home, is the course home itself for the draft, at a phone's width. It is loaded again half a second after saving settles, in the one frame, and says "Up to date" or "Updates when saved". Open it in full opens the page in a new tab.
- **The Outcome map** is one table, drawn the same in the designer's pop-up and on the reviewer's Overview, where it is headed "Learning outcomes".
- **Widths.** The live preview beside a page, the reviewer's page and "Preview as a learner" draw a phone at 390 pixels and a tablet at 820.

## 40. Guided tours

A tour walks round the screen you are on, a step at a time. Each step lights one thing and says what it is and what to press. Next and Back move through it (the arrow keys too); Close or Escape ends it. Nothing is changed by taking one, and the screen behind waits while it shows.

- **Designing a course**: More, then Take the tour, on the Design screen. Eight steps: the three stages, the course home line, the bar for adding modules and items, the modules, Settings and Library, the panel of checks, comments and Claude, Preview as a learner, and sending for review.
- **Editing a page**: Tour, in the title bar of a page's editor. Up to six steps: the page, the toolbar, the live preview, the panels beside the page, moving between items, and Done. The live preview's step is left out while the preview is switched off.
- **Reviewing a course**: Help with reviewing, at the right of the reviewer's top bar (`docs/features/course-reviews.md`).

A step whose thing is not on the screen is left out. The words of every tour are in `app/config/role-tours.ts`.

From 9 December 2026 (decision 0102) each of these tours is also offered once, the first time a person who builds courses (or, for Reviewing a course, a reviewer of that course) opens its screen, and learners, administrators and group managers have tours of their own screens on the same terms.

## Blocks and Look parts from add-ons

An add-on switched on may add kinds of block to Content's palette and parts to Look (`docs/features/add-ons.md`, section 8). Its blocks are added, moved, copied and removed like any other block, with the add-on's own form; its Look parts are sections after Card wording. A block whose add-on is not available holds the course back from review until the designer removes it or keeps it knowingly.

## Who can and cannot

- Someone who can build and edit courses can open the builder, every stage, sources, drafts and Preview, and save; a reviewer asked to review the course can look at it read-only and cannot save, and a learner cannot open the builder at all. Tests: V22, BK1.
- A course builder can change a draft; nobody can change a course while it is in review: the builder says why and offers nothing to edit, and Claude's drafts cannot be kept. Tests: CZ15, AX14.
- Someone who can build courses can undo course changes; a user type without that permission cannot. Tests: V22.
- Claude can set a course's icon for someone who can build courses; it cannot for anyone else. Tests: AU9.
- Only someone who can build courses reminds, replaces or withdraws a reviewer, names the final approver, writes their brief, sends questions or turns Claude's summary on; a reviewer cannot, whatever they send. Tests: EI2, EI3, EI4, EI5, EI8, EJ5.
- The final approver named for a round can sign it off or send it back, once, after every reviewer approved; anyone else cannot, and nobody can publish against the site's rule. Tests: EI1, EI7, EI19.
- An administrator can change the rule; a course designer or reviewer cannot. Tests: EI18.
- A reviewer's own Claude can read the reviews they turned it on for and draft their own comments, which only they can keep or discard; it cannot read any other course or write anything else. Tests: EJ1, EJ2, EJ3.
- On the visitor demo the course creator can try the builder; nothing they change is saved, and they cannot open People, Settings or Reports. Tests: BS13.
- Someone who can build courses can see the answers to its feedback forms, counted and without names; nobody else can, and a learner cannot send answers for anyone else or for a course they are not on. Tests: EG5.
