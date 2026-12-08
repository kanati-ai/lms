import { eq } from "drizzle-orm";
import { useEffect, useState } from "react";
import { data, Form, Link, useFetcher, useNavigate } from "react-router";
import { fileUrl } from "~/components/course-player";
import { DetailPage, DetailSection, DetailSummary } from "~/components/detail-parts";
import { input, secondaryButton } from "~/components/forms";
import { KIcon, PhoneHead, Tag } from "~/components/kanati";
import { QuestionView } from "~/components/question-view";
import { Term } from "~/components/term";
import { demoLock, useVisitorDemo } from "~/components/visitor-demo";
import {
  blankQuestion,
  FORMATS,
  type Format,
  formatLabel,
  GAP,
  gapCount,
  newPartId,
  type Question,
  type QuestionStatus,
  questionProblems,
} from "~/config/questions";
import { questionSaveShape } from "~/config/request-shapes";
import { questionExposure } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { questionTitle } from "~/lib/page-titles";
import { bankPath } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { jsonInput } from "~/server/json-input";
import { getBank, getQuestion, listQuestions, listVersions, saveQuestion } from "~/server/questions.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/question";

type Loaded = Awaited<ReturnType<typeof loader>>;

/** A question's name: whether it is new, and its kind. */
const questionName = (l: Pick<Loaded, "id" | "content">) =>
  `${l.id ? "Edit" : "New"} question: ${formatLabel(l.content.format)}`;
