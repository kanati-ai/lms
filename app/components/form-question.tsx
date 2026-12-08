import type { ReactNode } from "react";
import type { Presented } from "~/config/exam-engine";

/**
 * A question asked in a plain form (docs/features/learner-plan.md): the needs check when starting a course, and the
 * follow-up quizzes after it. Its answers are large choices the width of a phone, sent with the form as
 * `a:<question id>`, so it works without the page's scripts. Only single choice, multiple response and true or
 * false are asked this way.
 */
export function FormQuestion({
  id,
  presented,
  hidden,
  before,
  className = "lp-cq",
}: {
  id: string;
  presented: Presented;
  /** A hidden field sent with the answer, naming the question. */
  hidden?: { name: string; value: string };
  /** Shown before the question's words, inside its legend: "1 of 3". */
  before?: ReactNode;
  className?: string;
}) {
  const name = `a:${id}`;
  const choices: { value: string; text: string }[] =
    presented.format === "truefalse"
      ? [
          { value: "true", text: "True" },
          { value: "false", text: "False" },
        ]
      : presented.format === "single" || presented.format === "multiple"
        ? presented.options.map((o) => ({ value: o.id, text: o.text }))
        : [];
  const type = presented.format === "multiple" ? "checkbox" : "radio";
  return (
    <fieldset className={className} data-form-question={id}>
      <legend>
        {before}
        {presented.text}
      </legend>
      {presented.format === "multiple" && <p className="lp-hint">Choose every answer that applies.</p>}
      {hidden && <input type="hidden" name={hidden.name} value={hidden.value} />}
      <div className="lp-opts">
        {choices.map((c) => (
          <label key={c.value} className="lp-opt lp-opt-sm">
            <input type={type} name={name} value={c.value} />
            <span className="lp-optx">
              <b>{c.text}</b>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
