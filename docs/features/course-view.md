# The learner's course view



This is how a learner meets a course: the course home, the course itself on its own uncluttered page, knowledge checks, the end of each module, the exam's result and the finished screen. The course builder's Preview shows exactly these screens, with nothing recorded. Everything a screen shows comes from the course as its designer made it: what the designer can make is in section 9.

## 1. Words

- A **module** is a top-level section of the course. A **page** is one item in it: a page of text, a video, a document, a course package, a knowledge check or an exam. The learner sees one page at a time.
- The **exam** is the course's last exam. A module that holds nothing but an exam is shown as that test, not as a module. An exam inside a module with other pages is a page of that module.
- The **place** is the page the learner last opened, saved on every page.
- A **lesson** is a page that counts towards finishing: required, and not a practice check. Progress is counted in lessons on every screen (section 14); "page" only says where the learner is.

## 2. The course home (`/learn/:courseId/about`)

What a course is, what is in it and what it gives, with one main button.

- The header has the icon, the category, the title and summary, in one tile. On the right, one main button: **Start course** for someone on the course who has not started, **Continue** with the place named under it ("Part 2, Inspecting a ladder") once they have, **Open the course** once finished, or **Enrol and start**. Under it: the progress by parts and pages, the progress in words with the time left, the due date and when they were last there. **Start again** is a quieter link under that, for someone who has started or finished.
- **You will be able to** comes first: the outcomes, with the designer's one line on what the course is for above them.
- **At a glance**: the time, the number of modules ("and an exam" when it has one), the pass mark with the number of questions, and the CPD hours. Each is left out when the course has none.
- **The modules**, in order: each module's title, how many pages it has (and how many are videos), and its time; it is Done, the one you are on ("You are on page 2 of 3", with Continue), or Not started (said only to someone on the course). The exam is the last row, with its number of questions and time. A course of one module lists that module's pages instead, under **The pages**.
- The progress under the button says how many lessons are done, counting only what counts towards finishing, and the time left (decision 0081: lessons on every screen).
- **How you are assessed**: the practice checks (how many, and that they do not count), the exam (its questions, and the outcomes they cover), the pass mark, the attempts (with questions drawn afresh each time when they are drawn from a bank), the time limit ("None" when there is none) and what comes afterwards (results by topic, with pages to go over, when the test shows them).
- **What you get**: the certificate as it will look, with the learner's name (unchanged).
- **Good to know**: who it is for, what you need first (from the brief), that the place is saved on every page on any device, when it was last updated, and when it was approved in review.
- In a preview, the banner also leads to the carry-on screen.

### Time

Learning, its drawer and panel, Home's carry-on panel and the Catalogue's cards say the same progress and time as this page: the same count of lessons done, the same worked-out time and time left, and on the cards the same number of modules.

The time shown is the course's one time (section 14): the sum of the times of every page not left optional, written as every screen writes it ("about 2 hours 30 minutes"), the same on the starting screens, the plan, Home, Learning, the Catalogue, this page and the finishing screen's next course. The time left is the time of the pages not yet done, by the same times. A module the needs check showed the learner knows has no time left, its practice check included, as the plan leaves it out (EW14). The Time tile reads "About 2 hours", "About" on the figure's line, as every other screen gives the time (EW12).

## 3. Carry on or start again

A short screen inside the course's own frame, with two choices: **Carry on where you left off** (the place, its module and page, the progress and the time left) and **Start again from the beginning**. Choosing Start again asks once, saying **what stays** (the record that you started, the pages you have finished, your exam results and any certificate you have earned) and **what starts again** (your place, which goes back to Module 1, page 1, and the practice checks, which start fresh), with **Start again** and **Keep my place**.

When it shows:

- When the learner chooses Start again on the course home (it opens with the question already asked).
- When the learner opens the course without asking for a particular page (Continue on the course home, a card on Home or Learning), has a place, has not finished, and was last in the course a day or more ago.
- Never otherwise: Continue goes straight to what is next (section 14), the page Home names. A link to a particular page (from Contents, "Go over it" or a result) always goes straight to that page.

It says when they were last there ("You were last here yesterday at 4:12 pm, on your iPhone"). Its path and its time left are Contents' once Carry on opens the place: done by the one rule, a practice check behind the place ticked, an optional item never ticked by passing it nor counted in "About 29 minutes left" (test ET10). Under the choices is **One question from last time**, marked Optional: one practice question from the last knowledge check before their place, with its explanation once answered. It never counts and nothing is recorded. It is left out when there is no such question.

