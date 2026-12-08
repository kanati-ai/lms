# Feature definition: user types and the permissions matrix

## Purpose

Administrators decide who may do what. Five built-in user types cover the usual jobs; an administrator can add their own, choose exactly which permissions each has in a matrix, and give them to people. Every change is previewed, applied through the configuration model, listed in History with undo, and recorded in the Audit log.

## What it must do

1. A User types page under People (tabs: People, User types) showing a matrix: permissions down the side, user types across the top, with the number of people holding each.
2. Permissions in the matrix: change settings and branding; manage people and user types; manage groups; build and edit courses; review draft courses; see reports; see the audit log.
3. Built-in user types (Administrator, Content manager, Reviewer, Reporter, Group manager, Learner) are shown locked and cannot be changed or deleted.
4. Create a user type with a name (unique, including against the built-in names) and a short description. It starts with no permissions.
5. Tick or untick boxes for a custom user type. People settings is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"; Tests DC9): each changed box carries a dot, the bar at the bottom counts the changes, the page says how many people they reach, and the Changes panel lists each one in words ("Reporter plus: See reports: Off becomes On") with Put back, then Save. Nothing changes until Save; Discard puts the boxes back. After saving, Undo reverses it. The permissions stay a grid of tick boxes rather than rows, so each box stays under its type.
6. Rename, re-describe or delete a custom user type. These are a list with their own buttons and save straight away, as adding one does; deleting is done at once, with Undo in the message that says so (it puts the user type back), and is refused while anyone holds it.
7. On People, give a person any user type. A preview shows the change and what they gain or lose before it applies; the change is listed in History and can be undone there or straight after applying.
8. The admin menu, admin pages and every admin action follow the person's user type, built-in or custom.
9. Least privilege, enforced on the server: nobody can create, change, delete, give or take away a user type whose permissions go beyond their own. The last administrator cannot be removed.
10. History shows user type changes in words (for example "Membership officer: gains See reports"), and person changes as "Jane Doe: Learner → Reporter".
11. Works on phones (the matrix scrolls sideways inside its box, the page does not) and meets WCAG 2.2 AA in light and dark.

## Out of scope for this piece

Group managers, who see only their own groups, are their own feature (`group-managers.md`). Giving a user type to several people in one action, the "view as learner" permission (it arrives with that feature), and inviting people by email (next stage).

## Decisions

- User types are a section of the configuration model (`userTypes`), so they get the same validation, preview, history, undo and audit as other settings. A person's user type is stored on their account; changes to it are recorded in the same change history.
- A person whose stored user type no longer exists is treated as a learner, with no administration rights.
- Undoing the creation of a user type deletes it, so the same "nobody holds it" rule applies.

## Who can and cannot

- Someone whose user type includes **Manage people and user types** can open the User types matrix, add, rename and delete custom user types and give a user type to a person; a learner, reviewer, content manager or reporter cannot open the People pages, and the server refuses them. Tests: D1, D3, O8.
- Someone who can manage people can create, change or give only user types whose permissions are within their own; they cannot widen a type beyond their own rights, make anyone an Administrator, or edit, delete or sign out someone whose type holds rights they do not have. Tests: O3, O8, BE5.
- An administrator can delete a custom user type nobody holds; a type someone holds cannot be deleted. Tests: O6.
- An administrator can change anyone's user type; the last Administrator cannot be changed to another type or removed. Tests: O9, F4.
- The Demo administrator type can be given on a demonstration site; it cannot be given, by hand or by import, on any other site. Tests: BG2.
