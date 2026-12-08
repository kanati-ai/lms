import type { ReactNode } from "react";
import { Form, Link, redirect } from "react-router";
import { CvIcon } from "~/components/course-view/icons";
import { FormQuestion } from "~/components/form-question";
import { Term } from "~/components/term";
import { lastsText } from "~/config/certificate-expiry";
import { timeWords } from "~/config/course-view";
import {
  audienceOptions,
  checkableModules,
  choicesFrom,
  dayLine,
  dayWords,
  finishWords,
  KNOW_CHOICES,
  KNOW_LEVELS,
  type KnowLevel,
  lessonsAndMinutes,
  PACE,
  REMINDER_TIMES,
  type ReminderSlot,
  reminderLine,
} from "~/config/learner-plan";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import {
  keepDraft,
  markNeedsCheck,
  needsCheckSet,
  needsStart,
  planNow,
  savePlan,
  storedPlan,
} from "~/server/learner-plan.server";
import { courseAccess } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/start";

/**
 * Starting a course (docs/features/learner-plan.md, decision 0073): what the course is for and what the learner will
 * be able to do; then up to three quick questions, each with an answer already chosen (their role, how much they
 * know, when suits them for a reminder); then their plan, with the date they will finish and one button to start. A
 * quick course goes straight in after the first screen. Every step is a plain form, so it works without scripts.
 */

