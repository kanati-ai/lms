import { Form, Link, useNavigation } from "react-router";
import { RingFigure } from "~/components/dash-figures";
import { DetailFigure, DetailFigures, DetailPage } from "~/components/detail-parts";
import { CardHead, PhoneHead, Tag } from "~/components/kanati";
import { ScrollBox, wideTable as t } from "~/components/report-view";
import { Term } from "~/components/term";
import type { listFlags, mostShown } from "~/server/integrity.server";

/** The Exam integrity report (docs/features/exam-integrity.md): flagged attempts, reviews and the questions shown most. */

const STATUS = {
  review: ["To review", "warn"],
  "no-action": ["No action", "plain"],
  retake: ["Free retake offered", "ok"],
} as const;

export function IntegrityReport({
  title,
  tabs,
  flags,
  shown,
  attemptLink,
  canReview,
  reviewing,
  actionData,
  barTitle = false,
}: {
  title: string;
  tabs: { to: string; label: string; current?: boolean }[];
  flags: Awaited<ReturnType<typeof listFlags>>;
  shown: Awaited<ReturnType<typeof mostShown>>;
  attemptLink: (f: { userId: string; attemptId: string }) => string;
  canReview: boolean;
  reviewing: string;
  actionData?: { message: string; error: boolean };
  /**
   * The page's route names it in the top bar (`frame.title: "heading"`), so the title is shown here for
   * phones only. Without it the page shows the title as its own main heading.
   */
  barTitle?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  const chosen = flags.find((f) => f.attemptId === reviewing);
  const count = (status: keyof typeof STATUS) => flags.filter((f) => f.status === status).length;
  return (
    <DetailPage wide>
      {barTitle ? (
        <PhoneHead title={title} sub="Exam integrity" />
      ) : (
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      )}
      <nav aria-label="Reports" className="k-seg flex-wrap">
        {tabs.map((tab) => (
          <Link key={tab.to} to={tab.to} aria-current={tab.current ? "page" : undefined}>
            {tab.label}
          </Link>
        ))}
      </nav>
      <DetailFigures>
        <DetailFigure label="Flagged attempts" value={flags.length} />
        <DetailFigure label="To review" value={count("review")} small={`of ${flags.length}`}>
          {flags.length > 0 && (
            <RingFigure
              percent={(count("review") / flags.length) * 100}
              label={`${count("review")} of ${flags.length} to review`}
            />
          )}
        </DetailFigure>
        <DetailFigure label="Free retakes offered" value={count("retake")} />
      </DetailFigures>
      {actionData?.message && (
        <p
          role={actionData.error ? "alert" : "status"}
          className={`k-note ${actionData.error ? "k-note-bad" : "k-note-ok"}`}
        >
          {actionData.message}
        </p>
      )}
      <section aria-labelledby="flags-h" className="k-card k-tablecard">
        <CardHead
          id="flags-h"
          title="Flagged attempts"
          sub="Attempts the answer-pattern checks flagged for a person to look at. A flag is a reason to look, not a finding: it never changes a result, is never shown to the candidate on the site (a free retake is offered without saying why) and is never sent to another system."
        />
        {flags.length === 0 ? (
          <p className="k-empty">No attempts have been flagged.</p>
        ) : (
          <ScrollBox label="Flagged attempts table" className="mt-2">
            <table className={`${t.table} min-w-[860px]`}>
              <caption className="sr-only">Flagged attempts</caption>
              <thead>
                <tr>
                  {["Attempt", "Exam", "Score", "Why it was flagged", "Status"].map((h) => (
                    <th key={h} scope="col" className={t.th}>
                      {h}
                    </th>
                  ))}
                  <th scope="col" className={t.th}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {flags.map((f) => (
                  <tr key={f.attemptId} className={t.tr}>
                    <td className={t.td}>
                      <span className="font-semibold">{f.name}</span>, attempt {f.attempt}
                      {f.handedIn && (
                        <span className="k-em2 block">
                          {new Date(f.handedIn).toLocaleString("en-GB", {
                            dateStyle: "medium",
                            timeStyle: "short",
                            timeZone: "Europe/London",
                          })}
                        </span>
                      )}
                    </td>
                    <td className={t.td}>{f.exam}</td>
                    <td className={t.td}>{f.score ?? "–"}%</td>
                    <td className={t.td}>
                      <ul className="flex flex-wrap gap-1">
                        {f.reasons.map((r) => (
                          <li key={r} className="k-tag k-tag-warn whitespace-normal">
                            {r}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className={t.td}>
                      <Tag tone={STATUS[f.status][1]} dot>
                        {STATUS[f.status][0]}
                      </Tag>
                    </td>
                    <td className={`${t.td} text-right whitespace-nowrap`}>
                      <Link to={attemptLink(f)} className="k-lnk mr-3">
                        Record and answers<span className="sr-only"> for {f.name}</span>
                      </Link>
                      {canReview && (
                        <Link to={`?review=${f.attemptId}`} className="k-pill">
                          Review
                          <span className="sr-only">
                            {" "}
                            {f.name}, attempt {f.attempt}
                          </span>
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        )}
        {canReview && chosen && (
          <Form method="post" className="mt-2 border-t border-(--hair2)" key={chosen.attemptId}>
            <div className="k-cb space-y-2 pt-4">
              <h2 className="k-ct">
                Review: {chosen.name}, attempt {chosen.attempt}
              </h2>
              <input type="hidden" name="attemptId" value={chosen.attemptId} />
              <label htmlFor="review-note" className="k-label">
                Note (seen by administrators only)
              </label>
              <input
                id="review-note"
                name="note"
                maxLength={2000}
                defaultValue={chosen.note}
                className="k-field max-w-xl"
              />
              <p className="k-hint max-w-2xl">
                A free retake adds an attempt drawn from questions the person has not seen, and tells them a
                retake is available. Their result stands unless they choose to retake. Every review is in the
                audit log.
              </p>
            </div>
            <div className="k-cf">
              <button
                type="submit"
                name="outcome"
                value="no-action"
                className="k-btn k-btn-alt"
                disabled={busy}
              >
                No action
              </button>
              <button
                type="submit"
                name="outcome"
                value="retake"
                className="k-btn k-btn-pri"
                disabled={busy || chosen.status === "retake"}
              >
                Offer a free retake on a different paper
              </button>
            </div>
          </Form>
        )}
      </section>
      <section aria-labelledby="shown-h" className="k-card k-tablecard">
        <CardHead
          id="shown-h"
          title="Questions shown most often"
          sub="Questions shown very often, or almost always answered right, are worth replacing."
        />
        {shown.length === 0 ? (
          <p className="k-empty">
            <Term text={"No exam questions have been shown yet."} />
          </p>
        ) : (
          <ScrollBox label="Questions shown most often table" className="mt-2">
            <table className={`${t.table} min-w-[620px]`}>
              <caption className="sr-only">Questions shown most often in exams</caption>
              <thead>
                <tr>
                  {["Question", "Topic", "Shown", "Answered right"].map((h) => (
                    <th key={h} scope="col" className={t.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((q) => (
                  <tr key={q.id} className={t.tr}>
                    <td className={t.td}>{q.text}</td>
                    <td className={t.td}>{q.topic || "–"}</td>
                    <td className={t.td}>{q.shown}</td>
                    <td className={t.td}>{q.rightPercent === null ? "–" : `${q.rightPercent}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        )}
      </section>
    </DetailPage>
  );
}
