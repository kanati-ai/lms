# Sending add-ons in

Anyone can make an add-on or skin and send it to the catalogue. Nothing reaches a site until Kanati acts: Kanati may list it as Community after checking it again, Claude reviews it for Kanati, and Kanati approves it, which publishes it as Verified (`published-add-ons.md`).

## 1. The catalogue's repository

`kanati-ai/lms-addons` (private until the beta) holds:

- `addons/<author>/<name>/`: one folder for each add-on or skin approved;
- `TERMS.md`: the contributor terms;
- `README.md` and `CONTRIBUTING.md`: the way in, pointing at `docs/add-ons/` here for the guide;
- `checks/`: the catalogue's own checks (`sent-in.ts`, with tests), and the scripts that fetch the product's newest release and run `addon:check` on it;
- `.github/`: the pull request form, with the terms box, and the checks.

A maker sends one in as a pull request adding one folder, ticks the terms box and signs off every commit (`git commit -s`).

## 2. The checks on GitHub

On every pull request, and again when it changes or its description is edited:

| Check | What it checks |
| --- | --- |
| Sent-in checks | The catalogue's own tests pass; one folder in the right place, whose `id` is its place; the terms box ticked and every commit signed off; an accepted licence and no packages of its own; the security scan; the originality check (with the `PROTECTED_TERMS` secret, when set); gitleaks on the folder |
| Checks with Kanati LMS | The product at its newest release tag (with the `LMS_READ_KEY` secret while the product is private): `npm run addon:check -- <folder>`, and for an add-on with code `--code`, which builds it in and runs its tests and the check of its screens |

Each failure is in the pull request's checks in plain words, naming the file and line. With the product unreachable, a skin passes the second check with a note (the maker's computer runs those checks on it before listing), and an add-on with code fails it, saying why.

## 3. `npm run addon:check -- <folder> [--code]` (here)

| Result | Passes when |
| --- | --- |
| description | `addon.json` passes this version's checks, its files are plain and present, and a skin's id does not start `kanati/` |
| works | `worksWith` includes this version |
| accessibility (a skin) | Readable in light and dark with each ready-made colour |
| tests (an add-on) | It has tests of its own; with `--code`, it builds in and they pass |
| accessibility (an add-on, with `--code`) | Each screen, drawn with its `examples.json` data (by the screen's name, such as `AdminPage` or `Blocks.<key>.View`), has no WCAG 2.2 A or AA fault found by the automatic check. Drawn without the site's styles, so sizes of controls are not judged here |

`--code` runs the add-on's code, so it is used only on GitHub's machines. `--json <file>` writes the results.

## 4. On the maker's computer

The commands below need `gh` signed in as an account that can read and write the catalogue (switched to with `gh auth switch`), the catalogue's repository beside this one (`../lms-addons`, or `KANATI_ADDONS_REPO`) on its main branch with nothing changed, and the private list of names (`*-terms.local.md`). A site folder is as in `published-add-ons.md`; the development site's test list needs `--key ~/.config/kanati-lms/test-addon-signing-key`.

| Command | What it does |
| --- | --- |
| `npm run addon:community -- --site <site folder>` | Every open pull request whose newest GitHub checks all passed, checked again here (the catalogue's own checks from its main branch, with the list of names, and the product's reading checks), is listed as Community on that site's list, with no package. Each one not listed is named with the reason. The Community section is replaced each time |
| `npm run addon:review -- <pull request>` | Gathers in `addon-reviews/pr-<n>/` (not committed): the files as sent in, `material.md` (what it is, the terms acceptance, every check, each kind of access with where its code uses it, each address it sends to and where it is contacted) and `review.md`, the form Claude writes the review in. Nothing is run |
| `npm run addon:approve -- <pull request> --site <site folder> [--notes "…"]` | Only once Kanati has explicitly approved it. Refuses unless the pull request is open at the commit reviewed and its checks pass again. Publishes it sealed and Verified with how it was sent in and the checks it passed, takes its Community entry off, merges the pull request at that commit and tells the author |
| `npm run addon:changes -- <pull request> --reason "…"` | Asks for changes, in a comment |
| `npm run addon:turn-down -- <pull request> --reason "…"` | Turns it down, in a comment, and closes it; it leaves Community at the next listing |
| `npm run addon:tell -- <id> --site <site folder>` | Tells the author of a published add-on that a release flagged it, on its pull request (the release output names each one to tell) |

Code sent in is never run on this computer before it is reviewed. Claude tries it only after reading all of it, on a site of this computer's own with no real data.

## 5. On every site

- The list's `community` section is read with the list and kept with it. A site on an older version ignores it.
- The Catalogue tab: a Verified only switch beside the search, on when the tab opens. Switched off, each Community entry is a card marked "Community · waiting for review", with "Not reviewed yet, so no site can add it". Check now says how many are waiting. Below the cards, Make an add-on gives the steps and links to the catalogue's guide.
- A Community entry's page: Community · waiting for review, Sent in on its date, a note that no site can add it until it has been reviewed and marked Verified, what it adds, needs and sends, Checks it passed (security scan, accessibility, licence, original work, not reviewed by Kanati yet, its description file, works with this version) and the version sent in. No Add button; a request to add it is refused in plain words.
- A published add-on that was sent in shows the same checks above Approved by Kanati. A newer version sent in is noted on the published one's page.

## 6. Differences from the approved designs

- Checks it passed shows Original work, for the originality check, which the design left out.
- The Verified only switch is not kept between visits.

## Who can and cannot

- Anyone can send an add-on or skin in to the catalogue; a site cannot add one that is only waiting for review, as a Community entry is shown marked and never added. Tests: BQ2.
- Kanati can publish a sent-in add-on once it has been reviewed and its checks pass again; a list cannot make an entry Verified without the maker's key, and a pull request changed since its review cannot be published. Tests: BQ3.
