# Claude connected to your site: the admin assistant and course design

Decision: the administrator uses their own Claude app, connected to their site; there is no built-in panel, and this connection needs no Anthropic key. The key on the AI page is separate: it is kept for AI features built into the site's pages, and no feature uses it yet (`docs/features/admin-completion.md`, section 9).

## 1. What it is

An administrator (or anyone with administration rights) asks their Claude, in plain English, to look things up or make changes on their site: "who in the Leeds group is overdue on fire safety?", "enrol the new starters on Data Protection, due end of March", "switch off the weekly admin summary". Claude reads what it needs, prepares the change, and the person approves it on the site's own "Check before saving" screen. Nothing changes until they do, and every change can be undone from Change history.

## 1a. One connection, following each person's role

- The connection (an MCP server, the open standard for connecting AI assistants) is part of the LMS code, so every installed site has it. Each person connects their own Claude app to it; there is no shared key.
- What Claude can do through it is exactly what that person's role allows on the site. Roles combine: an administrator who also designs courses gets both sets of abilities in one connection.
- Levels, in order of building:
  1. Administrators: the admin assistant (sections 3 and 4).
  2. Course designers (people who can build and edit courses): Claude works on a course through the course builder's hand-over (`docs/features/course-builder-claude.md`): it collects the jobs the designer lines up, reads the course and its sources, and sends back drafts of the brief, outline, pages, questions, card wording and icon for the designer to keep or discard. Nothing reaches learners until the course has been through the site's review cycle and a person publishes it. Claude draws the icon and cover to the rules from get_icon_rules (`docs/features/learner-design.md`); set_course_icon sends them, and saves nothing while the site's checks find a problem. These tools are offered only to people who can build courses.
  3. Learners, later: their own progress, explanations of course material and revision help; never during an exam. Not every learner has Claude, so a panel built into the site may suit them better; decided when this level is reached.

## 2. Connecting, once

