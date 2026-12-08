import { useId } from "react";
import type { Presented } from "~/config/exam-engine";
import { GAP, type Response } from "~/config/questions";
import { fileUrl } from "./course-player";
import { CourseText } from "./course-text";

/**
 * A question in an exam: the learner answers it, with no feedback until the exam is handed in. Works from
 * the version shown to learners, which holds nothing that gives the answer away. Every format works by
 * keyboard and without dragging (WCAG 2.5.7).
 */

const field = "k-field";
const row = "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-(--sep) px-3 py-2";
const small =
  "inline-flex h-10 min-w-10 items-center justify-center rounded-lg border border-(--fline) bg-(--card) px-2 text-sm disabled:opacity-40";

export function emptyResponse(p: Presented): Response | null {
  return p.format === "order" ? { format: "order", stepIds: p.steps.map((s) => s.id) } : null;
}

const right = "k-tag k-tag-ok";
const wrong = "k-tag k-tag-bad";

export function AnswerView({
  p,
  number,
  of,
  value,
  onChange,
  disabled = false,
  parts = null,
  bare = false,
}: {
  p: Presented;
  number: number;
  of: number;
  value: Response | null;
  onChange: (r: Response | null) => void;
  disabled?: boolean;
  /**
   * In a knowledge check, once marked: whether each part answered is right (an option, a gap, an item or the step
   * in each place). The answers are then fixed until the learner tries again.
   */
  parts?: Record<string, boolean> | null;
  /** Without the question's number and points: the knowledge check shows its own. */
  bare?: boolean;
}) {
  const uid = useId();
  const off = disabled || parts !== null;
  const tick = (id: string) =>
    parts && id in parts ? (
      <span className={parts[id] ? right : wrong}>{parts[id] ? "Right" : "Not right"}</span>
    ) : null;
  let body: React.ReactNode = null;
  if (p.format === "single" || p.format === "truefalse") {
    const opts =
      p.format === "single"
        ? p.options
        : [
            { id: "true", text: "True" },
            { id: "false", text: "False" },
          ];
    const chosen =
      value?.format === "single" ? value.optionId : value?.format === "truefalse" ? String(value.answer) : "";
    body = (
      <div className="space-y-2">
        {opts.map((o) => (
          <label key={o.id} className={row}>
            <input
              type="radio"
              name={`${uid}-a`}
              className="size-5 accent-(--accf)"
              checked={chosen === o.id}
              disabled={off}
              onChange={() =>
                onChange(
                  p.format === "single"
                    ? { format: "single", optionId: o.id }
                    : { format: "truefalse", answer: o.id === "true" },
                )
              }
            />
            {o.text}
          </label>
        ))}
      </div>
    );
  }
  if (p.format === "multiple") {
    const picked = value?.format === "multiple" ? value.optionIds : [];
    body = (
      <div className="space-y-2">
        <p className="text-sm text-(--tx2)">Choose every answer that is right.</p>
        {p.options.map((o) => (
          <label key={o.id} className={row}>
            <input
              type="checkbox"
              className="size-5 accent-(--accf)"
              checked={picked.includes(o.id)}
              disabled={off}
              onChange={(e) =>
                onChange({
                  format: "multiple",
                  optionIds: e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id),
                })
              }
            />
            <span className="flex-1">{o.text}</span>
            {tick(o.id)}
          </label>
        ))}
      </div>
    );
  }
  if (p.format === "gap") {
    const answers = value?.format === "gap" ? value.answers : [];
    const set = (i: number, v: string) => {
      const next = p.gaps.map((_, j) => (j === i ? v : (answers[j] ?? "")));
      onChange({ format: "gap", answers: next });
    };
    const pieces = p.sentence.split(GAP);
    body = (
      <p className="leading-[3rem]">
        {pieces.map((part, i) => {
          const g = p.gaps[i];
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the sentence's parts have no other identity.
            <span key={i}>
              {part}
              {g && i < pieces.length - 1 && (
                <span className="inline-flex items-center gap-1">
                  {g.choices.length ? (
                    <select
                      aria-label={`Gap ${i + 1}`}
                      className={`${field} w-auto`}
                      value={answers[i] ?? ""}
                      disabled={off}
                      onChange={(e) => set(i, e.target.value)}
                    >
                      <option value="">Choose…</option>
                      {g.choices.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label={`Gap ${i + 1}`}
                      className={`${field} w-40`}
                      value={answers[i] ?? ""}
                      disabled={off}
                      autoComplete="off"
                      onChange={(e) => set(i, e.target.value)}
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
  if (p.format === "matching") {
    const matches = value?.format === "matching" ? value.matches : {};
    body = (
      <div className="space-y-3">
        {p.items.map((it, i) => (
          <div key={it.id} className="flex flex-wrap items-center gap-3">
            <label htmlFor={`${uid}-m-${i}`} className="min-w-40 flex-1">
              {it.text}
            </label>
            <select
              id={`${uid}-m-${i}`}
              className={`${field} min-w-48 flex-1`}
              value={matches[it.id] ?? ""}
              disabled={off}
              onChange={(e) =>
                onChange({ format: "matching", matches: { ...matches, [it.id]: e.target.value } })
              }
            >
              <option value="">Choose a match…</option>
              {p.matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.text}
                </option>
              ))}
            </select>
            {tick(it.id)}
          </div>
        ))}
      </div>
    );
  }
  if (p.format === "order") {
    const ids = value?.format === "order" ? value.stepIds : p.steps.map((s) => s.id);
    const move = (i: number, by: number) => {
      const next = [...ids];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x as string);
      onChange({ format: "order", stepIds: next });
    };
    body = (
      <ol className="space-y-2">
        {ids.map((id, i) => {
          const s = p.steps.find((x) => x.id === id);
          return (
            <li key={id} className={`${row} cursor-default`}>
              <span className="w-6 text-sm text-(--tx2)">{i + 1}.</span>
              <span className="flex-1">{s?.text}</span>
              {parts ? (
                <span className={parts[id] ? right : wrong}>{parts[id] ? "Right place" : "Wrong place"}</span>
              ) : (
                <>
                  <button
                    type="button"
                    className={small}
                    aria-label={`Move "${s?.text}" up`}
                    disabled={off || i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={small}
                    aria-label={`Move "${s?.text}" down`}
                    disabled={off || i === ids.length - 1}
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
    <fieldset className="space-y-4">
      <legend className="mb-3 space-y-3">
        {!bare && (
          <span className="block text-sm text-(--tx2)">
            Question {number} of {of} · {p.points} point{p.points === 1 ? "" : "s"}
          </span>
        )}
        {p.text && <CourseText text={p.text} />}
        {p.imageKey && (
          <img src={fileUrl(p.imageKey)} alt={p.imageAlt} className="max-h-72 rounded-xl object-contain" />
        )}
      </legend>
      {body}
    </fieldset>
  );
}
