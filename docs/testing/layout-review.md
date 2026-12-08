# Layout review

What follows is the record of how it worked. The sweep, its checks and its sample data stay in `tests-e2e/` for the journeys that take the browser tests' place.

## What runs

`tests-e2e/layout-sweep.ts` (one test file per size, `tests-e2e/NN-layout-<size>.spec.ts`, numbered so each of GitHub's four groups gets one or two sizes) signs in as an administrator, a group lead and a learner, fills the site with long names, titles and addresses (`tests-e2e/layout-seed.ts`), and opens every page at five sizes:

| Size | Width × height | Engine |
| --- | --- | --- |
| Phone | 390 × 844 | Safari's (WebKit) |
| iPad portrait | 820 × 1180 | Safari's |
| iPad landscape, menu open | 1180 × 820 | Safari's |
| Laptop | 1366 × 768 | Chrome's |
| Desktop | 1920 × 1080 | Chrome's |

On each page, `tests-e2e/layout-checks.ts` measures every element and reports:

- the page scrolling sideways;
- a box, button or field sticking out of the space it sits in (for example two date boxes squeezed into one column);
- text cut off at the side or bottom of its box (a name shortened on purpose, marked `data-shortened`, is left out: a long course title under its icon on Learning is kept to two lines, and the whole title is in the course's details);
- boxes, buttons or fields on top of each other;
- buttons and links outside a sentence smaller than 24 by 24 pixels.

Each page is also photographed at each size, into `test-results/layout/<size>/`, with every finding in `test-results/layout/report-<size>.json`.

## How to run it

- Every check, failing on any finding: `npm run test:e2e -- layout-`. This runs in GitHub's checks with the other browser tests, which GitHub runs as four groups at once.
- To record findings without failing, for a review: set `LAYOUT_REPORT=1`.
- To sweep one area's pages while working on it: set `LAYOUT_ONLY` to words in their addresses (`LAYOUT_ONLY=/learn/` for a course's pages). GitHub's checks always sweep every page.

## Adding a page

Add its address to the list in `layout-sweep.ts`, with who opens it. A new kind of record it shows should get long text in `layout-seed.ts`.
