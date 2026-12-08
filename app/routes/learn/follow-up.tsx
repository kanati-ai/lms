import { Form, Link, redirect } from "react-router";
import { CvIcon } from "~/components/course-view/icons";
import { FormQuestion } from "~/components/form-question";
import { afterWords, dayWords } from "~/config/learner-plan";
import type { FrameHandle } from "~/lib/frame";
import { answerFollowUp, followUpNow, followUpsOf } from "~/server/learner-plan.server";
import { courseAccess } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/follow-up";

/**
 * A follow-up quiz after a course (docs/features/learner-plan.md, "Follow-up quizzes"; playbook F1 to F5): 3 to 5
 * quick questions about a week, a month and, for outcomes that fade quickly, 3 and 6 months after finishing. Under
 * 3 minutes on a phone; one plain form, so it works without scripts. Each answer then says what was right and why.
 * Nothing it finds changes the learner's certificate.
 */

export const handle: FrameHandle<{ title?: string } | undefined> = {
  title: "Follow-up",
  frame: { focus: true, trail: (d) => (d?.title ? { name: d.title } : undefined) },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Follow-up questions: ${loaderData?.title ?? "a course"}` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const access = await courseAccess(services.db, user.id, params.courseId, new Date(), readOnly(user));
  if (access.kind !== "enrolled") throw redirect(`/learn/${params.courseId}`);
  const lc = access.lc;
  const now = new Date();
  // Drawing one is the only thing kept on opening: never while viewing as someone or on the visitor demo.
  const page = readOnly(user) || services.demoVisitors ? null : await followUpNow(services.db, lc, now);
  const schedule = await followUpsOf(services.db, lc.enrolment, lc.doc, now);
  const later = schedule.find((s) => s.state === "later");
  return {
    title: lc.doc.details.title,
    courseId: params.courseId,
    finished: lc.enrolment.status === "completed",
    page,
    later: later ? { after: afterWords(later.day), dueOn: later.dueOn } : null,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  if (readOnly(user) || services.demoVisitors) throw redirect(`/learn/${params.courseId}/follow-up`);
  const access = await courseAccess(services.db, user.id, params.courseId, new Date());
  if (access.kind !== "enrolled") throw redirect(`/learn/${params.courseId}`);
  const form = await request.formData();
  await answerFollowUp(services.db, access.lc, String(form.get("followUp") ?? ""), form);
  throw redirect(`/learn/${params.courseId}/follow-up`);
}

export default function FollowUp({ loaderData: d }: Route.ComponentProps) {
  const p = d.page;
  const top = (
    <div className="lp-top">
      <Link to="/home" className="lp-x" aria-label="Close: back to Home">
        <CvIcon name="x" size={20} />
      </Link>
    </div>
  );
  if (!p)
    return (
      <div className="lp" data-follow-up="none">
        {top}
        <div className="lp-body" id="content">
          <h1>No follow-up questions today</h1>
          <p className="lp-lead">
            {!d.finished
              ? `Follow-up questions come once you have finished ${d.title}: about a week and a month later.`
              : d.later
                ? `Your next follow-up for ${d.title} is ${d.later.after} after you finished, on ${dayWords(d.later.dueOn)}.`
                : `You have answered every follow-up for ${d.title}.`}
          </p>
        </div>
        <div className="lp-foot">
          <Link to="/home" className="k-btn k-btn-pri lp-big">
            Go to Home
            <CvIcon name="next" size={20} />
          </Link>
        </div>
      </div>
    );
  const after = afterWords(p.entry.day);
  if (p.answered)
    return (
      <div className="lp" data-follow-up="answered">
        {top}
        <div className="lp-body" id="content">
          <p className="lp-kick">{`${d.title} · ${after} on`}</p>
          <h1 data-follow-up-score="">{`${p.answered.right} of ${p.answered.total} right`}</h1>
          <p className="lp-lead">
            {p.answered.right === p.answered.total
              ? "All of it has stuck. Your answers don't change your certificate."
              : "What you missed is below, with the reason. Your answers don't change your certificate."}
          </p>
          <ol className="lp-fb">
            {p.answered.marks.map((m) => (
              <li key={m.questionId} className="lp-card" data-correct={m.correct ? "" : undefined}>
                <p className="lp-fq">{m.text}</p>
                <p className={`lp-verdict ${m.correct ? "ok" : "no"}`}>
                  <CvIcon name={m.correct ? "tick" : "cross"} size={16} />
                  {m.correct ? "Right." : "Not this time."}
                </p>
                {!m.correct && m.mark.feedback && <p className="lp-why">{m.mark.feedback}</p>}
                {m.mark.answer && (
                  <p className="lp-why">
                    {m.correct ? "" : `The answer: ${m.mark.answer.text}. `}
                    {m.mark.answer.reason}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
        <div className="lp-foot">
          <Link to="/home" className="k-btn k-btn-pri lp-big">
            Done
            <CvIcon name="next" size={20} />
          </Link>
          <Link to={`/learn/${d.courseId}/about`} className="lp-quiet">
            Look over the course
          </Link>
        </div>
      </div>
    );
  return (
    <Form method="post" className="lp" data-follow-up="questions">
      {top}
      <div className="lp-body" id="content">
        <p className="lp-kick">{`${d.title} · ${after} on`}</p>
        <h1>{`${p.questions.length} quick questions`}</h1>
        <p className="lp-lead">
          To keep it fresh. Under 3 minutes; your answers don't change your certificate.
        </p>
        {p.questions.map((q, i) => (
          <FormQuestion
            key={q.id}
            id={q.id}
            presented={q.presented}
            className="lp-card lp-cq"
            before={<span className="lp-n">{`${i + 1} of ${p.questions.length}`}</span>}
          />
        ))}
      </div>
      <div className="lp-foot">
        <input type="hidden" name="followUp" value={p.id} />
        <button type="submit" className="k-btn k-btn-pri lp-big" data-follow-up-send="">
          Check my answers
          <CvIcon name="next" size={20} />
        </button>
      </div>
    </Form>
  );
}
