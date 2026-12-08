# Skins

A skin changes how the whole site looks and holds no code.

Skins exist on a site only while its hosting sets `KANATI_ADDONS=on`, with add-ons (`add-ons.md`, Switched on by the hosting). Off, the default, the standard look is drawn whatever skin is saved, and the saved choice is used again once the switch is on.

## What a skin sets

- Two sets of colours, for light and for dark: the page, cards, words, grey words and edges.
- Panels: glass (a see-through menu and top bar) or solid.
- Corners: round, soft or square.
- Shadows: soft or flat.
- Fonts for headings and for text: system, serif or rounded.

The site's own main colour, logo and wording, set on Site and branding, always stay on top of a skin. A skin never holds the main colour.

A skin is the third of the look's four layers (`next-gen-look.md`): the fixed rules, then branding, then the skin, then add-ons. Its colours fill the neutral base. The page colour is the window and the panes, the card colour the tiles and cards, the words and grey words the ink, and the edge the fine lines between panes. Glass panels make the side menu and the top bar the card's colour, part see-through; solid panels take the see-through out. The frame keeps its shape under every skin: the side menu, the top bar and the right panel meet the window's edges, so corners reshape what floats (menus, the phone's bottom bar) and the shared parts, not those.

## The built-in skins

| Skin | What it is |
| --- | --- |
| Kanati Glass | The standard look. It changes nothing: a site on Kanati Glass is drawn exactly as the style sheet says, on the neutral base with a see-through top bar. |
| Kanati Solid | The same colours and layout with solid panels: the menu is the window's colour, the top bar and the phone's bars the pane's, and the panels that float out of them the card's, with nothing showing through. |
| High contrast | White page and cards with black words in light, black with white words in dark; grey words almost as strong as the main words; black or white edges; no shadows; solid panels; soft corners. |

They are defined in `app/config/skins.ts`. A new site starts on Kanati Glass.

## The Skins page

Settings, Add-ons, the Skins tab (`/admin/add-ons/skins`), for people who can change settings. In the menu's terms a skin is an add-on, so Skins is a tab of the Add-ons pages (`docs/features/add-ons.md`) and has no menu item of its own; the trail reads Settings › Add-ons › Skins, and the page's earlier address, `/admin/skins`, leads here.

The choice of skin is a settings form (`next-gen-look.md`, "A settings form"), drawn in the look's quiet tiles with more width than a form of rows, as the cards need it.

- **Choose a skin.** The one setting, "The skin the site uses". Each skin is a card with a small drawn window in that skin's own colours and shapes, its name, who made it, a label (Built in, Your own, or From the catalogue) and one line about it. Choosing a card shows the skin across the whole page at once, menu and top bar included. Nothing is saved by choosing: a skin other than the saved one marks the setting with a dot, the bar at the foot of the page says "1 change not saved" with Discard and Review and save, and the Changes panel says "Skin: Kanati Glass becomes High contrast" with Put back. Choosing the saved skin again is no change. Leaving the page with a choice not saved asks first, and puts the saved skin back.
- **Readability with your colour.** Four checks for the skin chosen, each with its contrast figure. They change as a skin is chosen.
- **Your own skin.** How to make a skin opens a short guide with an example file to copy. Add a skin file takes a skin description file, checks it straight away and, if it passes, adds it to the cards. A site can hold 10 skins of its own. A skin of the site's own can be removed, but not while the site is using it. Adding and removing are actions of their own, said above the page with Undo, apart from the form.
- **Save**, in the Changes panel, keeps the chosen skin for everyone straight away; the page itself was the preview. The bar then says what was saved, with Undo. Each save, each skin added and each skin removed is one entry in the change history, in plain words ("Skin: Kanati Glass → High contrast"), and can be undone there or with Undo on the page.
- Before scripts load, each card sends the form with its own skin, and the next page lists the change with Save and Cancel.

A demo administrator on a demonstration site can open the page and try skins on it, but cannot save, add or remove one.

