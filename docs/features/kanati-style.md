# The Kanati style



This is the look of the whole product: the page frame every signed-in page sits in, and the shared parts every page is built from. It replaces the look described in `menu-and-page-frame.md` and `dashboard-design.md`. It does not change what the menus hold (`admin-menu.md`, `learner-menu.md`).

Everything here is drawn for this product: the icons, the logo mark, the course art and the layouts. No other product's icons, fonts, artwork or screens are used.

## Principles

1. Content is solid and crisp. Cards are white on a soft grey ground (dark mode: charcoal on near-black), with a hairline edge and a very soft shadow.
2. Glass is kept for the three things that float over the page: the side menu, the top bar and the phone's bottom bar, with the small panels that open out of them (a sub-menu beside the closed menu, the account menu, a row's three-dot menu). Nothing else is glass.
3. One accent colour. It fills the main button and the current place in the menu, colours the icons, and tints small actions. An organisation's own main colour becomes the accent.
4. Small details, done precisely: solid icons at one size, tabular figures, tight headings, a count beside a menu item only when it is true.
5. Movement has a slight spring, and is never needed to understand the page. Anyone who asks for less movement, on their device or in Accessibility settings, gets none.
6. The same parts everywhere. A page is built from the shared parts below, not from its own colours.

## Tokens

Defined once in `app/app.css`: light on `:root`, dark under `html[data-theme="dark"]`. The theme is still the three-way choice (light, match this device, dark) set before first paint by the script in `app/root.tsx`. Pages use the tokens, never their values.

| Token | What it is for |
| --- | --- |
| `--bg`, `--bgt` | The ground of every page, and the same at 80% for the phone's top row |
| `--card` | A card, a table, a list |
| `--tx`, `--tx2`, `--tx3` | Words: main, quieter, and decoration only (`--tx3` is too pale for words) |
| `--tx2g`, `--tx2b` | Quieter words on glass, and on the bars content scrolls beneath |
| `--sep` | Hairlines between rows and round cards |
| `--acc` | The accent for icons and marks (at least 3 to 1 on every ground) |
| `--accf`, `--accon` | The accent as a fill, and the colour of words on it |
| `--acct` | The accent for words and links (at least 4.5 to 1 on every ground) |
| `--accs`, `--accsh` | A soft accent tint behind a pill or the current tab, and the glow under a filled accent |
| `--on` | The colour of whatever an icon sits on, for details cut out of a solid icon |
| `--fill` | A quiet filled shape: a secondary button, a chip, a field, a progress track |
| `--segon` | The raised choice in a segmented control |
| `--glass`, `--glassm`, `--glassb`, `--glasst` | Glass: the side menu; floating panels; the top bar; the phone's bottom bar (each a little more opaque than the last) |
| `--glass-solid` | What glass becomes where it cannot be drawn, or more contrast is asked for |
| `--gb`, `--gsh` | The bright edge of glass and its shadow |
| `--csh`, `--artsh`, `--tilesh` | Shadows: a card, a piece of course art, a course icon |
| `--ok`, `--okbg`, `--bad`, `--badt`, `--warn`, `--warnbg` | Good, bad and warning: words and their tints |
| `--ringt` | The track of a course icon's progress ring |
| `--fline` | The line round a field or an unticked switch (at least 3 to 1) |
| `--focus` | The focus ring |
| `--spring` | The easing of springy movement |
| `--font` | The system font stack: no font is downloaded |
| `--wall`, `--washc` | The colour behind the side menu, and the soft wash behind the page |
| `--ring1`, `--ring2` | The two shades of a course icon's progress ring, from the accent |

### The accent

The standard accent is the Kanati blue. When Site and branding holds a different main colour, `app/config/accent.ts` works out the accent from it: the fill is the organisation's colour with the text colour chosen for it (already checked at 4.5 to 1), and each theme gets its own shade for marks and for words, darkened in light mode and lightened in dark mode until it passes on every ground it can sit on. So a pale brand colour still gives readable links, and a dark one still shows in dark mode. `--action` and `--action-text`, which older parts use, now point at the accent.

