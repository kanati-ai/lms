# Course sources and the review cycle

## Course sources

The screens for sources, for sending a course for review and for seeing who has decided are now part of the course builder (`course-builder.md`, sections 3 and 5, "Review"). What they do is as described here. The review page itself, where reviewers read the course and comment, is described under "The review screen".

- Each course has a Sources tab: the brief, documents, slides, spreadsheets, images and video the course is built from. Learners never see them.
- Each source is marked with its use: the brief, for the LMS pages, for the package, or background.
- Uploading a new version of a source keeps the earlier versions. Sources can be renamed, have their use changed, be downloaded (always as a download, never opened in the browser) and be removed; removing keeps the record in the change history and the audit log.
- Accepted: Word, PDF, PowerPoint, Excel, CSV and plain text, PNG, JPEG, WebP and GIF images, MP4 and WebM video, each checked by its contents. Up to 50 MB a file on the current hosting.
- When a course is sent for review, the round records which version of each source it was built from, shown as "Built from".
- Later: a connected AI assistant reads the sources (the AI connection step); text recognition for scanned PDFs.

## Sending for review

- From the editor, Send for review asks for the reviewers (people whose user type can review courses), a date to review by and an optional note.
- Each send starts a numbered round. The round keeps a copy of the course as sent, so later rounds can show what changed.
- Reviewers receive a link by email. The course is locked for editing during review.

## Reviewing

- The review page shows the course as a learner sees it, with every part open. Each block of a page, each item, the course details, the rules and each item's settings has a Comment button; selecting text first quotes it in the comment.
- Comments can carry a label, say whether they must be fixed, suggest new wording, carry files, pictures, links and a spoken comment, mark an area of a picture or a moment of a video ("The reviewer's tools"), have replies, and be resolved by the course's designer (the person who wrote a comment removes it instead, while its round is open). Open comments show as numbered pins in the outline and on the content.
- SCORM packages run in the review page. A comment on a package is pinned to the screen the reviewer is on, taken from the bookmark the package reports to the LMS; Go to it opens the package at that bookmark when the package supports resuming. Packages built later with the house template will report each screen by name.
- From the second round, what changed since the previous round is marked, and reviewers can show only what changed.
- Each reviewer approves or asks for changes, with an optional note. When every reviewer has decided: if all approved, the course becomes approved (ready to publish); otherwise it goes back to draft for changes, with the open comments listed for the designer. The person who sent the round is then told where they already look, whichever way it went: the email "Changes asked for" or "Approved, ready to publish" (each on by default; Settings, Email), with each reviewer's decision and note, which is also in their notifications, and a row in Actions on their dashboard: "course sent back with changes asked for", with the round and how many comments are open, until the course is sent for review again; or "course approved, ready to publish", with Publish as its main button, until it is published.
- Each reviewer's decision and the note they left with it are shown, once the round has closed, to everyone who can open the review: on The decision, in the round's report and its structured file, and in the course builder's Reviewers. While a round is open a reviewer sees only their own note.
- Every round, comment, reply and decision is kept with the course and recorded in the audit log.
- Each round's comments are collated into a readable report (grouped by where they were made, with replies and status, and printable) and a structured file for an AI assistant to use when producing the next draft.

## The review screen (`/admin/courses/:courseId/review`)

A reviewer is often a subject expert who arrives from an emailed link and has not used the site before. The screen asks three things of them: read the course as a learner sees it, point at what is wrong, decide. It is drawn in the course view's own frame and language (`course-view.md`, sections 4 and 4a), because what a reviewer checks is what a learner will get: the course fills the window with no site menu, three panes meet edge to edge and only the page scrolls.

### One line of travel

Overview first, then the course's pages in order, then the decision. The page shown is in the address (`?at=overview`, a page, or `decision`), so the browser's Back works and a link can point at a page. A link from a mention email (`?comment=`) opens the page its comment is on, with the comment in view.

