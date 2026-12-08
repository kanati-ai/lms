import { GaugeFigure, RingFigure } from "~/components/dash-figures";
import {
  DetailFigure,
  DetailFigures,
  DetailPage,
  DetailSection,
  DetailSummary,
} from "~/components/detail-parts";
import { Avatar, PhoneHead, Tag } from "~/components/kanati";
import type { attemptDetail } from "~/server/person.server";

/**
 * An attempt's place in the trail under the top bar (decision 0026): after the person's Performance tab, which
 * lists their attempts. `personPage` is the person's own page.
 */
export const attemptTrail = (
  d: { person: { id: string; name: string }; attempt: { number: number } } | undefined,
  personPage: (id: string) => string,
) =>
  d
    ? {
        path: [{ label: d.person.name, to: `${personPage(d.person.id)}?tab=performance` }],
        name: `Attempt ${d.attempt.number}`,
      }
    : undefined;

/** An attempt's name, in the top bar and in a phone's own heading. */
export const attemptName = (d: { person: { name: string }; attempt: { number: number } }) =>
  `${d.person.name}: attempt ${d.attempt.number}`;

/**
 * When an attempt was handed in, as "25 Nov 2026, 07:45". The date and the time are written separately: the joined
 * styles put "at" or a comma between them depending on the version of the browser or the server, and the page drawn
 * on the server must read the same as the one drawn in the browser.
 */
const handedInAt = (iso: string) => {
  const d = new Date(iso);
  const zone = { timeZone: "Europe/London" } as const;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", ...zone })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...zone })}`;
};

/** The one quiet line about an attempt beside its name in the top bar. */
export const attemptLine = (a: { handedIn: string | null; passed: boolean | null }) =>
  `${a.handedIn ? `Handed in ${handedInAt(a.handedIn)}` : "Not handed in"} · ${a.passed ? "Passed" : "Not passed"}`;

