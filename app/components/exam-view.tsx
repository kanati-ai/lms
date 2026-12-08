import { useEffect, useRef, useState } from "react";
import { Term } from "~/components/term";
import {
  type Drawn,
  drawExam,
  type ExamItem,
  type ExamResult,
  examSummary,
  mayStart,
  type PoolQuestion,
  scoreExam,
  showsAnswers,
  timeAllowed,
  warningAt,
} from "~/config/exam-engine";
import { type Response, rightAnswer } from "~/config/questions";
import { AnswerView, emptyResponse } from "./answer-view";
import { CourseText } from "./course-text";
import { ExamResultView, type RevisitLink } from "./course-view/result";
import { AnsweredList, ExamConfirm } from "./exam-confirm";

/**
 * An exam as a learner takes it: the rules first, then one question at a time with the clock, then the result
 * as the exam's settings allow. In the author's preview the attempt is kept only while the page is open.
 */

type Attempt = {
  started: number;
  drawn: Drawn[];
  answers: Record<string, Response>;
  index: number;
  position: number;
  deadline: number | null;
  submittedAt: number | null;
  timedOut: boolean;
  result: ExamResult | null;
};
export type PreviewExams = Map<string, Attempt[]>;
export type ExamPools = Record<string, Record<string, PoolQuestion[]>>;

