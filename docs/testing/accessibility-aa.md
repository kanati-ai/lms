# Accessibility tests: WCAG 2.2 AA (WA, WB, WC)

> What an automatic checker can judge is checked on every version by the Accessibility Check (`tests-a11y/`), which the push check runs: every page each kind of person reaches, in light and dark at a phone's and a desktop's width, against WCAG 2.2 A and AA. The behaviour these tests describe (keyboard focus, warnings, announcements and the like) is checked by hand, as the accessibility record says (`docs/accessibility/wcag-2.2-aa.md`).

The proof record that names them is `docs/accessibility/wcag-2.2-aa.md`. WA covers the page frame, sign-in sessions, lists and settings; WB the course builder on narrow screens and when zoomed; WC exams, reviews and mentions.

The entries below whose method is Browser stay as the record of what the product is meant to do and are no longer run; a file named under `tests-e2e/` is where the test was.

## WA. The frame, sessions, lists and settings

| ID | Function | Test | Method | Pass when |
| --- | --- | --- | --- | --- |
| WA1 | Focus never hidden under the bars (2.4.11) | At 390 and 320 pixels wide, Tab forwards and backwards through the People list, a team's page, Catalogue and a settings page with its Save bar showing | Browser | Every focused item is at least partly in view, never wholly under the top bar, the bottom menu bar, a list's tools row or the Save bar |
| WA2 | No sideways scrolling at 320 pixels, with text spaced out (1.4.10, 1.4.12) | Open a team's page, Feedback, People, Groups and the dashboard at 320 pixels wide, then widen line, letter, word and paragraph spacing to the standard's amounts | Browser | The page never scrolls sideways and no text is cut off, before or after the spacing change |
| WA3 | Contrast on Notifications in dark mode (1.4.3) | axe on Notifications with a notification showing, light and dark | Browser | No violations |
| WA4 | Warning before an inactivity sign-out (2.2.1) | A staff member with a 5-minute idle limit leaves the page alone; then chooses Stay signed in; then leaves it alone again past the limit; repeat near the 12-hour limit | Unit and Browser | Two minutes before the idle limit a dialog takes focus, says how long is left and offers Stay signed in, which keeps the session and closes the dialog; with no answer the person is signed out at the limit as before; before the 12-hour limit the dialog says when they will be signed out and that they can sign straight back in; works for learners when an idle limit is set |
| WA5 | Saved messages stay put (2.2.1) | Save on a settings page and on Skins and wait 10 seconds | Browser | The message is still showing until the person changes something or closes it |
| WA6 | Every page has its own title (2.4.2) | Open two pages of a course, two stages of the builder and two questions in a bank | Unit | Each tab title names the page, stage or question as well as the course or bank, and no two are the same |
| WA7 | Help is named the same everywhere (3.2.4) | Read the accessible name of the Help button in the top bar on every page kind and in the course view | Browser | One name, "Help for this page", wherever the button does the same thing |
| WA8 | Fields have visible labels (3.3.2) | Open the question editor and the new category and tag boxes, and type in each field | Browser | Each field has a label that stays visible while typing, and its accessible name contains the label |
| WA9 | Result messages are announced (4.1.3) | Save, refuse and delete on Categories, Courses, Question banks, a course's learners, a course's checks and a group | Unit and Browser | Each message is written into a status or alert area that was already on the page before it appeared, and focus does not move |
| WA10 | A purpose for profile fields (1.3.5) | An administrator gives the Phone field the purpose "telephone" and Job title "job title"; a person opens their profile | Unit and Browser | The setting is saved and audited; the fields carry `autocomplete="tel"` and `autocomplete="organization-title"`; fields with no purpose carry none |
| WA11 | Nothing changes the page unannounced (3.2.2) | Choose a different number of rows per page; choose a skin file | Browser | Rows per page keeps focus on the control and the list stays the same page; the skin field says beforehand that choosing a file uploads it |
| WA12 | The chart's label can be dismissed (1.4.13) | Point at a day on the dashboard chart, then press Escape | Browser | The label closes without moving the pointer, and can itself be pointed at without closing |
| WA13 | A course's language (3.1.1, 3.1.2) | Set a course's language to Welsh; open it as a learner | Browser; the language is chosen on the builder's Brief | The setting is saved; the course's pages are marked as Welsh while the site's own controls stay English; a course with no setting uses the site's language |
| WA14 | Course map targets (2.5.8) | Covered with the builder's targets | Browser (WB4) | Every part of the course map, in the builder and the review, is at least 24 by 24 pixels |
| WA15 | An audio-described version of a video (1.2.5) | Add a video block with a described version; play it as a learner | Browser; the version is uploaded in the builder's video editor | The learner can switch to the described version from the player's controls, keyboard included |
| WA16 | Lists stay tables on phones (1.3.1) | Render a list table at phone width | Browser | The table, its rows, header cells and cells keep their table roles in the accessibility tree while restyled |