/** The one quiet line about a question beside its name: its bank and its version. */
const questionLine = (l: Pick<Loaded, "id" | "bank" | "version" | "versions">, version = l.version) =>
  `In ${l.bank.title}${l.id ? ` · Version ${version}${l.versions > 1 ? ` (${l.versions} kept)` : ""}` : ""}`;

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names the question, its bank and its
// version. Saving stays at the foot of the editor, as it sends what is being edited there.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Question",
  guides: ["AUT-CRS-HT-06"],
  frame: {
    title: "heading",
    name: (l) => (l ? questionName(l) : undefined),
    sub: (l) => (l ? questionLine(l) : null),
    trail: (l) => (l ? { path: bankPath(l.bank) } : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  // Each question has its own title (WCAG 2.4.2): its first words, then its bank.
  return [
    {
      title: loaderData
        ? questionTitle(loaderData.content.text, loaderData.bank.title)
        : "Question | Question banks | Administration",
    },
  ];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  const bank = await getBank(services.db, params.bankId);
  if (!bank) throw data("That question bank could not be found.", { status: 404 });
  const topics = [
    ...new Set((await listQuestions(services.db, bank.id)).map((q) => q.topic).filter(Boolean)),
  ].sort();
  if (params.questionId === "new") {
    const f = new URL(request.url).searchParams.get("format") ?? "single";
    const format = (FORMATS.find((x) => x.format === f)?.format ?? "single") as Format;
    return {
      bank: { id: bank.id, title: bank.title },
      id: null,
      content: blankQuestion(format),
      status: "draft" as QuestionStatus,
      version: 1,
      versions: 0,
      topics,
      exposure: null,
    };
  }
  const q = await getQuestion(services.db, params.questionId);
  if (!q || q.bankId !== bank.id) throw data("That question could not be found.", { status: 404 });
  const versions = await listVersions(services.db, q.id);
  const [exposure] = await services.db
    .select()
    .from(questionExposure)
    .where(eq(questionExposure.questionId, q.id))
    .limit(1);
  return {
    exposure: exposure ? { shown: exposure.shown, since: exposure.since.toISOString() } : null,
    bank: { id: bank.id, title: bank.title },
    id: q.id,
    content: q.content,
    status: q.status as QuestionStatus,
    version: q.version,
    versions: versions.length,
    topics,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  // Only a body of the right shape is read (app/config/request-shapes.ts); the question is then checked against
  // the question model before anything is saved.
  const input = await jsonInput(request, questionSaveShape, 1024 * 1024);
  if (!input.ok) return { ok: false as const, message: "The question could not be read. Try again." };
  const id = params.questionId === "new" ? null : params.questionId;
  return saveQuestion(services.db, actor, params.bankId, id, {
    content: input.data.content,
    status: input.data.status ?? "draft",
  });
}

const label = "k-label mb-1";
const hint = "k-hint mt-1";
const small =
  "inline-flex h-10 min-w-10 items-center justify-center rounded-lg bg-(--fill) px-2 text-sm text-(--tx) disabled:cursor-not-allowed disabled:opacity-40";
const textarea = input;
const list = (v: string) =>
  v
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);

function move<T>(items: T[], i: number, by: number): T[] {
  const next = [...items];
  const [x] = next.splice(i, 1);
  next.splice(i + by, 0, x as T);
  return next;
}

export default function QuestionEditor({ loaderData }: Route.ComponentProps) {
  const visitors = useVisitorDemo();
  const fetcher = useFetcher<typeof action>();
  const navigate = useNavigate();
  const [q, setQ] = useState<Question>(loaderData.content);
  const [status, setStatus] = useState<QuestionStatus>(loaderData.status);
  const [upload, setUpload] = useState("");
  const set = (patch: Partial<Question>) => setQ((x) => ({ ...x, ...patch }) as Question);
  const problems = questionProblems(q);
  const base = `/admin/courses/banks/${loaderData.bank.id}`;
  const result = fetcher.data;
  useEffect(() => {
    if (result?.ok && !loaderData.id) navigate(`${base}/questions/${result.id}`, { replace: true });
  }, [result, loaderData.id, base, navigate]);

  const save = () =>
    fetcher.submit(JSON.stringify({ content: q, status }), { method: "post", encType: "application/json" });

  const uploadImage = async (file: File | undefined) => {
    if (!file) return;
    setUpload(`Uploading ${file.name}…`);
    const body = new FormData();
    body.set("file", file);
    try {
      const res = await fetch(`${base}/upload`, { method: "POST", body });
      const r = (await res.json()) as { ok: boolean; key?: string; message?: string };
      if (r.ok && r.key) {
        set({ imageKey: r.key });
        setUpload("Image added. Describe it below.");
      } else setUpload(r.message ?? "The image could not be uploaded.");
    } catch {
      setUpload("The upload did not reach the server. Try again.");
    }
  };

  return (
    <DetailPage wide>
      <PhoneHead
        title={questionName(loaderData)}
        sub={questionLine(loaderData, result?.ok ? result.version : loaderData.version)}
      />
      <DetailSummary
        label="About this question"
        mark={
          <span className="k-dp-mk" aria-hidden="true">
            <KIcon name="help" size={20} />
          </span>
        }
        facts={[
          { name: "Bank", value: <Link to={base}>{loaderData.bank.title}</Link> },
          { name: "Kind", value: formatLabel(q.format) },
          {
            name: "Version",
            value: loaderData.id ? (result?.ok ? result.version : loaderData.version) : "Not saved yet",
          },
          {
            name: "Status",
            value: status === "ready" ? <Tag tone="ok">Ready to use</Tag> : <Tag>Draft: not used yet</Tag>,
          },
        ]}
      />
      <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <DetailSection id="editor-h" title="Question and answers">
          <div className="k-dp-pad space-y-5 pt-2">
            {q.format !== "gap" && (
              <div>
                <label htmlFor="q-text" className={label}>
                  Question
                </label>
                <textarea
                  id="q-text"
                  className={textarea}
                  value={q.text}
                  maxLength={5000}
                  onChange={(e) => set({ text: e.target.value })}
                />
                <p className={hint}>Use **bold** and *italic* if you need them.</p>
              </div>
            )}
            {q.format === "gap" && (
              <>
                <div>
                  <label htmlFor="q-text" className={label}>
                    Instruction
                  </label>
                  <input
                    id="q-text"
                    className={input}
                    value={q.text}
                    maxLength={5000}
                    onChange={(e) => set({ text: e.target.value })}
                    placeholder="Complete the sentence."
                  />
                </div>
                <div>
                  <label htmlFor="q-sentence" className={label}>
                    Sentence
                  </label>
                  <textarea
                    id="q-sentence"
                    className={textarea}
                    value={q.sentence}
                    maxLength={2000}
                    onChange={(e) => {
                      const sentence = e.target.value;
                      const n = gapCount(sentence);
                      const gaps = [...q.gaps];
                      while (gaps.length < n)
                        gaps.push({ id: newPartId(), accepted: [""], choices: [], caseSensitive: false });
                      set({ sentence, gaps: gaps.slice(0, Math.max(n, 0)) });
                    }}
                  />
                  <p className={hint}>Type {GAP} (three underscores) where each gap goes.</p>
                </div>
                {q.gaps.map((g, i) => (
                  <fieldset key={g.id} className="space-y-3 rounded-2xl border border-(--sep) p-3">
                    <legend className="px-1 text-sm font-semibold">Gap {i + 1}</legend>
                    <div>
                      <label htmlFor={`g-acc-${i}`} className={label}>
                        Right answers
                      </label>
                      <input
                        id={`g-acc-${i}`}
                        className={input}
                        defaultValue={g.accepted.join(" | ")}
                        onChange={(e) =>
                          set({
                            gaps: q.gaps.map((x, j) =>
                              j === i ? { ...x, accepted: list(e.target.value) } : x,
                            ),
                          })
                        }
                      />
                      <p className={hint}>
                        Separate other accepted answers with | (for example: 75 | seventy-five).
                      </p>
                    </div>
                    <div>
                      <label htmlFor={`g-list-${i}`} className={label}>
                        List to pick from (optional)
                      </label>
                      <input
                        id={`g-list-${i}`}
                        className={input}
                        defaultValue={g.choices.join(" | ")}
                        onChange={(e) =>
                          set({
                            gaps: q.gaps.map((x, j) =>
                              j === i ? { ...x, choices: list(e.target.value) } : x,
                            ),
                          })
                        }
                      />
                      <p className={hint}>
                        <Term text={"Leave empty for learners to type the answer."} />
                      </p>
                    </div>
                    <label className="flex min-h-10 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="k-check"
                        checked={g.caseSensitive}
                        onChange={(e) =>
                          set({
                            gaps: q.gaps.map((x, j) =>
                              j === i ? { ...x, caseSensitive: e.target.checked } : x,
                            ),
                          })
                        }
                      />
                      Capital letters must match
                    </label>
                  </fieldset>
                ))}
              </>
            )}

            {(q.format === "single" || q.format === "multiple") && (
              <fieldset className="space-y-3">
                <legend className={label}>Answers</legend>
                <p className={hint}>
                  {q.format === "single" ? "Choose the one right answer." : "Tick every right answer."}
                </p>
                {q.options.map((o, i) => (
                  <div key={o.id} className="space-y-2 rounded-2xl border border-(--sep) p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex min-h-10 items-center gap-2 text-sm">
                        <input
                          type={q.format === "single" ? "radio" : "checkbox"}
                          name="right-answer"
                          className="k-check"
                          checked={o.correct}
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
                        Right<span className="sr-only"> answer {i + 1}</span>
                      </label>
                      <label htmlFor={`o-${i}`} className="shrink-0 text-sm text-(--ink2)">
                        Answer {i + 1}
                      </label>
                      <input
                        id={`o-${i}`}
                        className={`${input} min-w-48 flex-1`}
                        value={o.text}
                        maxLength={1000}
                        placeholder={`Answer ${i + 1}`}
                        onChange={(e) =>
                          set({
                            options: q.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)),
                          })
                        }
                      />
                      <button
                        type="button"
                        className={small}
                        aria-label={`Move answer ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => set({ options: move(q.options, i, -1) })}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className={small}
                        aria-label={`Move answer ${i + 1} down`}
                        disabled={i === q.options.length - 1}
                        onClick={() => set({ options: move(q.options, i, 1) })}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className={small}
                        aria-label={`Remove answer ${i + 1}`}
                        onClick={() => set({ options: q.options.filter((_, j) => j !== i) })}
                      >
                        ✕
                      </button>
                    </div>
                    <label htmlFor={`of-${i}`} className="block text-sm text-(--ink2)">
                      Feedback for answer {i + 1}
                    </label>
                    <input
                      id={`of-${i}`}
                      className={input}
                      value={o.feedback}
                      maxLength={1000}
                      placeholder="Feedback if this is chosen (optional)"
                      onChange={(e) =>
                        set({
                          options: q.options.map((x, j) =>
                            j === i ? { ...x, feedback: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={q.options.length >= (q.format === "single" ? 10 : 12)}
                  onClick={() =>
                    set({
                      options: [...q.options, { id: newPartId(), text: "", correct: false, feedback: "" }],
                    })
                  }
                >
                  Add an answer
                </button>
              </fieldset>
            )}

            {q.format === "truefalse" && (
              <fieldset className="space-y-2">
                <legend className={label}>The statement is</legend>
                {[true, false].map((v) => (
                  <label key={String(v)} className="flex min-h-10 items-center gap-2">
                    <input
                      type="radio"
                      name="tf"
                      className="k-check"
                      checked={q.answer === v}
                      onChange={() => set({ answer: v })}
                    />
                    {v ? "True" : "False"}
                  </label>
                ))}
              </fieldset>
            )}

            {q.format === "matching" && (
              <fieldset className="space-y-3">
                <legend className={label}>Pairs</legend>
                {q.pairs.map((p, i) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`pl-${i}`} className="shrink-0 text-sm text-(--ink2)">
                      Item {i + 1}
                    </label>
                    <input
                      id={`pl-${i}`}
                      className={`${input} min-w-40 flex-1`}
                      value={p.left}
                      placeholder={`Item ${i + 1}`}
                      maxLength={500}
                      onChange={(e) =>
                        set({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)) })
                      }
                    />
                    <span aria-hidden="true">→</span>
                    <label htmlFor={`pr-${i}`} className="shrink-0 text-sm text-(--ink2)">
                      Match {i + 1}
                    </label>
                    <input
                      id={`pr-${i}`}
                      className={`${input} min-w-40 flex-1`}
                      value={p.right}
                      placeholder={`Match ${i + 1}`}
                      maxLength={500}
                      onChange={(e) =>
                        set({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)) })
                      }
                    />
                    <button
                      type="button"
                      className={small}
                      aria-label={`Remove pair ${i + 1}`}
                      onClick={() => set({ pairs: q.pairs.filter((_, j) => j !== i) })}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={q.pairs.length >= 12}
                  onClick={() => set({ pairs: [...q.pairs, { id: newPartId(), left: "", right: "" }] })}
                >
                  Add a pair
                </button>
                <p className={hint}>
                  <Term text={"Learners choose each match from a list, so no dragging is needed."} />
                </p>
              </fieldset>
            )}

            {q.format === "order" && (
              <fieldset className="space-y-3">
                <legend className={label}>Steps, in the right order</legend>
                {q.steps.map((st, i) => (
                  <div key={st.id} className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`st-${i}`} className="shrink-0 text-sm text-(--ink2)">
                      Step {i + 1}
                    </label>
                    <input
                      id={`st-${i}`}
                      className={`${input} min-w-48 flex-1`}
                      value={st.text}
                      maxLength={500}
                      onChange={(e) =>
                        set({ steps: q.steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })
                      }
                    />
                    <button
                      type="button"
                      className={small}
                      aria-label={`Move step ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() => set({ steps: move(q.steps, i, -1) })}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={small}
                      aria-label={`Move step ${i + 1} down`}
                      disabled={i === q.steps.length - 1}
                      onClick={() => set({ steps: move(q.steps, i, 1) })}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={small}
                      aria-label={`Remove step ${i + 1}`}
                      onClick={() => set({ steps: q.steps.filter((_, j) => j !== i) })}
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={q.steps.length >= 12}
                  onClick={() => set({ steps: [...q.steps, { id: newPartId(), text: "" }] })}
                >
                  Add a step
                </button>
                <p className={hint}>
                  <Term text={"Learners see the steps shuffled and move them with buttons."} />
                </p>
              </fieldset>
            )}

            <div>
              <label htmlFor="q-image" className={label}>
                Image (optional)
              </label>
              <input
                id="q-image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="k-file"
                onChange={(e) => void uploadImage(e.target.files?.[0])}
              />
              {upload && (
                <p role="status" className="mt-1 text-sm">
                  {upload}
                </p>
              )}
              {q.imageKey && (
                <div className="mt-2 space-y-2">
                  <img src={fileUrl(q.imageKey)} alt="" className="max-h-40 rounded-xl" />
                  <label htmlFor="q-alt" className={label}>
                    Describe the image for people who cannot see it
                  </label>
                  <input
                    id="q-alt"
                    className={input}
                    value={q.imageAlt}
                    maxLength={300}
                    onChange={(e) => set({ imageAlt: e.target.value })}
                  />
                  <button
                    type="button"
                    className="k-btn k-btn-alt k-btn-sm"
                    onClick={() => set({ imageKey: "", imageAlt: "" })}
                  >
                    Remove the image
                  </button>
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="q-topic" className={label}>
                  Topic
                </label>
                <input
                  id="q-topic"
                  list="topics"
                  className={input}
                  value={q.topic}
                  maxLength={120}
                  onChange={(e) => set({ topic: e.target.value })}
                />
                <datalist id="topics">
                  {loaderData.topics.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <p className={hint}>
                  <Term text={"Checks and exams can draw questions from a topic."} />
                </p>
              </div>
              <div>
                <label htmlFor="q-outcome" className={label}>
                  Learning outcome (optional)
                </label>
                <input
                  id="q-outcome"
                  className={input}
                  value={q.outcome}
                  maxLength={300}
                  onChange={(e) => set({ outcome: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="q-points" className={label}>
                  Points
                </label>
                <input
                  id="q-points"
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  className={input}
                  value={q.points}
                  onChange={(e) => set({ points: Math.max(0.5, Math.min(100, Number(e.target.value) || 1)) })}
                />
              </div>
              {"scoring" in q && (
                <div>
                  <label htmlFor="q-scoring" className={label}>
                    Scoring
                  </label>
                  <select
                    id="q-scoring"
                    className="k-select"
                    value={q.scoring}
                    onChange={(e) => set({ scoring: e.target.value as "all" | "partial" })}
                  >
                    <option value="all">All or nothing</option>
                    <option value="partial">Part marks for each part right</option>
                  </select>
                </div>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="q-fr" className={label}>
                  Feedback if right (optional)
                </label>
                <textarea
                  id="q-fr"
                  className={textarea}
                  value={q.feedbackRight}
                  maxLength={2000}
                  onChange={(e) => set({ feedbackRight: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="q-fw" className={label}>
                  Feedback if wrong (optional)
                </label>
                <textarea
                  id="q-fw"
                  className={textarea}
                  value={q.feedbackWrong}
                  maxLength={2000}
                  onChange={(e) => set({ feedbackWrong: e.target.value })}
                />
              </div>
            </div>
            {(q.format === "single" || q.format === "multiple") && (
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="k-check"
                  checked={q.shuffle}
                  onChange={(e) => set({ shuffle: e.target.checked })}
                />
                <Term text={"Shuffle the answers for each learner"} />
              </label>
            )}

            <div className="flex flex-wrap items-end gap-3 border-t border-(--hair2) pt-4">
              <div>
                <label htmlFor="q-status" className={label}>
                  Status
                </label>
                <select
                  id="q-status"
                  className="k-select w-auto"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as QuestionStatus)}
                >
                  <option value="draft">Draft: not used yet</option>
                  <option value="ready" disabled={problems.length > 0}>
                    Ready to use
                  </option>
                </select>
              </div>
              <button
                type="button"
                className="k-btn k-btn-pri"
                disabled={fetcher.state !== "idle"}
                onClick={save}
                {...demoLock(visitors, base)}
              >
                Save question
              </button>
              <Link to={base} className={`${secondaryButton} no-underline`}>
                Back to the bank
              </Link>
            </div>
            {problems.length > 0 && (
              <div className="k-note k-note-warn">
                <p className="font-semibold">Before it can be ready:</p>
                <ul className="list-disc pl-5">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {result && (
              <p
                role={result.ok ? "status" : "alert"}
                className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
              >
                {result.message}
              </p>
            )}
          </div>
        </DetailSection>
        <aside aria-label="Preview">
          {loaderData.exposure && (
            <DetailSection id="shown-h" title={<Term text={"Shown in exams"} />}>
              <p className="k-dp-p k-dp-ink">
                {loaderData.exposure.shown} time{loaderData.exposure.shown === 1 ? "" : "s"} since{" "}
                {new Date(loaderData.exposure.since).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "Europe/London",
                })}
                . An exam rests questions shown more often than it allows.
              </p>
              <Form
                method="post"
                action={`/admin/courses/banks/${loaderData.bank.id}/questions/${loaderData.id}/bring-back`}
                className="k-dp-acts"
              >
                <button type="submit" className="k-btn k-btn-alt k-btn-sm">
                  Bring back (start the count again)
                </button>
              </Form>
            </DetailSection>
          )}
          <DetailSection id="preview-h" title={<Term text={"As a learner sees it on a phone"} />}>
            <div className="mx-auto mt-1 max-w-[390px] rounded-[2rem] border-8 border-[#2c2c30] bg-(--bg) p-3">
              <QuestionView key={JSON.stringify(q)} q={q} seed="preview" />
            </div>
          </DetailSection>
        </aside>
      </div>
    </DetailPage>
  );
}