// Like the course itself: no site menu, top bar or tab bar.
export const handle: FrameHandle<{ title?: string } | undefined> = {
  title: "Start the course",
  frame: { focus: true, trail: (d) => (d?.title ? { name: d.title } : undefined) },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Start ${loaderData?.title ?? "the course"}` }];
}

const STEPS = ["outcome", "role", "know", "check", "when", "plan"] as const;
type Step = (typeof STEPS)[number];

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const course = `/learn/${params.courseId}`;
  const access = await courseAccess(services.db, user.id, params.courseId, new Date(), readOnly(user));
  if (access.kind !== "enrolled") throw redirect(course);
  const lc = access.lc;
  const settings = await loadSettings(services.db, services.siteName);
  // Nothing is asked of someone viewing as the learner or on the visitor demo, nor once the course is under way.
  if (readOnly(user) || services.demoVisitors || !settings.help.planOn || !needsStart(lc))
    throw redirect(course);
  const url = new URL(request.url);
  const doc = lc.doc;
  const roles = audienceOptions(doc);
  const checkable = checkableModules(doc).length > 0;
  const choices = choicesFrom((k) => url.searchParams.get(k), doc);
  // "Not now" on the reminder question.
  if (url.searchParams.get("remind") === "no") choices.when = "none";
  // A plan's default for how much they know: some of it where there is a needs check to take, otherwise new.
  if (!url.searchParams.get("know") && checkable) choices.know = "some";
  const asked = url.searchParams.get("step") as Step | null;
  let step: Step = asked && STEPS.includes(asked) ? asked : "outcome";
  // Someone who chose "It's new to me" has no needs check to take.
  if (step === "check" && (choices.know === "new" || !checkable)) step = "when";
  const draft = storedPlan(lc.enrolment);
  const known = choices.know !== "new" && draft ? draft.known : [];
  const now = new Date();
  const view = await planNow(services.db, lc, now, known);
  const certificate = doc.rules.certificate === "standard";
  // The steps this course asks, so the bar at the top says how far along the learner is.
  const steps: Step[] = [
    ...(roles.length ? (["role"] as const) : []),
    ...(checkable ? (["know"] as const) : []),
    ...(checkable && choices.know !== "new" ? (["check"] as const) : []),
    "when",
    "plan",
  ];
  const tmpl = settings.notifications.lessonReminder;
  return {
    title: doc.details.title,
    courseId: params.courseId,
    step,
    steps,
    size: view.size,
    why: doc.details.why || doc.details.shortDescription,
    outcomes: doc.details.outcomes.filter((o) => o.trim()),
    // The course's time as every screen gives it (docs/features/course-view.md, section 14).
    minutes: view.minutes,
    certificate,
    lasts: certificate && doc.rules.certificateMonths ? lastsText(doc.rules.certificateMonths) : null,
    roles,
    choices,
    checkable,
    checked: url.searchParams.get("checked") === "1",
    known: view.modules.filter((m) => m.known).map((m) => m.title),
    questions: step === "check" ? await needsCheckSet(services.db, doc) : [],
    view,
    pace: PACE[view.size],
    reminders: tmpl.on,
    reminder: reminderLine({
      lesson: view.next,
      lessons: view.lessons,
      finish: view.finish,
      certificate,
      awaiting: view.awaiting,
    }),
    // The finish in the words every screen gives it (decision 0081), and how many times each title is in the course,
    // so the days name the module of a title the course uses more than once.
    finishing: finishWords(view, certificate),
    repeated: [
      ...new Set(
        doc.modules
          .flatMap((m) => m.items.map((i) => i.title.trim().toLowerCase()))
          .filter((t, i, all) => all.indexOf(t) !== i),
      ),
    ],
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const course = `/learn/${params.courseId}`;
  if (readOnly(user) || services.demoVisitors) throw redirect(course);
  const access = await courseAccess(services.db, user.id, params.courseId, new Date());
  if (access.kind !== "enrolled" || !needsStart(access.lc)) throw redirect(course);
  const form = await request.formData();
  const choices = choicesFrom((k) => (form.has(k) ? String(form.get(k)) : null), access.lc.doc);
  if (form.get("remind") === "no") choices.when = "none";
  if (form.get("intent") === "check") {
    // The needs check: the modules it shows they know are kept with the plan being made, never sent back by the page.
    const { known } = await markNeedsCheck(services.db, access.lc.doc, form);
    await keepDraft(services.db, access.lc.enrolment, { role: choices.role, know: choices.know, known });
    const q = new URLSearchParams({ step: "when", know: choices.know, checked: "1" });
    if (choices.role) q.set("role", choices.role);
    throw redirect(`/learn/${params.courseId}/start?${q}`);
  }
  const r = await savePlan(services.db, user.id, params.courseId, choices, { siteName: services.siteName });
  if (!r.ok) return { message: r.message };
  // Opening the session with no date for the learner, or asking for help with it, saves the plan first: the
  // reminders and the plan's words are kept whichever way the learner leaves (decision 0081).
  const go = String(form.get("go") ?? "");
  const [how, itemId = ""] = go.split(":");
  const item = access.lc.doc.modules.flatMap((m) => m.items).find((i) => i.id === itemId);
  if (item && how === "open") throw redirect(`${course}?at=${encodeURIComponent(item.id)}`);
  if (item && how === "help")
    throw redirect(`/help?course=${params.courseId}&item=${encodeURIComponent(item.id)}#help-ask`);
  throw redirect(r.first ? `${course}?at=${encodeURIComponent(r.first)}` : course);
}

