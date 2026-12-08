# Feature definition: importing people and groups from a spreadsheet

## Purpose

Administrators load many people or many groups at once (for example 1,000 client companies) from a spreadsheet, with every row checked before anything is saved.

## What it must do

1. One import screen, reached by an "Import from a spreadsheet" button on both the People and Groups pages, with three choices: people; people allocated into groups; or groups. Each has its own downloadable Excel template. The choice starts on people from the People page and on groups from the Groups page.
2. Accepts Excel (.xlsx) or CSV files, or rows pasted from a spreadsheet. Up to 5,000 rows.
3. Columns are matched to fields from their headings (for example "Company" to group name, "Membership No" to Ref No); the administrator can change any match or choose "Don't import".
4. People fields: name and email (required), user type (optional); for people allocated into groups, also group name and group Ref No. People are matched by email address: a new address adds a person, an existing one updates their name, user type and groups. Nobody is deleted. A group named in the file is created if it doesn't exist. Group membership follows the group rule (several groups, or one group only, where joining a group leaves the others).
5. Groups fields: name (required), Ref No, description, group lead's email (optional). Groups are matched by Ref No, then by name: a match is updated, otherwise a group is added. A blank cell leaves that detail unchanged.
6. Before applying, every row is checked and shown: new, updated, unchanged, or a problem, with the problem in words on that row. Totals are shown, with a filter. Rows with problems are skipped; the rest can be applied.
7. Apply saves everything together; one entry in the change history and the Audit log. One Undo reverses the whole import, refused if anything it changed has been changed since or anyone it added has signed in.
8. The same rules as single changes: names and lengths, unique group names and Ref Nos, the group lead must have an account, least privilege for user types (nobody can give a type beyond their own rights, and administrators' user types are not changed by import), and the right permissions ("Manage people" for people, "Manage groups" for groups, and both for people allocated into groups).
9. Works on phones and meets WCAG 2.2 AA in light and dark.

## Out of scope for this piece

Welcome emails to imported people (with invitations, next stage), AI matching of columns (with the AI assistant), and sync with other systems (phase 2).

## Decisions

- Files are read in the administrator's browser, which sends the rows (not the file) to the server, so the server never parses uploaded spreadsheets and the same code works on every host. The server checks every row again on Apply. Libraries: read-excel-file and write-excel-file (MIT), Papa Parse (MIT), pinned to exact versions.

## How the import pages are laid out

Importing people or groups, and a bank's questions, are detail pages of the next-gen look (`next-gen-look.md`, "Detail pages"): the top bar names the import, the steps are marked in order under the trail, and each step is a section with its own buttons, as each acts on what is in the page. The counts of a checked file of people or groups are tiles in a list named Totals. The page has the shared trail only.

## Who can and cannot

- Someone with **Manage people and user types** can import people, someone with **Manage groups** can import groups, and both are needed for people allocated into groups; anyone without the right permission cannot open the import page or apply an import. Tests: R9, R4.
- An import can give only user types within the importer's own rights; it cannot give a type beyond them or rename someone whose type holds rights the importer lacks. Tests: R4, BE5.
- A demo administrator can import learners on a demonstration site; they cannot import anyone with the Administrator type. Tests: BG5.
