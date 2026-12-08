# Dashboard

The dashboard is the first page of administration. It is the first page drawn in the next-gen look, and it uses every part of it: the main pane holds one picture of the site in time and a grid of tiles, and the right panel is Actions. Figures cover the last 30 days and compare them with the 30 before, unless they say otherwise.

## Why it changed

The three zones put what needed acting on first, but the page was still one long column: Actions pushed every figure down, each detail opened under its row and moved the page, and colour was spent on decoration (a warm panel, coloured rings and squares), so nothing could use colour to mean something. In the frame of the next-gen look the same things sit side by side. What needs the person is always in view in its own panel, choosing anything shows it beside the page without moving it, and the page is neutral, so red can mean overdue and nothing else.

Nothing the dashboard did was taken away. Where each part went is listed under "Where the earlier parts are".

## The main pane

### The site in time

The page's one picture, at the top. It answers "how is the site doing, and what is coming?" on one time line that runs from the first day of the range chosen to four weeks after today (a week after today for Week).

- **The range**: **Week** (from Monday), **Month** (from the 1st, shown first), **Quarter** (from the first day of the quarter) or **Year** (from 1 January), each up to today. The range is in the page's address (`range`, left out for Month), and choosing one fetches that range's figures.
- **A line of daily figures** from the first day of the range up to today. A switch chooses which: **Activity** (people active each day, signed in or learning), **Finished** (courses finished so far in the range; for Month it ends on the same figure as "finished this month") or **Time** (hours spent learning each day). Above it, the figure for today or for the range in large type, with one line of words.
- **How it compares**: a small chip beside the figure, such as "+12% on last week". Activity compares today with the same day of the range before; Finished and Time compare the range so far with the same days of the range before, never the whole of it, so early in a range it shows no false fall. With nothing before, the change is said as a number. The chip says which way with a plus or minus, so its colour (green up, amber down) is never the only sign.
- **Today** is marked in the accent: a line, a dot on the figure and the word. It is the only accent in the picture.
- **Deadlines coming up** are chips on the same line, each over its day: a small hollow grey ring (people overdue have a solid red dot, so the two differ in shape as well as colour, whatever a course's own colour), the course's name where there is room, how many people are due and the date. A stem joins the chip to its day. Deadlines are counted by course and day, for people still to finish, for the next four weeks.
- **People overdue** have one chip, marked in red, over the day the first of them became overdue (or the start of the line, if that was before this month; its words give the real date).
- Choosing a chip shows that deadline, or the people overdue, in the right panel.
- Weekends are shaded up to a quarter's length, so the weekly rhythm of the figures reads at a glance. The days named under the line are every day for a week, every seven days for a month, every fourteen for a quarter and the first of each month for a year.
- Pointing at the line shows that day's figure.

Chips never overlap. Each takes at most a fixed share of the line's width and is given a lane by its day, so the picture holds at any width of pane and any size of text; a deadline with no free lane is listed under the picture instead. Where the pane is too narrow for chips (a phone, or a narrow window with both side panels open), all the deadlines are listed under the picture and the line keeps its marks.

The picture is drawn on the server from shares of the line's width, so it is there before scripts load. The chosen figure and range are in the page's address (`show`, `range`), so they survive a reload. "The figures as a table" follows the range: a row for each of its days.

Days are UK days: a sign-in or a course finished late in the evening counts on the day it happened in the UK. Learning time is counted on the day it was recorded under. The figures are read when the page opens by queries of their own (`siteInTime` in `app/server/dashboard.server.ts`); nothing new is stored.

**In words.** The picture is not the only way to the figures. A sentence for screen readers gives today's figure and the highest day; "The figures as a table" under the picture opens every day's three figures; and each chip is a link whose words carry everything its place does. Nothing is told by colour alone: a chip's words say what it is, and red always comes with the word "overdue".

**With nothing yet.** A new site has a flat line. The picture keeps its axis and today's mark and says so in words ("Nobody has been active yet this month.", or this week, quarter or year), so it reads as empty, not broken.

### Tiles

Under the picture, six tiles with the same parts in the same places: a small label, one big number, a line or two of words and a figure drawn from the same data. Figures are drawn in ink on the tile, with a quieter shade for what came before; nothing in them is decorative. Choosing a tile shows its detail in the right panel.

- **Active learners**: a ring of everyone with an account, how many were active in the last 30 days, and the difference from the 30 before. Detail: active in 7 days, in 30, and not active.
- **Courses finished**: this month's count, the count by the same day of last month (never the whole of last month, so early in a month it shows no false fall), and a bar for each of the last eight weeks. Detail: this month against last, courses finished by week, month or quarter of this year, and the last 30 days by course.
- **Courses under way**: places not finished, started or not ("enrolled, not finished"), as one bar split by course, each part marked in its course's colour and named with its count beside it. Detail: the same by course, as bars.
- **Exams passed first time**: a half ring of first attempts passed in the last 30 days, and the exam topics with the lowest share of answers correct (at least 5 answers). A topic opens its own detail. Detail: first attempts passed, by exam.
- **Time spent learning**: hours in the last 30 days, hours for each active learner, and a line of the daily hours. Detail: hours by course.
- **Active by day, five weeks**: how many are signed in now, the busiest day of the week, and a square for each day of five calendar weeks. The more people were active, the more ink; each square also says its number, and today's is ringed in the accent. A day opens who was active.

### Under the tiles

Lists that are there to read, as tiles in the same style:

- **Courses**: the published courses with the most learners, each with its learners, how many are overdue (in red), a bar for the share finished, and a menu to open the course, its learners or its preview.
- **Who is on track**: the share of people with due dates who are not overdue, and one bar split into finished, on track, due within a week and overdue.
- **Groups furthest behind**: the four groups with the lowest share on track; a group opens its overdue people.
- **Topics people get wrong**: for people who see no figures (content managers), the same topics as the exam tile.
- **Latest**: the latest courses started and finished.
- **Recent changes**: the three latest changes the person may see, each with Undo.
- **From add-ons**: panels that add-ons add (`add-ons.md`).
- **Tell Kanati** (`send-feedback.md`): the quick report to Kanati, closed until wanted. It is shown to all staff unless the hosting switched feedback off.

## Actions: the right panel

The frame's right panel (`frame.panel`). It folds away with its button in the top bar, which then carries the count of things to do: one for each row. How long a row has waited is in words ("6 days", "2 hours"). A screen reader hears the count as "3 things to do", and each row's wait once, as a sentence ("The longest overdue for 6 days.", "Asked 2 hours ago.").

**The list**, at the top, most urgent first. Each row has a small mark (red for people overdue and for things that failed, the course's colour for a review, neutral otherwise), what it is, a line about it and, where it has waited, for how long. A row is shown only when there is something to do:

- problems an integration raises (a payment that could not be taken, a login service refusing the site), each with its own words and a button to its page;
- a new version of Kanati LMS, with each version's notes and how to update, and a security fix said in words;
- add-ons or skins on the site that have been withdrawn, with what to do about each;
- people overdue on courses with a due date, as how many people on how many courses ("2 people overdue on 1 course"), the most overdue first;
- deadlines in the next 7 days with someone still to finish who has not been reminded about the course in the last day, for people who may remind them: each a row of its own ("3 people due in 3 days", the course, the day and how many are not reminded yet), at most three, soonest first. Choosing one shows the deadline. Once everyone on it has been reminded the row goes; it comes back the next day if they still have not finished;
- exam attempts flagged for a check;
- requests to delete an account;
- certificates expiring in the next 30 days;
- review rounds waiting for this person's decision;
- emails that failed to send;
- help requests waiting for an answer the person may give, newest first, at most five, each shown in the panel to reply to;
- Getting the site ready, while the site is not ready: eight checks (what the site shares with Kanati, first, since no install statistics are sent until it is done; support email, logo, terms of use, privacy notice, a published course, people added, a way for learners to reach someone).

With nothing to do it says "No actions right now."

**The thing chosen**, under the list: its name, a line about it, what it holds and its actions, with one main button in the accent at the foot of the panel. When the page opens it shows the first row. It also shows whatever is chosen in the main pane: a deadline, a tile, a day, a group or a topic.

- People overdue: who, their course and group, how long overdue in words and in red ("6 days overdue") and reminders sent, each with a tick box drawn like every other (ticked, the accent with the tick cut out of it; in dark mode the softened accent, never a white square). For the people ticked: **Remind them** (the main button) shows the overdue email first, as the first of them will get it, and then sends it. It follows the same rule as a deadline's reminder: anyone reminded about the course in the last day, by hand or automatically, is left out, and the panel names them before anything is sent ("Amy Ngd was reminded about it in the last day, so is left out."). It is sent under the administrator's name; **Email their group leads** sends each lead their group's summary now (for people in no group it says so as plain information, not as an error, as there is no lead to email, and points to Remind them and to Groups); and a new due date 7, 14 or 30 days from today can be set, whatever their due date was. People who may not manage people see the list, with the Learners report of everyone overdue as the main button. The day the first of them became overdue is the day after their due date, as a due date runs to the end of its day. A new due date is confirmed with who and the date in words ("Amy Ngd is now due.").
- Emails that failed: the address and reason for each; **Try them all again**; a link to the email log.
- A help request: who asked, when and from where, their latest message in full and a box to reply in, with **Send reply** as the main button and **Open the request** beside it. See "Replying to a help request" below.
- Getting the site ready: every step, done ones ticked, the next one marked in the accent and as the main button, the others as links.
- A deadline: how many are due and when, how many have started, who has not started and who is part-way through (the first eight of each, marked "reminded today" where they were), with a link to the course's learners. For people who may manage people, **Remind** is the main button; see "Reminding people before a deadline" below. Others have the course's learners as the main button.
- The others list what they hold, each with a link to the page its figures come from as the main button.

An action's answer ("Reminder sent to 1 person.") shows in the panel, above the thing chosen.

### Replying to a help request

A help request is answered from the dashboard without leaving it.

- With one request waiting, choosing its row shows it. With several, the row shows the list; choosing one shows it in the panel (`item=help:` and the request), and the row stays marked.
- A reply typed and not sent is kept for its request while another is read, and is there on coming back to it, until the page is left.
- The panel shows who asked, when and from where, then their message in full as a speech bubble: the question, or their latest message when they have written again, with how many messages there are and a link to see them all. Under it, a box labelled "Reply to" and their first name.
- **Send reply** sends it through the request's own page (`/admin/help-requests/` and the request), so the same checks, notifications and records apply as replying there: only someone who may answer that request can reply (an administrator, or the person's group lead when the site is set up that way), the person gets the reply by email and in their notifications when that email is on, the request is marked answered, and the reply is in the audit log. Viewing as someone else, nothing is sent.
- The answer shows in the panel, the reply box is emptied and the request leaves Actions. The panel stays with help requests: the next one waiting shows, or the list when several are left, and a screen reader is told which ("Showing" and their name). With none left it shows the first row. The dashboard does not reload or move.
- A reply sent from the dashboard or the Help requests pages is always an answer, so the request is marked answered even when the administrator answering is the one who asked it. A message from the person's own page is a follow-up and puts the request back in Actions.
- **Open the request** opens its own page, to read every message or close it. "All help requests" opens the list.
- Send reply with nothing written is stopped before anything is sent, with "Write your reply." beside the box, as on the request's own page. Each request's "See them all" and "All help requests" are full-size links, 44 pixels high on a phone.
- Before scripts load, the reply is a plain form sent to the request's own page, which then shows the answer.

### Reminding people before a deadline

From a deadline on the time line, people who may manage people remind those due who have not finished, using the site's **Due soon** email.

- **Remind the 3 who have not started** (the main button) is for those who have not started; **Remind all 8 still to finish** is for everyone still to finish, shown when some have started. Each counts only the people it would reach: anyone reminded about the course in the last day is left out of the count ("Remind the 2 still to finish"). With one person it names them ("Remind Eve Carter"). Once everyone has been reminded there is no Remind: a line says so, and the course's learners is the main button.
- It shows the email first, as Remind them does for people overdue, with the link shown as its words, not a web address: the Due soon email as the first person will get it (their first name, the course, its due date and how far they are), a line saying each person gets their own, how many it goes to and who is left out, then **Send 3 reminders** and **Cancel**. **Change the wording** opens the Due soon email's settings.
- Sent, each person gets the Due soon email with their own name, course, due date and progress. It goes through the one email queue under the administrator's name, so it is in the email log, and the whole is one entry in the audit log ("Sent reminders before a deadline from the dashboard").
- Nobody is reminded twice in a short time by mistake. Anyone reminded about the course in the last 24 hours, by hand or by the automatic Due soon or Overdue emails, is left out, and the panel says how many. A reminder by hand also carries the day it was sent, so two presses at the same moment, or two administrators, add one reminder each person a day at most.
- Each person's own choice holds: where the site lets people turn Due soon emails off, anyone who has is left out and logged as not sent, and the panel says so.
- The site's daily email limit holds: past it, reminders wait in the queue until the next day, and the answer says so.
- A reminder that will not all have gone within the hour (a big one, or one behind many emails already waiting) answers "Reminder queued for …", with how many emails are waiting, any pause and its reason, and roughly when they will all have gone at the current pace and daily limit; the email log under Notifications shows how far sending has got (`notifications-and-email-log.md`, "How fast emails go"). Remind them, for people overdue, answers the same way.
- The people reminded are those the time line counts for that deadline: on the course, due that UK day and not past it, not finished, and not deactivated.
- Before scripts load, the buttons send a plain form to the dashboard, which shows the email to confirm in the page.

The automatic reminder before a deadline already exists: the Due soon email (`notifications-and-email-log.md`), on at first, sent a set number of days before each due date. A second automatic reminder would only repeat it, so no new automatic setting was added.

## Choosing

What is chosen is in the page's address: `item` for the right panel, `show` for the picture. So a choice survives a reload, can be sent to someone, and works before scripts load. Choosing changes nothing else: the page does not move, Back is not filled with choices, and the figures are not fetched again, since everything the panel can show came with the page. Choosing from the main pane opens the panel if it is folded away. On a phone, where the panel follows the page, a choice brings the thing chosen into view. A screen reader is told what is now showing.

## Who sees what

Each part needs a permission: deletion requests and failed emails need people management; overdue people and certificates expiring need people management or reports, and with reports alone People overdue is the list to read with the Learners report as its main button, without Remind, Email their group leads or a new due date; flagged attempts, the picture, every tile, groups and who is on track need reports (content managers also see courses and topics); reviews waiting need course review; help requests waiting need the right to answer them; site readiness, new versions and withdrawn add-ons need settings; recent changes follow the change history's rules. Someone who sees none of the figures is told so in a line, and still has Actions. Group managers keep their own group home.

## On a phone

One column: the picture, the tiles, the lists, then Actions, as the frame places a right panel after the page. Everything to press is at least 44 pixels. The panel's actions lie in the page, not fixed to the screen.

## Where the earlier parts are

| Earlier | Now |
| --- | --- |
| Actions (a warm panel at the top, each row opening a panel under the list) | The right panel: the list, and the thing chosen under it |
| Help requests waiting (beside the rows) | A row in Actions; its detail lists them |
| Getting the site ready (a ring and the next step) | A row in Actions; its detail lists every step |
| Key figures: active learners, courses under way, finished this month, exams passed, hours | The tiles of the same names |
| Key figure: courses completed in 30 days, by course | In the detail of Courses finished |
| Completions (bars by week, month or year) | In the detail of Courses finished; the last eight weeks are drawn on its tile |
| Who is learning (two weeks of squares) | The tile Active by day, now five weeks |
| Topics people get wrong | In the exam tile; its own tile for people with no figures |
| Courses, Who is on track, Groups furthest behind, Latest, Recent changes, add-on panels | Under the tiles, restyled |
| Tell Kanati (first on the page) | Under the tiles |
| A panel opening under its row, closed by Escape | The right panel shows it; another choice replaces it |
| A deadline's main button: the course's learners | Remind, for people who may manage people; the course's learners as a link |
| A help request: one click to its own page to reply | Read and replied to in the panel; its page one click away |
| The "Published" label on each course | Left out: every course listed is published |
| One main action in the top bar (Add person, Create a course or Run a report) | Unchanged |

## Who can and cannot

- Every member of staff can open the Dashboard and sees only the parts their permissions cover; a reporter cannot see the site's readiness or recent changes, a content manager cannot see the site's figures, and a reviewer sees no figures at all. Tests: AE9.
- Staff can open the Dashboard; a learner or a group manager cannot, as administration is closed to them. Tests: D1, Z9.
- Someone who can manage people can remind people from the Dashboard and set a new due date; a reporter can see who is due or overdue but is offered neither, and cannot remind anyone even by sending the form by hand. Tests: DR8, AE9.
- Someone who may answer a help request can reply to it from Actions; anyone else, such as a reporter, sees no help request there and cannot reply to one. Tests: DR3.
