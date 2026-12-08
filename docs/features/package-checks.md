# Checks on uploaded course packages

Every SCORM 1.2, SCORM 2004, cmi5 or xAPI package uploaded to a course is checked, whatever tool made it.

## What is checked

The site reads the package's pages, style sheets and SVG pictures for:

- Accessibility to WCAG 2.2 AA: a description for every picture, captions for every video, each page's language, heading levels in order, everything that can be clicked reachable by keyboard, no forced tab order, nothing that flashes or blinks, and text that can be enlarged.
- Safety: no scripts or other files loaded from outside sites, and no code inside SVG pictures.
- SCORM: a test run (below) shows whether the package reports to the site and whether the site refused any value it sent.

The same rules apply on every site. What the checks cannot see: flashing inside videos or animated pictures, and keyboard use inside a package's own scripts. The test run and the review rounds are where people catch those.

Every finding says what is wrong, where (the file in the package), why we check it and how to fix it in the tool that made the package, and links to a short guide on its rule.

## In the LMS

- On upload, the checks run and the result is kept with the package. Failures do not stop the upload.
- The course's Package checks page (reached from the package on Content, and from Review) lists each package's findings. A person with course management can run a test run: the package plays, and the page shows as it goes what it reports to the site (progress, bookmark, completion, pass or fail, score) and any values the site refuses. Recording the run keeps it with the package; a run that reported nothing or had values refused adds findings.
- The Package check rules page (`/admin/courses/package-rules`, linked from every finding and from the Package checks page's summary) explains each rule, why we check it and how to meet it. Package check rules in the Package checks page's top bar, and in a phone's own heading, opens the same rules in a pop-up over the page, headed "The rules every package is checked against", so the person keeps their place (`kanati-style.md`, "Small pages over their page").
- Holding back: a setting on the Package check rules page, "Hold the course back until it is fixed", on by default. With it on, a course whose package failed its checks can't be sent to review or published until the package passes or an administrator records on the Package checks page why an exception is accepted (kept in the audit log). With it off, the findings are shown but don't hold the course back. Only people who can change settings can change it; it is saved through the settings model like every other setting, listed in the change history and can be undone. Course designers and reviewers see which way it is set.

## The older xAPI launch

A cmi5 course opens at an address with nothing secret in it and fetches its credential once it has opened. An older xAPI course is given its credential in the address it opens at, which the security standard the site follows does not allow (OWASP ASVS 3.1.1). Such a course does not open, and says why, unless an administrator switches on **Allow the older xAPI launch** on Package check rules; the page describes it as an exception to the standard. Either way the course is told the learner's account id on the site, never their name or email address.

## Stored settings

The setting is stored under the key `courseKit`, the name it had while the kit existed, so sites that saved it keep it. A stored row may still hold the kit's other fields (its look, standard pages and rules); they are ignored when it is read and dropped the next time it is saved.

## How the pages are laid out

A course's Package checks page and the Package check rules page are detail pages of the next-gen look (`next-gen-look.md`, "Detail pages"). Package checks has Package check rules in the top bar, which opens the rules in a pop-up; tiles for the packages, those that passed every check and the findings to fix (red above nought); and each package as a section with its findings as rows and its test run. The rules page lists each rule with what it checks, "Why we check this" and how to meet it, and the setting to hold a course back, as sections of rows.

## Who can and cannot

- Someone who can build courses can see a course's package findings and run a test run, and a reviewer asked to review the course can read its findings; a reviewer cannot run a test run, and nobody else can open the page. Tests: LF28.
- Someone who can change settings can turn **Hold the course back until it is fixed** off and on and undo that change; a course designer cannot undo it. Tests: BI7.
- While holding back is on, a course builder can send a course for review once its packages pass or an exception is recorded; a course whose package failed its checks cannot be sent to review or published, and an exception without a proper reason is refused. Tests: AQ7.
- Someone who can change settings can record an exception on the Package checks page; a course designer cannot. Tests: LF29.
