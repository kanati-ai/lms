import {
  createContext,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Form, useBlocker, useNavigate, useNavigation } from "react-router";
import { Segmented, Stepper } from "~/components/forms";
import { AskBox } from "~/components/popup";
import { type FramePanel, useFramePanel } from "~/lib/frame";

/**
 * The parts a settings page is built from in the next-gen look (docs/features/next-gen-look.md, "A settings
 * form"): groups of rows, each row a setting with its control on the right; a dot on each row that has changed; a
 * bar at the bottom of the pane counting the changes not saved; and the Changes panel in the frame's right panel,
 * listing each change in words with Put back, then Save.
 *
 * A page describes its settings once (`SettingFields`: each one's name and its value in words), holds what has
 * been changed with `useSettingsDraft`, and draws `SettingsForm` with `SettingGroup`, `SettingRow` and the
 * controls inside it. Its route handle gives the frame the panel with `changesPanel()`. Saving posts the whole
 * form to the page's own action with `intent=apply`, so the page saves through the configuration model as it
 * always has. Before scripts load the form posts with `intent=preview`, and the page shows what will change with
 * `ChangesToCheck`.
 *
 * Every value is held as words (a string): a switch is "on" or "", a number is its digits.
 */

/** One setting: its name on its row, and how its value reads in the list of changes. */
export type SettingField = {
  label: string;
  /** Its name in the list of changes, when the row's own name needs the group's to make sense there. */
  inChanges?: string;
  /** The value in words ("30 days"); left out, the value itself. */
  words?: (value: string) => string;
};
export type SettingFields = Record<string, SettingField>;

/** A switch's value in words. */
export const onOff = (value: string) => (value === "on" ? "On" : "Off");

/** One change waiting to be saved, in words. */
export type SettingChange = { key: string; label: string; before: string; after: string };

export type SettingsDraft = {
  fields: SettingFields;
  /** Every setting as it stands on the page: what is saved, with the changes over it. */
  values: Record<string, string>;
  set: (key: string, value: string) => void;
  changed: (key: string) => boolean;
  changes: SettingChange[];
  putBack: (key: string) => void;
  discard: () => void;
};

/**
 * What has been changed on a settings page and not saved. `saved` is what the site holds; when it changes (a save,
 * an undo) the page starts again from it. `start` is what the form held when it was last sent, for a page drawn
 * again after a refused save before scripts load. `clearOn` clears the changes when it changes: give it the result
 * of a save, so a change the site read as no change at all (the same domains, typed differently) does not linger.
 */
export function useSettingsDraft({
  fields,
  saved,
  start,
  clearOn,
}: {
  fields: SettingFields;
  saved: Record<string, string>;
  start?: Record<string, string>;
  clearOn?: unknown;
}): SettingsDraft {
  const [edits, setEdits] = useState<Record<string, string>>(() => {
    const first: Record<string, string> = {};
    for (const [k, v] of Object.entries(start ?? {})) if (k in saved && saved[k] !== v) first[k] = v;
    return first;
  });
  const savedKey = JSON.stringify(saved);
  const [seen, setSeen] = useState<{ saved: string; clearOn: unknown }>({ saved: savedKey, clearOn });
  if (seen.saved !== savedKey || (clearOn != null && seen.clearOn !== clearOn)) {
    setSeen({ saved: savedKey, clearOn });
    setEdits({});
  }
  const set = useCallback(
    (key: string, value: string) =>
      setEdits((now) => {
        const next = { ...now };
        if (saved[key] === value) delete next[key];
        else next[key] = value;
        return next;
      }),
    [saved],
  );
  const putBack = useCallback(
    (key: string) =>
      setEdits((now) => {
        const next = { ...now };
        delete next[key];
        return next;
      }),
    [],
  );
  const discard = useCallback(() => setEdits({}), []);
  return useMemo(() => {
    const values = { ...saved, ...edits };
    const changes = describeChanges(fields, saved, values);
    return { fields, values, set, changed: (k: string) => k in edits, changes, putBack, discard };
  }, [fields, saved, edits, set, putBack, discard]);
}

/**
 * The changes between two sets of values, in words, in the order the page lists its settings, so the list reads
 * down the page. The browser uses it for the Changes panel; a page's action can use it for the changes to check
 * of a form sent before scripts loaded, so both say the same thing.
 */
