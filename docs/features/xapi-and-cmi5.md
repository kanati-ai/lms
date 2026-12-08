# xAPI and cmi5

Decisions: 0016, and 0041 for what a launched course may do.

## 1. What it is

SCORM records a few things about a course running in the LMS. xAPI records any learning activity as a statement ("someone did something, with this result"), from courses, apps, simulations or practical assessments. cmi5 is the standard for an LMS launching xAPI courses and deciding when they are done; it is the modern counterpart of SCORM.

## 2. What a site can do

- **Courses in four formats.** Course packages can be SCORM 1.2, SCORM 2004, cmi5 (with a `cmi5.xml`) or xAPI (with a `tincan.xml`). They are uploaded the same way, played on the course home, previewed, test-run and checked the same way, and count towards progress, completion, reports and certificates the same way. A cmi5 course may also be hosted on another website (a secure address in its `cmi5.xml`); it then opens in its own window, as does a cmi5 course that asks for its own window.
- **Its own record store.** Every site has an xAPI Learning Record Store at `/xapi/`. Courses on the site use it automatically. Learners are named to courses as an account on the site, never by their name or email address.
- cmi5 and xAPI packages from other tools are still uploaded, played, test-run and checked (`docs/features/package-checks.md`).
- **Learning records** (Reports, Learning records): every statement, filtered by person, course (chosen from a list of the site's courses), what happened and dates, with previews and test runs left out unless asked for; how each question was answered (hardest first); downloads as a spreadsheet and, for AI, as the full statements in JSON. The records are a list that selects (`next-gen-look.md`, "The list pages"): the person, course and what happened are in the tools row, the dates and previews behind Filters, and the downloads in the top bar. The list is newest first, read 50 at a time with Newer and Older, and its When heading turns it to oldest first. Choosing a record shows everything recorded about it beside the list, with the statement itself as it was stored. How each question was answered is a table under the records.
- **Connections for other tools** (Settings, Integrations, Learning record connections): an administrator connects another learning tool with a key and secret (shown once) that stops working on a day chosen when it is made, at most two years ahead, allowed to send records, read them, or both, and can end it at any time. Records about people on the site are linked to them by email address. The page is a list (`next-gen-look.md`, "The list pages"): Connect a learning tool, its one main button, sits above the list (in its place while there are none, with a line on what connecting a tool gives) and opens the form; the list shows each connection's name, what it may do, the day it was last used and whether it is working or ended, and can be searched, shown as working or ended, and put in order by name or when last used (newest made first to begin with); choosing one shows its key, what it may do and when it was made and last used beside the list, with the button that ends it, which asks first in the site's own pop-up. Forwarding a copy to another record store is set below the list.
- **Forwarding**, optional: a copy of every new statement goes to another record store (such as the organisation's own). Its secret is kept encrypted and never shown again; if it can't be reached, statements are still recorded here and the page shows the last problem. On the Learning record connections page it is a form of its own under the list, in the settings form's group and rows, saved by Save forwarding: it is kept apart from the configuration model and has no undo, so it is not drawn as a settings form, which promises one. The other store's address must be a public https one: an address in a private or internal network is refused when it is saved, every address its name leads to is checked again each time a copy is sent, and a redirect is never followed (`app/server/outgoing.ts`).
- **Websites that may send records from a browser** (the same page, below Forwarding): a browser lets a page call the record store only from a website on its list, which always holds the site itself and its content address, where course packages run. An administrator adds others, one https address on each line, for a learning tool that sends records from a page in the learner's browser; tools that send from their own servers need nothing here. A page with no address of its own (the "null" origin) is never let in. The list is part of the configuration model (`recordStore`), with its history and undo.

## 3. cmi5 as the specification sets it

For each launch the site records "launched", writes the launch data (with the course's pass mark and move-on rule), hands out a one-time token at the fetch address, abandons an earlier session left open, and records "satisfied" once when the move-on rule is met. It refuses statements that break cmi5's rules (before "initialized", after "terminated", a second "completed" or "passed", "failed" after "passed", a score on the wrong side of the pass mark, anything but "initialized" and "terminated" in browse or review mode); test runs show what was refused and why.

## 4. What a launched course may do

tests: section CG of the test plan. Each launch has its own token, and the store keeps it to its own learner, registration and activity, so one course, tool or person can't fake another's result.

- **Statements.** A launch sends statements only about its own learner and for its own registration (or none; cmi5's own statements must carry it). It reads only its own learner's statements in its own registration.
- **Results.** A learner's result comes only from statements sent through their own launches of that attempt, and those the LMS writes. Records sent by connections to other tools are kept and reported, but never change a result.
- **Documents.** State only for the launch's own learner and registration (or, with no registration, its own activity). cmi5's launch data can be read but not changed or deleted. Activity profiles, shared by every learner, can be read but not changed. The learner's own agent profiles (such as cmi5's learner preferences) can be read and saved.
- **Voiding.** An xAPI course voids only statements it sent itself; a cmi5 course can't void (as cmi5 requires); a connection voids only what it sent.
- **Limits.** A statement can be at most 100 KB and a document at most 1 MB. A launch can send at most 600 statements and document changes a minute and 20,000 in all; past that the store answers "too many requests" and the course can try again a minute later.
- **End of a session.** A launch's token stops working a minute after the course ends its session (terminated; for xAPI courses also exited or suspended), and at once if the session is abandoned.

## 5. Not supported yet

Courses with several separately tracked parts (as for SCORM, phase 2); waiving a unit for a learner; statement attachments and signed statements; the alternative request syntax for very old browsers. The store implements what courses and tools use, and the site does not claim full conformance with the xAPI test suite.

## Who can and cannot

- A course launched for a learner can send and read statements and state only for that learner, its own registration and its own activity; it cannot act for another learner, read their statements or fake their result, and its token stops working when the session ends. Tests: AR3, CG1, CG2, CG3, CG5.
- An xAPI course can void the statements it sent itself; a cmi5 course cannot void any, and another tool cannot void a launch's statements. Tests: CG4.
- A connection for another tool can send or read records only as it was allowed, and its records never change a learner's result; a connection that has been ended cannot be used. Tests: AR11, CG2.
- Someone who can see reports can open Learning records, and someone who can change settings can manage Learning record connections; a user type without those permissions cannot open either page. Tests: LF36.
