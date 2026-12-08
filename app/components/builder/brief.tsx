import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { RichText } from "~/components/course-text";
import { HelpHint } from "~/components/help-hint";
import { findEntry } from "~/config/catalogue";
import {
  COURSE_LANGUAGES,
  type Course,
  FADE_RISKS,
  type FadeRisk,
  fadeOf,
  GOAL_ANSWER_WORDS,
  GOAL_ANSWERS,
  type GoalAnswer,
  LEVELS,
  levelName,
  withOutcomeFade,
} from "~/config/course-model";

import { outcomeCover, remapCovers } from "~/config/course-stages";
import {
  outcomeAdvice,
  unseenWords,
  WORDING,
  type WordingField,
  wordingAdvice,
} from "~/config/course-wording";
import { useBuilder } from "./context";
import { Field, NumberInput, Sec } from "./frame";
import { BIcon } from "./icons";

/** Each fade risk in a word or two, as the outcome's menu gives it (decision 0073). */
const FADE_WORDS: Record<FadeRisk, string> = {
  high: "High: rarely used",
  medium: "Medium",
  low: "Low: used every day",
};

/**
 * The course home's fields (docs/features/course-builder.md, "Course home"; decision 0072), in the Design screen's
 * "Edit course home" pop-up: first the goal at work the course serves, then what the course is called, who it is
 * for, what people will be able to do afterwards (each an action someone could see), and its length and level. The
 * course's size is a setting of its own, in the Design screen's Settings.
 */

/** Puts the cursor in an outcome's box. */
const putCursorIn = (i: number) =>
  document.querySelector<HTMLInputElement>(`#brief-outcomes input[aria-label="Outcome ${i + 1}"]`)?.focus();

type Goal = NonNullable<Course["details"]["goal"]>;
const NO_GOAL: Goal = { change: "", actions: [], answer: "", note: "" };

/**
 * Goal at work: the change wanted at work, the actions people must take to bring it about, and whether a course is
 * the answer. A course starts from a change at work, not from a document to turn into pages.
 */
