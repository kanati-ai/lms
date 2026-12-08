import { type Block, CALLOUT_TONES, type CalloutTone, newId } from "~/config/course-model";
import { Field } from "./frame";
import { BIcon } from "./icons";

/**
 * Editors for the blocks added with the course view (docs/features/course-view.md, section 9): numbered steps, a
 * worked example and a quick question, and the extra settings of callouts and pictures. Each sits under the block
 * as the learner will see it, the way a picture's fields do, and saves as it is typed. Every field has its name
 * on screen above it, which stays while it is typed in; an example in a field is never its only name.
 */

type Patch<B> = (change: Partial<B>, key?: string) => void;
type Steps = Extract<Block, { type: "steps" }>;
type Example = Extract<Block, { type: "example" }>;
type Question = Extract<Block, { type: "question" }>;
type Callout = Extract<Block, { type: "callout" }>;
type Picture = Extract<Block, { type: "image" }>;

export const TONE_LABEL: Record<CalloutTone, string> = {
  note: "Note",
  key: "Key point",
  fault: "If you find a fault",
};

/** Moves one row of a list up or down. */
function shift<T>(list: T[], i: number, by: -1 | 1): T[] {
  const to = i + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [x] = next.splice(i, 1);
  next.splice(to, 0, x as T);
  return next;
}

function RowTools({
  label,
  i,
  count,
  disabled,
  onMove,
  onRemove,
}: {
  label: string;
  i: number;
  count: number;
  disabled: boolean;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <span className="b-rowtools">
      <button
        type="button"
        aria-label={`Move ${label} up`}
        disabled={disabled || i === 0}
        onClick={() => onMove(-1)}
      >
        <BIcon name="up" size={16} />
      </button>
      <button
        type="button"
        aria-label={`Move ${label} down`}
        disabled={disabled || i === count - 1}
        onClick={() => onMove(1)}
      >
        <BIcon name="down" size={16} />
      </button>
      <button type="button" aria-label={`Remove ${label}`} disabled={disabled} onClick={onRemove}>
        <BIcon name="trash" size={16} />
      </button>
    </span>
  );
}

export function StepsEditor({
  block,
  patch,
  editable,
}: {
  block: Steps;
  patch: Patch<Steps>;
  editable: boolean;
}) {
  const set = (steps: Steps["steps"], key = "") => patch({ steps }, key);
  return (
    <fieldset className="b-imgf b-blkf" data-steps-editor="">
      <legend className="b-l">Steps</legend>
      {block.steps.map((s, i) => (
        <div key={s.id} className="b-steprow">
          <span className="b-stepn" aria-hidden="true">
            {i + 1}
          </span>
          <div className="b-stepf">
            <label className="b-l" htmlFor={`st-${s.id}`}>
              Step {i + 1} title
            </label>
            <input
              id={`st-${s.id}`}
              className="k-field"
              placeholder="Short title, such as Feet"
              value={s.title}
              disabled={!editable}
              maxLength={200}
              onChange={(e) =>
                set(
                  block.steps.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)),
                  `st-${s.id}`,
                )
              }
            />
            <label className="b-l" htmlFor={`sx-${s.id}`}>
              Step {i + 1} words
            </label>
            <textarea
              id={`sx-${s.id}`}
              className="k-field b-ta"
              placeholder="What to do or check"
              value={s.text}
              disabled={!editable}
              maxLength={1000}
              onChange={(e) =>
                set(
                  block.steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)),
                  `sx-${s.id}`,
                )
              }
            />
          </div>
          <RowTools
            label={`step ${i + 1}`}
            i={i}
            count={block.steps.length}
            disabled={!editable}
            onMove={(by) => set(shift(block.steps, i, by))}
            onRemove={() => set(block.steps.filter((x) => x.id !== s.id))}
          />
        </div>
      ))}
      {editable && block.steps.length < 20 && (
        <button
          type="button"
          className="k-chip"
          onClick={() => set([...block.steps, { id: newId(), title: "", text: "" }])}
        >
          <BIcon name="plus" size={16} />
          Add a step
        </button>
      )}
    </fieldset>
  );
}

