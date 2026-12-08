# Level 2 proof: documents, components and process

OWASP ASVS 4.0.3 level 2 requirements 1.1.2, 1.1.3, 1.1.4, 1.1.5, 1.5.1, 1.6.1, 1.8.1, 1.8.2, 1.10.1, 14.2.1, 14.2.5 and 14.2.6. Each is proved by a document, checked against the code in the Level 2 work by the tests LF1 to LF11 (`docs/testing/level2-f.md`). None of these is proved by a test on every version; each document is kept to the code as part of every change that touches it.

Evidence was recorded on 27 November 2026. "Before" is the test files run against the product as it stood on 27 November 2026, before the Level 2 work began; "after" is the same files run against this work.

| Requirement | In plain words | How the product meets it | Proof | Evidence |
| --- | --- | --- | --- | --- |
| 1.1.2 | Every design change is threat modelled | Every decision record (kept in Kanati's private development records) ends with a Threats section: each threat, the answer in the code, and the tests that prove it. A new decision record fails the test until it has one. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no record had the section. After: passed, 58 records. |
| 1.1.3 | Every feature states who can and cannot do what | Every feature document in `docs/features/` ends with a Who can and cannot section; each line says what someone can do and what someone cannot, and names a test that proves the refusal, at least one of them automated. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no document had the section. After: passed, 54 documents. |
| 1.1.4 | The components, data flows and trust boundaries are written down | `docs/security/architecture.md`: the parts, a data-flow diagram, eleven trust boundaries and sixteen data flows, each tied to the code. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no document. After: passed. |
| 1.1.5 | The design and every outside service are analysed for security | `docs/security/design-analysis.md`: the design's conclusions and known limits, and for each of fourteen outside services what crosses, the threats and the answers. Every source file that calls out of the site must be named in it. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no document. After: passed, 17 source files found and named. |
| 1.5.1 | Each kind of data has handling rules by type, content and law | `docs/security/data-handling.md`: the rules every input follows, each input and output with its checks, level and law, and the law that applies. Every route and every kind of email must be covered. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no document. After: passed, every route in `app/routes.ts` and every kind of email covered. 28 November 2026: 32 kinds of email (20 email settings, 10 security notices, the welcome and the lead welcome), all covered; passed. |
| 1.6.1 | A key management policy following a standard such as NIST SP 800-57 | `docs/security/key-management.md`: every key and secret with its SP 800-57 type, algorithm, where it is kept and its cryptoperiod, and how keys are made, kept, changed, handled when compromised and ended. Every encryption purpose in `app/server/crypto.server.ts` and every secret setting the code reads must be listed. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no document. After: passed. |
| 1.8.1 | All sensitive data is identified and given a protection level | `docs/security/data-protection-levels.md` gives every table in the database one of five levels (Public, Internal, Personal, Sensitive personal, Secret). A new table fails the test until it is given one. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no document. After: passed, all 92 tables. |
| 1.8.2 | Each protection level has its own rules for encryption, retention and privacy | The same document: each level's encryption, retention and privacy rules, as the code applies them. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed. After: passed. |
| 1.10.1 | Code under version control, each change traced to a person and a change record | `docs/security/change-control.md`. the change-record check, run by GitHub's checks on every commit a push or pull request brings, reports a commit that names no test in a test plan and no decision record, and a release is refused while any commit since the release before it names none (the release script). Seven commits already shared, made before the check reached their branch or with messages that did not name their test, are excused by full id, each with its reason (`EXEMPT`); LF8 fixes that list, so adding to it means changing LF8. Only one named account can push to the repository. | Confirmed in the Level 2 work, 27 and 28 November 2026: the check in `.github/workflows/checks.yml`. | Before: failed, no check. After: passed. The trace to a person is through GitHub's record of the account that pushed: the commit author is the product's name, and commits are not yet signed. 28 November 2026: the change-record check main..HEAD`: every change names its change record (91 checked). |
| 14.2.1 | Components are kept up to date, with the check during the build | `.github/dependabot.yml` proposes the week's updates of the site's packages and the checks' actions as pull requests, which run the full checks; the dependency check fails on any high or critical weakness in a package a site installs. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no update reminder. After: passed. Dependabot acts once the file is on the main branch. |
| 14.2.5 | A component list (software bill of materials) | `scripts/sbom.ts` writes a CycloneDX 1.5 list of exactly the packages a site installs; each release commits it as `sbom.cdx.json`; GitHub's checks keep it with every run. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, no list. After: passed. 28 November 2026: 169 components, both versions listed where two of a package are installed. |
| 14.2.6 | Outside libraries are encapsulated, exposing only what is needed | Each utility library is imported only through its wrapper in `app/lib/outside/`, which exposes only the parts the site uses; adapters and the framework are listed by file. A new import elsewhere fails the test. | Confirmed in the Level 2 work, 27 and 28 November 2026. | Before: failed, fast-xml-parser, fflate, pdf-lib, qrcode-generator, isbot and the three spreadsheet libraries were imported directly by 14 files. After: passed. The libraries still run with the site's rights: encapsulation, not a sandbox. |

## Test runs

Before, against the product as it stood on 27 November 2026, before the Level 2 work began:

```
 ❯  (8 of 9 failed)
 ❯        (15 of 15 failed)
 ❯     (2 of 2 failed)
      Tests  25 failed | 1 passed (26)
```

The one that passed before this work is LF11's check that every library a site runs is in one of its lists; the lists are new with this work, and the other three LF11 checks failed.

After (27 November 2026):

```
 Test Files  3 passed (3)
      Tests  26 passed (26)
```

## Open points found while writing these documents

These are real gaps the documents state rather than hide. Each is written where it applies.

- Threat notes and feature lines marked `Tests: none yet.`: one threat remains, in decision 0029: the catalogue's checks run on `pull_request`, never `pull_request_target`, with the read-only key given only to the step that fetches the product. That workflow is in the catalogue's own repository, so no test here can read it. LF1 and LF2 accept the marker only in that exact form, so it stays visible. The other 13 threats and 11 refusals are proved by LF13 to LF36.
- Commits are not signed by the person who made them (`docs/security/change-control.md`).

## Changelog lines

- Security documents for reviewers: the architecture with its data-flow diagram and trust boundaries, a security analysis of the design and of each outside service, the handling rules for every input and output with the law that applies, a key management policy following NIST SP 800-57, protection levels for every table, and change control (`docs/security/`). Each is checked against the code by a test, so a new route, table, key, outside service or library fails until it is documented (LF3 to LF7, LF8).
- Every decision record has a threat note, and every feature document says who can and cannot do what, each line naming the tests that prove it (LF1, LF2).
- Each change must name its change record: GitHub's checks report a commit that names no planned test or decision record, and no release is made while one stands (LF8).
- GitHub proposes component updates every week, each release carries its component list (`sbom.cdx.json`, CycloneDX), and the checks keep one for every version (LF9, LF10).
- Outside libraries are reached only through small wrappers that expose the parts the site uses (LF11).
