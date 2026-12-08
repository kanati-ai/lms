import type { Course, Item } from "./course-model";
import { hasStarted, sessionWhen } from "./live";
import { counts } from "./progress";

/**
 * One rule for what is done (decision 0081; docs/features/learner-completion.md, "What counts as done"). The server
 * decides what is done from the learner's records with `doneFrom`, and every screen reads that one answer: Contents'
 * ticks, the end of a module, Home, Learning, the course home, the plan, the progress counts and the certificate.
 * Nothing else works out its own. Pure functions, shared by the server and the pages.
 *
 * - Pages, videos, documents, slides, recordings and worked examples are done once the learner has been through them;
 *   a scenario by a good ending; a feedback form once sent; an exam once passed; a course package by its own result;
 *   a practice check once the learner has answered it, so going back over earlier pages never undoes it.
 * - An evidence task is done once staff accept it, or, where its designer chose so, once the learner hands it in.
 * - A live session is done only once staff mark the learner as attended. Booking it, or moving past it, never is.
 * - Optional items never hold up a module or the course. A practice check is practice: it never does either.
 * - A module is done when all its required items are; the course when all its modules are (and its exam, by its rules).
 */

export type EvidenceItem = Extract<Item, { kind: "evidence" }>;
export type EvidenceDoneWhen = NonNullable<EvidenceItem["doneWhen"]>;

/** "Counts as done when", as the course designer chooses it; the first is what a task without a choice does. */
export const EVIDENCE_DONE_CHOICES: readonly { value: EvidenceDoneWhen; label: string; hint: string }[] = [
  {
    value: "accepted",
    label: "Staff accept it",
    hint: "The task is complete when an assessor accepts the evidence. The certificate is not issued until then.",
  },
  {
    value: "handed-in",
    label: "The learner hands it in",
    hint: "The task is complete when the learner submits the evidence. An assessor can still return the evidence for more.",
  },
];

/** When an evidence task counts as done: once accepted, unless its designer chose once handed in. */
export const evidenceDoneWhen = (it: EvidenceItem): EvidenceDoneWhen => it.doneWhen ?? "accepted";

/** An item the designer left optional: it never holds up a module or the course, and is not in the course's time. */
export const isOptional = (it: Item) => !it.required && it.kind !== "check";

/** An item that must be done for its module and the course to be done: required, and not a practice check. */
export const mustBeDone = counts;

/** The state of a learner's evidence for one task, from its own record. */
export type EvidenceStatus = "draft" | "waiting" | "accepted" | "more";
export type EvidenceRecord = { status: EvidenceStatus; at: string };
/** A learner's place on a live session, from its own record: whether staff marked them, and when. */
export type SessionRecord = { attended: "yes" | "no" | null; at: string };

export type DoneFacts = {
  /**
   * What the learner's record holds as done, with when: pages and the like gone through, a scenario's good ending, a
   * form sent, an exam passed, a package finished, a practice check answered; and evidence or attendance claimed before each had a record of
   * its own (decision 0077), which stays done.
   */
  recorded: Readonly<Record<string, string>>;
  /** The learner's evidence on each task they have started. */
  evidence?: Readonly<Record<string, EvidenceRecord>>;
  /** The learner's place on each session they have booked. */
  sessions?: Readonly<Record<string, SessionRecord>>;
};

/** Whether evidence in this state counts as done for this task. */
export const evidenceCounts = (it: EvidenceItem, status: EvidenceStatus) =>
  status === "accepted" || (status === "waiting" && evidenceDoneWhen(it) === "handed-in");

/**
 * The one decision of what is done on a course, with when: every item of the course the learner's records say is
 * done by the rule above. Evidence and live sessions are decided by their own records whenever there is one, so Needs
 * more after acceptance, or Did not attend after Attended, takes the item back.
 */
export function doneFrom(doc: Course, f: DoneFacts): Record<string, string> {
  const out: Record<string, string> = {};
  for (const it of doc.modules.flatMap((m) => m.items)) {
    if (it.kind === "evidence") {
      const s = f.evidence?.[it.id];
      if (s) {
        if (evidenceCounts(it, s.status)) out[it.id] = s.at;
        continue;
      }
    }
    if (it.kind === "live") {
      const b = f.sessions?.[it.id];
      if (b) {
        if (b.attended === "yes") out[it.id] = b.at;
        continue;
      }
    }
    const at = f.recorded[it.id];
    if (at) out[it.id] = at;
  }
  return out;
}