Starting again moves the place only. It changes no completion, result, record or certificate.

## 4. The course on its own page (`/learn/:courseId`)

The frame is an app and the page is a document. The course fills the window, with no site menu and no phone tab bar, and only the page scrolls. Its frame is dense and stays still, in the neutral shades of the next-gen look; the material inside it is set for reading.

- **Contents** is a panel on the left. At its top is the way out ("Course page", named "Back to the course home" for a screen reader), then the course's icon and name, a bar of how far through the learner is and the same in words ("4 of 9 lessons done · about 14 minutes left"), counted in lessons as on Home and the plan (a practice check is a page but not a lesson). Under that is every part with how many of its lessons are done (a module of practice alone, its pages), and every page in it: an icon for its kind (page, video, knowledge check, package, document, test), its title, and on the right a tick when it is done by the one rule (a live session or an evidence task is never ticked by moving past it), "Here" on the page shown, or its time. Each row says the same in words for a screen reader ("You are here: The fire triangle. Page · 4 min"), never by colour alone. A page that is not open yet shows a lock and says why under its title. At the foot are Appearance (Light, Auto, Dark) and, where the course lets people leave it, "Leave this course".
- **Contents folds away.** The button at the left of the page's top bar folds it and opens it again, and says which it is (`aria-expanded`). Folded it takes no room, cannot be reached with Tab and is hidden from screen readers. On a computer the choice is remembered on the device, and choosing a page leaves Contents open. Opening it with the button moves focus to the page you are on in the list; Escape, with focus in the panel, folds it and focus goes back to the button.
- **The top bar** over the page is glass, 52 pixels high: the Contents button, the page's title with where it is in quieter words ("Module 2 of 3 · page 2 of 5"), the path, and Help. The page's title in the bar is shortened to one line when it is long; the whole title is the page's heading just beneath.
- **The path** shows where you are in the course: one short mark for each page, grouped by module, the exam last as a dot. A page that is done is a dark mark, the page shown is longer and in the accent, and a page to come is a pale mark. It is one picture with its meaning in words ("Your progress. Module 1 done. Module 2 in progress, page 2 of 5. Exam not started.").
- **Help** opens as a panel on the right, the full height of the window, beside the page and not over it: questions for this kind of page, the support channels that are on and Ask for help with the page attached. Focus moves into it; "Back to the course" or Escape closes it and focus goes back to the Help button.
- **One page at a time**, in a column about 680 pixels wide: the module in quiet words ("Module 2 · How fires start"), the page's title as its one main heading, the page's key point as a lead with a thin mark in the course's own colour, then its content (section 4a).
- **The bottom bar** is glass too: **Back**, where you are in the module ("Page 2 of 5 in this module"), and **Next** as the one main button, in the same place on every page. Back goes to the page before (on the first page, to the course home). Next goes to the next page; on the last page of a module it reads **Finish Module 2** and leads to the end of that module. Each button's words stay on one line on a phone; on the narrowest, Back is its arrow alone, still named Back. The page passes beneath both bars, and what has focus is never hidden under them.
- The address carries the page (`?at=` the page, the end of a module or `done`), so the browser's Back works and links can point at a page. Moving between pages loads nothing again from the server; the new page starts at its top with focus on it.
- A page that is not open yet says why and when it opens; the learner can still move past it.
- An administrator viewing as the learner sees the same screens with nothing saved.

### Tablets and phones

- **Tablets** (700 to 1023 pixels): Contents and Help start folded and slide over the page from the left and the right. The page dims behind them and cannot be reached until the panel closes: focus stays inside, Escape or a tap on the page closes it, and choosing a page in Contents closes it. Everything to press is at least 44 pixels.
- **Phones** (under 700 pixels): Contents and Help come up from the bottom as sheets. The Contents button moves to the bottom centre of the bottom bar, with a list icon and the place in the module ("2 of 5"), and the sheet rises from it. The top bar holds the page's title with the path under it, and Help. Media runs edge to edge. Everything to press is at least 44 pixels.

### Colour, motion and type

- Neutral shades, light and dark as equals. The accent is kept for the next step: the main button, the page you are on in Contents and in the path, and the focus ring. Red is kept for a test that was not passed and a course that is overdue; a wrong practice answer, a fault callout and the key step of a worked example are marked with an icon and words, not red. The course's own colour appears only as small marks: its icon, the mark beside a page's key point and the mark on a Key point callout.
- With reduced motion, from the device or the site's own setting, nothing in the course slides or fades.
- Sizes that hold words are in rem, so the Text size setting scales them, and nothing has a width that words can spill from: titles wrap in Contents and on the page.

