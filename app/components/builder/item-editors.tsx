import { useState } from "react";
import { fileUrl } from "~/components/course-player";
import { type Item, newId, readinessSurvey } from "~/config/course-model";
import { EVIDENCE_DONE_CHOICES, evidenceDoneWhen } from "~/config/done-rule";
import { TitleField, useSetItem } from "./content";
import { useBuilder } from "./context";
import { Field, NumberInput } from "./frame";
import { BIcon } from "./icons";
import { UploadField } from "./uploads";

/**
 * The editors of the kinds of item added with editing in pop-ups (decision 0074; docs/features/course-builder.md,
 * section 20): a scenario, a worked example, slides, audio, an evidence task, a live session and a feedback form.
 * Each is a form in the item's pop-up, saved as it is typed, with Undo reaching back.
 */

type Of<K extends Item["kind"]> = Extract<Item, { kind: K }>;

/** A field of one kind of item, changed in place. */
function useKind<K extends Item["kind"]>(item: Of<K>) {
  const setItem = useSetItem(item.id);
  return (change: (x: Of<K>) => void, key = "") =>
    setItem((x) => {
      if (x.kind === item.kind) change(x as Of<K>);
    }, key);
}

function SmallButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: "plus" | "trash";
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={onClick} disabled={disabled}>
      <BIcon name={icon} size={16} />
      {label}
    </button>
  );
}

