import { checkIcon, hasProblems } from "./course-icon";
import {
  type AddonBlockCheck,
  blockFilled,
  blockWords,
  type Course,
  type CourseState,
  type Item,
  kindLabel,
  type PackageHolds,
  readiness,
} from "./course-model";

/**
 * The seven stages of the course builder (docs/features/course-builder.md, decision 0020): what each is, how far
 * along it is, and the list of things to put right before a course can be published, each pointing at the stage
 * and place that fixes it. Nothing here reads or writes anything, so the server and the screens agree.
 */

export const STAGES = [
  { key: "brief", label: "Brief", hint: "Who it is for and what they will be able to do" },
  { key: "outline", label: "Outline", hint: "The modules, and what sits in each" },
  { key: "content", label: "Content", hint: "Pages, video and documents" },
  { key: "test", label: "Test", hint: "Knowledge checks and the exam" },
  { key: "look", label: "Look", hint: "Icon, cover and wording" },
  { key: "review", label: "Review", hint: "Checks, a preview and reviewers" },
  { key: "publish", label: "Publish", hint: "Who gets it, and the certificate" },
] as const;
export type StageKey = (typeof STAGES)[number]["key"];
export const isStage = (s: string | null | undefined): s is StageKey => STAGES.some((x) => x.key === s);
export const stageLabel = (s: StageKey) => STAGES.find((x) => x.key === s)?.label ?? s;

/**
 * The three stages the builder's top bar shows (decision 0072): Design, where the course home, its settings and its
 * modules are worked on together; Review; and Publish. The first five of the seven stages above are parts of Design:
 * their checks and Fix links still name them, and each opens its place on the Design screen.
 */
export const TOP_STAGES = [
  { key: "design", label: "Design", hint: "The course home, its settings and its modules, on one screen" },
  { key: "review", label: "Review", hint: "Checks, a preview and reviewers" },
  { key: "publish", label: "Publish", hint: "Who gets it, and publishing once it is approved" },
] as const;
export type TopStage = (typeof TOP_STAGES)[number]["key"];
const DESIGN_PARTS: readonly StageKey[] = ["brief", "outline", "content", "test", "look"];
/** Which of the three top stages a stage belongs to. */
export const topStageOf = (s: StageKey): TopStage =>
  DESIGN_PARTS.includes(s)
    ? "design"
    : (s as Exclude<StageKey, "brief" | "outline" | "content" | "test" | "look">);
export const topStageLabel = (s: TopStage) => TOP_STAGES.find((x) => x.key === s)?.label ?? s;

/** How far along each top stage is: Design from its five parts (attention first, then anything unfinished). */
export function topStatuses(statuses: Record<StageKey, StageStatus>): Record<TopStage, StageStatus> {
  const parts = DESIGN_PARTS.map((s) => statuses[s]);
  return {
    design: parts.includes("warn") ? "warn" : parts.every((s) => s === "done") ? "done" : "todo",
    review: statuses.review,
    publish: statuses.publish,
  };
}

/**
 * Whether Publish is locked (decision 0072): the site's rule (decision 0075, `publishGate` in review-rule.ts) decides,
 * worked out on the server as `publishOpen`. Without it, as before the rule existed: a course is published only once
 * its reviewers have approved the version. A template is never published.
 */
export const publishLocked = (c: { isTemplate: boolean; state: CourseState; publishOpen?: boolean }) =>
  c.isTemplate || (c.publishOpen === undefined ? c.state !== "approved" : !c.publishOpen);

/** Done, something wrong with what is there ("needs attention"), or not finished. */
export type StageStatus = "done" | "warn" | "todo";
export const STATUS_WORDS: Record<StageStatus, string> = {
  done: "done",
  warn: "needs attention",
  todo: "not finished",
};

/** One thing on the readiness list. */
export type StageCheck = {
  stage: StageKey;
  ok: boolean;
  level: "missing" | "problem";
  text: string;
  /** Where Fix goes: the stage, the item or part within it, and the block on a page that needs putting right. */
  fix: { stage: StageKey; item?: string; part?: string; block?: string };
};

/** What the question banks hold, as far as the stages need to know. */
export type BankFacts = {
  id: string;
  title: string;
  questions: { id?: string; topic: string; status: string; outcome?: string; blank?: boolean }[];
};