/**
 * What an item not yet done waits on. On staff: evidence handed in and waiting to be marked ("marking"), a booked
 * session that has started and whose attendance is not yet marked ("attendance"), or a session marked as not
 * attended, until the learner is offered another date ("date"). On the learner: evidence sent back for more ("more"),
 * which comes before anything else (`nextPage`), and a booked session still to come, which they go to ("go").
 */
export type Waiting = "marking" | "attendance" | "date" | "more" | "go";

/** Whether this waits on staff rather than on the learner: nothing more the learner does on the course moves it on. */
export const onStaff = (w: Waiting | undefined): w is "marking" | "attendance" | "date" =>
  w === "marking" || w === "attendance" || w === "date";

/**
 * Items not done that wait on someone (`Waiting`), from their own records: evidence handed in, or sent back for more;
 * a session booked and still to come at `now`, or started with its attendance not yet marked, or marked as not
 * attended. Attendance can be marked only once a session starts, so until then the learner's next step is to go.
 */
export function waitingOn(
  doc: Course,
  f: DoneFacts,
  done: Readonly<Record<string, unknown>>,
  now: Date,
): Record<string, Waiting> {
  const out: Record<string, Waiting> = {};
  for (const it of doc.modules.flatMap((m) => m.items)) {
    if (done[it.id]) continue;
    const evidence = it.kind === "evidence" ? f.evidence?.[it.id]?.status : undefined;
    if (evidence === "waiting") out[it.id] = "marking";
    if (evidence === "more") out[it.id] = "more";
    const place = it.kind === "live" ? f.sessions?.[it.id] : undefined;
    if (place?.attended === null)
      out[it.id] = it.kind === "live" && !hasStarted(it, now) ? "go" : "attendance";
    if (place?.attended === "no") out[it.id] = "date";
  }
  return out;
}

/**
 * What an item waits on, in the words every screen gives it when nothing else is left for the learner (Home, the end
 * of a module, the course home): what staff must do, and for a session not attended what the learner can do.
 */
export function waitWords(w: Exclude<Waiting, "go">, title: string): string {
  if (w === "marking") return `Nothing to do until your evidence for ${title} is marked.`;
  if (w === "attendance") return `Nothing to do until your attendance at ${title} is marked.`;
  if (w === "date") return `${title} was marked as not attended. Ask for help to be offered another date.`;
  return `Your evidence for ${title} needs more: add what is asked and hand it in again.`;
}

/**
 * A booked session still to come, when it is the learner's next step, in the words every screen gives it (Home, the
 * end of a module, the course home): "Go to Ladder practical on Tuesday 8 December at 10:00 (UK time)."
 */
export const goWords = (it: { title: string; startsAt: string }, now: Date) =>
  `Go to ${it.title} on ${sessionWhen(it.startsAt, now)}.`;

/**
 * Whether a page shows as done to the learner (a tick in Contents, a dark mark on the path): done by the rule; a
 * practice check once the learner is past it, unless its module was skipped as known; and, once the course is
 * finished, everything that is not optional. An optional session or task is never ticked by passing it.
 */
export function shownDone(
  p: { item: Item; module: { id: string } },
  o: {
    done: Readonly<Record<string, unknown>>;
    /** The learner is past this page. */
    behind: boolean;
    known?: readonly string[];
    finished: boolean;
  },
): boolean {
  if (o.done[p.item.id]) return true;
  if (o.finished) return !isOptional(p.item);
  if (p.item.kind !== "check") return false;
  if (o.known?.includes(p.module.id)) return false;
  return o.behind;
}

/**
 * Whether a module is done, from whether each of its items is: all its required items done. A module with none is
 * done once everything in it that is not optional is (its practice check gone through), or, holding only optional
 * items, once all of them are.
 */
export function moduleDone(items: readonly Item[], isDone: (it: Item) => boolean): boolean {
  const must = items.filter(mustBeDone);
  if (must.length) return must.every(isDone);
  const path = items.filter((it) => !isOptional(it));
  return (path.length ? path : items).every(isDone);
}

/** Why a certificate was withdrawn, in plain words, kept with it and given when its code is checked. */
export const withdrawnReasonWords = (why: "attendance" | "evidence") =>
  why === "attendance"
    ? "Attendance at the live session was corrected"
    : "The evidence handed in was sent back for more";

/** What the learner is told on Home when finishing is taken back. */
export function takenBackWords(o: {
  why: "attendance" | "evidence";
  item: string;
  course: string;
  certificate: boolean;
}): string {
  const what =
    o.why === "attendance"
      ? `${o.item} was marked as not attended`
      : `Your evidence for ${o.item} needs more before it counts`;
  return `${what}, so ${o.course} is not finished yet${o.certificate ? " and its certificate has been withdrawn" : ""}.`;
}
