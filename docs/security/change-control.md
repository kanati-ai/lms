# Change control

How every change to Kanati LMS is kept under version control and traced to a person and a change record (OWASP ASVS 4.0.3, requirement 1.10.1).

## Version control

- The code is kept in git, in a private repository of a GitHub organisation. Only named GitHub accounts that belong to the organisation can push; there are no shared or anonymous accounts with write access.
- Every push and pull request runs GitHub's checks (`.github/workflows/checks.yml`): the scan for passwords, keys and tokens in the files and in every commit, the check for protected names, the change record check below, the builds, the dependency and licence checks. Every pull request also runs every unit test, every smoke test and the accessibility check. main takes a change only when all of them have passed. A release is made from main, by GitHub, after the owner has approved it.
- Releases are tagged (`vX.Y.Z`) and described in `CHANGELOG.md`, and each carries its component list (`docs/security/components.md`).

## The change record

Every change is defined before it is built, under its own test IDs: in the test plan (one ID for each test, with its pass criteria), or a level 2 test file in `docs/testing/`, and, for a significant design choice, in a decision record (kept in Kanati's private development records) with its threats. That definition is the change record.

Each commit's message names its change record: a rule from `docs/testing/rules.json` that its Unit Tests prove, a test with a row in the test plan, or a decision record by number. (Until 28 December 2026 it could be the batch the commit belonged to, on a `Batch:` line; those commits are still accepted.) A release commit's record is its `CHANGELOG.md` entry. The change record check checks every commit a push or pull request brings, in GitHub's checks, and reports a commit that names none (test LF8); a release is refused while any commit since the release before it names none (the release script). Merge commits are not checked, as the commits they bring are. Updates GitHub proposes carry the record of the update process itself in their message.

## Tracing a change to a person

- GitHub records which account pushed each commit and opened each pull request, and the organisation's audit log records pushes and changes to the repository's settings. That account is the person a change traces to.
- The author name written in the commits is the product's own name, not a person's, so the commit history alone does not name the person: the trace is through GitHub's records of the account. Signing each commit with a key held by that person's account would put the person in the history itself; it is not in place yet.
- Every change reaches main by a pull request, which names the account that made it.