- In Administration, a new page, "Connect Claude", shows the site's connection address and two plain steps for adding it to the Claude app (as a custom connector), with the person's permission level.
- The page is laid out for someone sent there from another page (the course builder, say) who needs to connect now. Beside its heading it says whether the person looking at it is Connected or Not connected: their own connection, not anyone else's. Its main action is "Add to Claude", which opens the person's Claude app in a new tab at its own "Add custom connector" box with the site's name and connection address already filled in, so they press Add and sign in with their email. A line under it says that once added it works wherever the person uses Claude with that account: the web, the desktop app, Cowork, the phone apps, and Claude Code signed in with their Claude account (Claude Code's connector documentation, https://code.claude.com/docs/en/mcp, and Claude's help article below, both checked 1 December 2026). "Or add it by hand" folds out four numbered steps for the desktop app or a link that does not open: open Customize, then Connectors (an owner adds it first under Organization settings, Connectors on Team and Enterprise plans); press + Add, then Add custom connector; give it a name and paste the address, which has a Copy button that says "Copied"; sign in with your email and approve. It links to Claude's own help article, https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp, in a new tab. A second, smaller link opens the same box in Claude's organisation settings, for an owner of a Team or Enterprise plan adding it for everyone. While the person is not connected the page says "Waiting for your Claude app to connect" and asks for its own details every 5 seconds, for up to 10 minutes and only while the page is in view; when the connection arrives it says Connected, and the indicator and the list of connections follow, without a reload (Check again starts another 10 minutes). The waiting dot fades in and out, and stays still for anyone who asks for less motion. While connections are switched off for the site the steps are not shown: the page says so first, with the switch under it for administrators, or that an administrator can switch them on.
- The links that open Claude's box use the format Claude's documentation for connector builders gives (https://claude.com/docs/connectors/building/directory-vs-custom.md, checked 1 December 2026): `https://claude.ai/customize/connectors?modal=add-custom-connector` for the person, and `https://claude.ai/admin-settings/connectors?modal=add-custom-connector` for an organisation's owner, each followed by `connectorName` and `connectorUrl`, URL-encoded. They are built on the server from the site's name and public address and hold nothing secret; the format is kept in one place (`app/config/claude-link.ts`) with its source and date. Tests: DO1 to DO6.
- Adding it opens the site's sign-in: the person signs in with the usual emailed link and approves "Allow Claude to act for you on Amazing Academy". From then on Claude can only see and do what that person could do on the site themselves.
- The two screens share one look, so the person can see the connection is one process: step 1, confirm it's you (the sign-in page, shown only to someone not signed in), and step 2, decide (the approval). Each has the site's logo and name, a two-step bar, "Claude → the site", and a box saying what is happening (step 1) or how the person stays in control (step 2). A page Claude itself shows before these ("Continue connection") is Claude's and outside the site. Where the person's user type has the second sign-in check, its code page comes between the two, under the same step 1 bar and saying that Claude's connection is waiting for the code; the right code goes straight on to step 2. Someone signed in who may not connect (a learner, say, or anyone while connections are off) is shown a page in the same look saying why and what to do next, with a way back to the site, and Claude is given nothing; the reason names the user types that may connect as the site names them, and an administrator who finds connections switched off is offered Connect Claude itself. The check-your-email page and the backup codes keep step 1 and say the connection is waiting. A connection that cannot start (an app the site doesn't know, or an answer sent elsewhere) ends on the site's own "Claude couldn't start connecting" page, never the sign-in library's. Back to the approval page after answering shows how the request was answered ("You've already allowed Claude" or "You refused this connection") with nothing to press, and a request answered either way cannot be allowed afterwards.
- The page lists each connected Claude (whose, when connected, last used) with a "Disconnect" button, which asks first in the site's own box and names the app, whose connection it is and when it was made; administrators can disconnect anyone's. For administrators the site-wide switch, "Claude connections for this site", is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"): switched, it is listed in the Changes panel before it is saved, and a saved change can be undone. Other staff see the page without it. "Last used" is noted by the connection itself on each use (the first use at once, then at most once a minute) and says "not used yet" until Claude has used it. Connections expire after a set time unused (90 days by default) and end whenever the person's access ends or changes: when they are signed out everywhere (or sign out of all their other devices), deactivated or deleted, or their email address or user type changes, however it is changed (People, bulk changes, imports, group managers, Claude's prepared changes, and undoing any of these). Ending a connection removes its approval and every token it holds, so Claude must be connected and approved again; a request with an access token handed out earlier is refused at once, because the connection only accepts requests while the approval exists and the person is still active and allowed to connect. Allowing a connection is recorded in the audit log ("Connected Claude", showing the app and where it went back to), a refused request ("Refused a Claude connection", showing the app and where it would have gone back to) and every ended connection ("Ended a Claude connection", showing the app and the reason in words), all also on the person's page. Allowing one also sends the person a security notice by email naming the app and where it went back to. The approval page shows where approving returns to, and approval can only return to Claude's own addresses or the person's own computer. Apps register only while connections are switched on, and an app that registered more than a day ago and that nobody approved is removed when the next one registers.
- The guided install offers it as an optional last step.

## 3. What Claude can do

Looking up (no approval needed, as it changes nothing):
- People, groups, courses and enrolments, with progress, due dates and certificates.
- Every report, in the same form as the report's spreadsheet.
- Settings, emails' wording and timing, and Change history.