export type StageFacts = {
  state: CourseState;
  publishedVersion: number | null;
  isTemplate: boolean;
  banks: readonly BankFacts[];
  /** Reviewers' comments still open, and how the last round ended ("changes", "approved" or null). */
  openComments: number;
  lastOutcome: string | null;
  /** Which kinds of block from add-ons can be drawn on this site now (docs/features/add-ons.md); left out, none. */
  addonBlock?: AddonBlockCheck;
  /** Course packages that hold the course back, as the send step finds them (`PackageHolds`); left out, none. */
  packageHolds?: PackageHolds;
};

const items = (doc: Course) => doc.modules.flatMap((m) => m.items);
const partOf = (doc: Course, itemId: string) => doc.modules.find((m) => m.items.some((i) => i.id === itemId));
export const isTestItem = (it: Item) => it.kind === "check" || it.kind === "exam";

/** Ready questions in a bank, for one topic or ("" ) for any. */
export function readyQuestions(banks: readonly BankFacts[], bankId: string, topic: string): number {
  const bank = banks.find((b) => b.id === bankId);
  if (!bank) return 0;
  return bank.questions.filter((q) => q.status === "ready" && (!topic || q.topic === topic)).length;
}

/**
 * The question banks a course's own tests already use, in the order they are first met (the test plan,
 * FA1): a check's bank, the banks its chosen questions are in, and the banks an exam's plan draws from. A new test
 * starts on one of these, never on whichever bank the site happens to list first, which belongs to another course.
 */
export function courseBanks(
  doc: Course,
  banks: readonly { id: string; questions: readonly { id: string }[] }[],
): string[] {
  const used: string[] = [];
  const note = (id: string | undefined) => {
    if (id && !used.includes(id) && banks.some((b) => b.id === id)) used.push(id);
  };
  for (const it of items(doc)) {
    if (it.kind === "check") {
      note(it.bankId);
      for (const q of it.questionIds) note(banks.find((b) => b.questions.some((x) => x.id === q))?.id);
    }
    if (it.kind === "exam") for (const row of it.plan) note(row.bankId);
  }
  return used;
}

/** The bank one test uses itself: an exam's first plan row, a check's own bank or its first chosen question's. */
export function testBank(
  it: Item,
  banks: readonly { id: string; questions: readonly { id: string }[] }[],
): string {
  const known = (id: string | undefined) => (id && banks.some((b) => b.id === id) ? id : "");
  if (it.kind === "exam") return known(it.plan.find((r) => r.bankId)?.bankId);
  if (it.kind !== "check") return "";
  if (known(it.bankId)) return it.bankId;
  for (const q of it.questionIds) {
    const bank = banks.find((b) => b.questions.some((x) => x.id === q));
    if (bank) return bank.id;
  }
  return "";
}

/**
 * Knowledge checks and exams in the course that can use the same questions (security review M4): a check shows the
 * right answer after two wrong tries, so practising it could teach the answers to the exam. For each check or exam
 * that shares, the titles of those it shares with. A check's chosen questions are found in `banks` by their id.
 */
export function sharedQuestions(
  doc: Course,
  banks: readonly { id: string; questions: readonly { id: string; topic: string }[] }[],
): Record<string, string[]> {
  const all = items(doc);
  const title = (it: Item) => it.title || kindLabel(it.kind);
  // Where each check draws from: a bank and a topic ("" for any topic in the bank).
  const sources = (it: Extract<Item, { kind: "check" }>) =>
    it.mode === "draw"
      ? it.bankId
        ? [{ bankId: it.bankId, topic: it.topic }]
        : []
      : it.questionIds.flatMap((id) => {
          const bank = banks.find((b) => b.questions.some((q) => q.id === id));
          const q = bank?.questions.find((x) => x.id === id);
          return bank && q ? [{ bankId: bank.id, topic: q.topic }] : [];
        });
  const out: Record<string, string[]> = {};
  const note = (id: string, other: string) => {
    const list = out[id] ?? [];
    if (!list.includes(other)) list.push(other);
    out[id] = list;
  };
  for (const check of all) {
    if (check.kind !== "check") continue;
    const from = sources(check);
    for (const exam of all) {
      if (exam.kind !== "exam") continue;
      const overlaps = exam.plan.some((row) =>
        from.some((s) => row.bankId === s.bankId && (!row.topic || !s.topic || row.topic === s.topic)),
      );
      if (!overlaps) continue;
      note(check.id, title(exam));
      note(exam.id, title(check));
    }
  }
  return out;
}