## WB. The course builder on narrow screens and zoomed in

| ID | Function | Test | Method | Pass when |
| --- | --- | --- | --- | --- |
| WB1 | The builder at any width (1.4.4, 1.4.10) | Open the builder at 1280, 1024, 768, 390 and 320 pixels wide, and on a touch screen | Browser | The builder itself shows at every width, in one column below laptop width, with every stage, block and action reachable; no sideways scrolling except inside a wide preview |
| WB2 | Building a course by keyboard, zoomed to 200% (2.1.1, 1.4.4) | At 640 pixels wide (a 1280 screen at 200%), build a course from the start to sending it for review using only the keyboard | Browser | Every step can be done; focus is always visible and never hidden under the builder's bars |
| WB3 | Builder accessibility at each width | axe light and dark on each builder stage at 390, 768 and 1280 pixels; the layout sweep | Browser | No violations; no layout findings |
| WB4 | Builder targets (2.5.8) | Measure "Version n is live" and every other builder control | Browser | Each is at least 24 by 24 pixels or has 24 pixels of clear space round its centre |
| WB5 | No instructions by position alone (1.3.3) | Read the compare view and the build stages' instructions | Unit | No instruction depends on "right" or "left" alone; each names the thing |
| WB6 | Block editors have visible labels (3.3.2) | Open each block editor and type in each field | Browser | Every field's label stays visible while typing and is part of its accessible name |

## WC. Exams, reviews and mentions

| ID | Function | Test | Method | Pass when |
| --- | --- | --- | --- | --- |
| WC1 | Checking before handing in (3.3.4) | Answer every question in an exam and choose Hand in; go back; hand in; repeat in a forward-only exam | Browser | A check step lists the questions answered and asks to confirm, with a way back; Back returns to the exam with answers kept; only Confirm hands in; a forward-only exam asks to confirm each answer before moving on |
| WC2 | The hand-in dialogs take focus (4.1.2) | Choose Hand in with questions unanswered, by keyboard | Browser | The dialog takes focus, Escape closes it, and focus returns to Hand in |
| WC3 | Resizing a marked area without dragging (2.5.7) | Resize a marked area of a picture in a review using only clicks or taps | Browser | Buttons make it larger and smaller in each direction; the result saves as a drag would |
| WC4 | Review labels can be dismissed (1.4.13) | Point at a tool in the review margin, then press Escape with focus elsewhere | Browser | The label closes; it stays open while pointed at |
| WC5 | Choices happen on release (2.5.2) | Press on an @mention suggestion and move off before letting go; press outside a tour step, a help hint, search suggestions and the More menu of the builder's Insert tools and move back before letting go | Browser | Nothing is chosen or closed; a normal click still chooses and closes |
| WC6 | Pictures in review comments are described (1.1.1) | Attach a picture to a review comment | Browser | The person is asked for a short description, which becomes the picture's text alternative; the file name is never used as one |
