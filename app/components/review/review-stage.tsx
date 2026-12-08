import "~/review-stage.css";
import { useContext, useState } from "react";
import { Form, Link } from "react-router";
import { CvIcon, type CvIconName } from "~/components/course-view/icons";
import type { Course, Item } from "~/config/course-model";
import { kindLabel } from "~/config/course-model";
import { courseTimeWords, type ViewPage } from "~/config/course-view";
import { ReviewingContext } from "./comments";
import { Sure } from "./sure";

/**
 * The reviewer's side of the Review stage (decision 0075), drawn in the review screen: the whole course at once with a
 * Comment button on every item, the verdict with "Finish my review" beside it, the reviewer's own Claude for this
 * review with the comments it drafted, and the links between someone's roles on a course.
 */

const KIND_ICON: Record<Item["kind"], CvIconName> = {
  page: "page",
  video: "video",
  document: "doc",
  scorm: "pack",
  check: "practice",
  exam: "test",
  scenario: "branch",
  example: "practice",
  slides: "doc",
  audio: "sound",
  evidence: "photo",
  live: "date",
  form: "page",
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Review: the whole course, or step through it as a learner. Links, so each is an address of its own. */
export function ModeSwitch({
  here,
  course,
  learner,
}: {
  here: "course" | "learner" | null;
  course: { pathname: string; search: string };
  learner: { pathname: string; search: string } | null;
}) {
  return (
    <nav className="rs-mode" aria-label="How to review">
      <span className="rs-model">Review</span>
      <span className="k-seg">
        <Link to={course} aria-current={here === "course" ? "page" : undefined} data-mode="course">
          The whole course
        </Link>
        {learner && (
          <Link to={learner} aria-current={here === "learner" ? "page" : undefined} data-mode="learner">
            Preview as a learner
          </Link>
        )}
      </span>
    </nav>
  );
}

/**
 * The whole course on one page, as its designer laid it out: the course home and each module with its items, every
 * one with a Comment button that pins the comment to that item, and Read it to open the item as a learner sees it.
 */
export function WholeCourse({
  doc,
  parts,
  openOn,
  to,
  mode,
  intro,
}: {
  doc: Course;
  parts: { module: { id: string; title: string }; number: number; test: boolean; pages: ViewPage[] }[];
  openOn: (id: string) => number;
  to: (key: string) => { pathname: string; search: string };
  mode: React.ReactNode;
  intro?: React.ReactNode;
}) {
  const r = useContext(ReviewingContext);
  const d = doc.details;
  return (
    <>
      <p className="cv-kick">Review</p>
      <h1 className="cv-h1" id="page-title">
        The whole course
      </h1>
      {mode}
      {intro}
      <section className="rv-sec rs-home" aria-labelledby="whole-home" data-place="details">
        <div className="rs-itemh">
          <h2 id="whole-home">Course home</h2>
          {r?.canComment && (
            <button
              type="button"
              className="k-btn k-btn-alt k-btn-sm"
              onClick={(e) => r.start({ kind: "details" }, e.currentTarget)}
            >
              Comment<span className="sr-only"> on the course home</span>
            </button>
          )}
        </div>
        <p className="font-semibold">{d.title || "Untitled course"}</p>
        {d.shortDescription && <p>{d.shortDescription}</p>}
        <p className="rs-meta">
          {[
            courseTimeWords(doc),
            plural(doc.modules.length, "module"),
            d.audience ? `for ${d.audience.charAt(0).toLowerCase()}${d.audience.slice(1)}` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {d.outcomes.filter(Boolean).length > 0 && (
          <>
            <p className="font-semibold">People will be able to</p>
            <ul className="rs-outs">
              {d.outcomes.filter(Boolean).map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </>
        )}
      </section>
      <div className="rs-mods">
        {parts.map((p) => (
          <section
            key={p.module.id}
            className="rs-mod"
            aria-labelledby={`whole-${p.module.id}`}
            data-whole-module={p.number}
          >
            <h2 id={`whole-${p.module.id}`}>
              {p.test ? (
                "Exam"
              ) : (
                <>
                  <span className="rs-num" aria-hidden="true">
                    {p.number}
                  </span>
                  <span className="sr-only">Module {p.number}: </span>
                  {p.module.title || `Module ${p.number}`}
                </>
              )}
            </h2>
            <ul>
              {p.pages.map((pg) => {
                const n = openOn(pg.item.id);
                return (
                  <li key={pg.item.id} className="rs-it" data-place={`item:${pg.item.id}`} data-whole-item="">
                    <CvIcon name={KIND_ICON[pg.item.kind]} size={20} />
                    <span className="rs-itt">
                      <b>{pg.item.title}</b>
                      <small>
                        {kindLabel(pg.item.kind)}
                        {pg.item.minutes ? ` · ${pg.item.minutes} min` : ""}
                        {n ? ` · ${plural(n, "open comment")}` : ""}
                      </small>
                    </span>
                    <Link className="b-lnk rs-lnk" to={to(pg.item.id)}>
                      Read it<span className="sr-only">: {pg.item.title}</span>
                    </Link>
                    {r?.canComment && (
                      <button
                        type="button"
                        className="k-btn k-btn-alt k-btn-sm"
                        onClick={(e) =>
                          r.start(
                            { kind: "item", itemId: pg.item.id, blockId: "", quote: "" },
                            e.currentTarget,
                          )
                        }
                      >
                        Comment<span className="sr-only"> on {pg.item.title}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

/**
 * The reviewer's verdict, with "Finish my review" beside it: approve this version or ask for changes, and an
 * optional note, sent once they confirm. The decision page at the end of the review does the same.
 */
export function Verdict({ mine, mustFix }: { mine: number; mustFix: number }) {
  // Nothing is chosen for the reviewer, except Ask for changes once they have said something must be fixed.
  const [picked, setChoice] = useState<"approve" | "changes" | null>(null);
  const choice = picked ?? (mustFix ? "changes" : null);
  return (
    <section className="rs-verdict" aria-labelledby="verdict-h" data-verdict="">
      <h3 id="verdict-h">My verdict</h3>
      <fieldset>
        <legend className="sr-only">My verdict</legend>
        {(
          [
            ["approve", "Approve this version"],
            ["changes", "Ask for changes"],
          ] as const
        ).map(([v, l]) => (
          <label key={v} className="rs-opt">
            <input
              type="radio"
              name="verdict"
              value={v}
              checked={choice === v}
              onChange={() => setChoice(v)}
              className="h-5 w-5 accent-(--accf)"
            />
            {l}
          </label>
        ))}
      </fieldset>
      {!choice && (
        <p className="b-hint" id="verdict-first">
          Choose Approve this version or Ask for changes first.
        </p>
      )}
      <Sure
        label="Finish my review"
        buttonClass="k-btn k-btn-pri"
        title="Finish your review?"
        confirm="Finish my review"
        intent={choice ?? "changes"}
        Form={Form}
        disabled={!choice}
      >
        <p>
          {choice === "approve" ? "Approve this version" : "Ask for changes"}
          {mine ? `, and send your ${plural(mine, "open comment")} to the designer` : ""}? Your verdict cannot
          be changed in this round. You can still answer the designer's questions afterwards.
        </p>
        <label htmlFor="verdict-note" className="font-semibold">
          A note with your verdict (optional)
        </label>
        <textarea id="verdict-note" name="note" maxLength={1000} rows={3} className="k-field" />
      </Sure>
    </section>
  );
}

export type ClaudeDraft = { id: string; text: string; where: string; label: string; mustFix: boolean };

/**
 * The reviewer's own Claude for this review: off until they turn it on, private to them, and what it drafted for
 * them to keep as their comment or discard.
 */
export function ReviewerClaude({
  on,
  connected,
  drafts,
  title,
}: {
  on: boolean;
  connected: boolean;
  drafts: ClaudeDraft[];
  title: string;
}) {
  const privacy = (
    <div className="rs-private">
      <b>Private to you</b>
      <p>
        What you ask your Claude and what it answers stay in your Claude app. Nobody here sees them: not the
        designer, other reviewers or administrators. Only the comments you choose to keep are added to your
        review.
      </p>
    </div>
  );
  if (!on)
    return (
      <div className="rs-rcl" data-reviewer-claude="off">
        <h3>Use your Claude for this review?</h3>
        <p>
          Ask it questions about the course, such as "Does it cover...?" or "What does it say about...?". It
          knows what other reviewers have said, so it can tell you when a point is already made. It suggests
          comments you keep or discard.
        </p>
        {privacy}
        <Form method="post">
          <input type="hidden" name="intent" value="claude" />
          <input type="hidden" name="on" value="1" />
          <button type="submit" className="k-btn k-btn-pri">
            Turn on
          </button>
        </Form>
      </div>
    );
  return (
    <div className="rs-rcl" data-reviewer-claude="on">
      <h3>Your Claude</h3>
      {connected ? (
        <p>
          Ask in your Claude app, for example: <q>Help me review “{title}”.</q> It reads this version of the
          course, and answers with the page it found it on.
        </p>
      ) : (
        <p>
          Claude is not connected.{" "}
          <Link className="k-lnk" to="/admin/claude">
            Connect Claude
          </Link>
          , then ask it to help you review “{title}”.
        </p>
      )}
      <h4>
        {drafts.length
          ? `${plural(drafts.length, "draft comment")} from Claude`
          : "No drafts from Claude yet"}
      </h4>
      {drafts.length > 0 && (
        <ul className="rs-drafts">
          {drafts.map((x) => (
            <li key={x.id} data-review-draft="">
              <b>{x.where}</b>
              {(x.mustFix || x.label) && (
                <span className="rs-tags">
                  {x.mustFix && <span className="b-tag must">Must fix</span>}
                  {x.label && <span className="b-tag">{x.label}</span>}
                </span>
              )}
              <p>{x.text}</p>
              <span className="rs-st">
                <Form method="post">
                  <input type="hidden" name="intent" value="draft-keep" />
                  <input type="hidden" name="draftId" value={x.id} />
                  <button type="submit" className="k-btn k-btn-alt k-btn-sm">
                    Keep as my comment
                  </button>
                </Form>
                <Form method="post">
                  <input type="hidden" name="intent" value="draft-discard" />
                  <input type="hidden" name="draftId" value={x.id} />
                  <button type="submit" className="k-btn k-btn-alt k-btn-sm">
                    Discard
                  </button>
                </Form>
              </span>
            </li>
          ))}
        </ul>
      )}
      {privacy}
      <Form method="post">
        <input type="hidden" name="intent" value="claude" />
        <input type="hidden" name="on" value="0" />
        <button type="submit" className="k-btn k-btn-alt">
          Stop using Claude for this review
        </button>
      </Form>
    </div>
  );
}
