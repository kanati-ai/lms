# The documentation system

It builds on the guide format of `training-and-guides.md`, which it leaves unchanged.

## 1. One source, four places, six levels

Every guide, reference and developer page comes from this repository, filed by feature. It is published to four places:

- **Help in the LMS**: the guides, in Help, Guides and the Help panel, in the organisation's own words (Labels).
- **Public help** (kanati.ai/help): a static site built by `npm run docs:site`, in the standard words.
- **The API reference**: part of the public help site, made from `docs/api/openapi.yaml`.
- **GitHub**: the repository itself, for everything, including the developer pages.

Each page is written for one of six levels of reader:

1. Learners: quick answers and how-tos.
2. Staff (group managers, course authors, reviewers, reporters): how-tos and explainers.
3. Administrators: set-up guides, how-tos, and reference for every setting.
4. IT and security: install, hosting, updates, security, data protection, accessibility.
5. Integrators: the API reference, webhook events, sign-in set-up.
6. Contributors: architecture, decisions, feature specifications, tests.

## 2. The map

`docs/map/` holds one YAML file per feature, named after its id. Each file holds:

- `id`, `name`, `area` (one of the areas in `scripts/docs/model.ts`, such as people and groups or the four integration areas) and a one-line `summary`;
- `integrations`: true for a feature in the Integrations package, which is every feature in the four integration areas and no other;
- `roadmap`: the numbers of the roadmap items the feature delivers (section 8), or an empty list;
- `code`: globs from the repository's root for the code the feature covers, so a change can be traced to its pages;
- `screens`: each administration page of the feature (by its address in `app/routes.ts`) with the guides its Help panel opens on, or a `gap` saying which guide it still needs, or `none` saying why it needs none of its own (a page an add-on adds);
- `levels`: for each of the six levels, `not-applicable`, or the `pages` that exist with a `gap` line when something is still needed.

A page is one of:

