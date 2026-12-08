import { inArray } from "drizzle-orm";
import { data, Form, Link, useNavigation } from "react-router";
import { RingFigure } from "~/components/dash-figures";
import { DetailFigure, DetailFigures, DetailPage, DetailSummary } from "~/components/detail-parts";
import { input } from "~/components/forms";
import { KIcon, PhoneHead, Tag } from "~/components/kanati";
import { LiveSay } from "~/components/live-say";
import { FindingCard } from "~/components/package-finding";
import { PackageRulesPopup } from "~/components/package-rules-list";
import { PackageTestRun } from "~/components/package-test-run";
import type { ScormContext } from "~/components/scorm-player";
import type { Item } from "~/config/course-model";
import type { PackageInfo, PackageVersion } from "~/config/scorm-package";
import { loadSettings } from "~/config/store.server";
import { scormPackages } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { courseStep } from "~/lib/trail";
import { requireCourseAccess, requireStaff } from "~/server/admin.server";
import { packageToken } from "~/server/content.server";
import { getCourse } from "~/server/courses.server";
import {
  type Accepted,
  acceptChecks,
  readTestRun,
  recordTestRun,
  type StoredChecks,
} from "~/server/package-checks/packages.server";
import { RULES_PATH } from "~/server/package-checks/rules";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-checks";

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names the page and its course, with
// the rules the packages are checked against.
export const handle: FrameHandle<{ course: { id: string; title: string } } | undefined> = {
  title: "Package checks",
  guides: ["ADM-CRS-EX-03", "ADM-CRS-RF-02"],
  frame: {
    title: "heading",
    sub: (l) => l?.course.title,
    // The rules every package is checked against open over this page, from the top bar and a phone's own heading.
    actions: () => <PackageRulesPopup />,
    trail: (l) => (l ? { path: [courseStep(l.course)] } : undefined),
  },
};

export function meta() {
  return [{ title: "Package checks | Administration" }];
}

/** The checks on a course's uploaded packages (docs/features/package-checks.md). */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireCourseAccess(services, request, params.courseId);
  const course = await getCourse(services.db, params.courseId);
  if (!course) throw data("That course could not be found.", { status: 404 });
  const ids = course.doc.modules.flatMap((m) =>
    m.items.flatMap((i) => (i.kind === "scorm" && i.packageId ? [i.packageId] : [])),
  );
  const rows = ids.length
    ? await services.db.select().from(scormPackages).where(inArray(scormPackages.id, ids))
    : [];
  const block = (await loadSettings(services.db, services.siteName)).courseKit.blockOnFailure;
  // For test runs: the package runs from the content address, as in the course preview.
  type ScormItem = Extract<Item, { kind: "scorm" }>;
  const items: Record<string, ScormItem> = {};
  for (const m of course.doc.modules)
    for (const i of m.items) if (i.kind === "scorm" && i.packageId) items[i.packageId] = i;
  let scorm: ScormContext | null = null;
  if (services.content) {
    const packages: ScormContext["packages"] = {};
    for (const r of rows)
      if (r.state === "ready")
        packages[r.id] = {
          token: await packageToken(services.content.secret, r.id),
          version: r.version as PackageVersion,
          info: r.info as PackageInfo,
        };
    scorm = {
      contentOrigin: services.content.origin,
      packages,
      learner: { id: user.id, name: user.name || user.email },
      courseId: course.id,
    };
  }
  return {
    items,
    scorm,
    canRecord: user.permissions.includes("courses.manage"),
    course: { id: course.id, title: course.title },
    block,
    canAccept: user.permissions.includes("settings.manage"),
    packages: rows.map((r) => ({
      id: r.id,
      title: r.title,
      fileName: r.fileName,
      checks: r.checks as StoredChecks | null,
      accepted: r.checksAccepted as Accepted | null,
    })),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  if (form.get("intent") === "test-run") {
    const { user } = await requireStaff(services, request, "courses.manage");
    let raw: unknown = null;
    try {
      raw = JSON.parse(String(form.get("run") ?? "null"));
    } catch {
      raw = null;
    }
    const run = readTestRun(raw);
    if (!run)
      return data({ ok: false, message: "The test run couldn't be read. Start it again." }, { status: 400 });
    const r = await recordTestRun(
      services.db,
      { id: user.id, name: user.name },
      String(form.get("packageId") ?? ""),
      run,
    );
    return data(r, { status: r.ok ? 200 : 400 });
  }
  const { user } = await requireStaff(services, request, "settings.manage");
  const r = await acceptChecks(
    services.db,
    { id: user.id, name: user.name },
    String(form.get("packageId") ?? ""),
    String(form.get("reason") ?? ""),
  );
  return data(r, { status: r.ok ? 200 : 400 });
}

