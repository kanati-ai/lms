# Help in context: help hints and "Need help?"

It builds on the Help panel (`learner-journey.md`, section 5), the guides (`training-and-guides.md`) and the documentation system (`documentation.md`), which it leaves unchanged.

## 1. Help hints

A help hint is a small help icon beside a tricky part of a page: a field, a section or a control. Choosing it, by mouse, touch or keyboard, opens a short card under it (or above it near the foot of the window) with:

- the name of the part, as the screen names it;
- two or three sentences in plain words, saying something true and useful that the screen does not already say;
- **Read the guide**, when there is a guide for that part that the person may read. It opens the guide in full at the top of the Help panel, with the rest of the panel (the screen's guides, the common questions, Ask for help) under it. "Open the guide with its pictures" there opens the guide's own page in a new tab.

How it behaves:

- The icon is a button named "Help: " and the part, such as "Help: Who it covers", with a 28 by 28 pixel target. It says whether its card is open.
- The card is a non-modal popover, in the browser's top layer, so no card or table it sits in can cut it off. It takes focus when it opens, so a screen reader reads it. Escape, the icon again or a click anywhere else closes it (pressed and let go outside the card: pressing outside and letting go on the card leaves it open); after Escape or the icon, focus is back on the icon. Opening one card closes any other.
- Read the guide closes the card and opens the Help panel; when the panel closes, focus goes back to the icon.
- The words are the registry's, put into the organisation's own words (Labels), as guides are.
- The card follows the icon as the page scrolls, keeps 12 pixels from the edges of the window, and is at most 320 pixels wide, so it fits a 375-pixel phone. It uses the page's colours, so it reads in light and dark.

## 2. Where the hints are

The first set (46 hints) covers the screens where people most need them:

| Screen | Hints |
| --- | --- |
| People (the list and Add a person) | 4: email address, user type, the welcome email, active and deactivated people |
| Import from a spreadsheet (people and groups) | 3: what can be imported, matching columns, checking before applying |
| Groups (Add a group) | 2: Ref No, group lead |
| Group settings | 1: group rules (several groups or one) |
| A group's page | 3: how people join, when someone stops matching, who manages the group |
| A course's builder | 9: the course and its short name, outcomes, moving through the course, writing a page, knowledge checks and exams, the icon, ready to publish, completion and certificate, published versions |
| Sign-in and sessions | 4: staying signed in, sign-in links, who can get a link, records |
| Labels | 1: where your words appear, and emails |
| Data retention | 4: learning records, accounts not used, exam answers, the next clear-out |
| Integrations | 2: the tiles, and the two ways of using AI |
| Reports (administrators' and a group manager's) | 2: filters, and the two downloads |
| Learning | 1: courses to do |
| Record | 2: completed courses, other courses |
| A course page | 3: start again, your place in the course, how you are assessed |
| Organisation sign-in set-up (Integrations package) | 5: which login, who it covers, email domains, who can sign in, checks |

The organisation sign-in hints belong to the Integrations package. They are built only into the package's own pages, which answer "Page not found" while the hosting's switch is off, so on a site without the package none of them is shown or sent to the browser.

Hints are added where people need them, not on every field: a hint that only repeats the label or the line under it is left out.

## 3. "Need help?" on every page

Every page in the signed-in frame, learners' pages included, has **Need help?** after the page's content, after everything else on it and before the version line. On a computer or a tablet the content fills the main pane's height, so on a short page Need help? sits at the bottom of the pane rather than just under the last line; a page's own bars stay inside the content, above it. On a phone, where the page itself scrolls, it comes straight after the content. It opens the Help panel beside the page: on an administration screen whose route handle names its guides, those guides first; on a learner's page, the guides and common questions for that kind of page (courses on Learning, the Catalogue and a course page, certificates on Record, account on Account); then Ask for help, when help requests are on, with the page attached; the other ways to reach a person; and All of Help.

It sits at the foot because that is the same place on every page and every screen size. The page's title is in the top bar on tablets and computers, which phones do not show, and many pages have a heading of their own (a greeting, a course's title), so a place beside the title would move from page to page and from phone to computer. At the foot it comes after the page's own content in reading and Tab order, which is when someone who has tried the page is stuck, and it does not compete with the page's main actions in the top bar. On a screen that names its guides, the top bar's "Help for this page" stays as the quicker way to the same panel.

