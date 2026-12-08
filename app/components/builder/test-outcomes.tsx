import type { Item } from "~/config/course-model";
import { outcomesOf } from "~/config/course-stages";
import type { NumberRule } from "~/config/number-field";
import { useBuilder } from "./context";
import { NumberInput } from "./frame";
import type { BankChoice } from "./test-panels";

/**
 * A test's questions by outcome (decision 0074; docs/features/course-builder.md, section 20): how many ready
 * questions, or variants, it can draw for each of the course's outcomes, against the house aim (three to five for an
 * exam, so a retake rarely repeats a question; two or three for practice), and for an exam a pass mark of the
 * outcome's own.
 */

type Q = BankChoice["questions"][number];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function OutcomeVariants({ item, questions }: { item: Item; questions: readonly Q[] }) {
  const { doc } = useBuilder();
  const outcomes = outcomesOf(doc);
  if (outcomes.length === 0) return null;
  const exam = item.kind === "exam";
  const [low, high] = exam ? [3, 5] : [2, 3];
  const ready = questions.filter((q) => q.status === "ready");
  const none = ready.filter((q) => !outcomes.some((o) => same(o.text, q.outcome))).length;
  // Practice lists the outcomes it covers (chosen under Covers, or with questions written for them); an exam, all.
  const covered = exam
    ? outcomes
    : outcomes.filter((o) => item.covers?.includes(o.index) || ready.some((q) => same(q.outcome, o.text)));
  const shown = covered.length ? covered : outcomes;
  return (
    <section className="b-grp b-sec" aria-labelledby="variants-h" data-variants="">
      <h2 className="b-h" id="variants-h">
        Questions for each outcome
      </h2>
      <p className="b-p">
        {exam
          ? `Recommended: ${low} to ${high} Ready questions per outcome, so retakes get different questions.`
          : covered.length
            ? `Recommended: ${low} or ${high} Ready questions per outcome.`
            : `Recommended: ${low} or ${high} Ready questions per outcome. This check covers no outcomes yet. Select outcomes under “Covers” in the settings.`}
      </p>
      <ul className="b-varlist">
        {shown.map((o) => {
          const n = ready.filter((q) => same(q.outcome, o.text)).length;
          const short = n < low;
          return (
            <li key={o.index} className={short ? "low" : ""} data-variant-outcome={o.index + 1}>
              <span className="b-n">{o.index + 1}</span>
              <span className="b-t">{o.text}</span>
              <span className={short ? "b-tag warn" : "b-tag"}>
                {n} ready{short ? `: ${low - n} more to write` : ""}
              </span>
            </li>
          );
        })}
      </ul>
      {none > 0 && (
        <p className="b-hint">
          {none === 1 ? "1 ready question names" : `${none} ready questions name`} no outcome of this course.
          Select an outcome on each question in the question bank.
        </p>
      )}
    </section>
  );
}

/** A pass mark for one outcome: a whole number from 1 to 100, or nothing for none (decision 0084). */
export const OUTCOME_MARK: NumberRule = { min: 1, max: 100, empty: "for none" };

export function OutcomeMarks({
  item,
  setItem,
}: {
  item: Extract<Item, { kind: "exam" }>;
  setItem: (change: (x: Item) => void, key?: string) => void;
}) {
  const { doc } = useBuilder();
  const outcomes = outcomesOf(doc);
  if (outcomes.length === 0) return null;
  const markOf = (text: string) => item.outcomeMarks?.find((m) => same(m.outcome, text))?.mark ?? null;
  const setMark = (text: string, mark: number | null) =>
    setItem((x) => {
      if (x.kind !== "exam") return;
      const rest = (x.outcomeMarks ?? []).filter((m) => !same(m.outcome, text));
      x.outcomeMarks = mark === null ? rest : [...rest, { outcome: text.slice(0, 300), mark }];
      if (x.outcomeMarks.length === 0) x.outcomeMarks = undefined;
    }, `e-om-${item.id}-${text}`);
  return (
    <section className="b-grp b-sec" aria-labelledby="outcome-marks-h" data-outcome-marks="">
      <h2 className="b-h" id="outcome-marks-h">
        Pass mark for each outcome (optional)
      </h2>
      <p className="b-p">
        The minimum score for each outcome. Leave blank to use the overall pass mark ({item.passMark}%).
      </p>
      {outcomes.map((o) => (
        <OutcomeMark
          key={`${item.id}-${o.index}`}
          index={o.index}
          text={o.text}
          mark={markOf(o.text)}
          onMark={(m) => setMark(o.text, m)}
        />
      ))}
    </section>
  );
}

/**
 * One outcome's pass mark, in the shared number box: kept as typed while it is a whole number from 1 to 100, and
 * otherwise refused in words under it that say what it stays at.
 */
function OutcomeMark({
  index,
  text,
  mark,
  onMark,
}: {
  index: number;
  text: string;
  mark: number | null;
  onMark: (mark: number | null) => void;
}) {
  const { editable } = useBuilder();
  const id = `e-om-${index}`;
  return (
    <div className="b-omark" data-outcome-mark={index + 1}>
      <label htmlFor={id} className="b-l">
        Outcome {index + 1}: {text}
      </label>
      <NumberInput
        id={id}
        value={mark}
        rule={OUTCOME_MARK}
        placeholder="None"
        disabled={!editable}
        onValue={onMark}
        after={
          <span className="b-hint" aria-hidden="true">
            %
          </span>
        }
      />
    </div>
  );
}

/** A choice question's answers under it, the right ones marked in words. Four or more say three is usually enough. */
export function QuestionOptions({ q }: { q: Q }) {
  const options = q.options ?? [];
  if (options.length === 0) return null;
  return (
    <>
      <ul className="b-qopts" data-question-options="">
        {options.map((o, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the answers are shown in their order and never move here.
          <li key={i} className={o.correct ? "ok" : ""}>
            {o.text || "(no words yet)"}
            {o.correct && <span className="b-tag ok">Right answer</span>}
          </li>
        ))}
      </ul>
      {q.format === "single" && options.length > 3 && (
        <p className="b-hint" data-many-options="">
          {options.length} answers. Recommended: 3 answers (1 correct, 2 common mistakes).
        </p>
      )}
    </>
  );
}
