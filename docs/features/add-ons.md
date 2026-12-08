# Add-ons

An add-on is a feature made outside the product that plugs into named places the product offers. This note says what is built, how it works and what is left.

The description file is set out in `docs/add-ons/description-file.md`, and what an add-on's code is handed in `docs/add-ons/interface.md`.

## Switched on by the hosting

Add-ons and skins exist on a site only while its hosting sets `KANATI_ADDONS=on` (tests: section DP). Off, the default, there is no Add-ons and skins item in Settings, every page of theirs answers Page not found, the site is handed no add-ons so none runs or adds anything, the standard look is drawn, and the guides about them are not listed. Nothing saved is touched: the add-ons switched on, their settings, records and files, and the skin chosen come back as they were when it is switched on. Kanati's test site has it on; the public beta has it off while new skins are designed.

## 1. A site's add-ons are built in

- A site's add-ons live in a folder beside the product, `addons/`, one folder each, with the description file `addon.json` and its code. The product keeps that folder empty: everything in it but its README is ignored by the product's repository, and the guided update never counts it as a change to the product. `KANATI_ADDONS_DIR` names another folder.
- They are put into the site when it is built, for the Node.js build and the Cloudflare build alike, by a plugin for the build (`scripts/addons-plugin.ts`). It makes two generated modules: one of every add-on's description and server code, which the site's entry point hands over as the site starts, and one of every add-on's screens, which the pages load. A running site never fetches code.
- Every description file is checked as the site is built. A faulty one stops the build, naming the add-on's folder and the field. So do a missing entry or screens file, a file outside the add-on's own folder, two add-ons with one id, and a skin (a skin holds no code and is added on the Skins tab).
- An add-on's code may import its own files, packages, and the product's add-on interface under two names: `kanati-lms/add-on` (the types of what it is handed) and `kanati-lms/screens` (the product's shared screen parts). An import of any other file of the product's stops the build. So do the database's packages and the host's own modules. This is a check on the code, with the interface and review beside it; add-ons run in the site's own process and are not sandboxed.
- With no add-ons the site behaves exactly as before: the menus, the dashboard, Record and the privacy notice are unchanged, and events ask nothing of the database.

## 2. Off until switched on

- The configuration model has an `addons` section: the ids of the add-ons switched on, and each add-on's own settings. It changes only through the same route as every other setting, so each change is recorded with who made it and can be undone from the change history. The history reads in plain words: "Switched on Shareable badges", "Shareable badges: Greeting: Hello → Good morning".
- An add-on listed as on does something only if it is built into the site and its `worksWith` range includes the version the site runs. One that does not work with the running version cannot be switched on, and its page says why. One left on across an update that it does not cover stops running until a version of it covers the new version.
- Switching on needs the access to have been read first: the add-on's own page shows "Check before switching on" and the site refuses a switch-on that has not been confirmed there. Switching off is one press.
- Claude cannot read or change the `addons` section through its connection: the settings may hold what an add-on needs to reach another service, and switching on needs a person to read the check. A demo administrator on a demonstration site can open the pages but cannot switch an add-on on or off or change its settings.

## 3. Only the access it asked for

An add-on's code never imports the product's server code. Each time one of its parts runs it is handed one object, built from the `needs` in its description file (`app/server/addons/site.server.ts`). Every part of the object is there for every add-on; using a part it did not ask for throws a clear error, and the refusal is written to the audit log (once a minute for each add-on and kind of access, so an add-on that keeps trying cannot fill the log).

| Access | What it gives |
| --- | --- |
| `people.names` | Each person's id, name, user type and whether they are active |
| `people.contact` | Each person's email address and profile fields, personal ones included |
| `groups.read` | Groups and the ids of their members |
| `courses.read` | Courses; a published course's outline and its whole content, never a test's questions or answers; and its own part of a course's Look stage |
| `enrolments.read` | Who is enrolled on what, with dates, and how far through a person is |
| `enrolments.write` | Enrol a person on a published course; set or clear a due date |
| `completions.read` | Who has finished what, and when |
| `results.read` | Tests handed in: the result, and the result by topic |
| `certificates.read` | Certificates |
| `email.send` | Queue one email to a person on the site, through the site's email queue |
| `storage.own` | Its own records by key, in a table of their own, and its own files in the site's file storage, which no other add-on can reach |

Also always there: the add-on's own settings, and `fetch`, which reaches only the https addresses in its `sends` (the same host, at or under the declared path) and never follows a reply that points elsewhere. A refused address is recorded without what the add-on tried to send.

Never given, by any access: exam questions and answers, the audit log, sign-in, notes, and the site's settings.

What an add-on changes is in the audit log as an add-on's doing. An add-on's own email goes out like any other queued email, with the add-on's wording; a demonstration site sends none.

## 4. The places

All ten are built: six in part 1, four in part 2.

| Place | What appears |
| --- | --- |
| `page.admin` | A page in administration at `/admin/more/<id>`, with a menu item under the heading it names (People, Courses, Reports, Messages, Settings or Records; Settings if it names none), after that heading's own pages. It opens for people who may open that heading's pages |
| `page.learner` | A page for everyone signed in at `/more/<id>`, with a menu item after the learner pages. On a phone the bottom bar keeps its five places and the page is in the account menu, under More |
| `dashboard.panel` | A panel on the administrator's dashboard, in a zone of its own, "From add-ons", for people who can change settings |
| `record.action` | A button on each finished course in a learner's Record. What it says back is shown at the top of the page, with a link if it gives one |
| `event` | The add-on's own function is called when a course is finished, a certificate is issued, someone is enrolled, a person is added or an exam is handed in |
| `settings` | Its settings card on its own page in Add-ons, from the `settings` in its description file |
| `report` | A report in Reports, after the product's own (section 8) |
| `course.block` | A new kind of block in the course builder and the course view (section 8) |
| `course.look` | Something in the course builder's Look stage, kept with the course (section 8) |
| `email` | An email it sends through the email queue, listed in Notifications with its own switch and wording (section 8) |

An add-on may have more than one page, learner page, panel and button, each with a `key` of its own, and always gives a key to a report, a block, a Look part and an email (section 8). It acts on each event once.

### How an add-on supplies code and screens

The decision: an add-on gives two files. Its **entry file** is server code: one named part for each place (`adminPage`, `learnerPage`, `dashboardPanel`, `recordAction`, `events`), each a plain function that is handed the object in section 3. Its **screens file** is a React component for each thing it draws (`AdminPage`, `LearnerPage`, `DashboardPanel`). The product has one route for an add-on's administration page and one for its learner page, each taking the add-on's id from the address. The route checks who may open it, loads the page's data through the add-on's server function, and draws the add-on's component inside the product's own frame. A form on the page is sent back the same way.

Why this way:

- Two files keep server code out of what browsers are sent, without relying on the build to work out which half of one file is which.
- The product owns every address, the frame, the permission check and the data's route to the browser, so an add-on cannot add an address the product does not know about.
- Plain functions and components are the least an add-on can be, and both builds handle them the same way.

Alternatives set aside: letting an add-on register its own routes (the product could no longer check every page the same way), and loading an add-on's code while running (not possible on every host).

### Where each event really happens

| Event | Where it is raised | Told |
| --- | --- | --- |
| `enrolment.created` | Enrolling a person, by an administrator, a group, themselves or an add-on, including reopening an enrolment that had ended | Once for each person newly enrolled |
| `course.completed` | The moment a course's rules are met and the enrolment is marked completed | Once |
| `certificate.issued` | Straight after, when the course gives a certificate | Once |
| `person.added` | An administrator adding a person, a group manager adding people, an import, and someone signing themselves up | Once for each person |
| `exam.submitted` | An exam handed in by the learner, or for them when its time ran out | Once for each attempt |

An event carries ids only; what they refer to is read through the access the add-on has. Events are raised after the product's own work is saved, never inside it. The site's own getting-started courses do not raise `enrolment.created`.

### When an add-on fails

Every part of an add-on is run through one place (`app/server/addons/run.server.ts`). A part that throws, or takes longer than eight seconds, never breaks the product's own page or action: the enrolment is still made, the page still opens. The failure is written to the audit log and the site's log, and the place it would have filled says so in plain words. An add-on's screen that fails while being drawn is replaced by one line. A long batch of events, such as an import of many people, is given twenty seconds; what was left untold is recorded.

An add-on's screens are drawn in the browser only. A fault in a screen drawn on the server cannot be caught there and would take the whole page down, so the server leaves the screen's place empty and the browser draws it as the page starts (part 2; until then the screens of part 1 were also drawn on the server).

## 5. The Add-ons pages

Settings has one menu item, **Add-ons** (`/admin/add-ons`), straight after Site and branding, for people who can change settings.

- **On this site**: every add-on built into the site, by name, with its icon (its first letter on a colour of its own), maker, version, what it adds as tags, and a switch. One that does not work with the running version carries a warning and its switch cannot be used. The switch of an add-on that is off leads to its own page with the check open; nothing is switched on from the list. With no add-ons the page says how they get onto a site.
- **Catalogue**: the add-ons and skins Kanati has published, at `/admin/add-ons/catalogue` (`docs/features/published-add-ons.md`).
- **Skins**: the Skins page (`docs/features/skins.md`), at `/admin/add-ons/skins`. In the menu's terms a skin is an add-on, so Skins has no menu item of its own; `/admin/skins` leads here.
- **Make an add-on**: the five steps and a short guide on the page, pointing to the description file, the interface and the rules.
- **One add-on's page** (`/admin/add-ons/<id>`): its name, maker, version and licence; whether it is on; what it adds; what it needs, in the product's own words for each kind of access; what it sends off the site, flagged; "Nothing else", with what it can never see; its settings; and **Check before switching on**, which lists the access, what it adds and anything it sends, to be confirmed before it goes on.
- **Its settings**, on that page, are a settings form (`next-gen-look.md`, "A settings form"): each is a row with a switch, a list or a field, named as the add-on names it. A change marks its row, the bar at the foot counts the changes, and the Changes panel lists each in words ("Greeting: Hello becomes Good morning") with Put back, then Save. A value that does not fit is refused, said under its row and in the panel, and nothing is saved. After a save the bar says so, with Undo. Before scripts load the form asks for the changes to check first. Switching the add-on on or off is apart from the form, with its own message and Undo.

The add-ons, the Catalogue and a published entry's page are lists, not forms: they keep their rows, cards and actions, drawn in the look's quiet tiles with small headings (`next-gen-look.md`).

The trail reads Settings › Add-ons, Settings › Add-ons › Skins, Settings › Add-ons › Catalogue (and › a published entry's name), and Settings › Add-ons › the add-on's name.

The Catalogue tab, with Verified, Checks it passed, Versions, Updated and Add to this site, is built for published add-ons (`docs/features/published-add-ons.md`). Differences from the approved designs still left: an add-on built into a site has "Switch on" on its own page, in place of "Add to this site", since it is already there; "Make an add-on" on the Add-ons tab describes building one into a site, and on the Catalogue tab sending one in. Also: the tabs are links to pages of their own, so Skins has an address; an add-on's icon is its first letter, as the description file has no picture; and the line under the heading reads "Settings · extra features, and how the site looks".

## 6. What an add-on sends is public

While an add-on with `sends` is switched on, the site's privacy notice page (`/privacy`) shows a section after the organisation's own text: "Add-ons on this site that send information elsewhere", listing for each who receives what, and when. It goes when the add-on is switched off. The section is written by the site from the description files; the organisation's own published text and its versions are never altered.

## 7. Part 2: what was left, and is now built

Part 1 left the places `report`, `course.block`, `course.look` and `email`, more than one page, panel or button of the same place, files in an add-on's own storage and the whole content of a course. Each is built (section 8). Publishing approved add-ons (Verified, the seal, the Catalogue tab, re-testing at every release and telling a site when an add-on it has is withdrawn) was built later the same day (`docs/features/published-add-ons.md`, test plan BR). Sending add-ons in, with the Community listing (labelled "Community · waiting for review" on the Catalogue tab) and review, was (`docs/features/sending-add-ons-in.md`, test plan BQ). Still left: switching add-ons on through Claude's connection.

## 8. Part 2

Tests: BP30 to BP43 in the test plan.

### More than one of a place

Each entry of `adds` may give a `key`: lower case letters, digits and hyphens, starting with a letter. A report, a course block, a Look part and an email must give one, because that is how the course, the settings and the address find it again. An add-on may have more than one page in administration, learner page, dashboard panel and button on Record: one of each may go without a key, as in part 1, and each other has its own. Two parts of one place cannot share a key; an event and the settings card have none.

The code for a part without a key is named as in part 1 (`adminPage`, `AdminPage`). The code for a part with a key is found under the plural name, by its key: `adminPages`, `learnerPages`, `dashboardPanels`, `recordActions`, `reports` and `emails` in the entry file, and `AdminPages`, `LearnerPages`, `DashboardPanels`, `Blocks` and `Looks` in the screens file. A page with a key has its own address, `/admin/more/<id>/<key>` or `/more/<id>/<key>`, and its own menu item, under the heading its own entry names.

Why this way: the parts of part 1 keep working unchanged, the key is the one thing a site stores to find a part again (a block in a course, an email's switch), and a plural name for the keyed parts means a part's own fields can never be mistaken for a key.

### A report (`report`)

- A tab of its own in Reports, after the product's own tabs and Exam integrity, for everyone who may see reports. Its title is the label in the description file. The address is `/admin/reports?report=addon:<id>:<key>`.
- The add-on's code gives the report's purpose, its columns (key, label, a description, and a unit: number, percent, date, hours, people, minutes or attempts) and the filters it offers from the four Reports has: course, group, dates and search. Its `rows` are read through the access it asked for.
- The product draws the report as it draws its own, and applies the filters itself: course and group by each row's `courseId` and `userId`, dates by its `date`, and search across the text of its cells. Only the filters it offers are shown. The filters are handed to the add-on too, so it can read less.
- Export to spreadsheet and Download for AI work as for the product's reports, from the same file, with every row.
- What comes back is made plain: up to 30 columns with keys the product can use and known units; cells of text (up to 1,000 characters) or numbers, yes or no for a true or false, and nothing for anything else; up to 10,000 rows. The ids the filters go by are shown only if a column has that key.
- A report that throws, takes longer than eight seconds, over-reaches or gives back something that is not rows shows a plain note in place of its rows, and the failure is recorded. The page, its tabs and every other report carry on.
- Group managers' reports do not show add-ons' reports: those reports are limited to the manager's group, and an add-on's rows are not.

### A block (`course.block`)

- A new kind of block for pages, added from Add in Content like any other block, with its label and the add-on's name. The add-on's screens file gives its editing form (`Edit`), how learners see it (`View`) and, if it likes, the data a new block starts with (`blank`).
- The course keeps the block as `{ type: "addon", addon, key, label, name, data }`. `data` is the add-on's own: a plain object, up to 20,000 characters as JSON. The add-on's name and the block's label are kept so the block can still say what it was after the add-on has gone.
- In the builder, a chosen block shows the add-on's form; another block chosen, it shows as learners will see it. The inspector says which add-on it is from. It counts no words.
- Learners see it drawn by the add-on, in the course view, Preview and the review screens.
- **When its add-on is switched off, taken off the site or cannot run on this version.** Decided for this part: the course still opens everywhere. Learners see a plain note in the block's place, "This part of the page ("…") is not available at the moment", and the rest of the page as usual. In the builder the block names itself and its add-on, with **Keep it knowingly** (learners see the note) and **Remove the block**. The ready-to-publish check lists it as a problem in Content, so the course cannot go for review, until the author either removes the block or keeps it knowingly. A course approved while the add-on was on is not published until it goes back to draft and the block is dealt with. A course already published is not changed. Switched on again, the block is drawn as before, kept or not. Why: a course must never break because something outside it changed, and an author must never publish a hole in a page without seeing it.
- A block whose screens fail while being drawn shows one line in its place; the builder and the course view carry on.

### Something in the Look stage (`course.look`)

- A section of its own in Look, after Card wording, with its label and "Added by" the add-on, and a link in the stage's list. The add-on's screens file gives its form (`Looks[key].Edit`), which is handed what is set so far and hands back the whole of it on each change, as a block's form is.
- What is set is kept with the course, in `looks`, one entry for each add-on's part, published with it. The add-on reads its own part of a published course through `site.courses.look(courseId, key)` (access `courses.read`); another add-on's part, and a course that is not published, give nothing. The example add-on reads a badge design this way on a learner page and its button on Record.
- With its add-on not available, the part is listed under "From add-ons not available here" with Remove it; learners never see it.

### An email (`email`)

- Listed in Notifications, Emails the site sends, under its own heading From add-ons, with the add-on's name, when it is sent, a switch and Edit. People cannot turn it off for themselves.
- Its standard wording is in the add-on's code (`emails[key]`: what it is, when it is sent, a subject, a text and its own details by name). Its page in Notifications (`/admin/notifications/add-ons/<id>/<key>`) has the same switch, the subject and the message with the details to choose from, what a sample person would get, Save and "Put back the add-on's wording". Only the details it can fill in are allowed: the four every email has and its own.
- Both are kept in the add-ons section of the settings (`emails`), only where they differ from the add-on's own, so each change is in the change history ("Example add-on: the email Example nudge: Sent on → off") with undo.
- The add-on sends it with `site.email.send({ to, email: key, values })`, access `email.send`. It goes through the site's email queue in the wording the site keeps, with its own details filled in and nothing else. While it is switched off, or when the add-on gave no usable wording, it is refused in plain words and nothing is queued. Whether it is on is checked when it is queued.
- The free email of part 1 (`site.email.send({ to, subject, text })`) still works, and is not listed in Notifications.
- A demo administrator cannot change it, as for every setting.

### Files in its own space (`storage.own`)

`site.files.put`, `get`, `remove` and `list` keep an add-on's files in the site's file storage (the same adapter as every other file: a folder, S3 or R2), under names the site makes (`addons/<uuid>.bin`); a table, `addon_files`, holds each file's own name, type and size. The site's file address never serves them; an add-on reads its files through its own code. A name of up to 100 letters, digits and `. - _`; a file of up to 5 MB; up to 50 MB and 500 files in all. Putting a name again replaces the file. No other add-on can reach them.

### A course's whole content (`courses.read`)

`site.courses.content(courseId)` gives a published course's title, description, CPD hours, outcomes and parts, each item with its kind, title and whether it is required: a page's key point and blocks (a video inside a page with its caption and transcript, a document inside a page with its caption and file name), a video's transcript, a document's description and file name. A quick question's answers come without which is right or what each says back. A test (knowledge check or exam) and a course package give their title only: never their questions, plan or answers. Another add-on's block is listed without its data. A course that is not published gives nothing.

### With no add-ons

An ordinary build is unchanged: Reports reads no settings for add-ons, Notifications lists no From add-ons heading, the builder's palette and Look stage are as before, and a course with no add-on blocks is checked as before. The tests' own example add-ons (`tests/fixtures/addons`) now include one, `breaks`, whose every part fails.

## Who can and cannot

- Someone who can change settings can switch an add-on on or off and change its settings; a learner cannot open the Add-ons pages, a demo administrator can read about add-ons but cannot switch one or change its settings, and Claude cannot read or change them. Tests: BP28.
- An add-on can do only what it asked for and the administrator confirmed; it cannot use anything else, which is refused and recorded, it cannot contact an address it did not declare, and what it is handed gives no way to exam answers, the audit log, sign-in, notes or the settings. Tests: BP2, BP3, BP23, BP24.
- A switched-off add-on can stay built in; nothing it adds can appear and it is told about nothing, and one that does not work with this version cannot be switched on. Tests: BP5, BP20.
- An add-on can keep files and course data of its own; another add-on cannot reach them, and through `courses.read` it can read published courses only and cannot read the right answers or a test's questions. Tests: BP36, BP38, BP40.
