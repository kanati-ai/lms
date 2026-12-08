import { useState } from "react";
import { Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { Big, RingFigure } from "~/components/dash-figures";
import { KIcon } from "~/components/k-icons";
import { CourseCards, DueLine, type ToDoCourse } from "~/components/learner-courses";
import { LearnerTile, PathMarks, RowMark, ThinBar, TileRow } from "~/components/learner-tiles";
import { ExampleNotice } from "~/components/learning";
import { Term } from "~/components/term";
import { Tour } from "~/components/tour";
import { waitWords } from "~/config/done-rule";
import {
  countsLine,
  daysUntil,
  inAssignedOrder,
  learningCounts,
  openWord,
  progressLine,
} from "~/config/learner-pages";
import { finishWords } from "~/config/learner-plan";
import { firstNameOf } from "~/config/names";
import { questionsPath } from "~/config/review-stage";
import { loadSettings } from "~/config/store.server";
import { greeting } from "~/config/streak";
import { exampleCertificates, exampleCourses, exampleLearning } from "~/lib/examples";
import type { FrameHandle } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { sentBackForMore } from "~/server/evidence.server";
import { learnerHome, learningStreak } from "~/server/home.server";
import { tourDone } from "~/server/learner-notifications.server";
import { homePlans, madePlan, planNow } from "~/server/learner-plan.server";
import {
  anyPublishedCourse,
  catalogueCards,
  coursePage,
  learnerCourse,
  takenBack,
} from "~/server/learning.server";
import { questionsWaiting, waitingForReview } from "~/server/reviews.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import { learnerStarterId } from "~/server/starter-courses.server";
import type { Route } from "./+types/home";

const TODAY = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Europe/London",
  });

// The top bar names the page and gives the date (docs/features/learner-design.md, section 9).
export const handle: FrameHandle<{ now: string } | undefined> = {
  title: "Home",
  frame: { title: "heading", sub: (d) => (d ? TODAY(d.now) : null) },
};

export function meta() {
  return [{ title: "Home" }];
}

/**
 * The course to carry on with, as lessons (docs/features/learner-plan.md): its next lesson and the minutes it takes,
 * the lessons done, and the date the learner's plan finishes on at their pace, when they made one.
 */
type NextLesson = {
  title: string;
  minutes: number;
  /** With nothing next while the course waits on staff, what it waits on in words (decision 0081). */
  wait: string | null;
  /** After Did not attend, where to ask for another date, as the end of the module offers it (decision 0081). */
  ask: string | null;
  /** A booked session still to come as the next step: when to go to it, as every screen says it. */
  go: string | null;
  done: number;
  lessons: number;
  /** The plan's finish in the words every screen gives it ("finish by 9 December"), once they made a plan. */
  finish: string | null;
};

/** The path of the course to carry on with: a mark for each page, its progress in words, and the page to open. */
type Path = {
  groups: { key: string; test: boolean; marks: ("d" | "h" | "t")[] }[];
  label: string;
  next: string;
};

