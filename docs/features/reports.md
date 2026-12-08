# Reports

Every report is also available in a form an AI assistant can read.

## The reports

- Overview: enrolled, in progress, completed, overdue, completion rate and average exam score, then the same by course (with not started and pass rate).
- Learners: one row per person per course: group, status, progress, enrolled, due and completed dates, latest exam result, attempts, certificate number, CPD hours and course version.
- Exam results: one row per exam attempt: learner, group, course, exam, attempt number, date handed in, score, pass or fail, whether time ran out, and time taken.
- Results by topic: for one exam, the average score in each topic for each group (or each learner), with the overall score, the weakest topic and the share of people under the pass mark in it. The same by learning outcome. Attempts counted: each person's latest, each person's best, or every attempt.

## Filters

Course, group, a date range applied to the enrolment date or the completion date, status, and a search by name or email, as each report needs. Filters are part of the page address, so a filtered report can be bookmarked or shared with someone who may see reports.

## Three forms of every report

- On screen, readable by people, with figures always shown as numbers (colour only adds to them).
- As a spreadsheet (Excel), with every row and the same columns, made in the browser.
- As a structured file for AI assistants: the report's name and purpose, the filters used, when it was made, a description of every column (what it means and its unit), the totals and every row. The numbers are the same as on screen.

## Who can see reports

People whose user type includes "See reports" (the Reporter user type and administrators). A group lead seeing only their own group comes later, with group lead access.

## Reports from add-ons

An add-on switched on may add reports, each a tab after the product's own, with the filters it offers, the spreadsheet and the file for AI (`docs/features/add-ons.md`, section 8). They are not in group managers' reports.

## How the reports are laid out

The reports are detail pages of the next-gen look (`next-gen-look.md`, "Detail pages"; tests DE2, DE4, DE7 and DE8). The top bar names the report shown and holds Export to spreadsheet and Download for AI, which follow the filters chosen; what making the spreadsheet did is said under the report's heading. The reports are the shared segmented control, the filters a row under it, and the Overview's totals in one strip split by fine lines, each its label above a plain number (the same kind of figure is drawn the same way, with no ring or gauge), in full rows of three where the page is narrow (DH15). A wide table scrolls sideways inside its own box on a phone. A group manager's Courses and progress and reports share the same view.

## Who can and cannot

- Someone whose user type includes **See reports** can open every report, its spreadsheet and its file for AI; a content manager or a learner cannot open the reports or download their files. Tests: X7.
- A group manager can see the same reports for their own group only; they cannot choose another group or count anyone outside theirs, whatever the address asks for. Tests: Z8, Z9.
- Reports can show a column and a filter for each profile field that is not personal; personal fields cannot appear in any report or its files. Tests: AA8.
