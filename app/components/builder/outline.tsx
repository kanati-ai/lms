import { useState } from "react";
import { type Item, type Module, placeholderTitle } from "~/config/course-model";
import { itemMinutes, type outcomeCover, outcomesOf } from "~/config/course-stages";
import { findItem, useBuilder } from "./context";
import { Field, Inspector, NumberInput, SetRow } from "./frame";
import { ScormSettings } from "./package";

/**
 * The settings of a module and of an item (docs/features/course-builder.md, "Design"): a module's, beside the
 * Design screen's modules when one is selected; an item's, beside its editor on Content and Test. And which
 * outcomes the items cover, in words, for the panel beside the modules.
 */

type Cover = ReturnType<typeof outcomeCover>;

export function Coverage({ cover, onLink }: { cover: Cover; onLink?: () => void }) {
  if (cover.length === 0)
    return (
      <div className="b-pb">
        <h3 className="b-pt">Outcomes covered</h3>
        <p className="b-note">
          No outcomes yet. Add outcomes in “Edit course home”, then select the outcomes each item covers.
        </p>
      </div>
    );
  const most = Math.max(1, ...cover.map((c) => c.items));
  return (
    <div className="b-pb" data-coverage="">
      <h3 className="b-pt">Outcomes covered</h3>
      {cover.map((c) => {
        const low = c.items === 0 || c.empty === c.items;
        return (
          <div key={c.index} className="b-cov">
            <div>
              <b>
                {c.index + 1} · {c.text}
              </b>
              {c.items === 0 ? (
                // No item says it teaches this outcome yet: what to do about it, rather than a bare "no items".
                onLink ? (
                  <button type="button" className="b-lnk" data-link-outcome={c.index + 1} onClick={onLink}>
                    Link items to this outcome
                  </button>
                ) : (
                  <span>Link items to this outcome</span>
                )
              ) : (
                <span>
                  {`${c.items} ${c.items === 1 ? "item" : "items"}`}
                  {c.empty > 0 ? (c.empty === c.items ? ", empty" : `, ${c.empty} empty`) : ""}
                </span>
              )}
            </div>
            <div className={`b-bar${low ? " low" : ""}`} aria-hidden="true">
              <i style={{ width: `${c.items === 0 ? 8 : Math.max(20, (c.items / most) * 80)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PartInspector({
  index,
  part,
  onRemove,
}: {
  index: number;
  part: Module;
  onRemove: () => void;
}) {
  const { update, editable, setNotice } = useBuilder();
  // A title that is a number alone ("Module 7"): what was typed and not kept, until the title is changed again.
  const [refused, setRefused] = useState("");
  const numberOnly = part.title.trim() !== "" && placeholderTitle(part.title);
  const set = (patch: Partial<Module>, key = "") =>
    update((d) => {
      const target = d.modules[index];
      if (target) Object.assign(target, patch);
      return d;
    }, key);
  return (
    <Inspector
      title={`Module ${index + 1}`}
      sub={placeholderTitle(part.title) ? "No title of its own yet" : part.title}
    >
      <div className="b-pb">
        <Field
          id="m-title"
          label="Module title (optional)"
          hint={`Leave blank to use “Module ${index + 1}”.`}
        >
          <input
            id="m-title"
            className="k-field"
            value={part.title}
            disabled={!editable}
            maxLength={200}
            aria-describedby={numberOnly || refused ? "m-title-no" : undefined}
            onChange={(e) => {
              setRefused("");
              set({ title: e.target.value }, `m-title-${part.id}`);
            }}
            onBlur={(e) => {
              // A number alone is not a title: it would stay "Module 2" after the module moved.
              if (!e.target.value.trim() || !placeholderTitle(e.target.value)) return;
              set({ title: "" }, `m-title-${part.id}`);
              setRefused(e.target.value.trim());
              setNotice("A number alone cannot be used as a module title.");
            }}
          />
        </Field>
        {/* Said where it is typed (decision 0083): while a number is typed, and once it has not been kept. */}
        <p
          className={numberOnly || refused ? "b-hint b-fbad" : "sr-only"}
          id="m-title-no"
          role="status"
          data-module-title-refused={refused ? "" : undefined}
        >
          {refused
            ? `“${refused}” cannot be used as a title. Enter a title in words, or leave blank to use “Module ${index + 1}”.`
            : numberOnly
              ? `A number alone cannot be used as a title. Leave blank to use “Module ${index + 1}”.`
              : ""}
        </p>
        <Field id="m-intro" label="Introduction (optional)" hint="Shown at the start of the module.">
          <textarea
            id="m-intro"
            className="k-field b-ta"
            value={part.intro}
            disabled={!editable}
            maxLength={2000}
            onChange={(e) => set({ intro: e.target.value }, `m-intro-${part.id}`)}
          />
        </Field>
        <Field
          id="m-cannow"
          label="You can now (optional)"
          hint="Shown when a learner finishes the module. Enter one per line. Leave blank to show the outcomes this module covers."
        >
          <textarea
            id="m-cannow"
            className="k-field b-ta"
            value={(part.canNow ?? []).join("\n")}
            disabled={!editable}
            placeholder="Confirm a customer's details before you close a call"
            onChange={(e) =>
              set(
                {
                  canNow: e.target.value
                    .split("\n")
                    .map((l) => l.slice(0, 300))
                    .slice(0, 10),
                },
                `m-cannow-${part.id}`,
              )
            }
          />
        </Field>
      </div>
      <div className="b-pb">
        <Field id="ms-opens" label="Opens">
          <select
            id="ms-opens"
            className="k-select"
            value={part.opens}
            disabled={!editable}
            onChange={(e) => set({ opens: e.target.value as Module["opens"] })}
          >
            <option value="after-previous">When the previous module is complete</option>
            <option value="straight">Straight away</option>
            <option value="date">On a date</option>
          </select>
        </Field>
        {part.opens === "date" && (
          <Field id="ms-date" label="Opens on">
            <input
              id="ms-date"
              type="date"
              className="k-field"
              value={part.opensOn}
              disabled={!editable}
              onChange={(e) => set({ opensOn: e.target.value })}
            />
          </Field>
        )}
        {editable && (
          <div className="b-send">
            <button type="button" className="k-btn k-btn-alt" onClick={onRemove}>
              Remove this module
            </button>
          </div>
        )}
      </div>
    </Inspector>
  );
}

/** The inspector for one item: used on Outline, and again beside the item's editor on Content and Test. */
export function ItemSettings({ item }: { item: Item }) {
  const { doc, update, editable } = useBuilder();
  const outcomes = outcomesOf(doc);
  const setItem = (change: (x: Item) => void, key = "") =>
    update((d) => {
      const at = findItem(d, item.id);
      if (at) change(at.item);
      return d;
    }, key);
  const worked = itemMinutes({ ...item, minutes: null });
  return (
    <>
      {item.kind === "check" ? (
        <p className="b-note">
          Practice only. Learners get instant feedback and unlimited attempts. A knowledge check does not
          count towards course completion.
        </p>
      ) : (
        <SetRow
          id="is-req"
          label="Required"
          note={
            item.required
              ? "Learners must complete this item to finish the course."
              : "Learners can skip this item."
          }
        >
          <input
            id="is-req"
            type="checkbox"
            className="k-switch"
            checked={item.required}
            disabled={!editable}
            onChange={(e) => setItem((x) => (x.required = e.target.checked))}
          />
        </SetRow>
      )}
      {item.kind === "page" && (
        <SetRow id="is-done" label="Finished when">
          <select
            id="is-done"
            value={item.doneWhen}
            disabled={!editable}
            onChange={(e) =>
              setItem((x) => {
                if (x.kind === "page") x.doneWhen = e.target.value as "end" | "marked";
              })
            }
          >
            <option value="end">They reach the end</option>
            <option value="marked">They mark it as done</option>
          </select>
        </SetRow>
      )}
      {item.kind === "scorm" && <ScormSettings item={item} editable={editable} setItem={setItem} />}
      <SetRow
        id="is-time"
        label="Time (minutes)"
        note={
          item.kind === "page"
            ? typeof item.minutes === "number"
              ? "Entered manually. Clear the box to calculate the time from the word count."
              : worked === null
                ? "Calculated from the word count"
                : "Calculated from the word count"
            : "Estimated time, if known"
        }
      >
        <NumberInput
          key={`${item.id}-is-time`}
          id="is-time"
          className=""
          value={typeof item.minutes === "number" ? item.minutes : null}
          rule={{ min: 0, max: 600, empty: "to work it out" }}
          placeholder={worked === null ? "" : String(worked)}
          disabled={!editable}
          onValue={(v) =>
            setItem((x) => {
              x.minutes = v;
            }, `time-${item.id}`)
          }
        />
      </SetRow>
      {item.kind !== "check" && item.kind !== "exam" && <TeachesTopics item={item} setItem={setItem} />}
      <fieldset className="b-covers" disabled={!editable}>
        <legend>
          <b>Covers</b>
        </legend>
        {outcomes.length === 0 ? (
          <p className="b-hint">Add outcomes in “Edit course home” to select them here.</p>
        ) : (
          outcomes.map((o) => (
            <label key={o.index} className="b-cover">
              <input
                type="checkbox"
                className="k-check"
                checked={item.covers?.includes(o.index) ?? false}
                onChange={(e) =>
                  setItem((x) => {
                    const now = new Set(x.covers ?? []);
                    if (e.target.checked) now.add(o.index);
                    else now.delete(o.index);
                    x.covers = [...now].sort((p, q) => p - q);
                  })
                }
              />
              <span>
                {o.index + 1} · {o.text}
              </span>
            </label>
          ))
        )}
      </fieldset>
    </>
  );
}

/**
 * The question topics an item teaches (docs/features/course-view.md, section 9): how a check's "Go over it" and
 * the exam's result find the page to go back to. The topics are those of the questions in the banks this
 * course's checks and exams use.
 */
function TeachesTopics({ item, setItem }: { item: Item; setItem: (change: (x: Item) => void) => void }) {
  const { doc, data, editable } = useBuilder();
  const banks = (data.banks ?? []) as { id: string; questions: { topic: string }[] }[];
  const used = new Set<string>();
  for (const m of doc.modules)
    for (const it of m.items) {
      if (it.kind === "check" && it.bankId) used.add(it.bankId);
      if (it.kind === "check")
        for (const q of it.questionIds)
          for (const b of banks) if (b.questions.some((x) => (x as { id?: string }).id === q)) used.add(b.id);
      if (it.kind === "exam") for (const row of it.plan) if (row.bankId) used.add(row.bankId);
    }
  const topics = [
    ...new Set(
      banks
        .filter((b) => used.has(b.id))
        .flatMap((b) => b.questions.map((q) => q.topic.trim()))
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const mine = item.topics ?? [];
  for (const t of mine) if (!topics.includes(t)) topics.push(t);
  return (
    <fieldset className="b-covers" disabled={!editable} data-teaches="">
      <legend>
        <b>Topics taught in this lesson</b>
      </legend>
      {topics.length === 0 ? (
        <p className="b-hint">Topics appear here when a check or exam in this course uses a question bank.</p>
      ) : (
        <>
          <p className="b-hint">
            Learners who get a question on one of these topics wrong are sent back to this lesson.
          </p>
          {topics.map((t) => (
            <label key={t} className="b-cover">
              <input
                type="checkbox"
                className="k-check"
                checked={mine.includes(t)}
                onChange={(e) =>
                  setItem((x) => {
                    const now = new Set(x.topics ?? []);
                    if (e.target.checked) now.add(t);
                    else now.delete(t);
                    x.topics = [...now];
                  })
                }
              />
              <span>{t}</span>
            </label>
          ))}
        </>
      )}
    </fieldset>
  );
}
