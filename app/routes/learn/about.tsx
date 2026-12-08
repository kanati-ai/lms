import { type ReactNode, useState } from "react";
import { data, Form, Link, redirect } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { CategoryLabel } from "~/components/course-card";
import { CvIcon } from "~/components/course-view/icons";
import { HelpHint } from "~/components/help-hint";
import { KIcon } from "~/components/kanati";
import { overdueText } from "~/components/learner-courses";
import { PathMarks } from "~/components/learner-tiles";
import { PreviewDevice } from "~/components/preview-device";
import { Term } from "~/components/term";
import { Tour } from "~/components/tour";
import { lastsText } from "~/config/certificate-expiry";
import { lookProps } from "~/config/course-look";
import { moduleHeading } from "~/config/course-model";
import { previewSize } from "~/config/course-preview";
import { type AboutPart, aboutTime, holdsWords, timeWords } from "~/config/course-view";
import {
  ASSIGNED_ONLY,
  cpdText,
  dueLine,
  fullDay,
  pageButton,
  partsDoneWords,
  validityText,
} from "~/config/learner-pages";
import { loadSettings } from "~/config/store.server";
import { BuyPanel, type Offer } from "~/integrations/payments/points";
import { buyProblem, offersFor, paymentNeeded } from "~/integrations/payments/points.server";
import type { FrameHandle } from "~/lib/frame";
import { checkPageUrl, checkUrlFor, scanCode } from "~/server/certificates.server";
import { previewCourse } from "~/server/course-preview.server";
import { tourDone } from "~/server/learner-notifications.server";
import { coursePage, coursePagePreview } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/about";

type Loaded =
  | {
      page: {
        courseId: string;
        title: string;
        status: string | null;
        category: string;
        view: { minutes: number | null; atLeast: boolean };
      };
      preview: unknown;
    }
  | undefined;

// The top bar says what the page is; the course's title is the page's own heading.
export const handle: FrameHandle<Loaded> = {
  title: "Course home",
  frame: {
    title: "label",
    sub: (d) =>
      d
        ? [d.page.category, d.page.view.minutes ? aboutTime(d.page.view.minutes) : ""]
            .filter(Boolean)
            .join(" · ") || null
        : null,
    // Where Back leads: Learning once enrolled, otherwise the Catalogue. A preview shows the page exactly as a learner
    // sees it, so its Back is a learner's too; the way back to the course builder is in the preview's own note.
    trail: (d) =>
      !d ? undefined : { under: d.page.status !== null ? "/learning" : "/catalogue", name: d.page.title },
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.page.title ?? "Course" }];
}

/**
 * The course home (docs/features/learner-design.md, sections 5 and 9): what a course is, what is in it and what it
 * gives, with one button to start or carry on. It follows the same rules as the course itself: a person who may not see
 * the course is refused, and one barred by the course's rule is sent to the course's address, which says who it
 * is for.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const now = new Date();
  const lists = (await loadSettings(services.db, services.siteName)).catalogue;
  // Preview as a learner, from the course builder: the draft (or a published version) with nothing recorded.
  const url = new URL(request.url);
  const asked = url.searchParams.get("preview");
  if (asked) {
    const shown = await previewCourse(services, request, params.courseId, asked);
    return {
      page: coursePagePreview(shown.course.id, shown.doc, lists),
      check: null,
      now: now.toISOString(),
      // A preview shows what any learner sees: the sample certificate is for "Your name", not the designer's.
      learnerName: "Your name",
      preview: {
        version: shown.version,
        size: previewSize(url.searchParams.get("size")),
        raw: asked,
        // Shown inside the preview's phone or tablet frame (app/components/preview-device.tsx).
        framed: url.searchParams.get("frame") === "preview",
      },
      tour: false,
      buy: null,
    };
  }
  const user = await requireUser(services, request);
  const found = await coursePage(services.db, user.id, params.courseId, {
    now,
    readOnly: readOnly(user),
    lists,
  });
  if (found.kind === "none") throw data("That course could not be found.", { status: 404 });
  if (found.kind === "barred") throw redirect(`/learn/${params.courseId}`);
  const page = found.page;
  // Course purchases (decision 42, point 4): someone not on a priced course sees its price and Buy where Start
  // would be. A priced course is never enrolled on free: without a way to buy it, it shows no Start at all.
  let buy: { offer: Offer; cancelled: boolean; problem: string | null } | null = null;
  if (
    page.status === null &&
    page.standing === "can-enrol" &&
    (await paymentNeeded(services, page.courseId))
  ) {
    const offer = (await offersFor(services, [page.courseId])).get(page.courseId);
    if (offer)
      buy = {
        offer,
        cancelled: url.searchParams.get("cancelled") === "1",
        problem: buyProblem(url.searchParams.get("problem")),
      };
    else page.standing = "assigned-only";
  }
  // The code on the certificate opens the site's check page: for the certificate itself once it is held.
  const check = page.certificate
    ? scanCode(page.held ? checkUrlFor(services.baseURL, page.held.number) : checkPageUrl(services.baseURL))
    : null;
  // The first-visit tour (docs/features/learner-journey.md, section 8), here or on Home, whichever comes first.
  // The course itself has no site menu for the tour to point at (decision 0022), so it starts here.
  const tour =
    !readOnly(user) &&
    page.status !== null &&
    (await loadSettings(services.db, services.siteName)).help.tourOn &&
    !(await tourDone(services.db, user.id));
  return { page, check, now: now.toISOString(), learnerName: user.name.trim(), preview: null, tour, buy };
}

/** One fact about the course: a small label, the figure and its unit. */
function Fact({ label, pre, figure, unit }: { label: string; pre?: string; figure: string; unit: string }) {
  return (
    <div className="k-cfact">
      <dt>{label}</dt>
      <dd>
        <span className="k-fv">
          {pre && <span className="k-fpre">{`${pre} `}</span>}
          {figure}
        </span>
        <span className="k-fu">{unit}</span>
      </dd>
    </div>
  );
}

