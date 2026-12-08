# Feature definition: the People and Groups lists, bulk actions and welcome emails

People and Groups have since moved to the next-gen look's list pattern (`docs/features/next-gen-look.md`, "The list pages"); People's layout is described in `people-list.md`. What their actions do is unchanged and is described here; points 1 and 3 below are how the two screens were first laid out, and section "Groups on the list pattern" says how Groups now shows them.

## One layout for both screens

1. Title, then two buttons on the right: "Import from a spreadsheet" and "Add person" / "Add group". Add opens a panel in place, with a tick box to send the welcome email (people) or the group lead's welcome (groups); Review, then Apply.
2. Two tabs: the list ("People" / "Groups") and its settings ("People settings" / "Group settings").
   - People settings: user types (the permissions matrix, moved from its own tab) and the welcome email.
   - Group settings: the group rule (several groups or one), whether group leads manage their own group, and the group lead's welcome email.
   - Both are settings forms of the next-gen look: every setting is a row, the changes are listed in the Changes panel before they are saved, and one save that changes several parts records each in the change history, with one Undo for them all. They sit under People in the menu, not under Settings, so they have no list of Settings pages beside them.
3. The list: a search box and filters above a table; a tick box on each row and one to tick the page; a bar of bulk actions that appears when rows are ticked, with "Select all N matching" to act on every matching row across all pages; an actions menu on each row offering the same actions for that row; 25, 50 (default) or 100 rows per page, remembered on the device.

## People

4. Columns: name and email, user type, groups, welcome email (Not invited, Sending, Invited on a date, Signed in, Deactivated), last signed in.
5. Filters: welcome email (not invited, invited but not signed in, signed in), user type, group (or no group), and status (active, deactivated, everyone).
6. Bulk and row actions: send the welcome email; add to a group; change user type; deactivate or reactivate; export to a spreadsheet (CSV).
7. Deactivated people cannot sign in: their sessions end at once, no sign-in link is sent to them, and their records are kept. Nobody can deactivate themselves or the last administrator.

## Groups

8. Columns: name, Ref No, group lead (with their welcome status), people, added.
9. Filters: group lead (none yet, welcome not sent, signed in) and people (none yet).
10. Bulk and row actions: send the group lead's welcome; send the welcome email to the groups' people; export (CSV); delete empty groups.

## Groups on the list pattern

Tests: DB2 to DB4 in the test plan.

- The top bar has Import and Add group, the page's one main button. Add group and Edit open the same forms above the list as before.
- A strip above the list shows where every group's lead stands: Lead signed in, Welcome sent (not signed in yet), Welcome not sent, and No lead yet. Each group is in one part, and the strip counts what the search and the People filter leave. Pressing a part lists only those groups (the address's `lead`), and pressing it again lists them all. The Filters button keeps the People filter and the group lead filter, which offers the strip's parts and "Welcome never sent" as before.
- The headings Name, Ref No, Group lead, People and Added sort the list, in the address (`sort`), across every page. A group with no Ref No or no lead goes last whichever way.
- Choosing a group shows it in the right panel: its description, Ref No, lead and their welcome, people and when it was added, with Open full page and Edit at the foot, and its actions. A group that has no lead is not offered the lead's welcome; a group with people is not offered the members' welcome when it has none, nor Delete empty groups when it has some.
- Ticking several groups turns the panel into the actions for all of them, with "Select all N matching". Each action is checked in the panel before it happens, and what happened is said above the list, with Undo for deleting empty groups. The row menu and the bar above the list are gone.
- On a phone each row is the group's name over its lead and how many people it has, with the lead's welcome at the right; the group comes up as a sheet.

## Emails

11. The welcome email and the group lead's welcome are templates in the configuration model: a subject and a body with placeholders ({name}, {site}, {group}, {signInLink}), validated, listed in the Changes panel before saving, with the email as it reads with sample details under its text as it is typed, undoable. {signInLink} is the site's sign-in page; the email never contains a sign-in token, so it does not expire.
12. Sending: a check first, saying how many will receive it and how many are skipped (already sent it, deactivated, or a group with no lead), with "send again" for those already sent it. Emails go out in batches through a queue, retried if the provider refuses for a while; sending carries on if the administrator leaves the page; a progress count shows while they stay. Every email sent is recorded and appears in the Audit log.

## Rules that still apply

13. Every change (user type, group, deactivation, deleted groups, email templates) is previewed, applied together, recorded in the change history as one entry per Apply with undo, and audited. Emails, once sent, are not undone.
14. Least privilege: nobody can change, deactivate or give a user type with rights beyond their own. "Manage people" for people actions and the welcome email; "Manage groups" for group actions, the group rule and the group lead's welcome; both for adding people to groups.
15. WCAG 2.2 AA in light and dark; works on phones.

## Out of scope for this piece

Removing (deleting) accounts, which comes with the data-protection tools; editing a person's name or email; view as learner; enrolment.

## Decisions

- Welcome emails go through a queue table (`email_sends`). The Node.js server sends what is due every 20 seconds; on Cloudflare the site's timer does it every 15 minutes; and while an administrator watches the progress count, each check sends the next few. Failed tries wait 1 minute, 5 minutes, 30 minutes, 2 hours, then 6 hours, up to 10 tries.
- Deactivation uses the sign-in library's own "banned" flag, so a deactivated person cannot start a session; their sessions are deleted when they are deactivated.
- "Last signed in" is recorded when a session starts (`person_activity`), so it survives the session ending.
- User types moved from their own tab to People settings; the old address redirects there.

## Who can and cannot

- Someone with **Manage people and user types** can use People, its bulk actions and the welcome email, and someone with **Manage groups** can use Groups and its actions; a user type without the right permission cannot open either list, even by its address. Tests: D3, P6.
- Someone who can manage people can change user types and deactivate people only within their own rights; they cannot deactivate themselves or the last active administrator. Tests: S11.
- A deactivated person's records can be kept and they can be reactivated; while deactivated they cannot sign in, and no sign-in link is sent to them. Tests: S7.
- Someone who can manage groups can send a group's people the welcome email from Groups only if they can also manage people; without that permission they cannot, as the server refuses it. Tests: LF32.
- A demo administrator can use both lists on a demonstration site; they cannot download either list as a file. Tests: BG3.
