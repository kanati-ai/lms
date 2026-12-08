import { type ReactNode, useRef, useState } from "react";
import { Link } from "react-router";
import { demoLock, useVisitorDemo } from "~/components/visitor-demo";
import type { ClaudeOpens } from "~/config/claude-send";
import { keepAllOrder } from "./builder-dialogs";
import { type JobOffer, OWN_REQUEST_MOST, type OwnPlace, ownJob, ownWords, sameJob } from "./claude-jobs";
import { HowItWorks, openClaudeChat, useClaudeOpens, WhereDialog } from "./claude-send";
import { BIcon } from "./icons";
import { type ClaudeApi, type ClaudeDraft, type ClaudeJob, clockOrDay, handedOverAt } from "./use-claude";

/**
 * Claude's panel in the course builder (decision 0076; docs/features/course-builder.md, section 23): one flow, in
 * four steps, showing only what belongs where it is shown. For Claude: the jobs you have collected and not sent,
 * with Add for Claude for what is selected. Send to Claude: opens a new chat in your own Claude with the request
 * typed in. With Claude: what has gone to Claude and not come back. Back from Claude: the drafts that have arrived,
 * to keep or discard. Claude works in your own chat, so nothing here shows what it is doing: only what has arrived.
 */

const CONNECT = "/admin/claude";

export function ConnectionTag({ claude }: { claude: ClaudeApi }) {
  const state = claude.state?.connection.state;
  return state === "connected" ? (
    <span className="b-tag ok" data-claude-connection="connected">
      Connected
    </span>
  ) : (
    <span className="b-tag warn" data-claude-connection={state ?? "none"}>
      Not connected
    </span>
  );
}

/** What to do when Claude is not connected, in a sentence, with where to put it right. */
export function ConnectionNote({ claude, said = false }: { claude: ClaudeApi; said?: boolean }) {
  const c = claude.state?.connection;
  if (!c || c.state === "connected") return null;
  return <ConnectClaudeNote state={c.state} addToClaude={claude.state?.addToClaude ?? ""} said={said} />;
}

/**
 * Connecting from the builder (docs/features/course-builder.md, "With Claude"): one sentence, then "Add to Claude",
 * which opens the person's Claude app with this site filled in, and "Connect Claude" for every step and whether the
 * person is connected. Once the connection is made, the builder sees it when the person comes back to it.
 */
export function ConnectClaudeNote({
  state,
  addToClaude,
  said = false,
}: {
  state: "not-connected" | "lapsed" | "switched-off" | "not-allowed";
  /** The link that opens Claude with this site filled in (app/config/claude-link.ts). */
  addToClaude: string;
  /** The words above have already said to connect first, so they are not said twice. */
  said?: boolean;
}) {
  const canConnect = state === "not-connected" || state === "lapsed";
  return (
    <div className="b-note warn" data-claude-connect={state}>
      <p hidden={said && state === "not-connected"}>
        {state === "not-connected" && "Connect Claude to this site first."}
        {state === "lapsed" && "The connection to Claude has expired. Reconnect Claude to this site."}
        {state === "switched-off" && (
          <>
            Claude connections are turned off for this site. An administrator can turn them on in{" "}
            <Link className="b-lnk" to={CONNECT}>
              Connect Claude
            </Link>
            .
          </>
        )}
        {state === "not-allowed" && "Your user type does not have permission to connect Claude."}
      </p>
      {canConnect && (
        <p className="b-send">
          {addToClaude && (
            <a className="k-btn k-btn-alt" href={addToClaude} target="_blank" rel="noopener noreferrer">
              Add to Claude<span className="sr-only"> (opens Claude in a new tab)</span>
            </a>
          )}
          <Link className="k-btn k-btn-alt" to={CONNECT}>
            Connect Claude
          </Link>
        </p>
      )}
    </div>
  );
}

const JOB_STATE: Record<string, string> = {
  waiting: "",
  handed_over: "Sent. Waiting for Claude.",
  collected: "Claude is working on it",
};