The progress ring, the Continue button on Home and courses with no colour of their own follow it too (section BB, `docs/features/branding.md`). With the standard colour nothing changes. The frame of the next-gen look is neutral on every site (`next-gen-look.md`), so the colour is the accent only, worked out in `app/config/accent.ts` (`brandFrame`) and passed in by `app/root.tsx`.

## The page frame

Built in `app/components/shell.tsx` and used by every signed-in page: learner pages, group managers' pages, account pages and administration.

### Side menu

- A rounded glass panel, inset 12 pixels from the edges of the window, down the left.
- Open: the logo mark and site name, then the sections (Learning, Support, a group manager's group, Administration). Each item has a solid icon in the accent colour and its name. The page you are on is a filled accent pill. A count sits at the right of People and Courses for people who manage them.
- A heading with several pages opens in place, with a chevron that turns. Headings are native disclosure controls, so they work before the page's scripts load. Pages planned for later are listed in grey italics with a "Later" label, and are not links.
- Closed: an icon rail 62 pixels wide. The logo mark and every icon stay exactly where they were, and the words fade. Each icon shows its name when pointed at. A heading with several pages opens them in a glass panel beside its icon: Enter, Space or the right arrow opens it and moves into it, the up and down arrows move through it, Escape or the left arrow closes it and returns to the icon. The heading that holds the current page is filled.
- At the foot: Appearance (light, match this device, dark), then the account button with the person's initials, name and user type. Its menu opens upwards as a glass panel: who you are, your account pages, Help and Log out. From the closed rail it opens the menu first.
- Whether the menu is open is remembered on the device, separately for wide screens (1024 pixels and wider, which start open) and tablets (700 to 1023, which start as the rail).
- On a tablet the open menu lies over the page, which dims behind it. Choosing outside it, choosing a page, or Escape closes it.

### Top bar

- A glass pill that floats at the top of the page area and stays there as the page scrolls.
- From the left: the button that shows or hides the menu; the page's name with one line under it; search; notifications (with a dot when something is new) and help; the page's main action.
- Search shows its keyboard shortcut: the Command key and K on keyboards that have that key, Ctrl and K elsewhere. The shortcut puts the cursor in search from anywhere on the page. Below 1200 pixels search is a round button that opens across the bar.
- A page says what the bar shows through its route `handle` (`app/lib/frame.ts`): its name, the line under it, its actions, and whether the bar's name is the page's main heading. The name can come from the page's own data (`frame.name`, an add-on's own name, say); such a name is shown as it is, not through the organisation's Labels. A page that keeps its own heading (a handle with no frame title) is named by the bar only once that heading has scrolled away, so a name is never shown twice. Every page in the product now gives the bar its title; `/frame/example/own-heading` is a small page that keeps its own, for the tests and for anyone building a page, and no menu leads to it.
- Long names wrap; nothing in the frame is cut off.

### Phones (under 700 pixels)

- No side menu and no top bar. A compact top row holds the logo, the site name, notifications and the person's initials.
- The initials open the account panel: who you are, Appearance, Search, your account pages, a group manager's pages, the administration pages (headings open in place) and Log out.
- A glass bar along the bottom, more opaque than the desktop glass, holds the same places as the menu in the same order, then Help.
- A page in this style shows its own heading and main actions at the top of its content (`k-phead`), in place of the top bar.

### Behind and below the page

- A soft coloured wash lies behind the top of the page and fades in from the left edge of the page area. The side menu has its own stronger colour behind it, for the glass to work with.
- The version that is running is shown small at the bottom right of every page ("Kanati LMS 0.2.0"); a development copy says so.

## Shared parts

Class names in `app/app.css`. `app/components/kanati.tsx` holds the few that need more than a class; `app/components/forms.tsx` keeps the names older pages use (`card`, `input`, `primaryButton`, `secondaryButton`), now drawn in this style.