- **The bar across the top** is the designer's: the way out (back to Reviews), the course's icon and name with the round and its review-by date under it; in the middle the two ways to review and, for a page, View as (Computer, Tablet, Phone); at the right the role menu ("You're the reviewer", for someone with another role on the course) and Help with reviewing, which runs a tour of the screen: seven steps, from the course and the round to giving a decision, each beside the thing it describes. The panels start under it.
- **The list of pages** is a panel on the left, a navigation landmark named "What to review". It holds: Overview; every part with its pages, each with an icon for its kind, its title, the number of open comments on it, and "Changed" where it changed since the round before; then "Your decision" (for someone who is not a reviewer in the round, "The decision"). The place you are is marked as in a course. Last in the list, under "Reports", is a row for each round's report. At the foot: "Only what changed" from the second round, Appearance, and Reviewing guide, the reviewer's written guide. The panel folds away with the button at the left of the top bar, as Contents does in a course, and the device remembers the one choice for both.
- **The page's own bar**, under the top bar, is glass: the list's button, the name of the page with where it is in quieter words ("Module 2 · page 2 of 5", "Round 2 of review"), and the button for the comments panel.
- **The bottom bar** is glass: Back, the place in words, and Next as the one main button, in the same place on every page. On the Overview Next reads "Start reviewing"; on the last page it leads to the decision. On a phone the list's button sits in the middle of this bar, except on the decision, where the two buttons need the bar and the list's button stays in the top bar.

### The Overview

What the reviewer is being asked, and what they are looking at.

- Who sent the round and their note, as a card. Then tiles for what the round records: how long until the review-by date (in red and marked "Overdue" once it has passed), then in a first round how many comments are open and how many reviewers have decided; from the second round, how many pages changed since the round before, the minutes it takes to go through them (as far as their times are known), and for a reviewer with comments in earlier rounds how many of those have been resolved (otherwise the open comments). When the course is not in review the card says so, with the last round's outcome.
- The course map, as bars (`docs/features/course-builder.md`, section 17): each page as long and as tall as its minutes, drawn in the accent where it changed since the round before, with a dot over a page with open comments and a key in words. A bar opens its page.
- **Course home**, under the headings of the designer's Edit course home, with one Comment button for the whole: The course (title, summary, category), Cover and icon (the cover picture), Good to know and Not shown to learners (course code, full description). Good to know's lines each take a comment of their own, with their pins: Audience, What they should already know, and Level and length (target minutes, level and CPD hours), each shown when the course has it.
- **Learning outcomes**: What this course is for, as a line with its own Comment button, then the designer's Outcome map. Each outcome against the items that teach it, the practice and the exam, by name, with the gaps marked and how many questions there are for it; an item's name opens it in the review; each outcome has its own Comment button and pins. A reviewer is sent the items' names and the counts, never the questions. On a phone the table scrolls sideways in its own box.
- **Settings**, with its Comment button: the designer's Settings line for line (Course size, Order, Complete when, Certificate, New versions), then Due and access and Who gets it, and the Exam (its questions, time and pass mark) as a line with a Comment button of its own.
- **Built from**: the sources the round recorded, each with its use, its file and version, Download for that version, and its own Comment button and pins.
- **Your references** for a reviewer in the round ("Reviewers' references" for anyone else): see "The reviewer's tools".
- The round reports, one link for each round.

### A page

The page as the learner sees it: the part in quiet words, the title, the page's key point, then its blocks in the course view's reading column, drawn by the same components. It is in the course's own colour scheme, with its logo and its background, and View as draws it at the widths "Preview as a learner" uses: Computer, Tablet (820 pixels) and Phone (390 pixels), laid out as on that device. A video, a document, a knowledge check and a course package are shown as in a course, at the same widths.

- Beside each block of a page is a narrow margin: a column of pins, one for each open comment on that block, beside a column of tools, the Comment button and, for a heading, text or a callout, Suggest an edit, and for a picture, Mark an area. Side by side, the pins add no height to a block until it has more of them than tools. On a phone, so that the course's words keep close to the width learners get, the margin is the tools alone and a block's pins are in a line under it. The tools are icons, so a line at the top of the page says what they are in words ("Beside each block:" Comment, Suggest an edit, Mark an area of a picture, each only where a block on the page takes it), and each tool's name shows beside it while a mouse points at it or it has keyboard focus, until Escape (wherever focus is on the page) or the tool is pressed (a touch never leaves it showing); it stays while the pointer moves onto the name itself. The name shown is not added to what a screen reader hears, as the button is named in full already. A picture set to sit beside its words is shown above them here, and a picture, video or document set wider than the column keeps to it here, so that each block keeps its own margin; a line under it says the width learners get ("Learners see this wider than the reading column", or "across the whole width of the page").
- A video, a document, a knowledge check and an exam have their Comment button under them; a video also has "Comment at 0:12", which follows the video as it plays, with a line of pins for the moments commented on. A course package has "Comment on this screen", with what the package reports as its place.
- The bottom bar's main button, for a reviewer in the round who has not decided, is "Checked, next" on a page not yet ticked off, and Next on one that is.
- At the foot of every page is its settings in a line, with a Comment button.
- A block, a page or the course's details that changed since the round before has a bar in its margin and the words "Changed since round 1".

