import type { ReactNode } from "react";
import { Link } from "react-router";
import { topicVerdict } from "~/config/course-view";
import { CvIcon } from "./icons";

/**
 * The exam's result (docs/features/course-view.md, section 7): passed or not, the score, and, where the exam
 * shows them, results by topic with the pages to go over for a topic below the pass mark. Calm: no confetti,
 * points or badges. Used by the exam for a learner and in a preview.
 */

export type RevisitLink = { to: string | { pathname: string; search: string }; title: string; where: string };

export function ExamResultView({
  passed,
  percent,
  passMark,
  attempt,
  when,
  topics,
  revisit,
  notice,
  answers,
  actions,
  by = "topic",
  outcomeMarks = [],
}: {
  /** Results by topic, or by outcome where the exam gives them so (decision 0074). */
  by?: "topic" | "outcome";
  /** The outcomes with a pass mark of their own. */
  outcomeMarks?: readonly { outcome: string; mark: number }[];
  passed: boolean;
  /** Null when the exam shows only whether the learner passed. */
  percent: number | null;
  passMark: number;
  /** "Attempt 1 of 3". */
  attempt: string;
  when: string;
  topics: { name: string; right: number; total: number }[] | null;
  revisit: (topic: string) => RevisitLink[];
  notice?: string;
  answers?: ReactNode;
  actions: ReactNode;
}) {
  const right = topics?.reduce((s, t) => s + t.right, 0) ?? null;
  const total = topics?.reduce((s, t) => s + t.total, 0) ?? null;
  return (
    <section className="cv-result" aria-labelledby="result-title" data-exam-result="">
      <p className="cv-kick">{attempt}</p>
      <h2 className="cv-h1" id="result-title" tabIndex={-1}>
        {passed ? "You passed" : "Not passed this time"}
      </h2>
      <div role="status">
        {notice && (
          <p className="k-note k-note-warn" style={{ marginTop: 12 }}>
            {notice}
          </p>
        )}
      </div>
      <div className="cv-res">
        {percent !== null && <div className="cv-score">{percent}%</div>}
        <div className="cv-sdet">
          <div className={`cv-pass${passed ? "" : " no"}`}>
            <CvIcon name={passed ? "tick" : "again"} size={20} />
            {passed ? "Passed" : "Not passed"}
          </div>
          <div>
            {right !== null && total ? (
              <strong>
                {right} of {total} right.{" "}
              </strong>
            ) : null}
            The pass mark is {passMark}%
            {outcomeMarks.length > 0
              ? `, with ${outcomeMarks.length === 1 ? "an outcome" : `${outcomeMarks.length} outcomes`} needing a mark of ${outcomeMarks.length === 1 ? "its" : "their"} own`
              : ""}
            .
          </div>
          <div className="cv-small">{when}</div>
        </div>
      </div>
      {topics && topics.length > 0 && (
        <section className="cv-sec" aria-labelledby="topics-title">
          <h2 id="topics-title">{by === "outcome" ? "Your results by outcome" : "Your results by topic"}</h2>
          <ul className="cv-topics" data-topics="">
            {topics.map((t) => {
              const verdict = topicVerdict(t.right, t.total, passMark);
              const links = verdict === "revisit" ? revisit(t.name) : [];
              return (
                <li
                  key={t.name}
                  className={`cv-topic${verdict === "revisit" ? " weak" : ""}`}
                  data-topic={t.name}
                >
                  <div>
                    <h3>{t.name || "Other questions"}</h3>
                    {by === "outcome" &&
                      outcomeMarks
                        .filter((m) => m.outcome.trim().toLowerCase() === t.name.trim().toLowerCase())
                        .map((m) => (
                          <p key={m.outcome} className="cv-small" data-outcome-mark="">
                            Needs {m.mark}%
                          </p>
                        ))}
                    {verdict === "revisit" && <p className="cv-small">Worth going over</p>}
                  </div>
                  <div className="cv-pips" aria-hidden="true">
                    {Array.from({ length: Math.min(t.total, 20) }, (_, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: one mark for each question, in order.
                      <i key={i} className={i < t.right ? "" : "n"} />
                    ))}
                    <span>
                      {t.right} of {t.total}
                    </span>
                  </div>
                  <span className="sr-only">
                    {t.right} of {t.total} right.
                  </span>
                  <span className={`cv-verdict ${verdict}`}>
                    {verdict === "strong" && <CvIcon name="tick" size={16} />}
                    {verdict === "revisit" && <CvIcon name="look" size={16} />}
                    {verdict === "strong" ? "Strong" : verdict === "good" ? "Good" : "Go over this"}
                  </span>
                  {links.length > 0 && (
                    <div className="cv-revisit">
                      {links.map((l) => (
                        <Link key={l.title} to={l.to} className="cv-rv" data-revisit="">
                          <span className="cv-ri" aria-hidden="true">
                            <CvIcon name="doc" size={16} />
                          </span>
                          <span className="cv-rt">
                            <b>{l.title}</b>
                            <small>{l.where}</small>
                          </span>
                          <CvIcon name="next" size={20} />
                        </Link>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {topics.some((t) => topicVerdict(t.right, t.total, passMark) === "revisit") && (
            <p className="cv-small" style={{ marginTop: 12 }}>
              Going over a topic is up to you and doesn't change your result.
            </p>
          )}
        </section>
      )}
      {answers}
      <div className="cv-cact">{actions}</div>
    </section>
  );
}