The rules that decide progress, completion, certificates, records (xAPI and cmi5 statements), active time and exam integrity are unchanged. A page marked done when its end is reached is still marked so, and a page the designer set to "They mark it as done" still has its Mark as done button. Active time counts scrolling inside the page's pane as use, as it counted scrolling the window before: by wheel, touch, keys or scrollbar. A scroll the page makes itself (its height changing under a reader at its end) is not use.

## 4a. What a page holds, and how it is set

Body text is 16 pixels with a line height of 1.62; the title is 40 pixels (28 on a phone); the key point is 20 pixels with the course's colour as a 3 pixel mark at its side.

| Block | How it is drawn |
| --- | --- |
| Heading | 22 pixels, semibold, with room above it |
| Text | The reading size, with links underlined |
| Callout | A fine outlined box with a round mark, a small label for its kind and its words. Note has a neutral mark; Key point has the mark in the course's colour; If you find a fault has a warning mark in the page's own ink, with a firmer outline |
| Picture | The media frame (below), at the width the designer chose. A picture set to sit beside the next block is drawn beside it, wider than the column, on a wide pane, and above it otherwise |
| Video | The media frame (below), at the width the designer chose: its caption on the line, captions on when it has them, and its transcript under Transcript |
| Document | One line on a plate: a document's mark, what it is called and its file's name, with Open (in a new tab) and Download |
| Steps | A tile for each step: its number, its title and its words |
| Worked example | A tile labelled Worked example: its title, numbered steps, the key step in semibold with a filled number (and "The key step" for a screen reader), then what came of it |
| Quick question | An outlined box labelled "Quick question · doesn't count": the question, each answer as a row with its letter, and the explanation once one is picked. The answer picked shows a tick or a cross in place of its letter, with "Right" or "Not this one" for a screen reader |
| Add-on block | Drawn by the add-on, inside the column; the note in its place when the add-on is off is a quiet outlined line |

### One frame for every kind of media

Every picture, video, document and course package sits in the same frame: a plate that holds it, then one line saying what it is ("Picture", "Video · 2 min", "Document", "Course package"), its caption or name, and what you can do with it.

- **Picture**: **Description** shows and hides the written description (when the designer wrote one) under the line; **Enlarge** opens the picture at full size over the course, as a dialog that Escape or Close shuts, with focus back on Enlarge.
- **Video**: its length on the line ("Video · 2 min"), from the course or else from the file itself; the browser's own controls, captions on when there are captions, never starting by itself. **Transcript** shows and hides the transcript under the line.
- **Document**: shown on its plate, with **Open** (the document in a new tab) and **Download**.
- **Course package** (SCORM 1.2 and 2004, cmi5, xAPI): runs on its plate with its records as before; its state ("Saved", "Completed") is on the line with "Start a new attempt" when one is allowed.

Media has three widths: the reading column, wider than the column where the pane has room, and the whole pane. A picture, a video or a document inside a page is drawn at the width the designer chose for it (`docs/features/course-builder.md`, section 18); without a choice a picture and a document keep to the reading column and a video is wider. A video item, a document item and a picture beside its words are wider than the column; a course package takes the whole pane. On a phone (and wherever the pane is narrow) everything runs edge to edge, a document's line included.

## 5. Knowledge checks