export default function CourseChecks({ loaderData, actionData }: Route.ComponentProps) {
  const { course, packages, block, canAccept, items, scorm, canRecord } = loaderData;
  const busy = useNavigation().state !== "idle";
  const result = actionData as { ok: boolean; message: string } | undefined;
  const passed = packages.filter((p) => p.checks && p.checks.findings.length === 0).length;
  const toFix = packages.reduce((n, p) => n + (p.accepted ? 0 : (p.checks?.findings.length ?? 0)), 0);
  return (
    <DetailPage>
      <PhoneHead title="Package checks" sub={course.title}>
        <PackageRulesPopup />
      </PhoneHead>
      <DetailSummary
        label="About these checks"
        mark={
          <span className="k-dp-mk" aria-hidden="true">
            <KIcon name="check" size={20} />
          </span>
        }
        lines={
          <p>
            Each package of <Link to={`/admin/courses/${course.id}`}>{course.title}</Link> is checked against
            the{" "}
            <Link to={RULES_PATH} className="font-semibold text-(--acct) underline">
              package check rules
            </Link>
            {block
              ? ", and on this site a package that fails them holds the course back."
              : ", and on this site failed checks don't hold the course back."}
            {canAccept ? " An administrator can change this there." : ""}
          </p>
        }
      />
      {packages.length > 0 && (
        <DetailFigures>
          <DetailFigure label="Packages" value={packages.length} />
          <DetailFigure label="Passed every check" value={passed} small={`of ${packages.length}`}>
            <RingFigure
              percent={(passed / packages.length) * 100}
              label={`${passed} of ${packages.length} passed every check`}
            />
          </DetailFigure>
          <DetailFigure label="Findings to fix" value={toFix} bad={toFix > 0} />
        </DetailFigures>
      )}
      <LiveSay message={result?.message} urgent={Boolean(result && !result.ok)} token={result} />
      {result && <p className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}>{result.message}</p>}
      {packages.length === 0 && (
        <p className="k-dp-p">This course has no uploaded packages (SCORM, cmi5 or xAPI).</p>
      )}
      {packages.map((p) => {
        const findings = p.checks?.findings ?? [];
        return (
          <section key={p.id} id={`package-${p.id}`} aria-labelledby={`h-${p.id}`} className="k-dp-sec">
            <div className="k-dp-sh">
              <h2 id={`h-${p.id}`} className="k-dp-st">
                {p.title} <span className="font-normal normal-case tracking-normal">({p.fileName})</span>
              </h2>
            </div>
            <div className="k-dp-pad space-y-3">
              {!p.checks ? (
                <p>Not checked yet: it was uploaded before checks were added. Upload it again to check it.</p>
              ) : findings.length === 0 ? (
                <p>
                  <Tag tone="ok">Passed all {p.checks.total} checks.</Tag>
                </p>
              ) : (
                <>
                  <p>
                    <strong className="font-semibold text-(--badt)">{findings.length} to fix</strong> ·{" "}
                    {p.checks.passed} checks passed.{" "}
                    {p.accepted
                      ? `Exception accepted by ${p.accepted.name}: "${p.accepted.reason}"`
                      : block
                        ? "The course can't go to review or be published until these are fixed or an exception is recorded."
                        : "These don't stop the course going to review or being published on this site."}
                  </p>
                  <ul className="k-dp-rows mx-0!">
                    {findings.map((f, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: findings have no ids and never reorder
                      <FindingCard key={i} f={f} />
                    ))}
                  </ul>
                  {canAccept && !p.accepted && block && (
                    <Form method="post" className="space-y-2">
                      <input type="hidden" name="intent" value="accept" />
                      <input type="hidden" name="packageId" value={p.id} />
                      <label className="grid gap-1">
                        Accept an exception: why is it acceptable to use this package as it is?
                        <textarea name="reason" rows={2} className={input} required minLength={10} />
                      </label>
                      <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
                        Record the exception
                      </button>
                    </Form>
                  )}
                </>
              )}
              <div className="space-y-2 border-t border-(--hair2) pt-3">
                <h3 className="font-semibold">Test run</h3>
                {p.checks?.run ? (
                  <p>
                    Last test run by {p.checks.run.name},{" "}
                    {new Date(p.checks.run.at).toLocaleString("en-GB", {
                      day: "numeric",
                      month: "long",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/London",
                    })}
                    : {p.checks.run.reported ? "it reported to the site" : "it reported nothing"}
                    {p.checks.run.completion ? `, ${p.checks.run.completion}` : ""}
                    {p.checks.run.score !== null ? `, score ${p.checks.run.score}%` : ""}
                    {p.checks.run.refused.length ? `, ${p.checks.run.refused.length} values refused` : ""}.
                  </p>
                ) : (
                  <p>
                    A test run plays the package and shows what it reports to the site, to check it records
                    progress, completion and score properly.
                  </p>
                )}
                {scorm && items[p.id] ? (
                  <PackageTestRun
                    item={items[p.id] as NonNullable<(typeof items)[string]>}
                    context={scorm}
                    canRecord={canRecord}
                  />
                ) : (
                  <p>Test runs need the site's content address for SCORM packages to be set up.</p>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </DetailPage>
  );
}