/** One of a question's answers: a large choice the whole width of the screen, with a line under it. */
function Choice({
  name,
  value,
  checked,
  icon,
  label,
  hint,
}: {
  name: string;
  value: string;
  checked: boolean;
  icon?: ReactNode;
  label: string;
  hint?: string;
}) {
  return (
    <label className="lp-opt">
      <input type="radio" name={name} value={value} defaultChecked={checked} />
      {icon && (
        <span className="lp-ic" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="lp-optx">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

/** The fields that carry the answers given so far to the next step. */
function Carry({ keep }: { keep: Record<string, string> }) {
  return (
    <>
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
    </>
  );
}

export default function Start({ loaderData: d, actionData }: Route.ComponentProps) {
  // Every step has the bar, the outcome first among them (fault 9).
  const quickSteps = d.size === "S";
  const allSteps = quickSteps ? ["outcome"] : ["outcome", ...d.steps];
  const at = allSteps.indexOf(d.step);
  const progress = Math.round(((at + 1) / allSteps.length) * 100);
  const nextOf = (s: string) => d.steps[d.steps.indexOf(s as (typeof d.steps)[number]) + 1] ?? "plan";
  const firstStep = d.steps[0] ?? "plan";
  const about = `/learn/${d.courseId}/about`;
  const keep = { role: d.choices.role, know: d.choices.know, when: d.choices.when };
  const quick = d.size === "S";
  const top = (
    <div className="lp-top">
      <Link to={about} className="lp-x" aria-label="Close: back to the course home">
        <CvIcon name="x" size={20} />
      </Link>
      <div
        className="lp-bar"
        role="progressbar"
        aria-label="Starting the course"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        aria-valuetext={`Step ${at + 1} of ${allSteps.length}`}
        data-start-bar=""
      >
        <i style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
  const message = actionData?.message ? (
    <p className="k-note k-note-warn" role="alert">
      {actionData.message}
    </p>
  ) : null;
  // Starting straight away: the plan with every answer left as it is.
  const startNow = (label: string, quiet = false) => (
    <Form method="post" className="lp-inline">
      <input type="hidden" name="intent" value="start" />
      <Carry keep={{ ...keep, when: quick ? "none" : keep.when, know: "new" }} />
      <button type="submit" className={quiet ? "lp-quiet" : "k-btn k-btn-pri lp-big"} data-start-now="">
        {label}
        {!quiet && <CvIcon name="next" size={20} />}
      </button>
    </Form>
  );

  if (d.step === "outcome")
    return (
      <div className="lp" data-learner-plan="outcome">
        {top}
        <div className="lp-body" id="content">
          <section className="lp-hero" aria-labelledby="lp-title">
            <p className="lp-kick">Your course</p>
            <h1 id="lp-title">{d.title}</h1>
            {d.why && <p className="lp-why">{d.why}</p>}
            <p className="lp-facts">
              {[
                d.minutes ? `About ${timeWords(d.minutes)}` : "",
                d.certificate
                  ? d.lasts
                    ? `Certificate valid for ${d.lasts}`
                    : "A certificate when you finish"
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </section>
          {d.outcomes.length > 0 && (
            <section className="lp-card" aria-labelledby="lp-can">
              <h2 id="lp-can">You will be able to</h2>
              <ul className="lp-can">
                {d.outcomes.slice(0, 5).map((o) => (
                  <li key={o}>
                    <CvIcon name="tick" size={16} />
                    <span>{o}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="lp-note">
            <Term text="Your progress is saved as you go, so you can pick up on any device." />
          </p>
          {message}
        </div>
        <div className="lp-foot">
          {quick ? (
            startNow("Start")
          ) : (
            <>
              <Form method="get" className="lp-inline">
                <input type="hidden" name="step" value={firstStep} />
                <button type="submit" className="k-btn k-btn-pri lp-big" data-get-started="">
                  Get started
                  <CvIcon name="next" size={20} />
                </button>
              </Form>
              {startNow("Skip the questions and start", true)}
            </>
          )}
        </div>
      </div>
    );

  if (d.step === "role" || d.step === "know" || d.step === "when") {
    const field = d.step;
    const heading =
      field === "role"
        ? "Which describes you best?"
        : field === "know"
          ? "How much do you know already?"
          : d.pace
            ? `When suits you for ${d.pace} minutes of learning?`
            : "When suits you for a reminder?";
    const lead =
      field === "role"
        ? "Your answer goes on your plan."
        : field === "know"
          ? "Know some of it? A few questions find what you don't know yet, so you can skip the modules you already know."
          : "One reminder on working days, until you finish. You can turn reminders off in your notification preferences.";
    // After "How much you know", the needs check; the page moves on to reminders when "It's new to me" is chosen.
    const next = field === "know" ? "check" : nextOf(field);
    return (
      <Form method="get" className="lp" data-learner-plan={field}>
        {top}
        <div className="lp-body" id="content">
          <fieldset className="lp-q">
            <legend>
              <h1>{heading}</h1>
            </legend>
            <p className="lp-lead">{lead}</p>
            <div className="lp-opts">
              {field === "role" &&
                d.roles.map((r) => (
                  <Choice
                    key={r.label}
                    name="role"
                    value={r.label}
                    checked={d.choices.role === r.label}
                    label={r.label}
                    hint={r.hint}
                  />
                ))}
              {field === "know" &&
                KNOW_LEVELS.map((k: KnowLevel) => (
                  <Choice
                    key={k}
                    name="know"
                    value={k}
                    checked={d.choices.know === k}
                    icon={<CvIcon name={k === "new" ? "page" : k === "some" ? "tick" : "test"} size={20} />}
                    label={KNOW_CHOICES[k].label}
                    hint={KNOW_CHOICES[k].hint}
                  />
                ))}
              {field === "when" &&
                (Object.keys(REMINDER_TIMES) as Exclude<ReminderSlot, "none">[]).map((k) => (
                  <Choice
                    key={k}
                    name="when"
                    value={k}
                    checked={d.choices.when === k || (d.choices.when === "none" && k === "morning")}
                    icon={<CvIcon name="clock" size={20} />}
                    label={REMINDER_TIMES[k].label}
                    hint={REMINDER_TIMES[k].time}
                  />
                ))}
            </div>
          </fieldset>
          {field === "when" && d.checked && d.known.length > 0 && (
            <p className="lp-note" data-known="">
              {`You already know ${d.known.length === 1 ? "one module" : `${d.known.length} modules`}, so your plan skips ${d.known.length === 1 ? "it" : "them"}.`}
            </p>
          )}
          {field === "when" && d.reminder && (
            <section className="lp-card lp-preview" aria-labelledby="lp-looks">
              <h2 id="lp-looks">Your reminder will say</h2>
              <div className="lp-notif" data-reminder-preview="">
                <b>{d.title}</b>
                <span>{d.reminder}</span>
              </div>
            </section>
          )}
          {message}
        </div>
        <div className="lp-foot">
          <input type="hidden" name="step" value={next} />
          <Carry
            keep={field === "role" ? { know: keep.know } : field === "know" ? { role: keep.role } : keep}
          />
          {field === "when" && d.checked && <input type="hidden" name="checked" value="1" />}
          <button type="submit" className="k-btn k-btn-pri lp-big" data-continue="">
            {field === "when" ? "Turn on reminders" : "Continue"}
            <CvIcon name="next" size={20} />
          </button>
          {field === "when" && (
            <button type="submit" name="remind" value="no" className="lp-quiet">
              Not now
            </button>
          )}
        </div>
      </Form>
    );
  }

  if (d.step === "check")
    return (
      <Form method="post" className="lp" data-learner-plan="check">
        {top}
        <div className="lp-body" id="content">
          <h1>A few questions</h1>
          <p className="lp-lead">
            They find what you don't know yet. Answer what you can: anything you're not sure of stays in your
            plan. They don't count towards anything.
          </p>
          {d.questions.map((m) => (
            <section key={m.moduleId} className="lp-card" aria-labelledby={`lp-m-${m.moduleId}`}>
              <h2 id={`lp-m-${m.moduleId}`}>{m.title}</h2>
              {m.questions.map((q) => (
                <FormQuestion
                  key={q.id}
                  id={q.id}
                  presented={q.presented}
                  hidden={{ name: "q", value: `${m.moduleId}:${q.id}:${q.version}` }}
                />
              ))}
            </section>
          ))}
          {message}
        </div>
        <div className="lp-foot">
          <input type="hidden" name="intent" value="check" />
          <Carry keep={{ role: keep.role, know: keep.know }} />
          <button type="submit" className="k-btn k-btn-pri lp-big" data-continue="">
            See what I can skip
            <CvIcon name="next" size={20} />
          </button>
        </div>
      </Form>
    );

  // The plan.
  const v = d.view;
  const reminderWords =
    d.choices.when === "none" || !d.reminders
      ? "no reminders"
      : `reminders at ${REMINDER_TIMES[d.choices.when].time}`;
  return (
    <Form method="post" className="lp" data-learner-plan="plan">
      {top}
      <div className="lp-body" id="content">
        <h1>Your plan is ready</h1>
        <section className="lp-hero lp-hero-sm" aria-label="When you will finish">
          <b data-plan-finish="">{d.finishing.hero || "You already know all of it"}</b>
          {d.finishing.sub && <span data-plan-finish-sub="">{d.finishing.sub}</span>}
          <span>
            {[
              d.pace ? `${d.pace} minutes a day` : "",
              `${v.lessons - v.done} ${v.lessons - v.done === 1 ? "lesson" : "lessons"}`,
              reminderWords,
              d.choices.role,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </section>
        <section className="lp-card" aria-labelledby="lp-mods">
          <h2 id="lp-mods" className="sr-only">
            Your modules
          </h2>
          <ol className="lp-mods" data-plan-modules="">
            {v.modules.map((m) => (
              <li key={m.id} className="lp-mod" data-known={m.known ? "" : undefined}>
                <span className={`lp-dot${m.known ? " d" : ""}`} aria-hidden="true">
                  {m.known ? (
                    <CvIcon name="tick" size={16} />
                  ) : m.test ? (
                    <CvIcon name="test" size={16} />
                  ) : (
                    m.number
                  )}
                </span>
                <span className="lp-modx">
                  <b>{m.test ? m.title || "Exam" : m.title}</b>
                  <small>
                    {m.known
                      ? "Skipped: you know this"
                      : m.test
                        ? // The exam is a lesson with its minutes, so the rows add up to the course (decision 0081).
                          `${lessonsAndMinutes(m.lessons, m.minutes)} · exam`
                        : lessonsAndMinutes(m.lessons, m.minutes)}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        </section>
        {v.blocked && (
          // No finish date: what to do next, with the button there (decision 0081).
          <section className="lp-card" aria-labelledby="lp-blocked" data-plan-blocked={v.blocked.why}>
            <h2 id="lp-blocked">{d.finishing.sub.replace(/\.$/, "")}</h2>
            <p>{d.finishing.next}</p>
            <p className="lp-acts">
              {/* Each saves the plan as it is, then goes on (the form's answers go with it). */}
              <button
                type="submit"
                name="go"
                value={`open:${v.blocked.id}`}
                className="k-btn k-btn-alt"
                data-plan-open=""
              >
                {`Open ${v.blocked.title}`}
              </button>
              {v.blocked.why !== "no-date" && (
                <button
                  type="submit"
                  name="go"
                  value={`help:${v.blocked.id}`}
                  className="k-btn k-btn-alt"
                  data-plan-ask=""
                >
                  Ask for help
                </button>
              )}
            </p>
          </section>
        )}
        {d.size === "L" && v.days.length > 1 && (
          <section className="lp-card" aria-labelledby="lp-days">
            <h2 id="lp-days">Day by day</h2>
            <ol className="lp-days" data-plan-days="">
              {v.days.map((day, i) => (
                <li key={day.day}>
                  <b>{`Day ${i + 1} · ${dayWords(day.day)}`}</b>
                  <small>{dayLine(day, d.repeated)}</small>
                </li>
              ))}
            </ol>
          </section>
        )}
        {message}
      </div>
      <div className="lp-foot">
        <input type="hidden" name="intent" value="start" />
        <Carry keep={keep} />
        <button type="submit" className="k-btn k-btn-pri lp-big" data-start="">
          {v.next ? (v.next.lesson ? `Start lesson ${v.next.number}` : "Start") : "Go to the course"}
          <CvIcon name="next" size={20} />
        </button>
      </div>
    </Form>
  );
}