### Comments

What can be commented on, and what a comment holds, is as listed under "Reviewing". What changed is where things are.

- **The comments panel** is on the right, a landmark named "Comments": comments on the page shown ("Here") or every open comment ("All open"), each as a card. The panel folds away with its button at the right of the top bar, and while it is folded the button carries the number of open comments on the page shown. The choice is remembered on the device.
- **Writing a comment.** Comment opens the box at the top of the comments panel, with the place named and any words selected first shown as a quote. The place names the block on a page in a few words: "Page: Fixing ridge tiles, the text beginning “Fix every ridge tile…”", "the heading “…”", "the picture “…”" (by its description), "the video “…”" (by its caption). Each card beside the page names its block the same way, with the moment of a video or the area of a picture where there is one; in All open, the decision and the report the page is named too. A message in the box goes as soon as what caused it is put right. Add comment saves it; Cancel puts focus back on the button that opened the box.
- **Every comment has a number**, given in the order comments were made on the course and kept for good: when it is resolved, and when a comment is removed (the removed number is simply missing, and is never given again, even when it was the latest: each course keeps the last number it gave). Replies have no number. The number is on the comment's card and, while the comment is open, on a pin at its place in the course. Pressing a pin shows its card; "Go to it" on a card shows its place, opening the page it is on and, for a course package, the screen.
- **Marked by a reviewer** has one colour, highlighter yellow, used for nothing else on the screen: the count of open comments in the list, the bar beside a quote on a card, and the quoted words themselves on the page where the browser can mark them (the CSS Custom Highlight API; elsewhere the pin and the card still say which words). Pins are in the page's own ink. Nothing is said by colour alone: a count says "open comments" to a screen reader, and a pin says whose comment it is.

### The decision

The last step of the line of travel.

- For a reviewer who has not decided: tiles for the pages they checked out of all, their must-fix comments still open, their suggestions and the references they added; the pages not checked (from the second round, the changed pages not checked), with Go to it for the first, and that they can still decide; what they raised (their open comments, in course order, each with must fix or suggestion and leading to its place); an optional note; and each reviewer with their decision so far. The bottom bar has Approve and Ask for changes. While the reviewer has a must-fix comment of their own open, Ask for changes is the main button; with none, Approve is. The rules for what a decision does are unchanged.
- **A decision is confirmed before it counts.** Pressing Approve or Ask for changes decides nothing. The page changes to a step that asks "Approve this course?" or "Ask for changes to this course?" and says what will happen: that the decision is recorded for the round, whether the round stays open for other reviewers or closes with this decision (and then whether the course is approved or goes back to its designer as a draft), that the reviewer's open comments stay with the course, and that the decision cannot be changed in the round. Under that is the note as written, or that there is none. The bottom bar then has "Go back" and one main button, "Confirm approval" or "Confirm: ask for changes". Focus moves to the step's heading. Go back, or Escape, returns to the decision with the note as it was and focus on the button that was pressed. The step is part of the page and its bar, not a dialog. Like the choice before it on the earlier page, it needs the page's scripts.
- For a reviewer who has decided: what they decided, and what happens next.
- For anyone else, and when the course is not in review: each reviewer's decision, or the last round's outcome.

### Tablets and phones

As in a course: on a tablet (700 to 1023 pixels) the two panels start folded and slide over the page, which dims and cannot be reached until the panel closes; on a phone they come up from the bottom as sheets and the list's button is at the bottom centre. Over the page a panel is a dialog that keeps focus, and Escape or a tap on the page closes it. Everything to press is at least 44 pixels.

### The reviewer's tools

None of them needs AI, and each works with a keyboard and on a phone.