/** Exactly the questions one attempt was given, the person's answers, the right answers and the marks. */
export function AttemptView({
  person,
  attempt: a,
}: {
  person: { id: string; name: string };
  attempt: NonNullable<Awaited<ReturnType<typeof attemptDetail>>>;
}) {
  const right = a.questions.filter((q) => q.correct).length;
  const marked = a.questions.length > 0 && !a.open;
  return (
    <DetailPage narrow>
      <PhoneHead title={attemptName({ person, attempt: a })} sub={attemptLine(a)} />
      <DetailSummary
        label="About this attempt"
        mark={<Avatar name={person.name} />}
        lines={<p>{person.name}</p>}
        facts={[
          {
            name: "Result",
            value: a.passed ? <Tag tone="ok">Passed</Tag> : <Tag tone="bad">Not passed</Tag>,
          },
          { name: "Handed in", value: a.handedIn ? handedInAt(a.handedIn) : "Not handed in" },
          ...(a.flag ? [{ name: "Flag", value: <Tag tone="warn">Flagged</Tag> }] : []),
        ]}
      />
      <DetailFigures>
        <DetailFigure label="Score">
          <GaugeFigure percent={a.percent} label={a.percent === null ? "No score" : `${a.percent}%`}>
            {a.percent ?? "–"}%
          </GaugeFigure>
        </DetailFigure>
        {marked && (
          <DetailFigure label="Questions right" value={right} small={`of ${a.questions.length}`}>
            <RingFigure
              percent={(right / a.questions.length) * 100}
              label={`${right} of ${a.questions.length} right`}
            />
          </DetailFigure>
        )}
      </DetailFigures>
      {a.flag && (
        <div className="k-note k-note-warn space-y-1">
          <p className="font-semibold">
            Flagged for a person to look at ({FLAG_STATUS[a.flag.status] ?? a.flag.status}). A flag is a
            reason to look, not a finding.
          </p>
          <ul className="list-disc pl-5">
            {a.flag.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {a.flag.note && <p>Note: {a.flag.note}</p>}
        </div>
      )}
      {a.record.recorded && (
        <DetailSection id="record-h" title="What happened during this attempt">
          <ol className="k-dp-rows">
            <li>
              <span>Started</span>
              <span className="k-dim">{time(a.record.started)}</span>
            </li>
            {a.record.events.map((e, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: events can repeat at the same moment.
              <li key={i} className={WARN.has(e.kind) ? "font-semibold" : ""}>
                <span>{describeEvent(e)}</span>
                <span className="font-normal k-dim">{time(e.at)}</span>
              </li>
            ))}
            {a.record.handedIn && (
              <li>
                <span>Handed in</span>
                <span className="k-dim">{time(a.record.handedIn)}</span>
              </li>
            )}
          </ol>
          <p className="k-dp-p pt-2">{summary(a.record.events)}</p>
        </DetailSection>
      )}
      {a.questions.length === 0 && !a.open && (
        <p className="k-note" data-attempt-no-answers="">
          The questions and answers for this attempt are no longer kept, only its result. They are cleared
          after the time set under Data retention.
        </p>
      )}
      {a.questions.length > 0 && (
        <DetailSection id="questions-h" title="Questions and answers">
          <ol className="k-dp-rows">
            {a.questions.map((q) => (
              <li key={q.n} className="k-dp-row-full">
                <div className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      Question {q.n}
                      {q.topic ? <span className="font-normal text-(--ink2)"> · {q.topic}</span> : null}
                    </h3>
                    {a.open ? null : q.correct ? <Tag tone="ok">Right</Tag> : <Tag tone="bad">Not right</Tag>}
                  </div>
                  <p>{q.text}</p>
                  <p>
                    <span className="font-semibold">Their answer:</span> {q.answer}
                  </p>
                  {a.open ? (
                    <p className="text-(--ink2)" data-attempt-open="">
                      Not handed in yet: the right answer and the mark are shown once it is.
                      {q.seconds !== null ? ` ${Math.round(q.seconds)} s on this question so far.` : ""}
                    </p>
                  ) : (
                    <>
                      <p>
                        <span className="font-semibold">Right answer:</span> {q.right}
                      </p>
                      <p className="text-(--ink2)">
                        {q.correct ? "Right" : "Not right"}: {q.score} of {q.points}{" "}
                        {q.points === 1 ? "point" : "points"}
                        {q.seconds !== null ? ` · ${Math.round(q.seconds)} s on this question` : ""}
                      </p>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </DetailSection>
      )}
    </DetailPage>
  );
}

const FLAG_STATUS: Record<string, string> = {
  review: "to review",
  "no-action": "reviewed, no action",
  retake: "free retake offered",
};
const WARN = new Set(["left-page", "left-fullscreen", "paste", "paste-blocked", "reopened"]);
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Europe/London",
  });
const secs = (n: number | null) =>
  n === null
    ? ""
    : n >= 60
      ? ` for ${Math.floor(n / 60)} min ${Math.round(n % 60)} s`
      : ` for ${Math.round(n)} s`;

function describeEvent(e: { kind: string; seconds: number | null; question: number }) {
  const q = e.question ? ` (question ${e.question})` : "";
  switch (e.kind) {
    case "started":
      return "Exam page opened";
    case "started-fullscreen":
      return "Exam page opened in full screen";
    case "left-page":
      return "Left the exam page";
    case "returned":
      return `Came back${secs(e.seconds)}`.replace("Came back for", "Came back after");
    case "left-fullscreen":
      return "Left full screen";
    case "entered-fullscreen":
      return "Went back to full screen";
    case "paste":
      return `Pasted text${q}`;
    case "paste-blocked":
      return `Tried to paste (blocked)${q}`;
    case "reopened":
      return "Reopened or reloaded the exam (answers kept)";
    default:
      return e.kind;
  }
}

function summary(events: { kind: string; seconds: number | null }[]) {
  const n = (k: string) => events.filter((e) => e.kind === k).length;
  const away = events.filter((e) => e.kind === "returned").reduce((t, e) => t + (e.seconds ?? 0), 0);
  return [
    `Left the page ${n("left-page")} time${n("left-page") === 1 ? "" : "s"}${away ? ` (${Math.round(away)} s in all)` : ""}`,
    `left full screen ${n("left-fullscreen")} time${n("left-fullscreen") === 1 ? "" : "s"}`,
    `${n("paste") + n("paste-blocked")} paste${n("paste") + n("paste-blocked") === 1 ? "" : "s"}`,
    `${n("reopened")} reload${n("reopened") === 1 ? "" : "s"}`,
  ].join(" · ");
}