export function describeChanges(
  fields: SettingFields,
  before: Record<string, string>,
  after: Record<string, string>,
): SettingChange[] {
  return Object.keys(fields)
    .filter((k) => k in after && (before[k] ?? "") !== (after[k] ?? ""))
    .map((k) => {
      const f = fields[k] as SettingField;
      const words = f.words ?? ((v: string) => v || "Nothing");
      return {
        key: k,
        label: f.inChanges ?? f.label,
        before: words(before[k] ?? ""),
        after: words(after[k] ?? ""),
      };
    });
}

/**
 * The same values again as hidden fields, for the Save of a form that was sent before scripts loaded (inside
 * `ChangesToCheck`). Each value is sent under its own key, so it suits a page whose keys are its form's names.
 */
export function HiddenValues({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

type FormContext = { draft: SettingsDraft; errors: Record<string, string>; formId: string; ready: boolean };
const SettingsContext = createContext<FormContext | null>(null);
const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("A settings row must be inside SettingsForm.");
  return ctx;
};

/** Where the Changes panel is drawn: `changesPanel()` puts it in the frame's right panel. */
const CHANGES_SLOT = "settings-changes";

/**
 * The frame's right panel for a settings page: give it as `frame.panel` in the route handle. The page fills it once
 * its scripts run; drawn on the server it says no changes are waiting, which is true of a page just opened.
 */
export function changesPanel(): FramePanel {
  return {
    label: "Changes",
    content: (
      <div className="st-chg-wrap">
        <div id={CHANGES_SLOT} />
        <p className="st-none">No changes waiting. Change a setting and it is listed here before you save.</p>
      </div>
    ),
  };
}

const plural = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "change" : "changes"}`;

/**
 * The form itself. Its children are the groups and rows. `errors` are the mistakes a refused save found, by
 * setting: each shows on its row, and all of them in the Changes panel. `result` is what the last save, undo
 * or other action said, shown where the bar was, with Undo when `undo` gives the change to undo. `after` is drawn
 * under the form and inside the same column (a group whose button posts a form of its own).
 */
export function SettingsForm({
  draft,
  errors = {},
  result,
  undo,
  after,
  encType,
  children,
}: {
  draft: SettingsDraft;
  errors?: Record<string, string>;
  result?: { ok: boolean; message: ReactNode } | null;
  undo?: { changeId: string } | null;
  after?: ReactNode;
  /** For a form that sends files (a logo, a picture), so they go with it before scripts load too. */
  encType?: "multipart/form-data";
  children: ReactNode;
}) {
  const formId = `st-${useId().replace(/:/g, "")}`;
  const [ready, setReady] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const panel = useFramePanel();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const n = draft.changes.length;

  useEffect(() => {
    setReady(true);
    setSlot(document.getElementById(CHANGES_SLOT));
  }, []);

  // The panel's heading counts the changes, and its button in the top bar carries the count while the panel is
  // folded away. With nothing waiting there is no count.
  const setCount = panel?.setCount;
  useEffect(() => {
    setCount?.(n > 0 ? n : undefined);
    return () => setCount?.(undefined);
  }, [setCount, n]);

  // Leaving with changes not saved asks first: the browser's own question when the tab closes or reloads, and the
  // site's own pop-up when a link inside the site is followed, with Save, Discard changes and Stay (decision 61).
  // Sending the form itself, and where a save leads, never ask.
  const sending = navigation.state !== "idle" && navigation.formMethod !== undefined;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      n > 0 && !sending && currentLocation.pathname !== nextLocation.pathname,
  );
  // Where to go once Save has gone through, when Save was chosen in that pop-up.
  const goOn = useRef<string | null>(null);
  const navigate = useNavigate();
  function stay() {
    if (blocker.state === "blocked") blocker.reset();
  }
  function discardAndLeave() {
    if (blocker.state === "blocked") blocker.proceed();
  }
  function saveAndLeave() {
    if (blocker.state !== "blocked") return;
    const to = blocker.location;
    goOn.current = `${to.pathname}${to.search}${to.hash}`;
    blocker.reset();
    if (save.current) form.current?.requestSubmit(save.current);
  }
  useEffect(() => {
    if (n === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [n]);

  // Once a save has gone through, the panel folds away again and focus goes to what the page says about it, where
  // Undo is the next thing to reach. A refused save leaves the panel open, with focus on what was wrong.
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const saving = useRef(false);
  const refused = Object.keys(errors).length > 0;
  const said = useRef<HTMLDivElement>(null);
  const wrong = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy || !saving.current) return;
    saving.current = false;
    const to = goOn.current;
    goOn.current = null;
    if (refused) {
      wrong.current?.focus();
      return;
    }
    // Saved on the way to another page: go on there.
    if (to) {
      navigate(to);
      return;
    }
    panelRef.current?.hide();
    said.current?.focus();
  }, [busy, refused, navigate]);

  // After an action of the page whose button has gone (a user type deleted), focus goes to what the page says
  // about it, where Undo is the next thing to reach, rather than back to the top of the page.
  const wasBusy = useRef(false);
  const hasResult = Boolean(result);
  useEffect(() => {
    const answered = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!answered || !hasResult) return;
    if (document.activeElement === document.body || document.activeElement === null) said.current?.focus();
  }, [busy, hasResult]);

  /** Puts every change back, folds the panel away and returns focus to the form. */
  function discard() {
    draft.discard();
    panel?.hide();
    form.current?.focus();
  }

  /** Puts one change back and keeps focus in the list: on the change that takes its place, or on the panel. */
  function putBack(key: string, from: HTMLElement) {
    const list = from.closest("ul");
    const at = Array.from(list?.querySelectorAll<HTMLElement>(".st-back") ?? []).indexOf(from);
    draft.putBack(key);
    setTimeout(() => {
      const left = Array.from(slot?.querySelectorAll<HTMLElement>(".st-back") ?? []);
      (left[Math.min(at, left.length - 1)] ?? slot?.closest<HTMLElement>("[tabindex]"))?.focus();
    }, 0);
  }

  /** Shows the list of changes if it is out of sight, with focus on its Save; with the list showing, saves. */
  function review() {
    const phone = window.matchMedia("(max-width: 699px)").matches;
    if (panel && (phone || !panel.showing)) {
      panel.show();
      // The panel cannot take focus until it has opened.
      setTimeout(() => save.current?.focus({ preventScroll: phone }), 120);
      return;
    }
    if (save.current) form.current?.requestSubmit(save.current);
  }

  /**
   * Enter in a field is Review and save, never a save of what has not been looked at. (Left alone, the browser
   * would send the form with the panel's Save, which belongs to the form though it is drawn outside it.)
   */
  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (!ready || e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (n > 0) review();
  }

  /** Only Save sends the form; any other way of sending it leads to the list of changes first. */
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!ready) return;
    if (by?.value === "apply") {
      saving.current = true;
      return;
    }
    e.preventDefault();
    if (n > 0) review();
  }

  // Each mistake a refused save found, with the setting's name where it has one: said once, in the panel.
  const mistakes = Object.entries(errors).map(([k, message]) => {
    const f = draft.fields[k];
    return { key: k, text: f ? `${f.inChanges ?? f.label}: ${message}` : message };
  });
  const whatIsWrong = mistakes.length > 0 && (
    <div role="alert" className="st-bad" ref={wrong} tabIndex={-1}>
      <p>These need changing before the settings can be saved:</p>
      <ul>
        {mistakes.map((m) => (
          <li key={m.key}>{m.text}</li>
        ))}
      </ul>
    </div>
  );

  const ctx = useMemo(() => ({ draft, errors, formId, ready }), [draft, errors, formId, ready]);
  return (
    <SettingsContext.Provider value={ctx}>
      <div className="st-fin" data-settings-form="">
        {/* Before scripts load the Changes panel cannot say what was wrong, so the page does. */}
        {!ready && whatIsWrong}
        <Form
          method="post"
          id={formId}
          ref={form}
          noValidate
          encType={encType}
          onSubmit={onSubmit}
          onKeyDown={onKeyDown}
          tabIndex={-1}
        >
          {children}
          {/* A page whose handle gives the frame no Changes panel can still save: the bar's button sends this. */}
          {ready && !slot && <button ref={save} type="submit" name="intent" value="apply" hidden />}
          {/* Before scripts load: one button, and the next page shows what will change before it is saved. */}
          {!ready && (
            <p className="st-plain">
              <button type="submit" name="intent" value="preview" className="k-btn k-btn-pri">
                Review and save
              </button>
            </p>
          )}
        </Form>
        {after}
        {ready && n > 0 ? (
          <div className="st-bar" data-save-bar="">
            <p className="st-bar-n" role="status">
              {plural(n)} not saved
            </p>
            <button type="button" className="k-btn k-btn-alt st-bar-b" onClick={discard} disabled={busy}>
              Discard
            </button>
            <button type="button" className="k-btn k-btn-pri st-bar-b" onClick={review} disabled={busy}>
              Review and save
            </button>
          </div>
        ) : result ? (
          <div className="st-bar" data-save-result="" ref={said} tabIndex={-1}>
            <p className="st-bar-n" role={result.ok ? "status" : "alert"}>
              {result.message}
            </p>
            {undo && (
              <Form method="post">
                <input type="hidden" name="intent" value="undo" />
                <input type="hidden" name="changeId" value={undo.changeId} />
                <button type="submit" className="k-btn k-btn-alt st-bar-b" disabled={busy}>
                  Undo
                </button>
              </Form>
            )}
          </div>
        ) : null}
      </div>
      <AskBox
        open={blocker.state === "blocked"}
        title="Leave without saving?"
        intro={`${plural(n)} not saved. Save before you go, or discard ${n === 1 ? "it" : "them"} and leave.`}
        onStay={stay}
      >
        <div className="k-dlg-f" data-leave-ask="">
          <button type="button" className="k-btn k-btn-alt" onClick={stay}>
            Stay
          </button>
          <button type="button" className="k-btn k-btn-alt st-risky" onClick={discardAndLeave}>
            Discard changes
          </button>
          <button type="button" className="k-btn k-btn-pri" onClick={saveAndLeave}>
            Save
          </button>
        </div>
      </AskBox>
      {slot &&
        createPortal(
          <div className="st-chgs" data-changes="" hidden={n === 0 && mistakes.length === 0}>
            {whatIsWrong}
            {n > 0 && (
              <>
                <ul className="st-chg-list" aria-label="Changes not saved">
                  {draft.changes.map((c) => (
                    <li key={c.key} className="st-chg">
                      <p className="st-chg-t">
                        <b>
                          {c.label}
                          <span className="sr-only">: </span>
                        </b>
                        <span className="st-chg-v">
                          <s>{c.before}</s> becomes {c.after}
                        </span>
                      </p>
                      <button
                        type="button"
                        className="st-back"
                        aria-label={`Put back: ${c.label}`}
                        onClick={(e) => putBack(c.key, e.currentTarget)}
                      >
                        Put back
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="st-note">
                  Nothing changes for anyone until you save. Every save is kept in the change history and can
                  be undone.
                </p>
                <div className="st-acts">
                  <button
                    type="submit"
                    ref={save}
                    form={formId}
                    name="intent"
                    value="apply"
                    className="k-btn k-btn-pri"
                    disabled={busy}
                  >
                    Save {plural(n)}
                  </button>
                </div>
              </>
            )}
          </div>,
          slot,
        )}
    </SettingsContext.Provider>
  );
}

/** A group of settings: a quiet tile with a small heading, and a help hint beside the heading when given. */
export function SettingGroup({
  title,
  hint,
  id: given,
  children,
}: {
  title?: string;
  /** A help hint for the group (`<HelpHint>`), beside its heading. */
  hint?: ReactNode;
  /** A lasting id for the group's heading, for something that points at it (a step of a visitor tour). */
  id?: string;
  children: ReactNode;
}) {
  const made = `st-g-${useId().replace(/:/g, "")}`;
  const id = given ?? made;
  return (
    <section className="st-grp" aria-labelledby={title ? id : undefined}>
      {title && (
        <div className="st-gh">
          <h2 id={id}>{title}</h2>
          {hint}
        </div>
      )}
      {children}
    </section>
  );
}

/** Words inside a group that are not a setting: a line under its heading, or more behind a disclosure. */
export function SettingNote({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div id={id} className="st-gnote">
      {children}
    </div>
  );
}

type RowContext = {
  /** The setting the row holds, when it holds one. */
  field: string | null;
  label: string;
  controlId: string;
  labelId: string;
  /** What describes the control: the help, the dot's words when changed, the mistake. */
  describedBy: string | undefined;
  invalid: boolean;
};
const RowCtx = createContext<RowContext | null>(null);
const useRow = () => {
  const row = useContext(RowCtx);
  const settings = useSettings();
  if (!row?.field) throw new Error("A setting's control must be inside a SettingRow with a field.");
  return { ...row, field: row.field, ...settings };
};

/**
 * One setting: what it is on the left with one line of help under it, its control on the right. With `field` the
 * row's name comes from the page's settings, the row carries a dot once the setting has changed (with words for
 * screen readers), and a mistake found on saving shows under it. Without `field` it is a row for something else
 * (a button), named by `label`. `group` is for a control that is several (the segmented choice): the name is then
 * plain words that name the group.
 */
export function SettingRow({
  field,
  label,
  help,
  group = false,
  wide = false,
  children,
}: {
  field?: string;
  label?: string;
  help?: ReactNode;
  group?: boolean;
  /** The control takes the row's whole width under the words: several lines of text, a preview, a list. */
  wide?: boolean;
  children: ReactNode;
}) {
  const settings = useContext(SettingsContext);
  const uid = useId().replace(/:/g, "");
  const def = field ? settings?.draft.fields[field] : undefined;
  const name = label ?? def?.label ?? "";
  const controlId = `st-${uid}`;
  const changed = field ? (settings?.draft.changed(field) ?? false) : false;
  const error = field ? settings?.errors[field] : undefined;
  const ids = {
    label: `${controlId}-label`,
    help: `${controlId}-help`,
    dot: `${controlId}-changed`,
    error: `${controlId}-error`,
  };
  const row: RowContext = {
    field: field ?? null,
    label: name,
    controlId,
    labelId: ids.label,
    describedBy:
      [help ? ids.help : "", changed ? ids.dot : "", error ? ids.error : ""].filter(Boolean).join(" ") ||
      undefined,
    invalid: Boolean(error),
  };
  return (
    <RowCtx.Provider value={row}>
      <div
        className={wide ? "st-row st-row-wide" : "st-row"}
        data-setting={field}
        data-changed={changed ? "" : undefined}
      >
        <div className="st-lb">
          <span className="st-name">
            {field && !group ? (
              <label id={ids.label} htmlFor={controlId}>
                {name}
              </label>
            ) : (
              <span id={ids.label}>{name}</span>
            )}
            {changed && (
              <span id={ids.dot} className="st-dot">
                <span className="sr-only">Changed, not saved</span>
              </span>
            )}
          </span>
          {help && (
            <span id={ids.help} className="st-help">
              {help}
            </span>
          )}
        </div>
        <div className="st-ctl">{children}</div>
        {error && (
          <p id={ids.error} className="k-err st-err">
            {error}
          </p>
        )}
      </div>
    </RowCtx.Provider>
  );
}

/**
 * Rows that depend on the row above them, indented beneath it and shown only while `show` is true. Hidden, their
 * values are still sent with the form, so nothing is lost by switching the row above off. Before scripts load they
 * are always shown, as nothing could reveal them.
 */
export function SettingDependents({ show, children }: { show: boolean; children: ReactNode }) {
  const { ready } = useSettings();
  return (
    <div className="st-deps" hidden={ready && !show}>
      {children}
    </div>
  );
}

/**
 * A switch: on or off. Sent with the form as `name` and `value` when on (the setting's own key and "on" unless
 * given), so several switches can send one list.
 */
export function SettingSwitch({
  name,
  value = "on",
  locked = false,
}: {
  name?: string;
  value?: string;
  /** Always on, and can't be changed: the page says why in the row's help. */
  locked?: boolean;
}) {
  const row = useRow();
  const on = locked || row.draft.values[row.field] === "on";
  return (
    <input
      type="checkbox"
      role="switch"
      id={row.controlId}
      name={name ?? row.field}
      value={value}
      className="k-switch"
      checked={on}
      aria-checked={on}
      disabled={locked || undefined}
      aria-describedby={row.describedBy}
      aria-invalid={row.invalid ? true : undefined}
      onChange={(e) => row.draft.set(row.field, e.target.checked ? "on" : "")}
    />
  );
}

/**
 * What a control of a page's own needs to sit in a row (a colour, a file, a choice drawn as pictures): the id its
 * row's name labels, the setting's key and value, how to change it, what describes it and whether it is wrong.
 */
export function useSettingControl() {
  const row = useRow();
  return {
    id: row.controlId,
    name: row.field,
    label: row.label,
    labelId: row.labelId,
    value: row.draft.values[row.field] ?? "",
    set: (value: string) => row.draft.set(row.field, value),
    describedBy: row.describedBy,
    invalid: row.invalid,
  };
}

/** Several lines of text: a message, a note, a notice. Its row's control sits under the words (`wide`). */
export function SettingTextArea({ rows = 4, placeholder }: { rows?: number; placeholder?: string }) {
  const row = useRow();
  return (
    <textarea
      id={row.controlId}
      name={row.field}
      rows={rows}
      className="k-field st-area"
      value={row.draft.values[row.field] ?? ""}
      placeholder={placeholder}
      aria-describedby={row.describedBy}
      aria-invalid={row.invalid ? true : undefined}
      onChange={(e) => row.draft.set(row.field, e.target.value)}
    />
  );
}

/** A number stepped down and up, with its unit. */
export function SettingStepper({
  min,
  max,
  step,
  unit,
}: {
  min: number;
  max: number;
  step?: number;
  unit?: { one: string; many: string };
}) {
  const row = useRow();
  return (
    <Stepper
      id={row.controlId}
      name={row.field}
      value={row.draft.values[row.field] ?? ""}
      onChange={(v) => row.draft.set(row.field, v)}
      min={min}
      max={max}
      step={step}
      unit={unit}
      label={row.label}
      describedBy={row.describedBy}
      invalid={row.invalid}
    />
  );
}

export type SettingOption = { value: string; label: string };

/** A choice of a few, side by side. Its row is a `group` row. */
export function SettingChoice({ options }: { options: readonly SettingOption[] }) {
  const row = useRow();
  return (
    <Segmented
      name={row.field}
      value={row.draft.values[row.field] ?? ""}
      onChange={(v) => row.draft.set(row.field, v)}
      options={options}
      labelledBy={row.labelId}
      describedBy={row.describedBy}
    />
  );
}

/** A choice from a longer list. */
export function SettingSelect({ options }: { options: readonly SettingOption[] }) {
  const row = useRow();
  return (
    <select
      id={row.controlId}
      name={row.field}
      className="k-select st-select"
      value={row.draft.values[row.field] ?? ""}
      aria-describedby={row.describedBy}
      aria-invalid={row.invalid ? true : undefined}
      onChange={(e) => row.draft.set(row.field, e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** A line of text. */
export function SettingText({ placeholder }: { placeholder?: string }) {
  const row = useRow();
  return (
    <input
      id={row.controlId}
      name={row.field}
      className="k-field st-text"
      value={row.draft.values[row.field] ?? ""}
      placeholder={placeholder}
      aria-describedby={row.describedBy}
      aria-invalid={row.invalid ? true : undefined}
      onChange={(e) => row.draft.set(row.field, e.target.value)}
    />
  );
}

/**
 * What will change, to check before saving: shown by a page whose form was sent before its scripts loaded, where
 * the Changes panel cannot list it. `children` are the hidden fields that send the same values again.
 */
export function ChangesToCheck({
  lines,
  cancelTo,
  children,
}: {
  lines: { label: string; before: string; after: string }[];
  cancelTo: string;
  children: ReactNode;
}) {
  return (
    <div role="status" className="st-grp st-check">
      {lines.length === 0 ? (
        <p className="st-check-t">Nothing has changed.</p>
      ) : (
        <>
          <p className="st-check-t">Check these changes before saving them:</p>
          <ul className="st-chg-list">
            {lines.map((l) => (
              <li key={l.label} className="st-chg">
                <p className="st-chg-t">
                  <b>
                    {l.label}
                    <span className="sr-only">: </span>
                  </b>
                  <span className="st-chg-v">
                    <s>{l.before}</s> becomes {l.after}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="st-acts">
        <a href={cancelTo} className="k-btn k-btn-alt">
          Cancel
        </a>
        {lines.length > 0 && (
          <Form method="post">
            <input type="hidden" name="intent" value="apply" />
            {children}
            <button type="submit" className="k-btn k-btn-pri">
              Save {plural(lines.length)}
            </button>
          </Form>
        )}
      </div>
    </div>
  );
}