| Part | Class or component | Notes |
| --- | --- | --- |
| Card | `k-card` | 22-pixel corners, hairline edge, soft shadow. `k-ch` is its header row, `k-ct` its title, `k-cs` the line under the title |
| Button | `k-btn` with `k-btn-pri` or `k-btn-alt`; add `k-btn-sm` | Pill-shaped. The main one is the filled accent with a soft glow; the secondary is a quiet fill. Disabled is plainly grey |
| Pill | `k-pill` | A small soft-accent action beside a row ("See who") |
| Chip | `k-chip`, in `k-chips` | One of several choices; the chosen one is filled (`aria-pressed`, `aria-current` or `on`) |
| Segmented control | `k-seg`; add `k-seg-lg` | Buttons or links side by side; the chosen one is raised (`aria-pressed`, `aria-current` or `on`) |
| Switch | `k-switch` on a checkbox | Green when on, with a line round it when off |
| Text field | `k-field`; label `k-label`, help `k-hint` | A soft fill with a line round it; a red line when invalid |
| Select | `k-select` | As a field, with its own arrow |
| Tick box | `k-check` | In the accent colour |
| Table | `k-table` in `k-card k-tablecard` | Quiet headings, hairlines. On a phone each row becomes a line of its first cell, its last, and any marked `data-keep`; cells marked `data-wide` are left out on a narrow tablet |
| Tag | `k-tag` with `k-tag-ok`, `-warn`, `-bad` or `-acc`; `<Tag>` | A status label; an `<i>` first gives it a dot |
| Avatar | `<Avatar name>` | Initials on a colour that is always the same for that name |
| Row menu | `<RowMenu>` | The three-dot menu: a small glass panel of links and actions |
| Search field | `k-search` | On a page; the top bar has its own |
| Pages | `k-pager`, `k-pages` | "Showing 1 to 25 of 122", rows per page, and numbered pages |
| List | `k-list`, `k-li` | Rows with a hairline between them |
| Note | `k-note` with `-ok`, `-warn` or `-bad` | What just happened, or what to check first |
| Icon | `<KIcon name>` | The solid set in `app/components/k-icons.tsx` |
| Icon square | `<IconSquare>` | A white icon on a coloured square |
| Page | `k-page` | Sets the style's own text size for a page built in it |
| Help hint | `<HelpHint id>` (`k-hintb`, `k-hintc`) | A 28-pixel help icon in the accent beside a part of a page; its card is a solid popover with 16-pixel corners, at most 320 pixels wide (`context-help.md`). `CardHead`, `SetRow` and the course builder's sections take one beside their title |

Icons are solid, one shape each, on a 24 by 24 grid, drawn for this product. Details cut out of a shape (the lines on a page, the hands of a clock) take the colour behind the icon.

## The dashboard and People

The first two pages built in the style.

- Dashboard: It is drawn in the next-gen look (`dashboard.md`, `next-gen-look.md`): one picture of the site in time, tiles of key figures and lists in the main pane, and "Actions" in the right panel. The top bar holds the page's one main action.
- People has moved to the next-gen look's list pattern and is described in `people-list.md`.

## Administration pages

Every administration and group-manager page is built in the style (tests: section AZ of the test plan). The course builder's pages have their own layout (`course-builder.md`). Each page is one of four kinds.

### Settings pages

Site and branding, Sign-in and sessions, Terms and privacy, Labels, Data retention, Install statistics, Categories and tags, Help, AI, Connect Claude, Learning record connections, People settings, Group settings, Profile fields and Package check rules.

