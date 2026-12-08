import "~/review-stage.css";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { HelpHint } from "~/components/help-hint";
import { Avatar } from "~/components/kanati";
import { Sure } from "~/components/review/sure";
import { Term } from "~/components/term";
import { outcomesOf, type StageCheck, type StageKey } from "~/config/course-stages";
import { courseTimeWords } from "~/config/course-view";
import { REVIEW_RULES, RULE_CHOICES } from "~/config/review-rule";
import { APPROVER_BRIEF_CHARS, checkedWords, thenWords } from "~/config/review-stage";
import type { FeedbackReviewer, FeedbackThread } from "~/server/review-feedback.server";
import { useBuilder } from "./context";
import { fixPlace } from "./describe";
import { DesignPanel, openPanelOn } from "./design-panel";
import { Work } from "./frame";
import { BIcon } from "./icons";
import { jumpWhenShown, PUBLISH_FIX_PLACE } from "./stage-work";

/**
 * Review (docs/features/course-builder.md, "Review"; decision 0075): the designer's command centre for a course's
 * review, round by round. The rounds and where this one has got to, the site's rule, what is left to put right before
 * sending, who reviews it and who signs it off, Claude's summary of the round, the final approver's brief, and each
 * reviewer with their comments as a conversation and Remind, Replace and Withdraw, every one asked first. Questions to
 * a reviewer wait in a tray and go to them in one message.
 */