/**
 * Everything on the readiness list, in stage order. The first six stages hold the same checks that decide
 * whether a course may go for review (`readiness`), plus what an exam's plan asks of its banks.
 */
export function stageChecks(
  doc: Course,
  facts: Pick<StageFacts, "banks" | "addonBlock" | "packageHolds">,
): StageCheck[] {
  const out: StageCheck[] = readiness(doc, facts.addonBlock, facts.packageHolds).map((r) => {
    const isPart = doc.modules.some((m) => m.id === r.target);
    const fix: StageCheck["fix"] =
      r.target === "details"
        ? { stage: r.stage }
        : isPart
          ? { stage: "outline", part: r.target }
          : { stage: r.stage, item: r.target, ...(r.block ? { block: r.block } : {}) };
    return { stage: r.stage, ok: r.ok, level: r.level, text: r.text, fix };
  });
  // A question with no words, chosen for a knowledge check, is named, so it never sits in a test unseen.
  const blank = new Set(
    facts.banks.flatMap((b) => b.questions.filter((q) => q.blank && q.id).map((q) => q.id)),
  );
  for (const it of items(doc)) {
    if (it.kind !== "check" || it.mode !== "chosen") continue;
    const n = it.questionIds.filter((q) => blank.has(q)).length;
    if (n === 0) continue;
    out.push({
      stage: "test",
      ok: false,
      level: "problem",
      text: `The knowledge check "${it.title || kindLabel(it.kind)}" has ${
        n === 1 ? "a question" : `${n} questions`
      } with no words: write ${n === 1 ? "it" : "them"}, or take ${n === 1 ? "it" : "them"} out`,
      fix: { stage: "test", item: it.id },
    });
  }
  for (const it of items(doc)) {
    if (it.kind !== "exam") continue;
    for (const row of it.plan) {
      if (!row.bankId) continue;
      const have = readyQuestions(facts.banks, row.bankId, row.topic);
      if (have >= row.count) continue;
      const bank = facts.banks.find((b) => b.id === row.bankId)?.title ?? "its bank";
      out.push({
        stage: "test",
        ok: false,
        level: "problem",
        text: `The exam "${it.title || kindLabel(it.kind)}" draws ${row.count} ${
          row.topic ? `on "${row.topic}"` : "questions"
        } from ${bank}, which has ${have} ready`,
        fix: { stage: "test", item: it.id },
      });
    }
  }
  const order: StageKey[] = STAGES.map((s) => s.key);
  return out.sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
}

/**
 * The Brief's four sections, each done or not: the course (a title of its own and a summary), who it is for, what
 * people will be able to do (at least one outcome written and no box left empty) and size (a target length). The
 * one rule for the Brief's own list and the Brief's mark in the top bar.
 */
export function briefSections(d: Course["details"]): [boolean, boolean, boolean, boolean] {
  return [
    d.title.trim() !== "" && d.title !== "Untitled course" && d.shortDescription.trim() !== "",
    d.audience.trim() !== "",
    d.outcomes.some((o) => o.trim()) && d.outcomes.every((o) => o.trim()),
    d.durationMinutes !== null,
  ];
}

/** True when nothing on the readiness list is still to do. */
export const nothingToFix = (checks: readonly StageCheck[]) => checks.every((c) => c.ok);

function statusOf(checks: readonly StageCheck[], stage: StageKey): StageStatus {
  const mine = checks.filter((c) => c.stage === stage && !c.ok);
  if (mine.length === 0) return "done";
  return mine.some((c) => c.level === "missing") ? "todo" : "warn";
}

