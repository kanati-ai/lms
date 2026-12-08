import { useEffect, useId, useRef, useState } from "react";
import type { Item } from "~/config/course-model";
import { evidenceDoneWhen } from "~/config/done-rule";
import {
  EVIDENCE,
  EVIDENCE_ACCEPT,
  EVIDENCE_HINT,
  evidenceFileProblem,
  noteLeftWords,
} from "~/config/evidence";
import { HEAD_BYTES } from "~/config/file-kind";
import { FULL_WORDS, NOT_ATTENDED_WORDS, sessionWhen } from "~/config/live";
import { branches, endsWell, type Target, targetOf } from "~/config/scenario";
import { CourseText } from "../course-text";
import { fileUrl, MediaFrame } from "./blocks";

/**
 * How learners see the kinds of item added with editing in pop-ups (decision 0074; docs/features/course-builder.md,
 * section 20). Decision 0077 completed them for learners: scenarios branch, evidence is uploaded and marked, and
 * live sessions are booked and their attendance marked by the organiser.
 */

type Of<K extends Item["kind"]> = Extract<Item, { kind: K }>;

function Missing({ text }: { text: string }) {
  return <p className="cv-missing">{text}</p>;
}

/**
 * A scenario: the situation, then a decision at a time. A choice shows what happens next first, then whether it was
 * the best choice and why. Without branching the decisions come in turn and the learner can choose again before
 * going on; with branching (decision 0077) a choice is final and leads to another decision or to an ending, good or
 * not. Ending well (or finishing a scenario without endings) completes it; the learner can always try again.
 */
export function ScenarioView({
  item,
  onFinish,
}: {
  item: Of<"scenario">;
  onFinish?: (path: string[]) => void;
}) {
  const branching = branches(item);
  const [at, setAt] = useState<Target>({ step: 0 });
  const [path, setPath] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const id = useId().replace(/:/g, "");
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  // After going on, the next decision's (or the ending's) heading takes the focus, so it is read out next.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    heading.current?.focus();
  });
  if (!item.situation.trim() && item.steps.length === 0)
    return <Missing text="This scenario is not written yet." />;
  const stepIndex = "step" in at ? at.step : -1;
  const step = item.steps[stepIndex];
  const choice = step?.choices.find((c) => c.id === picked);
  const goOn = () => {
    if (!step || !choice) return;
    const full = [...path, choice.id];
    const next = targetOf(item, stepIndex, choice);
    moved.current = true;
    setPath(full);
    setPicked(null);
    setAt(next);
    if (endsWell(next)) onFinish?.(full);
  };
  const again = () => {
    moved.current = true;
    setAt({ step: 0 });
    setPath([]);
    setPicked(null);
    setRound(round + 1);
  };
  const ended = !step;
  const ending = "ending" in at ? at.ending : null;
  const good = endsWell(at);
  return (
    <div className="cv-text" data-scenario="" data-branching={branching ? "" : undefined}>
      <CourseText text={item.situation} className="cv-text" />
      {step && (
        <section
          key={`${round}-${path.length}`}
          className="cv-ex"
          aria-labelledby={`${id}-q`}
          data-scenario-step={stepIndex + 1}
        >
          <p className="cv-kind">
            {branching ? `Decision ${path.length + 1}` : `Decision ${stepIndex + 1} of ${item.steps.length}`}
          </p>
          <h2 className="cv-h2" id={`${id}-q`} ref={heading} tabIndex={-1}>
            {step.prompt}
          </h2>
          <div className="cv-opts">
            {step.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`cv-opt${picked === c.id ? " is-shown" : ""}`}
                aria-pressed={picked === c.id}
                aria-disabled={branching && picked !== null ? true : undefined}
                onClick={() => {
                  // With branching a choice is final, as it would be at work.
                  if (branching && picked !== null) return;
                  setPicked(c.id);
                }}
              >
                {c.text}
              </button>
            ))}
          </div>
          {choice && (
            <div className="cv-exout" role="status" data-scenario-result="">
              <p>{choice.result}</p>
              <p>
                <strong>{choice.best ? "The best choice." : "Not the best choice."}</strong>
                {choice.best || branching ? "" : " Try another, or go on."}
              </p>
            </div>
          )}
          {choice && (
            <button type="button" className="k-btn k-btn-pri" onClick={goOn}>
              {"step" in targetOf(item, stepIndex, choice) ? "Next decision" : "See how it ends"}
            </button>
          )}
        </section>
      )}
      {ended && (
        <section className="cv-ex" data-scenario-end={good ? "good" : "poor"} aria-labelledby={`${id}-end`}>
          <h2 className="cv-h2" id={`${id}-end`} ref={heading} tabIndex={-1}>
            {ending?.title.trim() || "What happened"}
          </h2>
          {ending ? (
            <CourseText text={ending.text} className="cv-text" />
          ) : item.end.trim() ? (
            <CourseText text={item.end} className="cv-text" />
          ) : (
            <p>You reached the end.</p>
          )}
          {/* A sentence, said as one: in sentence case with room before the button (not a small label). */}
          <p className="cv-endsay" role="status" data-scenario-said="">
            {good
              ? "A good ending: this scenario is done."
              : "Not the best ending. Try again and choose differently."}
          </p>
          <button type="button" className={`k-btn ${good ? "k-btn-alt" : "k-btn-pri"}`} onClick={again}>
            Try the scenario again
          </button>
        </section>
      )}
    </div>
  );
}