- The top bar's name is the page's main heading. On a phone the page shows it at the top of its content (`<PhoneHead>`).
- Settings sit in cards, one card for each group of settings, with the group's name as the card's title.
- Each setting is a row (`<SetRow>`, class `k-set`): its name and one line about it on the left, its control on the right. When the card is too narrow for both, the control moves under the words. A long control (a paragraph of text, a list of choices) takes the whole row under the words. Rows have a hairline between them.
- A setting that is on or off is a switch (`k-switch`). Choices of two or three are a segmented choice; longer ones a select.
- A form has one main action, at the foot of its card (`k-cf`): usually Review changes. Where a page already saves each row on its own (categories, user types), it still does.
- Before anything is saved, the card shows what will change (`k-chg`): each setting's name, what it was (struck through) and what it becomes, with Save these changes and Cancel. Nothing about how changes are checked, saved or undone is different.
- A field that is wrong has a red line round it and says why underneath (`k-err`).

### Lists

Groups, the email log, Change history, the Audit log, Progress resets, Learning records, Question banks and Reviews.

- The top bar names the list, says how many there are, and holds its main actions (Import, Add, Download).
- Above the list: search (`k-search`), then a Filters button when there is more than one filter, which opens the filters in a pop-up (below, "Pop-ups") with Show and Cancel. A list with a settings page beside it has the segmented switch between the two at the right.
- The list is a table in a card (`k-table`), with a three-dot menu on each row where rows have actions, and the pages in the card's foot.
- On a phone a row shows its first cell, its last and any marked to keep. A table whose columns are all figures (reports, learning records) keeps every column and scrolls sideways inside its own card; that area can be reached and scrolled by keyboard.
- An empty list says what to do next.

### Detail pages

A person, an exam attempt, a group, a question bank, a question, one email and Check before saving.

- The top bar names the area the page belongs to (People, Groups, Question bank); the page's own main heading is the thing itself, in a summary card at the top (`k-sum`): who or what it is, a line about it, its state as tags, and its actions. Key figures sit under it as quiet tiles (`k-facts`).
- Below are the page's sections, each a card with its title, and its tables as above.
- A form that opens from a button on the page (Edit, Enrol, More, Add person, Change, Edit details, Delete the account) opens in a pop-up (below, "Pop-ups"). The button stays where it is.

### Reports

Reports, Exam integrity and a group manager's reports.

- The top bar says Reports with the report that is showing under it. The choice of report is a row of chips, the filters a card with Apply, and the results one card whose header holds its title, its purpose and its downloads. Totals are tiles.

### Shared parts added for these pages

In `app/app.css` and `app/components/kanati.tsx`:

| Part | Class or component | Notes |
| --- | --- | --- |
| Setting row | `<SetRow>`, `k-set` with `k-set-t`, `k-set-d`, `k-set-c` | `fit` keeps a switch at its own width; `wide` gives a long control the whole row |
| Card header | `<CardHead>` | Title as a heading, a line under it, actions at the right |
| Card body and foot | `k-cb`, `k-cf` | The foot holds the card's actions, at the right |
| Phone heading | `<PhoneHead>` | The page's heading, line and main actions on a phone |
| Changes to check | `k-chg` | Name, was (struck through), becomes |
| Field error | `k-err` | Under the field, in the words' red |
| File choice | `k-file` | A file field drawn as a quiet button and the file's name |
| Summary | `k-sum`, `k-sum-t`, `k-sum-acts` | The top of a detail page |
| Figures | `k-facts`, `k-fact` | Quiet tiles of a name and a figure |
| Facts | `k-kv` | Name and value pairs; one column on a phone |
| Pop-up | `<Popup>`, `<PopupActions>` in `app/components/popup.tsx`; class `k-dlg` | A button that opens a box: see "Pop-ups" below |
| Asking first, or Undo | `<AskFirst>`, `<AskBox>`, `<UndoNote>` in `app/components/popup.tsx`; class `k-btn-bad` | See "Asking first, or Undo" below |
| Pop-out card | `k-popc` (add `end` to line it up with the right edge) | Now only a row's menu of actions on a person's page; it opens under its button inside a `details` marked `data-k-pop`, so the frame closes it |
| Not built yet | `k-soon` | A dashed card |

