# Feature definition: putting people into groups

## Purpose

People are put into the group (customer organisation) they belong to, so that later the group's lead can see their learning and courses can be offered by group.

## What it must do

1. A person can be in any number of groups, or none. A group rule on the Groups page lets administrators choose instead "one group only".
   - Under "one group only", adding someone to a group takes them out of any other, and the preview says so.
   - Switching from several groups to one group only lists everyone currently in more than one group, each with the group they joined first suggested as the one to keep; the administrator can choose another. One save takes them out of their other groups and switches the rule; one Undo restores both. Group settings is a settings form of the next-gen look: the switch is listed in the Changes panel, and saving it while anyone is in several groups is refused with the list of those people, each a row with their groups to choose from; the Changes panel then says, for each, which group they stay in.
   - The rule is part of the configuration model and changing it needs "Manage groups".
2. Each group has its own page, opened from its name on the Groups list: its details (Ref No, group lead, description), the people in it with their user type, and "Edit group details".
3. Add people from the group page: find them by a whole word of their name, their email address or its domain, tick one or more, Review, Apply. Someone already in other groups is shown with those groups' names; adding them keeps those.
4. Remove a person from the group (they keep their account).
5. Every add and remove is previewed first, applied only on Apply, recorded in the change history (one entry per Apply, however many people) with undo, offered an Undo straight after applying, and recorded in the Audit log.
6. The People page shows each person's groups, and lets someone who can manage groups add one person to a group, with the same preview and undo. Removing is done from the group's page.
7. The Groups list shows how many people each group has. A group with people in it cannot be deleted (and undoing a group's creation is refused while it has people).
8. Only user types with "Manage groups" can change membership; the server checks every request.
9. Works on phones and meets WCAG 2.2 AA in light and dark.

## Out of scope for this piece

Groups filled by rules, spreadsheet import, the group lead's own view of their group, and courses by group (all later).

## Decisions

- Membership is a table with one row per person and group (`group_members`). Changes go through one server function and are recorded in the change history under the key `membership`, listing each person and group affected before and after, so one Apply is undone as one.

## Who can and cannot

- Someone whose user type includes **Manage groups** can add people to a group, remove them and undo either; anyone without it cannot change membership or undo a membership change, even by sending the request directly. Tests: Q7.
- Someone who can manage groups can remove a person from a group; a group cannot be deleted while people are in it. Tests: Q6.
- A group manager can add new people to their own group as learners; they cannot add someone who already has an account, and cannot open the group pages in administration. Tests: Z5, Z9.