export function ExampleEditor({
  block,
  patch,
  editable,
}: {
  block: Example;
  patch: Patch<Example>;
  editable: boolean;
}) {
  const set = (steps: Example["steps"], key = "") => patch({ steps }, key);
  return (
    <div className="b-imgf b-blkf" data-example-editor="">
      <Field id={`ext-${block.id}`} label="What the example shows">
        <input
          id={`ext-${block.id}`}
          className="k-field"
          placeholder="Dan checks a stepladder before reaching a high shelf"
          value={block.title}
          disabled={!editable}
          maxLength={200}
          onChange={(e) => patch({ title: e.target.value }, `ext-${block.id}`)}
        />
      </Field>
      <fieldset className="b-f">
        <legend className="b-l">Steps, in order</legend>
        {block.steps.map((s, i) => (
          <div key={s.id} className="b-steprow">
            <span className="b-stepn" aria-hidden="true">
              {i + 1}
            </span>
            <div className="b-stepf">
              <label className="b-l" htmlFor={`exs-${s.id}`}>
                Step {i + 1}
              </label>
              <textarea
                id={`exs-${s.id}`}
                className="k-field b-ta"
                value={s.text}
                disabled={!editable}
                maxLength={1000}
                onChange={(e) =>
                  set(
                    block.steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)),
                    `exs-${s.id}`,
                  )
                }
              />
              <label className="b-cover">
                <input
                  type="checkbox"
                  className="k-check"
                  checked={s.key}
                  disabled={!editable}
                  onChange={(e) =>
                    set(block.steps.map((x) => (x.id === s.id ? { ...x, key: e.target.checked } : x)))
                  }
                />
                <span>The key step (shown in bold)</span>
              </label>
            </div>
            <RowTools
              label={`step ${i + 1}`}
              i={i}
              count={block.steps.length}
              disabled={!editable}
              onMove={(by) => set(shift(block.steps, i, by))}
              onRemove={() => set(block.steps.filter((x) => x.id !== s.id))}
            />
          </div>
        ))}
        {editable && block.steps.length < 20 && (
          <button
            type="button"
            className="k-chip"
            onClick={() => set([...block.steps, { id: newId(), text: "", key: false }])}
          >
            <BIcon name="plus" size={16} />
            Add a step
          </button>
        )}
      </fieldset>
      <Field id={`exo-${block.id}`} label="What came of it (optional)">
        <textarea
          id={`exo-${block.id}`}
          className="k-field b-ta"
          value={block.outcome}
          disabled={!editable}
          maxLength={1000}
          onChange={(e) => patch({ outcome: e.target.value }, `exo-${block.id}`)}
        />
      </Field>
    </div>
  );
}