Preparing changes (approved on the site):
- Enrolling people or groups on published courses, with a due date.
- Adding a person; changing a person's name or email; deactivating, reactivating or changing the user type of people.
- Creating and editing groups (name, reference, description and group lead), and putting people into groups or taking them out. Group rules stay on the Groups pages.
- Changing settings: the site, branding, welcome page, emails and their timing, the daily email limit, package checks, labels, help and the chosen skin (section 6 lists what stays on the site's own pages).

A course designer lines up jobs for Claude while building a course and hands them over; Claude collects them, reads the course and its source documents, and sends back drafts (the brief, the outline, pages, questions, card wording, the icon) that the designer keeps or discards in the builder. It is defined in `docs/features/course-builder-claude.md`.

Saved straight away: asked for a course icon outside a hand-over, Claude saves the checked icon (and cover) onto a draft course itself, through the editor's own save, with its own entry in Change history and Undo. A course in review is refused, and an icon with a problem is not saved.

Not in the first version: publishing or sending a course for review, removing enrolments, changing a course's brief, outline, pages, questions or wording without the person keeping a draft, deleting people or data, anything about payments or the site's hosting.

## 4. Approving a change

- Claude describes the change in the chat and gives a link: "Check and save on Amazing Academy".
- The link opens the site's usual "Check before saving" page, which shows exactly what will change (before and after, and how many people it affects), marked "Prepared by Claude for Jo Smith". For a settings change it lists every changed value in full, now and after saving: each value inside a group on its own row, each list shown whole, and long text such as an email's wording complete, never shortened. The page works this out again from the settings as they are when it opens.
- If anyone has changed that settings section since Claude prepared the change, the page says so and offers no Save: the person asks Claude to prepare it again. Saving checks the same thing once more, so a change saved a moment earlier by someone else is never overwritten.
- Save applies it; Cancel discards it. A prepared change expires after a day unsaved.
- The saved change appears in Change history and the audit log as "Jo Smith, prepared by Claude", with Undo.
- Claude is told the outcome when it next asks.

## 5. Safety

- Claude acts only as the signed-in person, within their permissions; the site checks every request as it does for the person.
- Claude never writes to the database: every change goes through the same checks and history as a person's change.
- Learners' personal details shown to Claude are only those the person could see; the AI policy page explains what is shared with Anthropic and the organisation's choices.
- The site works fully without it. Connections are off on a new site until an administrator switches them on (Connect Claude, Site-wide), and an administrator can switch them off again for the whole site.

## 6. Decided for the first version

- Looking things up needs no approval (it changes nothing); the person can see everything Claude looked up in the conversation.
- Group leads cannot connect yet; administrators, course designers and reviewers can (anyone whose role includes administration, building courses or reviewing them). A reviewer's Claude reads only the reviews they turn it on for and drafts only their own comments.
- Connections end after 90 days unused, when disconnected, and when the person's access ends or changes (signed out everywhere, deactivated, deleted, a new email address or user type); an administrator can disconnect anyone's.
- First version's prepared changes: enrolling people or groups on a course with a due date, and changing a settings section; people and groups were (below).
- Settings Claude can prepare changes to: the site, branding, the welcome page, emails' look, certificates, the welcome email, the group lead's welcome email, group managers, the emails the site sends, the daily email limit, package checks, labels, help, and which skin is used. Each needs the permission its own page needs: the welcome email needs People, the group lead's welcome email and group managers need Groups, the rest need Settings. Files uploaded on a page (the logo, the sign-in picture, the browser tab icon, the signature) and skins added to the site are changed only on their pages.
- Kept on the site's own pages, never prepared by Claude:
  - Sign-in and sessions: they decide who needs the second sign-in check, how long people stay signed in and who can sign themselves up, so a mistaken or misled change would weaken how the site is protected.
  - Data retention: a shorter period deletes records for good at the next clean-up, and undo cannot bring them back.
  - AI: switching it on, or changing its model, decides what the site sends to an outside AI service, which is the organisation's own choice.
  - The demonstration site switch (it replaces courses, groups and learners every night), group rules (the Groups page first sorts out anyone in more than one group), and categories and tags (one that courses use can only be merged, which only that page checks).
  - As before: Connect Claude itself, user types, profile fields, install statistics and add-ons.
- People and groups. Claude prepares adding a person, changing a person's name or email, deactivating, reactivating or changing user type, creating or changing a group, and putting people into groups or taking them out. Each is saved through the same functions as the pages, so it lands in Change history wherever the page's change would (adding a person and changing their details are in the audit log, as on the pages). A saved enrolment is in Change history too, and Undo takes off anyone who has not started the course. Group rules are not included yet: they stay on the Groups pages.

## 7. How it is built

- The connection is an MCP server at `/mcp` on the site, protected by OAuth 2.1 from the site's own sign-in. Claude's app finds the sign-in through the standard discovery documents, the person signs in with the emailed link and approves on the site's consent page.
- Each tool runs as the signed-in person: the same permission checks as the pages, through the same server functions. Prepared changes are stored as proposals and applied only by the person's Save on the site, through the same functions as a person's change, so Change history, the audit log and undo work as they always do.

## 8. Still to decide later

- Whether lookups of learners' records should also need the person's approval the first time in each conversation.
- Whether group leads (not only administrators) can connect Claude for their own group.
- How long a connection lasts unused (90 days proposed).

## 9. How Check before saving is laid out

Check before saving is a detail page of the next-gen look (`next-gen-look.md`, "Detail pages"). The top bar carries "Check before saving" with where the change stands (waiting for you, saved, cancelled or expired) and, while it waits, Cancel and Save, the one main button; Save is left out while the change can no longer be saved, with the reason in the page. The summary says who Claude prepared it for and when, its status and when it expires; what would change follows as a section.

## 10. Private by design, briefed by role

the statement for organisations is `docs/claude-privacy.md`.

- Everything Claude sends is checked before any tool runs (`app/config/ai-privacy.ts`). A conversation or personal details are refused with the reason, and nothing is stored. Notes are at most 500 characters. A discarded draft is deleted at once. The log records that a call arrived and its size, never its content.
- Connect Claude has "What Kanati receives from your Claude" under "What your Claude sends" and beside the switch, and a link to "What your Claude has sent" (`/admin/claude/sent`), each person's own record of every arrival and what became of it.
- Each role has a briefing (`app/briefings/`): course designer, reviewer, final approver and administrator, each with a version and what changed. Claude is told to read it in the connection's standing instructions, reads it with `get_briefing` or as skills over the connection (`skill://kanati-<role>/SKILL.md`), and every tool's answer ends with the current version.
- Kanati publishes a signed copy of every briefing for each version and corrects it as it goes. Once a day, with the check for new versions, a site asks for the copy for its version, sending the version number alone (rule L15), and uses it only when the maker's seal holds; otherwise, or when Kanati cannot be reached, it uses the briefings it was released with (rule L14). Each briefing's title, version, what changed and files are in `app/briefings/skills.json`. Connect Claude shows which copy is in use.
- Administrators can add the organisation's own context under "Briefing your colleagues' Claude" on Connect Claude. It joins every briefing on the site; Claude cannot read or change it.

## Who can and cannot

- Administrators, course designers and reviewers can connect their own Claude once an administrator has switched Claude connections on (a reviewer's reads only the reviews they turn it on for, tests EJ1, EJ2); learners and deactivated people cannot connect, and nobody can while connections are off, not even by registering an app. Tests: AP3, BE6.
- Claude can look things up and prepare changes only as the person who connected it; it is not offered tools beyond their user type, and it cannot see or prepare anything that person could not see or do on the site. Tests: AP4, AP17.
- Claude can prepare a settings change only to a listed section the person could change on its own page; it cannot prepare sign-in and sessions, data retention, AI, the demonstration site switch, group rules, categories and tags, Connect Claude or user types, and a save is refused if the person has lost the permission since. Tests: CF4, CF10, CF11.
- Only the person a change was prepared for can see and save it on **Check before saving**; nobody else can, and it cannot be saved twice, after Cancel or once it has expired. Tests: AP8.
- A person can keep their Claude connected while their access stays the same; a connection cannot outlast that access, so signing out everywhere, deactivation, a new email address, a new user type or deletion ends it. Tests: CD2, CD4, CD5, CD6, CD8.