/**
 * A worked example: the task, then each step with the reason for it. In a faded example the last few steps are for
 * the learner to work out first, each shown when they ask.
 */
export function ExampleView({ item, onEnd }: { item: Of<"example">; onEnd?: () => void }) {
  const hidden = Math.min(item.tryLast, item.steps.length);
  const [shown, setShown] = useState(0);
  const firstHidden = item.steps.length - hidden;
  if (item.steps.length === 0) return <Missing text="This worked example is not written yet." />;
  return (
    <div className="cv-text" data-example-item="">
      {item.intro.trim() && <CourseText text={item.intro} className="cv-text" />}
      {hidden > 0 && (
        <p className="cv-state">
          Work out the last {hidden === 1 ? "step" : `${hidden} steps`} yourself, then show{" "}
          {hidden === 1 ? "it" : "each"}.
        </p>
      )}
      <ol className="cv-exsteps">
        {item.steps.map((s, i) => {
          const open = i < firstHidden + shown;
          return (
            <li key={s.id}>
              <span className="cv-exn" aria-hidden="true">
                {i + 1}
              </span>
              <span>
                {open ? (
                  <>
                    <span className="cv-exstep">{s.text}</span>
                    {s.why.trim() && <span className="cv-exwhy">Why: {s.why}</span>}
                  </>
                ) : i === firstHidden + shown ? (
                  <button
                    type="button"
                    className="k-btn k-btn-alt"
                    onClick={() => {
                      setShown(shown + 1);
                      if (shown + 1 >= hidden) onEnd?.();
                    }}
                  >
                    Show step {i + 1}
                  </button>
                ) : (
                  <span className="cv-exwhy">Step {i + 1}: work it out first</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Slides: the deck as a PDF on its plate, with its notes under it. */
export function SlidesView({ item }: { item: Of<"slides"> }) {
  if (!item.fileKey) return <Missing text="No slides uploaded yet." />;
  return (
    <>
      <MediaFrame
        kind="Slides"
        width="wide"
        plate="doc"
        data-slides=""
        actions={
          <>
            <a
              href={fileUrl(item.fileKey)}
              target="_blank"
              rel="noreferrer"
              className="cv-tbtn"
              aria-label={`Open the slides ${item.title} (opens in a new tab)`}
            >
              Open
            </a>
            <a
              href={`${fileUrl(item.fileKey)}?download=1`}
              className="cv-tbtn"
              aria-label={`Download the slides ${item.title}`}
            >
              Download
            </a>
          </>
        }
      >
        <iframe title={`Slides: ${item.title}`} src={fileUrl(item.fileKey)} />
      </MediaFrame>
      {/* The deck is the browser's own document viewer: Tab reaches it, and the arrow and Page keys move through it. */}
      <p className="cv-exwhy" data-slides-keys="">
        Use Tab to reach the slides, then the arrow keys or Page Up and Page Down to move through them. Open
        shows them on their own.
      </p>
      {item.notes.trim() && (
        <section className="cv-text" aria-label="Notes">
          <h2 className="cv-h2">Notes</h2>
          <CourseText text={item.notes} className="cv-text" />
        </section>
      )}
    </>
  );
}

/** Audio: the player, never starting by itself, with the transcript under it. */
export function AudioView({ item, onEnded }: { item: Of<"audio">; onEnded?: () => void }) {
  if (!item.fileKey) return <Missing text="No recording uploaded yet." />;
  return (
    <div className="cv-text" data-audio="">
      {/* biome-ignore lint/a11y/useMediaCaption: a recording has no pictures to caption; its transcript is under it. */}
      <audio controls preload="metadata" src={fileUrl(item.fileKey)} onEnded={onEnded} className="cv-audio">
        <a href={fileUrl(item.fileKey)}>Download the recording</a>
      </audio>
      {item.transcript.trim() && (
        <details className="cv-transcript" open>
          <summary>Transcript</summary>
          <CourseText text={item.transcript} className="cv-text" />
        </details>
      )}
    </div>
  );
}

/** Where a learner's own work on an item is kept: their course, and whether the item is only tried in the browser. */
export type WorkContext = { courseId: string; inBrowser?: boolean; onChanged?: () => void };

type EvidenceFile = { id: string; name: string; size: number; contentType: string };
type EvidenceState = {
  status: "none" | "draft" | "waiting" | "accepted" | "more";
  note: string;
  comment: string;
  handedInAt: string | null;
  decidedAt: string | null;
  files: EvidenceFile[];
};

const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** "3 December", with the year only when it is not this year (as Home and Learning write a day). */
export const dayWords = (iso: string | null, now = new Date()) => {
  if (!iso) return "";
  const year = (d: Date) => d.toLocaleDateString("en-GB", { year: "numeric", timeZone: "Europe/London" });
  const at = new Date(iso);
  return at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(year(at) === year(now) ? {} : { year: "numeric" }),
    timeZone: "Europe/London",
  });
};

/** Reads a learner's own state for an item from its address, and keeps it while they work on it. */
function useWork<T>(url: string | null) {
  const [state, setState] = useState<T | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!url) return;
    let live = true;
    fetch(url, { headers: { Accept: "application/json" } })
      .then((r) => r.json() as Promise<{ ok: boolean; state?: T; message?: string }>)
      .then((r) => {
        if (!live) return;
        if (r.ok && r.state) setState(r.state);
        else setProblem(r.message ?? "This could not be loaded.");
      })
      .catch(
        () => live && setProblem("This could not be loaded. Check your connection and reload the page."),
      );
    return () => {
      live = false;
    };
  }, [url]);
  return { state, setState, problem, setProblem };
}

/** The evidence's status, as a sentence the learner reads in the page's own words, never as a label. */
function EvidenceStatusLine({ s, onHandIn }: { s: EvidenceState; onHandIn: boolean }) {
  if (s.status === "accepted")
    return (
      <p className="cv-state" data-marked-done="" data-evidence-status="accepted">
        {`Accepted${s.decidedAt ? ` on ${dayWords(s.decidedAt)}` : ""}: this is done.`}
      </p>
    );
  if (s.status === "waiting")
    return (
      <p className="cv-state" data-evidence-status="waiting">
        {`Handed in${s.handedInAt ? ` on ${dayWords(s.handedInAt)}` : ""}: `}
        {onHandIn ? "done, and waiting to be marked." : "waiting to be marked. It counts once accepted."}
      </p>
    );
  if (s.status === "more")
    return (
      <p className="cv-state" data-evidence-status="more">
        This needs more before it counts. Add what the marker asks for below, then hand it in again.
      </p>
    );
  return null;
}

/**
 * An evidence task: what to do and show, what it is judged against and who marks it. A learner adds photos, PDFs or
 * documents and a short note, saves them for later or hands them in; once handed in it waits to be marked, then is
 * accepted or comes back needing more, with the marker's comment (decision 0077).
 */
export function EvidenceView({ item, work }: { item: Of<"evidence">; work?: WorkContext }) {
  const id = useId().replace(/:/g, "");
  const url = work && !work.inBrowser ? `/learn/${work.courseId}/evidence/${item.id}` : null;
  const { state, setState, problem, setProblem } = useWork<EvidenceState>(url);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // The files chosen and not yet sent, each checked as it is chosen; the site's own list, not the browser's.
  const [chosen, setChosen] = useState<File[]>([]);
  const [refused, setRefused] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  if (!item.task.trim()) return <Missing text="This evidence task is not set yet." />;
  const criteria = item.criteria.filter((c) => c.trim());
  const canChange =
    state !== null && (state.status === "none" || state.status === "draft" || state.status === "more");
  const send = async (body: FormData) => {
    if (!url) return;
    setBusy(true);
    setSaid("");
    setProblem("");
    try {
      const r = (await (await fetch(url, { method: "POST", body })).json()) as {
        ok: boolean;
        message: string;
        state?: EvidenceState;
      };
      if (r.ok && r.state) {
        setState(r.state);
        setNote(null);
        // Files sent are now on the task's own list; removing a file already there keeps those still to send.
        if (body.get("intent") !== "remove") setChosen([]);
        setRefused([]);
        setSaid(r.message);
        work?.onChanged?.();
      } else setProblem(r.message);
    } catch {
      setProblem("That could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const submit = (intent: "save" | "hand-in") => {
    const body = new FormData();
    body.set("intent", intent);
    body.set("note", note ?? state?.note ?? "");
    for (const f of chosen) body.append("file", f);
    void send(body);
  };
  /** Files just chosen: each read from its first bytes and refused at once, with why, when it cannot be evidence. */
  const choose = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (fileInput.current) fileInput.current.value = "";
    if (files.length === 0) return;
    const ok: File[] = [];
    const no: string[] = [];
    for (const f of files) {
      const head = new Uint8Array(await f.slice(0, HEAD_BYTES).arrayBuffer());
      const why = evidenceFileProblem(f, head);
      if (why) no.push(why);
      else ok.push(f);
    }
    const room = Math.min(
      EVIDENCE.perHandIn - chosen.length,
      EVIDENCE.perTask - (state?.files.length ?? 0) - chosen.length,
    );
    if (ok.length > Math.max(0, room)) {
      no.push(
        `Add up to ${EVIDENCE.perHandIn} files at a time and ${EVIDENCE.perTask} on a task: ${
          room <= 0 ? "hand in or save these first." : `${room} more ${room === 1 ? "fits" : "fit"} now.`
        }`,
      );
      ok.splice(Math.max(0, room));
    }
    setChosen((was) => [...was, ...ok]);
    setRefused(no);
    // A warning about an empty hand-in no longer applies once a file is chosen.
    if (ok.length) setProblem("");
    setSaid("");
  };
  return (
    <div className="cv-text" data-evidence="">
      <CourseText text={item.task} className="cv-text" />
      {criteria.length > 0 && (
        <section className="cv-ex" aria-labelledby={`${id}-crit`}>
          <h2 className="cv-h2" id={`${id}-crit`}>
            What it is judged against
          </h2>
          <ul>
            {criteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      )}
      {item.handIn.trim() && (
        <p>
          <strong>Who marks it:</strong> {item.handIn}
        </p>
      )}
      {!url ? (
        <p className="cv-missing" data-evidence-preview="">
          Learners add photos, PDFs or documents and a short note here, then hand it in to be marked.
          {work?.inBrowser ? " Nothing is uploaded in this demonstration." : ""}
        </p>
      ) : !state ? (
        problem ? (
          <p role="alert" className="k-note k-note-warn">
            {problem}
          </p>
        ) : (
          <p className="cv-state">Loading your evidence…</p>
        )
      ) : (
        <section className="cv-ex" aria-labelledby={`${id}-yours`} data-evidence-work={state.status}>
          <h2 className="cv-h2" id={`${id}-yours`}>
            Your evidence
          </h2>
          <EvidenceStatusLine s={state} onHandIn={evidenceDoneWhen(item) === "handed-in"} />
          {state.comment && (state.status === "more" || state.status === "accepted") && (
            <div className="cv-exout" data-evidence-comment="">
              <p>
                <strong>The marker's comment:</strong>
              </p>
              <p className="whitespace-pre-line">{state.comment}</p>
            </div>
          )}
          {state.files.length > 0 && (
            <ul className="cv-evfiles" aria-label="Your files">
              {state.files.map((f) => (
                <li key={f.id}>
                  <a href={`/evidence-files/${f.id}`} target="_blank" rel="noreferrer" className="k-lnk">
                    {f.name}
                  </a>{" "}
                  <span className="cv-exwhy">({fileSize(f.size)})</span>
                  {canChange && (
                    <button
                      type="button"
                      className="k-btn k-btn-alt k-btn-sm"
                      disabled={busy}
                      onClick={() => {
                        const body = new FormData();
                        body.set("intent", "remove");
                        body.set("fileId", f.id);
                        void send(body);
                      }}
                    >
                      Remove<span className="sr-only"> {f.name}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canChange ? (
            <form
              className="cv-evform"
              onSubmit={(e) => {
                e.preventDefault();
                submit("hand-in");
              }}
            >
              {/* Neither is optional on its own: one of them is needed, so the form says that once (fault 16). */}
              <p className="cv-exwhy" id={`${id}-either`} data-evidence-either="">
                Add files, write a short note, or both: one of them is needed to hand it in.
              </p>
              <p className="cv-evlabel" id={`${id}-files-label`}>
                Add files
              </p>
              <p className="cv-exwhy" id={`${id}-files-hint`}>
                {EVIDENCE_HINT}
              </p>
              {/* The browser's own picker stays hidden: its "Choose Files" and "2 files" say nothing useful. The
                  button opens it, and the files chosen are listed below by name, each with Remove. */}
              <input
                ref={fileInput}
                id={`${id}-files`}
                type="file"
                multiple
                hidden
                accept={EVIDENCE_ACCEPT}
                aria-labelledby={`${id}-files-label`}
                aria-describedby={`${id}-files-hint`}
                onChange={(e) => void choose(e.currentTarget.files)}
                disabled={busy}
              />
              <div>
                <button
                  type="button"
                  className="k-btn k-btn-alt"
                  aria-describedby={`${id}-files-hint`}
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                  data-evidence-add=""
                >
                  {chosen.length || state.files.length ? "Add more files" : "Add files"}
                </button>
              </div>
              {chosen.length > 0 && (
                <ul className="cv-evfiles" aria-label="Files to add" data-evidence-chosen="">
                  {chosen.map((f, i) => (
                    <li key={`${f.name}-${f.size}-${f.lastModified}`}>
                      <span>{f.name}</span>{" "}
                      <span className="cv-exwhy">({fileSize(f.size)}, not sent yet)</span>
                      <button
                        type="button"
                        className="k-btn k-btn-alt k-btn-sm"
                        disabled={busy}
                        onClick={() => setChosen((was) => was.filter((_, j) => j !== i))}
                      >
                        Remove<span className="sr-only"> {f.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {refused.length > 0 && (
                <div role="alert" className="k-note k-note-warn" data-evidence-refused="">
                  {refused.map((r) => (
                    <p key={r}>{r}</p>
                  ))}
                </div>
              )}
              <label htmlFor={`${id}-note`} className="cv-evlabel">
                A short note
              </label>
              <textarea
                id={`${id}-note`}
                className="k-field"
                rows={4}
                maxLength={EVIDENCE.noteLetters}
                value={note ?? state.note}
                onChange={(e) => setNote(e.target.value)}
                disabled={busy}
                aria-describedby={`${id}-either ${id}-note-left`}
              />
              {/* How much room is left, so nothing is cut off unseen (fault 22): a plain line, never a label in capitals. */}
              <p className="cv-small" id={`${id}-note-left`} data-evidence-note-left="">
                {noteLeftWords((note ?? state.note).length)}
              </p>
              <div className="cv-evacts">
                <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                  {state.status === "more" ? "Hand it in again" : "Hand it in"}
                </button>
                <button
                  type="button"
                  className="k-btn k-btn-alt"
                  disabled={busy}
                  onClick={() => submit("save")}
                >
                  Save for later
                </button>
              </div>
            </form>
          ) : (
            state.note && (
              <div className="cv-exout">
                <p>
                  <strong>Your note:</strong>
                </p>
                <p className="whitespace-pre-line">{state.note}</p>
              </div>
            )
          )}
          {said && (
            <p role="status" className="k-note k-note-ok" data-evidence-said="">
              {said}
            </p>
          )}
          {problem && (
            <p role="alert" className="k-note k-note-warn">
              {problem}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

type SessionState = {
  booked: boolean;
  attended: "yes" | "no" | null;
  taken: number;
  left: number | null;
  started: boolean;
};

/**
 * A live session: when, how long, where or the link to join, and the places. A learner books a place and can cancel
 * it until it starts, and adds it to their calendar; the organiser marks who attended, which completes it
 * (decision 0077).
 */
export function LiveView({
  item,
  work,
  done,
  locked = false,
}: {
  item: Of<"live">;
  work?: WorkContext;
  done?: boolean;
  /** Not open yet: the facts and the places are shown, and a full session says so, but nothing can be booked. */
  locked?: boolean;
}) {
  const url = work && !work.inBrowser ? `/learn/${work.courseId}/session/${item.id}` : null;
  const { state, setState, problem, setProblem } = useWork<SessionState>(url);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  if (!item.startsAt) return <Missing text="This session has no date yet." />;
  const act = async (intent: "book" | "cancel") => {
    if (!url) return;
    setBusy(true);
    setSaid("");
    setProblem("");
    try {
      const body = new FormData();
      body.set("intent", intent);
      const r = (await (await fetch(url, { method: "POST", body })).json()) as {
        ok: boolean;
        message: string;
        state?: SessionState;
      };
      if (r.ok && r.state) {
        setState(r.state);
        setSaid(r.message);
        work?.onChanged?.();
      } else {
        // Refused: the places as they stand now come back with it, so the page stops offering what it cannot do.
        if (r.state) setState(r.state);
        setProblem(r.message);
      }
    } catch {
      setProblem("That could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const capacity = item.capacity ?? null;
  // Asking for help names the session and its course, so the question arrives saying what it is about.
  const askHref = work ? `/help?course=${work.courseId}&item=${item.id}#help-ask` : "/help#help-ask";
  return (
    <div className="cv-text" data-live="">
      {!item.required && (
        <p className="cv-state" data-live-optional="">
          Optional: the course does not need it, so book a place only if it helps you.
        </p>
      )}
      <dl className="cv-facts">
        <div>
          <dt>When</dt>
          <dd data-live-when="">
            {sessionWhen(item.startsAt)}
            {item.minutes ? `, for ${item.minutes} minutes` : ""}
          </dd>
        </div>
        {item.place.trim() && (
          <div>
            <dt>Where</dt>
            <dd>{item.place}</dd>
          </div>
        )}
        {item.joinLink && (
          <div>
            <dt>Online</dt>
            <dd>
              <a href={item.joinLink} target="_blank" rel="noreferrer">
                Join the session (opens in a new tab)
              </a>
            </dd>
          </div>
        )}
        {(capacity || state) && (
          <div>
            <dt>Places</dt>
            <dd data-live-places="">
              {state?.started
                ? "Booking has closed"
                : state?.left === 0
                  ? "Full"
                  : state && state.left !== null
                    ? `${state.left} of ${capacity} left`
                    : capacity
                      ? `${capacity} places`
                      : "No limit"}
            </dd>
          </div>
        )}
        {item.details.trim() && (
          // The builder asks for this as "What to bring or prepare": the learner reads it under its name.
          <div data-live-bring="">
            <dt>What to bring</dt>
            <dd>
              <CourseText text={item.details} className="cv-text" />
            </dd>
          </div>
        )}
      </dl>
      {!url ? (
        <p className="cv-missing" data-live-preview="">
          Learners book a place here, add it to their calendar and can cancel until it starts. The organiser
          marks who attended, which completes it.
        </p>
      ) : !state ? (
        problem ? (
          <p role="alert" className="k-note k-note-warn">
            {problem}
          </p>
        ) : (
          <p className="cv-state">Loading your place…</p>
        )
      ) : locked ? (
        state.left === 0 && !state.booked && !state.started ? (
          <div className="cv-evacts" data-live-work="locked-full">
            <p className="cv-state" data-live-full="">
              {FULL_WORDS}
            </p>
            <a href={askHref} className="k-btn k-btn-pri" data-live-ask="">
              Ask for help
            </a>
          </div>
        ) : null
      ) : (
        <div className="cv-evacts" data-live-work={state.attended ?? (state.booked ? "booked" : "open")}>
          {state.attended === "yes" || done ? (
            <p className="cv-state" data-marked-done="">
              You attended, so this is done.
            </p>
          ) : state.attended === "no" ? (
            // Marked as not there: another date is offered by asking, with the button here (decision 0081).
            <>
              <p className="cv-state" data-live-not-attended="">
                {NOT_ATTENDED_WORDS}
              </p>
              <a href={askHref} className="k-btn k-btn-pri" data-live-ask="">
                Ask for help
              </a>
            </>
          ) : state.booked ? (
            <>
              <p className="cv-state">You have a place.</p>
              {!state.started && (
                <button
                  type="button"
                  className="k-btn k-btn-alt"
                  disabled={busy}
                  onClick={() => void act("cancel")}
                >
                  Cancel my place
                </button>
              )}
            </>
          ) : state.started ? (
            <p className="cv-state">This session has started, so it can no longer be booked.</p>
          ) : state.left === 0 ? (
            // Full: what to do next, with the button there (decision 0081).
            <>
              {/* After a refused booking the alert below says it, so it is said once. */}
              {problem !== FULL_WORDS && (
                <p className="cv-state" data-live-full="">
                  {FULL_WORDS}
                </p>
              )}
              <a href={askHref} className="k-btn k-btn-pri" data-live-ask="">
                Ask for help
              </a>
            </>
          ) : (
            <button
              type="button"
              className="k-btn k-btn-pri"
              disabled={busy}
              onClick={() => void act("book")}
            >
              Book a place
            </button>
          )}
          {!state.started && (
            <a href={`${url}?calendar=1`} className="k-btn k-btn-alt" download data-live-calendar="">
              Add to calendar
            </a>
          )}
        </div>
      )}
      {said && (
        <p role="status" className="k-note k-note-ok" data-live-said="">
          {said}
        </p>
      )}
      {problem && state && (
        <p role="alert" className="k-note k-note-warn">
          {problem}
        </p>
      )}
    </div>
  );
}

export type FormAnswers = { answers: Record<string, string>; comment: string };

/** A feedback form: each question answered by choosing one answer in words, and a comment if the form allows one. */
export function FormView({
  item,
  done,
  onSend,
}: {
  item: Of<"form">;
  done: boolean;
  onSend?: (answers: FormAnswers) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const id = useId().replace(/:/g, "");
  if (item.questions.length === 0) return <Missing text="This form has no questions yet." />;
  if (done || sent)
    return (
      <p className="cv-state" role="status" data-form-sent="">
        Thank you: your answers are in.
      </p>
    );
  const complete = item.questions.every((q) => answers[q.id]);
  return (
    <form
      className="cv-text"
      data-form-item=""
      onSubmit={(e) => {
        e.preventDefault();
        if (!complete) return;
        onSend?.({ answers, comment });
        setSent(true);
      }}
    >
      {item.intro.trim() && <p>{item.intro}</p>}
      {item.questions.map((q, qi) => (
        <fieldset key={q.id} className="cv-ex">
          <legend className="cv-h2">{q.text}</legend>
          <div className="cv-opts">
            {q.choices
              .filter((c) => c.trim())
              .map((c) => (
                <label key={`${q.id}-${c}`} className="cv-opt">
                  <input
                    type="radio"
                    name={`${id}-q${qi}`}
                    value={c}
                    checked={answers[q.id] === c}
                    onChange={() => setAnswers((a) => ({ ...a, [q.id]: c }))}
                  />
                  <span>{c}</span>
                </label>
              ))}
          </div>
        </fieldset>
      ))}
      {item.comment && (
        <div className="cv-ex">
          <label htmlFor={`${id}-c`} className="cv-h2">
            Anything else? (optional)
          </label>
          <textarea
            id={`${id}-c`}
            className="k-field"
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>
      )}
      <button type="submit" className="k-btn k-btn-pri" disabled={!complete || !onSend}>
        Send your answers
      </button>
      {!complete && <p className="cv-state">Answer every question to send the form.</p>}
    </form>
  );
}
