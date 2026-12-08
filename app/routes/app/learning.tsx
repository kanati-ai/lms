import { Link, redirect } from "react-router";
import { HelpHint } from "~/components/help-hint";
import { CourseCards, type ToDoCourse } from "~/components/learner-courses";
import { LearnerTile, RowMark, TileRow } from "~/components/learner-tiles";
import { ExampleNotice } from "~/components/learning";
import { UndoNote } from "~/components/popup";
import { Term } from "~/components/term";
import { countsLine, inAssignedOrder, learningCounts } from "~/config/learner-pages";
import { boughtCourse } from "~/integrations/payments/points.server";
import { exampleLearning } from "~/lib/examples";
import type { FrameHandle } from "~/lib/frame";
import { anyPublishedCourse, justLeft, myLearning, rejoinCourse } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/learning";

type Loaded = { courses: unknown[]; counts: Parameters<typeof countsLine>[0] } | undefined;

// The top bar holds the page's name and its counts (docs/features/kanati-style.md, "The top bar").
export const handle: FrameHandle<Loaded> = {
  title: "Learning",
  frame: {
    title: "heading",
    sub: (d) =>
      d && d.courses.length > 0 ? (
        <span data-learning-counts="">
          <Term text={countsLine(d.counts)} />
        </span>
      ) : null,
  },
};

export function meta(_: Route.MetaArgs) {
  return [{ title: "Learning" }];
}

/**
 * Learning (docs/features/learner-design.md, sections 5 and 9): only what is left to do, as cards in the order
 * the courses were assigned, and things that help get it done. Finished courses are on Record.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const now = new Date();
  // Example content is shown only until the site has a published course.
  if (!(await anyPublishedCourse(services.db))) {
    const courses: ToDoCourse[] = inAssignedOrder(exampleLearning(now)).map((c) => ({
      ...c,
      href: "/learn/example",
      about: null,
    }));
    return { real: false as const, now: now.toISOString(), courses, counts: learningCounts(courses) };
  }
  const mine = await myLearning(services.db, user.id, now, readOnly(user));
  const courses: ToDoCourse[] = mine.courses.map((c) => ({
    courseId: c.courseId,
    title: c.title,
    shortName: c.shortName,
    icon: c.icon,
    status: c.status,
    percent: c.percent,
    requiredDone: c.requiredDone,
    requiredTotal: c.requiredTotal,
    partsDone: c.partsDone,
    partsTotal: c.partsTotal,
    partsUnit: c.partsUnit,
    started: c.started,
    minutesLeft: c.minutesLeft,
    due: c.due,
    enrolledAt: c.enrolledAt,
    href: `/learn/${c.courseId}`,
    about: `/learn/${c.courseId}/about`,
  }));
  // Back from Stripe's page having paid (decision 42): "Payment received", with the course first.
  const search = new URL(request.url).searchParams;
  const asked = search.get("bought") ?? "";
  const bought = asked && (await boughtCourse(services, user.id, asked)) ? asked : null;
  const first = bought ? courses.find((c) => c.courseId === bought) : undefined;
  // Just left a course (decision 61): said here, with Undo while it can still put them back as they were.
  const leftId = search.get("left") ?? "";
  const left = leftId ? await justLeft(services.db, user.id, leftId, now) : null;
  return {
    real: true as const,
    now: now.toISOString(),
    courses: first ? [first, ...courses.filter((c) => c !== first)] : courses,
    counts: mine.counts,
    bought: first ? first.title : null,
    left,
  };
}

/** Undo of leaving a course: back on it where they left off, or why that can't be done any more. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const form = await request.formData();
  if (form.get("intent") !== "rejoin") return { message: "That is not recognised." };
  const courseId = String(form.get("courseId") ?? "");
  const r = await rejoinCourse(services.db, user.id, courseId);
  if (r.ok) throw redirect(`/learn/${courseId}`);
  return { message: r.message };
}

export default function Learning({ loaderData, actionData }: Route.ComponentProps) {
  const { courses, counts } = loaderData;
  const now = new Date(loaderData.now);
  return (
    <div className="k-page k-lp">
      {/* Phones have no top bar: the page's name and its counts are here instead. */}
      <div className="k-phead">
        <h1>Learning</h1>
        {courses.length > 0 && (
          <p data-learning-counts="" className="k-lead">
            <Term text={countsLine(counts)} />
          </p>
        )}
      </div>
      {!loaderData.real && (
        <div className="mb-3">
          <ExampleNotice />
        </div>
      )}
      {loaderData.real && loaderData.bought && (
        <p role="status" className="k-note k-note-ok mb-3" data-payment-received="">
          Payment received. {loaderData.bought} is in your learning: choose it to start. Stripe emails your
          receipt, and we've sent you a confirmation.
        </p>
      )}
      {actionData?.message ? (
        <p role="alert" className="k-note k-note-bad mb-3">
          {actionData.message}
        </p>
      ) : (
        loaderData.real &&
        loaderData.left && (
          <div className="mb-3">
            <UndoNote
              message={`You have left ${loaderData.left.title}. Your progress is kept.`}
              fields={{ intent: "rejoin", courseId: loaderData.left.courseId }}
              undoLabel={`Undo: go back on ${loaderData.left.title}`}
              takeFocus
            />
          </div>
        )
      )}
      <div className="k-lstack">
        {courses.length > 0 ? (
          <section aria-label="Courses to do">
            {loaderData.real && (
              <div className="k-lhint">
                <HelpHint id="learning.courses" />
              </div>
            )}
            <CourseCards courses={courses} now={now} />
          </section>
        ) : (
          <section aria-labelledby="nothing-left" className="k-dtile k-lempty k-lnarrow">
            <h2 id="nothing-left">
              <Term text={"You have no courses left to do."} />
            </h2>
            <p className="k-dcap">
              <Term
                text={"Courses you finish are kept on Record. To take something new, look in the Catalogue."}
              />
            </p>
            <p>
              <Link to="/catalogue" className="k-btn k-btn-pri">
                <Term text={"Find a course in the Catalogue"} />
              </Link>
            </p>
          </section>
        )}
        <LearnerTile id="getting-it-done" label="Need a hand?" className="k-lnarrow">
          <div className="k-lrows">
            <TileRow
              to="/help"
              mark={<RowMark icon="help" />}
              name="Ask for help"
              line="Stuck on something?"
            />
          </div>
        </LearnerTile>
      </div>
    </div>
  );
}