The course view and exams draw their own frame and keep the Help button in their own bar, which opens the same panel with the course's or exam's questions, in the course's own right-hand pane (`course-view.md`, section 4). The pages before the site (sign-in, the welcome screen, the terms) have no frame and no "Need help?".

## 4. Turning the icons off

Account settings has **Help hints**, with "Show help hints", on by default. Turned off and saved, no help icon is drawn on any page for that person; "Need help?" stays. It is each person's own choice, kept with their other per-person state (`learner_state.help_hints`), included in their data download and removed with their account. It changes nothing anyone else sees. While viewing the site as someone else or on the visitor demo it cannot be changed.

## 5. One source: the registry

Each hint is one entry in the registry beside the documentation map, `docs/hints/<area>.yaml`:

```yaml
hints:
  - id: groups.membership          # the area, a dot, what it is about
    screens: [/admin/groups/settings]   # the screens it shows on, by address in app/routes.ts
    part: Group rules              # the part it sits beside: the icon is "Help: Group rules"
    text: >-                       # one to three sentences, in the standard words
      With One group only, joining a group takes a person out of any other group. ...
    guide: ADM-PEO-HT-03           # optional: the guide Read the guide opens
```

A file whose hints belong to the Integrations package starts `integrations: true`.

- Text is in the standard words and the glossary's plain names (`docs/glossary.yaml`); the site puts it into the organisation's own words (Labels, `app/config/labels.ts` and `app/lib/terms.ts`) as it shows it. Words the glossary says to avoid are refused.
- A screen uses a hint by its id: `<HelpHint id="groups.membership" />` (`app/components/help-hint.tsx`). `CardHead`, `SetRow` and the course builder's sections take one as `hint` or `help`, beside their title.
- The site never reads YAML while it runs. The build reads the registry (`scripts/hints-plugin.ts`), checks it against the format (`app/config/hints.ts`) and makes it two modules of plain data: the core hints for every screen (`virtual:kanati-hints`), and the package's (`virtual:kanati-hints/integrations`), which only the package's pages import, through `app/integrations/hints.ts`. A faulty registry stops the build.

### Adding a hint

1. Write the entry in the area's file in `docs/hints/`, with the screens, the part, the text and, if there is one, the guide. Check every sentence against the code.
2. Put `<HelpHint id="…" />` beside the part on the screen, outside any heading, label or legend, so their names stay their own.
3. Run `npm run docs:check`.

## 6. The checks

`npm run docs:check` (scripts/docs/hints-check.ts, run with the documentation checks, locally and in GitHub's checks) fails when:

- a screen uses a hint that is not in the registry, or gives its id as anything but written words;
- a hint in the registry is used by no screen;
- a hint points at a guide that does not exist, or a learner's screen points at a guide for staff;
- a hint names a screen that is not a page, or is used in a file that none of its screens shows (following each page's imports);
- a hint of the Integrations package is filed as a core hint or the other way round, or is used on a page that does not import the package's hints;
- two hints on one screen sit beside the same part;
- a hint uses a word the glossary says to avoid.

It reports how many hints each screen has. The registry's own format (an id, at least one screen, a part, one to three sentences ending with a full stop, a guide reference) is checked by the same check and by the build.

## 7. Accessibility

Built to WCAG 2.2 AA, checked in the browser tests in light and dark and at phone width: the icon is a named button with a target of at least 24 by 24 pixels, it says whether its card is open, the card is a labelled non-modal dialog that takes focus, closes with Escape and gives focus back, everything works by keyboard alone, and the card's words have the page's own contrast.

## Who can and cannot

- Everyone signed in can open the help hints and **Need help?** on the pages they can already see; a hint's **Read the guide** leads only to a guide that person may read, so a learner's screen cannot point to an administrator's guide, and a learner cannot open one by its address. Tests: AN4, CQ7.
- People can see the Integrations package's hints on its pages once the hosting has switched it on; while it is off its hints cannot be seen anywhere. Tests: CQ16.