export function ScenarioEditor({ item }: { item: Of<"scenario"> }) {
  const { editable } = useBuilder();
  const set = useKind(item);
  return (
    <div className="b-sec" data-scenario-editor="">
      <TitleField item={item} />
      <Field
        id="sc-situation"
        label="The situation"
        hint="Describe a realistic workplace situation with something at stake. Address the learner as “you”."
      >
        <textarea
          id="sc-situation"
          className="k-field b-ta"
          value={item.situation}
          disabled={!editable}
          maxLength={3000}
          onChange={(e) => set((x) => (x.situation = e.target.value), `sc-sit-${item.id}`)}
        />
      </Field>
      {item.steps.map((step, si) => (
        <fieldset key={step.id} className="b-ied" disabled={!editable} data-decision={si + 1}>
          <legend className="b-rh">Decision {si + 1}</legend>
          <Field id={`sc-q-${si}`} label={`Decision ${si + 1}: the question`}>
            <textarea
              id={`sc-q-${si}`}
              className="k-field b-ta"
              rows={2}
              value={step.prompt}
              maxLength={1000}
              onChange={(e) =>
                set((x) => {
                  const s = x.steps[si];
                  if (s) s.prompt = e.target.value;
                }, `sc-q-${step.id}`)
              }
            />
          </Field>
          {step.choices.map((c, ci) => (
            <div key={c.id} className="b-iedrow" data-choice={ci + 1}>
              <Field id={`sc-c-${si}-${ci}`} label={`Choice ${ci + 1}`}>
                <input
                  id={`sc-c-${si}-${ci}`}
                  className="k-field"
                  value={c.text}
                  maxLength={500}
                  onChange={(e) =>
                    set((x) => {
                      const ch = x.steps[si]?.choices[ci];
                      if (ch) ch.text = e.target.value;
                    }, `sc-c-${c.id}`)
                  }
                />
              </Field>
              <Field
                id={`sc-r-${si}-${ci}`}
                label={`What happens after choice ${ci + 1}`}
                hint="Describe what happens, then explain why."
              >
                <textarea
                  id={`sc-r-${si}-${ci}`}
                  className="k-field b-ta"
                  rows={2}
                  value={c.result}
                  maxLength={1000}
                  onChange={(e) =>
                    set((x) => {
                      const ch = x.steps[si]?.choices[ci];
                      if (ch) ch.result = e.target.value;
                    }, `sc-r-${c.id}`)
                  }
                />
              </Field>
              <Field
                id={`sc-n-${si}-${ci}`}
                label={`After choice ${ci + 1}, go to`}
                hint="Select another decision or an ending."
              >
                <select
                  id={`sc-n-${si}-${ci}`}
                  className="k-field"
                  value={c.next ?? ""}
                  onChange={(e) =>
                    set((x) => {
                      const ch = x.steps[si]?.choices[ci];
                      if (ch) ch.next = e.target.value;
                    })
                  }
                >
                  <option value="">
                    {si + 1 < item.steps.length ? `The next decision (${si + 2})` : "The end"}
                  </option>
                  {item.steps.map((st, n) =>
                    n === si ? null : (
                      <option key={st.id} value={st.id}>
                        Decision {n + 1}
                        {st.prompt.trim() ? `: ${st.prompt.trim().slice(0, 40)}` : ""}
                      </option>
                    ),
                  )}
                  {(item.endings ?? []).map((en, n) => (
                    <option key={en.id} value={en.id}>
                      Ending {n + 1} ({en.good ? "good" : "not good"})
                      {en.title.trim() ? `: ${en.title.trim().slice(0, 40)}` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="b-iedacts">
                <label className="b-lopt">
                  <input
                    type="radio"
                    className="k-check"
                    name={`sc-best-${step.id}`}
                    // Named in one piece, its visible words first: a hidden part after them was read with a stray
                    // space ("The best choice : choice 1").
                    aria-label={`The best choice: choice ${ci + 1} of decision ${si + 1}`}
                    checked={c.best}
                    onChange={() =>
                      set((x) => {
                        for (const ch of x.steps[si]?.choices ?? []) ch.best = ch.id === c.id;
                      })
                    }
                  />
                  <span>The best choice</span>
                </label>
                <SmallButton
                  label={`Remove choice ${ci + 1}`}
                  icon="trash"
                  disabled={step.choices.length <= 2}
                  onClick={() => set((x) => x.steps[si]?.choices.splice(ci, 1))}
                />
              </div>
            </div>
          ))}
          <div className="b-send">
            <SmallButton
              label="Add a choice"
              icon="plus"
              disabled={step.choices.length >= 4}
              onClick={() =>
                set((x) => x.steps[si]?.choices.push({ id: newId(), text: "", best: false, result: "" }))
              }
            />
            <SmallButton
              label={`Remove decision ${si + 1}`}
              icon="trash"
              disabled={item.steps.length <= 1}
              onClick={() => set((x) => x.steps.splice(si, 1))}
            />
          </div>
        </fieldset>
      ))}
      {editable && item.steps.length < 12 && (
        <div className="b-send">
          <SmallButton
            label="Add a decision"
            icon="plus"
            onClick={() =>
              set((x) =>
                x.steps.push({
                  id: newId(),
                  prompt: "",
                  choices: [0, 1, 2].map((n) => ({ id: newId(), text: "", best: n === 0, result: "" })),
                }),
              )
            }
          />
        </div>
      )}
      <p className="b-hint">
        Recommended: 2 to 4 decisions per path, each with 3 choices (1 best, 2 common mistakes). To branch,
        link a choice to another decision or to an ending.
      </p>
      <fieldset className="b-ied" disabled={!editable} data-endings="">
        <legend className="b-rh">Endings (optional)</legend>
        <p className="b-hint">
          Each path finishes at an ending. A good ending completes the scenario. Any other ending lets the
          learner try again.
        </p>
        {(item.endings ?? []).map((en, n) => (
          <div key={en.id} className="b-iedrow" data-ending={n + 1}>
            <Field id={`sc-et-${n}`} label={`Ending ${n + 1}: its title`}>
              <input
                id={`sc-et-${n}`}
                className="k-field"
                value={en.title}
                maxLength={120}
                onChange={(e) =>
                  set((x) => {
                    const it = x.endings?.[n];
                    if (it) it.title = e.target.value;
                  }, `sc-et-${en.id}`)
                }
              />
            </Field>
            <Field id={`sc-ex-${n}`} label={`Ending ${n + 1}: what happened`}>
              <textarea
                id={`sc-ex-${n}`}
                className="k-field b-ta"
                rows={2}
                value={en.text}
                maxLength={1000}
                onChange={(e) =>
                  set((x) => {
                    const it = x.endings?.[n];
                    if (it) it.text = e.target.value;
                  }, `sc-ex-${en.id}`)
                }
              />
            </Field>
            <div className="b-iedacts">
              <label className="b-lopt">
                <input
                  type="checkbox"
                  className="k-check"
                  checked={en.good}
                  onChange={(e) =>
                    set((x) => {
                      const it = x.endings?.[n];
                      if (it) it.good = e.target.checked;
                    })
                  }
                />
                <span>Ending {n + 1} is a good ending</span>
              </label>
              <SmallButton
                label={`Remove ending ${n + 1}`}
                icon="trash"
                onClick={() =>
                  set((x) => {
                    const gone = x.endings?.[n]?.id;
                    x.endings?.splice(n, 1);
                    // Choices that led to it go back to the next decision in order.
                    for (const st of x.steps) for (const ch of st.choices) if (ch.next === gone) ch.next = "";
                  })
                }
              />
            </div>
          </div>
        ))}
        {(item.endings?.length ?? 0) < 6 && (
          <div className="b-send">
            <SmallButton
              label="Add an ending"
              icon="plus"
              onClick={() =>
                set((x) => {
                  x.endings = [
                    ...(x.endings ?? []),
                    { id: newId(), title: "", text: "", good: (x.endings ?? []).length === 0 },
                  ];
                })
              }
            />
          </div>
        )}
      </fieldset>
      <Field
        id="sc-end"
        label="At the end (optional)"
        hint="Shown after the last decision. Used only when the scenario has no endings."
      >
        <textarea
          id="sc-end"
          className="k-field b-ta"
          rows={2}
          value={item.end}
          disabled={!editable}
          maxLength={1000}
          onChange={(e) => set((x) => (x.end = e.target.value), `sc-end-${item.id}`)}
        />
      </Field>
    </div>
  );
}

export function WorkedExampleEditor({ item }: { item: Of<"example"> }) {
  const { editable } = useBuilder();
  const set = useKind(item);
  return (
    <div className="b-sec" data-worked-example-editor="">
      <TitleField item={item} />
      <Field id="we-task" label="The task" hint="The task the example works through, for example a real job.">
        <textarea
          id="we-task"
          className="k-field b-ta"
          rows={2}
          value={item.intro}
          disabled={!editable}
          maxLength={2000}
          onChange={(e) => set((x) => (x.intro = e.target.value), `we-task-${item.id}`)}
        />
      </Field>
      {item.steps.map((s, i) => (
        <fieldset key={s.id} className="b-ied" disabled={!editable} data-step={i + 1}>
          <legend className="b-rh">Step {i + 1}</legend>
          <Field id={`we-s-${i}`} label={`Step ${i + 1}`}>
            <input
              id={`we-s-${i}`}
              className="k-field"
              value={s.text}
              maxLength={1000}
              onChange={(e) =>
                set((x) => {
                  const st = x.steps[i];
                  if (st) st.text = e.target.value;
                }, `we-s-${s.id}`)
              }
            />
          </Field>
          <Field id={`we-w-${i}`} label={`Why step ${i + 1}`}>
            <input
              id={`we-w-${i}`}
              className="k-field"
              value={s.why}
              maxLength={1000}
              onChange={(e) =>
                set((x) => {
                  const st = x.steps[i];
                  if (st) st.why = e.target.value;
                }, `we-w-${s.id}`)
              }
            />
          </Field>
          <div className="b-send">
            <SmallButton
              label={`Remove step ${i + 1}`}
              icon="trash"
              disabled={item.steps.length <= 1}
              onClick={() =>
                set((x) => {
                  x.steps.splice(i, 1);
                  x.tryLast = Math.min(x.tryLast, x.steps.length);
                })
              }
            />
          </div>
        </fieldset>
      ))}
      {editable && item.steps.length < 20 && (
        <div className="b-send">
          <SmallButton
            label="Add a step"
            icon="plus"
            onClick={() => set((x) => x.steps.push({ id: newId(), text: "", why: "" }))}
          />
        </div>
      )}
      <Field
        id="we-try"
        label="Hidden steps"
        hint="Hides the last steps so learners try them first. Enter 0 to show all steps."
      >
        <NumberInput
          key={`${item.id}-we-try`}
          id="we-try"
          value={item.tryLast}
          rule={{ min: 0, max: item.steps.length }}
          disabled={!editable}
          onValue={(v) => set((x) => (x.tryLast = v ?? 0))}
        />
      </Field>
    </div>
  );
}

export function SlidesEditor({ item }: { item: Of<"slides"> }) {
  const { editable, courseId } = useBuilder();
  const set = useKind(item);
  return (
    <div className="b-sec" data-slides-editor="">
      <TitleField item={item} />
      <UploadField
        id="sl-file"
        text="Slides (the deck saved as a PDF, up to 20 MB)"
        kind="document"
        courseId={courseId}
        editable={editable}
        current={item.fileName}
        onUploaded={(k, n) =>
          set((x) => {
            x.fileKey = k;
            x.fileName = n;
          })
        }
      />
      <Field id="sl-notes" label="Notes" hint="Speaker notes. Shown to learners below the slides.">
        <textarea
          id="sl-notes"
          className="k-field b-ta"
          rows={5}
          value={item.notes}
          disabled={!editable}
          maxLength={50_000}
          onChange={(e) => set((x) => (x.notes = e.target.value), `sl-notes-${item.id}`)}
        />
      </Field>
      {item.fileKey && (
        <iframe title={`Preview of ${item.title}`} src={fileUrl(item.fileKey)} className="b-docframe" />
      )}
    </div>
  );
}

export function AudioEditor({ item }: { item: Of<"audio"> }) {
  const { editable, courseId } = useBuilder();
  const set = useKind(item);
  return (
    <div className="b-sec" data-audio-editor="">
      <TitleField item={item} />
      <UploadField
        id="au-file"
        text="Recording (MP3 or M4A, up to 30 MB)"
        kind="audio"
        courseId={courseId}
        editable={editable}
        current={item.fileName}
        onUploaded={(k, n) =>
          set((x) => {
            x.fileKey = k;
            x.fileName = n;
          })
        }
      />
      {item.fileKey && (
        // biome-ignore lint/a11y/useMediaCaption: the transcript beside it carries the words.
        <audio controls preload="metadata" src={fileUrl(item.fileKey)} className="b-audio" />
      )}
      <Field id="au-text" label="Transcript" hint="The full text of the recording. Required before review.">
        <textarea
          id="au-text"
          className="k-field b-ta"
          rows={5}
          value={item.transcript}
          disabled={!editable}
          maxLength={50_000}
          onChange={(e) => set((x) => (x.transcript = e.target.value), `au-text-${item.id}`)}
        />
      </Field>
    </div>
  );
}

export function EvidenceEditor({ item }: { item: Of<"evidence"> }) {
  const { editable } = useBuilder();
  const set = useKind(item);
  return (
    <div className="b-sec" data-evidence-editor="">
      <TitleField item={item} />
      <Field
        id="ev-task"
        label="What learners do and show"
        hint="For example, a photo of the learner's set-up with a short explanation."
      >
        <textarea
          id="ev-task"
          className="k-field b-ta"
          rows={3}
          value={item.task}
          disabled={!editable}
          maxLength={3000}
          onChange={(e) => set((x) => (x.task = e.target.value), `ev-task-${item.id}`)}
        />
      </Field>
      <Field id="ev-crit" label="What it is judged against" hint="One per line.">
        <textarea
          id="ev-crit"
          className="k-field b-ta"
          rows={3}
          value={item.criteria.join("\n")}
          disabled={!editable}
          onChange={(e) =>
            set(
              (x) =>
                (x.criteria = e.target.value
                  .split("\n")
                  .map((l) => l.slice(0, 300))
                  .slice(0, 12)),
              `ev-crit-${item.id}`,
            )
          }
        />
      </Field>
      <Field
        id="ev-hand"
        label="Who marks it (optional)"
        hint="Shown to learners. For example, a named assessor or “Your trainer”."
      >
        <input
          id="ev-hand"
          className="k-field"
          value={item.handIn}
          disabled={!editable}
          maxLength={500}
          onChange={(e) => set((x) => (x.handIn = e.target.value), `ev-hand-${item.id}`)}
        />
      </Field>
      {/* When the task counts as done (decision 0081): the one rule every learner's screen reads. */}
      <fieldset className="b-f" data-evidence-done-when="" aria-describedby="ev-done-hint">
        <legend className="b-l">Counts as done when</legend>
        {EVIDENCE_DONE_CHOICES.map((c) => (
          <label key={c.value} className="b-lopt">
            <input
              type="radio"
              className="k-check"
              name={`ev-done-${item.id}`}
              value={c.value}
              checked={evidenceDoneWhen(item) === c.value}
              disabled={!editable}
              onChange={() => set((x) => (x.doneWhen = c.value))}
            />
            <span>
              <b>{c.label}</b> <span className="b-hint">{c.hint}</span>
            </span>
          </label>
        ))}
        <p className="b-hint" id="ev-done-hint">
          Use “Staff accept it” when evidence must be checked before the certificate is issued. Use “The
          learner hands it in” for a reflection or a record.
        </p>
      </fieldset>
      <p className="b-hint">
        Learners upload photos, PDFs or documents with a short note. Assess submissions in Courses &gt;
        Evidence to mark.
      </p>
    </div>
  );
}

export function LiveEditor({ item }: { item: Of<"live"> }) {
  const { editable } = useBuilder();
  const set = useKind(item);
  const [link, setLink] = useState(item.joinLink);
  const goodLink = (v: string) => v === "" || /^https:\/\/[^\s"<>]{1,500}$/.test(v);
  const badLink = !goodLink(link.trim());
  return (
    <div className="b-sec" data-live-editor="">
      <TitleField item={item} />
      <div className="b-row2">
        <Field id="lv-at" label="Starts">
          <input
            id="lv-at"
            type="datetime-local"
            className="k-field"
            value={item.startsAt}
            disabled={!editable}
            onChange={(e) => set((x) => (x.startsAt = e.target.value.slice(0, 16)))}
          />
        </Field>
        <Field id="lv-min" label="Length (minutes)">
          <NumberInput
            key={`${item.id}-lv-min`}
            id="lv-min"
            value={item.minutes ?? null}
            rule={{ min: 5, max: 600, empty: "for not set" }}
            disabled={!editable}
            onValue={(v) => set((x) => (x.minutes = v))}
          />
        </Field>
      </div>
      <Field
        id="lv-place"
        label="Where (optional)"
        hint="Room and building. Leave blank for an online session."
      >
        <input
          id="lv-place"
          className="k-field"
          value={item.place}
          disabled={!editable}
          maxLength={300}
          onChange={(e) => set((x) => (x.place = e.target.value), `lv-place-${item.id}`)}
        />
      </Field>
      <Field id="lv-link" label="Link to join online (optional)" hint="Must start with https://">
        <input
          id="lv-link"
          type="url"
          className="k-field"
          value={link}
          disabled={!editable}
          maxLength={500}
          aria-invalid={badLink}
          aria-describedby={badLink ? "lv-link-bad" : undefined}
          onChange={(e) => {
            setLink(e.target.value);
            // Only an https address is saved: anything else stays on screen with its message until put right.
            const v = e.target.value.trim();
            if (goodLink(v)) set((x) => (x.joinLink = v), `lv-link-${item.id}`);
          }}
        />
      </Field>
      {badLink && (
        <p className="b-fbad" id="lv-link-bad">
          The link must start with https://.
        </p>
      )}
      <Field id="lv-cap" label="Places (optional)" hint="Leave blank for no limit.">
        <NumberInput
          key={`${item.id}-lv-cap`}
          id="lv-cap"
          value={item.capacity ?? null}
          rule={{ min: 1, max: 10_000, empty: "for no limit" }}
          disabled={!editable}
          onValue={(v) => set((x) => (x.capacity = v))}
        />
      </Field>
      <Field id="lv-details" label="What to bring or prepare (optional)">
        <textarea
          id="lv-details"
          className="k-field b-ta"
          rows={3}
          value={item.details}
          disabled={!editable}
          maxLength={2000}
          onChange={(e) => set((x) => (x.details = e.target.value), `lv-details-${item.id}`)}
        />
      </Field>
      <p className="b-hint">
        The session is complete for a learner when they are marked as attended, in Courses &gt; Live sessions.
        Times are UK time.
      </p>
    </div>
  );
}

export function FormEditor({ item }: { item: Of<"form"> }) {
  const b = useBuilder();
  const { editable } = b;
  const set = useKind(item);
  const answers = (
    b.data.forms as Record<
      string,
      { sent: number; counts: Record<string, Record<string, number>>; comments: string[] }
    >
  )[item.id];
  return (
    <div className="b-sec" data-form-editor="">
      <TitleField item={item} />
      {editable && (
        <div className="b-send">
          <button
            type="button"
            className="k-btn k-btn-alt"
            id="use-readiness"
            onClick={() => {
              set((x) => Object.assign(x, readinessSurvey()));
              b.setNotice("The readiness survey's questions are in. Undo takes them back.");
            }}
          >
            Use the readiness survey
          </button>
          <span className="b-hint">
            Adds four questions on understanding, readiness, intent and support. Answers are worded options,
            not scores.
          </span>
        </div>
      )}
      <Field id="fm-intro" label="Introduction (optional)">
        <input
          id="fm-intro"
          className="k-field"
          value={item.intro}
          disabled={!editable}
          maxLength={1000}
          onChange={(e) => set((x) => (x.intro = e.target.value), `fm-intro-${item.id}`)}
        />
      </Field>
      {item.questions.map((q, qi) => (
        <fieldset key={q.id} className="b-ied" disabled={!editable} data-form-question={qi + 1}>
          <legend className="b-rh">Question {qi + 1}</legend>
          <Field id={`fm-q-${qi}`} label={`Question ${qi + 1}`}>
            <input
              id={`fm-q-${qi}`}
              className="k-field"
              value={q.text}
              maxLength={300}
              onChange={(e) =>
                set((x) => {
                  const it = x.questions[qi];
                  if (it) it.text = e.target.value;
                }, `fm-q-${q.id}`)
              }
            />
          </Field>
          <Field
            id={`fm-a-${qi}`}
            label={`Answers to question ${qi + 1}`}
            hint="One answer per line, 2 to 6 answers. Example: “Ready with some help”."
          >
            <textarea
              id={`fm-a-${qi}`}
              className="k-field b-ta"
              rows={3}
              value={q.choices.join("\n")}
              onChange={(e) =>
                set((x) => {
                  const it = x.questions[qi];
                  if (it)
                    it.choices = e.target.value
                      .split("\n")
                      .map((l) => l.slice(0, 120))
                      .slice(0, 6);
                }, `fm-a-${q.id}`)
              }
            />
          </Field>
          <div className="b-send">
            <SmallButton
              label={`Remove question ${qi + 1}`}
              icon="trash"
              onClick={() => set((x) => x.questions.splice(qi, 1))}
            />
          </div>
        </fieldset>
      ))}
      {editable && item.questions.length < 8 && (
        <div className="b-send">
          <SmallButton
            label="Add a question"
            icon="plus"
            onClick={() => set((x) => x.questions.push({ id: newId(), text: "", choices: ["", ""] }))}
          />
        </div>
      )}
      <label className="b-lopt">
        <input
          type="checkbox"
          className="k-check"
          checked={item.comment}
          disabled={!editable}
          onChange={(e) => set((x) => (x.comment = e.target.checked))}
        />
        <span>
          <b>Learners can add a comment</b>
          <small>Comments are read as feedback, not scored.</small>
        </span>
      </label>
      <section className="b-ied" aria-labelledby="fm-answers-h" data-form-answers="">
        <h3 className="b-rh" id="fm-answers-h">
          Answers so far
        </h3>
        {!answers || answers.sent === 0 ? (
          <p className="b-hint">
            No answers yet. Totals appear here after learners submit the form. Answers are anonymous.
          </p>
        ) : (
          <>
            <p className="b-hint">
              {answers.sent} {answers.sent === 1 ? "learner has" : "learners have"} sent it.
            </p>
            {item.questions.map((q) => (
              <div key={q.id}>
                <b>{q.text}</b>
                <ul className="b-maplist">
                  {q.choices
                    .filter((c) => c.trim())
                    .map((c) => (
                      <li key={c}>
                        {c}: {answers.counts[q.id]?.[c] ?? 0}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
            {answers.comments.length > 0 && (
              <>
                <b>Comments</b>
                <ul className="b-maplist">
                  {answers.comments.slice(0, 20).map((c, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the comments have no ids of their own, and never move.
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
