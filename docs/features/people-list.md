# The People list

It is the reference page of the list pattern (`next-gen-look.md`, "The list pattern"). The actions themselves (welcome emails, groups, user types, deactivating, export) are defined in `people-and-groups-lists.md`.

People is where an administrator sees everyone on the site, finds someone, and acts on one person or many. It needs the permission to manage people.

## What is on the page

- **The top bar**: the page's name, how many people there are and how many are active, and one main button, **Add people**. It opens the two ways of adding people: **Add person** (one person, with their user type, an optional group and the welcome email, checked before they are added) and **Import from a spreadsheet**. On a phone the same button is in a bar at the foot of the screen, above the menu bar.
- **The strip**: how many people the list holds, a slim bar in status colours showing where they stand, and under it each count as a chip.
  - **Up to date** (green): none of the rest.
  - **Not started** (grey): has courses and has opened none of them.
  - **Behind** (amber): a course they are on is past its due date. This is the dashboard's "overdue".
  - **Not signed in yet** (light grey): has never signed in.
  - **Deactivated**: only while the list shows everyone, deactivated people included.

  Each person is counted once, as the first of these that fits, in the order deactivated, behind, not signed in yet, not started, up to date. Pressing a chip shows only those people; pressing it again shows everyone. The chips say every count in words, so the colours are never the only sign. The strip counts the people the search and the other filters leave. It is not shown while the list holds deactivated people only.
- **The tools row**: search by name or email (whole words of a name, a whole email address, or a domain such as `example.com`: names and addresses are stored encrypted); **Show** (All, Active, Deactivated; Active to begin with); **Filters** (welcome email, user type, group, a profile field that is in use and not personal, and which profile fields to show as columns), which says how many are in use; and the tabs **People** and **People settings**.
- **The list**: a tick box, the person's initials and name, then Groups, User type, Courses (how many finished of how many they are on, drawn and printed), Status (where they stand, in the strip's words), Welcome email and Last signed in, then any profile fields chosen as columns. Name, User type, Courses, Status and Last signed in sort; pressing the heading again turns the order round. Status puts people who are behind first. Groups and Welcome email are left out where there is less room. Under the list are its pages and the rows-per-page choice, remembered on the device.
- **Nothing matches**: "Nobody matches." with **Clear the filters**.

## Choosing a person

With nobody chosen there is no right panel: the list has the whole width. Choosing a row (a click on it, its name, or its tick box alone) brings the panel in with that person, without leaving the list:

- their name and email address;
- their status, user type, groups, when they last signed in and where their welcome email stands;
- their courses, each with how far they are, when it is due, and in red how many days late it is;
- their actions: Send welcome email, Add to group, Change user type, Deactivate or Reactivate, Export;
- at the foot, **Open full page** (the person's own page, `person-page.md`) and one more button for what is most worth doing: **Send welcome** for someone who has not signed in, **Reactivate** for someone deactivated, otherwise **Email**, which starts a message in the administrator's own mail program.

## Choosing several

Ticking two or more rows turns the panel into the actions for all of them: how many are selected, **Select all N matching** for every page of the list, **Clear selection**, and Send welcome email, Add to group, Change user type, Deactivate, Reactivate and Export. An action that needs a choice (which group, which user type) asks for it in the panel.

Every action except Export is checked first, in the panel: what will happen and to whom, who will be skipped and why, then Apply (or Send) and Cancel. Nothing changes until then. What happened is said above the list; group and user type changes, deactivating and reactivating can be undone from there and from the change history. The welcome email is sent in the background with its progress shown, and is never sent twice to the same person unless the check's "send again" box is ticked.

Folding the panel away leaves the number selected on its button, and a small bar at the foot of the list with the number, **Actions** and **Clear**.

## Tablets and phones

On a tablet, choosing a person slides the panel over the list; ticked rows leave the bar with Actions. On a phone each row is two lines (the name, then the person's group or user type and their courses, with their status at the right), at least 56 pixels tall, and a press anywhere on it chooses the person; each tick box has a 44 pixel area to press. A chosen person comes up as a sheet from the bottom; closing the sheet lets go of them. **Add people** sits in a bar at the foot of the screen, above the menu bar; while rows are ticked, the bar with Actions takes its place.

## What it does not do

It does not send a reminder to someone who is behind: overdue reminders are sent by the site itself (`notifications-and-email-log.md`). It does not enrol people on a course; that is done from the course, the group or the person's own page.

## Who can and cannot

- Someone whose user type includes **Manage people and user types** can open People and act on one person or many; a learner, reviewer, content manager or reporter cannot open the page, and a group manager cannot reach it from **Your group**. Tests: D1, D3, Z9.
- Someone who can manage people can change user types and deactivate people only within their own rights; they cannot give a type beyond their own, deactivate someone whose type holds rights they lack, deactivate themselves, or take away the last active administrator. Tests: S11.
- Someone who can manage people can use **Add to group** from People only if their user type also includes **Manage groups**; without it they cannot, as the server refuses the change. Tests: LF31.
- A demo administrator can open People and add or change learners; they cannot give or change any other user type, and cannot download the list of people. Tests: BG5, BG3.