function JobRows({
  jobs,
  onRemove,
  busy,
  label = "Jobs for Claude",
  list,
}: {
  jobs: ClaudeJob[];
  onRemove?: (id: string) => unknown;
  busy?: string;
  label?: string;
  /** Marks the list for tests and styles: what is for Claude, or with it. */
  list?: "for" | "with";
}) {
  const visitors = useVisitorDemo();
  const listRef = useRef<HTMLUListElement>(null);
  // Removed: focus goes to the job that takes its place (the next one), or the list's heading when none follows it,
  // never back up the list and never to the top of the page.
  const removeAt = async (id: string, at: number) => {
    const section = listRef.current?.closest("section");
    const rows = () => [
      ...(section?.querySelectorAll<HTMLElement>("ul.b-queue button[aria-label^='Remove:']") ?? []),
    ];
    // The job's own button, which leaves the page once the list is drawn again: on a slow connection that is some
    // time after the answer, so focus is moved only when it has gone (or, failing that, after two seconds).
    const gone = rows()[at];
    await onRemove?.(id);
    const started = Date.now();
    const move = () => {
      if (gone?.isConnected && Date.now() - started < 2000) return void window.setTimeout(move, 50);
      const next = rows()[at];
      const heading = section?.querySelector<HTMLElement>("h2, h3");
      if (next) next.focus();
      else if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    };
    window.setTimeout(move, 0);
  };
  return (
    <ul
      ref={listRef}
      className="b-queue"
      aria-label={label}
      data-for-claude={list === "for" ? "" : undefined}
      data-with-claude={list === "with" ? "" : undefined}
    >
      {jobs.map((j, ji) => (
        <li key={j.id} className="b-qi" data-job-status={j.status}>
          <div className="b-t">
            <b data-job-words="">{ownWords(j) || j.action}</b>
            <span>
              {j.where}
              {JOB_STATE[j.status] ? ` · ${JOB_STATE[j.status]}` : ""}
            </span>
          </div>
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove: ${j.action}`}
              disabled={busy === `remove:${j.id}`}
              {...demoLock(visitors, "/admin/claude")}
              onClick={() => void removeAt(j.id, ji)}
            >
              <BIcon name="x" size={16} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** One draft from Claude, with Show me (where it can be shown), Keep and Discard. */
export function DraftCard({
  draft,
  claude,
  editable,
  children,
  onShow,
}: {
  draft: ClaudeDraft;
  claude: ClaudeApi;
  /** False while the course cannot be changed (in review, or no permission): the draft can still be discarded. */
  editable: boolean;
  children?: ReactNode;
  /** Opens the part of the course the draft is for, when it has one to open. */
  onShow?: () => void;
}) {
  const visitors = useVisitorDemo();
  const note = draft.kind === "note";
  const keeping = claude.busy === `keep:${draft.id}`;
  const cannot =
    draft.blocked ?? (editable || note ? null : "Return the course to draft to keep this draft.");
  return (
    <div className="b-prop" data-draft={draft.id} data-draft-kind={draft.kind}>
      <div className="b-pt">
        <BIcon name="spark" size={16} />
        {draft.title}
      </div>
      {children}
      {draft.note && <p className="b-dnote">{draft.note}</p>}
      {draft.summary.length > 0 && (
        <ul className="b-dsum">
          {draft.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {draft.stale && (
        <p className="b-hint" data-draft-stale="">
          The course has changed since Claude sent this draft. Compare the two before you keep the draft.
        </p>
      )}
      {cannot && <p className="b-hint">{cannot}</p>}
      <div className="b-yn">
        {onShow && (
          <button
            type="button"
            className="k-btn k-btn-alt"
            aria-label={`Show me: ${draft.title}`}
            onClick={onShow}
          >
            Show me
          </button>
        )}
        <button
          type="button"
          className="k-btn k-btn-alt"
          aria-label={`${note ? "Got it" : "Keep"}: ${draft.title}`}
          {...demoLock(visitors, "/admin/claude")}
          disabled={Boolean(cannot) || keeping || claude.busy !== ""}
          onClick={() => void claude.keep(draft.id)}
        >
          {keeping ? "Keeping…" : note ? "Got it" : "Keep"}
        </button>
        <button
          type="button"
          className="k-btn k-btn-alt"
          aria-label={`Discard: ${draft.title}`}
          {...demoLock(visitors, "/admin/claude")}
          disabled={claude.busy !== ""}
          onClick={() => void claude.discard(draft.id)}
        >
          Discard
        </button>
      </div>
    </div>
  );
}

/**
 * Undo after Keep all (decision 0076): while the drafts kept together can be taken back, says how many were kept,
 * with Undo, which puts the course back and the drafts back among those waiting.
 */
export function UndoKeepAll({ claude }: { claude: ClaudeApi }) {
  const n = claude.keptTogether.length;
  if (n === 0) return null;
  return (
    <div className="b-undoall" data-undo-keep-all="">
      <span>
        {n} {n === 1 ? "draft" : "drafts"} kept together.
      </span>
      <button
        type="button"
        className="k-btn k-btn-alt k-btn-sm"
        disabled={claude.busy !== ""}
        onClick={() => void claude.undoKept(claude.keptTogether)}
      >
        {claude.busy === "undo-kept" ? "Undoing…" : "Undo"}
      </button>
    </div>
  );
}

const STAGE_NAMES: Record<string, string> = {
  sources: "Sources",
  brief: "Brief",
  outline: "Outline",
  content: "Content",
  test: "Test",
  look: "Look",
  review: "Review",
  publish: "Publish",
};

export function ClaudePanel({
  claude,
  offers,
  own,
  context,
  editable,
  inPlace = [],
  stage,
  itemId,
  title,
  onGo,
  onShow,
  match,
  empty,
}: {
  claude: ClaudeApi;
  offers: JobOffer[];
  /** What a request in the person's own words would be about here; left out where none can be typed. */
  own?: OwnPlace | null;
  /** What is selected, in a few words, shown above the jobs ("Paragraph 2 on “Welcome”"). */
  context?: string;
  editable: boolean;
  /** Drafts shown in place in the work itself: listed here by name only. */
  inPlace?: string[];
  /**
   * The stage on screen: only its jobs and the drafts for it are shown, with a count of the rest. Left out on the
   * Design screen, which shows the whole course's (decision 0076).
   */
  stage?: string | readonly string[];
  /** An item's pop-up: only the jobs and drafts for that item (decision 0076). */
  itemId?: string;
  /** The panel's name, when it is not the stage's. */
  title?: string;
  /** Goes to another stage, where drafts are waiting. */
  onGo?: (stage: string) => void;
  /** Opens the part of the course a draft is for; null where a draft has nothing of its own to open. */
  onShow?: (draft: ClaudeDraft) => (() => void) | null;
  /**
   * The jobs that belong here, where it is not a stage or an item (Review and Publish, decision 0076): those jobs, and
   * Claude's notes among the drafts.
   */
  match?: (job: ClaudeJob) => boolean;
  /** What For Claude says when it is empty and nothing can be added here. */
  empty?: string;
}) {
  const visitors = useVisitorDemo();
  const [opens, setOpens] = useClaudeOpens();
  const [asking, setAsking] = useState<"" | "send" | "change">("");
  const [keeping, setKeeping] = useState<number | null>(null);
  const [words, setWords] = useState("");
  const state = claude.state;
  const here = stage === undefined ? null : typeof stage === "string" ? [stage] : stage;
  const name =
    title ??
    (itemId
      ? "Claude · This item"
      : !here
        ? "Claude"
        : here.length > 1
          ? "Claude · Design"
          : `Claude · ${STAGE_NAMES[here[0] ?? ""] ?? here[0]}`);
  if (!state)
    return (
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a panel taller than the window scrolls, so the keyboard must reach it
      <aside className="b-panel" tabIndex={0} aria-label="Claude">
        <div className="b-ph">
          <span className="b-mark">
            <BIcon name="spark" size={16} />
          </span>
          <b>{name}</b>
        </div>
        <div className="b-pb">
          <p className="b-note">You need permission to edit courses to send requests to Claude.</p>
        </div>
      </aside>
    );
  const connected = state.connection.state === "connected";
  const allJobs = state.jobs;
  const inScope = (j: { stage: string; itemId: string | null }) =>
    itemId ? j.itemId === itemId : here ? here.includes(j.stage) : true;
  const jobHere = (j: ClaudeJob) => (match ? match(j) : inScope(j));
  const jobs = allJobs.filter(jobHere);
  const forClaude = jobs.filter((j) => j.status === "waiting");
  const withClaude = jobs.filter((j) => j.status === "handed_over" || j.status === "collected");
  const toSend = allJobs.filter((j) => j.status === "waiting" || j.status === "handed_over");
  const waiting = allJobs.filter((j) => j.status === "waiting");
  const sent = handedOverAt(allJobs);
  const drafts = state.drafts.filter((d) =>
    match ? d.kind === "note" : inScope(d) || (!itemId && Boolean(here) && d.kind === "note"),
  );
  // Drafts waiting elsewhere: how many, and on which stages, so you can go to them.
  const others = state.drafts.filter((d) => !drafts.includes(d));
  const elsewhere = [...new Set(others.map((d) => d.stage))];
  const otherJobs = allJobs.filter((j) => j.status === "waiting" && !jobHere(j)).length;
  const toggle = (offer: JobOffer) => {
    const on = allJobs.find((j) => sameJob(j, offer));
    if (on) void claude.remove(on.id);
    else {
      const { icon: _icon, ...job } = offer;
      void claude.add(job);
    }
  };
  /** Your own request goes on the list; the box empties once it is there, and keeps your words if it was refused. */
  const addOwn = async () => {
    if (!own || !words.trim()) return;
    const reply = await claude.add(ownJob(words, own));
    if (reply.ok) setWords("");
  };
  const send = (to: ClaudeOpens) => {
    // The chat is opened first, while the press still counts as yours, so the browser lets it open.
    openClaudeChat(to, state.send);
    void claude.handOver();
  };
  const copy = async () => {
    const reply = await claude.handOver();
    if (!reply.ok) return;
    try {
      await navigator.clipboard.writeText(state.send);
    } catch {
      // Not allowed here: the words are on screen to select and copy.
    }
  };
  const keepable = keepAllOrder(drafts.filter((d) => !inPlace.includes(d.id) && d.kind !== "note"));
  const keepAll = async () => {
    setKeeping(0);
    await claude.keepAll(
      keepable.map((d) => d.id),
      setKeeping,
    );
    setKeeping(null);
  };
  const where = opens === "app" ? "your Claude app" : "Claude in your browser";
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a panel taller than the window scrolls, so the keyboard must reach it
    <aside className="b-panel" tabIndex={0} aria-label="Claude" data-claude-panel="">
      <div className="b-claude">
        <div className="b-ph">
          <span className="b-mark">
            <BIcon name="spark" size={16} />
          </span>
          <b>{name}</b>
          <ConnectionTag claude={claude} />
        </div>
        <div className="b-pb b-howp">
          <HowItWorks />
        </div>
        {claude.message?.error && (
          <p role="alert" className="b-msg-bad" style={{ margin: "0 12px 8px" }}>
            {claude.message.text}
          </p>
        )}

        {/* 1. For Claude: what you have collected and not sent. */}
        <section className="b-pb" id="claude-list" aria-labelledby="claude-for-h" data-claude-step="for">
          <h2 className="b-pt" id="claude-for-h">
            For Claude{" "}
            <span className="b-cnt" data-claude-count="">
              {forClaude.length}
            </span>
          </h2>
          {forClaude.length === 0 ? (
            <p className="b-note" data-for-claude-empty="">
              {empty ? empty : "No requests yet. "}
              {empty
                ? ""
                : offers.length > 0
                  ? own
                    ? "Choose a task below, or type your own."
                    : "Choose a task below."
                  : own
                    ? "Type your request below."
                    : "Select “Add for Claude” on any item."}
            </p>
          ) : (
            <>
              <p className="b-hint b-sp">Requests not sent yet.</p>
              <JobRows jobs={forClaude} list="for" onRemove={(id) => claude.remove(id)} busy={claude.busy} />
            </>
          )}
          {otherJobs > 0 && (
            <p className="b-hint b-gap" data-jobs-elsewhere="">
              Plus {otherJobs} for other parts of the course. All requests are sent together.
            </p>
          )}
        </section>

        {(offers.length > 0 || own) && (
          <div className="b-pb" id="claude-add">
            <h2 className="b-pt">Add for Claude</h2>
            {context && <p className="b-hint b-ctx">{context}</p>}
            <div className="b-acts" hidden={offers.length === 0}>
              {offers.map((o) => {
                const on = allJobs.some((j) => sameJob(j, o));
                return (
                  <button
                    key={`${o.action}|${o.where}`}
                    type="button"
                    className={`b-act${on ? " added" : ""}`}
                    aria-pressed={on}
                    disabled={!editable && !on}
                    onClick={() => toggle(o)}
                  >
                    <BIcon name={o.icon} size={16} />
                    <span>{o.action}</span>
                    <i className="b-plus" aria-hidden="true">
                      <BIcon name="plus" size={16} />
                    </i>
                  </button>
                );
              })}
            </div>
            {own && (
              <div className="b-creq" data-claude-own="">
                <label htmlFor="claude-own">
                  {offers.length > 0 ? "Or type your own request" : "Type your request"}
                </label>
                <textarea
                  id="claude-own"
                  className="k-field b-ta"
                  rows={3}
                  value={words}
                  maxLength={OWN_REQUEST_MOST}
                  disabled={!editable}
                  aria-describedby="claude-own-hint"
                  onChange={(e) => setWords(e.target.value)}
                />
                <p className="b-hint" id="claude-own-hint" data-own-about="">
                  About {own.where}. {words.length.toLocaleString("en-GB")} of{" "}
                  {OWN_REQUEST_MOST.toLocaleString("en-GB")} characters.
                </p>
                <button
                  type="button"
                  className="k-btn k-btn-alt k-btn-sm"
                  id="claude-own-add"
                  disabled={!editable || !words.trim() || claude.busy.startsWith("add:")}
                  {...demoLock(visitors, "/admin/claude")}
                  onClick={() => void addOwn()}
                >
                  Add to the list
                </button>
              </div>
            )}
          </div>
        )}

        {/* 2. Send to Claude, or connect it first. */}
        <div className="b-pb" id="claude-send-box" data-claude-step="send">
          {!connected ? (
            <div data-claude-not-connected="">
              {(state.connection.state === "not-connected" || state.connection.state === "lapsed") && (
                <p className="b-note">
                  <b>Connect Claude first.</b> Connecting takes about a minute and is done once. After that,
                  “Send to Claude” opens Claude with your request ready to send. Claude's drafts appear here.
                </p>
              )}
              <div className="b-gap">
                <ConnectionNote claude={claude} said />
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                className="k-btn k-btn-alt b-wide"
                id="claude-send"
                aria-disabled={toSend.length === 0}
                aria-haspopup={opens ? undefined : "dialog"}
                {...demoLock(visitors, "/admin/claude")}
                onClick={() => {
                  if (toSend.length === 0) return;
                  if (opens) send(opens);
                  else setAsking("send");
                }}
              >
                <BIcon name="spark" size={16} />
                {sent && waiting.length === 0 && toSend.length > 0
                  ? "Send to Claude again"
                  : "Send to Claude"}
              </button>
              <p className="b-hint b-gap" role="status" data-claude-handed="">
                {toSend.length === 0
                  ? "Add a request first."
                  : sent && waiting.length === 0
                    ? `Sent at ${clockOrDay(sent)}. Press send in ${where}. Drafts appear under “Back from Claude”.`
                    : sent
                      ? `Sent at ${clockOrDay(sent)}. ${waiting.length} added since: send again to include ${waiting.length === 1 ? "it" : "them"}.`
                      : `Sends all ${toSend.length} of your ${toSend.length === 1 ? "request" : "requests"} for this course.`}
              </p>
              {toSend.length > 0 && (
                <details className="b-card b-sendhow" data-send-how="">
                  <summary>How sending works</summary>
                  <p>
                    {opens === "app"
                      ? "The Claude app opens a new chat containing your request. When the app asks whether to add the request, choose Yes, then press send."
                      : opens === "browser"
                        ? "Claude opens in a new browser tab containing your request. Press send."
                        : "A new Claude chat opens containing your request. Press send."}
                  </p>
                  <p className="b-sendtext" id="claude-send-text">
                    {state.send}
                  </p>
                  <p>
                    Claude reads the course and your sources through the connection, and tells you when the
                    drafts are ready. Claude may show a caution because another app wrote the request. This is
                    expected.
                  </p>
                  <button
                    type="button"
                    className="k-btn k-btn-alt k-btn-sm"
                    id="claude-send-copy"
                    disabled={claude.busy === "hand-over"}
                    onClick={() => void copy()}
                  >
                    <BIcon name="copy" size={16} />
                    Copy it instead
                  </button>
                </details>
              )}
              <p className="b-hint b-gap" data-claude-opens={opens ?? ""}>
                {opens ? (
                  <>
                    Opens in {where}.{" "}
                    <button
                      type="button"
                      className="b-lnk b-inline"
                      aria-haspopup="dialog"
                      onClick={() => setAsking("change")}
                    >
                      Change
                    </button>
                  </>
                ) : (
                  "The first time, you choose whether to open Claude in the app or in your browser."
                )}
              </p>
            </>
          )}
        </div>

        {/* 3. With Claude: sent, and not yet back. */}
        {withClaude.length > 0 && (
          <section className="b-pb" id="claude-with" aria-labelledby="claude-with-h" data-claude-step="with">
            <h2 className="b-pt" id="claude-with-h">
              With Claude <span className="b-cnt">{withClaude.length}</span>
            </h2>
            <JobRows jobs={withClaude} list="with" label="With Claude" />
            <p className="b-hint b-gap">
              You can keep working. Claude's final message says when the drafts are ready and links back to
              this course.
            </p>
          </section>
        )}

        {/* 4. Back from Claude: drafts to keep or discard. */}
        <section className="b-pb" id="claude-drafts" aria-labelledby="claude-back-h" data-claude-step="back">
          <h2 className="b-pt" id="claude-back-h">
            Back from Claude <span className="b-cnt">{drafts.length}</span>
          </h2>
          <UndoKeepAll claude={claude} />
          {drafts.length === 0 ? (
            <p className="b-note">
              {itemId || here ? "No drafts for this item yet." : "No drafts yet."} Claude's drafts appear here
              for you to keep or discard.
            </p>
          ) : (
            <>
              <p className="b-hint b-sp">The course has not changed. Keep or discard each draft.</p>
              <div className="b-thread">
                {drafts.map((d) =>
                  inPlace.includes(d.id) ? (
                    <div key={d.id} className="b-prop" data-draft-pointer={d.id}>
                      <div className="b-pt">
                        <BIcon name="spark" size={16} />
                        {d.title}
                      </div>
                      {d.note && <p className="b-dnote">{d.note}</p>}
                      <p className="b-hint">The draft is shown below the original block for comparison.</p>
                    </div>
                  ) : (
                    <DraftCard
                      key={d.id}
                      draft={d}
                      claude={claude}
                      editable={editable}
                      onShow={onShow?.(d) ?? undefined}
                    />
                  ),
                )}
              </div>
              {keepable.length > 1 && (
                <button
                  type="button"
                  className="k-btn k-btn-alt b-wide"
                  id="claude-keep-all"
                  disabled={!editable || keeping !== null || claude.busy !== ""}
                  {...demoLock(visitors, "/admin/claude")}
                  onClick={() => void keepAll()}
                >
                  {keeping !== null
                    ? `Keeping ${Math.min(keeping + 1, keepable.length)} of ${keepable.length}…`
                    : `Keep all ${keepable.length}`}
                </button>
              )}
              {claude.message && !claude.message.error && claude.keptTogether.length > 0 && (
                <p className="b-hint b-gap" role="status">
                  {claude.message.text}
                </p>
              )}
            </>
          )}
          {others.length > 0 && (
            <div className="b-elsewhere" data-drafts-elsewhere="">
              <p className="b-hint">
                {others.length} more {others.length === 1 ? "draft is" : "drafts are"} back for other parts of
                the course.
              </p>
              {onGo && !itemId && (
                <div className="b-send">
                  {elsewhere.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="k-btn k-btn-alt k-btn-sm"
                      onClick={() => onGo(s)}
                    >
                      Go to {STAGE_NAMES[s] ?? s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
        <p className="b-promise">
          Claude uses only this course's sources. Nothing is added to the course until you select “Keep”.
        </p>
      </div>
      {asking && (
        <WhereDialog
          current={opens}
          onChoose={(to) => {
            setOpens(to);
            if (asking === "send") send(to);
          }}
          onClose={() => setAsking("")}
        />
      )}
    </aside>
  );
}
