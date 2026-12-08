import { useEffect, useRef } from "react";
import { Form, Link } from "react-router";
import { CvIcon } from "~/components/course-view/icons";
import { Tag } from "~/components/kanati";
import { Term } from "~/components/term";
import { severityLabel } from "~/config/review-model";
import type { ReviewData } from "~/routes/admin/course-review";
import { PinNumber } from "./comments";
import type { Numbered } from "./places";

/**
 * The last step of a review (docs/features/course-reviews.md, "The decision"). For a reviewer who has not decided:
 * what they raised, an optional note, and where each reviewer stands; the two buttons are in the bottom bar, and
 * pressing one leads to a step that says what will happen and asks them to confirm, which sends this page's form.
 * For a reviewer who has decided, what they decided. For anyone else, and when the course is not in review, each
 * reviewer's decision or the last round's outcome.
 */

export const DECISION_FORM = "review-decision";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Each reviewer of the round shown with their decision, and the note they left with it: once the round has closed
 * every note shows, to everyone who can open the review; while it is open, only a reviewer's own.
 */
function Reviewers({ list }: { list: ReviewData["decisions"] }) {
  if (list.length === 0) return null;
  return (
    <section className="rv-sec" aria-labelledby="review-reviewers">
      <div className="rv-sh">
        <h2 id="review-reviewers">Reviewers</h2>
      </div>
      <ul className="rv-rows" data-reviewers="">
        {list.map((r) => (
          <li key={r.id} className="rv-srow">
            <span className="rv-nm">
              <b>{r.name || "Someone"}</b>
              {r.note && (
                <q className="rv-dnote" data-decision-note="">
                  {r.note}
                </q>
              )}
            </span>
            {r.decision === "approve" ? (
              <Tag tone="ok">Approved</Tag>
            ) : r.decision === "changes" ? (
              <Tag tone="warn">Asked for changes</Tag>
            ) : (
              <Tag>Not decided</Tag>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A decision pressed and not yet confirmed: which, and the note as it was written. */
export type Confirming = { intent: "approve" | "changes"; note: string };

export function Decision({
  data,
  mine,
  openComments,
  where,
  onFind,
  confirming,
  onCancel,
  checks,
  to,
}: {
  /** The pages the reviewer has ticked off, and those still to check (from round 2, those that changed). */
  checks: { done: number; total: number; left: { id: string; title: string }[]; changedOnly: boolean };
  /** The address of a step of the review. */
  to: (key: string) => { pathname: string; search: string };
  data: ReviewData;
  /** The reviewer's own open comments, in course order. */
  mine: Numbered[];
  openComments: number;
  /** The name of the page a comment is on. */
  where: (c: Numbered) => string;
  /** Shows a comment's place in the course. */
  onFind: (c: Numbered) => void;
  /** The decision waiting to be confirmed, if one has been pressed. */
  confirming: Confirming | null;
  /** Goes back from the confirm step with nothing decided. */
  onCancel: () => void;
}) {
  const { round, lastRound, me } = data;
  if (!round)
    return (
      <>
        <p className="cv-kick">Review</p>
        <h1 className="cv-h1" id="page-title">
          {lastRound?.outcome === "changes"
            ? `Changes asked for in round ${lastRound.number}`
            : lastRound?.outcome === "approved"
              ? `Approved in round ${lastRound.number}`
              : "Not in review"}
        </h1>
        <p className="cv-lead">
          {lastRound?.outcome === "changes" ? (
            `${plural(openComments, "comment")} ${openComments === 1 ? "is" : "are"} open. The course is in draft for the changes, and is sent for round ${lastRound.number + 1} from the course builder.`
          ) : lastRound?.outcome === "approved" ? (
            "Every reviewer approved. Earlier comments are kept here."
          ) : (
            <Term text={"This course is not in review. Comments from earlier rounds are kept here."} />
          )}
        </p>
        <Reviewers list={data.decisions} />
      </>
    );
  if (!me.isReviewer)
    return (
      <>
        <p className="cv-kick">Review · round {round.number}</p>
        <h1 className="cv-h1" id="page-title">
          The decision
        </h1>
        <p className="cv-lead">
          Each reviewer approves the course or asks for changes. When every reviewer has decided, the course
          is approved if all approved, or goes back to draft for the changes.
        </p>
        <Reviewers list={data.decisions} />
      </>
    );
  if (me.decided)
    return (
      <>
        <div className="rv-done" data-decided={me.decided}>
          <span className="rv-big" aria-hidden="true">
            <CvIcon name="tick" size={30} />
          </span>
          <p className="cv-kick">Review · round {round.number}</p>
          <h1 className="cv-h1" id="page-title">
            {me.decided === "approve" ? "You approved" : "You asked for changes"}
          </h1>
          <p className="rv-nx">
            When every reviewer has decided, the course is approved if all approved, or goes back to its
            designer as a draft for the changes. Your comments are kept with the course.
          </p>
        </div>
        <Reviewers list={data.decisions} />
      </>
    );
  return (
    <>
      {confirming && (
        <Confirm round={round} meId={me.id} confirming={confirming} mine={mine.length} onCancel={onCancel} />
      )}
      {/* What the reviewer chose from stays on the page, out of sight, so the note is sent with the decision and
          is as they left it if they go back. */}
      <div hidden={Boolean(confirming)}>
        <Choose
          round={round}
          decisions={data.decisions}
          mine={mine}
          where={where}
          onFind={onFind}
          named={!confirming}
          checks={checks}
          to={to}
          references={data.references.filter((r) => r.current && r.ownerId === me.id).length}
        />
      </div>
    </>
  );
}

/**
 * The step between pressing Approve or Ask for changes and deciding: what will happen, and the note that goes with
 * it. Nothing is decided until it is confirmed, as a decision cannot be taken back and the last reviewer's closes
 * the round. Focus moves to its heading; Escape goes back, as "Go back" in the bottom bar does.
 */
function Confirm({
  round,
  meId,
  confirming,
  mine,
  onCancel,
}: {
  round: NonNullable<ReviewData["round"]>;
  meId: string;
  confirming: Confirming;
  /** How many open comments of their own the reviewer has. */
  mine: number;
  onCancel: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const approve = confirming.intent === "approve";
  const others = round.reviewers.filter((r) => r.id !== meId);
  const left = others.filter((r) => !r.decision).length;
  const closes =
    approve && others.every((r) => r.decision === "approve")
      ? "You are the last reviewer to decide, so the round closes and the course is approved, ready to publish."
      : "You are the last reviewer to decide, so the round closes and the course goes back to its designer as a draft for the changes.";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape is a shortcut for "Go back" in the bottom bar.
    <div
      data-confirm={confirming.intent}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        onCancel();
      }}
    >
      <p className="cv-kick">Review · round {round.number} · nothing is decided yet</p>
      <h1 className="cv-h1" id="page-title" tabIndex={-1} ref={heading}>
        <Term text={approve ? "Approve this course?" : "Ask for changes to this course?"} />
      </h1>
      <section className="rv-sec" aria-labelledby="confirm-will">
        <div className="rv-sh">
          <h2 id="confirm-will">What happens when you confirm</h2>
        </div>
        <ul className="rv-will" data-confirm-will="">
          <li>
            {approve ? "Your approval" : "Your request for changes"} is recorded for round {round.number}
            {confirming.note ? ", with your note" : ""}.
          </li>
          <li>
            {left > 0 ? (
              `The round stays open until ${left === 1 ? "the other reviewer has" : `the other ${left} reviewers have`} decided.`
            ) : (
              <Term text={closes} />
            )}
          </li>
          {mine > 0 && (
            <li>
              Your {plural(mine, "open comment")} {mine === 1 ? "stays" : "stay"} with the course for its
              designer.
            </li>
          )}
          <li>Once confirmed, your decision cannot be changed in this round.</li>
        </ul>
      </section>
      <section className="rv-sec" aria-labelledby="confirm-note">
        <div className="rv-sh">
          <h2 id="confirm-note">Your note</h2>
        </div>
        {confirming.note ? (
          <blockquote className="rv-note" data-confirm-note="">
            {confirming.note}
          </blockquote>
        ) : (
          <p className="rv-empty" data-confirm-note="">
            You wrote no note.
          </p>
        )}
      </section>
    </div>
  );
}

/** What a reviewer decides from: what they raised, the note's box and where each reviewer stands. */
function Choose({
  round,
  mine,
  where,
  onFind,
  named,
  checks,
  to,
  references,
  decisions,
}: {
  round: NonNullable<ReviewData["round"]>;
  decisions: ReviewData["decisions"];
  mine: Numbered[];
  where: (c: Numbered) => string;
  onFind: (c: Numbered) => void;
  /** Whether its heading names the page: not while the confirm step is shown in its place. */
  named: boolean;
  checks: { done: number; total: number; left: { id: string; title: string }[]; changedOnly: boolean };
  to: (key: string) => { pathname: string; search: string };
  /** How many references the reviewer has added to the round. */
  references: number;
}) {
  const must = mine.filter((c) => c.severity === "must").length;
  const left = checks.left;
  return (
    <>
      <p className="cv-kick">Review · round {round.number}</p>
      <h1 className="cv-h1" id={named ? "page-title" : undefined}>
        Your decision
      </h1>
      {/* What the reviewer checked and raised, in figures (decision 0057). */}
      <div className="rv-tiles" data-decision-tiles="">
        <div className="rv-tl">
          <b className="tabular-nums">
            {checks.done}
            <small>of {checks.total}</small>
          </b>
          <span>Pages checked</span>
        </div>
        <div className="rv-tl">
          <b className="tabular-nums">{must}</b>
          <span>Must fix, still open</span>
        </div>
        <div className="rv-tl">
          <b className="tabular-nums">{mine.length - must}</b>
          <span>{mine.length - must === 1 ? "Suggestion" : "Suggestions"}</span>
        </div>
        <div className="rv-tl">
          <b className="tabular-nums">{references}</b>
          <span>{references === 1 ? "Reference from you" : "References from you"}</span>
        </div>
      </div>
      {left.length > 0 && left[0] && (
        <div className="rv-warn" data-not-checked={left.length}>
          <span>
            <b>{plural(left.length, checks.changedOnly ? "changed page" : "page")} not checked:</b>{" "}
            {left
              .slice(0, 6)
              .map((p) => p.title)
              .join(", ")}
            {left.length > 6 ? ` and ${left.length - 6} more` : ""}. You can still decide.
          </span>
          <Link className="cv-tbtn" to={to(left[0].id)}>
            Go to it<span className="sr-only">: {left[0].title}</span>
          </Link>
        </div>
      )}
      <section className="rv-sec" aria-labelledby="review-raised">
        <div className="rv-sh">
          <h2 id="review-raised">What you raised</h2>
        </div>
        {mine.length === 0 ? (
          <p className="rv-empty" data-raised="0">
            You have no open comments.
          </p>
        ) : (
          <ul className="rv-raised" data-raised={mine.length}>
            {mine.map((c) => (
              <li key={c.id}>
                <button type="button" className="rv-drow" onClick={() => onFind(c)}>
                  <PinNumber c={c} named />
                  <span className="rv-dt" data-shortened="">
                    {c.text || c.suggestion || c.label || "Comment"}
                  </span>
                  <em>
                    {where(c)} · {severityLabel(c.severity)}
                  </em>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Form method="post" id={DECISION_FORM} className="rv-sec">
        <div className="rv-sh">
          <h2>
            <label htmlFor="decision-note">A note with your decision (optional)</label>
          </h2>
        </div>
        <textarea
          id="decision-note"
          name="note"
          maxLength={1000}
          rows={3}
          className="k-field"
          placeholder="Anything that does not belong to one place in the course."
        />
      </Form>
      <Reviewers list={decisions} />
    </>
  );
}