const DECISION: Record<string, { text: string; tone: string }> = {
  approve: { text: "Approved", tone: "ok" },
  changes: { text: "Changes asked for", tone: "warn" },
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });
const short = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ReviewStage() {
  const b = useBuilder();
  const { doc, data, checks } = b;
  const course = data.course;
  const review = data.review;
  const fb = data.feedback;
  const open = checks.filter((c) => !c.ok);
  const ready = open.length === 0;
  const all = doc.modules.flatMap((m) => m.items);
  // The course's one time, as learners are told it (decision 0083).
  const time = courseTimeWords(doc);
  // The list is grouped by where things are put right on the screens as they now are (decision 0076): the course home,
  // the modules and their items on Design, and who can take the course on Publish. Each line to put right names its
  // place: the item by name and module, a module by number, the course home.
  const groups: { key: string; label: string; stages: StageKey[]; fine: string }[] = [
    {
      key: "home",
      label: "Course home",
      stages: ["brief"],
      fine: `Complete, with ${outcomesOf(doc).length} ${outcomesOf(doc).length === 1 ? "outcome" : "outcomes"}`,
    },
    {
      key: "modules",
      label: "Modules",
      stages: ["outline"],
      fine: `${doc.modules.length} ${doc.modules.length === 1 ? "module" : "modules"}, ${all.length} ${
        all.length === 1 ? "item" : "items"
      }${time ? `, ${time}` : ""}`,
    },
    {
      key: "items",
      label: "Items",
      stages: ["content", "test"],
      fine: `Every page, video, document and package is in place, with descriptions, captions and transcripts. ${
        all.some((i) => i.kind === "exam" || i.kind === "check")
          ? "Every knowledge check and exam has its questions."
          : "This course has no test, and does not need one."
      }`,
    },
    { key: "who", label: "Who can take it", stages: ["publish"], fine: "Who can take the course is set" },
  ];
  const saved = b.saveStatus.kind === "saved";
  const fix = (c: StageCheck) => (
    <button
      type="button"
      className="k-pill"
      aria-label={`Fix: ${c.text}`}
      onClick={() => {
        b.go({
          stage: c.fix.stage,
          item: c.fix.item ?? null,
          part: c.fix.part ?? null,
          block: c.fix.block ?? null,
        });
        if (c.fix.stage === "publish") jumpWhenShown(PUBLISH_FIX_PLACE);
      }}
    >
      Fix
    </button>
  );
  const latest = fb?.latest ?? null;

  // Every comment in full, under Review's Feedback tab: its words or suggested wording, Must fix, its label and files.
  const comments = (
    <div className="b-pb" data-review-comments="">
      {review.comments.length === 0 ? (
        <p className="b-note">No open comments.</p>
      ) : (
        review.comments.map((c) => (
          <div key={c.id} className="b-cm" data-builder-comment={c.n}>
            <div className="b-who">
              <b>
                {c.n}. {c.author}
              </b>
              <span>{c.where}</span>
            </div>
            {(c.mustFix || c.label || c.suggestion !== null) && (
              <p className="b-cmt">
                {c.mustFix && <span className="b-tag must">Must fix</span>}
                {c.label && <span className="b-tag">{c.label}</span>}
                {c.suggestion !== null && <span className="b-tag">Suggested edit</span>}
              </p>
            )}
            {c.suggestion !== null ? (
              <p className="b-sg" data-builder-suggestion="">
                {c.was && (
                  <>
                    <span className="b-sgk">Now</span> <del>{c.was}</del>{" "}
                  </>
                )}
                <span className="b-sgk">Suggested</span> <ins>{c.suggestion}</ins>
              </p>
            ) : (
              c.quote && <q className="b-cq">{c.quote}</q>
            )}
            {c.text && <p className="b-cmx">{c.text}</p>}
            {(c.carries || c.replies > 0) && (
              <p className="b-hint">
                {[c.carries, c.replies > 0 ? `${c.replies} ${c.replies === 1 ? "reply" : "replies"}` : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
        ))
      )}
      {!course.isTemplate && (
        <div className="b-send">
          <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/review`}>
            Read and answer comments
          </Link>
        </div>
      )}
    </div>
  );

  return (
    // One main column, as the agreed design has it (the rounds, the rule, who reviews and signs off, the briefs and each
    // reviewer's progress), with the Design screen's Checks, Comments and Claude beside it (decision 0076) and no
    // library on the left.
    <Work toolbar={false} panel={<DesignPanel at="review" feedback={comments} />}>
      <span hidden data-one-column="" />
      {!course.isTemplate && fb && <Rounds />}
      {!course.isTemplate && <RuleLine />}

      {course.state === "draft" && (
        <>
          <p className={`b-banner rs-notready${ready ? " ok" : ""}`} id="review-ready" data-ready="">
            {ready ? (
              <strong>Ready to send for review.</strong>
            ) : (
              <>
                <strong>
                  {open.length} {open.length === 1 ? "thing" : "things"} to fix before sending for review.
                </strong>{" "}
                See the Checks tab on the Design screen.{" "}
                <button
                  type="button"
                  className="k-pill"
                  onClick={() => b.go({ stage: "outline", item: null })}
                >
                  Go to Checks
                </button>
                <HelpHint id="builder.ready" />
              </>
            )}
          </p>
          {/* The same list as Checks, by place and each with Fix, for anyone who wants it here: closed until asked for,
              so the stage stays one column of rounds and reviewers (decision 0086). */}
          <details className="rs-left" data-ready-list="">
            <summary>{ready ? "See what was checked" : "Show them here"}</summary>
            <ul className="b-chks" aria-label="Ready-to-publish checks">
              {groups.map((g) => {
                const mine = open.filter((c) => g.stages.includes(c.fix.stage));
                if (mine.length === 0)
                  return (
                    <li key={g.key} className="b-chk" data-ready-place={g.key}>
                      <BIcon name="done" size={20} />
                      <div className="b-t">
                        <b>{g.label}</b>
                        <span>
                          <span className="sr-only">Done: </span>
                          {g.fine}
                        </span>
                      </div>
                    </li>
                  );
                return mine.map((c) => (
                  <li
                    key={`${g.key}-${c.text}-${c.fix.item ?? c.fix.part ?? ""}`}
                    className="b-chk no"
                    data-ready-place={g.key}
                  >
                    <BIcon name="warn" size={20} />
                    <div className="b-t">
                      <b>{fixPlace(c.fix, doc)}</b>
                      <span>
                        <span className="sr-only">To do: </span>
                        {c.text}
                      </span>
                    </div>
                    {fix(c)}
                  </li>
                ));
              })}
              <li className={`b-chk${b.statuses.look === "done" ? "" : " no"}`}>
                <BIcon name={b.statuses.look === "done" ? "done" : "info"} size={20} />
                <div className="b-t">
                  <b>Cover and icon</b>
                  <span>
                    {doc.details.icon === null
                      ? "The course uses an automatic icon. You can choose an icon in “Cover and icon” (optional)."
                      : "The course has its own icon and cover"}
                  </span>
                </div>
                {doc.details.icon === null && (
                  <button type="button" className="k-pill" onClick={() => b.go({ stage: "look" })}>
                    Open Cover and icon
                  </button>
                )}
              </li>
            </ul>
          </details>
        </>
      )}

      {!course.isTemplate && (
        <section className="b-grp b-flush" id="review-reviewers" aria-labelledby="review-reviewers-h">
          <div className="b-ctop">
            <div className="b-t">
              <h2 id="review-reviewers-h" className="b-h">
                Reviewers for this course
              </h2>
              <span>
                {latest
                  ? `Round ${latest.number}, sent ${day(latest.sentAt)}${latest.open ? `, due ${day(latest.dueAt)}` : ""}`
                  : "Not sent for review yet"}
              </span>
            </div>
            {latest && (
              <Link className="k-btn k-btn-alt k-btn-sm" to={`/admin/courses/${course.id}/review/report`}>
                Review report
              </Link>
            )}
          </div>
          {course.state === "draft" && review.lastOutcome === "changes" && (
            <p className="b-banner" style={{ margin: "10px 0 0" }}>
              <strong>Changes asked for in round {review.nextRound - 1}.</strong> {review.openComments}{" "}
              comment
              {review.openComments === 1 ? " is" : "s are"} open.{" "}
              <Link to={`/admin/courses/${course.id}/review`}>See the comments</Link>
            </p>
          )}
          {latest?.signoff === "returned" && (
            <p className="b-banner" style={{ margin: "10px 0 0" }} data-sent-back="">
              <strong>Sent back by the final approver.</strong> {latest.signoffNote}
            </p>
          )}
          <div className="b-sec">
            {course.state === "draft" &&
              (data.canManage ? (
                <SendForReview ready={ready} saved={saved} />
              ) : (
                <p className="b-note">Only users who can edit courses can send this course for review.</p>
              ))}
            {course.state !== "draft" && data.reviewRule === "signoff" && <ApproverPick />}
            {course.state === "in_review" && (
              <div className="b-send">
                {(data.canReview || data.canManage) && (
                  <Link className="k-btn k-btn-alt" to={`/admin/courses/${course.id}/review`}>
                    Open the review
                  </Link>
                )}
                {data.canManage && (
                  <Sure
                    label="Take out of review"
                    buttonClass="k-btn k-btn-alt"
                    title="Take the course out of review?"
                    confirm="Take it out of review"
                    intent="withdraw"
                    Form={b.act.Form}
                  >
                    <p>
                      This ends round {latest?.number ?? review.nextRound - 1} now, before every reviewer has
                      finished, and makes the course a draft again so you can change it. Comments made so far
                      are kept. The reviewers are not emailed about it. Send it again to start a new round.
                    </p>
                  </Sure>
                )}
              </div>
            )}
            {course.state === "approved" && (
              <>
                <p className="b-note">
                  {course.publishOpen ? (
                    <>
                      <b>Approved.</b> You can publish the course on the Publish stage. To make changes first,
                      return the course to draft. The course will then need approval again.
                    </>
                  ) : (
                    <>
                      <b>Approved by every reviewer.</b> {course.publishWhy}
                    </>
                  )}
                </p>
                <div className="b-send">
                  <button
                    type="button"
                    className="k-btn k-btn-alt"
                    onClick={() => b.go({ stage: "publish" })}
                  >
                    Go to Publish
                  </button>
                  {data.canManage && (
                    <b.act.Form method="post">
                      <input type="hidden" name="intent" value="return" />
                      <button type="submit" className="k-btn k-btn-alt">
                        Return to draft
                      </button>
                    </b.act.Form>
                  )}
                </div>
              </>
            )}
            {claudeHint(b.claude.state?.drafts.length ?? 0)}
          </div>
        </section>
      )}

      {!course.isTemplate && latest && data.canManage && <ClaudeSummary />}
      {!course.isTemplate && latest && data.canManage && <ApproverBrief />}
      {!course.isTemplate && fb && fb.reviewers.length + fb.left.length > 0 && <ByReviewer />}
    </Work>
  );
}

const claudeHint = (waiting: number) =>
  waiting > 0 ? (
    <p className="b-hint" style={{ marginTop: 10 }}>
      {waiting} {waiting === 1 ? "draft from Claude is" : "drafts from Claude are"} still waiting for you.
      Keep or discard {waiting === 1 ? "it" : "them"} before the course goes for review: a course in review
      cannot take drafts.
    </p>
  ) : null;

/** The rounds so far and where the latest has got to, with how rounds work. */
function Rounds() {
  const { data } = useBuilder();
  const fb = data.feedback;
  if (!fb) return null;
  const latest = fb.latest;
  const signoff = data.reviewRule === "signoff";
  const steps = ["Sent", "Reviewing", "Back with you", signoff ? "Final sign-off" : "Next round or publish"];
  const at = !latest
    ? -1
    : latest.open
      ? 1
      : latest.outcome !== "approved" || latest.signoff === "returned"
        ? 2
        : 3;
  return (
    <section className="b-grp b-flush" id="review-rounds" aria-labelledby="review-rounds-h">
      <div className="b-ctop">
        <div className="b-t">
          <h2 id="review-rounds-h" className="b-h">
            Rounds
          </h2>
          <span>{latest ? `${plural(fb.rounds.length, "round")} so far` : "No rounds yet"}</span>
        </div>
      </div>
      <ol className="rs-tl" data-rounds="">
        {fb.rounds.map((r) => {
          const current = latest?.number === r.number;
          const words = r.open
            ? "in review"
            : r.outcome === "approved"
              ? r.signoff === "signed"
                ? "approved and signed off"
                : r.signoff === "returned"
                  ? "approved, sent back at sign-off"
                  : "approved"
              : r.outcome === "withdrawn"
                ? "taken out of review"
                : "changes asked for";
          return (
            <li key={r.number} className={`rs-tlr${current ? " cur" : ""}`} data-round={r.number}>
              <b>Round {r.number}</b>
              <span>
                Sent {short(r.sentAt)} · {words}
                {r.comments
                  ? ` · ${plural(r.comments, "comment")}, ${r.done === r.comments ? "all done" : `${r.done} done`}`
                  : ""}
              </span>
              {current && (
                <ol className="rs-strip" aria-label={`Where round ${r.number} has got to`}>
                  {steps.map((s, i) => (
                    <li
                      key={s}
                      className={i < at ? "on" : i === at ? "on now" : ""}
                      aria-current={i === at ? "step" : undefined}
                    >
                      {s}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
        <li className="rs-tlr next">
          <b>Then</b>
          <span data-rounds-then="">{thenWords(latest, signoff)}</span>
        </li>
      </ol>
      <ul className="rs-rules">
        <li>A review round covers one version of the course. That version is locked during the review.</li>
        <li>The round ends when every reviewer has finished, or when you take the course out of review.</li>
        <li>In the next round, reviewers see what changed and how each comment was answered.</li>
        <li>A comment is resolved when you edit the block it refers to, or when you resolve it.</li>
        {signoff && (
          <li>
            When every reviewer approves, the final approver signs off the version. The Publish stage then
            unlocks.
          </li>
        )}
      </ul>
    </section>
  );
}

/** The site's rule in a line, with a pop-up that sets out all three. */
function RuleLine() {
  const { data } = useBuilder();
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const rule = data.reviewRule;
  return (
    <section
      className="b-grp rs-rule"
      aria-label="What this course needs before it is published"
      data-rule={rule}
    >
      <div className="b-t">
        <b>{RULE_CHOICES[rule].says}</b>
        <span className="b-hint">Set by an administrator.</span>
      </div>
      <button
        ref={opener}
        type="button"
        className="k-btn k-btn-alt k-btn-sm"
        aria-haspopup="dialog"
        onClick={() => ref.current?.showModal()}
      >
        See the rule
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a click on the dimmed page; the keyboard closes it with Escape. */}
      <dialog
        ref={ref}
        className="k-dlg"
        aria-labelledby="rule-h"
        data-rule-pop=""
        onClose={() => opener.current?.focus()}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="k-dlg-in">
          <div aria-hidden="true" className="k-dlg-grab" />
          <span className="b-hint">Settings · Review and sign-off</span>
          <h2 id="rule-h" className="k-dlg-h">
            Before a course is published
          </h2>
          <ul className="rs-choices">
            {REVIEW_RULES.map((r) => (
              <li key={r} aria-current={r === rule ? "true" : undefined}>
                {r === rule ? (
                  <BIcon name="tick" size={16} />
                ) : (
                  <span className="rs-dot" aria-hidden="true" />
                )}
                <span>
                  <b>
                    {RULE_CHOICES[r].label}
                    {r === rule && <span className="sr-only"> (this site's rule)</span>}
                  </b>
                  <small>{RULE_CHOICES[r].hint}</small>
                </span>
              </li>
            ))}
          </ul>
          <p className="b-hint">
            This rule applies to every course on the site and is checked again at publishing.
            {data.canSettings ? " Change the rule in Settings > Review and sign-off." : ""}
          </p>
          <div className="k-dlg-f">
            {data.canSettings && (
              <Link className="k-btn k-btn-alt" to="/admin/review-rules">
                Open Review and sign-off
              </Link>
            )}
            <button type="button" className="k-btn k-btn-pri" onClick={() => ref.current?.close()}>
              Done
            </button>
          </div>
        </div>
      </dialog>
    </section>
  );
}

function SendForReview({ ready, saved }: { ready: boolean; saved: boolean }) {
  const b = useBuilder();
  const { data } = b;
  const round = data.review.nextRound;
  const week = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const signoff = data.reviewRule === "signoff";
  return (
    <b.act.Form method="post" className="b-sendform" aria-labelledby="send-h">
      <h3 className="b-h" id="send-h">
        Send for review (round {round})
      </h3>
      <input type="hidden" name="intent" value="submit" />
      <p className="b-p">
        Choose one or more reviewers.
        {signoff ? " One person gives the final sign-off that unlocks Publish." : ""}
      </p>
      {data.reviewers.length === 0 ? (
        <p className="b-note">
          <Term text={"No reviewers yet. Assign the Reviewer user type to a person on the People page."} />
        </p>
      ) : (
        <ReviewerTags people={data.reviewers} />
      )}
      {signoff && (
        <div className="b-f">
          <label htmlFor="review-approver" className="b-l">
            Final approver
          </label>
          <select
            id="review-approver"
            name="approverId"
            className="k-field"
            required
            aria-describedby="review-approver-hint"
            defaultValue=""
          >
            <option value="" disabled>
              Choose one person
            </option>
            {data.reviewers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <p className="b-hint" id="review-approver-hint">
            One person, who can also be a reviewer. Their sign-off unlocks the Publish stage.
          </p>
        </div>
      )}
      <div className="b-f">
        <label htmlFor="review-note" className="b-l">
          Brief for reviewers (optional)
        </label>
        <textarea
          id="review-note"
          name="note"
          maxLength={1000}
          className="k-field"
          rows={3}
          aria-describedby="review-note-hint"
        />
        <p className="b-hint" id="review-note-hint">
          Tell reviewers what to check. Shown to reviewers before the course.
        </p>
      </div>
      <div className="b-f">
        <label htmlFor="review-due" className="b-l">
          Review by
        </label>
        <input
          id="review-due"
          name="due"
          type="date"
          required
          defaultValue={week}
          className="k-field"
          style={{ maxWidth: 220 }}
          suppressHydrationWarning
        />
      </div>
      <p className="b-hint" style={{ marginTop: 10 }}>
        <Term text={"Reviewers receive a link by email. The course is locked for editing during review."} />
      </p>
      <div className="b-send">
        <button
          type="submit"
          className="k-btn k-btn-alt"
          disabled={!ready || !saved}
          aria-describedby={ready ? undefined : "send-why"}
        >
          Send to the reviewers
        </button>
      </div>
      {!ready && (
        <p className="b-hint" id="send-why" style={{ marginTop: 8 }}>
          “Send to the reviewers” is available when every item on the Checks tab is fixed.
        </p>
      )}
    </b.act.Form>
  );
}

/** The final approver of the round waiting for one, changeable until they give their verdict. */
function ApproverPick() {
  const b = useBuilder();
  const { data } = b;
  const latest = data.feedback?.latest;
  if (!latest || latest.signoff || (!latest.open && latest.outcome !== "approved") || !data.canManage)
    return null;
  return (
    <b.act.Form method="post" className="rs-approver" data-approver-pick="">
      <input type="hidden" name="intent" value="approver" />
      <label htmlFor="round-approver" className="b-l">
        Final approver
      </label>
      <div className="rs-inline">
        <select
          id="round-approver"
          name="approverId"
          className="k-field"
          defaultValue={latest.approverId ?? ""}
          required
        >
          <option value="" disabled>
            Choose one person
          </option>
          {data.reviewers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <button type="submit" className="k-btn k-btn-alt">
          Save the final approver
        </button>
      </div>
    </b.act.Form>
  );
}

/** Claude's summary of the round: off until the designer turns it on; prepared by their Claude, saved by them. */
function ClaudeSummary() {
  const b = useBuilder();
  const { data } = b;
  const latest = data.feedback?.latest;
  if (!latest) return null;
  const lines = latest.summary.split("\n").filter(Boolean);
  const connected = b.claude.state?.connection.state === "connected";
  const ask = `Summarise round ${latest.number} of the review of “${data.course.title}” in ${data.siteName}.`;
  return (
    <section className="b-grp b-flush rs-claude" id="review-claude" aria-labelledby="review-claude-h">
      <div className="b-ctop">
        <BIcon name="spark" size={20} />
        <div className="b-t">
          <h2 id="review-claude-h" className="b-h">
            {latest.summaryOn ? `Claude's summary of round ${latest.number}` : "Claude for this review"}
          </h2>
          {!latest.summaryOn && (
            <span>
              Claude reads every comment, finds duplicates and disagreements, and lists what it can fix from
              your sources. Off by default.
            </span>
          )}
        </div>
        <b.act.Form method="post">
          <input type="hidden" name="intent" value="summary" />
          <input type="hidden" name="on" value={latest.summaryOn ? "0" : "1"} />
          <button
            type="submit"
            className="k-btn k-btn-alt k-btn-sm"
            aria-pressed={latest.summaryOn}
            data-summary-toggle=""
          >
            {latest.summaryOn ? "Turn off" : "Turn on"}
          </button>
        </b.act.Form>
      </div>
      {latest.summaryOn &&
        (lines.length ? (
          <ul className="rs-rules" data-summary="">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <div className="b-sec">
            <p className="b-p">
              Ask your Claude: <q>{ask}</q> Claude prepares the summary and gives you a link to review and
              save it. Nothing is added until you save the summary.
            </p>
            {!connected && (
              <p className="b-hint">
                Claude is not connected.{" "}
                <Link className="b-lnk" to="/admin/claude">
                  Connect Claude
                </Link>
              </p>
            )}
          </div>
        ))}
    </section>
  );
}

/** What the final approver reads on their page, written by the designer (or drafted by their Claude). */
function ApproverBrief() {
  const b = useBuilder();
  const { data } = b;
  const latest = data.feedback?.latest;
  if (!latest || data.reviewRule !== "signoff" || latest.signoff) return null;
  if (!latest.open && latest.outcome !== "approved") return null;
  const approver = data.reviewers.find((r) => r.id === latest.approverId)?.name;
  return (
    <section className="b-grp b-flush" id="review-brief" aria-labelledby="review-brief-h">
      <div className="b-ctop">
        <div className="b-t">
          <h2 id="review-brief-h" className="b-h">
            Sign-off brief
          </h2>
          <span>
            {approver
              ? `${approver} sees exactly this on their sign-off page.`
              : "The final approver sees this."}{" "}
            Claude can draft the brief from the review record. Ask Claude to prepare the brief for the final
            approver of “{data.course.title}”.
          </span>
        </div>
      </div>
      <b.act.Form method="post" className="b-sec" key={latest.approverBrief}>
        <input type="hidden" name="intent" value="approver-brief" />
        <label htmlFor="approver-brief" className="sr-only">
          Sign-off brief
        </label>
        <textarea
          id="approver-brief"
          name="brief"
          className="k-field"
          rows={5}
          maxLength={APPROVER_BRIEF_CHARS}
          defaultValue={latest.approverBrief}
        />
        <div className="b-send">
          <button type="submit" className="k-btn k-btn-alt">
            Save the brief
          </button>
        </div>
      </b.act.Form>
    </section>
  );
}

/** Each reviewer of the latest round, with their comments as a conversation, and the questions waiting to send. */
function ByReviewer() {
  const b = useBuilder();
  const { data } = b;
  const fb = data.feedback;
  if (!fb?.latest) return null;
  const latest = fb.latest;
  return (
    <section className="b-grp b-flush" id="review-by-reviewer" aria-labelledby="review-by-h">
      <div className="b-ctop">
        <div className="b-t">
          <h2 id="review-by-h" className="b-h">
            Round {latest.number} · by reviewer
          </h2>
          <span>
            You receive an email when each reviewer finishes. “Remind”, “Replace” and “Withdraw” ask for
            confirmation. To reverse “Resolve”, select “Reopen”.
          </span>
        </div>
        <button
          type="button"
          className="k-btn k-btn-pri k-btn-sm"
          onClick={() => {
            // The comments are on Design's Feedback tab, so it opens there.
            openPanelOn("feedback");
            b.go({ stage: "outline" });
          }}
        >
          Work through them in Design
        </button>
      </div>
      {fb.questions.length > 0 && <Questions />}
      {fb.reviewers.map((r) => (
        <ReviewerCard key={r.id} r={r} roundOpen={latest.open} />
      ))}
      {fb.left.map((g) => (
        <div key={g.id} className="rs-rvc gone" data-reviewer-left="">
          <div className="rs-rvh">
            <Avatar name={g.name} />
            <b>{g.name}</b>
            <span className="b-hint">
              {g.replacedBy ? `Replaced by ${g.replacedBy}` : "Withdrawn"} {short(g.leftAt)} ·{" "}
              {g.comments ? `${plural(g.comments, "comment")} kept` : "no comments"}
            </span>
          </div>
        </div>
      ))}
    </section>
  );
}

function ReviewerCard({ r, roundOpen }: { r: FeedbackReviewer; roundOpen: boolean }) {
  const b = useBuilder();
  const { data } = b;
  const d = r.decision ? DECISION[r.decision] : null;
  const others = data.reviewers.filter((p) => !data.feedback?.reviewers.some((x) => x.id === p.id));
  const title = data.course.title;
  return (
    <div className="rs-rvc b-rev" data-builder-reviewer="" data-reviewer={r.name}>
      <div className="rs-rvh">
        <Avatar name={r.name} />
        <div className="b-t">
          <b>{r.name}</b>
          {r.takenOverFrom && <span className="b-hint">Took over from {r.takenOverFrom}</span>}
          {r.note && <q className="b-rnote">{r.note}</q>}
        </div>
        <div
          className="rs-prog"
          role="progressbar"
          aria-label={`Progress of ${r.name}`}
          aria-valuenow={r.standing.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${r.standing.words}, ${r.checked} ${r.checked === 1 ? "page" : "pages"} checked`}
        >
          <i style={{ width: `${r.standing.percent}%` }} />
        </div>
        <span className="b-hint" aria-hidden="true" data-checked-words="">
          {checkedWords(r.checked, r.pages)}
        </span>
        <span className={`b-tag ${d?.tone ?? ""}`}>{d?.text ?? r.standing.words}</span>
        {roundOpen && data.canManage && (
          <div className="rs-acts">
            {!r.decision && (
              <Sure
                label="Remind"
                buttonLabel={`Remind ${r.name}`}
                buttonClass="k-btn k-btn-alt k-btn-sm"
                title={`Remind ${r.name}?`}
                confirm="Send the reminder"
                intent="remind"
                hidden={{ userId: r.id }}
                Form={b.act.Form}
              >
                <p>
                  Send {r.name} a reminder that this round of {title} is waiting for their review?
                  {r.remindedAt ? ` They were last reminded on ${day(r.remindedAt)}.` : ""}
                </p>
              </Sure>
            )}
            <Sure
              label="Replace"
              buttonLabel={`Replace ${r.name}`}
              buttonClass="k-btn k-btn-alt k-btn-sm"
              title="Replace this reviewer?"
              confirm="Replace"
              intent="replace-reviewer"
              hidden={{ userId: r.id }}
              Form={b.act.Form}
              disabled={others.length === 0}
            >
              <p>
                Pass {r.name}'s review to someone else? The new reviewer sees every comment {r.name} has made
                and the pages they checked, and picks up where they left off; {r.name} is told it is no longer
                needed.
              </p>
              <label htmlFor={`replace-${r.id}`} className="b-l">
                New reviewer
              </label>
              <select id={`replace-${r.id}`} name="toId" className="k-field" required defaultValue="">
                <option value="" disabled>
                  Choose who takes over
                </option>
                {others.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Sure>
            <Sure
              label="Withdraw"
              buttonLabel={`Withdraw ${r.name}`}
              buttonClass="k-btn k-btn-alt k-btn-sm"
              title="Withdraw this reviewer?"
              confirm="Withdraw"
              intent="withdraw-reviewer"
              hidden={{ userId: r.id }}
              Form={b.act.Form}
            >
              <p>
                Withdraw {r.name}'s review? Their request is undone and they are told it is no longer needed.
                Their comments so far are kept.
              </p>
            </Sure>
          </div>
        )}
      </div>
      {r.threads.length > 0 && (
        <ul className="rs-threads" aria-label={`Comments by ${r.name}`}>
          {r.threads.map((t) => (
            <Thread key={t.id} t={t} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** One comment as a conversation: what the reviewer said, the replies, and what the designer can do with it. */
function Thread({ t }: { t: FeedbackThread }) {
  const b = useBuilder();
  const { data } = b;
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (asking) box.current?.focus();
  }, [asking]);
  const held = t.replies.filter((x) => x.held).length;
  return (
    <li className={`rs-thr${t.done ? " done" : ""}`} data-thread={t.n}>
      <div className="rs-thh">
        <b>
          {t.n}. {t.where}
        </b>
        {t.mustFix && <span className="b-tag must">Must fix</span>}
        {t.label && <span className="b-tag">{t.label}</span>}
      </div>
      <div className="rs-conv">
        <p className="rs-line">
          <b>{t.author}:</b> {t.text || "(a label only)"}
        </p>
        {t.replies.map((x) => (
          <p key={x.id} className={`rs-line${x.mine ? " me" : ""}`}>
            <b>{x.mine ? "You" : x.author}:</b> {x.text}
            {x.held && <span className="sr-only"> (waiting to send)</span>}
          </p>
        ))}
      </div>
      {t.done ? (
        // A box, not a paragraph: a paragraph cannot hold the Reopen form, so the browser would end it before the
        // form and the page drawn on the server would not match the one in the browser (a hydration error).
        <div className="rs-st" data-thread-done="">
          <span className="b-tag ok">Resolved</span>
          {t.doneByChange && (
            <span className="b-hint">Resolved automatically when you edited this block.</span>
          )}
          {data.canManage && (
            <b.act.Form method="post">
              <input type="hidden" name="intent" value="not-done" />
              <input type="hidden" name="commentId" value={t.id} />
              <button type="submit" className="b-lnk rs-lnk">
                <span aria-hidden="true">Reopen</span>
                <span className="sr-only">{`Reopen: comment ${t.n}`}</span>
              </button>
            </b.act.Form>
          )}
        </div>
      ) : (
        <div className="rs-st">
          {held > 0 && <span className="b-tag">Question waiting to send</span>}
          {t.itemId && (
            <button type="button" className="b-lnk rs-lnk" onClick={() => b.goToComment(t)}>
              <span aria-hidden="true">Go to it</span>
              <span className="sr-only">{`Go to it: comment ${t.n}`}</span>
            </button>
          )}
          {data.canManage && (
            <button
              type="button"
              className="b-lnk rs-lnk"
              aria-expanded={asking}
              onClick={() => setAsking(!asking)}
            >
              <span aria-hidden="true">Ask a question</span>
              <span className="sr-only">{`Ask a question: comment ${t.n}`}</span>
            </button>
          )}
          {data.canManage && (
            <b.act.Form method="post">
              <input type="hidden" name="intent" value="done" />
              <input type="hidden" name="commentId" value={t.id} />
              <button type="submit" className="b-lnk rs-lnk">
                <span aria-hidden="true">Resolve</span>
                <span className="sr-only">{`Resolve: comment ${t.n}`}</span>
              </button>
            </b.act.Form>
          )}
        </div>
      )}
      {asking && (
        <b.act.Form method="post" className="rs-ask" onSubmit={() => setAsking(false)}>
          <input type="hidden" name="intent" value="ask" />
          <input type="hidden" name="commentId" value={t.id} />
          <label htmlFor={`ask-${t.id}`} className="b-l">
            Your question to {t.author}
          </label>
          <textarea
            ref={box}
            id={`ask-${t.id}`}
            name="text"
            className="k-field"
            rows={2}
            required
            maxLength={4000}
          />
          <p className="b-hint">
            Saved with your other questions. {t.author} receives all of them in one message.
          </p>
          <div className="b-send">
            <button type="submit" className="k-btn k-btn-alt k-btn-sm">
              Add the question
            </button>
            <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </b.act.Form>
      )}
    </li>
  );
}

/** The questions tray: what waits for each reviewer, sent to them in one message. */
function Questions() {
  const b = useBuilder();
  const qs = b.data.feedback?.questions ?? [];
  return (
    <section className="rs-tray" aria-label="Questions to send" data-questions="">
      {qs.map((q) => (
        <div key={q.reviewerId} className="rs-trayrow">
          <div className="b-t">
            <b>
              {plural(q.count, "question")} to send to {q.name}
            </b>
            <span className="b-hint">
              Questions are held here and sent together, in one message per reviewer.
            </span>
          </div>
          <Sure
            label={`Send to ${q.name}`}
            buttonClass="k-btn k-btn-pri k-btn-sm"
            title="Send your questions?"
            confirm="Send"
            intent="send-questions"
            hidden={{ userId: q.reviewerId }}
            Form={b.act.Form}
          >
            <p>
              Send your {q.count === 1 ? "question" : `${q.count} questions`} to {q.name} in one message? They
              answer beside each comment, and you see their answers here.
            </p>
          </Sure>
        </div>
      ))}
    </section>
  );
}

/**
 * Reviewers chosen as name tags (the agreed design): each chosen person is a tag with a button to take them off, and
 * a box below finds anyone who can review courses by name. The form sends the chosen people as reviewerIds.
 */
function ReviewerTags({ people }: { people: { id: string; name: string; email: string }[] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const [said, setSaid] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const q = find.trim().toLowerCase();
  const offered = people.filter(
    (p) =>
      !chosen.includes(p.id) && (!q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)),
  );
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? "";
  return (
    <div className="b-f rs-tags" data-reviewer-tags="">
      <span className="b-l" id="rs-tags-l">
        Reviewers
      </span>
      {chosen.map((id) => (
        <input key={id} type="hidden" name="reviewerIds" value={id} />
      ))}
      <ul className="rs-tagl" aria-labelledby="rs-tags-l">
        {chosen.map((id) => (
          <li key={id} className="rs-tag" data-reviewer-tag={name(id)}>
            {name(id)}
            <button
              type="button"
              aria-label={`Take ${name(id)} off the reviewers`}
              onClick={() => {
                setChosen((c) => c.filter((x) => x !== id));
                setSaid(`${name(id)} taken off the reviewers.`);
                box.current?.focus();
              }}
            >
              <BIcon name="x" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <label htmlFor="rs-find" className="sr-only">
        Add a reviewer
      </label>
      <input
        ref={box}
        id="rs-find"
        className="k-field"
        placeholder="Type a name to add a reviewer"
        value={find}
        autoComplete="off"
        aria-describedby="rs-find-hint"
        onChange={(e) => setFind(e.target.value)}
      />
      {offered.length > 0 && (
        <ul className="rs-offer" aria-label="Reviewers you can add">
          {offered.slice(0, 8).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="rs-opt"
                onClick={() => {
                  setChosen((c) => [...c, p.id]);
                  setFind("");
                  setSaid(`${p.name} added to the reviewers.`);
                  box.current?.focus();
                }}
              >
                Add {p.name}
                <span className="b-hint"> {p.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {offered.length === 0 && q && <p className="b-hint">No reviewer matches that name.</p>}
      <p className="b-hint" id="rs-find-hint">
        {chosen.length === 0
          ? "No reviewers selected."
          : `${chosen.length} ${chosen.length === 1 ? "reviewer" : "reviewers"} chosen.`}
      </p>
      <p className="sr-only" role="status">
        {said}
      </p>
    </div>
  );
}
