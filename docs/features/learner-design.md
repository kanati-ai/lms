# The learner experience: design language, course icons and covers

Decision: 0017. What the pages are for, the words they use, the course icon and the rules for it are unchanged.

## 1. Structure

One job per page, the same names in the same order on every device.

- Home: what to do next, anything urgent, a line on what has been earned.
- Learning: only what is left to do, and things that help get it done.
- Record: what was completed and what was earned, each certificate beside its course.
- Catalogue: what else can be taken.
- The "My" prefixes are dropped: the pages are Learning (`/learning`) and Record (`/record`). The old addresses (`/my-learning`, `/my-record`) redirect.
- Desktop and tablet: the side menu as now. Phone: the bottom bar has the same five places, Home, Learning, Record, Catalogue, Help, each an icon with its word; account and notifications stay top right.
- No streaks, points or leaderboards. The reward is progress shown plainly and the certificate.

## 2. The course icon

Every course has an icon: one precise white symbol on a single rich colour, in a rounded square, drawn at the same weight as the icons in the site's menus. A course looks the same everywhere; only its size changes.

The style was made finer, the day it was first built: the first set (bold pictures with accents and a heavy shadow) looked too chunky and cartoon-like, so this finer set replaced it.

### What is stored

`details.icon` on the course: `{ from, to, art }` or null.

- `from`, `to`: the background's two colours (#rrggbb), drawn as a gradient from top to bottom.
- `art`: the picture, as SVG shapes on a 512 by 512 canvas. Only these elements: `g`, `path`, `rect`, `circle`, `ellipse`, `polygon`, `polyline`, `line`. Only these attributes: the shape's own geometry, `fill`, `fill-opacity`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `opacity`, `transform`. Colours are #rrggbb or `none`. Nothing else is accepted: no text, images, links, styles, scripts, filters or references. At most 12,000 characters.
- The site draws the rest itself, so no icon can break the rules for it: the background, a soft light from the top left, the corner rounding (22.5% of the width) with a fine highlight round the inside edge, one faint shadow under the picture, and the progress ring. The finished icon is shown as an image, never as markup in the page.
- A course with no icon gets the open book from the built-in set, for learning in general, on a background chosen from the course's id so it never changes and neighbouring courses differ in colour. Every other picture stands for one topic, and the automatic icon cannot know a course's topic, so it never uses one: the author chooses a picture that fits in Look.

### The rules (checked by the site; from the research in section 7)

Problems stop an icon being saved. Advice is shown but does not stop it.