- **A label and how serious it is.** The box for a comment offers one label, pressed once and pressed again to take it back: Wrong fact, Unclear, Typo, Out of date or Missing, and for a question (a quick question, a knowledge check or an exam) Wrong answer, Ambiguous, Too easy or Not taught. A comment is a suggestion unless the reviewer presses Must fix. A label alone is a comment; a comment needs a label, words or a suggested wording. A must-fix comment's number is filled in, on its pin and its card, and its pin and card say "Must fix" in words (on the pin, under the number); a suggestion's is outlined.
- **Suggest an edit.** On a heading, text or a callout, Suggest an edit opens the box with the words selected first (or the block's whole text when nothing is selected, under "Your wording for the whole block") to be changed, with "Why" below it. The card shows "Now" with the old words struck through and "Suggested" with the new words underlined, never by colour alone, for a whole block as for words selected (a whole block's words are kept with the comment as its quote when they are up to 500 letters, and otherwise read from the block), and the old words are marked on the page as a quote is. A course builder accepts it with Accept once the course is a draft again (while it is in review the course is locked, and the card tells them "You can accept this once the course is back in draft."): the new wording takes the place of the quoted words, which must still be in the block exactly once, through the course's own save, so it is in Change history and can be undone there, where it reads "suggestion 3 from" its writer "accepted, “old words” to “new words”"; the comment is resolved and says it was accepted.
- **Files, pictures and links.** The box takes files and pictures (Word, PDF, PowerPoint, Excel, CSV, text, PNG, JPEG, WebP and GIF, each checked by its contents; up to 20 MB a file and 10 MB a picture) and links (web addresses only, named by what the reviewer types or by their site), up to five on a comment. Files are chosen with the site's own button, "Attach files or pictures", and listed in the box by name and size, each with Remove; choosing again adds to the list, and choosing more than the comment can carry says so at once and keeps the first. Each picture chosen has a field under its name for a short description, for anyone who cannot see it; the comment is not saved until every picture has one, and the description is the picture's text alternative on the card. A file's name is never used as one (a picture attached before descriptions were asked for is said to be not described). A file named as a picture, or as a kind the box takes, whose contents are not that is said to be damaged. A picture is shown on the card, a file downloads and a link opens in a new tab. Replies are words only.
- **Spoken comments.** Record a spoken comment records from the microphone in the browser, for up to five minutes, with Stop and the time; the recording plays back in the box and can be removed. It is never sent anywhere to be turned into words: the reviewer writes what they said in the comment, and the comment is not added without those words, so anyone who cannot hear the recording reads it. Anyone who cannot or would rather not record types the comment, as always; where the browser cannot record there is no button. The card says "Spoken comment" with its length, has a player named "Spoken comment by" its writer and says the words above it are what was said. The length is read from the sound itself, in whole seconds as the player shows it, so the words and the player always agree. The review page is the only page the site lets use the microphone.
- **An area of a picture.** Mark an area, beside a picture, shows how to draw, above the picture and brought into view with it: drag a box round what you mean, or tap where it is, then make it Wider, Narrower, Taller or Shorter with the buttons beside the guide (each keeps the box's middle where it is), or with the keyboard move the box with the arrow keys and change its size with Shift and an arrow key; pressing the box, or Comment on this area, opens the box for the comment; Escape or Cancel stops. The box is kept as a share of the picture's width and height, so it lies over the same place at any size. An open comment's box is drawn on the picture in highlighter yellow with its numbered pin at a corner, which shows the card.
- **A moment of a video.** Under a video, a video page's or one between a page's words, "Comment at" and the moment the video is at; the comment is pinned to that second. Its pin is on a line under the video, at that point of its length, and Go to it takes the video to that moment.
- **Pages ticked off.** For a reviewer in the round who has not decided, "Checked, next" ticks the page off and goes to the next step. The list of pages shows a tick beside each page checked (said "(checked)" to a screen reader), and under the course's name how many of all are checked. From the second round, a page the reviewer ticked in any round before and that has not changed since stays ticked, however many rounds have passed, so only changed pages are left to do. The ticks are the reviewer's own and are shown to no one else.
- **References.** On the Overview, a reviewer in the open round adds files, pictures (as above) and links that the designer should work from: a standard, a photo from site, a page on the organisation's own site. Up to 20 a reviewer in a round. They go to the designer with the round: everyone who can open the review sees them on the Overview as the reviewers' references, each with the name of the reviewer who added it, and the round's report and its structured file list them. Those from earlier rounds stay on the Overview, marked with their round, as the designer may still be working from them. The reviewer who added one removes it while its round is open. Adding uses plain forms, so it works without the page's scripts: files with the same button and list as the box, links with a box for the address and one for what it is, each label above its own box. What goes wrong (nothing chosen, an address that is not one) is said beside the form it came from, and a link typed stays so it can be put right.
- **Removing a comment.** The person who wrote a comment can remove it, with its replies, while it is open and in the round still open; a resolved comment, or one from an earlier round, is part of the review's record and is kept. Remove asks first ("Remove comment 3? It cannot be brought back.", with its replies counted), with Keep it. The audit log records the removal.

Where what is attached is kept, and when it goes:

- Files, pictures and recordings are kept in file storage under `review/`, each under a random name, and are fetched only from the review's own address (`/admin/courses/:courseId/review/files/:fileId`), which checks who is asking as the review does: the course's builders and its reviewers. Never at the site's file address. Someone else who opens that address in the browser is taken to the review page, which refuses them in the site's own page with a way back; asked for any other way, it is refused plainly. A source's download address does the same.
- Removing a comment or a reference deletes its files from storage at once. The clear-out (Data retention, "Review comments") deletes what is attached to the comments it deletes, and the references of the rounds it covers, and their files.
- Deleting a person deletes their spoken comments' recordings: a voice identifies the person. The written words stay with the comment under the placeholder name, as other comments do. Their files and links stay with the review under the placeholder, as other files people uploaded do, with their name taken out of the file's name; the pages they ticked off go. Their data download lists what they attached and the pages they ticked (a recording is listed; its sound is not in the file).
- A file whose record goes in the database (a person deleted, a comment cleared out) is queued and deleted from storage by the hourly job; the person's page deletes their recordings straight away.

### Choices made in building it, and what waits for a later stage

The review screen is built in steps. The first gave today's reviewing its layout and look; the reviewer's tools above were the second. Still to come:

- Commenting by pressing the thing itself, with a small bubble offering Comment and the other tools. Each block has its buttons beside it instead.
- A designer's reply shown with "Dealt with" or "Still wrong": replies and Resolve are as before. The Overview's tile for a reviewer's earlier comments counts those resolved.
- "What you checked it for" on the decision.
- A source opening beside the course. Sources always download, as they always have, so no file a reviewer did not choose to open is shown in the browser.

Other choices:

- A spoken comment is kept as a recording with its words written by the reviewer, not turned into words by the browser: turning speech into words would send the reviewer's voice to whoever provides the browser's speech service.
- A suggested edit is shown with the words struck through and the new words underlined on its card; on the page the old words are marked as a quote is, and the page itself stays as the learner will see it.
- Flagging a question is a comment on the question with the labels for questions.

- The panel on the right is "Comments", not "Your feedback", as it shows every reviewer's comments and the designer's replies, to designers as well as reviewers.
- The bands are the product's own (tablet from 700 to 1023 pixels, phone under 700), as in a course.
- On a phone the decision step has the button for the list of pages in its top bar, so the list can be reached from every step.
- A decision has a step to confirm, as it had before: a decision cannot be taken back, and the last reviewer's closes the round and moves the course on.
- The page's key point is shown, as the learner sees it, but has no Comment button of its own: there is nowhere yet to pin such a comment. A comment on the page's settings, or on a block, can still say it.
- The screen has no Help panel. A link at the foot of the list leads to the guide for reviewing.

## The whole course, the verdict, the reviewer's Claude and the final approver

md`, section 23).

- **The whole course** is a step beside the Overview (`?at=course`) and a row under it in the list of pages: the course home with its Comment button, then each module as a card with its items, each with Read it (its page, as a learner) and Comment (pinned to that item). A switch, "Review: The whole course | Preview as a learner", is at the top of the whole course; Preview as a learner opens the first page. All open comments show in the panel there.
- **My verdict** at the foot of the comments panel, for a reviewer who has not finished: Approve this version or Ask for changes (Ask for changes chosen while they have a must-fix comment open), with Finish my review beside it. It asks first ("Finish your review?"), with an optional note, and records the decision as the decision page does. The designer is emailed as each reviewer finishes while the round stays open.
- **Answering the designer's questions**: questions the designer sends arrive by email and show as replies on the reviewer's own comments; the reviewer can answer there even after their round has closed.
- **The reviewer's own Claude**: Claude beside Here and All open in the comments panel. Off until the reviewer turns it on for this review ("Use your Claude for this review?", with what stays private). On, it says how to ask their Claude, lists the comments it drafted for them, each with Keep as my comment and Discard, and Stop using Claude for this review. Their Claude reads this version of the course and its comments, nothing else; nobody else sees the drafts, and what they ask it stays in their Claude app.
- **Taken over**: a reviewer who replaced someone sees whom under the course's name in the list, and on the whole course.
- **Roles**: someone who designs and reviews the course, or signs it off, has "You're the" Reviewer, Designer, Final approver at the foot of the list.
- **The final approver's page** (`/admin/courses/:courseId/sign-off`): the course, who designed and reviewed it, whether it is ready ("Ready for your sign-off" once every reviewer approved, and otherwise why not), the brief the designer wrote, See the course, See what changed and See the review record, each round's verdicts and notes, then Send back with a note (the note required) and Sign off round n, each asked first. Signing off opens Publish; sending back makes the course a draft with the note for the designer. Below, the approver can turn on their own Claude for this sign-off, privately. The course's builders see the page without the buttons; anyone else is refused.

## The Reviews page and the round report

- **Reviews** keeps its three views (Waiting for me, All in review, Finished) as a list in the look: the course and who sent it, the round, each reviewer with their decision, the date (in red and marked "Overdue" once it has passed, on a round still open) and the open comments, as a count in highlighter yellow when there are any. The list itself is drawn with the controls every list page shares.
- **The round report** is a document in a reading column: the round and its outcome, then each place with its comments, each with its number, its quote, who wrote it, whether it is open or resolved, and its replies. It prints as before, without the site's frame.

## What the Reviews page lists

- Waiting for me: rounds where I am a reviewer and have not decided. All in review: every course in review, with its round, each reviewer's decision, the due date and the number of open comments. Finished: earlier rounds and their outcome.
- The page is a list that selects (`next-gen-look.md`, "The list pages"). The three views are a Show control beside a search of courses, senders and reviewers. Rounds sort by course, round, due date (soonest first while open; newest first once finished) and open comments. A round past its review-by date says Overdue with the date, in red. Choosing a round shows it beside the list: who sent it and when, the date to review by or its outcome, the open comments and each reviewer's decision, with Open the review as the panel's main button. The course's name in the list chooses the round; the review itself is reached from the panel.

## Who can do what

- Course builders (courses.manage) send for review, see every comment, reply, resolve and reopen, and accept a suggested wording once the course is a draft. Resolving and reopening are theirs alone.
- Reviewers (courses.review) see the review page and comment on courses where they are a reviewer in the open round, and decide for themselves only. Only a reviewer in the open round ticks pages off and adds references.
- The person who wrote a comment removes it while it is open in the open round; the person who added a reference removes it while the round is open.
- Learners see none of this, nor anything attached to a review.

## Who can and cannot

- A reviewer can open the review screen, the preview and the sources of the courses they were asked to review; they cannot open, preview or download the sources of any other course. Tests: BK1, W1.
- Reviewers on the round and course builders can comment and reply; anyone else cannot comment, and a reviewer cannot resolve or reopen a comment, their own included, which only a course builder can. Tests: W4, FK3.
- The person who wrote a comment can remove it while it is open, and a reviewer can remove the references they added; a comment or reference cannot be removed by anyone else. Tests: DT11, DT4.
- Only a reviewer in the open round can tick pages off; a course builder cannot, and a suggested wording can be accepted only once the course is a draft again. Tests: DT5, DT2.
- Course builders and the reviewers asked can see a review's comments and files; a learner cannot see anything of a review, and a source file cannot be downloaded signed out. Tests: W1, V22.

## One set of names

The designer's, the reviewer's, the final approver's and the learner's screens use one name for each thing:

- **Course home** is the page that introduces a course: the designer's Edit course home, the reviewer's Course home section and the learner's page and link.
- **Resolve**, **Reopen** and **Resolved** say a comment has been dealt with, on the designer's Review stage, on the comment above an item and on the review page. Only a course's designers resolve and reopen.
- **Designer** is the person who builds a course. **Exam** is the test at the end of a course, for learners too. **Comments** is the designer's tab of reviewers' comments. **Settings** is a course's order, completion, certificate and new versions.
- **Items** heads the reviewer's list, which starts with Overview and The whole course and groups the rest by module.
- **Note from the designer** is the round's note to reviewers; **Sign-off brief** is what the designer writes for the final approver.
- **Preview as a learner** is the button that shows the course as a learner sees it; the widest preview is **Computer**.
