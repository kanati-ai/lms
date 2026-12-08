import { useState } from "react";
import { Term } from "~/components/term";
import type { Item } from "~/config/course-model";
import { type Marked, type Question, type Response, shuffled } from "~/config/questions";
import { CourseText } from "./course-text";
import { QuestionView, seeded } from "./question-view";

/**
 * A knowledge check as a learner takes it: practice questions with instant feedback, as many tries as
 * they like. It never counts towards completing the course.
 */

type CheckItem = Extract<Item, { kind: "check" }>;
export type CheckQuestions = Record<
  string,
  { id: string; version: number; topic: string; content: Question }[]
>;

export function CheckView({
  item,
  pool,
  record,
}: {
  item: CheckItem;
  pool: CheckQuestions[string] | undefined;
  /** For an enrolled learner: practice answers are kept (they never count). */
  record?: (questionId: string, version: number, response: Response) => void;
}) {
  const [round, setRound] = useState(0);
  const [results, setResults] = useState<Record<string, Marked | null>>({});
  if (!pool || pool.length === 0)
    return (
      <p className="rounded-xl border border-dashed border-(--acc) bg-(--card) p-5 text-sm text-(--tx2)">
        This knowledge check has no ready questions yet.
      </p>
    );
  const questions =
    item.mode === "draw" ? shuffled(pool, seeded(`${item.id}-${round}`)).slice(0, item.drawCount) : pool;
  const answered = questions.filter((q) => results[q.id]);
  const right = answered.filter((q) => results[q.id]?.correct).length;
  return (
    <div className="space-y-4">
      {item.intro && <CourseText text={item.intro} />}
      <p className="text-sm text-(--tx2)">
        <Term
          text={"Practice: try as often as you like. This does not count towards completing the course."}
        />
      </p>
      {questions.map((q, i) => (
        <QuestionView
          key={`${q.id}-${round}`}
          q={q.content}
          seed={`${q.id}-${round}`}
          number={i + 1}
          onMarked={(m, response) => {
            setResults((r) => ({ ...r, [q.id]: m }));
            if (m && response) record?.(q.id, q.version, response);
          }}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-(--bg) p-3">
        <p role="status" className="flex-1 text-sm">
          {answered.length === 0
            ? `${questions.length} question${questions.length === 1 ? "" : "s"}.`
            : `${right} of ${answered.length} answered right so far, out of ${questions.length}.`}
        </p>
        <button
          type="button"
          className="k-btn k-btn-alt"
          onClick={() => {
            setResults({});
            setRound((n) => n + 1);
          }}
        >
          {item.mode === "draw" ? "Try a new set of questions" : "Start the check again"}
        </button>
      </div>
    </div>
  );
}
