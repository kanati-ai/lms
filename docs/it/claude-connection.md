# How Claude connects

For IT teams: how a member of staff connects their own Claude app to a Kanati LMS site through MCP, what Claude can reach once connected, and every way a connection ends.

## The connection

- Every site has an MCP server (the open standard for connecting AI assistants to other systems) at `/mcp` on its own address. Nothing else is installed, and the site holds no Anthropic key for it: each person uses the Claude app and plan they already have.
- Connections are off until an administrator switches them on: **Connect Claude** (reached from Settings, **Integrations**, **Set up** on **Your own Claude app**). Under **Site-wide**, switch on **Claude connections for this site**, then select **Review and save** and **Save 1 change**. Switching it off the same way turns connections off for everyone. Both are recorded in Change history, with undo.
- The person adds the site's connection address (shown on **Connect Claude**) to their Claude app as a custom connector. The app finds how to sign in from the standard OAuth discovery documents under `/.well-known/`, and registers itself with the site. Apps can register only while connections are on, and an app that registered more than a day ago and was never approved is removed when the next one registers.
- The site is its own OAuth 2.1 sign-in service. The person signs in with the usual emailed sign-in link (and their second sign-in check, if their user type has one: the code page says Claude's connection is waiting for it, and the right code goes straight on), then approves the connection on the site's own page, which shows where approving returns to. Approval can return only to Claude's own addresses or to an address on the person's own computer, never to another server. A code for the connection is given only once the person has passed the site's own checks: within the session limits, past the second sign-in check where their user type has one, and allowed to connect. This holds even for an app they approved before, and the sign-in library's own approval addresses do not answer from outside. A request is answered once: going back to the approval page afterwards says it has been allowed already, or that the person refused it, and nothing there can be pressed. Allowing it again, or allowing a request the person refused, gives Claude no code and sends no notice.
- A connection that cannot start (an app the site doesn't know, perhaps cleared after a day unapproved, or one asking to send the answer somewhere other than Claude or the person's own computer) ends on the site's own page, "Claude couldn't start connecting", saying why in plain words and what to do next: usually to remove the site's connector in Claude and add it again. Someone signed in who may not connect is told who can (the site's own user type names); an administrator who finds connections switched off is offered Connect Claude itself.
- Allowing a connection is recorded in the audit log ("Connected Claude", showing the app's name and where it went back to) and sends the person a security notice by email naming both. Refusing one (Don't allow) is recorded too ("Refused a Claude connection", with the app's name and where it would have gone back to), with no email. Security notices are sent even when every automatic email is switched off.
- Each request Claude makes carries a token signed by the site. The site checks the token, then checks on every request that the person's approval still exists and that the person may still connect.

Only people whose user type includes managing settings or managing courses can connect: Administrators and Content managers, and any user type an administrator gives either permission. Group managers, learners and deactivated people cannot: someone signed in who may not connect is shown a page saying why and what to do next, and Claude is given nothing.

## What Claude can reach

Claude acts as the person who connected it, through the same permission checks as the site's pages. It sees only what that person could see on the site, and can prepare only what they could do.

- Looking up: courses, groups, people (name, email address, user type, whether active, and groups), who is enrolled on a course and how far each has got, and a section of the settings at a time. Course designers also reach their courses' content and source documents in the course builder.
- Preparing changes: enrolments with due dates, adding and changing people, groups and who is in them, and changes to an allowed list of settings sections. Nothing changes when Claude prepares something. It gives the person a link to the site's **Check before saving** page, which shows every value that will change; the change happens only when the person saves it there, and it lands in Change history with undo. A prepared change expires after 24 hours unsaved.
- Never: Sign-in and sessions, Data retention and AI are changed only on their own pages. Claude does not publish courses, delete anything or write to the database directly.

What Claude looks up goes into the person's own conversation in their Claude app, under that person's Claude plan and Anthropic's terms for it. Profile fields are not among what it looks up. AI built into the site, with one key the organisation pays for, is separate and is described in How Kanati LMS uses AI.

## How a connection ends

A connection ends, at once, when:

- the person, or an administrator for anyone's, presses **Disconnect** on **Connect Claude** and confirms it in the box that names the app and when the connection was made;
- it goes unused for 90 days (each use renews it);
- the person is signed out everywhere, or signs out of all their other devices;
- the person is deactivated or deleted, including by the data retention clear-out of unused accounts;
- the person's email address or user type changes, however it is changed (on their page, in bulk, by an import, through a group manager, through a change Claude prepared, or by undoing any of these).

Ending a connection removes its approval and every token it holds, and is recorded in the audit log ("Ended a Claude connection", with the reason). A token handed out before is refused straight away, because the approval it depends on is gone. To use Claude again the person connects and approves afresh.

While connections are switched off for everyone, every existing connection is refused on each request.

Changing the site's secret affects connections too: see Installing Kanati LMS, "Changing the site's secret".

## Network

Everything happens on the site's own address: `/mcp`, the sign-in addresses under `/api/auth/` and the discovery documents under `/.well-known/`. There is nothing extra to open. The site refuses changes that a browser says come from another website, but these addresses are called from elsewhere by design and check their own tokens instead.

## What arrives, and what the logs show

Everything Claude sends is checked before any tool runs; anything that looks like a conversation or carries personal details is refused and nothing is stored (see Your own Claude and your privacy). Each call writes one log record, `claude.arrived`, with the tool, the size in bytes and the outcome (`accepted`, `refused` with `problem`, or `not-stored`); a tool that fails writes `claude.tool-failed` with the kind of error only. No log record holds what was sent. Each person sees their own record of what their Claude sent at `/admin/claude/sent`.
