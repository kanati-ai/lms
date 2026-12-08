import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { worthDoing } from "~/config/course-coach";
import { isStage, outcomeCover } from "~/config/course-stages";
import { jobForSuggestion, offersFor } from "./claude-jobs";
import { ClaudePanel } from "./claude-panel";
import { useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { BIcon } from "./icons";
import { Coverage } from "./outline";
import { jumpWhenShown, PUBLISH_FIX_PLACE } from "./stage-work";
import type { BankChoice } from "./test-panels";
import type { ClaudeDraft, NewJob } from "./use-claude";

/**
 * The Design screen's right panel (decisions 0074 and 0076; docs/features/course-builder.md, sections 21 and 23):
 * three tabs, each with its count. Checks: what must be fixed before review (the readiness list), and what is worth
 * doing (the coach's advice and the outcome map's gaps), each with Add for Claude. Feedback: the reviewers' comments
 * as threads, round by round, read here and answered on the review page. Claude: the whole course's work with your
 * own Claude, in four steps: For Claude, Send to Claude, With Claude and Back from Claude. Asking a reviewer a
 * question from here, and the rounds' own screens, come later; the place they will go is marked below.
 */

type Tab = "checks" | "feedback" | "claude";

/** The tab the next panel drawn opens on, asked for by a button on another stage (Work through them in Design). */
let wanted: Tab | null = null;
export const openPanelOn = (tab: Tab) => {
  wanted = tab;
};

/** Where the panel is: the Design screen, Review or Publish. Each has the same tabs (decision 0076). */
export type PanelAt = "design" | "review" | "publish";
const AT_NAME: Record<PanelAt, string> = { design: "Design", review: "Review", publish: "Publish" };

export function DesignPanel({
  at = "design",
  lead,
  feedback,
}: {
  at?: PanelAt;
  /** In place of the threads under Feedback: on Review, every comment in full, with its suggested wording and files. */
  feedback?: ReactNode;
  /** What the stage says first under Checks: on Publish, what publishing does. */
  lead?: ReactNode;
}) {
  const b = useBuilder();
  // Someone building with Claude opens on its tab, where the requests and drafts they already use are; Review opens
  // on the reviewers' feedback.
  const [tab, setTab] = useState<Tab>(() => {
    const asked = wanted;
    wanted = null;
    return asked ?? (b.way === "claude" ? "claude" : at === "review" ? "feedback" : "checks");
  });
  // Choosing to build with Claude (Review one by one, after drafts arrive) brings its tab forward.
  const wayWas = useRef(b.way);
  useEffect(() => {
    if (b.way === wayWas.current) return;
    wayWas.current = b.way;
    if (b.way === "claude") setTab("claude");
  }, [b.way]);
  // The list for Claude is kept on the server, for you and this course (decision 0076).
  const claudeJobs = b.claude.state?.jobs ?? [];
  const claudeDrafts = b.claude.state?.drafts ?? [];
  const forClaude = claudeJobs.filter((j) => j.status === "waiting").length;
  const added = (job: NewJob) =>
    claudeJobs.some(
      (j) =>
        j.action === job.action &&
        j.where === job.where &&
        (j.status === "waiting" || j.status === "handed_over"),
    );
  // Behind an item's pop-up the tabs' lists are left out: they are out of reach there, and their Fix and Open it
  // buttons would only repeat what the item's own editor holds.
  const behind = b.stage === "content" || b.stage === "test";
  const banks = b.data.banks as BankChoice[];
  // Everything that must be fixed before review, wherever it is put right: the same list, and the same count, as the
  // Review stage's Ready to send (one source for both).
  const open = b.checks.filter((c) => !c.ok);
  const designChecks = b.checks;
  const cover = useMemo(() => outcomeCover(b.doc, b.checks, banks), [b.doc, b.checks, banks]);
  // Worth doing: the outcome map's gaps first, each once, then the coach's advice. None of it holds the course back.
  const worth = useMemo(() => worthDoing(b.doc, b.checks, banks), [b.doc, b.checks, banks]);
  const threads = b.data.review.threads;
  const openThreads = threads.filter((t) => !t.done).length;
  const items = b.doc.modules.flatMap((m) => m.items);
  const openItem = (id: string | null) => {
    const it = id ? items.find((x) => x.id === id) : undefined;
    if (it) b.go({ stage: stageOfItem(it), item: it.id });
  };
  // Show me on a draft from Claude: the item it is for, the course home or the cover; the outline is the screen itself.
  const showDraft = (d: ClaudeDraft): (() => void) | null => {
    if (d.itemId && items.some((x) => x.id === d.itemId)) return () => openItem(d.itemId);
    if (d.kind === "brief" || d.kind === "card") return () => b.go({ pop: "home" });
    if (d.kind === "icon") return () => b.go({ pop: "look" });
    return null;
  };
  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: "checks", label: "Checks", n: open.length },
    { key: "feedback", label: "Comments", n: openThreads },
    // Claude's count: what is for Claude and not sent, and what has come back to keep or discard.
    { key: "claude", label: "Claude", n: forClaude + claudeDrafts.length },
  ];
  const done = designChecks.length - open.length;
  const connection = b.claude.state?.connection.state;
  const claudeOff = connection === "switched-off" || connection === "not-allowed";
  const claudeOffers =
    at === "design"
      ? (["brief", "outline", "look"] as const).flatMap((place) =>
          offersFor({ doc: b.doc, place, claudeOff }),
        )
      : offersFor({ doc: b.doc, place: at, claudeOff });
  return (
    <div className="b-dpanel" data-design-panel="">
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
      <div className="b-ltabs" role="group" aria-label="Checks, Comments or Claude">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            id={`right-${t.key}`}
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.n > 0 && (
              <span className="b-cnt" data-tab-count={t.key}>
                {t.n}
              </span>
            )}
          </button>
        ))}
      </div>

      {!behind && tab === "checks" && (
        <div data-checks-tab="">
          {lead}
          <section className="b-pb" aria-labelledby="must-fix-h">
            <h3 className="b-pt" id="must-fix-h">
              Must fix before review
            </h3>
            {designChecks.length > 0 && (
              <div
                className="b-meter"
                role="img"
                aria-label={`${done} of ${designChecks.length} checks met`}
                data-checks-meter=""
              >
                <i style={{ width: `${Math.round((done / designChecks.length) * 100)}%` }} />
              </div>
            )}
            {open.length === 0 ? (
              <p className="b-note" data-nothing-to-fix="">
                Nothing to fix before review.
              </p>
            ) : (
              <ul className="b-cards">
                {open.map((c) => (
                  <li key={`${c.text}-${c.fix.item ?? c.fix.part ?? ""}`} className="b-card" data-must-fix="">
                    <b>
                      <span className="b-issue" aria-hidden="true">
                        !
                      </span>{" "}
                      {c.text}
                    </b>
                    <div className="b-cacts">
                      <button
                        type="button"
                        className="k-btn k-btn-alt k-btn-sm"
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
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="b-pb" aria-labelledby="worth-h">
            <h3 className="b-pt" id="worth-h">
              Worth doing
            </h3>
            {worth.length === 0 ? (
              <p className="b-note">No suggestions.</p>
            ) : (
              <ul className="b-cards">
                {worth.map((a) => {
                  const job = jobForSuggestion(
                    a,
                    items.find((x) => x.id === a.itemId),
                  );
                  const on = added(job);
                  return (
                    <li key={a.id} className="b-card adv" data-worth={a.id}>
                      <b>{a.title}</b>
                      <p>{a.text}</p>
                      <div className="b-cacts">
                        {a.itemId && (
                          <button
                            type="button"
                            className="k-btn k-btn-alt k-btn-sm"
                            aria-label={`Open it: ${a.title}`}
                            onClick={() => openItem(a.itemId)}
                          >
                            Open it
                          </button>
                        )}
                        {b.claude.state && (
                          <button
                            type="button"
                            className="k-btn k-btn-alt k-btn-sm"
                            // The name starts with the words shown, whichever they are (WCAG 2.5.3).
                            aria-label={`${on ? "Added for Claude" : "Add for Claude"}: ${a.title}`}
                            disabled={on || !b.editable || b.claude.busy !== ""}
                            onClick={() =>
                              void b.claude.add(job).then((r) => {
                                b.setNotice(r.ok ? `Added for Claude: ${a.title}.` : r.message);
                              })
                            }
                          >
                            <BIcon name="spark" size={16} />
                            {on ? "Added for Claude" : "Add for Claude"}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <Coverage cover={cover} onLink={() => b.go({ pop: "map" })} />
        </div>
      )}

      {!behind && tab === "feedback" && (
        <div className="b-pb" data-feedback-tab="">
          {b.data.review.rounds.length > 0 && (
            <ul className="b-rounds" aria-label="Review rounds">
              {[...b.data.review.rounds].reverse().map((r) => (
                <li key={r.number} className={r.open ? "now" : ""}>
                  {" "}
                  Review round {r.number}
                  {r.open
                    ? ": in progress"
                    : r.outcome
                      ? ` · ${r.outcome === "approved" ? "approved" : "changes asked for"}`
                      : ""}
                </li>
              ))}
            </ul>
          )}
          {feedback}
          {!feedback && threads.length === 0 && (
            <p className="b-note" data-no-feedback="">
              No comments yet.
            </p>
          )}
          {!feedback && threads.length > 0 && (
            <ul className="b-cards">
              {threads.map((t) => (
                <li key={t.id} className={`b-card b-thread${t.done ? " done" : ""}`} data-thread={t.n}>
                  <b>
                    {t.where}
                    {t.mustFix && <span className="b-tag warn">Must fix</span>}
                  </b>
                  <p className="b-say">
                    <strong>{t.mine ? "You" : t.author}:</strong> {t.text}
                  </p>
                  {t.replies.map((r) => (
                    <p key={r.id} className="b-say reply">
                      <strong>{r.mine ? "You" : r.author}:</strong> {r.text}
                    </p>
                  ))}
                  <div className="b-cacts">
                    <span className="b-hint">
                      {[t.round ? `Round ${t.round}` : "", t.done ? "Resolved" : "Open"]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {t.itemId && items.some((x) => x.id === t.itemId) && (
                      <button
                        type="button"
                        className="k-btn k-btn-alt k-btn-sm"
                        aria-label={`Go to it: ${t.where}`}
                        onClick={() => b.goToComment(t)}
                      >
                        Go to it
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {/* The questions tray lives on the Review stage (decision 0075): what waits here, and the way to it. */}
          <div
            className="b-card adv"
            data-questions-tray=""
            hidden={threads.length === 0 && (b.data.feedback?.questions ?? []).length === 0}
          >
            <b>Questions for reviewers</b>
            {(b.data.feedback?.questions ?? []).length > 0 ? (
              <p>
                {(b.data.feedback?.questions ?? [])
                  .map((q) => `${q.count} ${q.count === 1 ? "question" : "questions"} to send to ${q.name}`)
                  .join("; ")}
                .{" "}
                {at === "review"
                  ? "Send the questions from each reviewer's card. Each reviewer receives one message."
                  : "Send the questions from the Review stage. Each reviewer receives one message."}
              </p>
            ) : (
              <p>
                {at === "review"
                  ? "To ask a reviewer about a comment, use the reviewer's card. Your questions are sent together, in one message per reviewer."
                  : "To ask a reviewer about a comment, go to the Review stage. Your questions are sent together, in one message per reviewer."}
              </p>
            )}
            {/* On Review the tray is on the page itself, so there is no button to the page already open. */}
            {at !== "review" && (
              <button
                type="button"
                className="k-btn k-btn-alt k-btn-sm"
                onClick={() => b.go({ stage: "review" })}
              >
                Go to Review stage
              </button>
            )}
          </div>
          {/* On Review the comments listed above end with Read and answer comments, to the same page: not repeated. */}
          {!b.data.course.isTemplate && at !== "review" && (
            <div className="b-send">
              <Link className="k-btn k-btn-alt" to={`/admin/courses/${b.courseId}/review`}>
                View reviewer comments
              </Link>
            </div>
          )}
        </div>
      )}

      {!behind && tab === "claude" && (
        <div data-claude-tab="">
          <ClaudePanel
            claude={b.claude}
            title={`Claude · ${AT_NAME[at]}`}
            // The Design screen holds the whole course, so its panel shows every job and draft (decision 0076), with the
            // course home's, the modules' and the cover's jobs to add. Review and Publish show only their own.
            offers={claudeOffers}
            // A request of your own, on the Design screen, is about the whole course; Review and Publish list only
            // their own checks, so none is typed there.
            own={at === "design" ? { stage: "outline", where: "The whole course" } : null}
            match={
              at === "design"
                ? undefined
                : (j) => claudeOffers.some((o) => o.action === j.action && o.where === j.where)
            }
            empty={
              at === "publish"
                ? "No Claude tasks on this stage. Claude drafts content but never publishes."
                : undefined
            }
            editable={b.editable}
            onGo={(to) => {
              if (isStage(to)) b.go({ stage: to });
            }}
            onShow={(d) => showDraft(d)}
          />
          {b.data.claude && b.mode !== "ai" && (
            <p className="b-hint b-pb">
              Building the whole course with Claude?{" "}
              <Link className="b-lnk" to={`/admin/courses/${b.courseId}/build`}>
                Build with Claude
              </Link>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
