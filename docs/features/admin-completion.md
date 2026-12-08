# The last phase 1 admin items

Everything here is general: nothing is specific to one organisation, and every setting goes through the configuration model (previewed, in Change history with undo, and in the Audit log).

## 1. View as learner

Design: decision 0011.

- A person's page has "View as learner" for anyone who may manage people, when the person is a learner (someone with no staff permissions). Staff cannot be viewed as, so the view never shows more than a learner sees.
- Pressing it shows the learner side of the site (Home, Learning, Record, the Catalogue, courses, their account pages) exactly as that person sees it, under a banner: "Viewing as {name}. Nothing can be changed, and this visit is recorded in the audit log", with "Back to administration".
- Read-only: while viewing, the site refuses every change (starting or leaving a course, answering, saving progress, sending, editing the profile) with a plain message, and buttons that would change something are switched off. Opening a page never writes anything: no learning time, no automatic enrolment, no sign-in record. Downloads the learner could make (a certificate, their record) work.
- The administration area stays the administrator's own: opening it ends the view. The view also ends after 30 minutes, on signing out, and when "Back to administration" is pressed.
- Starting and ending each view are recorded in the audit log with who, whom and when.

## 2. Groups filled by rules

- A group's page has "How people join": manually only (as now), or by rule and manually.
- A rule is one or more conditions, all of which must hold, on a person's profile fields (as for course access) or their email address ending with given text (such as @example.org). Personal fields cannot be used.
- "When someone stops matching": take them out of the group, or keep them. Only people the rule added are ever taken out; people added by hand, by import or by the group lead stay.
- Before saving, a check says how many people match now, how many are already in the group, how many will be added and how many taken out, with the list. Where people can be in one group only, people already in another group are not moved and are counted separately.
- The rule is applied when it is saved, and kept in step whenever a person's profile or email changes or people are imported or added: every group with a rule is brought up to date each time the site's timer runs, every minute on a Node.js server and every 15 minutes on Cloudflare (the installer's timer), so within 15 minutes at most. Each rule change is in Change history with undo; people added or taken out by the rule are in the Audit log as the rule's doing.

## 3. Labels

- A Labels page (Settings) lists the site's main words with "your word" for one and for many: Group, Group lead, Learner, Course, Certificate, Exam. Blank means the standard word.
- Your words replace the standard ones in the menus, page titles, headings, lists, buttons and fixed sentences across the administration, group manager and learner pages, the dashboard and learner home panels, and report column names. Emails are not changed automatically: their wording is edited on the Notifications page. Names people have typed (a group called "Stone Group", a course title) are never changed.
- A sample sentence reads with the words on the page as they are typed, before saving. "Back to standard words" clears them all.
- The page is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"): a small group for each standard word, holding a row for the word for one and a row for the word for many, each with the standard word as its help. A changed word carries a dot and is listed in the Changes panel ("Your word for one group: the standard word (Group) becomes Client company") with Put back, then Save, with Undo after saving. "Back to standard words" empties every row, and the emptied words are listed as changes like any other, so nothing goes back until it is saved. A pair with one word and not the other is refused on that row.

## 4. Categories and tags

- A Categories and tags page (Courses) holds the list of categories, in the order learners see them, and the list of tags, each with how many courses use it.
- Categories and tags can be added, renamed, merged into another and deleted. A category or tag in use can only be merged, so no course is left pointing at nothing. Renaming changes it everywhere at once.
- The two lists sit side by side, each with its own Add (`next-gen-look.md`, "The list pages"). Choosing a category or tag shows it in the panel beside the lists with how many courses use it and every way to change it: Move up and Move down for a category, Rename, Merge into and, while no course uses it, Delete. What happened is said above the lists, with Undo. Tags can be put in order by name or by how many courses use them; categories stay in the catalogue's order, which only moving them changes.
- A course's details choose one category (or none) from the list and any number of tags from the list. Values typed before the list existed become entries in the list the first time the page opens.
- The catalogue filters by category and by tags (a course must have every chosen tag); the choice is kept in the page address.

## 5. Progress resets

- A Progress resets page (People) lists every progress reset and extra exam attempt, newest first: when, person, course, what, who did it and why, with a link to the earlier record or the attempts.
- It is a list that selects (`next-gen-look.md`, "The list pages"): a search of people and courses, a Show control for all, resets or extra attempts, and the period behind Filters (90 days to start with). It sorts by person, when, course, what and who. Choosing one shows it in full beside the list, with the earlier record or the attempts as the panel's main button. Download spreadsheet, in the top bar, keeps the filters.
- Resetting progress and giving another attempt now ask for an optional reason, kept with the record.
- Search by person or course, filter by kind and period, and download the list as a spreadsheet. New resets are still made from a person's page or a course's Learners page.

## 6. Nudges for learners who stall

- A new automatic email, "Nudge when someone stalls", with its switch, timing and wording like the others: sent to a learner who started a course and has made no progress for a set number of days (14 by default), up to a set number of times (2) a set number of days apart (7).
- Not sent once the course is finished, or once its due date has passed (the overdue email takes over), or if the learner has turned it off.
- Progress means finishing an item, time spent in the course, or an exam attempt.

## 7. Data retention

- A Data retention page (Settings) sets how long records are kept: learning records and certificates; unused accounts (deactivated people who have not signed in, removed with everything held about them through the same erasure as deleting a person: docs/features/person-page.md, "Unused accounts"); sign-ins and learning time; the email log; exam answers (the result stays); review comments; the audit log. Each is chosen from a list (for example 12 months, 2 years, 6 years, or keep).
- A clear-out every hour deletes what has passed its time and, when it deletes anything, records how much in the audit log. The page shows what the next clear-out would delete, with the list.
- The starting values are suggestions only; each organisation sets its own to match its privacy notice.
- The page is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"), with each kind of record a row with its period, in three groups: Learning (learning records and certificates, exam answers, review comments), People (accounts not used, and sign-ins and learning time, shown with a link to Sign-in and sessions where it is set) and The site's own records (the email log, the audit log, and purchase records while the Integrations package is on). Each row's help says what the records are and what happens to them; the help hints sit at the end of that line, as there are several in one group. A changed period is listed in the Changes panel ("Audit log: 7 years becomes 10 years") before it is saved, with Undo after. Next clear-out is a group of its own below the form.

## 8. @mentions in review comments

- Typing @ in a review comment or reply lists the people who can see the draft (its reviewers and course builders), narrowing as you type; choosing one inserts their name. With a pointer the choice is made on letting go over the person, so pressing and moving off before letting go chooses nobody.
- A mentioned person gets an email ("You were mentioned", with its switch and wording) with a link straight to the comment. Mentions are shown highlighted in the comment.

## 9. The AI connection (Claude)

- An AI page (Settings): AI on or off (off by default; the site works fully without it), the Anthropic API key, and the Claude model ("recommended" by default). It is a settings form of the next-gen look (`next-gen-look.md`, "A settings form"): the three are rows, a change is listed in words before it is saved and a saved change can be undone. A key typed is listed only as "A new key", never as itself; Test the connection and Remove the saved key sit in a group of their own under the form, and the test uses the model on the page, saved or not. Claude, from Anthropic, is the only AI the site uses.
- The key is stored encrypted, separately from the settings, never shown again (only its last four characters) and never in Change history, the audit log or any export.
- "Test the connection" asks Anthropic about the chosen model, which checks the key and the model without charge, and says plainly whether it worked and, if not, why (key refused, model not offered, too many requests, Anthropic unreachable).
- No feature uses the key yet: only "Test the connection" sends anything with it. It is kept for AI features built into the site's pages as they arrive. The admin assistant was built on each person's own Claude app instead (Connect Claude, `docs/features/admin-assistant.md`), which needs no key here.

## Who can and cannot

- Someone who can manage people can view the site as a learner for up to 30 minutes, recorded in the audit log; they cannot view as a member of staff or as themselves, and while viewing nothing can be changed or written. Tests: AK2, AK1.
- Someone who can change settings can open Labels, Data retention and AI, someone who can build courses can open Categories and tags, and someone who can manage people can open Progress resets; a learner or a reviewer cannot open any of these pages. Tests: T4.
- A person mentioned in a review comment can be anyone who can see the draft, and is emailed with a link; someone who cannot see the draft cannot be mentioned. Tests: AK12.
- The AI page's key can be saved by someone who can change settings; it cannot be read back by anyone, as only its last four characters are shown and it never appears in Change history or the audit log. Tests: AK13.