- One question at a time: "Question 1 of 4", a mark for each question, and "Practice · doesn't count · no time limit". The main button in Next's place, in the bottom bar, reads **Check answer**. An answer chosen has a dark outline and a filled letter; feedback sits in a neutral tile with a tick or a cross and its heading, never in red or green.
- A wrong first answer says **Not quite**, explains (the feedback written for that answer, or the question's feedback for a wrong answer) and gives **Go over it** with the page that teaches it. The button becomes **Try again**.
- A second wrong answer reveals the answer with its reason: "Not this time. The answer is B.", the explanation for the right answer and why the others are not right, with Go over it.
- A right answer says **That's right**, with the reason and why each other answer is not right.
- There is no limit on tries and no timer. After the last question the button leads on (Next, or Finish Module n). Every question format works by keyboard and tap, as before; formats other than single choice and true or false keep their own answer controls and get the same explained feedback.
- Practice answers are still kept for an enrolled learner (they never count), and are not kept in a preview, by someone viewing as the learner or on the visitor demo.

"Go over it" leads to the page that teaches the question: a page that lists the question's topic among what it teaches (section 9), otherwise the check's own "Go over it" page, otherwise the nearest page before the check in its module.

### What the learner's page holds

The course home and its practice give the learner's browser only what they need to see and do (security review M4; tests CA1 to CA10). The server always works from the full course.

- **Knowledge checks.** The check does not say which bank or topic it draws from. The server draws each go: every chosen question, or as many as the check asks for from its bank and topic. Each comes as it is shown (its words, picture and answers to choose from, in their shown order), with nothing that gives the answer away: no right answers, reasons or feedback, no accepted gap answers, no steps in their right order, and a matching question's choices are named by their own words. Check answer sends the answer to the server (`/learn/:courseId/check`), which marks it against the version shown, keeps it for an enrolled learner and sends back what the learner is told: right or not, each part's mark, the feedback for a wrong answer, and the right answer with its reasons only once the answer is right or after the second wrong try. "Try a new set of questions" and "Start the check again" ask the server for a fresh set. The server refuses a question that is not part of the check.
- **Quick questions in pages and the question from last time** hold their answers' words only; the server marks each answer picked and says what it said before. Neither is ever recorded.
- **Items not open yet** keep their place, title, kind and time in Contents, the progress marks and the course home, but none of their content: no page blocks or key point, no video, captions, transcript or document, no course package (so no launch link) and no check's introduction. Once an item opens, the page loads it from the server.
- **Exams** keep what the learner is told: the introduction, how many questions, the pass mark, attempts, waiting time, time limit, navigation, what is shown afterwards, and the integrity settings the learner is told about (that the attempt is recorded, full screen and whether pasting is blocked). How the pass mark was set, where the questions come from and the thresholds staff work to (resting questions, answer-pattern checks) stay on the server.

The builder's Preview and the review screens are for staff: they mark in the browser from the full questions, by the same rules (`app/config/practice.ts`). On the visitor demo exams are still taken in the browser from made-up questions, and items not open yet keep their content, as a part finished there opens the next on screen; practice is marked by the server there too, and nothing is kept.

The course builder's Test stage warns, on the knowledge check and on the exam, when a check can use the same questions as an exam in the course (the same bank, and the same topic or either drawing on any topic), since the check shows the right answers after two tries. It is a warning only: the course can still go for review.

## 6. The end of a module

After the last page of a module: **You have finished Module 2** when the module is done by the one rule, or else **The end of Module 2** with what it still needs, each a link with why ("Photo of your ladder check: hand it in; it is done once accepted", "Ladder practical: booked, and done once your attendance is marked"); that the place is saved; the modules in a row (Done only for a module that is done, Next, Then); the top bar says "End of Module 2 of 3"; **You can now** (the designer's wrap-up for the module, or the outcomes its pages cover); **Your practice check** (how many were right first time and by the end, in this visit, and a page worth another look) when a check was answered; **Next** (the module of what is next, its pages and time, and "After Module 4: the exam", naming the last module, whichever is next). Never a dead end: the main button opens what is next (section 14), **Next lesson · 4 min** (or **Continue to the exam**), and the quieter **Done for today** goes to Home (in a preview, back to the builder). Between them, "5 of 9 lessons done · about 30 minutes left", as Contents, Learning and Home say it. The Next card counts the items the module needs and their time, leaving optional ones out of both, and lists an optional item as "Toolbox talk (optional)", adding "and 1 optional" to its line (test ET9). Of a course already finished, the end of a module is a look back: "You have finished this course, so this is a look back: any page can be gone over again.", with Home and See your certificate in place of Done for today and the next lesson (ET17). On the visit that finished the course it says "You have finished this course." instead, as that is no look back (EW16). When nothing is left for the learner but what waits on staff, the end of a module says so in place of a next lesson and its Next card: "Nothing to do until your attendance at Ladder practical is marked." (or "…your evidence for … is marked"); after Did not attend, "Ladder practical was marked as not attended. Ask for help to be offered another date.", with Ask for help as the main button (EW2, EW4). When what is next is a booked session still to come, it says when to go: "Go to Ladder practical on Tuesday 8 December at 10:00 (UK time).", as Home and the course home do (EY3). What a module still needs is one run of words per line, "Photo of your ladder check: hand it in", with no gap before the colon, as is the button's "Next lesson · 4 min" (ET15). On a phone that line sits above the buttons, Done for today and Contents share a row and the next lesson is the width of the bar beneath them, so no button's words break up. With a plan, the lead adds "At this pace you finish by 9 December." (`docs/features/learner-plan.md`).

## 7. The exam and its result

- The exam keeps every rule and integrity check it has (`docs/features/exam-integrity.md`): its attempts, waits, time limit, full screen, the record of the attempt, pasting and the questions drawn. Only its look changes, inside the course's frame.
- The result: **You passed** or **Not passed this time**, the score, how many were right, the pass mark, the attempt ("attempt 1 of 3") and the date. When the exam shows results by topic: each topic with a mark for each question, how many were right and a word (Strong for all right, Good for at least the pass mark, **Go over this** below it); a topic to go over lists the pages that teach it, each a link. Calm: no confetti, points or badges.
- **See your answers** when the exam shows them; **Get your certificate** once the course is finished, or the way back to the course otherwise.

## 8. Finished

Opening a finished course, or finishing it (straight away, except after the exam or a course package, whose result stays in view with the way to the certificate, and except by reaching the end of a page or of a video, which leaves the learner where they are, so a video or a document further down the page can still be played or opened; the page then says "You have finished the course" with a link to the certificate, and Finish leads on as usual): **You have finished** the course, the certificate (name, course, organisation, when it was completed, the result, the CPD hours, valid until, and the code to check it), **Download (PDF)**, **Open your Record** and Copy certificate link; then **What happens next**: when the certificate runs out and, when the site sends one, the reminder before it does; the next course on the learner's list, with **Continue** and the time left when they have begun it, or **Start** and its time; and the ways to get support. **Back to Learning** at the foot. Contents still leads to every page, to go over it. The finished screen is offered once, as the course is finished: a page opened after that, from Contents or anywhere else, opens as asked for the rest of the visit, never the finished screen again (fourth walk, test EW21; until then every Contents link led back to it until a reload).

Refresher questions after the course are not a feature of the product, so the finished screen does not offer them.

## 9. What the course designer makes

Everything above comes from the course model (`app/config/course-model.ts`), set in the course builder by hand, and by Claude where the hand-over takes it. Every new field is optional and read with a default when it is absent, so a course saved before keeps loading, saves unchanged and shows sensibly with nothing new filled in.

| On the screen | Where the designer sets it | With nothing set |
| --- | --- | --- |
| Outcomes ("You will be able to") | Brief, Learning outcomes (as before) | The section is left out |
| What this course is for | Brief, a new field under the outcomes | No line |
| The page's key point | Content, the page's "Key point" field above its blocks | No lead |
| Numbered steps (each a short title and its words) | Content, a Steps block | - |
| Worked example (a title, numbered steps, one marked as the key step, and what came of it) | Content, a Worked example block | - |
| A picture with a caption and a written description, beside the words it explains | Content, a Picture block: caption, description and "Show beside the next block" | Caption only, full width |
| Key point, or "If you find a fault" | Content, a Callout block's kind (Note, Key point, If you find a fault) and its bold lead | A note |
| A quick question inside a page, which never counts | Content, a Quick question block (one right answer, a reason for each) | - |
| Explanation for each answer | The question bank (each answer's feedback and the question's feedback, as before) | The right answer is still revealed after two tries |
| "Go over it" | Test, the check's "Go over it" page; and each page's "Teaches" topics | The nearest page before the check |
| End-of-module wrap-up ("You can now") | Outline, the module's "You can now" list | The outcomes the module's pages cover; left out when none |
| Results by topic, with pages to revisit | The exam's results setting (as before) and each page's "Teaches" topics | Topics are listed without links |
| Time | Each page's time (as before), worked out from the content | See "Time" below |

### Time

A page's time is what the designer set, or else worked out: its words at 200 a minute, plus half a minute for each picture and each quick question, at least one minute. A knowledge check takes a minute a question (its chosen questions, or the number it draws). An exam takes its time limit, or a minute a question. A page nobody can time (a video, document or package without a length, or an evidence task) takes what such a page usually takes (`OUTLINE_MINUTES` in `app/config/course-size.ts`: 4 minutes for a page, video or document, 3 for a practice check, 15 for evidence, 60 for a live session without a length). The designer's length in the brief is their target for the course and is not used for learners' times: spread over the pages nobody timed, it made one short page of a two-page course take most of 40 minutes. Section 14 says how every screen uses it.

### The readiness list

The builder's readiness list learns the new blocks: a Steps block with no steps or an empty step, a Worked example with no steps, a Quick question without exactly one right answer or with an empty answer, and a picture shown beside words with no description are each on the list, on Content, with Fix leading to the page.

### Claude

The hand-over (`docs/features/course-builder-claude.md`) takes, on the brief, the line on what the course is for; on a page, its key point and the new blocks (steps, worked example, quick question, a callout's kind and lead), and a picture's written description where the picture is already on the page. Claude cannot yet draft: a part's "You can now" list, a page's "Teaches" topics, a check's "Go over it" page, the picture beside the words setting, or new pictures (as before).

## 10. Preview

The builder's Preview and "Try it as a learner" open these same screens, on these same routes, in the preview state (`?preview=draft` or a version number): no enrolment, place, progress, time, practice answers, attempts or certificate are recorded. A small banner at the top of every screen says it is a preview, of the draft or of which version, with the way back to the builder and the screen sizes; on the course view it sits at the top of the page, under the top bar, and scrolls with the page. The preview starts as someone who has not started, so the course home shows Start course; the banner also leads to the carry-on screen; the phone and tablet sizes keep the page to that width (the phone's bar at the foot shows only in a window that is a phone's width); and finishing the last part in a preview shows the finished screen with an example certificate marked as such. Preview is reachable from every stage of the builder (the stage bar's Preview button) as before.

## 11. Choices made in building it

- A video uses the browser's own controls (which have captions, speed and full screen and work with every assistive technology), with captions on by default and the transcript under the video.
- A picture is whatever the designer uploads; the course view adds no drawings of its own, so a page shows only what its designer chose.
- The module-end screen does not say how long the module took: the product counts active time for the whole course, not for each module.
- The first-visit tour now starts on the course home or Home, not inside the course: the course has no site menu for it to point at.
- In Contents, the way out reads "Back to the course home", so it is not mistaken for "Leave this course", which takes a learner off a course that allows it.
- The carry-on screen says the device from the browser's own description of itself (iPhone, iPad, Android, Mac, Windows), and nothing when it cannot tell.
- What stays on starting again includes the record, the certificate and the pages already finished: starting again moves the place only (section 3).
- Refresher questions are left out of the result's note and the finished screen (section 8).
- In a knowledge check the page's main heading is the check's title and the question sits under it in large type, so the heading stays the same from one question to the next. A question's picture sits under the question, not beside it.
- The result says the date and whether there was a time limit, not how long the attempt took (the attempt's times are kept for the integrity record, not shown here). It sits inside the exam's own page, under its heading, with "Back to the exam" kept beside "Get your certificate".
- The finished screen's certificate uses the course home's certificate picture, larger; "Copy certificate link" and the ways to get support are kept from the earlier finishing screen.
- The facts and assessment lines say only what the product knows: "drawn afresh each attempt", and no claim about how the questions spread across the outcomes.
- "Checked by a subject expert" in Good to know is "Approved in review" with its date, which is what the product records.

## 12. The move to the next-gen look, and what it leaves for later

The course view follows the next-gen look's rules for a course: the frame is an app and the page is a document; Contents is a panel beside the page that folds away; every kind of media sits in one frame; media has three widths. Nothing a course stores changed, and no rule that decides progress or results changed.

What moved against the first course view (sections 4 to 8 as first built):

- Contents was a drawer opened from the right of the bar. It is now a panel on the left that stays open on a computer, so the learner always sees where they are, and folds away when they want the room.
- The way out, the course's name and Appearance were in the bar and the drawer's foot. They are in Contents, so the bar is left for the page: its title, the path and Help. "Back to the course home" at the drawer's foot is gone, as the way out at the top of Contents says the same.
- Back and Next sat at the foot of a card. They are in a glass bar at the foot of the pane at every size, where before only phones had one.
- The page was a card as wide as the window allowed. It is a reading column, because a line of 17 pixel text longer than about 75 characters is hard to follow.
- Help opened over the page. On a computer it now sits beside it, so the page can still be read while asking about it.
- A picture's description and a video's transcript opened from a line of link text. They are buttons on the media line, with Enlarge for a picture and Open for a document, which are new.
- Right, wrong and fault were green and red. They are neutral with an icon and words, as colour in the look is kept for meaning shared across the product: the accent for the next step and red for failed or overdue.

A video, a document and a package can still be pages of their own, and a document page still shows the document itself.

Left for a later stage, because it needs a change to what a course stores or to the builder: pictures for the steps of a Steps block.

Left until the course builder moves to the look: while a callout is being edited there, a fault callout is still shaded red. Learners, Preview and the review screens see it as section 4a says.

The learners' tutorial videos that show a course (Move round a course, Take an exam, Ask for help from a page) were recorded on the earlier view and are to be made again.

Other choices made in this view:

- Page titles in Contents wrap onto a second line when they are long, never cut off with an ellipsis: a list of pages is where a title has to be read in full.
- A page in Contents that is not open yet says why under its title, so the learner knows what opens it.
- Help keeps "Back to the course" in words rather than a close mark, as the guides and the course's own help say to press it.
- The bands are the product's own: tablet from 700 to 1023 pixels, phone under 700.
- On a tablet or a phone Contents always starts folded; only a computer remembers the choice. Opened over the page it would cover the page on every visit.
- A diagram is a picture the designer uploads, explained by its caption and written description rather than a legend drawn beside it, so a screen reader can read it.

## 13. Evidence, live sessions and branching scenarios

The kinds of item added with editing in pop-ups were first kept simple for learners. They now work end to end.

- **An evidence task** shows what to do and show, what it is judged against and who marks it, then Your evidence: "Add files, write a short note, or both: one of them is needed to hand it in." (neither is marked optional, test ET16), Add files (each file can be a photo or picture, a PDF, or a Word, PowerPoint, Excel, CSV or text file, up to 5 at a time, 20 MB each and 10 on a task: the hint and every refusal name them the same way, from `app/config/evidence.ts`), A short note, Hand it in and Save for later. A file chosen on a phone can be a photo taken there and then. The browser's own file picker is hidden: **Add files** opens it, and the files chosen are listed by name and size, "not sent yet", each with **Remove**. Each file is checked as it is chosen, by its first bytes and its size, so a renamed file or one over 20 MB is refused at once with why, before anything is handed in; the server checks every file again. Choosing a file clears the earlier "Add a file or write a note" warning. Handed in, it says Handed in on its date: waiting to be marked, and nothing can be changed. Marked, it says Accepted, or Needs more with the marker's comment, and the learner can remove files, add others and Hand it in again. A required task counts as done once accepted, or once handed in where its designer chose **The learner hands it in**; handed in, it says which ("waiting to be marked. It counts once accepted."). The note says the room left as it is written ("1,972 of 2,000 characters left"), and the hint names every limit: 5 at a time, 10 on a task and 20 MB each. The marking page shows the earlier Needs more comment beside evidence handed in again, says "Choose Accepted or Needs more." when saved with neither, and can send accepted evidence back with a comment, which takes back its being done. The learner's files open at `/evidence-files/:fileId`, which answers only the learner and those who mark evidence (people whose user type builds courses), and anyone else as not found. Evidence is marked in **Evidence to mark** (`/admin/evidence`, under Courses): Waiting, oldest first, and Marked; each opens `/admin/evidence/:submissionId` with the task, the note, the pictures shown and other files to download, and Accepted or Needs more with a comment (needed for Needs more). Nobody marks their own. Marking is audited and the learner is emailed (Your evidence has been marked).
- **A live session** gives when ("Tuesday 8 December at 10:00 (UK time)", the year only when it is not this year, as the site writes dates), how long, where or the link to join, **What to bring** (the builder's "What to bring or prepare") and the places left ("Booking has closed" once it has started). A full session says "This session is full. Ask for help to be offered a place, or another date." with **Ask for help**, which opens Help's question form naming the session and its course (test ET20); a booking refused because the session filled or started meanwhile brings back the places as they are, so the page stops offering a place. A learner presses Book a place and can Cancel my place until it starts; Add to calendar downloads the session as a calendar file named after the session, ending `.ics`. **Live sessions** (`/admin/sessions`, under Courses) lists every session in the published courses, soonest first, with places booked and attended; each opens its own page, named with the session and its course, with its list of people, marked Attended or Did not attend and saved together, once the session has started: before then the page lists who has a place and says "Attendance can be marked once the session has started.", and the server refuses it, as attending completes the session. Attending completes the session; marking someone as not there after all takes it back. Either way the learner is emailed and told in their notifications (Your attendance has been marked). A reminder goes to each booked learner a set number of days before (Live session reminder, 1 day unless changed).
- **A scenario can branch.** Each choice can go to another decision or to an ending, each ending good or not. With branching a choice is final, as at work: it shows what happens and whether it was the best, then Next decision or See how it ends. A good ending completes the scenario; the page sends the choices made and the server follows them from the first decision before recording it. Any other ending says "Not the best ending. Try again and choose differently." as a sentence, in sentence case, with room before Try the scenario again. After each move the next decision's question takes the focus. Without branching, decisions come in turn as before and finishing completes it.
- **Slides** have Open and Download, and say how to move through them with Tab and the arrow or Page keys; **audio** has its transcript open under the player; **worked examples** and **feedback forms** are as decision 0074 made them, a form's answers stored encrypted and counted without names.

In Preview, and on the visitor demo, evidence and live sessions say what a learner does there, and nothing is uploaded or booked.

## 14. One figure for each thing, on every screen

A walk through the course as learners would found the same course said three ways: its time differed by screen, the progress inside the course counted pages where Home and the plan counted lessons, and Home named one lesson while Continue opened another. Each now has one source, shared by the server and the pages (`app/config/course-view.ts`), and every screen reads it.

- **Time.** `itemTimes` gives each item its minutes (section 9, "Time"). A module's time (`moduleMinutes`) is the sum of its pages, practice checks included and optional ones not, rounded as people take it in (exact under ten minutes, to the nearest five from ten upwards); the course's time (`courseTime`) is the sum of its modules' times, so the modules always add up to it (test ET30), and it is written one way on every screen (`timeWords`: "about 2 hours 30 minutes"). The time left (`timeLeft`) is worked out the same way from what is left in each module, so a learner who has done nothing has the course's time left. The starting screens, the plan and its days, Home, Learning, the Catalogue, the course home, Contents, the end of a module, the carry-on screen and the finishing screen's next course all use it. A learner's page is sent the times worked out from the full course, as items not open yet have their content held back.
- **Lessons, not pages.** Progress is counted in lessons (`isLesson`: required, and not a practice check): "4 of 9 lessons done" in Contents, on Home, in the plan, on the course home, Learning and the end of a module. A module is done when its required items are done by the one rule (`moduleDone`; `docs/features/learner-completion.md`, section 4), however far the learner's place is in it. A practice check behind the learner is ticked in Contents as gone through, unless its module was skipped because the needs check showed they know it.
- **What is next** (`nextPage`): the place, while it is not yet done; otherwise the first page after it not yet done and open, so a practice check after a lesson comes next and one at the place has been gone through, as has an evidence task or a live session waiting on someone else; with none, the first lesson still to do. Modules the needs check showed they know are passed over, and so are optional items (an optional page the learner last had open included) and pages not open yet while something open is left (tests ET6 and ET7). Evidence sent back for more comes first, wherever the place is, as the course waits on the learner adding to it (EW5). What waits on staff (evidence to be marked, attendance to be marked, another date after Did not attend) is never next: when only that is left nothing is, and Home, the end of a module and the course home say what it waits on in the same words (`waitingPage`, `waitWords`; EW2 to EW4). The server gives it the learner's own inputs (`nextFor`), so Home's "Next", Continue (from Home, Learning or the course home), the course home's place, Carry on, the end of a module (from the page after the module), the plan's Start lesson and the lesson reminder all name the page that opens.

## Blocks from add-ons

A block from an add-on is drawn by the add-on, in the course view, Preview and the review screens. When its add-on is switched off or taken off the site, learners see a plain note in its place, "This part of the page ("…") is not available at the moment", and the rest of the page as usual (`docs/features/add-ons.md`, section 8).

## Who can and cannot

- A learner can open a course they are on, or one that is published, not archived and open to them; they cannot open a draft, an archived course they are not on, or a course for a group they are not in, and someone signed out is sent to sign in. Tests: AV6.
- A learner can take a course with what their page is given; the page cannot hold right answers, secret feedback, staff settings or the content of modules not open to them yet, and checks are marked on the server. Tests: CA8, CA3, CA9.
- Someone who can build the course, or a reviewer asked to review it, can use Preview with nothing recorded; a reviewer cannot preview a course they were not asked to review. Tests: BK1.
- Someone viewing as a learner can see the course as that learner does; they cannot enrol, answer or save progress for them, and nothing is written. Tests: AK1.
- A learner can add evidence to their own place on a course and see their own files; they cannot see another learner's evidence, add to a task on a course they are not on or not yet open, change evidence waiting to be marked or accepted, or mark evidence. Someone whose user type builds courses can see and mark evidence, but not their own. Tests: EL5, EL6.
- A learner can book and cancel their own place on a session that has not started and has places; they cannot book a full or started session, or one on a course they are not on, or mark their own attendance. Only people with a place can be marked, and only once the session has started. Tests: EL7, EO10.
- A learner can have a scenario recorded as done by choices that reach a good ending; they cannot by a poor ending, choices that are not the scenario's or by marking it done. Tests: EL8.
