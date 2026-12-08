import { useState } from "react";
import { Link, useRevalidator } from "react-router";
import { type Item, newId } from "~/config/course-model";
import { outcomesOf } from "~/config/course-stages";
import {
  BLANK_QUESTION,
  blankQuestion,
  FORMATS,
  type Format,
  formatLabel,
  GAP,
  gapCount,
  newPartId,
  type Question,
  type QuestionStatus,
  questionIsBlank,
  questionProblems,
} from "~/config/questions";
import { useBuilder } from "./context";
import { Field } from "./frame";
import { BIcon } from "./icons";
import { QuestionOptions } from "./test-outcomes";
import type { BankChoice } from "./test-panels";
import { useUnsavedWork } from "./unsaved";

/**
 * Writing a test's questions inside its pop-up (docs/features/course-builder.md, "Writing questions in the pop-up";
 * decision 0078). Each question opens in place to be changed: its words, its answers, the outcome it tests and
 * whether it is ready. A new question, or another version of one for the same outcome, is written here too. All of
 * them are kept in the question bank behind the test, through the bank's own checks and versions; Open in the
 * question bank shows the full bank.
 */

export type ListedQuestion = BankChoice["questions"][number] & { bankId: string; bank: string };
type TestItem = Extract<Item, { kind: "check" | "exam" }>;
type Editing = {
  key: string;
  bankId: string;
  id: string | null;
  q: Question;
  status: QuestionStatus;
  from?: string;
  /** Changed since it was opened. */
  touched?: boolean;
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A copy of a question with fresh ids for its parts, for another version of it. */
function versionOf(q: Question): Question {
  const c = structuredClone(q);
  if (c.format === "single" || c.format === "multiple")
    c.options = c.options.map((o) => ({ ...o, id: newPartId() }));
  if (c.format === "gap") c.gaps = c.gaps.map((g) => ({ ...g, id: newPartId() }));
  if (c.format === "matching") c.pairs = c.pairs.map((p) => ({ ...p, id: newPartId() }));
  if (c.format === "order") c.steps = c.steps.map((s) => ({ ...s, id: newPartId() }));
  return c;
}

/** The topic a new question takes so the test still draws it: the check's topic, or the exam's first row's. */
function topicFor(item: TestItem): string {
  if (item.kind === "check") return item.mode === "draw" ? item.topic : "";
  return item.plan.find((r) => r.bankId)?.topic ?? "";
}

/**
 * The outcome a new question starts on (docs/features/course-builder.md, "Writing questions in the pop-up"): of
 * the outcomes the test covers, or all of them when it covers none, the one with the fewest questions so far.
 */
export function neediestOutcome(
  outcomes: readonly { index: number; text: string }[],
  covers: readonly number[],
  questions: readonly { outcome: string }[],
): string {
  const mine = outcomes.filter((o) => covers.includes(o.index));
  return (
    (mine.length ? mine : outcomes)
      .map((o) => ({ o, n: questions.filter((q) => same(q.outcome, o.text)).length }))
      .sort((x, y) => x.n - y.n || x.o.index - y.o.index)[0]?.o.text ?? ""
  );
}

export function QuestionWriter({
  item,
  questions,
  addTo,
  setItem,
  startWith,
}: {
  item: TestItem;
  questions: ListedQuestion[];
  /** The bank new questions are written in. */
  addTo: string;
  setItem: (change: (x: Item) => void, key?: string) => void;
  /** A format chosen from the toolbar's Add question, to start a new one of. */
  startWith: { format: Format; n: number } | null;
}) {
  const b = useBuilder();
  const { courseId, editable, setNotice } = b;
  const revalidator = useRevalidator();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const outcomes = outcomesOf(b.doc);
  const chosen = item.kind === "check" && item.mode === "chosen";
  const [started, setStarted] = useState(0);
  // A question being written is not in its bank until saved: moving to another item asks first.
  useUnsavedWork(
    editing && (editing.touched || editing.from)
      ? editing.from
        ? "Another version of a question, not saved yet"
        : editing.id
          ? "Your changes to a question, not saved yet"
          : "A new question, not saved yet"
      : null,
  );

  // An outcome that still needs questions, for a new one to test: of the outcomes this test covers (all of them
  // when it says it covers none), the one with the fewest questions so far, the first of those on a tie.
  const neediest = () => neediestOutcome(outcomes, item.covers ?? [], questions);
  const startNew = (format: Format, outcome = neediest()) => {
    if (!addTo) return;
    const q = blankQuestion(format);
    q.outcome = outcome.slice(0, 300);
    q.topic = topicFor(item).slice(0, 120);
    setEditing({ key: `new-${Date.now()}`, bankId: addTo, id: null, q, status: "draft" });
    setSaid(null);
  };
  if (startWith && startWith.n !== started) {
    setStarted(startWith.n);
    startNew(startWith.format);
  }

  const load = async (id: string) => {
    setBusy(id);
    try {
      const res = await fetch(`/admin/courses/${courseId}/questions?id=${encodeURIComponent(id)}`);
      const r = (await res.json()) as
        | { ok: true; id: string; bankId: string; status: QuestionStatus; content: Question }
        | { ok: false; message: string };
      if (!r.ok) {
        setSaid({ text: r.message, bad: true });
        return null;
      }
      return r;
    } catch {
      setSaid({ text: "The question could not be loaded. Try again.", bad: true });
      return null;
    } finally {
      setBusy("");
    }
  };
  const edit = async (id: string) => {
    const r = await load(id);
    if (r) setEditing({ key: r.id, bankId: r.bankId, id: r.id, q: r.content, status: r.status });
    setSaid(null);
  };
  const variant = async (id: string) => {
    const r = await load(id);
    if (!r) return;
    setEditing({
      key: `v-${id}-${Date.now()}`,
      bankId: r.bankId,
      id: null,
      q: versionOf(r.content),
      status: "draft",
      from: id,
    });
    setSaid(null);
  };
  const save = async () => {
    if (!editing) return;
    if (questionIsBlank(editing.q)) {
      setSaid({ text: BLANK_QUESTION, bad: true });
      return;
    }
    setBusy("save");
    try {
      const res = await fetch(`/admin/courses/${courseId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankId: editing.bankId,
          questionId: editing.id,
          content: editing.q,
          status: editing.status,
        }),
      });
      const r = (await res.json()) as
        | { ok: true; id: string; message: string }
        | { ok: false; message: string };
      if (!r.ok) {
        setSaid({ text: r.message, bad: true });
        return;
      }
      // A question chosen for this check by hand joins its list; a drawn one is drawn from its bank.
      if (!editing.id && chosen)
        setItem((x) => {
          if (x.kind === "check" && !x.questionIds.includes(r.id)) x.questionIds.push(r.id);
        });
      // An exam draws only from the banks its plan names: a question written for one whose plan does not name this
      // bank gets a row for it, so the question is listed here and can be drawn, and the designer is told.
      const planned = item.kind !== "exam" || item.plan.some((row) => row.bankId === editing.bankId);
      if (!editing.id && !planned)
        setItem((x) => {
          if (x.kind === "exam" && !x.plan.some((row) => row.bankId === editing.bankId))
            x.plan.push({ id: newId(), bankId: editing.bankId, topic: "", count: 5 });
        });
      const bank = b.data.banks.find((x) => x.id === editing.bankId)?.title ?? "its bank";
      setNotice(
        `${editing.id ? "Saved" : "Added"} in the question bank “${bank}”. ${r.message === "Saved." ? "" : r.message}${!editing.id && !planned ? ` The exam's plan now draws 5 questions from “${bank}”: change how many under Plan.` : ""}`.trim(),
      );
      setEditing(null);
      setSaid(null);
      revalidator.revalidate();
    } catch {
      setSaid({ text: "The question did not reach the server. Try again.", bad: true });
    } finally {
      setBusy("");
    }
  };
  const move = (i: number, by: -1 | 1) =>
    setItem((x) => {
      if (x.kind !== "check") return;
      const to = i + by;
      if (to < 0 || to >= x.questionIds.length) return;
      const [id] = x.questionIds.splice(i, 1);
      if (id) x.questionIds.splice(to, 0, id);
    });

  const editor = editing && (
    <QuestionForm
      key={editing.key}
      editing={editing}
      outcomes={outcomes.map((o) => o.text)}
      busy={busy === "save"}
      said={said}
      onChange={(q, status) => {
        setEditing({ ...editing, q, status, touched: true });
        // "Write the question first" goes as soon as the question has words: it no longer applies.
        if (said?.text === BLANK_QUESTION && !questionIsBlank(q)) setSaid(null);
      }}
      onSave={() => void save()}
      onCancel={() => {
        setEditing(null);
        setSaid(null);
      }}
    />
  );

  return (
    <section className="b-grp b-flush" aria-labelledby="test-q-h" data-test-questions="">
      <div className="b-ctop">
        <div className="b-t">
          <h2 id="test-q-h">Questions</h2>
          <span>
            {questions.length === 0
              ? "None yet"
              : `${questions.length} available, ${questions.filter((q) => q.status === "ready").length} ready`}
            {chosen ? "" : ". Shown in random order on each attempt."}
          </span>
        </div>
        {addTo && (
          <Link className="k-btn k-btn-alt k-btn-sm" to={`/admin/courses/banks/${addTo}`} data-open-bank="">
            <BIcon name="book" size={16} />
            Open in the question bank
          </Link>
        )}
      </div>
      {editable && addTo && (
        // biome-ignore lint/a11y/useSemanticElements: buttons that start a question read better than a fieldset here.
        <div className="b-qnew" role="group" aria-label="Write a new question">
          <span className="b-l">Write a new question:</span>
          {FORMATS.map((f) => (
            <button
              key={f.format}
              type="button"
              className="k-btn k-btn-alt k-btn-sm"
              data-new-question={f.format}
              disabled={editing !== null}
              onClick={() => startNew(f.format)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      {item.kind === "exam" && addTo && !item.plan.some((row) => row.bankId === addTo) && (
        <p className="b-hint" data-needs-plan="">
          {item.plan.some((row) => row.bankId)
            ? `The plan does not include “${b.data.banks.find((x) => x.id === addTo)?.title ?? "this bank"}”, the bank where new questions are saved. Writing the first question adds a plan row for that bank.`
            : `The exam has no questions until the plan has a row. Writing a question here adds a row for “${b.data.banks.find((x) => x.id === addTo)?.title ?? "its bank"}”, or add a plan row above.`}
        </p>
      )}
      {!addTo && (
        <p className="b-empty">
          {b.data.banks.length === 0
            ? "No question banks yet. Create a bank for this course above, then write questions here."
            : "This course has no question bank yet. Create a bank above, or choose a bank for this test, then write questions here."}
        </p>
      )}
      {said && !editing && (
        <p className="b-msg-bad" role="alert">
          {said.text}
        </p>
      )}
      <ol className="b-qs">
        {questions.slice(0, 200).map((q, i) => (
          <li key={q.id} className="b-q" data-question={q.id}>
            {editing?.id === q.id ? (
              editor
            ) : (
              <>
                <span className="b-qn">{i + 1}</span>
                <span className="b-t">
                  {q.summary}
                  <QuestionOptions q={q} />
                </span>
                <span className="b-tags">
                  {q.outcome && <span className="b-tag">Tests: {q.outcome}</span>}
                  {q.topic && <span className="b-tag acc">{q.topic}</span>}
                  <span className="b-tag">{formatLabel(q.format)}</span>
                  {q.status !== "ready" && <span className="b-tag warn">Draft</span>}
                </span>
                {editable && (
                  <span className="b-qacts">
                    <button
                      type="button"
                      className="k-btn k-btn-alt k-btn-sm"
                      disabled={editing !== null || busy !== ""}
                      aria-label={`Edit question ${i + 1} here: ${q.summary}`}
                      onClick={() => void edit(q.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="k-btn k-btn-alt k-btn-sm"
                      disabled={editing !== null || busy !== ""}
                      aria-label={`Write another version of question ${i + 1}`}
                      title="Creates a variant for the same outcome, so retakes get different questions"
                      onClick={() => void variant(q.id)}
                    >
                      Another version
                    </button>
                    {chosen && (
                      <>
                        <button
                          type="button"
                          className="b-ib"
                          aria-label={`Move question ${i + 1} up`}
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                        >
                          <BIcon name="up" size={16} />
                        </button>
                        <button
                          type="button"
                          className="b-ib"
                          aria-label={`Move question ${i + 1} down`}
                          disabled={i === questions.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          <BIcon name="down" size={16} />
                        </button>
                      </>
                    )}
                    <Link
                      className="b-lnk"
                      to={`/admin/courses/banks/${q.bankId}/questions/${q.id}`}
                      aria-label={`In the bank: question ${i + 1}`}
                    >
                      In the bank
                    </Link>
                  </span>
                )}
              </>
            )}
            {editing?.from === q.id && <div className="b-qvar">{editor}</div>}
          </li>
        ))}
        {editing && editing.id === null && !editing.from && <li className="b-q">{editor}</li>}
      </ol>
      {questions.length > 200 && (
        <p className="b-empty">Showing the first 200. Open the question bank to see all questions.</p>
      )}
    </section>
  );
}

/** One question being written: its words, its answers, the outcome it tests and whether it is ready. */
function QuestionForm({
  editing,
  outcomes,
  busy,
  said,
  onChange,
  onSave,
  onCancel,
}: {
  editing: Editing;
  outcomes: string[];
  busy: boolean;
  said: { text: string; bad: boolean } | null;
  onChange: (q: Question, status: QuestionStatus) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { q, status } = editing;
  const k = editing.key.replace(/[^a-z0-9-]/gi, "");
  const set = (patch: Partial<Question>) => onChange({ ...q, ...patch } as Question, status);
  const problems = questionProblems(q);
  const known = outcomes.some((o) => same(o, q.outcome));
  return (
    <fieldset className="b-qform" data-question-form={editing.id ?? "new"}>
      <legend className="b-pt">
        {editing.id
          ? "Edit the question"
          : editing.from
            ? "Another version of the question"
            : `A new ${formatLabel(q.format).toLowerCase()} question`}
      </legend>
      {q.format !== "gap" && (
        <Field id={`qf-text-${k}`} label="Question">
          <textarea
            id={`qf-text-${k}`}
            className="k-field"
            rows={2}
            maxLength={5000}
            value={q.text}
            onChange={(e) => set({ text: e.target.value })}
          />
        </Field>
      )}
      {q.format === "gap" && (
        <>
          <Field id={`qf-text-${k}`} label="Instruction (optional)">
            <input
              id={`qf-text-${k}`}
              className="k-field"
              maxLength={5000}
              value={q.text}
              onChange={(e) => set({ text: e.target.value })}
            />
          </Field>
          <Field id={`qf-sent-${k}`} label="Sentence" hint={`Type ${GAP} (three underscores) for each gap.`}>
            <textarea
              id={`qf-sent-${k}`}
              className="k-field"
              rows={2}
              maxLength={2000}
              value={q.sentence}
              onChange={(e) => {
                const sentence = e.target.value;
                const n = Math.min(10, gapCount(sentence));
                const gaps = Array.from(
                  { length: n },
                  (_, i) =>
                    q.gaps[i] ?? { id: newPartId(), accepted: [""], choices: [], caseSensitive: false },
                );
                set({ sentence, gaps });
              }}
            />
          </Field>
          {q.gaps.map((g, i) => (
            <Field
              key={g.id}
              id={`qf-gap-${k}-${i}`}
              label={`Right answers for gap ${i + 1}`}
              hint="Separate accepted answers with |, for example: two | 2"
            >
              <input
                id={`qf-gap-${k}-${i}`}
                className="k-field"
                value={g.accepted.join(" | ")}
                onChange={(e) =>
                  set({
                    gaps: q.gaps.map((x, j) =>
                      j === i
                        ? {
                            ...x,
                            accepted: e.target.value
                              .split("|")
                              .map((s) => s.trim())
                              .slice(0, 20),
                          }
                        : x,
                    ),
                  })
                }
              />
            </Field>
          ))}
        </>
      )}
      {(q.format === "single" || q.format === "multiple") && (
        <fieldset className="b-qopts-ed">
          <legend className="b-l">
            Answers: {q.format === "single" ? "choose the one right answer" : "tick every right answer"}
          </legend>
          {q.options.map((o, i) => (
            <div key={o.id} className="b-qopt">
              <input
                type={q.format === "single" ? "radio" : "checkbox"}
                name={`qf-right-${k}`}
                checked={o.correct}
                aria-label={`Answer ${i + 1} is right`}
                onChange={(e) =>
                  set({
                    options: q.options.map((x, j) =>
                      q.format === "single"
                        ? { ...x, correct: j === i }
                        : j === i
                          ? { ...x, correct: e.target.checked }
                          : x,
                    ),
                  })
                }
              />
              <input
                className="k-field"
                aria-label={`Answer ${i + 1}`}
                maxLength={1000}
                value={o.text}
                onChange={(e) =>
                  set({ options: q.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })
                }
              />
              <button
                type="button"
                className="b-ib"
                aria-label={`Remove answer ${i + 1}`}
                disabled={q.options.length <= 2}
                onClick={() => set({ options: q.options.filter((_, j) => j !== i) })}
              >
                <BIcon name="x" size={16} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            disabled={q.options.length >= (q.format === "single" ? 10 : 12)}
            onClick={() =>
              set({ options: [...q.options, { id: newPartId(), text: "", correct: false, feedback: "" }] })
            }
          >
            <BIcon name="plus" size={16} />
            Add an answer
          </button>
          {q.format === "single" && q.options.length > 3 && (
            <p className="b-hint">Recommended: 3 answers (1 correct, 2 common mistakes).</p>
          )}
        </fieldset>
      )}
      {q.format === "truefalse" && (
        <fieldset className="b-qopts-ed">
          <legend className="b-l">The statement is</legend>
          {[true, false].map((v) => (
            <label key={String(v)} className="b-checkrow">
              <input
                type="radio"
                className="k-check"
                name={`qf-tf-${k}`}
                checked={q.answer === v}
                onChange={() => set({ answer: v })}
              />
              <span>{v ? "True" : "False"}</span>
            </label>
          ))}
        </fieldset>
      )}
      {q.format === "order" && (
        <fieldset className="b-qopts-ed">
          <legend className="b-l">Steps, in the right order</legend>
          {q.steps.map((s, i) => (
            <div key={s.id} className="b-qopt">
              <span className="b-qn">{i + 1}</span>
              <input
                className="k-field"
                aria-label={`Step ${i + 1}`}
                maxLength={500}
                value={s.text}
                onChange={(e) =>
                  set({ steps: q.steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })
                }
              />
              <button
                type="button"
                className="b-ib"
                aria-label={`Remove step ${i + 1}`}
                disabled={q.steps.length <= 2}
                onClick={() => set({ steps: q.steps.filter((_, j) => j !== i) })}
              >
                <BIcon name="x" size={16} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            disabled={q.steps.length >= 12}
            onClick={() => set({ steps: [...q.steps, { id: newPartId(), text: "" }] })}
          >
            <BIcon name="plus" size={16} />
            Add a step
          </button>
        </fieldset>
      )}
      {q.format === "matching" && (
        <fieldset className="b-qopts-ed">
          <legend className="b-l">Pairs: each item and its match</legend>
          {q.pairs.map((p, i) => (
            <div key={p.id} className="b-qopt">
              <input
                className="k-field"
                aria-label={`Item ${i + 1}`}
                maxLength={500}
                value={p.left}
                onChange={(e) =>
                  set({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)) })
                }
              />
              <input
                className="k-field"
                aria-label={`Match ${i + 1}`}
                maxLength={500}
                value={p.right}
                onChange={(e) =>
                  set({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)) })
                }
              />
              <button
                type="button"
                className="b-ib"
                aria-label={`Remove pair ${i + 1}`}
                disabled={q.pairs.length <= 2}
                onClick={() => set({ pairs: q.pairs.filter((_, j) => j !== i) })}
              >
                <BIcon name="x" size={16} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            disabled={q.pairs.length >= 12}
            onClick={() => set({ pairs: [...q.pairs, { id: newPartId(), left: "", right: "" }] })}
          >
            <BIcon name="plus" size={16} />
            Add a pair
          </button>
        </fieldset>
      )}
      {/* The outcome takes the whole row, so a long one is read in full, not cut off. */}
      <div className="b-row2 b-qmeta">
        <Field id={`qf-out-${k}`} label="The outcome it tests">
          <select
            id={`qf-out-${k}`}
            className="k-field"
            value={known ? (outcomes.find((o) => same(o, q.outcome)) ?? "") : q.outcome}
            onChange={(e) => set({ outcome: e.target.value.slice(0, 300) })}
          >
            <option value="">No outcome</option>
            {!known && q.outcome.trim() && (
              <option value={q.outcome}>{q.outcome} (not one of this course's)</option>
            )}
            {outcomes.map((o, i) => (
              <option key={o} value={o}>
                Outcome {i + 1}: {o}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`qf-topic-${k}`} label="Topic (optional)">
          <input
            id={`qf-topic-${k}`}
            className="k-field"
            maxLength={120}
            value={q.topic}
            onChange={(e) => set({ topic: e.target.value })}
          />
        </Field>
      </div>
      <label className="b-checkrow">
        <input
          type="checkbox"
          className="k-check"
          checked={status === "ready"}
          onChange={(e) => onChange(q, e.target.checked ? "ready" : "draft")}
        />
        <span>Ready to use. Tests use only Ready questions.</span>
      </label>
      {status === "ready" && problems.length > 0 && (
        <ul className="b-findings" aria-label="Before it can be ready">
          {problems.map((p) => (
            <li key={p} className="b-rule no">
              <BIcon name="info" size={16} />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      )}
      {said && (
        <p className={said.bad ? "b-msg-bad" : "b-note"} role={said.bad ? "alert" : "status"}>
          {said.text}
        </p>
      )}
      <div className="b-send">
        <button
          type="button"
          className="k-btn k-btn-pri k-btn-sm"
          disabled={busy}
          onClick={onSave}
          data-save-question=""
        >
          {busy ? "Saving…" : "Save to the question bank"}
        </button>
        <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}
