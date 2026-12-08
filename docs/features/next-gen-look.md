# The next-gen look



Kanati LMS is used all day by the people who run training, so it is drawn as a working tool that fills its window: a frame that stays still, panes that meet edge to edge, and colour kept for what needs attention. This record holds the rules that make the look, the four layers that can change it, and the frame, which is the first part built. The pages inside the frame move to the look one at a time and say so in their own records; until a page has moved it keeps its earlier layout inside the new frame.

It replaces the floating glass frame of `kanati-style.md`. What the menus hold has not changed (`admin-menu.md`, `learner-menu.md`).

## The four layers

Each layer may change only what is listed for it, and a higher layer never breaks a lower one.

1. **Fixed rules.** The product's design, the same on every site. Listed below.
2. **Branding.** The organisation's name, its logo and one brand colour, which is the accent. Set in Site and branding (`branding.md`).
3. **Skin.** The shades of the page in light and in dark, glass or solid bars, corners, shadows and fonts. Picked under Add-ons (`skins.md`).
4. **Add-ons.** What the site does: more things on screen, or changed behaviour (`add-ons.md`). An add-on never sets colours or fonts.

Branding wins over a skin where both set the same thing: a skin gives the neutral shades, and the accent is always the site's own colour.

## The fixed rules

1. **The frame stays still.** The side menu, the top bar and the right panel are fixed; only the inside of a pane scrolls. The window itself never scrolls.
2. **Panes meet edge to edge**, divided by fine lines. Tiles appear only inside a dashboard pane.
3. **Selecting changes the screen beside it.** A list shows the selected item next to it, with its actions.
4. **One signature picture** on each main screen, drawn from that screen's own data.
5. **Figures are drawn as well as printed**, in tiles with the same parts in the same places.
6. **Colour carries meaning.** Neutral shades for the page, the accent for today and the next step, red for overdue or failed only, and a course's own colour as a small mark.
7. **One main button in a pane**, in the accent.
8. **Dense and consistent.** Text is 13 pixels, labels 11, pane headings 17 and figures 28, in two weights, regular and semibold. Rows are 30 pixels in menus and 44 in lists. Spacing goes in steps of 4.
9. **Controls before words.** A helper sentence appears only where a first-time user would be stuck. Help hints stay.
10. **Side panels fold away and leave a count.** The account menu sits at the bottom left and opens upwards.
11. **Light and dark are equals.** On a phone there is one scrolling column, the menu is a bar at the bottom, and everything to press is at least 44 pixels.
12. **Accessibility is not adjustable.** Contrast is checked against any branding or skin, focus is always visible, and reduced motion is honoured.

## The colours

A neutral base, the same on every site until a skin changes it. Each has a light and a dark value, and neither theme is a variation of the other.

| Token | What it is |
| --- | --- |
| `--base` | The window behind everything, and the colour the side menu is made from |
| `--pane`, `--pane2` | The main pane, and the right panel |
| `--tile` | A tile in a dashboard, and small floating menus |
| `--side`, `--bar` | The side menu and the top bar: nearly solid, part see-through |
| `--hair`, `--hair2` | The fine line between panes, and the finer one between rows |
| `--ink`, `--ink2` | Words, and quieter words and icons: both pass 4.5 to 1 on every shade above |
| `--ink3`, `--ink4` | Decoration only, such as a placeholder or the track of a ring: neither reaches 3 to 1, so nothing that must be read or seen to use the page is drawn in them |
| `--sel` | The row or button under the pointer, and the place you are |
| `--acc` and its family | The accent: the site's brand colour, worked out for marks, words, fills and the focus ring in each theme (`app/config/accent.ts`) |
| `--bad` | Red, for overdue or failed only |

Sizes are tokens too: `--fs-text`, `--fs-label`, `--fs-title` and `--fs-figure`, in rem so the Text size setting scales them.

The names earlier pages use (`--bg`, `--card`, `--tx`, `--tx2`, `--sep`) read from this base, so a page that has not moved yet sits on the same shades. The coloured wash behind the earlier glass frame is gone: the frame is neutral on every site, with the site's colour as the accent, and As a faint tint over the side menu: five parts in a hundred in light, seven in dark (`--k-side-tint`), so every word in the menu still reads at 4.5 to 1 whatever the colour (DH11). It is always on, and gone when the person asks for more contrast. "Tint the menu and top bar" has gone from Site and branding, with its previews and its check. A site that stored it keeps the stored value, which nothing reads, so no stored settings change (`branding.md`).

A skin's five colours (`skins.md`) fill the base: its ground is the panes, its card the tiles, its words and quiet words the ink, and its line the fine lines. Solid panels take the see-through out of the menu and the bar; corners, shadows and fonts apply as before.

