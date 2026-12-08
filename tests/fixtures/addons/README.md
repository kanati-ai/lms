# Add-ons for the product's own tests

These are never part of a site. The unit and database tests build them in through `vitest.config.ts`, and the browser tests through `KANATI_ADDONS_DIR` in `playwright.config.ts`; an ordinary build reads the site's own `addons` folder instead.

- `everything`: adds something to every place and uses every kind of access, with more than one of several places, so the tests can prove each one (test plan BP2 to BP5, BP8, BP9, BP30 to BP40).
- `asks-little`: asks for `courses.read` only, then tries to read contact details, send an email, keep a file and contact an address it did not declare (BP2, BP3, BP38).
- `breaks`: every part it adds fails: a report that throws, one that gives back something that is not a report, a block and a part of the Look stage whose screens throw, and an email with no wording (BP41).
- `too-old`: says it works only with versions long gone, so it cannot be switched on (BP20).
