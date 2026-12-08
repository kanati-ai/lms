# Group managers

A group manager looks after the people in one or more groups, for example the nominated administrator of a client company. They see and manage only those people.

## Who manages a group

- People added as managers on the group's page, by the email address of someone with an account. Adding someone whose user type is Learner gives them the built-in user type Group manager; removing them from their last group returns them to Learner. Staff user types are left as they are.
- The group's lead, while the setting "Group leads manage their own group" is on (the default). It is a switch in Group settings, with the other group settings, and is listed in the Changes panel before it is saved, recorded and undone like any setting.
- Adding and removing managers is recorded in the audit log. Removing a manager ends their access at once; their own learning is untouched.
- An administrator who is also a group lead keeps full access.

## The group manager's area

- "Your group" in the menu, with People, Courses and progress, and Reports. Someone who manages several groups chooses the group first.
- A note at the top: "You look after {group}. You see and manage only its people. People you add join {group} as learners."
- People: the top bar names the group, with its Ref No and how many people are in it. Figures (people, not signed in yet, courses in progress, overdue, completed this year, average exam score) in one strip split by fine lines, in two full rows of three on a phone, then the group's people as a list on the list pattern (`next-gen-look.md`, "The list pages"): search, and columns for name, email, courses, overdue, last signed in and welcome email status, which sort by name, courses and last signed in. With nobody chosen the list has the whole width; choosing a person brings in the panel beside the list: what is overdue, their last sign-in, their welcome email and each of their courses with what is late, with Open full page and their actions (send the welcome email, send a sign-in link, remove them from the group, done at once with Undo beside the message that says so; Undo puts them back, and works only for the manager's own change just made). Ticking several people turns the panel into actions for all of them: enrol them on a course, send the welcome email, send a sign-in link. On a phone each row is two lines and the person comes up as a sheet.
- Add person: the page's one main button, in the top bar. Name and email; they join the group as a learner. Someone who already has an account cannot be added this way (that would show the manager someone outside their group); an administrator adds them. The refusal is shown in the box, so it can be put right there.
- Add several people: paste or upload rows of names and email addresses, check, then add. The same rule applies to existing accounts, which are listed as problems.
- Enrol on a course, above the list: the people ticked in the list, or everyone in the group, on a published course that is not archived. Each person is enrolled only if the course is open to them (its "who can see it" setting: chosen groups, everyone, or people who meet its rule); the message names anyone it is not open to.
- A person's page: the same four tabs as for administrators. Actions: enrol on a course (only the courses open to that person are offered), change a due date, give another exam attempt, edit the profile fields that are not personal (except those a rule tests, below), send a sign-in link, add a note, download the record (PDF, spreadsheet, file for AI).
- Courses and progress: the overview report, limited to the group.
- Reports: learners, exam results and results by topic, limited to the group, on screen, as a spreadsheet and as a file for AI.

## What a group manager cannot do

- See anyone outside their groups, in any list, page, report, search or download. Pages for anyone else are refused.
- Change user types, deactivate or delete accounts, edit names or email addresses, reset progress, change exam results, move people between groups, change the group's details, build or review courses, change settings or see the audit log.
- Data protection requests (export everything, delete) stay with administrators.
- Act on themselves. A manager who is in their own group cannot enrol themselves, change their own due dates, give themselves exam attempts, mark their own attempts or edit their own profile fields from the group pages. Their own page offers none of these, the server refuses them with "You cannot change your own courses, exam attempts or details from your group's pages. Ask an administrator.", and enrolling everyone in the group leaves them out and says so. Someone whose user type can manage people in administration keeps those powers on the group pages, since they could do the same there.
- Change a profile field that a rule tests. A field is protected while any of these tests it: a group's membership rule, or a course's "People who meet a rule" setting in its published version or its draft (templates do not count). On a person's page such a field is shown with its value and the note "Used by a course or group rule; only an administrator can change it." instead of a box to edit, and the server refuses a change to it with the same words; the person's other fields still save. This follows the rules automatically: there is no setting, and a field can be edited again once no rule tests it. Administrators edit every field as before, on either page.

Everything a group manager does is in the audit log with their name. Notes are seen by administrators and the managers of the person's groups; the notes heading says so.

## Not in this stage

Group managers sending announcements or messages (phase 2), and setting the group's own due dates or required courses (later).

## How the group manager's pages are laid out

The group's people are a list on the list pattern (`next-gen-look.md`, "The list pages"). A person, an attempt, Add several people, Courses and progress, the reports and Exam integrity are detail pages (`next-gen-look.md`, "Detail pages"): the top bar names the page with the group beside it and holds the page's own buttons (on a person, Send a sign-in link and Enrol on a course; on Courses and progress and the reports, Export to spreadsheet and Download for AI). The figures are tiles and the rest is sections of rows.

## Who can and cannot

- A group manager can see and act on the people in the groups they manage, in lists, pages, reports and downloads; they cannot see or open anyone outside those groups, another group's area or any administration page, and a learner cannot open a group's area at all. Tests: Z4, Z6, Z8, Z9.
- A group manager can add new people to their group as learners; they cannot add someone who already has an account, since that would show them someone outside their group. Tests: Z5.
- A group manager can enrol people in their group on published courses open to them; they cannot enrol anyone on an archived course or on a course not open to that person. Tests: CB3, CB5.
- A group manager can give attempts, due dates and courses to other people in their group; they cannot do any of these for themselves or edit their own profile fields from the group pages, while someone who can manage people in administration keeps those powers. Tests: CB1, CB2, CB4, CB6.
- A group manager can edit the profile fields no rule tests; they cannot change a field that a group's membership rule or a course's rule tests, while an administrator can. Tests: CB8, CB9, CB10, CB11.