## The frame

On a computer the frame is a grid of three columns that fills the window.

- **The side menu**, on the left, in the neutral base colour with a fine line on its right. The logo and site name at the top, then the same places as before under small labels (Learning, Support, a group manager's group, Administration). A row is 30 pixels: icon and name, and a count only where something waits for the person (new help requests, on Messages and on Help requests, in the accent); totals that need nothing doing (how many people or courses there are) are not shown. Pages not built yet are not in the menu. Settings is one item: its pages are listed once, in the list beside each Settings page (below). The place you are has a quiet filled row, semibold words and its icon in the accent; pressed, an item takes that mark at once, before its page has loaded (DH8 to DH10).
- **Folding the menu.** The button at the left of the top bar folds the menu to icons, 56 pixels wide, and opens it again. Nothing in it moves as it folds: the words fade and the icons stay where they were. Folded, each icon says its name when pointed at, and an administration heading opens its pages in a small panel beside it. The choice is remembered on the device for each width of screen.
- **The account menu**, at the bottom left. The button shows the person's initials, name and user type. It opens upwards: who you are, then My profile, Account settings, Notification preferences, Language, Accessibility settings, Privacy and my data and Help (and Your group for a group manager), then Appearance (Light, Auto, Dark), then Sign out. It opens from the folded menu too, without opening the menu first. Escape or a click elsewhere closes it and focus goes back to the button.
- **The main pane**, in the middle. Its top bar is 52 pixels of glass: the menu button, the page's name with one quiet line beside it, search, notifications, help, the page's own buttons and, when the page has a right panel, that panel's button. The page scrolls beneath the bar. The search box has a solid ground of its own under its quiet fill, so its grey words and keyboard hint read whatever scrolls beneath the glass. Back to the page's parent sits in the bar before the page's name ("‹ Settings / Security alerts"), so the page names itself once (`menu-and-page-frame.md`, "Back in the top bar"; DH7). While the next page loads, a thin line in the accent runs along the foot of the bar (on a phone, the top row), once loading has taken a moment; with reduced motion it stands still (DH10). Under the bar comes the page, then "Need help?" and the version.
- **The right panel**, when a page has one. A page fills it through its route handle (`frame.panel` in `app/lib/frame.ts`): a name, a count and what it holds. A list's panel shows what is chosen in the list ("The list pattern"). It is 340 pixels wide, has its own 52 pixel heading level with the top bar, and scrolls by itself. Its button at the right of the top bar folds it away, and while it is folded the button carries the count. The choice is remembered on the device for each width of screen. What is chosen in a panel belongs in the page's address, so it survives a reload and works before scripts load. `/frame/example` is a small page that shows one, for the tests and for anyone building a page; no menu leads to it.

Only the main pane and the right panel scroll, each inside itself. Going to another page starts at the top of the pane; going back returns to where you were; a reload stays where it was; a link or form that asks the page to stay put keeps its place. A part of a page that sticks while the page scrolls sticks under the top bar (`--k-bar-h`), and the pane keeps room for the bar above whatever is scrolled to, so a part of a page needs room of its own only on a phone.

Code that reads or moves the page's scrolling never assumes the window scrolls. It asks `app/lib/page-scroll.ts` what scrolls the page: the main pane on a computer or a tablet, a course's own pane at every size, the window on a phone or on a page with no frame.

The sizes in the frame are the dense ones: 13 pixel text, 11 pixel labels and 17 pixel names in the top bar and the right panel's heading, in regular and semibold.

### Tablets

Between 700 and 1023 pixels the menu starts folded and opens over the page, which dims behind it and cannot be reached until the menu closes. The right panel does the same from the right. Everything to press in the frame is at least 44 pixels.

### Phones

Under 700 pixels there is one column and the page itself scrolls. A top row has the logo, the site's name, notifications and the person's initials, which open the account panel: who you are, Appearance, Search, the account pages, pages add-ons add, a group manager's pages, the administration pages and Sign out. A bar at the bottom has Home, Learning, Record, Catalogue and Help. A page's right panel follows the page in the same column, unless it shows what is chosen in a list, when it is a sheet that comes up from the bottom. Everything to press is at least 44 pixels.

## The controls

The shared controls are drawn once, in the style sheet's "shared parts", so every page has them whether or not its layout has moved to the look. They are dense, have 8 pixel corners and are neutral: the accent is kept for the one main button in a pane, a switch that is on and the focus ring.

- **Buttons.** 30 pixels high, semibold, 13 pixel words. The main button (`k-btn-pri`) is filled with the accent; every other button (`k-btn-alt`) is a quiet neutral fill. A small button and a pill beside a row are 26 pixels. A button that cannot be used yet is plainly grey.
- **Text fields and selects.** 30 pixels high, on the pane's own shade with a line round them that reaches 3 to 1, so the box can be seen. A field with a mistake has a red line and says what is wrong under it.
- **Tick boxes and switches.** A tick box is a 16 pixel box in the middle of a 24 pixel square to press; ticked, it is filled with the accent and the tick is cut out of it, so it can be read on any organisation's colour. A switch is 40 by 24 pixels; on, it is the accent and its knob has moved, so its state never rests on colour.
- **Segmented controls and tabs.** A neutral track with the chosen segment raised on it, in full ink and semibold. It is never filled with the accent. Tabs between the views of a page are the same control made of links.
- **Chips and filters.** A chip is a quiet neutral button; the chosen one is the strong neutral (ink with the pane's shade for its words). A search field in a list is a quiet box with 8 pixel corners, not a pill, and shows one ring when it has focus.
- **Tables.** Headings are 11 pixel labels; rows are 38 pixels with a fine line between them; the row under the pointer is a quiet fill and a chosen row the accent's tint. The pages of a list sit under it, with the page you are on as a quiet fill.
- **Pop-ups and menus.** A pop-up has 14 pixel corners, a 17 pixel heading and a square close button. A menu's rows are 30 pixels and the row under the pointer is a quiet fill; an action that removes something has red words.
- **Status marks.** A small dot and words (`k-tag`). The words say what it is; the dot never carries it alone. A filled dot in ink is settled, a quieter one is waiting, an outline is nothing yet, and the accent is something under way. Red, with red words, is for overdue, failed or behind only.
- **Initials.** A person's initials sit in a neutral circle everywhere. A person's own colour is gone, so colour is free to mean something.

Everything pressable darkens slightly for the moment it is pressed, over 150 milliseconds, and never lightens (DH10): a control filled with the accent, a chosen chip or segment darkens as a whole, so its words stay as readable as at rest; a quiet button, a menu row, a list row, a chip or a segment takes a darker ground (`--k-press`); any other button or link drawn as a control darkens a little. With motion turned off the change is immediate.

On tablets and phones everything to press grows: buttons, fields and chips to 40 pixels on a tablet and 44 on a phone, a menu's rows to 44, table rows to 46. On a phone a field's words are 16 pixels, so tapping it does not make the page zoom.

The sizes (rule 8) are 13 pixel text, 11 pixel labels, 17 pixel titles and 28 pixel figures, in rem. A list's rows are 38 pixels, between the 30 of a menu and the 44 of a list a finger presses, because a list on a computer is read far more often than it is pressed; on tablets and phones they grow as above.

A skin's corners (`skins.md`) still reshape the controls: round is now the product's own 8 pixels, and square is square.

## The list pattern

One of the three patterns every remaining page is built from. People is the page built on it first (`people-list.md`), and every other list follows it ("The list pages"). Its parts are in `app/components/list-parts.tsx` and what is chosen is kept by `app/lib/list-selection.ts`.

1. **The strip**, when the list has one: a figure, then a slim bar (8 pixels, round at its ends) in segments showing where everything in the list stands, in status colours where the list has a status (green for up to date or done, amber for behind, red for overdue or failed only, grey for the rest). Under the bar each part's name and count is a chip, in the bar's order, so nothing rests on colour: pressing a chip shows only that part of the list, and pressing it again shows everything. A part with nothing in it is said but cannot be pressed. The bar itself is a picture of the same counts and is not read out. The strip counts what the search and the other filters leave.
2. **The tools row**: search, a segmented "Show" control, further filters behind one button that says how many are in use, and the page's views as tabs at the right. It stays under the top bar while the list scrolls.
3. **The table**: dense rows that sort. A heading that sorts is a link; the column the list is in order by is in full ink with an arrow, and says which way to a screen reader (`aria-sort`). Where there is less room, on a tablet or on a laptop while the panel is open, the least needed columns are left out.
4. **Choosing a row** shows it in the frame's right panel without leaving the list: a click anywhere on the row, or its name, which is a link. Ticking rows chooses several, and the panel becomes the actions for all of them. "Select all N matching" covers every page of the list. The panel is there only while something is chosen or ticked: with nothing chosen the list has the pane's whole width, and there is no empty panel or button for one.
5. **What is chosen is in the address** (`?sel=`), so it survives a reload, works before scripts load for one row, and lets the panel's button carry the count while the panel is folded away. Another page of the list, another order or another filter starts with nothing chosen. Ticking rows does not fetch the list again.
6. **Every action is checked before it happens**, in the panel ("Check this change before applying it", with Apply and Cancel), and what happened is said above the list, with Undo where the change can be undone.
7. **The keyboard**: Tab reaches each row's tick box and name; from a name the up and down arrows move to the next row's name, and Enter chooses it. The row with focus shows the ring.
8. **An honest empty state**: when nothing matches the search or filters, the list says so and offers "Clear the filters". A list with nothing in it at all shows a designed empty state instead (`app/components/empty-state.tsx`): an icon, a title, one line saying what will appear there and why it is empty, and the one action that helps, such as Help requests' "Set up how people ask".
9. **Tablets**: choosing a row slides the panel over the list. Ticked rows leave a small bar at the foot of the list with how many are selected, Actions (which opens the panel) and Clear, so ticking several is not interrupted. The same bar shows on a computer while the panel is folded away.
10. **Phones**: the headings go and each row is two lines, its name over a line about it, with its status at the right. Each row is at least 56 pixels tall and is one thing to press (its name's link reaches over the whole row), and a tick box has a 44 pixel area to press. The page's main action (Add people, Add group, Enrol people) sits in a bar at the foot of the screen, above the menu bar, where a thumb reaches it; the room kept clear for focus counts it (`app/lib/scroll-room.ts`). The panel is a sheet that comes up from the bottom when a row is chosen, and goes when it is closed, which lets go of the row.

The frame gained three things for this: a page's `panel` is given the address's search part, so its count can follow what is chosen; a panel can say it is a sheet on phones (`sheet`); and a page can ask for its panel to open or be put away (`openFramePanel`, `closeFramePanel`), which changes nothing the frame remembers.

## A settings form

A settings page is one of the three kinds of page the look has. Every setting is a row with its control, nothing is saved until the person has seen the changes listed in words, and every save can be undone. Sign-in and sessions was the first page built this way and is the model for the rest (`sign-in-and-sessions.md`). The other pages of settings followed; "Which pages use it" below says how each does. Every page under Settings sits beside the list of pages described next.

### Settings' own list of pages

Settings has many pages, so it has a list of its own inside the main pane, at the left, 232 pixels wide. It holds the pages the administration menu holds under Settings, in the same three small groups (Your site; Access and privacy; Connected services, and From add-ons when an add-on adds a page), for the same person: a page the menu does not offer someone is not offered here. The page being shown has a quiet filled row and semibold words. Each row is an ordinary link to the page's own address, so choosing one changes the page beside the list. A page reached from a Settings page (a connection under Integrations) keeps the list, with the page it is reached from marked.

The list stays in view while the page scrolls, and its shade and fine line run the height of the pane. It is the only list of Settings pages: The administration menu holds Settings as one item, marked while any Settings page is shown, which opens the first Settings page (on a phone, this list) (DH8).

- On a tablet, and on a computer narrower than 1280 pixels, the list is 184 pixels wide. On a tablet its rows are 44 pixels.
- On a phone there is room for the list or the page, not both. A Settings page has Back to "Settings" above its heading, the frame's Back to the page's parent, leading to the list, and the list is then the whole screen, under the heading Settings. Which of the two is showing is in the page's address (`?list=1`), so it works before scripts load and the browser's Back returns to the page. A change not yet saved is kept while the list is looked at.

### Groups, rows and controls

The page is a single column, 640 pixels at most, of groups. A group is a quiet tile with a small heading, and a help hint beside the heading where one exists (`context-help.md`). A group may open with a line about itself, with anything longer behind "When you…" so the controls come first.

Each setting is a row: its name on the left with one line of help under it, and its control on the right. Where the row is too narrow for both, the control moves under the words. A row can have rows that depend on it, indented beneath it and shown only while the row above is on; hidden, they keep their values.

The control is the plainest one that fits the setting:

- a switch, for on or off;
- a stepper, for a number in even steps with its unit (a step down, the number, which can also be typed, the unit, a step up);
- a segmented choice, for one of a few;
- a list to choose from, for one of many;
- a text field, for words.

The switch, the segmented choice, the list and the text field are the look's shared controls. The stepper is this pattern's own.

### Changes not saved

Changing a control saves nothing. Instead:

- The row carries a small dot in the accent beside its name. A screen reader hears "Changed, not saved" as part of the control's description.
- A bar floats at the bottom of the pane: "2 changes not saved", Discard, and the pane's one main button, Review and save. Discard puts every setting back.
- The right panel is Changes. It lists each change in words, the setting's name and "7 days becomes 30 days", with Put back for each, then a line saying nothing changes for anyone until it is saved, then Save with the number of changes.

Changes is folded away when a settings page opens, on every width of screen, and its button in the top bar carries the number of changes. Review and save opens it and puts focus on Save. With the panel already open, Review and save saves. On a phone the panel follows the page, and Review and save goes to it. Enter in a field does what Review and save does, so nothing is saved that has not been listed. A change made back to what is saved is no longer a change.

Saving sends the whole form to the page, which saves through the configuration model as before: the same checks, one entry in the change history, and the audit log. Then the panel folds away and the bar says what was saved and that it is in the change history, with Undo. Undo puts the settings back through the change history, as Undo there does.

A save the site refuses changes nothing. The Changes panel says what needs changing, each row with a mistake says so under its control, and the changes stay as they were so they can be put right.

Leaving the page with changes not saved asks first: for a link inside the site, in the site's own pop-up, "Leave without saving?", with Stay, Discard changes and Save (Save saves, then goes on to the page chosen); when the tab is closed or reloaded, with the browser's own question. Sending the form never asks (`kanati-style.md`, "Asking first, or Undo").

### Before scripts load

The page is a form of ordinary controls, so it can be filled in and sent before its scripts load. It then has one button, Review and save, and the next page lists what will change, in the same words, with Save and Cancel. Rows that depend on another are all shown, as nothing could reveal them. The steps of a stepper, the dots, the bar and the Changes panel need scripts.

### Accessibility of the settings form

- The list of pages is a navigation landmark named "Settings" (the folded menu's own side panel is "Settings pages", so the two are told apart), with each group a list named by its heading and the page shown marked as the current page. Each group of settings is a region named by its heading.
- Every control is labelled by its row's name and described by its help, by "Changed, not saved" when it has changed and by its mistake when it has one. A stepper's two buttons are named "Less" and "More" with the setting's name, and its unit is part of the number's description.
- The count in the bar and what a save or undo did are announced as they appear. What a refused save found is announced, and focus moves to it. After a save focus moves to what the page says about it, next to Undo; after Put back it stays in the list; after Discard it returns to the form.
- Everything works from the keyboard in the order it is read. On a tablet or a phone everything to press is at least 44 pixels; on a computer at least 24.
- Nothing in the pattern moves, so there is nothing for reduced motion to stop.

### Which pages use it

A page whose job is to hold settings is a settings form. A page whose job is a list of records or a catalogue keeps its list, because adding, changing and removing a record are actions on that record, each with its own question where it had one; it is drawn in the same quiet tiles and dense rows, on a wider page (56rem). Each page's own record says what it shows.

Settings forms:

- Site and branding (`branding.md`, section 5): six groups, the first five each ending with its live preview under its rows. Pictures are changes like any other, sent with the form and stored only when the changes are saved; Check now, for a new version, sends a form of its own.
- Labels: a small group for each standard word, with the word for one and for many, and the sample sentence following the words as they are typed. Back to standard words empties every row, as changes to save.
- Help and support: each common question is a row, added and removed as changes; each way of getting support is a switch with its own settings beneath it while it is on.
- Data retention: the periods in three groups (learning, people, the site's own records), with the next clear-out as a group below.
- Install statistics: the two switches. Until the site's choices are first confirmed, Confirm these choices saves them as they stand.
- Skins: the skin cards are the one setting's control, and choosing one still shows the skin across the page at once. Adding and removing a skin stay actions of their own.
- An add-on's own settings, each a row; switching the add-on on or off, with its check, stays an action of its own.
- AI: the switch, the key and the model. A key typed is listed only as a new key, never in its own characters. Testing the connection and removing the saved key stay beside the form.
- Connect Claude: the switch for the whole site, for those who can change settings. The connections and how to connect stay as they are.
- Sell courses (part of Integrations): selling, the payment service's key and secret (listed only by their last four characters), prices and what buyers see before paying. Checking the connection and disconnecting stay among the rows, each sending a form of its own.
- People settings, Group settings and Notifications, with an email's own page and an add-on's email page. These are under People and Messages in the menu, so they have no list of Settings pages beside them. On People settings what each user type can do stays a grid of ticks, each tick counted and listed as a change, as rows could not keep each tick under its user type; your own user types stay a list. On Notifications each email's switch and the daily limit are changes like any other. Its other view, the email log, is a list on the list pattern ("The list pages"): there the right panel shows the email chosen, or Send again for those ticked, in place of Changes, and it is left as the person last left it rather than folded when the view opens. On an email's page the sample follows the wording as it is typed, and putting back the original wording lists it as a change.

A page that saves several parts of the configuration model in one save (People settings, Group settings, Notifications) saves each through its own part, each with its own entry in the change history. Undo puts them all back, newest first. Every part is checked before any is saved, or a part already saved is put back if a later one is refused, so a refused save changes nothing.

Kept as lists or with steps of their own, in the look's tiles:

- Terms and privacy: a group for each document and one for who accepted what. Publishing a new version keeps its own steps, as a published version is kept for good and may ask everyone to accept it again, which no Undo could take back.
- Profile fields: the list of fields, and the field being added or changed as a group of rows with switches, applied after its check as before.
- Add-ons, the catalogue and a published add-on's page.
- The Integrations home. A single connection's or webhook's page is a record being edited and keeps its own check before saving.

Learning record connections, Organisation sign-in, Tell other systems and Let other systems in are lists of records on the list pattern ("The list pages"), at the list's own width, with their actions in the panel beside the list. Learning record connections also sets forwarding to another record store: that is stored outside the configuration model, with no change history to undo it, so it is a form of its own under the list, drawn in the settings form's group and rows and saved by its own Save the forwarding settings.

### Building a settings page

The parts are in `app/components/settings-form.tsx`, with the stepper and the segmented choice in `app/components/forms.tsx` and the styles in `app/settings.css`. A page lists its settings once, each with its name and how its value reads in words; `useSettingsDraft` holds what has changed; `SettingsForm` draws the form, the bar and the Changes panel, with `SettingGroup`, `SettingRow`, `SettingDependents` and a control inside each row. The page's route handle gives the frame the panel (`changesPanel()`) and asks for it to start folded (`panelStarts: "folded"`). The page's action is unchanged: `intent=apply` saves, `intent=preview` answers a form sent before scripts loaded.

The page's action can list the changes to check before scripts load with `describeChanges`, from the same descriptions the browser uses, so both say the same words, and send the values again with `HiddenValues`. A control of a page's own (a colour, a picture, the skin cards) sits in a row with `useSettingControl`; several lines of text use `SettingTextArea` in a `wide` row, whose control takes the row's width under its words. A form that sends files says so (`encType`). A group's heading can keep a lasting id (`id`), for something that points at it, such as a step of a visitor tour.

The frame gained two things for this, open to any page (`app/lib/frame.ts`): `useFramePanel`, with which a page shows or folds its right panel and gives it a count that changes as the page is used, and `panelStarts`, for a panel that is only wanted now and then. A page with two views, only one of them a settings form, gives `panelStarts` as a function of its loader data, so only that view's panel starts folded: Notifications asks for it on its emails and not on its email log.

## The list pages

Every administration list, and the lists a group lead has, is built from the list pattern. Each page takes only the parts it has a use for, so nothing appears for show:

- **Tick boxes** only where the page already had actions for several rows at once. Elsewhere a row is chosen one at a time and the table has no tick column (`SelectTable` with `pick={false}`; its panel is made with `onePanel`).
- **The strip** only where each row has a standing that tells you where the whole list is (a lead who has signed in or not, a learner who is overdue or not). A log of what happened has no standing, so it has none.
- **Sorting** by the columns a person would put in order. A list whose loader has every row sorts them itself (`app/lib/list-sort.ts`); a long list read one page at a time sorts in its query, or, where its order is part of what it is (a log, newest first), keeps that order.
- **The panel** shows what the row holds that the table has no room for, and the row's actions, so the list is never left to read or act on one row. Actions that were checked before they happened still are; actions that happened at once still do, with the same warning where there was one.
- **The main button** of the page sits in the top bar, and is the one button in the accent. A form that was the page's second main button becomes a quiet one, or opens from the main button. The Integrations pages (Organisation sign-in, Tell other systems, Let other systems in and Learning record connections) are the exception: their add button sits in the page itself, above the list with a line saying what the list holds, and in the list's place while it is empty, with a sentence on what adding the first one gives the organisation. Beside the site's search, an add button there read as something for the whole site.

| Page | Tick boxes and actions for several | Strip | What the panel shows |
| --- | --- | --- | --- |
| Groups | Yes: the group lead's welcome, the members' welcome, export, delete empty groups | Where every group's lead stands: signed in, welcome sent, welcome not sent, no lead yet | The group's Ref No, lead, people and when it was added; Open full page, Edit and its actions |
| Courses, and its Templates view | No | Courses only: draft, in review, approved, live, archived | The course's state, live version, category, parts and last change; Open, Preview as learner and the course's other actions |
| Question banks | No | No | The bank's questions ready and in draft; Open and, while empty, Delete |
| A question bank's questions | No | Ready and draft | The question, its kind, topic and version; Open and Delete. With nothing chosen, the bank's own name, description and topics |
| Reviews | No | No | The round, who sent it and when, the date to review by, each reviewer's decision and the open comments; Open the review |
| Learning records | No | No | Everything recorded about the statement, with the statement itself |
| Change history | No | No | Every line of the change, who made it and when; Undo this change |
| Audit log | No | No | The entry in full |
| Notifications, Email log | Yes: send again | Sent, waiting and failed in the period | What happened to the email, its likely cause, the email as sent; Send again and Correct the email address |
| Your feedback | No | No | What was sent in full, and Kanati's reply |
| Progress resets | No | No | The reset or extra attempt in full; the earlier record or the attempts |
| Categories and tags | No | No | How many courses use it; Rename, Move up and down, Merge into and Delete |
| xAPI connections | No | No | The connection's key, what it may do, when it was made and last used; End the connection. Forwarding is a form of its own under the list |
| A group lead's people (`/manage`) | Yes: enrol on a course, the welcome email, a sign-in link | No | The person's courses, what is overdue, their welcome email; Open full page and their actions |
| A course's Learners | No | Not started, in progress, due soon, overdue, complete and left | The learner's status, progress, due date and how they were enrolled; the due date, another attempt and Remove |
| Help requests | No | No | The question in full and where it was asked from; Open and answer |
| Purchases | No | No | The purchase in full; View in Stripe and the person's page |
| Webhooks, Single sign-on, Let other systems in | No | No | What the card showed: its state, its details and its actions |

A group lead's Courses and progress is a report, not a list: it is drawn by the report view that Reports shares, and moves to the look with Reports.

## Detail pages

A detail page is the third kind of page the look has, beside the list and the settings form: one thing, shown whole in the main pane. The pages built this way are a person (an administrator's and a group manager's), an exam attempt, a group, a group manager's Add several people (their group's people are a list, "The list pages"), a question in a bank, the imports (people and groups, and a bank's questions), the reports and Exam integrity (an administrator's and a group manager's), a help request (staff's; the learner's own opens over Help, `kanati-style.md`, "Small pages over their page"), Claude's Check before saving, a course's Package checks, the Package check rules, and the pages that say something is not there (the error page and a page not built yet).

### What a detail page holds

1. **The top bar names it.** The bar's heading is the thing itself (the person's name, the group's name, "Check before saving"), with one quiet line beside it saying where it stands or where it fits (a person's user type and groups, a request's status, the report shown). It is the page's one main heading. On a phone, where the bar is not shown, the page opens with the same heading and line.
2. **Its actions are in the top bar.** Quiet buttons first, then the one main button in the accent, at the right: Enrol on a course for a person, Edit group details for a group, Save for a prepared change. What is used less goes behind More. On a phone the same buttons are under the page's heading, each at least 44 pixels high, wrapping onto more rows. A form in the bar sends to the page shown, and a refusal is shown inside the pop-up it came from, as one in the page would be. Actions that work on part of the page stay with that part: the reply to a help request under its messages, Save question at the foot of the editor, and each step of an import with its step.
3. **The summary.** Under the trail: a neutral mark (a person's initials, or an icon for anything else), a line or two about the thing, and its key facts as name and value rows under fine lines, the same rows the list pattern's right panel uses, in two columns where there is room. A link in a fact leads to the thing it names (a person's group).
4. **The figures.** Where the page has figures, they are identical tiles in a row, each with its label, one big number and, where the figure can be drawn, a small picture of it: the dashboard's tiles and figures (a split bar with a key in words, a ring, a half ring). A count of what is overdue or failed is red when it is above nought; nothing else in a tile is coloured. The tiles are a list named Figures (Totals in a report or an import), so a screen reader can count them. Two share a row on a phone.
5. **The sections.** Everything else is in sections: a small heading in capitals (11 pixels), then dense rows or a table under fine lines, on the same inset as the summary. There are no stacked cards. A page with views (a person's Overview, Performance, Activity, Emails and Notes and record; the reports) shows them as the shared segmented control made of links.
6. **What removes or resets is kept apart.** Deactivate a person, Reset progress, Remove from a course and Delete an account are last, under a fine line, in red words. Deactivate can be undone, so It is done at once and the page offers Undo, which reactivates the person (`kanati-style.md`, "Asking first, or Undo"); Reset asks for a reason in the browser's own box, as before; Delete asks the person's email address to be typed. Remove from a group is checked before it happens, as before.

### What each page shows

- **A person**: the bar has Send a sign-in link, Edit, More (View as learner, the user type, and Deactivate kept apart) and Enrol on a course. The summary has their email address with Copy, Status, User type, Groups, Joined and Last signed in. On Overview the tiles are Courses (split into finished, under way, not started and overdue), Overdue, Average exam score (a half ring), Time learning in the last 30 days and CPD hours this year; then Courses, Certificates and Details. A group manager sees the same page with only their own actions: Send a sign-in link and Enrol on a course, or on their own record Send a sign-in link alone.
- **An attempt**: the bar names the person and the attempt, with when it was handed in and its result; tiles for the score and the questions right; then what happened during it and each question with the answer given and the right answer.
- **A group**: the summary has the group lead, Ref No, how people join and whether someone may be in more than one group; tiles for the people (split by user type) and the managers; then How people join, Who manages this group, Add people to this group and the people in it.
- **Reports**: Export to spreadsheet and Download for AI are in the bar and follow the filters chosen; what making the spreadsheet did is said under the report's heading. The Overview's totals are tiles, with a ring for the completion rate and a half ring for the average score. Exam integrity has tiles for the attempts flagged, those to review and the free retakes offered.
- **A help request**: who asked and its status in the bar, with Close this request for staff; the summary says where it was asked from, with links to that page and to their record; the messages are rows, a reply set in from the left; the reply box follows with Send.
- **Check before saving**: the bar has Cancel and Save while the change is waiting.
- **Package checks**: Package check rules in the bar; tiles for the packages, those that passed every check and the findings to fix; each package a section with its findings as rows and its test run.
- **The error page**: one neutral pane on the window with the site's name, what happened, Go to your home page (the main button) and Go back.

### Accessibility of detail pages

- The bar's heading is the page's only main heading on a computer or a tablet, and the phone's own heading the only one on a phone; the other is not shown and not read.
- The summary is a region named for the thing ("About Lee Learner"), each section a region named by its heading, and the figures a list.
- Every figure drawn in a tile has its words for a screen reader, and every split bar a key in words, so nothing rests on colour.
- Words wrap rather than run out of their box; on a phone there is one column and nothing scrolls sideways except a wide report's table, inside its own box.
- The figures draw themselves once, and not at all with reduced motion.

### Building a detail page

The parts are in `app/components/detail-parts.tsx` and the styles in `app/detail.css`: `DetailPage`, `DetailSummary` (which uses the list panel's `PanelFacts`), `DetailFigures` and `DetailFigure` (which hold the dashboard's `Big` and its figures), `DetailSection`, and for the bar `usePageAction` (the page's answer to the last form sent) and `usePageAddress` (where a form in the bar sends). The route's handle sets `frame.title: "heading"`, `name`, `sub` and `actions`, and the page gives the same actions to `PhoneHead`. A card from an earlier page that sits inside a detail page is drawn as a section.

## Accessibility

- The skip link goes past the menu and the bar to the page. The side menu is the "Main" navigation landmark, the right panel a complementary landmark with its own name, the trail the "Breadcrumb" landmark.
- The menu button and the right panel's button say whether what they control is open (`aria-expanded`) and name it (`aria-controls`). A folded panel is out of the Tab order and hidden from screen readers. The part of the panel that scrolls takes focus, so the keyboard can scroll it whatever it holds.
- Appearance shows a word for each choice (Light, Auto, Dark), and each choice's full name for a screen reader holds the word shown ("Auto: match this device").
- Focus is always ringed, 2.5 pixels in the accent, inside rows that are clipped at their edges.
- Words pass 4.5 to 1 and marks 3 to 1 on every shade of the base, in light and dark, with the product's blue, with an organisation's colour and with each built-in skin.
- With reduced motion, from the device or the site's own setting, nothing in the frame slides or fades.
- Nothing in the frame has a fixed width that words can spill from: names wrap, and sizes that hold words are in rem.
- In a list, a chosen row says so (`aria-selected`), a segment of the strip says whether it is pressed, a heading that sorts says which way, and the check before a change is announced when it appears. Everything to press is at least 24 pixels, or has that much clear space round it.

## What has not moved yet

The frame was the first part of the look, and every page has the new controls (above). The administration dashboard was the first page moved to it (`dashboard.md`), with the right panel as its "Actions". People and every other list are on the list pattern ("The list pages"), and the pages of settings are settings forms ("A settings form"). The course view keeps its own full-screen frame and has moved to the look (`course-view.md`, sections 4, 4a and 12). The review screens have moved too: reviewing a course is drawn in the course view's frame, and the Reviews page and the round report are in the look (`course-reviews.md`, "The review screen"). The course builder has its own full-screen workspace and has moved to the look too (`course-builder.md`, section 16), with its start screen and drafts page inside the frame, and has the functions its design added: the course map, Guided and Full, the media library, the coach, versions and Compare, and media inside a page (sections 17 and 18). The learner's pages, the account pages and the signed-out pages have moved (`learner-design.md`, section 9). The detail pages have moved ("Detail pages" above). Other pages keep their earlier cards, headings and layout inside the frame until each is moved.

## Who can and cannot

- Every signed-in person can see the next-gen frame, lists, settings forms and detail pages; the look gives nobody a page they cannot open, and each role is refused the administration pages it does not have. Tests: D3, D1.
- Someone who can open a Settings page sees Settings' own list beside it; the list holds only the pages that person may open, so a content manager sees Integrations and cannot reach any other Settings page from it. Tests: CX2.
