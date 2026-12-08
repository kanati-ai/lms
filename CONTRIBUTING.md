# Contributing to Kanati LMS

Kanati LMS is owned by LC Anderson Consultancy Ltd and published under the PolyForm Shield License 1.0.0 (`LICENSE`). You may read, use and change it for your own organisation under that licence. This page says what we welcome from outside and the rules every change follows, including our own.

## What is welcome

- Bug reports and feature ideas, through the forms on the Issues tab.
- Corrections to the documentation, as an issue saying what is wrong and what it should say.
- Security weaknesses, reported privately as `SECURITY.md` sets out, never in an issue or pull request.
- Add-ons and skins, which are made and reviewed separately from the core. The rules are in `docs/add-ons/contributing.md`; the catalogue's repository is not yet public.

Code is not merged from outside until there is a contributor agreement. You may still open a pull request to show a fix: we read it, and may make the change ourselves with credit to you.

## The rules every change follows

1. Original work only. Nothing copied from another learning platform or course-authoring product: no code, text, pictures, screen designs, distinctive feature names or documentation. Describe features in your own words.
2. No other product named anywhere: code, tests, documents or commit messages. Tools the project uses (GitHub, CodeQL, OpenSSF and the packages in `package.json`) may be named where they are used. `scripts/check-terms.sh` checks every commit against a private list.
3. Wording that suits any organisation or industry. The core speaks of work, courses and people; an organisation adds its own words through settings and content. Nothing about a particular customer goes in this repository.
4. Accessible to WCAG 2.2 AA. Every screen, in light and dark, at phone and desktop widths, with a keyboard alone and with a screen reader. Check each screen a change touches with an automatic accessibility checker (axe-core) as well as by hand; the checker is the minimum, not the whole test. The record is `docs/accessibility/wcag-2.2-aa.md`.
5. Secure to OWASP ASVS level 2. Secure defaults, no default credentials, checks on the server for every action, and nothing that depends on the host for its safety. A change that brings a new risk records it, with the test that proves the answer. The records are in `docs/security/level2/`.
6. Tests and documentation with every change. The product's rules are listed in `docs/testing/rules.json`: a rule is added or changed there before the code that decides it, and each of its Unit Tests (in `tests/rules/`) begins with the rule's ID. Twenty Smoke Tests (in `tests-e2e/`) guard the journeys a release must never break. Update the documentation the change touches and add a line under "Unreleased" in `CHANGELOG.md`.
7. Plain British English in everything a person reads, saying what happens.
8. No secrets. Never commit passwords, keys, tokens or private account details. A made-up value written only for a test is marked `gitleaks:allow` where it is written.

## Checking a change

The checks you can run yourself: `npm run lint`, `npm run typecheck`, `npm run test:rules` (the Unit Tests, which need a PostgreSQL database named by `TEST_DATABASE_URL`), `npm run test:e2e` (the Smoke Tests) and `sh scripts/check-terms.sh all` (the names check). GitHub runs the secrets scan, the names check, types, both builds, the dependency check and the licence check on every push and pull request.

## Pull requests from forks

GitHub gives no secrets to a pull request from a fork, so the names check cannot read the private list there. On such a pull request the step passes with a notice saying the private list was not checked. Once the change is merged, the full check runs on main, where it fails if the list is missing, and a release is made only from a commit on main whose checks passed.

## Licence of what you send

By opening an issue or pull request you agree that what you send may be used in Kanati LMS under its licence. Until there is a contributor agreement, code from outside is read but not merged.