/** "4 pages, one a video", or "2 pages and 1 exam": how much a part holds. */
const pagesWords = (p: AboutPart): string => holdsWords(p.kinds);

/** One part in "The modules": its place, title, size and time, and whether it is done, the one you are on, or not started. */
function PartRow({
  part,
  play,
  listing,
  enrolled,
}: {
  part: AboutPart;
  play: string | null;
  listing: "parts" | "pages";
  enrolled: boolean;
}) {
  const here = part.state === "here";
  const length = part.test
    ? [
        part.questions ? `${part.questions} ${part.questions === 1 ? "question" : "questions"}` : "",
        part.minutes ? aboutTime(part.minutes) : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : [listing === "parts" ? pagesWords(part) : "", part.minutes ? aboutTime(part.minutes) : ""]
        .filter(Boolean)
        .join(" · ");
  const name = part.test || listing === "pages" ? part.title : moduleHeading(part.number, part.title);
  return (
    <li
      data-part-state={part.state}
      className={`k-part ${part.state === "done" ? "done" : here ? "next" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`k-pn${part.colour && part.state !== "done" ? " k-mcol" : ""}`}
        data-c={part.colour}
      >
        {part.state === "done" ? (
          <KIcon name="tick" size={16} />
        ) : part.test ? (
          <CvIcon name="test" size={16} />
        ) : (
          part.number
        )}
      </span>
      <div className="k-nt">
        <h3 id={`part-${part.id}`}>{name}</h3>
        <p className="k-n2">
          {here && part.at && (
            <b>
              You are on page {part.at.n} of {part.at.of}
              {length ? " · " : ""}
            </b>
          )}
          {length}
        </p>
      </div>
      {part.state === "done" && <span className="k-pst">Done</span>}
      {here &&
        (play ? (
          <a href={play} className="k-pill" aria-describedby={`part-${part.id}`}>
            Continue
          </a>
        ) : (
          <span className="k-pill">Continue</span>
        ))}
      {part.state === "to-come" && enrolled && <span className="k-pst">Not started</span>}
    </li>
  );
}

/**
 * The certificate as it will look, with the learner's own name. It is drawn as white paper in light and dark, so
 * its own colours are fixed.
 */
function CertificatePreview({
  name,
  title,
  line,
  check,
}: {
  name: string;
  title: string;
  line: string;
  check: { size: number; path: string } | null;
}) {
  return (
    <div data-certificate-preview="" className="k-cert">
      <div className="k-certx">
        <p className="k-ce1">Certificate of completion</p>
        <p data-certificate-name="" className="k-ce2">
          {name || "Your name"}
        </p>
        <p className="k-ce3">{title}</p>
        <p data-certificate-line="" className="k-ce4">
          {line}
        </p>
      </div>
      {check && (
        <div className="k-qr">
          <svg
            viewBox={`-2 -2 ${check.size + 4} ${check.size + 4}`}
            shapeRendering="crispEdges"
            aria-hidden="true"
            focusable="false"
          >
            <path d={check.path} fill="currentColor" />
          </svg>
          <p>Scan to check</p>
        </div>
      )}
    </div>
  );
}

export default function AboutCourse({ loaderData }: Route.ComponentProps) {
  const b = loaderData.buy;
  return (
    <CourseAbout
      data={loaderData}
      buy={b ? <BuyPanel offer={b.offer} cancelled={b.cancelled} error={b.problem} /> : undefined}
    />
  );
}

/** What the course home shows, as its loader gives it; the public course page gives the same (decision 42). */
export type AboutData = Pick<
  Route.ComponentProps["loaderData"],
  "page" | "check" | "learnerName" | "preview" | "now" | "tour"
>;

/**
 * The course home's body, shared with the public course page (decision 42): `buy` takes the place of Start for a
 * course that is bought, `back` gives the page a way back of its own (the public page has no frame round it to give
 * one), and `signedOut` (the public page) shows no progress at all, as someone not signed in has none.
 */
export function CourseAbout({
  data: loaderData,
  buy,
  back: backTo,
  signedOut = false,
}: {
  data: AboutData;
  buy?: ReactNode;
  back?: { to: string; label: string } | null;
  signedOut?: boolean;
}) {
  const { page: c, check, learnerName, preview } = loaderData;
  // The course's own look (decision 0089): its scheme's shades, which the page's colours then follow.
  const look = lookProps({ scheme: c.scheme });
  const [touring, setTouring] = useState(loaderData.tour);
  const size = preview?.framed
    ? "&frame=preview"
    : preview && preview.size !== "desktop"
      ? `&size=${preview.size}`
      : "";
  const play = preview ? `/learn/${c.courseId}?preview=${preview.raw}${size}` : `/learn/${c.courseId}`;
  const again = preview ? `${play}&at=resume&again=1` : `/learn/${c.courseId}?again=1`;
  const now = new Date(loaderData.now);
  const v = c.view;
  const button = pageButton(c.standing);
  const enrolled = c.status !== null;
  const finished = c.standing === "completed";
  const begun = c.standing === "begun";
  const due =
    enrolled && !finished && c.due ? dueLine({ status: c.status ?? "Not started", due: c.due }, now) : null;
  const lessons = v.parts.filter((p) => !p.test);
  const partCount = v.partCount;
  const test = v.parts.find((p) => p.test) ?? null;
  // Only what counts towards finishing (worked out with the parts): the same words as Learning and Home.
  const doneWords = partsDoneWords(v.progress.done, v.progress.total, v.progress.unit);
  const left = v.minutesLeft ? `${aboutTime(v.minutesLeft)} left` : "";
  const facts: { label: string; pre?: string; figure: string; unit: string }[] = [];
  if (v.minutes)
    facts.push({
      label: "Time",
      // "About", as every other screen writes the course's time: "About 2 hours".
      pre: "About",
      // The course's one time, written as every screen writes it (decision 0081): its first number is the figure and
      // the rest of the words follow it ("2" "hours 30 minutes, about 1 hour left").
      figure: timeWords(v.minutes).split(" ")[0] ?? "",
      // Begun with nothing done, the time left is the whole time: said once, "About 22 minutes left".
      unit: `${timeWords(v.minutes).split(" ").slice(1).join(" ")}${
        !begun || !v.minutesLeft
          ? ""
          : aboutTime(v.minutesLeft) === aboutTime(v.minutes)
            ? " left"
            : `, ${aboutTime(v.minutesLeft)} left`
      }`,
    });
  if (lessons.length)
    facts.push({
      label: "Modules",
      figure: String(partCount),
      unit: test ? "and an exam" : partCount === 1 ? "module" : "modules",
    });
  if (c.passMark !== null)
    facts.push({
      label: "Pass mark",
      figure: `${Math.round(c.passMark * 10) / 10}%`,
      unit: test?.questions ? `${test.questions} ${test.questions === 1 ? "question" : "questions"}` : "exam",
    });
  if (c.cpdHours)
    facts.push({
      label: "CPD",
      figure: String(Math.round(c.cpdHours * 100) / 100),
      unit: c.cpdHours === 1 ? "hour" : "hours",
    });
  // A certificate held says its own date; one still to earn says how long the course's certificates last.
  const validity = c.held
    ? validityText(c.held.expiresAt, now)
    : c.certificateMonths
      ? `valid for ${lastsText(c.certificateMonths)}`
      : "does not expire";
  const certificateLine = [
    validity.charAt(0).toUpperCase() + validity.slice(1),
    c.cpdHours ? cpdText(c.cpdHours) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const goodToKnow: [string, string][] = [];
  if (c.audience) goodToKnow.push(["Who it's for", c.audience]);
  if (v.prerequisites) goodToKnow.push(["What you need", v.prerequisites]);
  if (c.level) goodToKnow.push(["Level", c.level]);
  goodToKnow.push(["Your place", "Saved on every page, on any device"]);
  if (c.publishedAt) goodToKnow.push(["Last updated", fullDay(c.publishedAt)]);
  if (c.approvedAt) goodToKnow.push(["Approved in review", fullDay(c.approvedAt)]);
  const goLabel = button && !button.enrols && begun && v.placeName ? v.placeName : "";

  const outcomesPane = c.outcomes.length > 0 && (
    <section aria-labelledby="course-outcomes" className="k-pane" data-outcomes="">
      <div className="k-sech">
        <h2 id="course-outcomes">You will be able to</h2>
      </div>
      {v.why && (
        <p className="k-cwhy" data-why="">
          {v.why}
        </p>
      )}
      <ul className="k-outs">
        {c.outcomes.map((o) => (
          <li key={o}>
            <span aria-hidden="true" className="k-tick">
              <KIcon name="tick" size={16} />
            </span>
            <span className="min-w-0">{o}</span>
          </li>
        ))}
      </ul>
    </section>
  );
  const partsTitle = v.listing === "pages" ? "The pages" : "The modules";
  const partsPane = v.parts.length > 0 && (
    <section aria-labelledby="course-parts" className="k-pane">
      <div className="k-sech">
        <span className="flex items-center gap-1">
          <h2 id="course-parts">{partsTitle}</h2>
          {enrolled && <HelpHint id="course.parts" />}
        </span>
      </div>
      <ol className="k-parts">
        {v.parts.map((p) => (
          <PartRow
            key={p.id}
            part={p}
            listing={v.listing}
            enrolled={enrolled}
            play={button && !button.enrols ? play : null}
          />
        ))}
      </ol>
    </section>
  );
  const assessedPane = v.assessed.length > 0 && (
    <section aria-labelledby="course-assessed" className="k-pane">
      <div className="k-sech">
        <span className="flex items-center gap-1">
          <h2 id="course-assessed">How you are assessed</h2>
          <HelpHint id="course.assessed" />
        </span>
      </div>
      <dl className="k-gtk">
        {v.assessed.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
  const earnPane = c.certificate && (
    <section aria-labelledby="course-earn" className="k-pane">
      <div className="k-sech">
        <h2 id="course-earn">What you get</h2>
      </div>
      <div className="k-certwrap">
        <CertificatePreview name={learnerName} title={c.title} line={certificateLine} check={check} />
        {c.held && (
          <p className="k-n2 mt-2">
            You hold this certificate, number {c.held.number}.{" "}
            <a href={`/certificates/${c.held.id}`} className="k-lnk">
              Download it<span className="sr-only"> (PDF)</span>
            </a>
          </p>
        )}
      </div>
    </section>
  );
  const knowPane = (
    <section aria-labelledby="course-know" className="k-pane">
      <div className="k-sech">
        <h2 id="course-know">Good to know</h2>
      </div>
      <dl className="k-gtk">
        {goodToKnow.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );

  const note = preview && !preview.framed && (
    <p data-preview="" className="k-note k-note-warn [&_a]:text-(--acct) [&_a]:underline">
      <strong>Preview{preview.version ? ` of version ${preview.version}` : " of the draft"}.</strong> This is
      what a learner sees. Nothing is recorded.{" "}
      <Link to={`/admin/courses/${c.courseId}`}>Back to the course builder</Link>{" "}
      <Link to={`${play}&at=resume`}>See the carry-on screen</Link>
    </p>
  );
  // A phone or a tablet: the page itself, in a frame of that width, so it lays out as on that device.
  if (preview && preview.size !== "desktop" && !preview.framed)
    return (
      <div className="k-page mx-auto max-w-[1440px]">
        {note}
        <PreviewDevice
          size={preview.size}
          src={`/learn/${c.courseId}/about?preview=${preview.raw}&frame=preview`}
        />
      </div>
    );

  return (
    <article
      className={`k-page k-lp k-lstack${look.className ? ` ${look.className}` : ""}`}
      data-course-page={c.courseId}
      data-course-look={look.className ? "own" : undefined}
      style={look.style}
    >
      {note}
      {backTo && (
        <p>
          <Link to={backTo.to} className="k-cback">
            <KIcon name="back" size={16} />
            Back to {backTo.label}
          </Link>
        </p>
      )}
      <div className="k-lwrap">
        <header className="k-dtile k-lhero k-chead" data-course-head="">
          <CourseIcon icon={c.icon} courseId={c.courseId} size={76} fluid className="k-lhero-ic" />
          <div className="k-lhero-tx">
            {c.logo && (
              <img
                className="cv-logo k-clogo"
                src={`/files/${c.logo.imageKey}`}
                alt={c.logo.alt}
                data-course-logo=""
              />
            )}
            {c.category && <CategoryLabel>{c.category}</CategoryLabel>}
            <h1>{c.title}</h1>
            {c.summary && <p data-course-summary="">{c.summary}</p>}
            {enrolled && !finished && (
              <>
                {begun && <PathMarks groups={v.strip} label={v.stripLabel} />}
                <p data-progress-words="" className="k-chead-prog">
                  {begun ? (
                    <>
                      <strong>{doneWords}</strong>
                      {left && ` · ${left}`}
                    </>
                  ) : (
                    <>
                      <strong>Not started</strong>
                      {v.minutes ? ` · ${aboutTime(v.minutes)}` : ""}
                    </>
                  )}
                </p>
              </>
            )}
            {finished && (
              <p data-course-completed="" className="k-chead-prog">
                <span className="k-okt">
                  <KIcon name="tick" size={16} className="mr-0.5 inline align-[-1px]" />
                  Completed
                </span>
                {c.completedAt && <span> {fullDay(c.completedAt)}</span>}
              </p>
            )}
          </div>
          <div className="k-lhero-go k-chgo">
            {buy && !enrolled && buy}
            {!buy && button?.enrols && (
              <Form method="post" action={`/learn/${c.courseId}`}>
                <input type="hidden" name="intent" value="enrol" />
                <button type="submit" className="k-dgo" data-course-button="">
                  {button.word}
                </button>
              </Form>
            )}
            {button && !button.enrols && (
              <a
                href={play}
                className={`k-dgo${goLabel ? " k-dgo-two" : ""}`}
                data-course-button=""
                // Named by its words as seen, "Continue Module 2, …": a hidden colon between them was read with a gap before it.
              >
                {goLabel ? (
                  <>
                    <b>{button.word}</b>
                    <small>{goLabel}</small>
                  </>
                ) : (
                  button.word
                )}
              </a>
            )}
            {!button && !buy && (
              <p data-course-assigned="" className="k-note">
                <Term text={`${ASSIGNED_ONLY}: you cannot enrol yourself on this course.`} />
              </p>
            )}
            {enrolled && !finished && (due || v.lastHere) && (
              <p data-due="" className={`k-chd ${due?.overdue ? overdueText : ""}`}>
                {[due?.text, v.lastHere ? `last here ${v.lastHere}` : ""].filter(Boolean).join(" · ")}
              </p>
            )}
            {enrolled && !finished && v.waitWords && (
              // Nothing is next while the course waits on staff: what it waits on, as Home says it.
              <p data-course-wait="" className="k-chd">
                {v.waitWords}
              </p>
            )}
            {enrolled && !finished && v.goWords && (
              // A booked session still to come is the next step: when to go to it, as Home says it.
              <p data-course-go="" className="k-chd">
                {v.goWords}
              </p>
            )}
            {(begun || finished) && button && !button.enrols && (
              <span className="inline-flex items-center gap-1 self-center">
                <a href={again} className="k-cagain" data-start-again="">
                  <CvIcon name="again" size={16} />
                  Start again
                </a>
                <HelpHint id="course.start-again" />
              </span>
            )}
          </div>
        </header>
      </div>

      {outcomesPane}

      {facts.length > 0 && (
        <dl data-course-facts="" className="k-cfacts">
          {facts.map((f) => (
            <Fact key={f.label} {...f} />
          ))}
        </dl>
      )}

      <div className="k-cgrid">
        {(partsPane || assessedPane) && (
          <div className="k-stack">
            {partsPane}
            {assessedPane}
          </div>
        )}
        <div className="k-stack">
          {earnPane}
          {knowPane}
        </div>
      </div>
      {touring && <Tour onClose={() => setTouring(false)} />}
    </article>
  );
}