/** A learner's home (docs/features/learner-design.md, section 9). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  // The first-visit tour (docs/features/learner-journey.md, section 8): once, when switched on, never while
  // viewing, and only once the person has a course.
  const tourDue =
    !readOnly(user) &&
    (await loadSettings(services.db, services.siteName)).help.tourOn &&
    !(await tourDone(services.db, user.id));
  // Courses waiting for this person's review, whatever else is on their home (reviewers have one).
  const reviews = user.viewOnly ? [] : await waitingForReview(services.db, user.id);
  // And the designer's questions about their comments, still to answer once their review is finished.
  const questions = user.viewOnly ? [] : await questionsWaiting(services.db, user.id);
  // Example content stands in only while there is nothing real to show: someone with a course to review sees their
  // real Home, never example courses mixed in with real work (decision 0083).
  if (reviews.length === 0 && questions.length === 0 && !(await anyPublishedCourse(services.db)))
    return {
      now: new Date().toISOString(),
      firstName: (user.name ?? "").trim().split(/\s+/)[0] ?? "",
      streak: 0,
      tour: false,
      example: true,
      home: example(),
      path: EXAMPLE_PATH as Path | null,
      next: null as NextLesson | null,
      plans: { followUps: [] } as Awaited<ReturnType<typeof homePlans>>,
      takeBacks: [] as Awaited<ReturnType<typeof takenBack>>,
      sentBack: [] as Awaited<ReturnType<typeof sentBackForMore>>,
      starterId: null,
      reviews,
      questions,
      catalogueCount: exampleCourses.length,
    };
  const now = new Date();
  const home = await learnerHome(services.db, user.id, now, readOnly(user));
  const starterId = home.courses.length === 0 ? await learnerStarterId(services.db) : null;
  const lists = (await loadSettings(services.db, services.siteName)).catalogue;
  const catalogueCount = (await catalogueCards(services.db, user.id, lists, now, readOnly(user))).length;
  // The course to carry on with shows its path, as its own page does.
  let path: Path | null = null;
  if (home.resume) {
    const found = await coursePage(services.db, user.id, home.resume.courseId, {
      now,
      readOnly: readOnly(user),
      lists,
    });
    if (found.kind === "page" && found.page.view.strip.some((g) => g.marks.length > 0))
      path = {
        groups: found.page.view.strip,
        label: found.page.view.stripLabel,
        next: found.page.view.placeName,
      };
  }
  // The next lesson, the lessons done and the plan's finish date (docs/features/learner-plan.md, "Home").
  let next: NextLesson | null = null;
  if (home.resume) {
    const lc = await learnerCourse(services.db, user.id, home.resume.courseId, now, true);
    if (lc) {
      // What is next and the finish date, as the course itself and the reminders give them: Continue opens this page.
      const plan = madePlan(lc.enrolment);
      const v = await planNow(services.db, lc, now);
      const words = finishWords(v, lc.doc.rules.certificate === "standard");
      if (v.next || v.wait)
        next = {
          title: v.next?.title ?? "",
          minutes: v.next?.minutes ?? 0,
          wait: v.next ? null : (v.wait?.words ?? null),
          ask:
            !v.next && v.wait?.waits === "date"
              ? `/help?course=${home.resume.courseId}&item=${v.wait.id}#help-ask`
              : null,
          go: v.next?.go ?? null,
          done: v.done,
          lessons: v.lessons,
          finish: plan && words.line ? words.line : null,
        };
    }
  }
  const plans = readOnly(user) ? { followUps: [] } : await homePlans(services.db, user.id, now);
  // Courses whose finishing staff took back (decision 0081): the learner is told here, plainly.
  const takeBacks = await takenBack(services.db, user.id, now);
  // Evidence sent back for more: the course waits on the learner adding to it.
  const sentBack = await sentBackForMore(services.db, user.id);
  // The greeting and the streak (the agreed learner design): the person's first name, and days in a row.
  const firstName = firstNameOf(user.name);
  const streak = readOnly(user) ? 0 : await learningStreak(services.db, user.id, now);
  return {
    now: now.toISOString(),
    firstName,
    streak,
    takeBacks,
    sentBack,
    tour: tourDue && home.courses.length > 0,
    example: false,
    home,
    path,
    next,
    plans,
    starterId,
    reviews,
    questions,
    catalogueCount,
  };
}

type Home = Awaited<ReturnType<typeof learnerHome>>;

/** Shown until courses are added, labelled as an example. */
function example(): Home {
  const now = Date.now();
  const courses = exampleLearning(new Date(now))
    .slice(0, 4)
    .map((c) => ({
      ...c,
      imageKey: "",
      cpdHours: null,
      parts: c.partsTotal,
      atLeast: false,
      shortDescription: c.type === "Course" ? "An example course" : `An example ${c.type.toLowerCase()}`,
    }));
  return {
    courses,
    resume: courses[0] ?? null,
    dueSoon: 1,
    progress: {
      finished: 1,
      total: 4,
      percent: 25,
      hours: 3.5,
      finishedThisMonth: 1,
      monthTotal: 4,
      certificates: exampleCertificates.length,
      next: courses[1]?.title ?? null,
    },
    certificates: exampleCertificates.slice(0, 3).map((c, i) => ({
      id: "example",
      courseId: "example",
      title: c.title,
      expires: i === 1 ? new Date(now + 20 * 86_400_000).toISOString() : null,
      expired: false,
      renewSoon: i === 1,
      left: i === 1 ? 8 : 100,
    })),
    topics: [
      { topic: "Reporting a concern", courses: "Safeguarding Essentials", percent: 55 },
      { topic: "Personal data", courses: "Data Protection Basics", percent: 72 },
      { topic: "Fire exits and assembly points", courses: "Fire Safety Essentials", percent: 90 },
    ],
  };
}

