# Kanati LMS

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/kanati-ai/lms/badge)](https://scorecard.dev/viewer/?uri=github.com/kanati-ai/lms)

A learning management system built to the standard of the leading commercial platforms, whose installation, set-up, configuration and customisation are all guided by AI.

Ready for real use; screens and features may still change before version 1.0.0.

## Aims

- Learner and administrator features on a par with the leading commercial learning platforms.
- A guided install: open the project with an AI assistant, say where you want it hosted, and it takes you through every step.
- Configuration and customisation through an AI assistant inside the product, with preview and undo, and a full administrative interface for those who prefer it.
- Runs on any mainstream host (major clouds, a single server, your own hardware) with the same behaviour and the same security.
- Secure by default and accessible to WCAG 2.2 AA.
- An in-product review cycle for draft courses: subject experts review a draft in place, mark up feedback, and the collated feedback feeds the next draft, over as many rounds as a course needs.

## Installing

Add the Kanati installer to Claude as a connector and ask Claude to install Kanati LMS (instructions at install.kanati.ai), or follow `docs/install.md`.

## Security and accessibility

Kanati LMS is built to OWASP ASVS 4.0.3 level 2 and WCAG 2.2 level AA. The proof is published with the code, requirement by requirement, with how each is met, the tests that showed it, the tests that prove it on every version, and the few points not met, with the reason:

- `docs/security/level2/`: every ASVS level 2 requirement, with `docs/security/level2/paid-extras.md` for the points that need a paid service from the host.
- `docs/it/security.md`: the security overview for IT and security teams.
- `docs/accessibility/wcag-2.2-aa.md`: every WCAG 2.2 A and AA success criterion, and `docs/accessibility-statement.md`, the statement each site shows.
- `THIRD-PARTY-NOTICES`: the outside components the product carries and their licences.

To report a weakness, follow `SECURITY.md`. To contribute, read `CONTRIBUTING.md`.

## Licence

Kanati LMS is released under the PolyForm Shield License 1.0.0: free for any organisation to use, change and run, for ever. Never to resell, host for others or build into a competing product.

### The licence in plain English

The PolyForm Shield License 1.0.0 is a standard licence anyone can read.

What you can do, free, for ever:

- Use it for as many learners and courses as you like.
- Read every line of the code and change it to suit you.
- Run it on your own hosting.
- Use it to train your staff, members, customers or the public, and charge for your own courses.

What nobody may do:

- Sell it or pass it on as their own product.
- Host it for other organisations, even free.
- Sell set-up, hosting or support for it.
- Use it, or any part of it, in a product or service that competes with Kanati LMS or with Kanati's own services.

Good to know:

- It is not open source. The code is published so you can see it and change it, but it stays under these terms.
- If you break the terms by mistake, you have 32 days from written notice to put it right.
- It comes as is, without a warranty. If you want someone looking after it, take a care plan or let us host it.
- Kanati LMS is owned by LC Anderson Consultancy Ltd. Read the full licence at https://polyformproject.org/licenses/shield/1.0.0. Questions to hello@kanati.ai.

The same explanation is at https://kanati.ai/licence/. The licence itself, with its notices, is in `LICENSE`. Outside code contributions are not accepted until there is a contributor agreement.

## Documentation

See `docs/`.