## Readability

A skin cannot be added, chosen or saved unless it passes every check, in light and in dark (WCAG 2.2 AA). The figure shown is the lowest found, rounded down.

| Check | Needs | What is measured |
| --- | --- | --- |
| Words on buttons and the current menu item | 4.5 to 1 | The site's main colour against the text colour chosen for it |
| Words on cards and the page, light and dark | 4.5 to 1 | The skin's main words on the page, on cards, on the menu and top bar, and inside fields |
| Grey words, light and dark | 4.5 to 1 | The skin's grey words in the same four places, and on the track of tabs and segmented controls on the page and on cards, where a choice not chosen is written in grey |
| Edges of fields and buttons | 3 to 1 | The edge of a field against the card and the page |

- A skin's edge colour is usually soft, for the hairlines between rows. The edge of a field is that colour when it already stands out by 3 to 1; otherwise the site uses the first shade from it towards the skin's main words that does.
- On glass panels, words are checked on the card's colour laid over the page at the strength the glass is drawn.
- With a built-in skin that gives no colours of its own, the checks run on the neutral base: the pane, the card, the side menu and the inside of a field. The site's colour does not change them.
- A skin's light colours must have dark words on a light page, and its dark colours light words on a dark page.
- The same rules are part of the configuration model, so a skin that breaks them cannot be saved by any route, Claude's included. A stored skin that no longer passes is not used: the site falls back to Kanati Glass.

With a skin's own colours, the site's main colour for links and marks, and the green, amber and red of status words, are each moved towards the skin's main words only as far as needed to be read on the skin's page, cards and panels.

## Skin files

A skin description file is `addon.json` with `"kind": "skin"` (`docs/add-ons/description-file.md`). It is refused, with the reason, when:

- it is not JSON, describes an add-on, has a field that is not a skin's, or leaves one out;
- its id starts `kanati/`, which is kept for the built-in skins;
- it names a font file (`.woff2`): font files in skins are not supported yet, only system, serif and rounded;
- its colours are the wrong way round for light or dark, or fail a readability check, in which case the check and its figure are named;
- the site already holds 10 skins of its own.

Adding a file with the id of a skin already on the site replaces that skin.

## How a skin reaches the page

- The configuration model has a `skin` section: the id of the skin chosen and the site's own skins, each a whole checked description file. It changes only through the same route as every other setting, so each change is recorded with who made it and can be undone.
- `siteLook` (`app/config/skins.ts`) turns the chosen skin and the site's colour into attributes on the page (`data-k-colours`, `data-k-panels`, `data-k-corners`, `data-k-shadows`, `data-k-headings`, `data-k-text`) and tokens for the two sets of colours (`--k-sk-…`). `app/root.tsx` puts them on every page: administration, learner pages, the course view and the signed-out pages.
- `app/app.css` ("skins") reads them. Each rule applies only when its attribute is there, so with Kanati Glass none applies.
- Corners reshape the main shared parts: cards, buttons, fields, the rows of the menu and the panels that float out of it, the phone's bottom bar, chips and tags. Smaller parts keep their own shape.
- No colour wash lies behind any skin: the base is neutral, and the site's colour is the accent only.

## Not built yet

- Skins sent in by other people (no Community skins). Skins Kanati has published are added from the Catalogue tab of Add-ons and marked From the catalogue (`docs/features/published-add-ons.md`).
- Font files in a skin.
- A check that a skin's `worksWith` range includes the version the site runs.

## Who can and cannot

- Someone who can change settings can choose, add and remove skins and undo a change of skin; a learner cannot open the Skins page. Tests: BP19, BP13.
- A demo administrator can try skins on the page; they cannot save, add or remove one. Tests: BP19.
- A skin can change only how the site looks; a skin file that fails the readability rules, holds a font file or anything unknown cannot be added, and Claude cannot add or change a skin. Tests: BP16, BP13, CF5.