/** How far along each stage is. */
export function stageStatuses(doc: Course, facts: StageFacts): Record<StageKey, StageStatus> {
  const checks = stageChecks(doc, facts);
  const all = items(doc);
  const has = (test: (it: Item) => boolean) => all.some(test);
  const look: StageStatus =
    doc.details.icon === null ? "todo" : hasProblems(checkIcon(doc.details.icon)) ? "warn" : "done";
  // A stage with nothing in it yet is not finished, whatever the checks say.
  const content = has((i) => !isTestItem(i)) ? statusOf(checks, "content") : "todo";
  // A course need not have a test: with none, and none asked for, the stage has nothing left to do, once the course
  // has something in it. A blank course has not been worked on, so its Test stage is not ticked.
  const test = all.length === 0 ? "todo" : statusOf(checks, "test");
  const review: StageStatus =
    facts.state === "approved" || (facts.publishedVersion !== null && facts.state !== "in_review")
      ? "done"
      : facts.lastOutcome === "changes" && facts.openComments > 0
        ? "warn"
        : "todo";
  const publish: StageStatus = facts.publishedVersion !== null && facts.state === "draft" ? "done" : "todo";
  return {
    // Ticked only when the Brief's own list is all done; something to put right still shows as attention.
    brief: ((s) => (s === "done" && !briefSections(doc.details).every(Boolean) ? "todo" : s))(
      statusOf(checks, "brief"),
    ),
    outline: doc.modules.length === 0 ? "todo" : statusOf(checks, "outline"),
    content,
    test,
    look,
    review: facts.isTemplate ? "todo" : review,
    publish: facts.isTemplate ? "todo" : publish,
  };
}

// ---- Time ----

const WORDS_A_MINUTE = 200;
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Words on a page, across its headings, text and callouts. */
export function pageWords(item: Extract<Item, { kind: "page" }>): number {
  return item.blocks.reduce((n, b) => n + wordCount(blockWords(b)), 0) + wordCount(item.lead ?? "");
}

/**
 * Minutes an item takes (docs/features/course-view.md, section 9, "Time"): what the author set, or else worked out
 * from the content. A page is its words at 200 a minute plus half a minute for each picture and quick question
 * (at least 1 once it has anything); a knowledge check a minute a question; an exam its time limit, or a minute a
 * question. Null when there is nothing to go on, as for a video or a package nobody has timed.
 */
export function itemMinutes(item: Item): number | null {
  if (typeof item.minutes === "number") return item.minutes;
  if (item.kind === "check") {
    const n = item.mode === "chosen" ? item.questionIds.length : item.bankId ? item.drawCount : 0;
    return n > 0 ? n : null;
  }
  if (item.kind === "exam") {
    if (item.timeLimitMinutes) return item.timeLimitMinutes;
    const n = item.plan.reduce((sum, p) => sum + p.count, 0);
    return n > 0 ? n : null;
  }
  if (item.kind === "scenario" || item.kind === "example") {
    const words = (
      item.kind === "scenario"
        ? [
            item.situation,
            item.end,
            ...item.steps.flatMap((x) => [x.prompt, ...x.choices.flatMap((c) => [c.text, c.result])]),
          ]
        : [item.intro, ...item.steps.flatMap((x) => [x.text, x.why])]
    )
      .join(" ")
      .split(/\s+/)
      .filter(Boolean).length;
    return words === 0 ? null : Math.max(1, Math.round(words / WORDS_A_MINUTE));
  }
  if (item.kind !== "page") return null;
  const words = pageWords(item);
  const extras = item.blocks.filter(
    (b) =>
      (b.type === "image" && b.imageKey) ||
      ((b.type === "video" || b.type === "document") && b.fileKey) ||
      b.type === "question",
  ).length;
  if (words === 0 && extras === 0) return null;
  return Math.max(1, Math.round(words / WORDS_A_MINUTE + extras / 2));
}

/**
 * A course's time as the learner is told it: the sum of its items' minutes when every one is known; otherwise the
 * author's length for the whole course if they gave one; otherwise the sum of what is known, as "at least".
 */
export function courseMinutes(doc: Course): {
  minutes: number | null;
  atLeast: boolean;
  /** Where the figure came from: the content, or the author's length for the whole course. */
  from: "content" | "author";
} {
  const all = doc.modules.flatMap((m) => m.items);
  const { minutes, unknown } = minutesOf(all);
  // With nothing timed in it yet (no items at all, say), the author's length stands in until there is.
  if (unknown === 0 && minutes > 0) return { minutes, atLeast: false, from: "content" };
  if (doc.details.durationMinutes)
    return { minutes: doc.details.durationMinutes, atLeast: false, from: "author" };
  return { minutes: minutes > 0 ? minutes : null, atLeast: minutes > 0, from: "content" };
}

