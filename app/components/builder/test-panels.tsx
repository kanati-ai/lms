import { type ReactNode, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { IntegritySettings } from "~/components/integrity-settings";
import { type Item, kindLabel, newId } from "~/config/course-model";
import { examSummary } from "~/config/exam-engine";
import { type Format, formatLabel } from "~/config/questions";
import { useBuilder } from "./context";
import { NumberInput } from "./frame";
import { BIcon } from "./icons";

/**
 * A knowledge check's and an exam's set-up (docs/features/courses.md, "Knowledge checks" and "Exams"), as the
 * builder's Test stage shows them: which questions, how many, the pass mark, attempts, time and integrity.
 */

export type AdjustmentRow = {
  id: string;
  itemId: string;
  name: string;
  email: string;
  extraPercent: number;
  noLimit: boolean;
  note: string;
};
export type BankChoice = {
  id: string;
  title: string;
  questions: {
    id: string;
    topic: string;
    status: "draft" | "ready";
    format: Format;
    summary: string;
    outcome: string;
    /** A choice question's answers, with the right ones marked (decision 0074). */
    options?: { text: string; correct: boolean }[];
  }[];
};

function Field({
  id,
  text,
  help,
  children,
}: {
  id: string;
  text: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="b-f">
      <label htmlFor={id} className="b-l">
        {text}
      </label>
      {children}
      {help && <p className="b-hint">{help}</p>}
    </div>
  );
}

type CheckItem = Extract<Item, { kind: "check" }>;

/** The page a check's "Go over it" leads to when a question's topic names none (docs/features/course-view.md). */
function GoOverField({
  item,
  editable,
  set,
}: {
  item: CheckItem;
  editable: boolean;
  set: (patch: Partial<CheckItem>, key?: string) => void;
}) {
  const { doc } = useBuilder();
  const listed = doc.modules.flatMap((m, mi) =>
    m.items
      .map((x, xi) => ({ x, xi }))
      .filter(({ x }) => x.kind !== "check" && x.kind !== "exam")
      .map(({ x, xi }) => ({
        id: x.id,
        n: xi + 1,
        label: `Module ${mi + 1}: ${x.title || kindLabel(x.kind)}`,
      })),
  );
  // Two items of one name in a module are told apart by their place in it.
  const pages = listed.map((p) =>
    listed.filter((o) => o.label === p.label).length > 1 ? { ...p, label: `${p.label} (item ${p.n})` } : p,
  );
  return (
    <Field
      id="c-goover"
      text="Default review lesson"
      help="Learners review this lesson after a wrong answer, unless another lesson covers the question's topic."
    >
      <select
        id="c-goover"
        className="k-select"
        value={item.goOver ?? ""}
        disabled={!editable}
        onChange={(e) => set({ goOver: e.target.value })}
      >
        <option value="">The page before the check</option>
        {pages.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Create a question bank (docs/features/course-builder.md, "Writing questions in the pop-up"): offered
 * while none of the course's tests uses a bank yet, whether or not the site has other courses' banks (FA1). Made at
 * once, named after the course, and taken up by the test it was made from, so its questions can be written here
 * without leaving the item.
 */
export function MakeBank({
  siteHasBanks,
  onMade,
}: {
  siteHasBanks: boolean;
  onMade: (bankId: string) => void;
}) {
  const b = useBuilder();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const make = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/admin/courses/${b.courseId}/questions?make=bank`, { method: "POST" });
      const r = (await res.json()) as { ok: boolean; message: string; id?: string };
      setSaid({ ok: r.ok, text: r.ok ? `${r.message} Write its questions here.` : r.message });
      if (r.ok) {
        await revalidator.revalidate();
        if (r.id) onMade(r.id);
        b.setNotice(`${r.message} This test uses it.`);
      }
    } catch {
      setSaid({ ok: false, text: "Could not reach the server. Try again." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="b-makebank" data-make-bank="">
      <p>
        {siteHasBanks
          ? "This course has no question bank yet. Create a bank for this course, or choose an existing bank below."
          : "No question banks yet. Create a bank for this course to start writing questions."}
      </p>
      <button type="button" className="k-btn k-btn-alt" disabled={!b.editable || busy} onClick={make}>
        <BIcon name="plus" size={16} />
        Create a question bank
      </button>
      {said && (
        <p role={said.ok ? "status" : "alert"} className={said.ok ? "b-hint" : "b-msg-bad"}>
          {said.text}
        </p>
      )}
    </div>
  );
}

export function CheckPanel({
  item,
  editable,
  setItem,
  banks,
  courseBank,
}: {
  item: CheckItem;
  editable: boolean;
  setItem: (change: (x: Item) => void, key: string) => void;
  banks: BankChoice[];
  /** The bank this check uses or, failing that, one the course's other tests use; "" when the course has none. */
  courseBank: string;
}) {
  const set = (patch: Partial<CheckItem>, key = "") =>
    setItem((x) => {
      if (x.kind === "check") Object.assign(x, patch);
    }, key);
  const all = banks.flatMap((b) => b.questions.map((q) => ({ ...q, bank: b.title })));
  // The bank whose questions are listed to choose from: the course's own, never another course's by default (FA1).
  const [bankId, setBankId] = useState(item.bankId || courseBank);
  const made = (id: string) => {
    set({ bankId: id });
    setBankId(id);
  };
  const [topic, setTopic] = useState("");
  const [q, setQ] = useState("");
  const bank = banks.find((b) => b.id === bankId);
  const topics = [...new Set((bank?.questions ?? []).map((x) => x.topic))].sort();
  const shown = (bank?.questions ?? []).filter(
    (x) => (!topic || x.topic === topic) && (!q || x.summary.toLowerCase().includes(q.toLowerCase())),
  );
  const chosen = item.questionIds.map((id) => all.find((x) => x.id === id)).filter((x) => x !== undefined);
  const drawBank = banks.find((b) => b.id === item.bankId);
  const available = (drawBank?.questions ?? []).filter(
    (x) => x.status === "ready" && (!item.topic || x.topic === item.topic),
  ).length;
  if (banks.length === 0)
    return (
      <div className="space-y-4">
        <MakeBank siteHasBanks={false} onMade={made} />
        <GoOverField item={item} editable={editable} set={set} />
      </div>
    );
  return (
    <div className="space-y-4">
      <Field id="c-intro" text="Introduction (optional)">
        <textarea
          id="c-intro"
          className="k-field b-ta"
          value={item.intro}
          disabled={!editable}
          maxLength={2000}
          onChange={(e) => set({ intro: e.target.value }, `c-intro-${item.id}`)}
        />
      </Field>
      <GoOverField item={item} editable={editable} set={set} />
      <fieldset className="space-y-2">
        <legend className="b-l">Questions</legend>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input
            type="radio"
            name={`mode-${item.id}`}
            className="size-5 accent-(--accf)"
            checked={item.mode === "chosen"}
            disabled={!editable}
            onChange={() => set({ mode: "chosen" })}
          />
          Questions I choose
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input
            type="radio"
            name={`mode-${item.id}`}
            className="size-5 accent-(--accf)"
            checked={item.mode === "draw"}
            disabled={!editable}
            onChange={() => set({ mode: "draw", bankId: item.bankId || bankId })}
          />
          A random selection from a bank on each attempt
        </label>
      </fieldset>
      {!courseBank && <MakeBank siteHasBanks onMade={made} />}
      {item.mode === "chosen" ? (
        <div className="space-y-3">
          {chosen.length > 0 && (
            <div>
              <p className="b-l">Chosen ({chosen.length})</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                {chosen.map((x) => (
                  <li key={x.id}>
                    {x.summary}{" "}
                    <span className="text-(--tx2)">
                      ({formatLabel(x.format)}
                      {x.status === "draft" ? ", draft: not shown until ready" : ""})
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <label htmlFor="c-bank" className="sr-only">
              Question bank
            </label>
            <select
              id="c-bank"
              className={`k-field w-auto`}
              value={bankId}
              onChange={(e) => setBankId(e.target.value)}
            >
              <option value="">Choose a bank</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
            <label htmlFor="c-topic" className="sr-only">
              Topic
            </label>
            <select
              id="c-topic"
              className={`k-field w-auto`}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            >
              <option value="">All topics</option>
              {topics.map((t) => (
                <option key={t} value={t}>
                  {t || "No topic"}
                </option>
              ))}
            </select>
            <label htmlFor="c-q" className="sr-only">
              Search questions
            </label>
            <input
              id="c-q"
              className={`k-field max-w-60`}
              placeholder="Search questions"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <ul
            className="max-h-96 space-y-1 overflow-y-auto rounded-xl border border-(--sep) p-2"
            aria-label="Questions to choose from"
          >
            {shown.length === 0 && (
              <li className="p-2 text-sm text-(--tx2)">
                {bank ? "No questions here." : "Choose a bank to see its questions."}
              </li>
            )}
            {shown.map((x) => (
              <li key={x.id}>
                <label className="flex min-h-10 items-start gap-2 rounded-lg p-2 text-sm hover:bg-(--fill)">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 accent-(--accf)"
                    checked={item.questionIds.includes(x.id)}
                    disabled={!editable}
                    onChange={(e) =>
                      set({
                        questionIds: e.target.checked
                          ? [...item.questionIds, x.id]
                          : item.questionIds.filter((id) => id !== x.id),
                      })
                    }
                  />
                  <span>
                    {x.summary}
                    <span className="block text-xs text-(--tx2)">
                      {formatLabel(x.format)} · {x.topic || "no topic"}
                      {x.status === "draft" ? " · draft" : ""}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="c-dbank" text="Bank">
            <select
              id="c-dbank"
              className="k-select"
              value={item.bankId}
              disabled={!editable}
              onChange={(e) => set({ bankId: e.target.value, topic: "" })}
            >
              <option value="">Choose a bank</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </Field>
          <Field id="c-dtopic" text="Topic">
            <select
              id="c-dtopic"
              className="k-select"
              value={item.topic}
              disabled={!editable || !drawBank}
              onChange={(e) => set({ topic: e.target.value })}
            >
              <option value="">Any topic</option>
              {[...new Set((drawBank?.questions ?? []).map((x) => x.topic).filter(Boolean))]
                .sort()
                .map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
            </select>
          </Field>
          <Field id="c-count" text="Questions each try">
            <NumberInput
              key={`${item.id}-c-count`}
              id="c-count"
              value={item.drawCount}
              rule={{ min: 1, max: 100 }}
              disabled={!editable}
              onValue={(v) => set({ drawCount: v ?? 1 })}
            />
          </Field>
          <p
            role="status"
            className={`self-end text-sm ${drawBank && available < item.drawCount ? "text-(--warn)" : "text-(--tx2)"}`}
          >
            {!drawBank
              ? "Choose a bank."
              : available < item.drawCount
                ? `Only ${available} Ready question${available === 1 ? "" : "s"} available, so each attempt shows ${available}.`
                : `${available} Ready questions available.`}
          </p>
        </div>
      )}
    </div>
  );
}

type ExamItemT = Extract<Item, { kind: "exam" }>;

export function ExamPanel({
  item,
  editable,
  setItem,
  banks,
  courseBank,
  adjustments,
  canManage,
  modules,
}: {
  modules: { id: string; title: string }[];
  item: ExamItemT;
  editable: boolean;
  setItem: (change: (x: Item) => void, key: string) => void;
  banks: BankChoice[];
  /** The bank this exam draws on or, failing that, one the course's other tests use; "" when the course has none. */
  courseBank: string;
  adjustments: AdjustmentRow[];
  canManage: boolean;
}) {
  const set = (patch: Partial<ExamItemT>, key = "") =>
    setItem((x) => {
      if (x.kind === "exam") Object.assign(x, patch);
    }, key);
  const setRow = (i: number, patch: Partial<ExamItemT["plan"][number]>) =>
    set({ plan: item.plan.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const ready = (bankId: string, topic: string) =>
    (banks.find((b) => b.id === bankId)?.questions ?? []).filter(
      (q) => q.status === "ready" && (!topic || q.topic === topic),
    ).length;
  const total = item.plan.reduce((n, r) => n + r.count, 0);
  const fetcher = useFetcher<{ message: string; error: boolean }>();
  const [noLimit, setNoLimit] = useState(false);
  return (
    <div className="space-y-5">
      <p className="rounded-xl bg-(--okbg) p-3 text-sm text-(--ok)">{examSummary(item)}</p>
      <Field id="e-intro" text="Introduction (optional)">
        <textarea
          id="e-intro"
          className="k-field b-ta"
          value={item.intro}
          disabled={!editable}
          maxLength={2000}
          onChange={(e) => set({ intro: e.target.value }, `e-intro-${item.id}`)}
        />
      </Field>
      <fieldset className="space-y-3">
        <legend className="b-l">Plan: questions selected at random for each attempt ({total} in all)</legend>
        {!courseBank && (
          <MakeBank
            siteHasBanks={banks.length > 0}
            onMade={(id) => set({ plan: [...item.plan, { id: newId(), bankId: id, topic: "", count: 5 }] })}
          />
        )}
        {item.plan.map((r, i) => {
          const bank = banks.find((b) => b.id === r.bankId);
          const have = ready(r.bankId, r.topic);
          return (
            <div key={r.id} className="space-y-2 rounded-xl border border-(--sep) p-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-40 flex-1">
                  <label htmlFor={`ep-bank-${i}`} className="b-l">
                    Bank
                  </label>
                  <select
                    id={`ep-bank-${i}`}
                    className="k-select"
                    value={r.bankId}
                    disabled={!editable}
                    onChange={(e) => setRow(i, { bankId: e.target.value, topic: "" })}
                  >
                    <option value="">Choose a bank</option>
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-40 flex-1">
                  <label htmlFor={`ep-topic-${i}`} className="b-l">
                    Topic
                  </label>
                  <select
                    id={`ep-topic-${i}`}
                    className="k-select"
                    value={r.topic}
                    disabled={!editable || !bank}
                    onChange={(e) => setRow(i, { topic: e.target.value })}
                  >
                    <option value="">Any topic</option>
                    {[...new Set((bank?.questions ?? []).map((q) => q.topic).filter(Boolean))]
                      .sort()
                      .map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="w-28">
                  <label htmlFor={`ep-count-${i}`} className="b-l">
                    How many
                  </label>
                  <NumberInput
                    key={item.id}
                    id={`ep-count-${i}`}
                    value={r.count}
                    rule={{ min: 1, max: 200 }}
                    disabled={!editable}
                    onValue={(v) => setRow(i, { count: v ?? 1 })}
                  />
                </div>
                <button
                  type="button"
                  className="k-btn k-btn-alt k-btn-sm"
                  aria-label={`Remove plan row ${i + 1}`}
                  disabled={!editable}
                  onClick={() => set({ plan: item.plan.filter((_, j) => j !== i) })}
                >
                  ✕
                </button>
              </div>
              {bank && (
                <p className={`text-sm ${have < r.count ? "text-(--warn)" : "text-(--tx2)"}`}>
                  {have < r.count
                    ? `Only ${have} Ready question${have === 1 ? "" : "s"} in this ${r.topic ? "topic" : "bank"}, but the plan needs ${r.count}. Add questions or reduce the number.`
                    : `${r.count} selected from ${have} Ready question${have === 1 ? "" : "s"}.`}
                </p>
              )}
            </div>
          );
        })}
        <button
          type="button"
          className={`k-btn k-btn-alt`}
          disabled={!editable}
          onClick={() =>
            set({ plan: [...item.plan, { id: newId(), bankId: courseBank, topic: "", count: 5 }] })
          }
        >
          Add a plan row
        </button>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="e-pass" text="Pass mark (%)">
          <NumberInput
            key={`${item.id}-e-pass`}
            id="e-pass"
            value={item.passMark}
            rule={{ min: 0, max: 100 }}
            disabled={!editable}
            onValue={(v) => set({ passMark: v ?? 0 })}
          />
        </Field>
        <Field id="e-attempts" text="Attempts allowed" help="Leave blank for unlimited attempts.">
          <NumberInput
            key={`${item.id}-e-attempts`}
            id="e-attempts"
            value={item.attempts}
            rule={{ min: 1, max: 100, empty: "for no limit" }}
            disabled={!editable}
            onValue={(v) => set({ attempts: v })}
          />
        </Field>
        <Field
          id="e-wait"
          text="Wait between attempts (hours)"
          help="Applies after a failed attempt. Enter 0 for no wait."
        >
          <NumberInput
            key={`${item.id}-e-wait`}
            id="e-wait"
            value={item.waitHours}
            rule={{ min: 0, max: 720 }}
            disabled={!editable}
            onValue={(v) => set({ waitHours: v ?? 0 })}
          />
        </Field>
        <Field
          id="e-time"
          text="Time limit (minutes)"
          help="Leave blank for no time limit. Learners are warned before the time runs out."
        >
          <NumberInput
            key={`${item.id}-e-time`}
            id="e-time"
            value={item.timeLimitMinutes}
            rule={{ min: 1, max: 600, empty: "for no time limit" }}
            disabled={!editable}
            onValue={(v) => set({ timeLimitMinutes: v })}
          />
        </Field>
      </div>
      <Field
        id="e-pass-note"
        text="How the pass mark was set"
        help="Optional note, for example the standard used."
      >
        <textarea
          id="e-pass-note"
          className="k-field b-ta"
          value={item.passMarkNote}
          disabled={!editable}
          maxLength={1000}
          onChange={(e) => set({ passMarkNote: e.target.value }, `e-note-${item.id}`)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="e-nav" text="Moving between questions">
          <select
            id="e-nav"
            className="k-select"
            value={item.navigation}
            disabled={!editable}
            onChange={(e) => set({ navigation: e.target.value as ExamItemT["navigation"] })}
          >
            <option value="free">Free: go back and change answers</option>
            <option value="forward">Forward only: no going back</option>
          </select>
        </Field>
        <Field id="e-feedback" text="Learners see afterwards">
          <select
            id="e-feedback"
            className="k-select"
            value={item.feedback}
            disabled={!editable}
            onChange={(e) => set({ feedback: e.target.value as ExamItemT["feedback"] })}
          >
            <option value="result">Pass or fail only</option>
            <option value="topics">Pass or fail, score and results by topic</option>
            <option value="outcomes">Pass or fail, score and results by outcome</option>
            <option value="answers">All that, plus their answers and the right ones</option>
          </select>
        </Field>
        {item.feedback === "answers" && (
          <Field id="e-when" text="Answers are shown">
            <select
              id="e-when"
              className="k-select"
              value={item.answersWhen}
              disabled={!editable}
              onChange={(e) => set({ answersWhen: e.target.value as ExamItemT["answersWhen"] })}
            >
              <option value="final">Once they pass or have used every attempt</option>
              <option value="each">After every attempt</option>
            </select>
          </Field>
        )}
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-5 accent-(--accf)"
          checked={item.shuffleQuestions}
          disabled={!editable}
          onChange={(e) => set({ shuffleQuestions: e.target.checked })}
        />
        Shuffle the order of questions for each attempt
      </label>
      {modules.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="b-l">Modules to repeat after a failed attempt</legend>
          {modules.map((m) => (
            <label key={m.id} className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-(--accf)"
                checked={item.retakeModules.includes(m.id)}
                disabled={!editable}
                onChange={(e) =>
                  set({
                    retakeModules: e.target.checked
                      ? [...item.retakeModules, m.id]
                      : item.retakeModules.filter((x) => x !== m.id),
                  })
                }
              />
              {m.title}
            </label>
          ))}
        </fieldset>
      )}

      <section aria-labelledby={`adj-${item.id}`} className="space-y-3 border-t border-(--sep) pt-4">
        <h3 id={`adj-${item.id}`} className="font-semibold">
          Reasonable adjustments
        </h3>
        <p className="b-hint">
          Give one learner extra time or no time limit. Adjustments are recorded in the audit log and apply to
          every version of the course.
        </p>
        {adjustments.length > 0 && (
          <ul className="space-y-2" aria-label="People with adjustments">
            {adjustments.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-(--sep) p-3 text-sm"
              >
                <span className="flex-1">
                  <strong>{a.name}</strong> ({a.email}):{" "}
                  {a.noLimit ? "no time limit" : `${a.extraPercent}% extra time`}. {a.note}
                </span>
                {canManage && (
                  <fetcher.Form method="post">
                    <input type="hidden" name="intent" value="adjust-remove" />
                    <input type="hidden" name="id" value={a.id} />
                    <button type="submit" className="h-10 underline">
                      Remove<span className="sr-only"> the adjustment for {a.name}</span>
                    </button>
                  </fetcher.Form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <fetcher.Form method="post" className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="intent" value="adjust-grant" />
            <input type="hidden" name="itemId" value={item.id} />
            <Field id="adj-email" text="Person's email address">
              <input id="adj-email" name="email" type="email" required className="k-field" />
            </Field>
            <Field id="adj-kind" text="Adjustment">
              <select
                id="adj-kind"
                name="noLimit"
                className="k-select"
                value={noLimit ? "yes" : "no"}
                onChange={(e) => setNoLimit(e.target.value === "yes")}
              >
                <option value="no">Extra time</option>
                <option value="yes">No time limit</option>
              </select>
            </Field>
            {!noLimit && (
              <Field id="adj-extra" text="Extra time (%)">
                <input
                  id="adj-extra"
                  name="extraPercent"
                  type="number"
                  min={1}
                  max={300}
                  defaultValue={25}
                  className="k-field"
                />
              </Field>
            )}
            <Field id="adj-note" text="Reason, for the record">
              <input id="adj-note" name="note" required maxLength={500} className="k-field" />
            </Field>
            <div className="sm:col-span-2">
              <button type="submit" className={`k-btn k-btn-alt`} disabled={fetcher.state !== "idle"}>
                Grant the adjustment
              </button>
            </div>
          </fetcher.Form>
        )}
        {fetcher.data && (
          <p role={fetcher.data.error ? "alert" : "status"} className="text-sm">
            {fetcher.data.message}
          </p>
        )}
      </section>
      <IntegritySettings
        item={item}
        editable={editable}
        ready={Object.fromEntries(item.plan.map((r) => [r.id, ready(r.bankId, r.topic)]))}
        onChange={(integrity) => set({ integrity }, "integrity")}
      />
    </div>
  );
}