const button = "k-btn k-btn-alt";
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.max(0, secs % 60)).padStart(2, "0")}`;

export function ExamView({
  item,
  pools,
  memory,
  revisit = () => [],
  certificate = null,
}: {
  item: ExamItem;
  pools: Record<string, PoolQuestion[]> | undefined;
  memory: PreviewExams;
  /** The pages that teach a topic, for the result (docs/features/course-view.md, section 7). */
  revisit?: (topic: string) => RevisitLink[];
  /** In the course view's preview, the way to its finished screen. */
  certificate?: React.ReactNode;
}) {
  const [, rerender] = useState(0);
  const refresh = () => rerender((n) => n + 1);
  const attempts = memory.get(item.id) ?? [];
  const current = attempts.find((a) => a.submittedAt === null);
  const last = attempts.at(-1);
  const [viewing, setViewing] = useState<"intro" | "result">(last?.submittedAt ? "result" : "intro");
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState(false);
  // In a forward-only exam, moving on asks first, as the answer cannot be changed afterwards.
  const [movingOn, setMovingOn] = useState(false);
  const handInButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const warned = useRef<Set<string>>(new Set());

  const hand = (a: Attempt, timedOut: boolean) => {
    a.submittedAt = Date.now();
    a.timedOut = timedOut;
    a.result = scoreExam(a.drawn, a.answers, item.passMark, item.outcomeMarks);
    setConfirming(false);
    setMovingOn(false);
    setViewing("result");
    setNotice(timedOut ? "Time is up. Your answers have been handed in." : "");
    refresh();
  };

  // The clock: warnings before time runs out, and handing in when it does.
  const live = useRef(current);
  live.current = current;
  const deadline = current?.deadline ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the clock restarts only when the deadline changes; the attempt is read through a ref.
  useEffect(() => {
    if (deadline === null) return;
    const tick = () => {
      const a = live.current;
      if (!a || a.submittedAt !== null || a.deadline === null) return;
      const t = Date.now();
      setNow(t);
      const left = Math.ceil((a.deadline - t) / 1000);
      const warnings: [number, string][] = [
        [warningAt(Math.round((a.deadline - a.started) / 1000)), "time-warning"],
        [60, "last-minute"],
      ];
      for (const [at, key] of warnings)
        if (left <= at && left > 0 && !warned.current.has(key)) {
          warned.current.add(key);
          const mins = Math.ceil(left / 60);
          setNotice(
            `${left > 60 ? `${mins} minutes` : `${left} seconds`} left. Your answers are kept as you go.`,
          );
        }
      if (left <= 0) hand(a, true);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  const summaries = attempts.map((a) => ({
    submitted: a.submittedAt !== null,
    passed: a.result?.passed ?? null,
    submittedAt: a.submittedAt ? new Date(a.submittedAt) : null,
  }));
  const may = mayStart(item, summaries, new Date(now));
  const start = () => {
    const { drawn } = drawExam(item, pools ?? {}, Math.random);
    const allowed = timeAllowed(item.timeLimitMinutes, null);
    const t = Date.now();
    warned.current = new Set();
    const a: Attempt = {
      started: t,
      drawn,
      answers: {},
      index: 0,
      position: 0,
      deadline: allowed === null ? null : t + allowed * 1000,
      submittedAt: null,
      timedOut: false,
      result: null,
    };
    memory.set(item.id, [...attempts, a]);
    setNotice("");
    setViewing("intro");
    refresh();
  };

  const planned = item.plan.reduce((n, r) => n + r.count, 0);
  const available = drawExam({ ...item, shuffleQuestions: false }, pools ?? {}, () => 0).drawn.length;

  if (current) {
    const a = current;
    const d = a.drawn[a.index];
    const left = a.deadline ? Math.max(0, Math.ceil((a.deadline - now) / 1000)) : null;
    const unanswered = a.drawn.filter((x) => !a.answers[x.questionId]).length;
    const go = (to: number) => {
      a.index = to;
      if (item.navigation === "forward") a.position = Math.max(a.position, to);
      setConfirming(false);
      refresh();
    };
    const locked = item.navigation === "forward" && a.index < a.position;
    const moveOn = () => {
      // In a forward-only exam an untouched order question still counts as answered as shown.
      if (d && !a.answers[d.questionId] && d.presented.format === "order")
        a.answers[d.questionId] = emptyResponse(d.presented) as Response;
      go(a.index + 1);
    };
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-(--bg) p-3 text-sm">
          <p>
            Attempt {attempts.length}
            {item.attempts ? ` of ${item.attempts}` : ""} · {a.drawn.length - unanswered} of {a.drawn.length}{" "}
            answered
          </p>
          {left !== null && (
            <p className="font-semibold tabular-nums">
              <span className="sr-only">Time left: </span>
              <span aria-hidden="true">⏱ </span>
              {clock(left)}
            </p>
          )}
        </div>
        <div role="status" aria-live="assertive" className="text-sm">
          {notice && (
            <p className="rounded-xl border border-(--warn) bg-(--warnbg) p-3 text-(--tx)">{notice}</p>
          )}
        </div>
        {d && (
          <div className="rounded-2xl border border-(--sep) bg-(--card) p-4">
            <AnswerView
              key={d.questionId}
              p={d.presented}
              number={a.index + 1}
              of={a.drawn.length}
              value={a.answers[d.questionId] ?? emptyResponse(d.presented)}
              disabled={locked}
              onChange={(r) => {
                if (r) a.answers[d.questionId] = r;
                else delete a.answers[d.questionId];
                refresh();
              }}
            />
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {item.navigation === "free" && (
            <button type="button" className={button} disabled={a.index === 0} onClick={() => go(a.index - 1)}>
              Previous question
            </button>
          )}
          {a.index < a.drawn.length - 1 && (
            <button
              ref={nextButton}
              type="button"
              className="btn-primary h-11"
              onClick={() => (item.navigation === "forward" ? setMovingOn(true) : moveOn())}
            >
              Next question
            </button>
          )}
          <button ref={handInButton} type="button" className={button} onClick={() => setConfirming(true)}>
            Hand in
          </button>
        </div>
        {item.navigation === "forward" && (
          <p className="text-sm text-(--tx2)">Answers cannot be changed once you move on.</p>
        )}
        {movingOn && d && (
          <ExamConfirm
            title={`Move on to question ${a.index + 2}?`}
            confirm="Move on"
            back="Stay on this question"
            onConfirm={() => {
              moveOn();
              setMovingOn(false);
            }}
            onBack={() => setMovingOn(false)}
            returnFocus={() => (nextButton.current ?? handInButton.current)?.focus()}
          >
            <p>
              {a.answers[d.questionId] || d.presented.format === "order"
                ? `Your answer to question ${a.index + 1} cannot be changed once you move on.`
                : `Question ${a.index + 1} is not answered, and cannot be once you move on.`}
            </p>
          </ExamConfirm>
        )}
        {confirming && (
          <ExamConfirm
            title={
              unanswered > 0
                ? `${unanswered} question${unanswered === 1 ? " is" : "s are"} not answered. Hand in anyway?`
                : "Hand in your answers?"
            }
            confirm="Hand in now"
            back={item.navigation === "forward" ? "Back to the question" : "Back to the questions"}
            onConfirm={() => hand(a, false)}
            onBack={() => setConfirming(false)}
            returnFocus={() => handInButton.current?.focus()}
          >
            <AnsweredList
              questions={a.drawn.map((x) => ({
                text: x.presented.text,
                answered: Boolean(a.answers[x.questionId]),
              }))}
            />
            <p>
              {item.navigation === "forward"
                ? "Once handed in, your answers are marked and cannot be changed."
                : "Once handed in, your answers are marked and cannot be changed. Go back to check or change any of them first."}
            </p>
          </ExamConfirm>
        )}
        {item.navigation === "free" && (
          <nav aria-label="Questions in this exam">
            <ol className="flex flex-wrap gap-2">
              {a.drawn.map((x, i) => (
                <li key={x.questionId}>
                  <button
                    type="button"
                    aria-current={i === a.index ? "step" : undefined}
                    onClick={() => go(i)}
                    className={`h-10 min-w-10 rounded-lg border px-2 text-sm ${i === a.index ? "border-(--accf) font-semibold" : "border-(--fline)"} ${a.answers[x.questionId] ? "bg-(--accs)" : ""}`}
                  >
                    {i + 1}
                    <span className="sr-only">
                      {a.answers[x.questionId] ? ", answered" : ", not answered"}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}
      </div>
    );
  }

  if (viewing === "result" && last?.result) {
    const r = last.result;
    const answers = showsAnswers(item, r, attempts.length);
    return (
      <ExamResultView
        passed={r.passed}
        percent={item.feedback !== "result" ? r.percent : null}
        passMark={item.passMark}
        attempt={`Attempt ${attempts.length}${item.attempts ? ` of ${item.attempts}` : ""}`}
        when={`${new Date(last.submittedAt ?? Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} · ${item.timeLimitMinutes ? `time limit ${item.timeLimitMinutes} minutes` : "no time limit"}`}
        topics={item.feedback === "result" ? null : item.feedback === "outcomes" ? r.outcomes : r.topics}
        by={item.feedback === "outcomes" ? "outcome" : "topic"}
        outcomeMarks={item.outcomeMarks}
        revisit={revisit}
        notice={notice}
        answers={
          <>
            {answers && (
              <section aria-labelledby="answers-heading" className="space-y-3">
                <h2 id="answers-heading" className="font-semibold">
                  Your answers
                </h2>
                <ol className="space-y-3">
                  {last.drawn.map((x, i) => (
                    <li key={x.questionId} className="rounded-xl border border-(--sep) p-3 text-sm">
                      <p className="font-semibold">
                        {i + 1}. {x.presented.text || "Complete the sentence."}{" "}
                        <span className={r.marks[x.questionId]?.correct ? "text-(--ok)" : "text-(--badt)"}>
                          {r.marks[x.questionId]?.correct ? "Right" : "Not right"}
                        </span>
                      </p>
                      {!r.marks[x.questionId]?.correct && <p>The right answer: {rightAnswer(x.content)}</p>}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {item.feedback === "answers" && !answers && (
              <p className="text-sm text-(--tx2)">
                Your answers and the right ones are shown once you pass or have used every attempt.
              </p>
            )}
          </>
        }
        actions={
          <>
            {r.passed && certificate}
            <button type="button" className={button} onClick={() => setViewing("intro")}>
              <Term text={"Back to the exam"} />
            </button>
          </>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {item.intro && <CourseText text={item.intro} />}
      <p className="rounded-xl bg-(--bg) p-3 text-sm">{examSummary(item)}</p>
      {available < planned && (
        <p className="rounded-xl border border-(--warn) bg-(--warnbg) p-3 text-sm text-(--tx)">
          Preview note: the plan asks for {planned} questions but only {available} ready ones are available,
          so attempts have {available}.
        </p>
      )}
      {attempts.length > 0 && (
        <p className="text-sm">
          Attempts so far: {attempts.length}
          {last?.result ? `, last ${last.result.passed ? "passed" : "not passed"}` : ""}.
        </p>
      )}
      {may.ok ? (
        <button type="button" className="btn-primary h-11" disabled={available === 0} onClick={start}>
          {attempts.length ? "Start another attempt" : "Start the exam"}
        </button>
      ) : (
        <p role="status" className="text-sm">
          {may.reason}
          {may.from
            ? ` Your next attempt opens ${may.from.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}.`
            : ""}
        </p>
      )}
      {available === 0 && (
        <p className="text-sm">
          <Term text={"This exam has no ready questions yet."} />
        </p>
      )}
    </div>
  );
}