function GoalAtWork() {
  const { doc, update, editable } = useBuilder();
  const goal = doc.details.goal ?? NO_GOAL;
  const set = (patch: Partial<Goal>, key: string) =>
    update(
      (c) => ({ ...c, details: { ...c.details, goal: { ...NO_GOAL, ...c.details.goal, ...patch } } }),
      key,
    );
  return (
    <Sec
      id="brief-goal"
      title="Goal at work"
      lead="The change you want at work and what people must do to achieve it. Visible only to you and reviewers."
    >
      <Field
        id="g-change"
        label="The change wanted at work"
        count={`${goal.change.length} of 500`}
        hint="A measurable result, for example “Fewer customer complaints about late replies”."
      >
        <textarea
          id="g-change"
          className="k-field b-ta"
          rows={2}
          value={goal.change}
          disabled={!editable}
          maxLength={500}
          onChange={(e) => set({ change: e.target.value }, "goal-change")}
        />
      </Field>
      <Field
        id="g-actions"
        label="What people must do on the job"
        hint="One action per line, for example “Confirm the customer's details before you close a call”. The course is built around these actions."
      >
        <textarea
          id="g-actions"
          className="k-field b-ta"
          rows={3}
          value={goal.actions.join("\n")}
          disabled={!editable}
          onChange={(e) =>
            set(
              {
                actions: e.target.value
                  .split("\n")
                  .map((l) => l.slice(0, 200))
                  .slice(0, 12),
              },
              "goal-actions",
            )
          }
        />
      </Field>
      <fieldset className="b-f b-goalq" disabled={!editable}>
        <legend className="b-l">Is a course the answer?</legend>
        <p className="b-hint" id="g-answer-hint">
          A course fixes a knowledge gap. A skill gap needs practice. Problems with equipment, process or
          habits need changes at work.
        </p>
        <div className="b-goalopts">
          {GOAL_ANSWERS.map((a: GoalAnswer) => (
            <label key={a || "none"} className="b-size">
              <input
                type="radio"
                className="k-check"
                name="g-answer"
                value={a}
                checked={goal.answer === a}
                aria-describedby="g-answer-hint"
                onChange={() => set({ answer: a }, "goal-answer")}
              />
              <span>{GOAL_ANSWER_WORDS[a]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="g-note" label="A note on that (optional)" count={`${goal.note.length} of 500`}>
        <textarea
          id="g-note"
          className="k-field b-ta"
          rows={2}
          value={goal.note}
          disabled={!editable}
          maxLength={500}
          placeholder="Example: the team also needs a checklist beside the phones."
          onChange={(e) => set({ note: e.target.value }, "goal-note")}
        />
      </Field>
    </Sec>
  );
}

export function BriefFields({ onLook }: { onLook?: () => void }) {
  const b = useBuilder();
  const { doc, update, editable, data } = b;
  const d = doc.details;
  const set = (patch: Partial<Course["details"]>, key: string) =>
    update((c) => ({ ...c, details: { ...c.details, ...patch } }), key);
  const advice = useMemo(
    () =>
      wordingAdvice({
        title: d.title,
        shortName: d.shortName,
        summary: d.shortDescription,
        outcomes: d.outcomes,
        audience: d.audience,
        category: d.category,
        categoriesExist: data.catalogue.categories.length > 0,
      }),
    [d.title, d.shortName, d.shortDescription, d.outcomes, d.audience, d.category, data.catalogue.categories],
  );
  const adviceFor = (field: WordingField) => advice.filter((a) => a.field === field);
  const cover = useMemo(() => outcomeCover(doc, b.checks, data.banks), [doc, b.checks, data.banks]);
  // An empty outcome box is not an outcome: the section is done with at least one written and none left empty.
  const blankOutcomes = d.outcomes.flatMap((o, i) => (o.trim() ? [] : [i + 1]));
  // The box being written in is not flagged while the cursor is in it.
  const [writing, setWriting] = useState<number | null>(null);
  // A new course's Title starts empty: it is flagged only once someone has been in the box and left it empty.
  const [titleLeft, setTitleLeft] = useState(false);
  const flagged = blankOutcomes.filter((n) => n - 1 !== writing);

  // Outcomes are a list; the items that cover one carry its place, so removing or moving one moves those too.
  // How quickly each outcome fades without practice (decision 0073): high-fade outcomes get follow-ups at 3 and 6
  // months as well. The marks move with their outcomes.
  const setFade = (i: number, to: FadeRisk) =>
    update((c) => {
      c.details.outcomeFade = withOutcomeFade(c.details.outcomeFade, c.details.outcomes.length, {
        set: i,
        to,
      });
      return c;
    });
  const setOutcome = (i: number, text: string) =>
    update((c) => {
      c.details.outcomes[i] = text;
      return c;
    }, `outcome-${i}`);
  // Add an outcome puts the cursor in the new box. With the last box still empty, it goes there instead of adding
  // another, so pressing it again (or Space on it) never piles up empty outcomes.
  const addOutcome = () => {
    const last = d.outcomes.length - 1;
    if (last >= 0 && !d.outcomes[last]?.trim()) {
      putCursorIn(last);
      return;
    }
    // The new box is drawn and has the cursor before this returns, so what is typed straight after goes into it,
    // never onto the button (where a space would press it again).
    flushSync(() =>
      update((c) => {
        c.details.outcomes = [...c.details.outcomes, ""].slice(0, 30);
        return c;
      }),
    );
    putCursorIn(d.outcomes.length);
    b.setNotice("Outcome added.");
  };
  const removeOutcome = (i: number) => {
    update((c) => {
      const next = remapCovers(c, (n) => (n === i ? null : n > i ? n - 1 : n));
      next.details.outcomeFade = withOutcomeFade(c.details.outcomeFade, c.details.outcomes.length, {
        remove: i,
      });
      next.details.outcomes = c.details.outcomes.filter((_, n) => n !== i);
      return next;
    });
    b.setNotice("Outcome removed. Undo brings it back.");
  };
  const moveOutcome = (i: number, by: -1 | 1) => {
    const to = i + by;
    if (to < 0 || to >= d.outcomes.length) return;
    update((c) => {
      const next = remapCovers(c, (n) => (n === i ? to : n === to ? i : n));
      next.details.outcomeFade = withOutcomeFade(c.details.outcomeFade, c.details.outcomes.length, {
        move: i,
        to,
      });
      const list = [...c.details.outcomes];
      [list[i], list[to]] = [list[to] as string, list[i] as string];
      next.details.outcomes = list;
      return next;
    });
    b.setNotice(`Outcome moved to place ${to + 1}.`);
  };

  return (
    <>
      {/* In the order of the learner's course home (decision 0090): what learners see first, then what they
          never see. */}
      {onLook && (
        <Sec
          id="brief-look"
          title="Cover and icon"
          lead="The course's card in the Catalogue, and its icon on every page."
        >
          <div className="b-2 b-lookbtns">
            <button type="button" className="b-upl" onClick={onLook} id="home-cover">
              <BIcon name="picture" size={20} />
              <span>
                <b>Cover picture</b>
                <span>{d.imageKey || d.cover ? "Change it" : "Made from the icon · change"}</span>
              </span>
            </button>
            <button type="button" className="b-upl" onClick={onLook} id="home-icon">
              <BIcon name="part" size={20} />
              <span>
                <b>Icon</b>
                <span>{d.icon ? "Chosen for this course · change" : "Automatic · change"}</span>
              </span>
            </button>
          </div>
        </Sec>
      )}
      <Sec
        id="brief-course"
        title="The course"
        lead="The course title and a one-line summary."
        help={<HelpHint id="builder.brief-course" />}
      >
        <div className="b-2">
          <Field
            id="c-cat"
            label="Category"
            hint={
              <>
                {data.catalogue.categories.length
                  ? "Manage categories on the "
                  : "No categories yet. Add categories on the "}
                <Link to="/admin/categories">Categories and tags page</Link>.
              </>
            }
            advice={adviceFor("category")}
          >
            <select
              id="c-cat"
              className="k-select"
              value={findEntry(data.catalogue.categories, d.category)?.key ?? d.category}
              disabled={!editable}
              onChange={(e) => set({ category: e.target.value }, "cat")}
            >
              <option value="">None</option>
              {d.category && !findEntry(data.catalogue.categories, d.category) && (
                <option value={d.category}>{d.category}</option>
              )}
              {data.catalogue.categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          id="c-title"
          label="Title"
          count={`${d.title.length} of ${WORDING.title}`}
          advice={adviceFor("title")}
          hint={
            // Said when the box is emptied, so the name the course falls back to is never a surprise.
            <span id="c-title-need" role="status">
              {d.title.trim() || !titleLeft
                ? ""
                : "Enter a title. Without one, the course is shown as “Untitled course”."}
            </span>
          }
        >
          <input
            id="c-title"
            className="k-field"
            value={d.title}
            disabled={!editable}
            maxLength={200}
            placeholder="Untitled course"
            aria-invalid={titleLeft && !d.title.trim()}
            aria-describedby={titleLeft && !d.title.trim() ? "c-title-need" : undefined}
            onChange={(e) => set({ title: e.target.value }, "title")}
            onBlur={() => setTitleLeft(true)}
          />
        </Field>
        <Field
          id="c-short"
          label="Summary"
          count={`${d.shortDescription.length} of ${WORDING.summary}`}
          hint="Shown on the course card and the course home."
          advice={adviceFor("summary")}
        >
          <input
            id="c-short"
            className="k-field"
            value={d.shortDescription}
            disabled={!editable}
            maxLength={300}
            onChange={(e) => set({ shortDescription: e.target.value }, "short")}
          />
        </Field>
        <Field
          id="c-shortname"
          label="Short name (optional)"
          count={`${d.shortName.length} of ${WORDING.shortName}`}
          hint="Shown under the course icon on the Learning page."
          advice={adviceFor("shortName")}
        >
          <input
            id="c-shortname"
            className="k-field"
            value={d.shortName}
            disabled={!editable}
            maxLength={40}
            onChange={(e) => set({ shortName: e.target.value }, "shortname")}
          />
        </Field>
      </Sec>

      <Sec
        id="brief-outcomes"
        title="Learning outcomes"
        help={<HelpHint id="builder.outcomes" />}
        lead={`Add ${WORDING.outcomesMin} to ${WORDING.outcomesMax} outcomes. Start each with a verb that describes an observable action. Lessons and test questions are checked against the outcomes.`}
      >
        <Field
          id="c-why"
          label="What this course is for (optional)"
          count={`${(d.why ?? "").length} of 500`}
          hint="One line on why the course is needed. Shown above the outcomes on the course home."
        >
          <textarea
            id="c-why"
            className="k-field b-ta"
            value={d.why ?? ""}
            disabled={!editable}
            maxLength={500}
            placeholder="Falls from height are one of the biggest causes of serious injury at work."
            onChange={(e) => set({ why: e.target.value }, "why")}
          />
        </Field>
        <ol className="b-outs" aria-label="Outcomes">
          {d.outcomes.map((o, i) => {
            const c = cover.find((x) => x.index === i);
            const unseen = i === writing ? null : unseenWords(o);
            // Advice about this outcome's own words sits under it, once the cursor has left it.
            const words = i === writing ? null : outcomeAdvice(o);
            const said = [unseen ? `out-${i}-unseen` : "", words ? `out-${i}-words` : ""].filter(Boolean);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: an outcome has no identity but its place in the list.
              <li key={i} className="b-out">
                <span className="b-n" aria-hidden="true">
                  {i + 1}
                </span>
                <input
                  aria-label={`Outcome ${i + 1}`}
                  value={o}
                  disabled={!editable}
                  maxLength={300}
                  placeholder="Example: “Confirm a customer’s details”"
                  aria-describedby={said.length ? said.join(" ") : undefined}
                  onChange={(e) => setOutcome(i, e.target.value)}
                  onKeyDown={(e) => {
                    // Enter goes on to the next outcome, adding one after the last.
                    if (e.key !== "Enter" || !editable) return;
                    e.preventDefault();
                    if (i < d.outcomes.length - 1) putCursorIn(i + 1);
                    else if (o.trim() && d.outcomes.length < 30) addOutcome();
                  }}
                  onFocus={() => setWriting(i)}
                  onBlur={() => setWriting(null)}
                />
                <span className="b-outctl">
                  {c && (c.items > 0 || c.questions > 0) && (
                    <span className="b-tag" data-outcome-cover="">
                      {c.items} {c.items === 1 ? "item" : "items"} · {c.questions}{" "}
                      {c.questions === 1 ? "question" : "questions"}
                    </span>
                  )}
                  {editable && (
                    <>
                      <button
                        type="button"
                        className="b-dots"
                        aria-label={`Move outcome ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => moveOutcome(i, -1)}
                      >
                        <BIcon name="up" size={16} />
                      </button>
                      <button
                        type="button"
                        className="b-dots"
                        aria-label={`Move outcome ${i + 1} down`}
                        disabled={i === d.outcomes.length - 1}
                        onClick={() => moveOutcome(i, 1)}
                      >
                        <BIcon name="down" size={16} />
                      </button>
                      <button
                        type="button"
                        className="b-dots"
                        aria-label={`Remove outcome ${i + 1}`}
                        onClick={() => removeOutcome(i)}
                      >
                        <BIcon name="trash" size={16} />
                      </button>
                    </>
                  )}
                  <label className="b-fade" data-outcome-fade={i + 1}>
                    <span className="sr-only">Fade risk of outcome {i + 1}</span>
                    <span aria-hidden="true">Fade risk</span>
                    <select
                      className="k-select"
                      value={fadeOf(b.doc, i)}
                      disabled={!editable}
                      onChange={(e) => setFade(i, e.target.value as FadeRisk)}
                    >
                      {FADE_RISKS.map((f) => (
                        <option key={f} value={f}>
                          {FADE_WORDS[f]}
                        </option>
                      ))}
                    </select>
                  </label>
                </span>
                {unseen && (
                  <p className="b-advice b-outwarn" id={`out-${i}-unseen`} data-outcome-unseen="">
                    <strong>Advice:</strong> “{unseen}” cannot be observed. Describe an action that
                    demonstrates it, for example “Choose the right reply to a described complaint”.
                  </p>
                )}
                {words && (
                  <p className="b-advice b-outwarn" id={`out-${i}-words`} data-outcome-words="">
                    <strong>Advice:</strong> {words}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {d.outcomes.length === 0 && (
          <p className="b-hint" style={{ marginTop: 8 }}>
            No outcomes yet.
          </p>
        )}
        {flagged.length > 0 && (
          <p className="b-advice" style={{ marginTop: 8 }}>
            <strong>Advice:</strong>{" "}
            {flagged.length === 1
              ? `Outcome ${flagged[0]} is empty.`
              : `Outcomes ${flagged.slice(0, -1).join(", ")} and ${flagged.at(-1)} are empty.`}{" "}
            Write {flagged.length === 1 ? "it" : "them"} or remove {flagged.length === 1 ? "it" : "them"}.
          </p>
        )}
        {/* Advice about the list as a whole (how many there are); advice about one outcome sits under it. */}
        {adviceFor("outcomes")
          .filter((a) => !/cannot be observed|start with a verb|characters: /.test(a.text))
          .map((a) => (
            <p key={a.text} className="b-advice" style={{ marginTop: 8 }} data-outcomes-advice="">
              <strong>Advice:</strong> {a.text} {a.fix}
            </p>
          ))}
        {editable && d.outcomes.length < 30 && (
          <button
            type="button"
            className="b-addrow"
            id="add-outcome"
            // Pressing it leaves the cursor where it is until the click: leaving an outcome shows its advice,
            // which moved this button from under the pointer, so the click was lost and what was typed next went
            // onto the button (EN8).
            onMouseDown={(e) => e.preventDefault()}
            onClick={addOutcome}
          >
            <BIcon name="plus" size={16} />
            Add an outcome
          </button>
        )}
      </Sec>

      <Sec
        id="brief-who"
        title="Good to know"
        lead="Who the course is for, what they need and its level, as the course home lists them."
      >
        <Field
          id="c-audience"
          label="Audience"
          count={`${d.audience.length} of ${WORDING.audience}`}
          hint="Shown on the course home. Example: “Anyone who works off the ground”."
          advice={adviceFor("audience")}
        >
          <input
            id="c-audience"
            className="k-field"
            value={d.audience}
            disabled={!editable}
            maxLength={WORDING.audience}
            onChange={(e) => set({ audience: e.target.value }, "audience")}
          />
        </Field>
        {/* The roles a learner chooses from when they start (decision 0073; the agreed learner design, "Which
            describes you best?"). None, and the learner is not asked. */}
        <fieldset className="b-f b-roles" data-course-roles="" disabled={!editable}>
          <legend className="b-l">Roles learners choose from (optional)</legend>
          <p className="b-hint">
            Learners choose one role when they start the course. Maximum 6. Leave blank to skip the question.
          </p>
          {(d.audienceOptions ?? []).map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: roles have no id of their own; their place is their key.
            <div key={i} className="b-role">
              <input
                className="k-field"
                aria-label={`Role ${i + 1}`}
                placeholder="I work at height"
                maxLength={60}
                value={r.label}
                onChange={(e) =>
                  set(
                    {
                      // A role always has words (the course model requires them); emptied, it reads New role.
                      audienceOptions: (d.audienceOptions ?? []).map((x, j) =>
                        j === i ? { ...x, label: e.target.value || "New role" } : x,
                      ),
                    },
                    "audienceOptions",
                  )
                }
              />
              <input
                className="k-field"
                aria-label={`Role ${i + 1}: the line under it`}
                placeholder="Ladders, stepladders, scaffolds"
                maxLength={120}
                value={r.hint}
                onChange={(e) =>
                  set(
                    {
                      audienceOptions: (d.audienceOptions ?? []).map((x, j) =>
                        j === i ? { ...x, hint: e.target.value } : x,
                      ),
                    },
                    "audienceOptions",
                  )
                }
              />
              <button
                type="button"
                className="k-btn k-btn-alt k-btn-sm"
                aria-label={`Remove role ${i + 1}`}
                onClick={() =>
                  set(
                    { audienceOptions: (d.audienceOptions ?? []).filter((_, j) => j !== i) },
                    "audienceOptions",
                  )
                }
              >
                Remove
              </button>
            </div>
          ))}
          {(d.audienceOptions ?? []).length < 6 && (
            <button
              type="button"
              className="k-btn k-btn-alt k-btn-sm"
              onClick={(e) => {
                // A role always has words (the course model requires them): it starts as "New role", selected so
                // typing replaces it.
                const n = (d.audienceOptions ?? []).length + 1;
                const within = e.currentTarget.closest("fieldset");
                set(
                  { audienceOptions: [...(d.audienceOptions ?? []), { label: "New role", hint: "" }] },
                  "audienceOptions",
                );
                requestAnimationFrame(() => {
                  const box = within?.querySelector<HTMLInputElement>(`input[aria-label="Role ${n}"]`);
                  box?.focus();
                  box?.select();
                });
              }}
            >
              Add a role
            </button>
          )}
        </fieldset>
        <Field
          id="c-prereq"
          label="What they should already know"
          hint="Shown on the course home under “Good to know”."
        >
          <input
            id="c-prereq"
            className="k-field"
            value={d.prerequisites ?? ""}
            disabled={!editable}
            maxLength={300}
            placeholder="None. This is an introductory course."
            onChange={(e) => set({ prerequisites: e.target.value }, "prereq")}
          />
        </Field>
        <div className="b-2">
          <Field id="c-level" label="Level" hint="Shown on the course home.">
            <select
              id="c-level"
              className="k-select"
              value={d.level}
              disabled={!editable}
              onChange={(e) => set({ level: e.target.value as Course["details"]["level"] }, "level")}
            >
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {levelName(l) || "Not set"}
                </option>
              ))}
            </select>
          </Field>
          <Field id="c-cpd" label="CPD hours" hint="Shown on the course home and the certificate.">
            <NumberInput
              id="c-cpd"
              value={d.cpdHours}
              rule={{ min: 0, max: 1_000, step: 0.5, empty: "for none" }}
              disabled={!editable}
              onValue={(v) => set({ cpdHours: v }, "cpd")}
            />
          </Field>
        </div>
      </Sec>

      <GoalAtWork />

      <Sec
        id="brief-size"
        title="Not shown to learners"
        lead="For planning, reports and the Catalogue's filters."
      >
        <div className="b-2">
          <Field
            id="c-time"
            label="Target length (minutes)"
            hint="Learners see the time worked out from the course's content."
          >
            <NumberInput
              id="c-time"
              value={d.durationMinutes}
              rule={{ min: 1, max: 100_000, empty: "to set none" }}
              disabled={!editable}
              onValue={(v) => set({ durationMinutes: v }, "time")}
            />
          </Field>
          <Field id="c-code" label="Course code (optional)" hint="Must be unique.">
            <input
              id="c-code"
              className="k-field"
              value={d.code}
              disabled={!editable}
              maxLength={40}
              onChange={(e) => set({ code: e.target.value }, "code")}
            />
          </Field>
        </div>
        <fieldset className="b-f" style={{ border: 0, padding: 0, minWidth: 0 }}>
          <legend className="b-l">Tags</legend>
          {data.catalogue.tags.length === 0 ? (
            <p className="b-hint">No tags yet. Add tags on the Categories and tags page.</p>
          ) : (
            <div className="b-tagset">
              {data.catalogue.tags.map((t) => {
                const on = d.tags.some((x) => findEntry(data.catalogue.tags, x)?.key === t.key);
                return (
                  <label key={t.key} className={`b-tagpick${on ? " on" : ""}`}>
                    <input
                      type="checkbox"
                      className="k-check"
                      checked={on}
                      disabled={!editable}
                      onChange={() =>
                        set(
                          {
                            tags: on
                              ? d.tags.filter((x) => findEntry(data.catalogue.tags, x)?.key !== t.key)
                              : [...d.tags, t.key].slice(0, 30),
                          },
                          "tags",
                        )
                      }
                    />
                    {t.name}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>
        <div className="b-2">
          <Field
            id="c-lang"
            label="Language"
            hint="The course's language. Screen readers use it for pronunciation."
          >
            <select
              id="c-lang"
              className="k-select"
              value={d.language ?? ""}
              disabled={!editable}
              onChange={(e) => set({ language: e.target.value }, "lang")}
            >
              {COURSE_LANGUAGES.map((l) => (
                <option key={l.tag} value={l.tag}>
                  {l.name}
                </option>
              ))}
              {d.language && !COURSE_LANGUAGES.some((l) => l.tag === d.language) && (
                <option value={d.language}>{d.language}</option>
              )}
            </select>
          </Field>
        </div>
        <div className="b-f">
          <p className="b-l" id="c-desc-label">
            Full description
          </p>
          <RichText
            label="Full description"
            value={d.description}
            disabled={!editable}
            onChange={(t) => set({ description: t }, "desc")}
          />
          <p className="b-hint">
            Shown to reviewers, and to someone who opens the course before they are enrolled.
          </p>
        </div>
      </Sec>
    </>
  );
}
