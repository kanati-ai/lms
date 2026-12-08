# Security policy

Kanati LMS is built to OWASP ASVS 4.0.3 level 2. If you find a weakness in it, please tell us privately so it can be fixed before it is known more widely.

## Reporting a weakness

Do not open a public issue, pull request or discussion about it.

1. Preferred: use GitHub's private vulnerability reporting, under this repository's Security tab, Report a vulnerability (https://github.com/kanati-ai/lms/security/advisories/new). Only you and the maintainers see the report.
2. Or email hello@kanati.ai with "Security" at the start of the subject line.

Please include:

- the version affected (each site's `/health` page shows it) or the commit;
- what an attacker could do, and what they would need first (an account, a role, access to the hosting);
- the steps to reproduce it, or a short proof, against a site of your own;
- anything you know about a fix or a way round it.

Test only against a site you run yourself. Do not try a weakness on a site someone else runs, read or change other people's data, or degrade a service for others.

## What is in scope

- The code in this repository and the set-up it documents (`docs/install.md`).
- The latest released version and the work on `main`. Older versions are fixed by moving to a newer one.

Out of scope:

- How an organisation runs its own site: its hosting account, domain, email, settings and the people it gives roles to.
- Add-ons and skins from the catalogue, which are reported to the catalogue's own repository.
- Services the product connects to (hosting providers, email services, payment providers, identity providers), which are reported to their makers.
- Reports from automatic scanners with no sign that the finding can be used, missing headers on pages that hold nothing sensitive, and attacks that need someone's own unlocked device.

## What happens next

These times are aims, set modestly because the project is looked after by a small business.

- We acknowledge a report within five working days.
- We give a first assessment, whether we can reproduce it and how serious we judge it, within ten working days.
- We keep you told as a fix is made, agree a date with you before anything is published, and credit you in the security advisory if you wish.
- A fix comes as a new release whose notes say it is an urgent security fix, so sites are told to update.

## No bug bounty

There is no bug bounty and no payment for reports. We are grateful for them all the same.

## How the product is kept secure

`docs/it/security.md` is the overview for IT and security teams. The proof that each ASVS level 2 requirement is met is in `docs/security/level2/`, and the requirements that need a paid service are in `docs/security/level2/paid-extras.md`.
