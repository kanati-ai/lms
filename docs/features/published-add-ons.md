# Published add-ons

Once Kanati has approved an add-on or skin, it is sealed and published on a signed list. Every site shows the list on the Catalogue tab of Settings, Add-ons, and administrators add from there.

The Catalogue tab is there only while the hosting has add-ons and skins on (`KANATI_ADDONS=on`; `add-ons.md`). The daily check reads the list either way, and nothing from it is shown while they are off.

How add-ons made by others are sent in, checked, listed as Community and approved: `sending-add-ons-in.md`. An approved one is published with the commands below.

## 1. Publishing (on the maker's computer)

A site folder below is the folder holding a site's `wrangler.jsonc`, as for `release.ts site`: the site's own folder, for the development site as for a live one. The site must serve a list (`ADDON_LIST_SERVE` set to `on` in its `vars`).

| Command | What it does |
| --- | --- |
| `npm run addon:publish -- <folder> --site <site folder> [--notes "…"]` | Checks the approved folder's `addon.json` with the product's own checks (and a skin's readability), packages and seals it, and adds it, or its newer version, to the list |
| `npm run addon:withdraw -- <id> --reason "…" --site <site folder>` | Takes it off the list, recording when and why |
| `npm run addon:list -- --site <site folder>` | What is published and what is withdrawn |
| `npm run addon:test-list -- --site <site folder>` | A test list for a development site: the tests' example add-ons and skins, signed with a test key |

- None of them changes the product's version, its changelog or its release list. Sites see a change with their next daily check, or at once with Check now.
- The list is signed with the key that site checks it with: Kanati's key (`~/.config/kanati-lms/release-signing-key`, or `RELEASE_SIGNING_KEY_FILE`) unless the site's `vars.ADDON_LIST_KEY` names another. The test list uses `~/.config/kanati-lms/test-addon-signing-key` (or `ADDON_TEST_KEY_FILE`), made on first use. The command checks the key before writing anything, so a test list can never overwrite the real one.
- `--out <folder>` writes to a folder instead of a site's storage; `--key <file>` names the signing key.
- A newer version keeps the notes of those before it. The same version again changes nothing if its files are the same, and is refused if they are not. An older version is refused. A withdrawn add-on published again is no longer withdrawn.
- A folder is refused if its description file fails a check (the field is named), a skin's words are not readable, a file is a link to something elsewhere, a name is not plain, or its entry or screens file is missing.

## 2. What is served

- `/add-ons/list.json`: the signed list. `/add-ons/packages/<author>_<name>_<version>.json`: each package. Both come from the site's own file storage (`published-addons/`), and only when `ADDON_LIST_SERVE` is `on`; any other site answers Not found. The site's file address (`/files/…`) never serves them.
- The list is cached for five minutes, a package for good.
- The list and each package carry the maker's signature: the list over its canonical form, a package over its exact bytes, each after words of its own so that one kind of signed file never passes as another.

## 3. Re-testing at every release

Each release retests every published add-on before it changes anything. Each published add-on and skin is checked against the new version:

1. its `worksWith` includes the version;
2. its package is there and matches its seal;
3. its description file passes this version's checks, and a skin's words are readable;
4. an add-on with code builds into the product as it is now, through the same build checks as a site's add-ons (`scripts/addon-retest/`), with any tests it ships (`*.test.ts` or `*.test.tsx`).

Each that passes is recorded as tested with the version. Each that fails is flagged with the version and the reason, and the release output names it. From that version on, sites cannot add a flagged one, and the Catalogue tab says why. `KANATI_ADDON_LIST_SITE` (in `.env.local`) names the folder of the site that serves the list; with none set, the release goes ahead only if nothing is published, and stops otherwise.

## 4. On every site

### Reading the list

- With the daily check for new versions (`docs/features/updates.md`), under the same switch, Check for new versions. Check now, on Site and branding or on the Catalogue tab, reads it at once whether or not the switch is on.
- The checked list is kept in the site's own state (`site_state`, `addons.published`). Opening the Catalogue tab reads nothing from anywhere.
- The request asks for the list only, with no cookies and nothing about the site.
- A list without the maker's seal, one that cannot be reached, or one that is too big is not used. The reason is shown on the Catalogue tab, and the list found last time is kept. A list read from a different address is not kept as this one's.
- `ADDON_LIST_URL` and `ADDON_LIST_KEY` point a site at a test list. With neither, or either unusable, the site reads Kanati's list (`https://lms.kanati.ai/add-ons/list.json`) with Kanati's key. Plain http is accepted only on the site's own computer.

### The Catalogue tab (`/admin/add-ons/catalogue`)

Between On this site and Skins, for people who can change settings.

- When the list was last read, why a read failed, and Check now. A site reading a test list says so.
- Search, and the kinds from the design: All, Skins, Course blocks, Reports and panels, Connections, For learners. An add-on counts as a course block for `course.block` or `course.look`, a report or panel for `report` or `dashboard.panel`, a connection when it sends anything off the site, and for learners for `page.learner` or `record.action`.
- A card for each published add-on and skin, in order by name: its icon, name, maker and version, its summary, Verified, what it adds, and one line: Works with this site, Won't work with Kanati LMS x, On this site, In Skins on this site, or On this site at an older version.
- Withdrawn ones are not shown.

### One entry's page (`/admin/add-ons/catalogue/<id>`)

- Its name, maker, version and licence; Verified; the versions of Kanati LMS it works with; when it was updated.
- What it adds; what it needs, in the product's words, and what it sends, flagged, with Nothing else; Checks it passed (approved by Kanati, its description file, sealed by Kanati, and works with this version, re-tested with the version a release last tested it against, or why it does not work); its versions with their notes.
- **Add to this site**:
  - A skin: Check before adding says it holds no code, gets no access and sends nothing, and is added to Skins without being chosen. Add to Skins downloads the package, checks the seal, checks the skin as any skin file with the site's own colour, and adds it through the settings, so it is in the change history with undo. In Skins it is marked From the catalogue. Added again, nothing changes; a newer version replaces the one there.
  - An add-on with code: Added with a guided update explains that a running site never loads code, what Claude will do, and gives the words to ask Claude with ("Add the published add-on <id> to this site."), with Copy the words.
  - Already on the site, the button leads to it. One that does not work with this version says why, and cannot be added.
- A demo administrator can read the pages; adding is refused with the demonstration site's message.

### Adding an add-on with code (`npm run update:site -- add <id>`)

Part of the guided update (`docs/install.md`). It reads the list (`ADDON_LIST_URL` and `ADDON_LIST_KEY` as above), checks the seal on the list and on the package, refuses a changed copy before anything is written, and puts the add-on in `addons/<author>--<name>` exactly as sealed. An earlier version it replaces is kept in `.kanati-addons-before/` until the update has passed. It refuses a withdrawn add-on, a skin, one that does not work with the release the site runs, one not on the list, and a folder already holding something else. The usual backup, update and checks follow; the add-on arrives switched off.

### Withdrawn

A site with a built-in add-on or a skin that has been withdrawn shows one item in Actions, for people who can change settings: "1 add-on on this site has been withdrawn", with each one's name, when and why, and what to do (switch it off and have it taken out with a guided update, or choose another skin and remove it). The weekly summary says it in words.

## 5. The development site

The development site's own settings point it at a test list it serves itself, signed with the test key on the maker's computer. `npm run addon:test-list -- --site <its folder>` writes that list (the example add-ons `everything`, `asks-little` and `too-old`, and the example skins in `tests/fixtures/skins`) to the site's storage.

## 6. Differences from the approved designs

- The Verified only switch, Community entries and the security, accessibility and licence rows of Checks it passed came with sending add-ons in (`sending-add-ons-in.md`). An add-on Kanati publishes itself, not sent in, shows only approval, the description file, the seal, and the version check or re-test.
- The Catalogue tab is a page of its own, like the other tabs.
- An add-on's icon is its first letter, as on the other Add-ons pages.

## Who can and cannot

- Someone who can change settings can read the Catalogue tab and add a published skin; a learner cannot open the Catalogue pages, and a demo administrator can read them but cannot add anything. Tests: BR19.
- A site can add only what Kanati published sealed; a copy changed since it was sealed is refused, and an entry still waiting for review cannot be added by any site. Tests: BR17, BQ2.
- Anyone can read the published list and packages at their own address, where the site serves them; they cannot be fetched from the site's file address. Tests: BR6.
