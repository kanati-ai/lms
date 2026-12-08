import { type Course, type Item, kindLabel } from "./course-model";

/**
 * The outcome map (docs/features/course-builder.md, "Outcome map"; decision 0072): each outcome of the course against
 * the items that teach it, the practice that uses it and the exam that tests it, with the gaps. Every outcome should
 * have all three; an item that teaches no outcome is listed too. Read from what the builder already keeps: the
 * outcomes each item covers, and the outcome each question in a bank was written for.
 */

export type MapBank = {
  id: string;
  questions: readonly { id?: string; topic: string; status: string; outcome?: string }[];
};

/** An item by its title, and the module it is in ("Module 2"), so two items of one title are told apart. */
type Named = { id: string; title: string; kind: Item["kind"]; module: string };
export type OutcomeRow = {
  index: number;
  text: string;
  /** Pages, videos, documents and packages that cover it. */
  teach: Named[];
  /** Knowledge checks that cover it, and the practice questions in them written for it. */
  practice: Named[];
  practiceQuestions: number;
  /** Exams that cover it, and the exam questions they draw that were written for it. */
  exam: Named[];
  examQuestions: number;
  /** What it lacks, in words: "not taught", "no practice", "not tested". */
  gaps: string[];
};

const same = (a: string | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** The ready questions a knowledge check can show: those chosen, or those in its bank and topic. */
function checkQuestions(it: Extract<Item, { kind: "check" }>, banks: readonly MapBank[]) {
  if (it.mode === "chosen") {
    const ids = new Set(it.questionIds);
    return banks.flatMap((b) => b.questions.filter((q) => q.id !== undefined && ids.has(q.id)));
  }
  const bank = banks.find((b) => b.id === it.bankId);
  return (bank?.questions ?? []).filter((q) => q.status === "ready" && (!it.topic || q.topic === it.topic));
}

/** The ready questions an exam's plan draws from. */
function examQuestions(it: Extract<Item, { kind: "exam" }>, banks: readonly MapBank[]) {
  return it.plan.flatMap((row) => {
    const bank = banks.find((b) => b.id === row.bankId);
    return (bank?.questions ?? []).filter(
      (q) => q.status === "ready" && (!row.topic || q.topic === row.topic),
    );
  });
}

export function outcomeMap(
  doc: Course,
  banks: readonly MapBank[],
): { rows: OutcomeRow[]; untaught: Named[]; hasExam: boolean } {
  const all = doc.modules.flatMap((m) => m.items);
  const where = new Map(doc.modules.flatMap((m, mi) => m.items.map((it) => [it.id, `Module ${mi + 1}`])));
  const named = (it: Item): Named => ({
    id: it.id,
    title: it.title || kindLabel(it.kind),
    kind: it.kind,
    module: where.get(it.id) ?? "",
  });
  const hasExam = all.some((it) => it.kind === "exam");
  const rows = doc.details.outcomes
    .map((text, index) => ({ text, index }))
    .filter((o) => o.text.trim() !== "")
    .map(({ text, index }): OutcomeRow => {
      const covering = all.filter((it) => it.covers?.includes(index));
      const teach = covering.filter((it) => it.kind !== "check" && it.kind !== "exam").map(named);
      const checks = all.filter((it): it is Extract<Item, { kind: "check" }> => it.kind === "check");
      const exams = all.filter((it): it is Extract<Item, { kind: "exam" }> => it.kind === "exam");
      const practiceQuestions = checks.reduce(
        (n, it) => n + checkQuestions(it, banks).filter((q) => same(q.outcome, text)).length,
        0,
      );
      const examCount = exams.reduce(
        (n, it) => n + examQuestions(it, banks).filter((q) => same(q.outcome, text)).length,
        0,
      );
      // A check or exam counts for an outcome when it is marked as covering it, or holds a question written for it.
      const practice = checks
        .filter(
          (it) => it.covers?.includes(index) || checkQuestions(it, banks).some((q) => same(q.outcome, text)),
        )
        .map(named);
      const exam = exams
        .filter(
          (it) => it.covers?.includes(index) || examQuestions(it, banks).some((q) => same(q.outcome, text)),
        )
        .map(named);
      const gaps = [
        teach.length === 0 ? "not taught" : "",
        practice.length === 0 ? "no practice" : "",
        exam.length === 0 ? "not tested" : "",
      ].filter(Boolean);
      return { index, text, teach, practice, practiceQuestions, exam, examQuestions: examCount, gaps };
    });
  // A feedback form asks learners what they thought and teaches nothing, so it is never listed as teaching nothing.
  const untaught = all
    .filter(
      (it) =>
        it.kind !== "check" &&
        it.kind !== "exam" &&
        it.kind !== "form" &&
        !(it.covers ?? []).some((n) => rows.some((r) => r.index === n)),
    )
    .map(named);
  return { rows, untaught, hasExam };
}
