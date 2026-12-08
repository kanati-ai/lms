# Profile fields

General functionality: nothing here is specific to one organisation.

Administrators add their own fields to every person's record, such as a membership number, job role, region or an expiry date, and can use them to decide who may take a course.

## Defining fields

- On the Profile fields page (Manage people). Fields are part of the configuration model: each change is previewed, recorded in the change history and can be undone.
- The page is a list of records, so it keeps its own way of saving rather than the settings form's Changes panel: adding or changing a field, moving it and retiring it each show the change to check, then Apply. It is drawn in the next-gen look's tiles and rows (`next-gen-look.md`): the list of fields in one group, and the field being added or changed above it as a group of rows, each setting's name and help on the left and its control on the right, with switches for Required, No two people may have the same value and Personal or sensitive.
- Each field has: a name; a type (text, number, date, yes/no, choice list with one answer, choice list with several); help text; for choice lists, the choices; for text, an optional format written as a pattern, where A is any letter, 9 any digit and anything else must appear as written (so `AA999999` means two letters then six digits); whether it is required; whether no two people may have the same value; who fills it in (administrators only; administrators, and the person can see it; or the person, from their own profile); and whether it is personal or sensitive.
- Personal or sensitive fields are encrypted when stored, never appear in reports, the People list's filters or columns, or the file for AI, and are not shown to group managers.
- Fields keep their order, changed with Move up and Move down. A field in use is retired rather than deleted: it disappears from forms and lists and its values are kept. A retired field can be brought back.
- At most 50 fields; names unique.

## Where values appear and change

- A person's page, Details: every field with its value (personal ones for administrators only), and Edit details. Each change is checked (type, format, choices, uniqueness), recorded in the audit log and shown in the person's record.
- Group managers see and change the non-personal fields of their group's people.
- The person's own profile: fields they fill in can be changed there; fields administrators fill in and the person may see are shown read-only; administrator-only fields are not shown.
- A person with an empty required field they fill in themselves is asked to complete it after signing in, before going elsewhere.
- People list: choose fields to show as columns, and filter by a field (is empty, is filled in, equals). The choice is kept in the page address.
- Imports: each field is a column that can be imported, checked like a single change. Exports of people include every field (personal ones included, as exports are for administrators).
- Reports: the learners and exam results reports have a column for each non-personal field and can be filtered by one; results by topic can compare by a choice list field. The file for AI describes each field column with its help text.
- A person's record (PDF, spreadsheet, file for AI) and "export everything" include their field values.

## Who can take a course

- A third choice beside Everyone and Chosen groups: People who meet a rule. A rule is one or more conditions, all of which must hold: a field is filled in, is empty, equals a value, is one of several values, is before or after a date or today (date fields); or the person is in a chosen group.
- People who meet the rule see the course in the catalogue and, if the course allows, can enrol themselves. Others do not see it; someone arriving by a direct link sees the course's message for people who do not meet the rule (a default is given; the course can change it).
- The course editor shows how many people meet the rule today and how many of them are already enrolled. Publishing needs at least one condition.
- People already enrolled keep their place if they stop meeting the rule.

## Who can and cannot

- Someone who can manage people can add, change, move and retire profile fields on the Profile fields page; a reviewer, content manager or reporter cannot open the page. Tests: D3.
- A person can fill in their own fields on their profile; they cannot save a field that administrators fill in. Tests: AA2.
- Administrators can see personal fields on a person's page and in exports of people; personal fields cannot appear in reports or their files. Tests: AA8.
- A group manager can see and change the non-personal fields of their group's people; they cannot see or change personal fields, which are not shown to them. Tests: LF30.
- People who meet a course's rule can see and enrol on that course; people who do not meet it cannot see it in the catalogue or enrol. Tests: AA9.
