import { mkdirSync, writeFileSync } from "node:fs";
import { baseURL } from "../playwright.config";
import { atRest, signInByEmail } from "./helpers";
import { type Finding, layoutFindings } from "./layout-checks";
import { clearLayout, type LayoutIds, LONG, seedLayout } from "./layout-seed";
import { type Browser, chromium, expect, test, webkit } from "./ready";
import { resetRequestLimits, startFromKnownSettings } from "./reset";

/**
 * Every page at phone, tablet and desktop sizes (docs/testing/layout-review.md, section AG of the test plan):
 * the phone and iPad sizes in Safari's engine, the desktop sizes in Chrome's. Each page is checked for
 * sideways scrolling, boxes sticking out of their space, text cut off, boxes on top of each other and
 * targets too small to tap, and photographed. LAYOUT_REPORT=1 records findings without failing. While working
 * on one area the sweep can be narrowed: LAYOUT_ONLY keeps it to the pages whose address holds its words
 * (LAYOUT_ONLY=/learn/ for a course's pages; several, with commas between, for pages that share no words),
 * and LAYOUT_PAGES to the pages whose address is listed ("/admin,/admin/people"). GitHub's checks always
 * sweep every page.
 */

export const SIZES = [
  { key: "phone", width: 390, height: 844, engine: "webkit" },
  { key: "ipad-portrait", width: 820, height: 1180, engine: "webkit" },
  { key: "ipad-landscape", width: 1180, height: 820, engine: "webkit" },
  { key: "laptop", width: 1366, height: 768, engine: "chromium" },
  { key: "desktop", width: 1920, height: 1080, engine: "chromium" },
] as const;

type Who = "admin" | "lead" | "learner" | "public";
const pages = (ids: LayoutIds): [Who, string][] => [
  ["public", "/"],
  ["learner", "/home"],
  ["learner", "/learning"],
  ["learner", `/learn/${ids.courseId}`],
  ["learner", `/learn/${ids.courseId}/about`],
  ["learner", "/catalogue"],
  ["learner", "/record"],
  ["learner", "/notifications"],
  ["learner", "/help"],
  ["learner", "/guides"],
  ["learner", "/guides/LRN-EXM-HT-01"],
  ["learner", "/search?q=course"],
  ["learner", "/account"],
  ["learner", "/account/settings"],
  ["learner", "/account/notifications"],
  ["learner", "/account/language"],
  ["learner", "/account/accessibility"],
  ["learner", "/account/privacy"],
  ["lead", "/manage"],
  ["lead", `/manage/${ids.groupId}`],
  ["lead", `/manage/${ids.groupId}/add`],
  ["lead", `/manage/${ids.groupId}/people/${ids.learnerId}`],
  ["lead", `/manage/${ids.groupId}/people/${ids.learnerId}/attempts/${ids.attemptId}`],
  ["lead", `/manage/${ids.groupId}/progress`],
  ["lead", `/manage/${ids.groupId}/reports`],
  ["lead", `/manage/${ids.groupId}/integrity`],
  // A course as its builder previews it (the phone and tablet previews are the same page in a frame that size).
  ["admin", `/learn/${ids.courseId}/about?preview=draft`],
  ["admin", `/learn/${ids.courseId}?preview=draft`],
  ["admin", "/admin"],
  ["admin", "/admin/people"],
  ["admin", "/admin/people/settings"],
  ["admin", "/admin/people/import"],
  ["admin", `/admin/people/${ids.learnerId}`],
  ["admin", `/admin/people/${ids.learnerId}?tab=performance`],
  ["admin", `/admin/people/${ids.learnerId}?tab=activity`],
  ["admin", `/admin/people/${ids.learnerId}?tab=emails`],
  ["admin", `/admin/people/${ids.learnerId}?tab=record`],
  ["admin", `/admin/people/${ids.learnerId}/attempts/${ids.attemptId}`],
  ["admin", "/admin/groups"],
  ["admin", "/admin/groups/settings"],
  ["admin", "/admin/groups/import"],
  ["admin", `/admin/groups/${ids.groupId}`],
  ["admin", "/admin/courses"],
  ["admin", "/admin/courses?tab=templates"],
  ["admin", "/admin/courses/new"],
  // The course builder, stage by stage. Below a laptop's width each shows what can still be done from there.
  ...(["brief", "outline", "content", "test", "look", "review", "publish"] as const).map(
    (stage): [Who, string] => ["admin", `/admin/courses/${ids.courseId}?stage=${stage}`],
  ),
  ["admin", `/admin/courses/${ids.courseId}/preview`],
  ["admin", `/admin/courses/${ids.courseId}/learners`],
  ["admin", `/admin/courses/${ids.courseId}/sources`],
  // A review: its Overview, a page of the course and the decision.
  ["admin", `/admin/courses/${ids.reviewCourseId}/review`],
  ["admin", `/admin/courses/${ids.reviewCourseId}/review?at=page-one`],
  ["admin", `/admin/courses/${ids.reviewCourseId}/review?at=decision`],
  ["admin", "/admin/courses/banks"],
  ["admin", `/admin/courses/banks/${ids.bankId}`],
  ["admin", `/admin/courses/banks/${ids.bankId}/import`],
  ["admin", `/admin/courses/banks/${ids.bankId}/questions/${ids.questionId}`],
  ["admin", "/admin/reviews"],
  ["admin", "/admin/reports"],
  ["admin", "/admin/reports?report=learners"],
  ["admin", "/admin/reports?report=exams"],
  ["admin", "/admin/reports?report=topics"],
  ["admin", "/admin/reports/integrity"],
  ["admin", "/admin/notifications"],
  ["admin", "/admin/notifications/overdue"],
  ["admin", `/admin/notifications?tab=log&open=${ids.emailId}`],
  // The Settings pages, each beside Settings' own list of pages (docs/features/next-gen-look.md, "A settings
  // form"); on a phone the list is a screen of its own.
  ["admin", "/admin/settings"],
  ["admin", "/admin/sign-in"],
  ["admin", "/admin/sign-in?list=1"],
  ["admin", "/admin/help"],
  ["admin", "/admin/add-ons"],
  ["admin", "/admin/retention"],
  ["admin", "/admin/security-alerts"],
  ["admin", "/admin/statistics"],
  ["admin", "/admin/integrations"],
  ["admin", "/admin/terms"],
  ["admin", "/admin/profile-fields"],
  ["admin", "/admin/progress-resets"],
  ["admin", "/admin/categories"],
  ["admin", "/admin/xapi-connections"],
  ["admin", "/admin/feedback"],
  ["admin", "/admin/labels"],
  // The other pages of settings in the settings form (section DC), and the lists kept beside them.
  ["admin", "/admin/add-ons/skins"],
  ["admin", "/admin/add-ons/catalogue"],
  ["admin", "/admin/ai"],
  ["admin", "/admin/claude"],
  ["admin", "/admin/xapi-connections"],
  ["admin", "/admin/history"],
  ["admin", "/admin/audit"],
  ["admin", "/admin/learning-records"],
  ["admin", "/admin/help-requests"],
];