## Pop-ups

Every button that opens a box opens the same pop-up, in the style of the course details on Learning (`learner-design.md`, section 5), used everywhere (design review notes 18 and 19).

- A pop-up is a modal dialog (`<Popup>`): a solid card with 30-pixel corners, at most 560 pixels wide, in the middle of a tablet or computer screen; on a phone it takes the whole width at the bottom of the screen, with the small grab bar, as the course details do. The page behind dims and does not scroll.
- It rises and fades in when it opens and sinks and fades away when it closes; on a phone it slides up from the bottom and back down. The button that opens it never moves.
- Inside: a heading saying what the box is for (never the same words as its button), any line about it, its form or content, and at the foot Cancel with the box's own button beside it (on a phone they stack, the box's own button on top). A round close button sits at the top right.
- Cancel, the close button, Escape and a click on the dimmed page all close it. Focus moves into the box when it opens (to its first field), Tab goes round the box's own controls only, and focus goes back to the button when it closes.
- Forms inside send exactly as before. When the page's answer comes back the box closes and the page shows the result; when the answer is a refusal (an address someone else has, a value in the wrong form), the box stays open and shows the reason at its top, so it can be put right, and the page does not repeat it behind.
- Used for: on a person's page, Edit, Enrol on a course, More, Edit details, Close the request and Delete the account; the Filters of People, Groups and the email log; Change on Categories and tags; New user type on People settings; and Add person and Enrol on a course on a group manager's page.
- Not used for menus: the account menu, the three-dot menus on rows (including a person's courses and a course's learners), the side menu and the course builder's menu stay small panels under their buttons, as a menu should be.
- Disclosures in pages (a transcript, "See the list", a question in Help) grow to their height and fade in, and shrink away when they close, in browsers that can animate them; others open them at once. The dashboard's lists show in its right panel, which does not move the page at all (`dashboard.md`).
- With "prefers reduced motion", or the site's own setting, nothing moves: the pop-up at most fades and the parts in the page open at once.

### Asking first, or Undo

The browser's own confirm box is never used (tests: section DI of the test plan). The house rule: ask first only when the action can't be undone; otherwise do it straight away and offer Undo.

