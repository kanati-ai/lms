import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { Item } from "~/config/course-model";
import {
  answeredEnough,
  type PracticeMark,
  type PracticeQuestion,
  SHOW_ANSWER_AFTER,
} from "~/config/practice";
import type { Response } from "~/config/questions";
import { AnswerView, emptyResponse } from "../answer-view";
import { CourseText } from "../course-text";
import { fileUrl } from "./blocks";
import { CvIcon } from "./icons";

/**
 * A knowledge check in the course view (docs/features/course-view.md, section 5): one question at a time, Check
 * answer in Next's place, explained feedback, the answer revealed with its reason after two wrong tries, "Go over
 * it" to the page that teaches it, as many tries as the learner likes and no timer. It never counts.
 *
 * The check holds only the questions as shown, never their answers (security review M4): `practice` marks each
 * answer (on the server for a learner, in the browser for the builder's Preview) and gives a fresh set of questions.
 */

type CheckItem = Extract<Item, { kind: "check" }>;
type Phase = "ask" | "wrong" | "shown" | "right";
export type PracticeResult = { firstTry: boolean; right: boolean };
const LETTERS = "ABCDEFGHIJKL";

/** Where a check's questions come from and who marks them. */
export interface PracticeSource {
  /** The questions for the first go. */
  questions: PracticeQuestion[] | undefined;
  /** Marks an answer, the `attempt`th try at the question; null when it could not be marked. */
  mark: (q: PracticeQuestion, response: Response, attempt: number) => Promise<PracticeMark | null>;
  /** A fresh set of questions for another go; null when none could be had. */
  again: () => Promise<PracticeQuestion[] | null>;
}

/** The answers a learner chooses one of, as cards: single choice and true or false. */
const choices = (q: PracticeQuestion) =>
  q.presented.format === "single"
    ? q.presented.options
    : q.presented.format === "truefalse"
      ? [
          { id: "true", text: "True" },
          { id: "false", text: "False" },
        ]
      : null;