export function QuestionBlockEditor({
  block,
  patch,
  editable,
}: {
  block: Question;
  patch: Patch<Question>;
  editable: boolean;
}) {
  const set = (options: Question["options"], key = "") => patch({ options }, key);
  return (
    <div className="b-imgf b-blkf" data-question-editor="">
      <p className="b-hint">A practice question. Not scored and not recorded.</p>
      <Field id={`qt-${block.id}`} label="The question">
        <input
          id={`qt-${block.id}`}
          className="k-field"
          value={block.text}
          disabled={!editable}
          maxLength={1000}
          onChange={(e) => patch({ text: e.target.value }, `qt-${block.id}`)}
        />
      </Field>
      <fieldset className="b-f">
        <legend className="b-l">Answers (select the correct one)</legend>
        {block.options.map((o, i) => (
          <div key={o.id} className="b-steprow">
            <div className="b-stepf">
              <label className="b-l" htmlFor={`qo-${o.id}`}>
                Answer {i + 1}
              </label>
              <input
                id={`qo-${o.id}`}
                className="k-field"
                value={o.text}
                disabled={!editable}
                maxLength={500}
                onChange={(e) =>
                  set(
                    block.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)),
                    `qo-${o.id}`,
                  )
                }
              />
              <label className="b-l" htmlFor={`qf-${o.id}`}>
                Why answer {i + 1} is right or not
              </label>
              <input
                id={`qf-${o.id}`}
                className="k-field"
                value={o.feedback}
                disabled={!editable}
                maxLength={1000}
                onChange={(e) =>
                  set(
                    block.options.map((x) => (x.id === o.id ? { ...x, feedback: e.target.value } : x)),
                    `qf-${o.id}`,
                  )
                }
              />
              {/* Its name says which answer; what shows beside the button is the end of that name. */}
              <label className="b-cover">
                <input
                  type="radio"
                  className="k-check"
                  name={`qr-${block.id}`}
                  checked={o.correct}
                  disabled={!editable}
                  onChange={() => set(block.options.map((x) => ({ ...x, correct: x.id === o.id })))}
                />
                <span>
                  <span className="sr-only">Answer {i + 1} is </span>
                  <span className="b-cap">the right one</span>
                </span>
              </label>
            </div>
            <RowTools
              label={`answer ${i + 1}`}
              i={i}
              count={block.options.length}
              disabled={!editable}
              onMove={(by) => set(shift(block.options, i, by))}
              onRemove={() => set(block.options.filter((x) => x.id !== o.id))}
            />
          </div>
        ))}
        {editable && block.options.length < 6 && (
          <button
            type="button"
            className="k-chip"
            onClick={() => set([...block.options, { id: newId(), text: "", correct: false, feedback: "" }])}
          >
            <BIcon name="plus" size={16} />
            Add an answer
          </button>
        )}
      </fieldset>
    </div>
  );
}

/** A callout's kind and its bold lead, in the inspector. */
export function CalloutSettings({
  block,
  patch,
  editable,
}: {
  block: Callout;
  patch: Patch<Callout>;
  editable: boolean;
}) {
  const tone = block.tone ?? "note";
  return (
    <div className="b-pb">
      <h3 className="b-pt">Kind of callout</h3>
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
      <div className="k-seg" role="group" aria-label="Kind of callout">
        {CALLOUT_TONES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tone === t}
            disabled={!editable}
            onClick={() => patch({ tone: t })}
          >
            {TONE_LABEL[t]}
          </button>
        ))}
      </div>
      <Field id={`cl-${block.id}`} label="Bold lead (optional)" hint="Example: Find a fault? Don't use it.">
        <input
          id={`cl-${block.id}`}
          className="k-field"
          value={block.title ?? ""}
          disabled={!editable}
          maxLength={200}
          onChange={(e) => patch({ title: e.target.value }, `cl-${block.id}`)}
        />
      </Field>
    </div>
  );
}

/** A picture's written description and whether it sits beside the next block, under its other fields. */
export function PictureExtras({
  block,
  patch,
  editable,
}: {
  block: Picture;
  patch: Patch<Picture>;
  editable: boolean;
}) {
  return (
    <>
      <Field
        id={`desc-${block.id}`}
        label="Long description (optional)"
        hint="A detailed description, for example the steps a diagram shows. Learners open it with “Description” below the picture."
      >
        <textarea
          id={`desc-${block.id}`}
          className="k-field b-ta"
          value={block.description ?? ""}
          disabled={!editable}
          maxLength={2000}
          onChange={(e) => patch({ description: e.target.value }, `desc-${block.id}`)}
        />
      </Field>
      <label className="b-cover" style={{ marginTop: 12 }}>
        <input
          type="checkbox"
          className="k-check"
          checked={block.beside ?? false}
          disabled={!editable}
          onChange={(e) => patch({ beside: e.target.checked })}
        />
        <span>Show beside the next block on wide screens</span>
      </label>
    </>
  );
}
