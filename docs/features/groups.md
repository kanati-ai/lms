# Feature definition: groups

## Purpose

A group is a customer organisation, such as a client company. Administrators keep the list of groups; later, people are put into them (a person can be in a group but does not have to be), and groups decide who sees which courses and who manages whom.

## What it must do

1. A Groups page listing every group: name, Ref No, group lead, description, number of people (zero until people can be put in groups), and when it was added. A search box filters the list by name. (The list is now on the next-gen look's list pattern: the description shows in the panel beside the list once a group is chosen; see `people-and-groups-lists.md`, "Groups on the list pattern".)
2. Add a group with a name (required, at most 80 characters, unique ignoring capitals), an optional Ref No (free text, at most 50 characters, for now), an optional description (at most 300 characters) and an optional group lead.
3. The group lead is the person who owns or leads the group, for example the nominated administrator of a client company. They are chosen by email address and must already have an account; their name shows in the list.
4. Change any of a group's details, including its lead.
5. Delete a group. Deleting is refused while anyone is in it (this applies once membership exists).
6. Every add, edit and delete is previewed first ("Check this change before applying it"), applied only on Apply, listed in the change history with undo, offered an Undo straight after applying, and recorded in the Audit log.
7. Only people whose user type includes "Manage groups" can see or change groups; the server checks every request.
8. Works for thousands of groups: the list is paged (50 at a time) and searchable.
9. Works on phones and meets WCAG 2.2 AA in light and dark.

## Out of scope for this piece

Putting people into groups; the group lead's own access (a user type that lets them see the learners in their group and their learning records), which needs group membership and learning records first; groups filled by rules; a sub-admin limited to one group; which courses a group sees, and importing groups from a spreadsheet (all next stage).

## Decisions

- Groups are kept in their own table, not in the settings row, because an organisation may have thousands of them. Each change still goes through the configuration route: validated, recorded in the same change history (before and after) with undo, and audited. See decision 3.

## How a group's page is laid out

A group's page is a detail page of the next-gen look (`next-gen-look.md`, "Detail pages"; tests in section DE). The top bar carries the group's name, how many people are in it and its Ref No, with Edit group details as the one main button. The summary gives the description, the group lead, the Ref No, how people join and whether someone may be in more than one group. Tiles show the people, split by user type with a key in words, and the managers. How people join, Who manages this group, Add people to this group and the people in it follow as sections. Remove is checked before it happens, as before.

## Who can and cannot

- Someone whose user type includes **Manage groups** can see the Groups list and add, change, delete and undo groups; anyone without it cannot open Groups, make a change or undo one, even by sending the request directly. Tests: P6.
- Someone who can manage groups can delete a group with nobody in it; a group cannot be deleted while anyone is in it. Tests: Q6.
- A group manager can see their own group's people in **Your group**; they cannot open administration, so they cannot change any group's details. Tests: Z9.
- A learner can belong to groups; a learner cannot open the Groups pages or a group's area. Tests: D1, Z9.