/** The example's path: two parts and an exam, with the place in the second part. */
const EXAMPLE_PATH: Path = {
  groups: [
    { key: "one", test: false, marks: ["d", "d", "d", "d"] },
    { key: "two", test: false, marks: ["d", "h", "t", "t", "t"] },
    { key: "test", test: true, marks: ["t"] },
  ],
  label: "Your progress. Module 1 done. Module 2 in progress, page 2 of 5. Exam not started.",
  next: "",
};

const TZ = "Europe/London";
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: TZ });
/** "1 Dec": a date short enough for the end of a row. */
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "3 days late", from the day it was due. */
function lateWords(due: string | null, now: Date): string {
  const days = due ? -daysUntil(due, now) : 0;
  return days > 0 ? `${plural(days, "day", "days")} late` : "Overdue";
}

export default function HomePage({ loaderData }: Route.ComponentProps) {
  const { home, path, next } = loaderData;
  const { t } = useTerms();
  const now = new Date(loaderData.now);
  const [touring, setTouring] = useState(loaderData.tour);
  const { resume, progress } = home;
  const linkTo = (courseId: string) => (loaderData.example ? "/learn/example" : `/learn/${courseId}`);
  const aboutOf = (courseId: string) => (loaderData.example ? null : `/learn/${courseId}/about`);
  // A home that fits where the person is (docs/features/learner-journey.md, section 7): the course to carry on with
  // is headed "Start here" until it has been opened.
  const fresh = resume ? !resume.started && resume.requiredDone === 0 : true;
  // Next up (the agreed learner design): once the course is under way, the card is headed by the lesson Continue opens.
  const nextUp = Boolean(!fresh && next && !next.wait && !next.go && next.title);
  const open = inAssignedOrder(home.courses);
  const counts = learningCounts(home.courses);
  // Actions: overdue courses (five at most), then a certificate that has run out or is about to.
  const overdue = open.filter((c) => c.status === "Overdue").slice(0, 5);
  const renew = home.certificates.filter((c) => c.expired || c.renewSoon);
  // Follow-up questions after a course (decision 0073): due ones need the learner; later ones are coming up.
  const followUpsDue = loaderData.plans.followUps.filter((f) => f.due);
  const followUpsLater = loaderData.plans.followUps.filter((f) => !f.due).slice(0, 3);
  // Refreshers: certificates that run out within four months, after the ones that need renewing now.
  const refreshers = home.certificates.filter(
    (c) => !c.expired && !c.renewSoon && c.expires && daysUntil(c.expires, now) <= 120,
  );
  const needs =
    loaderData.reviews.length +
    loaderData.questions.length +
    overdue.length +
    renew.length +
    followUpsDue.length +
    loaderData.takeBacks.length +
    loaderData.sentBack.length;
  // Coming up: what has a date still ahead, soonest first.
  const soon = open
    .filter((c) => c.due && c.status !== "Overdue")
    .sort((a, b) => String(a.due).localeCompare(String(b.due)))
    .slice(0, 4);
  // Your courses: what is still to do, in the order it was assigned (as on Learning), eight at most.
  const cards: ToDoCourse[] = open
    .slice(0, 8)
    .map((c) => ({ ...c, href: linkTo(c.courseId), about: aboutOf(c.courseId) }));
  const strongest = home.topics.at(-1);
  const weakest = home.topics[0];
  const hasRecord = progress.finished > 0 || progress.certificates > 0;
  const recordWords = t(
    `${plural(progress.finished, "course completed", "courses completed")} · ${plural(progress.certificates, "certificate", "certificates")}`,
  );
  const monthShare = progress.monthTotal ? (progress.finishedThisMonth / progress.monthTotal) * 100 : 0;
  // A certificate's course home, where it can be taken again, for a course the person is still on.
  const renewTo = (courseId: string | null) =>
    !loaderData.example && home.courses.some((c) => c.courseId === courseId)
      ? `/learn/${courseId}/about`
      : "/record";

  return (
    <div className="k-page k-lp" data-learner-home="">
      {/* Phones have no top bar: the page's name and the date are here instead. */}
      {/* Phones have no top bar. There Home opens with the greeting and days in a row (the agreed learner design, drawn
          for a phone); on a computer the top bar names the page and no page opens with a greeting (decision 0018). */}
      <div className="k-phead k-lgreet" data-home-greeting="">
        <div>
          <h1 className="sr-only">Home</h1>
          <p>
            {greeting(now)}
            {loaderData.firstName ? (
              <>
                <br />
                <b>{loaderData.firstName}</b>
              </>
            ) : null}
          </p>
          <p className="k-lead">{TODAY(loaderData.now)}</p>
        </div>
        {loaderData.streak > 1 && (
          <span className="k-lstreak" data-streak={loaderData.streak}>
            <span aria-hidden="true">●</span> {loaderData.streak} days in a row
          </span>
        )}
      </div>
      {loaderData.example && (
        <div className="mb-3">
          <ExampleNotice />
        </div>
      )}
      <div className="k-lwrap">
        <div className="k-lhome" data-calm={needs === 0 ? "" : undefined}>
          {resume ? (
            <section
              aria-labelledby="continue-h"
              className={`k-dtile k-lhero${nextUp ? " k-lhero-up" : ""}`}
              data-carry-on=""
            >
              <CourseIcon
                icon={resume.icon}
                courseId={resume.courseId}
                size={76}
                fluid
                className="k-lhero-ic"
              />
              <div className="k-lhero-tx">
                <p className="k-dth">{fresh ? "Start here" : "Carry on"}</p>
                {/* On a phone (the agreed learner design): Next up and its minutes head the card, the lesson is the
                    large line and the course is named under it with which lesson of how many. */}
                {nextUp && next && (
                  <p className="k-lnextup" data-next-up="" aria-hidden="true">
                    Next up · {next.minutes} min
                  </p>
                )}
                <h2 id="continue-h">
                  <a href={linkTo(resume.courseId)}>{resume.title}</a>
                </h2>
                {nextUp && next && (
                  <p className="k-lcap k-lofn" data-next-course="">
                    lesson {Math.min(next.done + 1, next.lessons)} of {next.lessons}
                  </p>
                )}
                <p className="k-lcap" data-progress-words="">
                  {next?.finish
                    ? `${next.done} of ${plural(next.lessons, "lesson", "lessons")} done · ${next.finish}`
                    : progressLine(resume)}
                  {next ? "" : path?.next ? ` · next: ${path.next}` : ""}
                </p>
                {next?.wait ? (
                  <p className="k-lcap k-lnext" data-next-wait="">
                    {next.wait}
                  </p>
                ) : next?.go ? (
                  <p className="k-lcap k-lnext" data-next-go="">
                    <b>{next.go}</b>
                  </p>
                ) : next ? (
                  // Under Next up the heading already names the lesson; otherwise the line names it.
                  <p className="k-lcap k-lnext" data-next-lesson="">
                    <b>
                      <span className="k-lnx">Next: </span>
                      {next.title}
                    </b>
                    <span className="k-lnm">{` · ${next.minutes} min`}</span>
                  </p>
                ) : null}
                {path ? (
                  <PathMarks groups={path.groups} label={path.label} />
                ) : (
                  <ThinBar percent={resume.percent} label={`${resume.title}: ${resume.percent}% complete`} />
                )}
              </div>
              <div className="k-lhero-go">
                <a
                  href={linkTo(resume.courseId)}
                  className="k-btn k-btn-pri k-lgo"
                  aria-label={`${openWord(resume)}: ${resume.title}`}
                  data-carry-on-button=""
                >
                  {openWord(resume)}
                </a>
                {next?.ask && (
                  <a href={next.ask} className="k-btn k-btn-alt k-lgo" data-next-ask="">
                    Ask for help
                  </a>
                )}
                {resume.due && <DueLine course={resume} now={now} className="k-lhero-due" />}
              </div>
            </section>
          ) : (
            <section
              aria-labelledby="continue-h"
              className="k-dtile k-lhero k-lhero-none"
              data-nothing-yet=""
            >
              <div className="k-lhero-tx">
                <h2 id="continue-h">Nothing in progress</h2>
                <p className="k-lcap" data-home-lead="">
                  {loaderData.starterId ? (
                    "New here? Start with a ten-minute tour of the site, or find a course in the catalogue."
                  ) : loaderData.reviews.length || loaderData.questions.length ? (
                    "No courses to do."
                  ) : (
                    <Term text={"Nothing to do at the moment. Find a course to start in the catalogue."} />
                  )}{" "}
                  <Term
                    text={`The catalogue has ${plural(loaderData.catalogueCount, "course", "courses")}.`}
                  />
                </p>
              </div>
              <div className="k-lhero-go">
                {loaderData.starterId && (
                  <a href={`/learn/${loaderData.starterId}`} className="k-btn k-btn-pri k-lgo">
                    Start here: Getting started
                  </a>
                )}
                <Link
                  to="/catalogue"
                  className={`k-btn k-lgo ${loaderData.starterId ? "k-btn-alt" : "k-btn-pri"}`}
                >
                  <Term text="Browse the catalogue" />
                </Link>
              </div>
            </section>
          )}

          {/* With nothing needing them, one quiet line in place of the card, and the other cards share its room. */}
          {needs === 0 ? (
            <p className="k-lcalm" data-needs-none="">
              <KIcon name="check" size={16} />
              All caught up. No actions.
            </p>
          ) : (
            <LearnerTile id="needs-h" label="Actions" data-tile="needs">
              <ul className="k-lrows">
                {loaderData.takeBacks.map((t) => (
                  <li key={`taken-${t.courseId}`} data-needs="taken-back">
                    <TileRow
                      to={linkTo(t.courseId)}
                      reload
                      mark={<RowMark icon="record" />}
                      name={t.title}
                      line={t.words}
                      end="Not finished"
                      late
                    />
                  </li>
                ))}
                {loaderData.sentBack.map((s) => (
                  <li key={`more-${s.courseId}-${s.itemId}`} data-needs="evidence-more">
                    <TileRow
                      to={`/learn/${s.courseId}?at=${s.itemId}`}
                      reload
                      mark={<RowMark icon="check" />}
                      name={s.title}
                      line={waitWords("more", s.task)}
                      end="Needs more"
                      late
                    />
                  </li>
                ))}
                {loaderData.reviews.map((r) => (
                  <li key={`review-${r.courseId}`} data-needs="review">
                    <TileRow
                      to={`/admin/courses/${r.courseId}/review`}
                      mark={<RowMark icon="check" />}
                      name={r.title}
                      line="Waiting for your review"
                      end={`Review by ${day(r.dueAt)}`}
                    />
                  </li>
                ))}
                {loaderData.questions.map((q) => (
                  <li key={`questions-${q.courseId}`} data-needs="questions">
                    <TileRow
                      to={questionsPath(q.courseId, q.commentId)}
                      mark={<RowMark icon="check" />}
                      name={q.title}
                      line={`The designer asked about ${q.questions === 1 ? "a comment" : `${q.questions} comments`} of yours`}
                      end="Answer"
                    />
                  </li>
                ))}
                {overdue.map((c) => (
                  <li key={`late-${c.courseId}-${c.title}`} data-needs="overdue">
                    <TileRow
                      to={linkTo(c.courseId)}
                      reload
                      mark={<RowMark course={c} />}
                      name={c.title}
                      line={progressLine(c)}
                      end={lateWords(c.due, now)}
                      late
                    />
                  </li>
                ))}
                {followUpsDue.map((f) => (
                  <li key={`follow-${f.courseId}`} data-needs="follow-up">
                    <TileRow
                      to={`/learn/${f.courseId}/follow-up`}
                      mark={<RowMark icon="check" />}
                      name={f.title}
                      line={`Follow-up questions, ${f.after} on`}
                      end="3 min"
                    />
                  </li>
                ))}
                {renew.map((c) => (
                  <li key={`cert-${c.id}-${c.title}`} data-needs="certificate">
                    <TileRow
                      to={renewTo(c.courseId)}
                      mark={<RowMark icon="record" />}
                      name={c.title}
                      line={
                        c.expired
                          ? `Certificate expired${c.expires ? ` ${day(c.expires)}` : ""}`
                          : `Certificate runs out${c.expires ? ` ${day(c.expires)}` : " soon"}`
                      }
                      end={c.expired ? "Expired" : "Renew"}
                      late={c.expired}
                    />
                  </li>
                ))}
              </ul>
            </LearnerTile>
          )}

          <LearnerTile id="month-h" label="This month" data-tile="month">
            <div className="k-dtb">
              <RingFigure
                percent={monthShare}
                label={
                  progress.monthTotal
                    ? `${progress.finishedThisMonth} of ${plural(progress.monthTotal, "course", "courses")} finished this month`
                    : "No courses to finish this month"
                }
              />
              <div className="k-dcol">
                <Big small={progress.monthTotal ? `of ${progress.monthTotal}` : undefined}>
                  {progress.finishedThisMonth}
                </Big>
                <p className="k-dcap">
                  <Term text={progress.monthTotal === 1 ? "course finished" : "courses finished"} />
                </p>
                {progress.hours > 0 && (
                  <p className="k-dcap" data-month-hours="">
                    {progress.hours} h learning
                  </p>
                )}
              </div>
            </div>
            {hasRecord && (
              <Link
                to="/record"
                className="k-lfoot"
                data-home-record=""
                // The name in one run of words: a hidden ": open Record" after the words was read with a gap before the colon.
                aria-label={`${recordWords}: open Record`}
              >
                {recordWords}
              </Link>
            )}
          </LearnerTile>

          <LearnerTile id="soon-h" label="Coming up" className="k-lhome-last" data-tile="soon">
            {soon.length + followUpsLater.length + refreshers.length === 0 ? (
              <p className="k-dcap k-lnone">Nothing with a due date.</p>
            ) : (
              <ul className="k-lrows">
                {refreshers.map((c) => (
                  <li key={`refresh-${c.id}-${c.title}`} data-coming="refresher">
                    <TileRow
                      to={renewTo(c.courseId)}
                      mark={<RowMark icon="record" />}
                      name={c.title}
                      line="Refresher due: we'll remind you nearer the time"
                      end={c.expires ? shortDay(c.expires) : ""}
                    />
                  </li>
                ))}
                {followUpsLater.map((f) => (
                  <li key={`later-${f.courseId}`} data-coming="follow-up">
                    <TileRow
                      to={`/learn/${f.courseId}/about`}
                      mark={<RowMark icon="check" />}
                      name={f.title}
                      line={`Follow-up questions, ${f.after} after finishing`}
                      end={shortDay(`${f.dueOn}T12:00:00Z`)}
                    />
                  </li>
                ))}
                {soon.map((c) => (
                  <li key={`${c.courseId}-${c.title}`}>
                    <TileRow
                      to={linkTo(c.courseId)}
                      reload
                      mark={<RowMark course={c} />}
                      name={c.title}
                      line={progressLine(c)}
                      end={shortDay(String(c.due))}
                    />
                  </li>
                ))}
              </ul>
            )}
          </LearnerTile>

          {cards.length > 0 && (
            <section aria-labelledby="courses-h" className="k-lsect" data-home-courses="">
              <div className="k-lsech">
                <div>
                  <h2 id="courses-h">
                    <Term text="Your courses" />
                  </h2>
                  <p className="k-lcap" data-home-lead="">
                    <Term text={countsLine(counts)} />
                  </p>
                </div>
                <p className="k-lsech-links">
                  <Link to="/learning">
                    <Term text="All of Learning" />
                  </Link>
                  <Link to="/catalogue">
                    <Term text={`Catalogue · ${plural(loaderData.catalogueCount, "course", "courses")}`} />
                  </Link>
                </p>
              </div>
              <CourseCards courses={cards} now={now} />
            </section>
          )}

          {home.topics.length > 0 && (
            <LearnerTile
              id="topics-h"
              label="Your results by topic"
              className="k-lhome-all"
              data-tile="topics"
            >
              <p className="k-dcap">From your exams in all your courses.</p>
              <ul className="k-lrows">
                {home.topics.map((t) => (
                  <li key={t.topic} className="k-lr k-lr-topic">
                    <span className="k-lr-tx">
                      <b>{t.topic}</b>
                      {t.courses && <small>{t.courses}</small>}
                    </span>
                    <ThinBar percent={t.percent} />
                    <em>{t.percent}%</em>
                  </li>
                ))}
              </ul>
              {strongest && weakest && strongest !== weakest && (
                <p className="k-dcap k-ltopics-say">
                  <b>{strongest.topic}</b> is your strongest topic; <b>{weakest.topic}</b> is worth another
                  look.
                </p>
              )}
            </LearnerTile>
          )}
        </div>
      </div>
      {touring && <Tour onClose={() => setTouring(false)} />}
    </div>
  );
}
