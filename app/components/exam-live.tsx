import { useEffect, useRef, useState } from "react";
import { Term } from "~/components/term";
import type { ExamItem } from "~/config/exam-engine";
import { examSummary, warningAt } from "~/config/exam-engine";
import type { Response } from "~/config/questions";
import type { LearnerAttempt, LearnerResult } from "~/server/exams.server";
import { AnswerView, emptyResponse } from "./answer-view";
import { CourseText } from "./course-text";
import { ExamResultView, type RevisitLink } from "./course-view/result";
import { AnsweredList, ExamConfirm } from "./exam-confirm";

/**
 * An exam for an enrolled learner. The server draws the questions, keeps the clock, saves every answer as it
 * is given and marks the attempt; this page shows the time left and warns before it runs out.
 */

const button = "k-btn k-btn-alt";
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.max(0, secs % 60)).padStart(2, "0")}`;

type ServerReply<T> = ({ ok: true } & T) | { ok: false; message: string };

export function ExamLive({
  item,
  courseId,
  summary,
  onFinished,
  revisit = () => [],
  certificate = null,
}: {
  item: ExamItem;
  courseId: string;
  /** Attempts used so far and the last result, from the course home. */
  summary: { attempts: number; lastPassed: boolean | null; freeRetake?: boolean };
  onFinished: () => void;
  /** The pages that teach a topic, for the result (docs/features/course-view.md, section 7). */
  revisit?: (topic: string) => RevisitLink[];
  /** The way to the finished screen, once the course is finished. */
  certificate?: React.ReactNode;
}) {
  const [attempt, setAttempt] = useState<LearnerAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, Response>>({});
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<LearnerResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // In a forward-only exam, moving on asks first, as the answer cannot be changed afterwards.
  const [movingOn, setMovingOn] = useState(false);
  const handInButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const [showAnswers, setShowAnswers] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const warned = useRef(new Set<string>());
  const startedAt = useRef(Date.now());
  const integrity = item.integrity;
  const recording = integrity.record;

  const call = async <T,>(body: object): Promise<ServerReply<T>> => {
    try {
      const res = await fetch(`/learn/${courseId}/exam/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await res.json()) as ServerReply<T>;
    } catch {
      return { ok: false, message: "That did not reach the server. Check the connection and try again." };
    }
  };

  const start = async (fullScreen = false) => {
    if (fullScreen) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Full screen refused or not available: carry on without it.
      }
    }
    setBusy(true);
    const r = await call<{ attempt: LearnerAttempt; resumed: boolean }>({ action: "start" });
    setBusy(false);
    if (!r.ok) {
      setMessage(r.message);
      return;
    }
    warned.current = new Set();
    startedAt.current = Date.now();
    setAttempt(r.attempt);
    setAnswers(r.attempt.answers);
    setIndex(r.attempt.navigation === "forward" ? r.attempt.position : 0);
    setResult(null);
    setMessage(r.resumed ? "Carrying on with your attempt. Your earlier answers are kept." : "");
    if (recording) record({ kind: document.fullscreenElement ? "started-fullscreen" : "started" });
  };

  // ---- The attempt record (docs/features/exam-integrity.md) ----
  type Event = { kind: string; at: string; questionId?: string; seconds?: number };
  const queue = useRef<Event[]>([]);
  const attemptRef = useRef<string | null>(null);
  attemptRef.current = attempt?.attemptId ?? null;
  const record = (e: Omit<Event, "at">) => {
    if (!recording) return;
    queue.current.push({ ...e, at: new Date().toISOString() });
  };
  const flush = (beacon = false) => {
    const id = attemptRef.current;
    if (!id || queue.current.length === 0) return;
    const body = JSON.stringify({ action: "events", attemptId: id, events: queue.current.splice(0, 200) });
    if (beacon && navigator.sendBeacon)
      navigator.sendBeacon(
        `/learn/${courseId}/exam/${item.id}`,
        new Blob([body], { type: "application/json" }),
      );
    else
      void fetch(`/learn/${courseId}/exam/${item.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => undefined);
  };
  // Time on the question being shown, counted while the page is in view.
  const shown = useRef<{ id: string; since: number } | null>(null);
  const closeQuestion = () => {
    if (shown.current) {
      const seconds = (Date.now() - shown.current.since) / 1000;
      if (seconds >= 0.5)
        record({ kind: "time", questionId: shown.current.id, seconds: Math.round(seconds * 10) / 10 });
      shown.current = null;
    }
  };
  const currentId = attempt?.questions[index]?.id ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: restarts the question clock when the question changes.
  useEffect(() => {
    if (!recording || !currentId) return;
    closeQuestion();
    shown.current = { id: currentId, since: Date.now() };
    return () => closeQuestion();
  }, [currentId, recording]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: listens for the whole attempt.
  useEffect(() => {
    if (!recording || !attempt) return;
    let away: number | null = null;
    const leave = () => {
      if (away !== null) return;
      away = Date.now();
      closeQuestion();
      record({ kind: "left-page" });
      flush(true);
    };
    const back = () => {
      if (away === null || document.visibilityState !== "visible") return;
      record({ kind: "returned", seconds: Math.round((Date.now() - away) / 100) / 10 });
      away = null;
      if (currentId) shown.current = { id: currentId, since: Date.now() };
    };
    const visibility = () => (document.visibilityState === "hidden" ? leave() : back());
    const screen = () =>
      record({ kind: document.fullscreenElement ? "entered-fullscreen" : "left-fullscreen" });
    const timer = window.setInterval(() => flush(), 10_000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    document.addEventListener("fullscreenchange", screen);
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      document.removeEventListener("fullscreenchange", screen);
      window.removeEventListener("pagehide", leave);
      flush();
    };
  }, [attempt?.attemptId, recording]);
  const onPaste = (e: React.ClipboardEvent) => {
    if (!attempt) return;
    if (integrity.blockPaste) {
      e.preventDefault();
      record({ kind: "paste-blocked", questionId: currentId ?? undefined });
      setMessage("Pasting is switched off for this exam.");
    } else record({ kind: "paste", questionId: currentId ?? undefined });
  };

  const submit = async () => {
    if (!attempt) return;
    closeQuestion();
    flush();
    setBusy(true);
    const r = await call<{ result: LearnerResult; completed: boolean }>({
      action: "submit",
      attemptId: attempt.attemptId,
    });
    setBusy(false);
    setConfirming(false);
    setMovingOn(false);
    if (!r.ok) {
      setMessage(r.message);
      return;
    }
    setResult(r.result);
    setAttempt(null);
    if (r.result.timedOut) setMessage("Time is up. Your answers have been handed in.");
    onFinished();
  };

  // The clock follows the server's deadline.
  const deadline = attempt?.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the clock restarts only when the deadline changes.
  useEffect(() => {
    if (deadline === null) return;
    const allowed = Math.round((deadline - startedAt.current) / 1000);
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const left = Math.ceil((deadline - t) / 1000);
      for (const [at, key] of [
        [warningAt(allowed), "warn"],
        [60, "minute"],
      ] as [number, string][])
        if (left <= at && left > 0 && !warned.current.has(key)) {
          warned.current.add(key);
          setMessage(
            `${left > 60 ? `${Math.ceil(left / 60)} minutes` : `${left} seconds`} left. Your answers are kept as you go.`,
          );
        }
      if (left <= 0) void submit();
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  if (attempt) {
    const q = attempt.questions[index];
    const forward = attempt.navigation === "forward";
    const unanswered = attempt.questions.filter((x) => !answers[x.id]).length;
    const answer = async (r: Response | null) => {
      if (!q) return;
      setAnswers((a) => {
        const next = { ...a };
        if (r) next[q.id] = r;
        else delete next[q.id];
        return next;
      });
      const saved = await call<{ position: number }>({
        action: "answer",
        attemptId: attempt.attemptId,
        questionId: q.id,
        response: r,
      });
      if (!saved.ok) setMessage(saved.message);
    };
    const go = async (to: number) => {
      if (forward && q) {
        const r = answers[q.id] ?? emptyResponse(q.presented);
        const saved = await call<{ position: number }>({
          action: "answer",
          attemptId: attempt.attemptId,
          questionId: q.id,
          response: r,
          moveTo: to,
        });
        if (!saved.ok) {
          setMessage(saved.message);
          return;
        }
      }
      setConfirming(false);
      setIndex(to);
    };
    const left = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
    return (
      <div className="space-y-4" onPasteCapture={onPaste}>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-(--bg) p-3 text-sm">
          <p>
            Attempt {attempt.number}
            {item.attempts ? ` of ${item.attempts}` : ""} · {attempt.questions.length - unanswered} of{" "}
            {attempt.questions.length} answered
          </p>
          {left !== null && (
            <p className="font-semibold tabular-nums">
              <span className="sr-only">Time left: </span>
              {clock(left)}
            </p>
          )}
        </div>
        <div role="status" aria-live="assertive" className="text-sm">
          {message && (
            <p className="rounded-xl border border-(--warn) bg-(--warnbg) p-3 text-(--tx)">{message}</p>
          )}
        </div>
        {q && (
          <div className="rounded-2xl border border-(--sep) bg-(--card) p-4">
            <AnswerView
              key={q.id}
              p={q.presented}
              number={index + 1}
              of={attempt.questions.length}
              value={answers[q.id] ?? emptyResponse(q.presented)}
              onChange={(r) => void answer(r)}
            />
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {!forward && (
            <button
              type="button"
              className={button}
              disabled={index === 0}
              onClick={() => void go(index - 1)}
            >
              Previous question
            </button>
          )}
          {index < attempt.questions.length - 1 && (
            <button
              ref={nextButton}
              type="button"
              className="btn-primary h-11"
              onClick={() => (forward ? setMovingOn(true) : void go(index + 1))}
            >
              Next question
            </button>
          )}
          <button
            ref={handInButton}
            type="button"
            className={button}
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Hand in
          </button>
        </div>
        {forward && <p className="text-sm text-(--tx2)">Answers cannot be changed once you move on.</p>}
        {movingOn && q && (
          <ExamConfirm
            title={`Move on to question ${index + 2}?`}
            confirm="Move on"
            back="Stay on this question"
            busy={busy}
            onConfirm={async () => {
              setBusy(true);
              await go(index + 1);
              setBusy(false);
              setMovingOn(false);
            }}
            onBack={() => setMovingOn(false)}
            returnFocus={() => (nextButton.current ?? handInButton.current)?.focus()}
          >
            <p>
              {answers[q.id]
                ? `Your answer to question ${index + 1} cannot be changed once you move on.`
                : `Question ${index + 1} is not answered, and cannot be once you move on.`}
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
            back={forward ? "Back to the question" : "Back to the questions"}
            busy={busy}
            onConfirm={() => void submit()}
            onBack={() => setConfirming(false)}
            returnFocus={() => handInButton.current?.focus()}
          >
            <AnsweredList
              questions={attempt.questions.map((x) => ({
                text: x.presented.text,
                answered: Boolean(answers[x.id]),
              }))}
            />
            <p>
              {forward
                ? "Once handed in, your answers are marked and cannot be changed."
                : "Once handed in, your answers are marked and cannot be changed. Go back to check or change any of them first."}
            </p>
          </ExamConfirm>
        )}
      </div>
    );
  }

  if (result) {
    return (
      <ExamResultView
        passed={result.passed}
        percent={result.percent}
        passMark={item.passMark}
        attempt={`Attempt ${result.attemptsUsed}${item.attempts ? ` of ${item.attempts}` : ""}`}
        when={`${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} · ${item.timeLimitMinutes ? `time limit ${item.timeLimitMinutes} minutes` : "no time limit"}`}
        topics={result.topics}
        by={result.by}
        outcomeMarks={item.outcomeMarks}
        revisit={revisit}
        notice={message}
        answers={
          result.answers && showAnswers ? (
            <section aria-labelledby="live-answers" className="cv-sec">
              <h2 id="live-answers">Your answers</h2>
              <ol className="cv-answers">
                {result.answers.map((a, i) => (
                  <li key={a.id}>
                    <p className="font-semibold">
                      {i + 1}. {a.presented.text || "Complete the sentence."}{" "}
                      <span>{a.right ? "Right" : "Not right"}</span>
                    </p>
                    {!a.right && <p>The right answer: {a.rightAnswer}</p>}
                  </li>
                ))}
              </ol>
            </section>
          ) : null
        }
        actions={
          <>
            {result.answers && !showAnswers && (
              <button type="button" className={button} onClick={() => setShowAnswers(true)}>
                See your answers
              </button>
            )}
            {certificate}
            <button type="button" className={button} onClick={() => setResult(null)}>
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
      {summary.attempts > 0 && (
        <p className="text-sm">
          Attempts so far: {summary.attempts}
          {summary.lastPassed !== null ? `, last ${summary.lastPassed ? "passed" : "not passed"}` : ""}.
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {summary.freeRetake && (
        <p className="rounded-xl bg-(--okbg) p-3 text-sm text-(--ok)">
          You have been offered a free retake on a new paper. Your earlier result stands unless you choose to
          take it.
        </p>
      )}
      {(!summary.lastPassed || summary.freeRetake) && recording && (
        <section aria-labelledby="before-start" className="rounded-xl bg-(--accs) p-3 text-sm text-(--acct)">
          <h3 id="before-start" className="font-semibold">
            Before you start
          </h3>
          <p>
            {integrity.fullScreen
              ? "Please use full screen and stay on this page until you hand in. "
              : "Please stay on this page until you hand in. "}
            We record when you leave the page{integrity.fullScreen ? " or full screen" : ""}, paste text,
            reload the page, and how long each question takes. This helps us keep the exam fair; it never
            fails you on its own.
            {integrity.blockPaste ? " Pasting into answers is switched off for this exam." : ""}
          </p>
        </section>
      )}
      {summary.lastPassed && !summary.freeRetake ? (
        <p className="text-sm">
          <Term text={"You have passed this exam."} />
        </p>
      ) : recording && integrity.fullScreen ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary h-11" disabled={busy} onClick={() => void start(true)}>
            {summary.attempts ? "Start or carry on in full screen" : "Start in full screen"}
          </button>
          <button type="button" className={button} disabled={busy} onClick={() => void start()}>
            {summary.attempts ? "Start or carry on without full screen" : "Start without full screen"}
          </button>
        </div>
      ) : (
        <button type="button" className="btn-primary h-11" disabled={busy} onClick={() => void start()}>
          {summary.attempts ? "Start or carry on" : "Start the exam"}
        </button>
      )}
    </div>
  );
}