- `guide`: an in-app guide's reference, such as `ADM-PEO-HT-03` (`app/guides`);
- `doc`: a file in the repository, optionally with `#heading` (the heading's link name, as GitHub makes it);
- `api`: an operationId or webhook event in `docs/api/openapi.yaml`;
- `website`: a page's path on the Kanati LMS website, such as `/install/`;
- `tests`: a section of the test plan, such as `CO`.

Each page says where it is `published`: `in-app`, `help-site`, `api-reference`, `github` or `website`. The map is filed from what exists: a page is listed only when it is there, and anything missing is a gap.

## 3. The glossary-and-variables register

`docs/glossary.yaml` holds every term on the screens and in the guides. Each entry has:

- `id`, the `plain` name people see, the known `technical` term (null when the plain name is the term) and a one-line `meaning`. Integrations keep both, as decision 0047 put them on screen: Organisation sign-in with single sign-on, Let other systems in with API keys, Tell other systems with webhooks, Your own Claude app with Connect Claude.
- `variable`: the Labels key (`app/config/labels.ts`) when an organisation may use its own word, with who may change it; otherwise null. Today the variables are the six Labels words: group, group lead, learner, course, certificate and exam.
- `avoid`: words that must not be used for it, matched as whole phrases, ignoring case.
- `integrations`: true for a term of the Integrations package, with `reveals`, the words that would give it away on a public page, when its own names are everyday words (Key, Connection).
- `appears`: where it is used, as screen addresses or files.

The public help site has a Words used page made from the register, without the Integrations package's terms.

## 4. The checks

`npm run docs:check` runs in the local checks and in GitHub's checks. It fails when:

- a feature has no map file: a feature specification in `docs/features` that no map file names, or a page of the route table whose file is in no map file's `code`;
- a map entry points at a page that does not exist (a guide, file, heading, API operation, webhook event, test plan section, or a website page when the website's folder is on the computer), or a `code` glob matches nothing;
- a guide's reference is not in the map, or a guide is filed under a level that is not its reader's;
- an administration screen is in no map file's `screens` (or in two), or its route handle names different guides from the map;
- an `avoid` word appears in screen text (the strings and words in `app/routes`, `app/components` and `app/integrations` page files) or in a guide;
- a Labels word has no term, or a term appears at a place that does not exist;
- a public output would include anything from the hidden package: a package page published to the website or in the LMS, a package page or the API reference in the default help site, or the words that reveal a package term anywhere in the default help site, which the check builds in memory to look;
- a guide of the Integrations package is filed in a core feature, a core guide is filed in a package feature, or a core page's handle or a core help hint names a package guide (section 9).

It reports, without failing:

- every known gap, by level, and the administration screens without a guide;
- code changed under a feature's `code` with none of its pages touched. It compares with main from another branch, or with the previous commit on main; `-- --base <git ref>` picks another point.

Website pages are checked when the website's folder is on the computer and named by `KANATI_WEBSITE_DIR`; otherwise the report says they were not checked.

When the roadmap's folder is on the computer (section 8), it also fails when:

- a roadmap item that is done or part built belongs to no feature;
- an item, built or not, is in two features' `roadmap` lists;
- a feature names a number that is not an item on the roadmap.

and it reports each item not built yet (not built or moved) with the feature it will extend, if one is named. Without the folder, as on GitHub, nothing about the roadmap is checked and the report says so.

### How gaps get closed

A gap is closed in the change that writes the page:

1. Write the page in its usual place: a guide in `app/guides`, or in `app/integrations/guides.ts` for the Integrations package (a how-to is then carried out by `tests-screens/guides.spec.ts`), a document in `docs/`, an operation in `docs/api/openapi.yaml`.
2. In the feature's map file, add the page under its level with where it is published, and remove the `gap` line, or shorten it to what is still missing.
3. For a guide for an administration screen, name it in that page's route handle (`guides` in `app/lib/frame.ts`) and replace the screen's `gap` in the map with `guides`.
4. Run `npm run docs:check`: it fails until the map, the handle and the page agree, and the gap leaves its report.

A new feature adds its map file in the same change as its specification. New screen words that would be confused with an existing term go in the register, with the words to avoid.

## 5. The public help site

`npm run docs:site -- --out <folder>` builds the public help area as static files:

- the in-app guides for levels 1 to 3, in the standard words (never an organisation's Labels), with their step pictures from `public/guide-pictures`;
- the IT pages the map publishes to the help site at level 4 (`docs/install.md`, the pages in `docs/it/`, the install statistics fields, the accessibility statement and how AI is used);
- the integrators' pages at level 5: those in `docs/integrators/` (a first add-on, the learning record store), and the API reference made from `docs/api/openapi.yaml`;- a page for each level, grouped by area, a Words used page, and a search that runs in the browser from an index built with the site.

Each page shows the version from `package.json`. It is in British English, follows the website's look (dark and warm orange, with a light version, chosen by the device or by its Dark and Light button), meets WCAG 2.2 AA in both, fits a phone, and loads no outside scripts, fonts or styles. Links between pages are relative and name each page's file, so the site works from any address, such as kanati.ai/help, and straight from the folder.

The Integrations package's pages (its in-app guides in `app/integrations/guides.ts`, shown in the LMS only while the package is on, and written documents in `docs/integrations/`) and the API reference are built only with `--include-integrations`, and the check proves the default build holds none of them. Without them, the integrators' level is described as making add-ons and the learning record store's addresses, so its line gives nothing of the package away. Building the site does not publish it.

## 6. Help that knows where you are

An administration page's route handle can name the guides for that screen (`guides` in `app/lib/frame.ts`). On such a page the top bar's Help button, "Help for this page", opens the Help panel beside the page instead of going to Help, with **Guides for this page** first, then the common questions, Ask for help, the other ways to reach a person and All of Help. The guides listed are those the person may see, in the organisation's words; each opens in full at the top of the panel, with its video if it has one, so the person stays on the screen and nothing on the page is lost. "Open the guide with its pictures" there opens the guide's own page in a new tab. Other pages keep the Help and support link.

Every page in the frame also has "Need help?" at its foot, which opens the same panel, and help hints from their own registry (`docs/hints`) beside the tricky parts of a page, checked by the same `npm run docs:check` (`context-help.md`).

Every administration screen names its guides, apart from the screens whose readers are course authors and reviewers rather than administrators (the question banks, a course's drafts from Claude and Reviews), which the map lists with the guide they still need, and an older address that only forwards to a course's preview. The Integrations package's screens name the package's guides (section 9).

## 7. The documentation map page

`npm run docs:map -- --out <file.html>` writes one self-contained page: every feature against the six levels, each cell done, a gap, not applicable or hidden until release (the Integrations package), with its pages and where each is published, the counts, the gaps by level, and filters by area and by gaps or the package. It works on a phone and in light and dark, and needs nothing from outside the file.

When the roadmap's folder is on the computer, the page has a second view, **Roadmap features**, on a tab beside the feature view (`#roadmap` in the address opens it). It lists every roadmap item with its words and note, its phase and status, the feature it belongs to and that feature's six levels coloured as in the feature view; an item not built yet shows "Not built yet" instead, with the feature it will extend if one is named. At the top are the counts of items done, part built, not built and moved, and how many built items have every level that applies documented (no gap at any level; the Integrations package counted as if released). Filters choose a phase, a status, or built items with or without a documentation gap. The item words come from the roadmap's folder as the page is made, so the page is kept beside the roadmap and never in this repository.

## 8. The roadmap

The product roadmap is kept outside this repository, in a private folder: `items.json` holds each item's number, phase, area and words, and `status-p1.json`, `status-p23.json` and `status-extra.json` hold its status (done, part, not or moved) and a note. Where two files give an item a status, the later file's counts, and the check notes it; an item with no status counts as not built.

The tools read it only when it is there, from the folder named by `KANATI_ROADMAP_DIR` and from nowhere else. Settings that name folders on the maker's computer go in `folders.local`, which is never committed. A folder without `items.json` is treated as no roadmap. The core never depends on it, and only item numbers are written into the map: item words can name a customer, so they appear only on the documentation map page.

Each item that is done or part built belongs to exactly one feature: the one whose specification and code deliver it, judged from the item, its note and the feature specifications. Where part of an item is built in one feature and the rest would come in another, it belongs to the feature that holds what is built today. An item not built yet is listed in the feature it will extend when that is clear, and otherwise in none. A built item that fits no feature means the map is missing a feature: add its map file, with its levels filed from what exists.

## 9. The Integrations package's guides

The package's guides for administrators are written now and kept out of sight until the package is released. They live in `app/integrations/guides.ts`, apart from the core guides, with references of their own (`ADM-INT-…`):

- In the LMS they are listed in Guides, opened, found by search and offered in Help only while the hosting's switch is on (`siteGuides` in `app/server/guides.server.ts`). Only the package's own pages, which answer "Page not found" while the switch is off, name them in their handles, and only the package's help hints link to them. The getting-started courses are made from the core guides alone.
- In the map they are filed in the package's features, published to `help-site` only, so the default help site holds none of them and a build with `--include-integrations` holds them all. They are never listed as `in-app`, since the check keeps every package page out of the LMS's public outputs.
- Their how-tos are carried out on the sample academy in a run of their own with the package switched on: `KANATI_INTEGRATIONS=on npm run screens -- guides.spec.ts`. The core how-tos run only with it off, so no core guide's picture shows the package. Since 1.0.0-beta.4, when the package was switched on for every site, their steps have pictures like the core how-tos, and each how-to has a video.

`npm run docs:check` knows both sets of guides and fails when a package guide is filed in a core feature, a core guide in a package feature, or a core page's handle or a core hint names a package guide.

## 10. Tutorial videos

Each how-to guide can have a short narrated video, recorded from the sample academy so it shows the real screens.

- **Written for someone seeing the page for the first time.** Before a script is written, the page's job is put in one sentence, the questions and worries a newcomer would have there are listed, and the answers are taken from the page, its help hints and the code, not only the guide. Every script then goes in the same order: where the page is in the LMS, why you would use it, the steps, what is safe, and what happens next. The same sign-off ends every video.
- **The script** is `tests-screens/videos/<guide id>.json`: the title, the line under it on the opening card (product, reader and section), a version with a dated note for each change, and the lines. What happens on screen as each line is said is in `tests-screens/video.spec.ts` (the pilot) and `tests-screens/videos/learners.ts`; everything the voice names is outlined as it is said.
- **The voice** is made with `npm run video:voice` (ElevenLabs, one house voice and fixed settings, each line recorded knowing the lines either side). Only a script whose words changed is voiced again. The key is read from `.env.elevenlabs`, which is never committed.
- **Recording**: `VIDEO=1 VIDEO_ONLY=<id prefix> npm run screens -- video.spec.ts`. A recording refuses to start if the voice does not match the words, or if the words changed after a version was made without the version being raised.
- **Versions**: each finished video is kept by version with its captions, transcript and a note of when it was made, the LMS version and commit, its length and the exact words. `npm run video:index` writes the index of every how-to, whether it has a video and at which version. The kept videos and the index are working records, held outside this repository (`VIDEO_STORE`).
- **Publishing**: videos are published by version, so an older site can link to the videos that match its screens while the latest are the ones listed.

## Who can and cannot

- Everyone signed in can read the in-app guides for what their user type allows; a learner cannot see or open an administrator's guide, even by its address. Tests: AN4.
- The Integrations package's guides can be read in the LMS only while the hosting's switch is on; while it is off they cannot be found there, and nothing from the package can go into the public help site unless it is built to include them. Tests: AN9, CP10.
