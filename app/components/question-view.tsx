import { type Ref, useId, useImperativeHandle, useMemo, useState } from "react";
import {
  GAP,
  type Marked,
  mark,
  type Question,
  type Response,
  rightAnswer,
  shuffled,
} from "~/config/questions";
import { fileUrl } from "./course-player";
import { CourseText } from "./course-text";

/**
 * A question as a learner answers it, with instant feedback: used in knowledge checks and in the question
 * editor's preview. Every format works by keyboard and without dragging (WCAG 2.5.7).
 */

/** A repeatable random order, so the server and the browser show the same order. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const right = "k-tag k-tag-ok";
const wrong = "k-tag k-tag-bad";
const field = "k-field w-auto";
const small =
  "inline-flex h-10 min-w-10 items-center justify-center rounded-lg bg-(--fill) px-2 text-sm text-(--tx) disabled:cursor-not-allowed disabled:opacity-40";

/** What the course view's knowledge check asks of a question it shows (docs/features/course-view.md, section 5). */
export type QuestionHandle = {
  /** Marks the answer given; null when nothing has been answered yet. */
  check: () => { marked: Marked; response: Response | null } | null;
  /** Clears the answer for another try. */
  reset: () => void;
};

export function QuestionView({
  q,
  seed,
  number,
  onMarked,
  bare = false,
  handle,
}: {
  q: Question;
  /** Changes the order of answers; give a new value for a new try. */
  seed: string;
  number?: number;
  onMarked?: (m: Marked | null, response?: Response | null) => void;
  /** Without its own buttons and feedback: the course view's check gives those (through `handle`). */
  bare?: boolean;
  handle?: Ref<QuestionHandle>;
}) {
  const uid = useId();
  const random = useMemo(() => seeded(seed), [seed]);
  const order = useMemo(() => {
    const opts = q.format === "single" || q.format === "multiple" ? q.options : [];
    return {
      options: q.shuffle ? shuffled(opts, random) : opts,
      rights: q.format === "matching" ? shuffled(q.pairs, random) : [],
      steps: (() => {
        if (q.format !== "order") return [];
        let s = shuffled(q.steps, random);
        // Never start in the right order.
        for (let i = 0; i < 5 && s.length > 1 && s.every((x, n) => x.id === q.steps[n]?.id); i++)
          s = shuffled(q.steps, random);
        return s.map((x) => x.id);
      })(),
    };
  }, [q, random]);
  const [single, setSingle] = useState("");
  const [multi, setMulti] = useState<string[]>([]);
  const [tf, setTf] = useState<boolean | null>(null);
  const [gaps, setGaps] = useState<string[]>([]);
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [steps, setSteps] = useState<string[]>(order.steps);
  const [marked, setMarked] = useState<Marked | null>(null);
  const locked = marked !== null;

  const response = (): Response | null => {
    switch (q.format) {
      case "single":
        return single ? { format: "single", optionId: single } : null;
      case "multiple":
        return { format: "multiple", optionIds: multi };
      case "truefalse":
        return tf === null ? null : { format: "truefalse", answer: tf };
      case "gap":
        return { format: "gap", answers: q.gaps.map((_, i) => gaps[i] ?? "") };
      case "matching":
        return { format: "matching", matches };
      case "order":
        return { format: "order", stepIds: steps };
    }
  };
  const answeredEnough = (() => {
    switch (q.format) {
      case "single":
        return single !== "";
      case "multiple":
        return multi.length > 0;
      case "truefalse":
        return tf !== null;
      case "gap":
        return q.gaps.every((_, i) => (gaps[i] ?? "").trim() !== "");
      case "matching":
        return q.pairs.every((p) => matches[p.id]);
      case "order":
        return true;
    }
  })();
  const check = () => {
    const r = response();
    const m = mark(q, r);
    setMarked(m);
    onMarked?.(m, r);
  };
  const reset = () => {
    setSingle("");
    setMulti([]);
    setTf(null);
    setGaps([]);
    setMatches({});
    setSteps(order.steps);
    setMarked(null);
    onMarked?.(null);
  };
  useImperativeHandle(handle, () => ({
    check: () => {
      if (!answeredEnough) return null;
      const r = response();
      const m = mark(q, r);
      setMarked(m);
      return { marked: m, response: r };
    },
    reset,
  }));
  const tick = (id: string) =>
    marked ? (
      <span className={marked.parts[id] ? right : wrong}>{marked.parts[id] ? "Right" : "Not right"}</span>
    ) : null;

  const legend = (
    <legend className="float-left mb-3 w-full space-y-3">
      {number !== undefined && <span className="block text-sm text-(--tx2)">Question {number}</span>}
      {q.text && <CourseText text={q.text} />}
      {q.imageKey && (
        <img src={fileUrl(q.imageKey)} alt={q.imageAlt} className="max-h-72 rounded-xl object-contain" />
      )}
    </legend>
  );

  let body: React.ReactNode = null;
  if (q.format === "single" || q.format === "truefalse") {
    const opts =
      q.format === "single"
        ? order.options.map((o) => ({ id: o.id, text: o.text, feedback: o.feedback }))
        : [
            { id: "true", text: "True", feedback: "" },
            { id: "false", text: "False", feedback: "" },
          ];
    const chosen = q.format === "single" ? single : tf === null ? "" : String(tf);
    body = (
      <div className="space-y-2">
        {opts.map((o) => (
          <label
            key={o.id}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-(--sep) px-3 py-2"
          >
            <input
              type="radio"
              name={`${uid}-answer`}
              className="k-check"
              checked={chosen === o.id}
              disabled={locked}
              onChange={() => (q.format === "single" ? setSingle(o.id) : setTf(o.id === "true"))}
            />
            <span className="flex-1">{o.text}</span>
            {marked && chosen === o.id && tick(q.format === "single" ? o.id : "answer")}
            {marked && chosen === o.id && o.feedback && (
              <span className="basis-full text-sm text-(--tx2)">{o.feedback}</span>
            )}
          </label>
        ))}
      </div>
    );
  }
  if (q.format === "multiple")
    body = (
      <div className="space-y-2">
        <p className="text-sm text-(--tx2)">Choose every answer that is right.</p>
        {order.options.map((o) => (
          <label
            key={o.id}
            className="flex min-h-11 cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-(--sep) px-3 py-2"
          >
            <input
              type="checkbox"
              className="k-check"
              checked={multi.includes(o.id)}
              disabled={locked}
              onChange={(e) =>
                setMulti((m) => (e.target.checked ? [...m, o.id] : m.filter((x) => x !== o.id)))
              }
            />
            <span className="flex-1">{o.text}</span>
            {tick(o.id)}
            {marked && multi.includes(o.id) && o.feedback && (
              <span className="basis-full text-sm text-(--tx2)">{o.feedback}</span>
            )}
          </label>
        ))}
      </div>
    );
  if (q.format === "gap") {
    const parts = q.sentence.split(GAP);
    body = (
      <p className="leading-[3rem]">
        {parts.map((part, i) => {
          const g = q.gaps[i];
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the sentence's parts have no other identity.
            <span key={i}>
              {part}
              {g && i < parts.length - 1 && (
                <span className="inline-flex items-center gap-1">
                  {g.choices.length ? (
                    <select
                      aria-label={`Gap ${i + 1}`}
                      className={field}
                      value={gaps[i] ?? ""}
                      disabled={locked}
                      onChange={(e) => setGaps((x) => Object.assign([...x], { [i]: e.target.value }))}
                    >
                      <option value="">Choose…</option>
                      {shuffled(g.choices, seeded(`${seed}-${g.id}`)).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label={`Gap ${i + 1}`}
                      className={`${field} w-40`}
                      value={gaps[i] ?? ""}
                      disabled={locked}
                      autoComplete="off"
                      onChange={(e) => setGaps((x) => Object.assign([...x], { [i]: e.target.value }))}
                    />
                  )}
                  {tick(g.id)}
                </span>
              )}
            </span>
          );
        })}
      </p>
    );
  }
  if (q.format === "matching")
    body = (
      <div className="space-y-3">
        {q.pairs.map((p, i) => (
          <div key={p.id} className="flex flex-wrap items-center gap-3">
            <label htmlFor={`${uid}-m-${i}`} className="min-w-40 flex-1">
              {p.left}
            </label>
            <select
              id={`${uid}-m-${i}`}
              className={`${field} min-w-48 flex-1`}
              value={matches[p.id] ?? ""}
              disabled={locked}
              onChange={(e) => setMatches((m) => ({ ...m, [p.id]: e.target.value }))}
            >
              <option value="">Choose a match…</option>
              {order.rights.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.right}
                </option>
              ))}
            </select>
            {tick(p.id)}
          </div>
        ))}
      </div>
    );
  if (q.format === "order") {
    const move = (i: number, by: number) =>
      setSteps((s) => {
        const next = [...s];
        const [x] = next.splice(i, 1);
        next.splice(i + by, 0, x as string);
        return next;
      });
    body = (
      <ol className="space-y-2">
        {steps.map((sid, i) => {
          const step = q.steps.find((s) => s.id === sid);
          return (
            <li
              key={sid}
              className="flex min-h-11 flex-wrap items-center gap-2 rounded-xl border border-(--sep) px-3 py-2"
            >
              <span className="w-6 text-sm text-(--tx2)">{i + 1}.</span>
              <span className="flex-1">{step?.text}</span>
              {marked ? (
                <span className={marked.parts[q.steps[i]?.id ?? ""] ? right : wrong}>
                  {marked.parts[q.steps[i]?.id ?? ""] ? "Right place" : "Wrong place"}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className={small}
                    aria-label={`Move "${step?.text}" up`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={small}
                    aria-label={`Move "${step?.text}" down`}
                    disabled={i === steps.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <fieldset className="space-y-4 rounded-2xl border border-(--sep) bg-(--card) p-4 [&>legend+*]:clear-both">
      {legend}
      {body}
      {!bare && (
        <div className="flex flex-wrap items-center gap-3">
          {!marked ? (
            <button type="button" className="k-btn k-btn-pri" disabled={!answeredEnough} onClick={check}>
              Check answer
            </button>
          ) : (
            <button type="button" className="k-btn k-btn-alt" onClick={reset}>
              Try again
            </button>
          )}
        </div>
      )}
      {!bare && (
        <div role="status" aria-live="polite">
          {marked && (
            <div
              className={`space-y-1 rounded-xl p-3 text-sm ${marked.correct ? "bg-(--okbg) text-(--tx)" : "bg-(--warnbg) text-(--tx)"}`}
            >
              <p className="font-semibold">
                {marked.correct
                  ? "Right."
                  : marked.score > 0
                    ? `Partly right: ${marked.score} of ${q.points} point${q.points === 1 ? "" : "s"}.`
                    : "Not quite."}
              </p>
              {marked.correct
                ? q.feedbackRight && <p>{q.feedbackRight}</p>
                : q.feedbackWrong && <p>{q.feedbackWrong}</p>}
              {!marked.correct && <p>The right answer: {rightAnswer(q)}</p>}
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}