- Can be undone: the action happens when the button is pressed, and the page then says what happened with an Undo button beside it (`<UndoNote>` in `app/components/popup.tsx`, or the settings form's own result line with Undo). The words are announced to screen readers; where the button pressed has gone from the page, focus moves to the message so Undo is the next thing to reach. Used for deactivating a person (Undo reactivates them), a group manager taking someone out of their group (Undo puts them back), deleting a user type (Undo restores it from the change history) and a learner leaving a course (Undo puts them back where they were, for 30 minutes after; after that, enrolling again is the way back, as before).
- Can't be undone: the button opens a pop-up (`<AskFirst>`) whose heading asks the question, with one or two plain sentences on what will happen, then Cancel and one red button that names the action (`k-btn-bad`: the red used for words, filled, with the pane's colour on it, 40 pixels tall, so it keeps that red's contrast in light, dark and every skin). Focus goes to Cancel, so Enter alone never does it, and back to the button when the box closes. The red button sends the same form as before, so the page's checks and the audit log are unchanged. Used for Sign everyone out, Reset MFA, asking for one's account to be deleted, replacing a connection's key and revoking a connection, ending a learning record connection and Disconnect Stripe.
- Leaving a settings page with changes not saved opens a pop-up the page opens itself (`<AskBox>`): "Leave without saving?", with Stay, Discard changes and Save. Save saves the changes and then goes on to the page chosen; a save that is refused stays, showing what needs changing. Escape is Stay. Closing or reloading the tab still gets the browser's own question, which no page can replace.

### Small pages over their page

Small pages three levels deep, which people left the page for just to see a little or do one short thing, open over the page they came from in the same pop-up.

- Prove the domain opens over Organisation sign-in ("Prove you own dj.example"), Add a system to tell over Tell other systems, a learner's question over Help ("Your question") and the package check rules over a course's Package checks ("The rules every package is checked against"). Replacing a webhook's signing secret asks first in a pop-up, with a red Make a new secret (`k-btn-bad`), instead of the browser's own box.
- A page that keeps its own address is drawn inside its parent page (`<RoutePopup>` in `app/components/route-popup.tsx`, a child route in `app/routes.ts`). A link or bookmark to the address shows the parent page with the box open; closing it (Cancel or Close, the round button, Escape or a click on the dimmed page) goes back to the parent's address with its own choices kept (the row chosen beside a list), and focus goes back to the link that opened it. The top bar goes on naming the parent page. Back in the browser closes it.
- Forms inside send to the page's own address as before, so what the server does and what the audit log records are unchanged. A box showing something once (a new signing secret) closes only on purpose: a click on the dimmed page leaves it open.
- The package check rules need nothing from the server, so they open from a button (`<Popup>`) and the address does not change; the rules page keeps its address for the links from each finding and the site's setting.
- Claude's drafts waiting for a course show with Keep and Discard in Build with Claude's right-hand panel (`course-builder.md`, section 11); the drafts page keeps its address for small screens and for the drafts already decided.
- An add-on's details in the catalogue stay a page: four sections, the version history and their own add or update step are too much for a pop-up.

## Words on screen

tests in section FB of the test plan.

- Use the term other software uses: Undo, Redo, Upload, Required, Optional, Default, Maximum, Leave blank, Alt text, Video. Explain a term only when it is the product's own.
- A button or link names its action: a verb and its object, such as "Set file storage limit". Nothing begins "Say".
- A hint names what is on the screen by its on-screen name, and does not lean on "it", "its", "this", "here" or "the page". A button or link mentioned in a sentence is in quotation marks.
- Describe a setting one way. Give the rule first, then the exception ("X, unless Y").
- A hint is a phrase or one sentence saying what to do or what happens. It does not explain how the feature works.
- No hint where the label says enough. Where the hint is making up for the label, change the label.

## Accessibility

Built to WCAG 2.2 AA.

- Contrast is checked in light and dark, on glass over its colour as well as on cards. Quieter words use `--tx2` or darker; `--tx3` is never used for words.
- Every control can be reached and used by keyboard, in the order it appears. The skip link goes past the menu and the top bar to the page. Focus is always shown with a ring in `--focus`.
- Targets are at least 24 by 24 pixels.
- Icon-only buttons have names. The menu button and the account, sub-menu and row menus say whether they are open; the current page is marked.
- The menu's words stay in the page when it is closed, so screen readers still hear each item's name.
- Text can be made larger in Accessibility settings: sizes that hold words are in rem, so the frame grows with it.
- With "prefers reduced motion", or the site's own setting, nothing animates.
- With "prefers more contrast", or where the browser cannot draw glass, the glass parts are solid, with a stronger edge and darker quiet text.
- The layout holds from a 375-pixel phone to a wide desktop with no sideways scrolling, and long names wrap.

## Where pages stand

Every signed-in page is in the new frame and picks up the new cards, buttons, fields and tags through the shared parts. The Dashboard, People and every other administration and group-manager page (above) are built fully in the style. A page that keeps its own heading is named by the bar once that heading has scrolled away.

## More contrast keeps the glass

When a device asks for more contrast (on an iPad or iPhone, Increase Contrast), the menu, the top bar, the phone's bottom bar and their panels keep their glass: the same blur, with a more opaque tint behind the words (`--glasst`) and a clearer edge (`--gbc`). This was chosen over turning them solid, which lost the look. Where a browser cannot draw glass at all, they are still solid. Test AW13.

## Who can and cannot

- Every signed-in person can see the page frame and shared parts in this style; the style gives nobody a page they cannot open, a learner cannot open administration, and each role is refused the administration pages it does not have. Tests: D1, D3.