export function CheckFlow({
  item,
  practice,
  goOver,
  onResult,
  renderNav,
  after,
}: {
  item: CheckItem;
  practice: PracticeSource;
  /** "Go over it" for a question's topic: the page's link and title, or null when there is none. */
  goOver: (topic: string) => { to: { pathname: string; search: string }; label: string } | null;
  onResult?: (q: PracticeQuestion, r: PracticeResult) => void;
  /** Draws the page's Back, place and main button; the check gives the main button. */
  renderNav: (primary: ReactNode, note?: string) => ReactNode;
  /** The page's own Next (or Finish Part n), shown once the last question is done. */
  after: ReactNode;
}) {
  const [questions, setQuestions] = useState<PracticeQuestion[]>(practice.questions ?? []);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("ask");
  const [tries, setTries] = useState(0);
  const [picked, setPicked] = useState<string>("");
  const [answer, setAnswer] = useState<Response | null>(null);
  const [marked, setMarked] = useState<PracticeMark | null>(null);
  const [none, setNone] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const feedback = useRef<HTMLHeadingElement>(null);
  // Each marking moves focus to its feedback once the feedback is on the page. Focusing from the marking itself raced
  // the page's update: on a slow device the heading was not there yet, and focus stayed on the Check button.
  const [marks, setMarks] = useState(0);
  useEffect(() => {
    if (marks > 0) feedback.current?.focus({ preventScroll: false });
  }, [marks]);

  if (questions.length === 0)
    return (
      <>
        <p className="cv-missing">This knowledge check has no ready questions yet.</p>
        {renderNav(after)}
      </>
    );
  const q = questions[index] ?? (questions[0] as PracticeQuestion);
  const cards = choices(q);
  const value = answer ?? emptyResponse(q.presented);
  const last = index >= questions.length - 1;
  const finished = (phase === "right" || phase === "shown") && last;

  const check = async () => {
    if (busy) return;
    let response: Response | null = null;
    if (cards) {
      if (picked)
        response =
          q.presented.format === "single"
            ? { format: "single", optionId: picked }
            : { format: "truefalse", answer: picked === "true" };
    } else if (answeredEnough(q.presented, value)) response = value;
    if (!response) {
      setNone(true);
      return;
    }
    setNone(false);
    const n = tries + 1;
    setBusy(true);
    const m = await practice.mark(q, response, n);
    setBusy(false);
    setFailed(!m);
    if (!m) return;
    setMarked(m);
    setTries(n);
    const next: Phase = m.correct ? "right" : n >= SHOW_ANSWER_AFTER ? "shown" : "wrong";
    setPhase(next);
    if (next !== "wrong" && !doneIds.includes(q.id)) {
      setDoneIds((d) => [...d, q.id]);
      onResult?.(q, { firstTry: m.correct && n === 1, right: m.correct });
    }
    setMarks((c) => c + 1);
  };
  const tryAgain = () => {
    setPicked("");
    setAnswer(null);
    setMarked(null);
    setPhase("ask");
  };
  const nextQuestion = () => {
    setIndex((i) => i + 1);
    setPhase("ask");
    setTries(0);
    setPicked("");
    setAnswer(null);
    setMarked(null);
  };
  const fresh = async () => {
    if (busy) return;
    setBusy(true);
    const set = await practice.again();
    setBusy(false);
    setFailed(!set);
    if (!set) return;
    setQuestions(set);
    setIndex(0);
    setPhase("ask");
    setTries(0);
    setPicked("");
    setAnswer(null);
    setMarked(null);
    setDoneIds([]);
  };

  const shown = marked?.answer ?? null;
  const right = cards?.find((o) => o.id === shown?.optionId);
  const rightLetter = cards && right ? LETTERS[cards.indexOf(right)] : "";
  const others = shown?.others ?? [];
  const go = goOver(q.topic);
  const reason = shown?.reason ?? "";

  let primary: ReactNode;
  if (phase === "ask")
    primary = (
      <button
        type="button"
        className="k-btn k-btn-pri"
        onClick={() => void check()}
        aria-disabled={busy}
        data-check-action=""
      >
        Check answer
      </button>
    );
  else if (phase === "wrong")
    primary = (
      <button type="button" className="k-btn k-btn-pri" onClick={tryAgain} data-check-action="">
        Try again
      </button>
    );
  else if (!last)
    primary = (
      <button type="button" className="k-btn k-btn-pri" onClick={nextQuestion} data-check-action="">
        Next question
        <CvIcon name="next" size={20} />
      </button>
    );
  else primary = after;

  return (
    <div className="cv-check" data-check="">
      <div className="cv-qmeta">
        <span className="cv-qn" data-question-count="">
          Question {index + 1} of {questions.length}
        </span>
        <span className="cv-qdots" aria-hidden="true">
          {questions.map((x, i) => (
            <i
              key={x.id}
              className={`cv-qd ${i < index || doneIds.includes(x.id) ? "d" : i === index ? "h" : ""}`}
            />
          ))}
        </span>
        <span className="cv-tag grey">Practice · doesn't count · no time limit</span>
      </div>
      {index === 0 && phase === "ask" && item.intro && (
        <div className="cv-body" style={{ marginTop: 16 }}>
          <CourseText text={item.intro} />
        </div>
      )}
      <form
        noValidate
        style={{ marginTop: 22 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (phase === "ask") void check();
        }}
      >
        {cards ? (
          <fieldset>
            <legend>
              <span className="cv-qtext">{q.presented.text && <CourseText text={q.presented.text} />}</span>
              {q.presented.imageKey && (
                <img src={fileUrl(q.presented.imageKey)} alt={q.presented.imageAlt} className="cv-qimg" />
              )}
            </legend>
            <div className="cv-opts">
              {cards.map((o, i) => {
                const mine = picked === o.id;
                const cls =
                  phase === "ask"
                    ? ""
                    : mine && phase === "right"
                      ? "is-right"
                      : mine
                        ? "is-wrong"
                        : phase === "shown" && o.id === shown?.optionId
                          ? "is-shown"
                          : "";
                return (
                  <label key={o.id} className={`cv-opt ${cls}`} aria-disabled={phase !== "ask"}>
                    <input
                      type="radio"
                      name={`answer-${item.id}`}
                      value={o.id}
                      checked={mine}
                      disabled={phase !== "ask" && phase !== "wrong"}
                      onChange={() => {
                        setPicked(o.id);
                        setNone(false);
                        if (phase === "wrong") setPhase("ask");
                      }}
                    />
                    <span className="cv-let" aria-hidden="true">
                      {LETTERS[i]}
                    </span>
                    <span className="cv-ot">{o.text}</span>
                    <span className="cv-os w">
                      <CvIcon name="cross" size={16} />
                      Your answer, not right
                    </span>
                    <span className="cv-os r">
                      <CvIcon name="tick" size={16} />
                      Right
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : (
          <div className="cv-other">
            <div className="space-y-4 rounded-2xl border border-(--sep) bg-(--card) p-4">
              <AnswerView
                key={`${q.id}-${index}`}
                p={q.presented}
                number={index + 1}
                of={questions.length}
                value={value}
                onChange={(r) => {
                  setAnswer(r);
                  setNone(false);
                }}
                parts={phase === "ask" ? null : (marked?.parts ?? null)}
                bare
              />
            </div>
          </div>
        )}
      </form>
      {none && (
        <p className="cv-none" role="alert">
          Choose an answer first.
        </p>
      )}
      {failed && (
        <p className="cv-none" role="alert" data-check-failed="">
          That could not be checked just now. Try again in a moment.
        </p>
      )}
      <div className="cv-fb" aria-live="polite">
        {phase === "wrong" && (
          <div className="cv-fbx" data-feedback="wrong">
            <h2 className="cv-fbh" tabIndex={-1} ref={feedback}>
              <span className="cv-fbi" aria-hidden="true">
                <CvIcon name="cross" size={16} />
              </span>
              Not quite
            </h2>
            <p>{marked?.feedback.trim() || "Have another look at what the question asks, then try again."}</p>
            {go && (
              <Link to={go.to} className="cv-go" data-go-over="">
                <CvIcon name="back" size={16} />
                Go over it: {go.label}
              </Link>
            )}
          </div>
        )}
        {phase === "shown" && (
          <div className="cv-fbx" data-feedback="shown">
            <h2 className="cv-fbh" tabIndex={-1} ref={feedback}>
              <span className="cv-fbi" aria-hidden="true">
                <CvIcon name="cross" size={16} />
              </span>
              Not this time. The answer is {rightLetter || shown?.text}.
            </h2>
            {rightLetter && right && (
              <p>
                <b>{right.text}</b>
                {reason ? `: ${reason}` : ""}
              </p>
            )}
            {!rightLetter && reason && <p>{reason}</p>}
            {others.length > 0 && (
              <ul>
                {others.map((o) => (
                  <li key={o.id}>
                    <b>{o.text}</b>: {o.feedback}
                  </li>
                ))}
              </ul>
            )}
            {go && (
              <Link to={go.to} className="cv-go" data-go-over="">
                <CvIcon name="back" size={16} />
                Go over it: {go.label}
              </Link>
            )}
          </div>
        )}
        {phase === "right" && (
          <div className="cv-fbx ok" data-feedback="right">
            <h2 className="cv-fbh" tabIndex={-1} ref={feedback}>
              <span className="cv-fbi" aria-hidden="true">
                <CvIcon name="tick" size={16} />
              </span>
              That's right
            </h2>
            {reason && <p>{reason}</p>}
            {others.length > 0 && (
              <ul>
                {others.map((o) => (
                  <li key={o.id}>
                    <b>{o.text}</b>: {o.feedback}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {finished && (
        <div className="cv-cact">
          <button type="button" className="k-btn k-btn-alt" onClick={() => void fresh()}>
            {item.mode === "draw" ? "Try a new set of questions" : "Start the check again"}
          </button>
        </div>
      )}
      {renderNav(primary, phase === "ask" ? "try as many times as you like" : undefined)}
    </div>
  );
}