1. One subject: a single symbol tied to the course's topic. Problem above 12 shapes; advice above 8.
2. No letters, words, numbers, photos or screenshots (the format cannot hold them).
3. The symbol sits whole in the middle, within about 60% of the icon (106 to 406 on the canvas). Advice if its outline reaches into the outer 12.5%, or if its longer side covers less than 35% of the icon. (The outline is estimated from the shapes' coordinates; shapes with a `transform` are left out of the estimate.)
4. Either a solid shape, or lines 22 to 26 units wide with round ends and joins. Problem below 16 units; advice below 20 or above 40.
5. One colour: white (#ffffff). Advice if any other colour is used; problem above two colours.
6. The picture's main colour contrasts at least 3 to 1 with both background colours (problem). The main colour is the one covering the largest area of the picture, estimated from each shape's outline; when no area can be estimated (every shape has a `transform`), it is the colour most shapes use.
7. The two background colours are the same family (hues within 40 degrees: advice), and neither is nearly white or nearly black (problem), so the icon stands out on light and dark screens.
8. No gloss, glow, border or shadow in the picture: the site adds its own faint shadow and edge.
9. Different from the site's other courses: advice when another course's icon has the same picture, or a background hue within 25 degrees of it together with the same main colour.

Rule 3 changed with the finer style. It used to ask for 40% of both the width and the height, which the approved symbols do not meet: the ladder is a fifth of the icon wide, and the cross covers 38% each way. A tall or narrow symbol is now fine as long as its longer side is big enough to read.

### The built-in set

- 29 pictures covering common workplace topics, each one symbol in white: a solid shape, or lines 24 units wide. They were drawn on a 24 by 24 grid and stored on the 512 canvas at 12.5 units to the grid square, starting at 106, so every symbol sits in the middle 300 units.
- 11 background colours, each a lighter shade at the top and a darker one at the bottom, and each giving at least 3 to 1 with white at both ends.
- Every picture passes every rule on every background, with no advice.
- Icons saved in the first style keep the picture and colours they were saved with. They still draw; the editor shows them as drawn for the course, with advice about their extra colours.

### Where icons come from

- The course editor's Details has a "Course icon" section: choose a picture from the built-in set and a background colour, with a preview at three sizes and with the ring. This works with no AI.
- Claude draws one when it works on a course: `get_icon_rules` gives it these rules with a worked example, and `set_course_icon` sets one on a draft course. The site checks it and tells Claude what to fix. While Claude is doing a designer's jobs from the course builder, `set_course_icon` stores the checked icon as a draft for the designer to keep or discard, and saves nothing (`docs/features/course-builder-claude.md`).

### The ring and badges

- A slim ring round the icon fills clockwise from the top as the course is completed (required items done out of required items). The ring is the same colour on every course: the blue of the approved pictures (#4c97ff to #0a66e8), where the first style's ring ran from cyan to blue. It is 20 units wide on a 600 unit box, and the icon takes 500 of the 600.
- Finished: full ring and a green tick badge. Overdue: a red "!" badge. Due within seven days: an amber badge with the days left ("5d"). Badges carry a text equivalent for screen readers; colour is never the only signal.
- The course's name is always shown as text with the icon.

## 3. The course cover

The catalogue card and the course home share one large picture, the cover, in the same colours as the icon.

- `details.cover`: `{ art }` or null, on a 390 by 470 canvas, with the same allowed elements and attributes as the icon, at most 40,000 characters and 80 shapes.
- Every cover is drawn over the icon's two colours as a soft diagonal field, with a light corner at the top left and a darker corner at the bottom right.
- A course with no cover gets one made from its icon, and most courses need no other: faint concentric rings, and the course's own picture drawn larger in thinner lines (about two thirds of their width on the icon), placed right of centre and above the middle, so a title can sit bottom left and a strip along the bottom.
- Guidelines for a cover drawn for a course (given to Claude by `get_icon_rules`): abstract and calm; the course's symbol and simple geometry only; no scenes, people or cartoons; no text; at most three colours as well as white (advice above that); the lower left stays calm because the title and summary sit there on the card, with the category in the top left corner; nothing essential in the bottom 100, which the card's strip covers.

## 4. Words on the card and the course home

Guidelines, checked as advice by the course checker and shown in the editor:

- Title: 40 characters or fewer.
- Short name (new, optional, `details.shortName`): 22 characters or fewer, shown under the icon. Without one, the title is shown on two lines and cut.
- One-line summary (the short description): one sentence, 70 characters or fewer.
- "What you'll be able to do" (the outcomes): three to five, each 70 characters or fewer, each starting with a verb.
- "Who it's for" (new, optional, `details.audience`): 80 characters or fewer.
- A category, shown above the title.

## 5. The pages

All pages work in light and dark, meet WCAG 2.2 AA, respect reduced motion, and fit a phone without sideways scrolling.

### Learning

- "Learning", then a line such as "9 courses to do · 1 overdue · 1 due this week".
- Courses not yet finished, as icons with rings and badges: four across on a phone, six on a tablet, up to nine on a desktop. They keep a fixed order (the order they were assigned) so people learn where each one is; urgency is carried by the badges.
- Choosing a course opens its details without leaving the page: on phones and tablets a drawer slides up from the bottom; on a desktop with a mouse a small panel opens beside the icon. Both show the icon, title, due date, a bar with "2 of 5 parts done · about 20 min left", one button (Start or Continue, which opens the course) and "Course home" (which opens the course home). Escape, the close button or choosing outside closes it, and focus returns to the icon.
- With nothing to do: a short message and a link to the Catalogue.
- "Need a hand?" below the icons: for now, a link to ask for help.
- Finished courses move to Record.

As built (step 2):

- Learning, its drawer and panel, Home's carry-on panel and the Catalogue's cards say a course's parts, progress and time exactly as its course home does (`course-view.md`, section 2): parts done of the course's parts, counting only what counts towards finishing ("1 of 2 parts done"), or pages for a course of one part ("3 of 5 pages done"); the time worked out from the content, and the time left of the pages not yet done. The two points below are how it was first built; the ring still fills by required items done.
- A part is a required item (knowledge checks and optional items do not count), the same count the ring uses. "1 of 1 part done" when there is one. (Later the count became the course's modules, `course-view.md`, section 1, and Every screen says module.)
- The time left is the course's length times the share of parts still to do, to the nearest five minutes from ten upwards and never less than one. A course that gives no length shows none. Before the course has been opened the line reads "Not started · about 25 min" and the button says Start; after, Continue.
- Due dates: "Due 14 December" (with the year when it is not this year), "Overdue: was due 3 November" in bold red, or "No due date". The amber badge counts whole days in UK time: "0d" on the day itself.
- Order: the date each course was assigned, oldest first; courses assigned at the same moment go by title. It does not change as courses are worked on.
- The drawer is a modal dialog: focus moves to Start or Continue and stays inside, the page behind cannot be reached or scrolled, and it covers the phone's bottom bar while open. The panel is used from 1,024 pixels wide when the device has a mouse; it is not modal, and moving on with Tab closes it. Choosing the same icon again closes either.
- The name under an icon is the short name, or the title on two lines. The drawer always shows the full title.
- Before a site has a published course, the example courses show the same way, labelled as examples, without "Course home".

### Record

- "Record", then "3 courses completed · 3 certificates · 3.5 CPD hours".
- One row per completed course, newest first: its icon, title, "Completed" and the date, CPD hours and how long the certificate is valid, and a Certificate button that downloads it. Everything the page offered before (exam results, downloading the whole record as a PDF or spreadsheet) stays.

As built (step 2):

- Each icon carries the green finished tick, without the ring. The row also gives the latest exam result on the course, when there is one, and the certificate's number.
- CPD hours are the hours printed on the certificate, or the course's own when it gave no certificate. The line reads "2 CPD hours · valid to 3 November 2029", "1.5 CPD hours · does not expire" or, for a certificate that has run out, "expired" and the date. A course that gives no certificate has no button and says nothing about validity.
- The summary counts completed courses, certificates held, and CPD hours on completed courses.
- "Other courses" lists what is not on Learning or above: courses the person left or was taken off, and courses still to do that already have an exam result or a certificate, each with its status and latest exam result.
- "Take it with you": the whole record as a PDF or a spreadsheet, at `/record/file`.

### Catalogue

- Search and subject filters as now, then one card per course: the cover, the category above the title, the title and one-line summary over the cover's calm corner, and a strip along the bottom with the icon, "45 minutes · 5 parts" (the time and number of parts the course home gives; "8+ minutes" when some pages cannot be timed), "Certificate · 1.5 CPD hours" and one button (Start, or Continue for a course already begun). One column on a phone, two on a tablet, three on a desktop.
- Choosing a card opens the course home.

As built (step 3):

- The card follows the approved design: the cover fills the card, the category sits top left in small capitals, the title and summary sit bottom left, and the strip is a translucent panel along the bottom.
- The button depends on where the person stands. Not on the course and able to enrol: Start, which enrols them and opens the course. On the course and not yet opened: Start. Under way: Continue. Completed: Open. Not able to enrol themselves: no button, and the strip says "Assigned by an administrator", as the catalogue did before.
- The title is a link to the course home and the whole card outside the button acts as that link. The button's name for screen readers carries the course's title ("Start: Data Protection").
- The strip says only what the course has: a course with no length shows its parts alone, and one with no certificate and no CPD hours has no second line.
- White words on a cover have a dark layer behind them (the category in a small dark label, the title and summary on a shade that fades in above them, the strip a dark translucent panel). This departs from the approved picture, where the category was plain white text on the lit corner and the strip was pale: a cover's colours need only give 3 to 1 with white and the corner is lit, so without the layers small text could fall below 4.5 to 1. Each layer is strong enough to keep 4.5 to 1 even over pure white.
- Columns: one below 768 pixels, two from 768, three from 1,344 (where a card beside the menu is wide enough to hold its strip on one row). The smaller cards that followed (test plan BL2) fit as many across as the page has room for at 240 pixels or wider (200 on a tablet), and never more than five: one on a phone, three on a tablet, four on a laptop and five on a desktop. The card is at least the cover's shape (358 by 470), never shorter than 416 pixels, and grows taller for long words. In a card narrower than 320 pixels, as on a tablet held upright, the button moves under the strip's words and fills the width.
- Search reads the title, summary, category and tags. The filters and the count of courses are unchanged.
- Before a site has a published course, the example courses show as cards the same way, labelled as examples, each opening the example course.

### The course home (`/learn/:courseId/about`)

`docs/features/course-view.md`, section 2, defines this page (outcomes first, the time worked out from the content, the parts as the course's modules, How you are assessed, Continue naming the place, Start again). What follows is the earlier definition; where they differ, `course-view.md` holds. The Learning page and the catalogue cards still describe a course as before (their "parts" are its required items, and their time is the author's length).

- The cover across the top; the icon with its ring; the title and one-line summary; one button (Start course, Continue, or Enrol and start); a line such as "2 of 5 modules done · about 20 minutes left" and the due date.
- Facts: length, parts, CPD hours, and the pass mark when the course ends with an exam.
- "What you'll be able to do": the outcomes.
- "What's inside": the course's parts in order, each marked done, next or still to come, with its length.
- "What you'll earn": a picture of the certificate with the learner's name, when the course awards one, with how long it is valid and "Scan to check".
- "Good to know": who it's for, when it was last updated, and when it was approved in review, where known.

As built (step 3):

- Who may see it: the same rules as the course itself, from one check shared by the course, its page and the catalogue. Someone on the course sees it, and keeps it if the course is later archived. Anyone else sees it only while the course is published, not archived and open to them. A course for people who meet a rule sends everyone else to the course's own address, which says who it is for and nothing more. Otherwise the page is not found.
- Someone on the course sees the version they are on; anyone else sees the published one.
- The cover across the top is the automatic cover in a wide shape (780 by 320), with the symbol whole on the right; a cover drawn for the course is cropped to fit. The category and a way back (to Learning for someone on the course, to the Catalogue for anyone else) sit on it.
- The button: Enrol and start (not on the course, able to enrol), Start course (on it, not yet opened), Continue (under way), Open the course (completed). Someone who cannot enrol themselves has no button and is told the course is assigned by an administrator. A completed course says "Completed" with the date in place of the progress line.
- The progress line and due date use Learning's wording, with "minutes" in full. They show only for someone on the course.
- A part is a required item, as on Learning. The next part is the first one not yet done, so someone who has not started sees the first part marked next. Once the course is completed every part is done.
- Lengths: items have no length of their own, so each part is given an equal share of the course's length, said as "about 9 minutes" (to the nearest five from ten upwards). An exam also gives its number of questions. A course with no length gives its parts none.
- The pass mark is that of the last exam in the course, when that exam counts towards finishing.
- The certificate: one not yet earned says how long the course's certificates last ("Valid for 12 months"), or "Does not expire" when the course sets no period. Once the person holds it, the picture gives its own validity and the hours it was issued with, and a line under it gives its number and a link to download it. The code is real: it opens the site's page for checking certificates, and the certificate itself once it is held. The picture is white paper in light and dark.
- Good to know: "Last updated" is the date the version shown was published. "Approved in review" is the date of the latest review round that approved the course before that version was published; a course that did not go through review has no such line.
- Facts, outcomes, the certificate and Good to know each appear only when the course has something to show there.

### Home

(See section 8. The points below about wording still hold.)

- The "carry on" panel and "Needs your attention" use the course's icon and the same wording for progress and due dates as the other pages.
- As built (step 2): "Needs your attention" takes the place of the red "N courses are overdue" box, one row per overdue course (five at most). The carry-on panel shows the icon with its ring, the due date under the title, the bar with the parts done and time left, and Continue or Start. Home's other panels are unchanged.

## 6. Order of building

1. Icons and covers: the stored fields, the rules and checker, the built-in set, the pieces that draw them, the editor's sections, and Claude's tools and instructions (moved from the course kit to `get_icon_rules` when the kit was).
2. Learning and Record, the menu names and the phone's bottom bar, and Home.
3. Catalogue and the course home. With it the editor stopped asking for a course image: every course has an icon and a cover.

## 7. The research behind it

It draws on published research and platform guidance. In short: pages should carry one job with the next action first; every section stays visible with the same names on every device; simple icons are found faster than busy ones, and that holds with practice; a concrete object tied to the meaning is understood sooner than an abstract one; a little depth does no harm and may help older users, while nothing supports gloss; colour and outline are what people search by, so each icon needs its own; small steps of progress ("2 of 5 parts") motivate better than a slow percentage; points, streaks and leaderboards have mixed to negative evidence for adults at work. None of the studies tested reluctant workplace learners directly.

## 8. In the Kanati style

The parts are in `app/learner.css` (`k-pane`, `k-icons`, `k-carry`, `k-drawer`, `k-cpanel`, `k-rr`, `k-cards`, `k-ccard`, `k-chero`, `k-cfacts`, `k-part`, `k-cert`, `k-qa`, `k-solo`) and `app/components/plain-page.tsx`.

- Every page names itself in the top bar. Learning, Record, the Catalogue, Help, notifications, search, guides and the account pages make the bar's name their main heading, with one line under it (the counts, the record's summary, what the page is for); on a phone, where the bar is not shown, the page shows the same heading itself. Home and the course home keep their own main heading (the greeting, the course's title) and the bar names them ("Home" with the date, "Course home" with the category and length).
- Sections are panes: a titled card on tablets and computers, a heading over a card on phones, so a phone's narrow width goes to the words.
- Home: the greeting and the counts; then, when there are any, Waiting for your review and Needs your attention; then the carry-on banner (the course's cover with a glass panel: Carry on, or Start here for someone new, the title, the bar, the progress in words, the due date when there is one, and one button) beside Your other courses (up to four other courses as icons, and See all) and Your record (courses completed and certificates, a certificate to renew or that has expired, hours of learning this month, and the Catalogue with how many courses it has); Your results by topic follows when there are results: each topic from the latest exam in every course, with the courses it came from. Someone with nothing under way sees "Nothing in progress" with the way to start.
- Learning: the icons are 88 pixels on a wide screen, 76 on a tablet and 66 on a phone; the panel beside an icon is 300 pixels of glass with a close button; the drawer is at most 560 pixels wide.
- Record: completed courses beside Take it with you on a wide screen; Take it with you is two rows, Download PDF and Download spreadsheet.
- Catalogue: search, then the categories as chips (All first), then the tags as chips; each card's button takes a deeper shade of the course's own colour; a card narrower than 350 pixels leaves the icon out of its strip, so its two lines of words do not break.
- The course home: the banner inside the page's margins; the icon with its ring overlapping it; the button, progress and due date in a column at the right; the facts in a card; two columns on a wide screen. The next part has a Next button that opens the course.
- Account pages: the six pages as chips. Help: common questions on the left, contact, your questions, guides, the tour and about this site on the right.
- Signed-out pages: one card or one column on the soft ground, with the site's name as the way back.
- The course player and exams were redesigned as the course view: `docs/features/course-view.md`.

Choices made in building it:

- Home keeps what it showed before: reviews waiting, overdue courses, a certificate to renew, hours this month and exam topics. Each appears only when there is something to show. Home has no progress ring or certificates panel of its own: progress and certificates are in Your record and on Record, so each is said once.
- The carry-on panel, the card's strip, the category label and the way back use the darker layer from section 5 ("As built", step 3), so small white words keep 4.5 to 1 over any cover, which a lighter tint would not.
- The carry-on banner shows the course's cover, not its icon with a ring; on a phone it uses the tall cover so the symbol sits clear of the panel.
- The panel beside an icon has a close button, so it can be closed by touch and from the keyboard.
- The Catalogue's buttons are at least 44 pixels tall, so they are easy to press on a touch screen, as tested since section AV.
- The Catalogue goes to three columns from 1,344 pixels, as built in section 5.

## 9. In the next-gen look

It replaces the look of section 8 on the learner's pages, the account pages and the signed-out pages; the frame round them is `next-gen-look.md`, whose twelve rules apply here. The styles are in `app/learner.css`, the shared parts in `app/components/learner-tiles.tsx` and `app/components/learner-courses.tsx`. Nothing a site stores has changed, and everything a person could reach before can still be reached.

What changes on every one of these pages, and why:

- **Neutral, with colour for meaning.** Tiles and cards are the neutral tile shade with a fine edge, the same tile the dashboard draws (`dashboard.md`), so a figure looks the same wherever it is. A course's own colour is on its icon and nowhere else. The accent marks the one main button, the place on a course's path and links. Red is for what is overdue or has run out. Completed is said in words with a tick, in ink: green and amber are not among the look's colours, so the green tick badge, the amber "5d" badge and the coloured squares beside rows have gone, and their meaning is in the words.
- **Dense.** Text is 13 pixels, small labels 11, headings 17 and figures 28, in regular and semibold. A page's name is in the top bar; no page opens with a large greeting.
- **One main button** in the accent on a page. A button that is one of many (a card's Start, a row's Open course) is quiet.
- **A column no wider than 1,040 pixels**, centred in the main pane, so tiles and cards keep their proportions on a wide screen.
- **Tablets and phones**: one column on a phone with the frame's bottom bar; everything to press is at least 44 pixels below 1,024 pixels wide. Words wrap; nothing depends on the width of a font.

### Home

One thing to carry on with, then identical tiles, then the person's courses as cards.

- **Carry on** (or "Start here" for someone who has done nothing yet): the course's icon, its title, the progress in the words every page uses with the page it opens at ("1 of 2 modules done · about 15 min left · next: Module 2, Sharing personal data"), its path as short marks, and Continue or Start, the page's one main button, with the due date under it. The path is the one the course home and the course itself draw: a mark for each page grouped by module and the exam as a dot; a page done is a dark mark, the place a longer one in the accent, a page to come a pale one; the same is said in words for a screen reader. Someone with nothing under way sees "Nothing in progress" with the way to start: the getting-started course when the site has one, and the Catalogue with how many courses it has.
- **Actions**: courses that are overdue (five at most), each with its progress and how late it is in red ("3 days late"); a certificate that runs out within 31 days ("Renew") or has run out ("Expired", in red), which opens the course's page where it can be taken again; and, for a reviewer, each course waiting for their review with the date to review by. With nothing, the card is not shown: one quiet line says "All caught up: nothing needs you.", and This month and Coming up share the row. The card comes back as soon as something needs them.
- **This month**: a ring and one big number: the courses finished this month, out of those and the ones still to do, with the hours of learning this month. Along its foot, the whole record in a line ("3 courses completed · 2 certificates"), which opens Record.
- **Coming up**: the courses with a due date still ahead, soonest first, four at most, each with its progress and the date.
- **Your courses**: the courses still to do as cards (eight at most, in the order they were assigned), under the line of counts ("4 courses to do · 1 overdue"), with the ways to all of Learning and to the Catalogue, which says how many courses it has.
- **Your results by topic**, when the person has taken an exam: each topic with the courses it came from, a thin bar and the percentage, and which is strongest and which is worth another look.

Everything Home showed before is there. What moved: the greeting has gone (the top bar says "Home" and the date); reviews, overdue courses and certificates to renew are one tile; the courses completed, certificates and hours of learning are in This month; the Catalogue's count is beside its link. An administrator or a group manager who opens Home sees the same page for their own learning; their own work is on the dashboard and the group's pages.

Choices made in building it: "This month" counts the courses finished this month out of those and the ones still to do, so the label is true. Finished courses are not among the cards (they are on Record, as section 1 has it). The due date under the button is the date ("Due 1 December"), the wording every other page uses, not a count of days. Reviews waiting, results by topic and the certificate's "Expired" are kept because Home showed them before.

### A course as a card

On Home and Learning a course is a card: its icon (40 pixels), its title (the short name when the course has one), a thin bar and one line of state ("2 of 5 pages done · Due 14 December", "Not started", or in red "2 of 5 pages done · Overdue: was due 3 November"). The ring round the icon and its badges have gone: the bar and the line say the same. Choosing a card opens the course's details as before (section 5): a drawer from the bottom on phones and tablets, a small panel under the card on a wide screen with a mouse, each with the title, due date, progress, Start or Continue and "Course home". Two cards across on a phone or a tablet, four on a computer.

### Learning, Record, the Catalogue and the course home

- **Learning**: every course still to do as a card, in the order assigned, then "Need a hand?".
- **Record**: completed courses as dense rows: the icon, the title, "Completed" with the date, the CPD hours and the certificate's validity on one line, the latest exam and the certificate's number on the next, and the buttons (Open course, Certificate, any an add-on adds) at the right, or under the words on a phone. Other courses and Take it with you are tiles with rows.
- **Catalogue**: search and filters are the shared controls. A card is a tile: the icon with the category as a small label, the title and summary, the length and what the course gives, and one quiet button. As many across as fit at 232 pixels or wider.
- **The course home**: the head is a tile like Home's: the icon, the category, the title as the page's heading, the summary, the path and the progress, and at the right the one main button with the due date and Start again. The facts (time, parts, pass mark, CPD) are a tile each with a 28 pixel figure. The parts, how you are assessed, what you get and good to know are tiles with rows. The certificate keeps its white paper, with a fine edge.
- **Covers.** A course's cover is not shown to learners. The cover stays in the course (`details.cover`) and in the course builder.
- The course home's own Back button has gone on the signed-in page, where the frame's Back and trail lead to the same place. The public course page, which has no frame, keeps a "Back to" link.

### Notifications, Help, search, guides and help requests

The same tiles and rows. Each kind of notification has its icon in quiet ink, and a dot in the accent marks what is new, with "New" for a screen reader. In a help request the asker's messages are tiles and a reply is set in from the left.

### The account pages

The six pages are listed as plain links, beside the page on a computer (from 900 pixels) and above it on a tablet or a phone; the chips have gone. The list is a navigation landmark named "Your account" and marks the page you are on. Each part of a page is a tile with a small label. One Save on a page is the main button.

### The signed-out pages

Sign in, the second sign-in check, the welcome and "before you carry on" pages are one centred pane on the neutral window, with the site's logo and name as before. A policy, a statement and the certificate check are a pane to read under the page's heading. Over an organisation's sign-in picture the pane is glass, as before, in the same shape. The first of the two screens that connect Claude keeps its earlier card until those screens move together.

## Who can and cannot

- A learner can see Home, Learning, Record, the Catalogue and the course home in this design; a course not open to them cannot be seen here, and someone who may not see a course is refused its page. Tests: AV6, V21.
- A learner can see their own courses on Learning and Record; they cannot see anyone else's progress or certificates there. Tests: LF26.
- Someone who can build courses can set a course's icon and cover, by hand or through Claude; anyone else cannot, and an icon with a problem is not saved. Tests: AU9, AU8.