const ACCOUNTS: Record<Exclude<Who, "public">, string> = {
  admin: "admin@example.test",
  lead: LONG.lead,
  learner: LONG.learner,
};
const OUT = "test-results/layout";
const slug = (path: string) =>
  path
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id")
    .replace(/^\//, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/-$/, "") || "landing";

export type SizeKey = (typeof SIZES)[number]["key"];

/**
 * The sweep at one size. Each size has its own test file (NN-layout-<size>.spec.ts, numbered to spread the sizes across the groups), so GitHub's four
 * groups of browser tests share the sizes out between them.
 */
export function layoutSweep(sizeKey: SizeKey) {
  test.describe.configure({ mode: "serial", timeout: 900_000 });
  startFromKnownSettings(test);
  test.beforeEach(resetRequestLimits);
  let ids: LayoutIds;
  test.beforeAll(async () => {
    ids = await seedLayout();
  });
  test.afterAll(clearLayout);

  test(`AG1 to AG5 every page fits: ${sizeKey}`, async () => {
    const report: { size: string; who: Who; path: string; status: number; findings: Finding[] }[] = [];
    const browsers: Record<string, Browser> = {
      webkit: await webkit.launch(),
      chromium: await chromium.launch(),
    };
    try {
      for (const size of SIZES.filter((s) => s.key === sizeKey)) {
        mkdirSync(`${OUT}/${size.key}`, { recursive: true });
        const contexts = new Map<Who, Awaited<ReturnType<Browser["newContext"]>>>();
        for (const who of ["public", "learner", "lead", "admin"] as const) {
          const context = await browsers[size.engine]!.newContext({
            baseURL,
            viewport: { width: size.width, height: size.height },
            ...(size.key === "phone" ? { isMobile: true, hasTouch: true } : {}),
          });
          if (who !== "public") {
            await resetRequestLimits();
            await signInByEmail(await context.newPage(), ACCOUNTS[who]);
          }
          contexts.set(who, context);
        }
        const only = (process.env.LAYOUT_ONLY ?? "").split(",");
        const listed = (process.env.LAYOUT_PAGES ?? "").split(",").filter(Boolean);
        const wanted = ([, p]: [Who, string]) =>
          only.some((words) => p.includes(words)) && (listed.length === 0 || listed.includes(p));
        for (const [who, path] of pages(ids).filter(wanted)) {
          const page = await contexts.get(who)!.newPage();
          const res = await page.goto(path);
          await atRest(page);
          const findings = await layoutFindings(page);
          report.push({ size: size.key, who, path, status: res?.status() ?? 0, findings });
          await page.screenshot({ path: `${OUT}/${size.key}/${slug(path)}.png`, fullPage: true });
          await page.close();
        }
        for (const c of contexts.values()) await c.close();
      }
    } finally {
      for (const b of Object.values(browsers)) await b.close();
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/report-${sizeKey}.json`, JSON.stringify(report, null, 1));
    }
    const broken = report.filter((r) => r.status >= 400);
    expect(broken.map((r) => `${r.size} ${r.path} ${r.status}`)).toEqual([]);
    if (!process.env.LAYOUT_REPORT) {
      const problems = report.flatMap((r) =>
        r.findings.map((f) => `${r.size} ${r.path}: ${f.kind}: ${f.what} (${f.detail})`),
      );
      expect(problems).toEqual([]);
    }
  });
}
