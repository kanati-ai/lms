# Your own Claude and your privacy

How Kanati LMS keeps each person's conversations with their own Claude private, for organisations deciding whether to switch on Connect Claude. md` covers AI on the site as a whole.

## In short

- Each person connects their own Claude app to the site, signed in as themselves. Their conversations with Claude stay in their Claude app. The site never receives them.
- The site receives only the work a person asks their Claude to send: drafts for a course, changes prepared for them to check, a request marked done.
- The site checks everything on arrival and refuses anything that looks like a conversation or carries personal details, telling Claude why so it can send the work alone.
- A draft is seen only by the person whose Claude sent it. A draft they discard is deleted at once.
- The site's logs record that something arrived and its size, never what it said.
- Each person can see everything their Claude has sent, and what became of it.

## What can arrive

- Drafts for a course the person is building: the brief, the outline, a page's blocks, questions, the card wording and an icon. Nothing in the course changes until the person keeps a draft.
- With a draft, a short note (500 characters at most) on what the person should check, such as where each fact came from.
- Changes Claude prepares for the person to check and save: enrolments, settings, people and groups. Nothing changes until they save.
- A course request marked done.

Every tool takes structured work in named fields. None has a field for notes, context or a transcript.

## What cannot arrive

- The conversation, a summary of it, the person's messages or Claude's reasoning. Text with turns between speakers ("User:", "Assistant:") or the phrases an assistant uses to the person ("you said", "as you asked") is refused.
- Personal details: email addresses, phone numbers, postcodes, National Insurance numbers, payment card numbers and dates of birth. The one exception is where the field's job is to name someone on the site: the email address of a person to enrol, add or change, a group's lead, the words used to find a person, and the settings that hold the organisation's own contact details.

The check looks for the marks of a conversation or of a personal detail, not for subjects: a course about phone safety or difficult conversations is accepted, and speech in quotation marks is treated as a scenario's dialogue. Where a course needs a real contact number, the person adds it in the course builder themselves.

## What happens to what arrives

- **Drafts** wait in the course builder for the person whose Claude sent them; nobody else can see, keep or discard them. Kept, a draft becomes part of the course through the builder's own save, with Undo in Change history. Discarded, it is deleted at once.
- **Prepared changes** wait for 24 hours on a "Check before saving" page that only their person can open.
- **The person's own record**, on Connect Claude under "What your Claude has sent", lists each arrival: when, what it was in the site's own words, which course, its size and what became of it (waiting, kept, discarded, saved, cancelled, done or refused, with the reason). It never holds the content itself. It is part of the person's data download and is deleted with their account.
- **Logs** record one line for each call from Claude: the tool, the size in bytes and whether it was accepted or refused. Never the content.

## What the site tells Claude

Each person's Claude is briefed for their role (course designer, reviewer, final approver, administrator) on how the site works and how to do the work well. The briefing's first rule is to send only finished work, never the conversation or anyone's personal details. An administrator can add the organisation's own context (its industry, words, house style and example situations) on Connect Claude; it joins every briefing on the site and must not contain personal details. Claude cannot read or change it.

## What the site shares with Claude

Only what the person can already see in their role: the course, its sources, its review record and the settings they manage. Claude can do only what the person's user type allows, and cannot publish a course, send it for review, sign it off or keep a draft for the person.

A reviewer's or final approver's Claude reads less than they can: only the reviews they have turned it on for, on the review or sign-off page, and only the version as it was sent for review with its comments. It writes nothing but drafts of the reviewer's own comments, which nobody else sees and which reach the review only when the reviewer keeps one. Turned off, it can read nothing of the course. A designer's Claude prepares a round's summary, only while the designer has turned it on, and the final approver's brief, each saved only when the designer checks and saves it.

## How it is proved

Automated tests run on every release send a conversation and personal details through every tool of the connection and check that each is refused, that nothing is stored, that the log holds nothing of what was sent, and that a discarded draft leaves nothing of its content in the database (tests DS1 to DS8 in the test plan), and that a reviewer's Claude cannot read any course but the reviews they turned it on for nor write anything but their own drafts (EJ1 to EJ5).
