# Making an add-on or skin for the catalogue

Anyone can make an add-on or skin for Kanati LMS and send it to the catalogue. Every one is checked automatically and reviewed before any site can switch it on. This guide says what you can make, the rules it must meet and what happens after you send it in.

The catalogue is the repository `kanati-ai/lms-addons`, which opens to the public with the beta. The contributor terms you accept when sending something in are written: `TERMS.md` in that repository.

## What you can make

- **A skin**: the overall look of a site (colours for light and dark, panels, corners, shadows and fonts) in one description file with no code. Start here if you have not made one before.
- **An add-on**: a feature that plugs into one or more of the places the product offers, such as a page, a dashboard panel, a report, a course block, a button on a learner's record, an email or something that happens when a course is finished.

Both start with a description file, `addon.json`, in the format set out in `description-file.md`.

## The rules

Every add-on and skin must:

1. **Be your own work.** Nothing copied from another product: no code, text, pictures, screen designs or names taken from one, and no other product named in it. Anything it uses from elsewhere must carry a licence that allows it.
2. **Use an accepted licence.** MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause or ISC. Fonts in a skin need a licence that allows use on websites.
3. **Ask only for the access it needs.** Every item in `needs` must be used, and the review checks why.
4. **Declare everything that leaves the site.** Every place it contacts and every kind of data it sends goes in `sends`. It may contact nothing else. No tracking, advertising or analytics of any kind.
5. **Meet WCAG 2.2 AA.** Every screen it adds, in light and dark, at phone, tablet and desktop widths, using the product's own controls where one exists.
6. **Work with the product's interface only.** It reaches the site's data through what the product hands it (`interface.md`), never the database or the site's files directly, and contacts other places only through `site.fetch`. It imports only its own files, `kanati-lms/add-on`, `kanati-lms/screens` and the packages the product carries for add-ons (`react`, `react-dom`, `react-router` and `zod`; `vitest` in its tests), and brings no packages of its own. Code is sent as readable source, never minified.
7. **Come with tests.** Enough to show each thing it adds works, run against the current release. If a screen needs data to be drawn, give an example of it in `examples.json`, by the screen's name (`AdminPage`, `DashboardPanels.<key>`, `Blocks.<key>.View` and so on): the accessibility check draws every screen with it.
8. **Speak plainly.** Labels and messages a person would understand, saying what happens.

## Sending it in

1. Build and test it on a site of your own, following the description file format.
2. Read the contributor terms, `TERMS.md` in the catalogue's repository.
3. Send it in: a pull request to `kanati-ai/lms-addons` adding one folder, `addons/<author>/<name>/`, where `<author>/<name>` is its `id`. Sign off every commit with `git commit -s`, and tick the terms box in the pull request's description. Nothing is taken in until both are done.
4. The automatic checks run on the pull request: one folder in the right place, the terms, the licence, a security scan, the originality rules, and with the current release of Kanati LMS its description file, that it works with that version, a skin's readability with each ready-made colour, and an add-on's build, tests and screens. If any fails, the pull request's checks give the reasons in plain words; fix them and push again.
5. Kanati is told it has arrived. Nothing else happens on its own: it reaches no site until Kanati acts on it.
6. Kanati may list it as **Community**, after checking it again. Only then does every site's Catalogue show it, and only with Verified only switched off; no site can add it or switch it on.
7. It is reviewed. Claude prepares the review (reading the code, trying it and checking the access it asks for and what it sends) and Kanati makes the decision. You may be asked for changes, in a comment on the pull request.
8. Once approved it is marked **Verified** and sealed: the published copy is signed, so a site can tell it is exactly the copy that was reviewed. Its pull request is merged and you are told. Sites can now add it. If it is turned down, you are told why and the pull request is closed.

## After it is published

- **New versions** go through the same checks and review. Raise the version number, and widen `worksWith` only after testing with the newer product version.
- **Every product release** re-runs your tests: any `*.test.ts` or `*.test.tsx` files in your add-on's folder, run with the add-on built into the new version. If it fails, it is flagged in the catalogue and you are told on its pull request, so you can fix it before sites move up.
- **Security problems** are reported to hello@kanati.ai and kept private until fixed. An add-on with a security problem that is not fixed may be withdrawn, and sites using it are told on their dashboard.
- **Into the product**: an add-on that many sites would want may, with your agreement, become part of the product itself.