/** The minutes known for a list of items, and how many items have none. */
export function minutesOf(list: readonly Item[]): { minutes: number; unknown: number } {
  let minutes = 0;
  let unknown = 0;
  for (const it of list) {
    const m = itemMinutes(it);
    if (m === null) unknown += 1;
    else minutes += m;
  }
  return { minutes, unknown };
}

// ---- How far along one item is ----

export type ItemProgress = "done" | "wip" | "todo";
export const PROGRESS_WORDS: Record<ItemProgress, string> = {
  done: "Done",
  wip: "Under way",
  todo: "Not started",
};

/** Done (nothing on the readiness list), under way (something there, something missing) or not started. */
export function itemProgress(item: Item, checks: readonly StageCheck[]): ItemProgress {
  const open = checks.filter((c) => !c.ok && c.fix.item === item.id);
  if (open.length === 0) return "done";
  const started =
    item.kind === "page"
      ? item.blocks.some(blockFilled)
      : item.kind === "video" || item.kind === "document"
        ? Boolean(item.fileKey)
        : item.kind === "scorm"
          ? Boolean(item.packageId)
          : item.kind === "check"
            ? item.mode === "chosen"
              ? item.questionIds.length > 0
              : Boolean(item.bankId)
            : item.kind === "exam"
              ? item.plan.length > 0
              : item.kind === "slides" || item.kind === "audio"
                ? Boolean(item.fileKey)
                : item.kind === "scenario"
                  ? Boolean(item.situation.trim())
                  : item.kind === "example"
                    ? item.steps.some((x) => x.text.trim())
                    : item.kind === "evidence"
                      ? Boolean(item.task.trim())
                      : item.kind === "live"
                        ? Boolean(item.startsAt)
                        : item.questions.length > 0;
  return started ? "wip" : "todo";
}

// ---- Outcomes ----

/** The outcomes written in the brief, with their place in the list. */
export function outcomesOf(doc: Course): { index: number; text: string }[] {
  return doc.details.outcomes.map((text, index) => ({ index, text })).filter((o) => o.text.trim() !== "");
}

/** For each outcome: the items that cover it, how many of those are still empty, and the questions written for it. */
export function outcomeCover(
  doc: Course,
  checks: readonly StageCheck[],
  banks: readonly BankFacts[],
): { index: number; text: string; items: number; empty: number; questions: number }[] {
  const all = items(doc);
  // Only banks this course's checks and exams use count.
  const used = new Set<string>();
  for (const it of all) {
    if (it.kind === "check" && it.bankId) used.add(it.bankId);
    if (it.kind === "exam") for (const row of it.plan) if (row.bankId) used.add(row.bankId);
  }
  return outcomesOf(doc).map((o) => {
    const covering = all.filter((it) => it.covers?.includes(o.index));
    const wanted = o.text.trim().toLowerCase();
    return {
      index: o.index,
      text: o.text,
      items: covering.length,
      empty: covering.filter((it) => itemProgress(it, checks) === "todo").length,
      questions: banks
        .filter((b) => used.has(b.id))
        .reduce(
          (n, b) => n + b.questions.filter((q) => (q.outcome ?? "").trim().toLowerCase() === wanted).length,
          0,
        ),
    };
  });
}

/** Moves the outcome numbers items carry when an outcome is removed or moved, so each still points at its own. */
export function remapCovers(doc: Course, map: (index: number) => number | null): Course {
  return {
    ...doc,
    modules: doc.modules.map((m) => ({
      ...m,
      items: m.items.map((it) => {
        if (!it.covers?.length) return it;
        const covers = [...new Set(it.covers.map(map).filter((n): n is number => n !== null))].sort(
          (a, b) => a - b,
        );
        return { ...it, covers };
      }),
    })),
  };
}

/** "Part 2 · item 5 of 12", for the top of an item's editor. */
export function placeOf(
  doc: Course,
  itemId: string,
): { part: number; partTitle: string; n: number; of: number } {
  const all = items(doc);
  const part = partOf(doc, itemId);
  return {
    part: part ? doc.modules.indexOf(part) + 1 : 0,
    partTitle: part?.title ?? "",
    n: all.findIndex((i) => i.id === itemId) + 1,
    of: all.length,
  };
}
