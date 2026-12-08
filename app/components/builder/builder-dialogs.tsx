import { useEffect, useRef, useState } from "react";
import type { BuilderWay } from "~/config/builder-way";
import type { ClaudeOpens } from "~/config/claude-send";
import type { Course } from "~/config/course-model";
import { openClaudeChat, useClaudeOpens, WhereDialog } from "./claude-send";
import { BIcon, type BIconName } from "./icons";
import type { ClaudeApi, ClaudeDraft } from "./use-claude";

/**
 * Two questions the builder asks of its own accord (docs/features/course-builder.md, section 2): how to build a
 * course that has just been started, asked once; and, on coming back to a course, what Claude sent meanwhile and
 * what to do with it.
 */

/** A course just started: it has no name and nothing written in it yet. */
export function isNewCourse(doc: Course): boolean {
  return (
    !doc.details.title.trim() &&
    !doc.details.shortDescription.trim() &&
    !doc.details.description.trim() &&
    doc.details.outcomes.every((o) => !o.trim()) &&
    doc.modules.every((m) =>
      m.items.every((it) =>
        it.kind === "page"
          ? it.blocks.every((x) => (x.type === "text" || x.type === "heading" ? !x.text.trim() : false))
          : it.kind === "video" || it.kind === "document"
            ? !it.fileKey
            : it.kind === "scorm"
              ? !it.packageId
              : true,
      ),
    )
  );
}

const WAYS: { way: BuilderWay; icon: BIconName; title: string; text: string }[] = [
  {
    way: "self",
    icon: "person",
    title: "Build it myself",
    text: "Write the course yourself. Settings for the selected item appear in the side panel.",
  },
  {
    way: "coach",
    icon: "bulb",
    title: "Build it with a coach",
    text: "Get tips at each stage on what to include and what to check.",
  },
  {
    way: "claude",
    icon: "spark",
    title: "Build it with Claude",
    text: "Claude drafts each stage from your sources. You review every draft.",
  },
];

/** A native dialog, opened over the builder as it arrives: the page behind is out of reach until it closes. */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return ref;
}

/**
 * Asked once, when a new course is first opened: how you want to build it. Choosing Claude offers Start in Claude,
 * which opens your own Claude with the build typed in, the same way as Send to Claude (decision 0076).
 */
export function StartQuestion({
  initial,
  onDone,
  claude,
  opensHome = false,
}: {
  initial: BuilderWay;
  onDone: (way: BuilderWay) => void;
  claude?: ClaudeApi;
  /** Start building goes on to Edit course home (a course started from scratch or a template), and says so. */
  opensHome?: boolean;
}) {
  const ref = useModal();
  const [way, setWay] = useState<BuilderWay>(initial);
  const chosen = useRef(way);
  chosen.current = way;
  const [opens, setOpens] = useClaudeOpens();
  const [asking, setAsking] = useState(false);
  const state = claude?.state ?? null;
  const connected = state?.connection.state === "connected";
  const start = (to: ClaudeOpens) => {
    if (!state || !claude) return;
    // Opened first, while the press still counts as yours, so the browser lets it open.
    openClaudeChat(to, state.buildSend);
    void claude.handOver(true);
    ref.current?.close();
  };
  return (
    <dialog
      ref={ref}
      className="b-sheet b-ask"
      aria-labelledby="start-h"
      aria-describedby="start-d"
      data-start-question=""
      // Closed with Escape or Start building: the way shown as chosen is the one kept.
      onClose={() => onDone(chosen.current)}
    >
      <p className="b-hint">New course</p>
      <h2 id="start-h">How do you want to build this course?</h2>
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
      <div className="b-choices" role="group" aria-labelledby="start-h">
        {WAYS.map((w) => (
          <button
            key={w.way}
            type="button"
            className="b-choice"
            aria-pressed={way === w.way}
            onClick={() => setWay(w.way)}
          >
            <BIcon name={w.icon} size={20} />
            <span>
              <b>{w.title}</b>
              <span>{w.text}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="b-hint" id="start-d">
        You can switch between Settings, Coach and Claude at any time.
        {opensHome && way !== "claude" && " “Start building” opens “Edit course home”."}
      </p>
      {way === "claude" && state && (
        <p className="b-hint b-gap" data-start-claude={connected ? "connected" : "not-connected"}>
          {connected ? (
            "“Start in Claude” opens Claude with the request ready to send. If Claude cannot reach this site, turn on this site's connection in that chat and send again."
          ) : (
            <>
              First, add this site to Claude:{" "}
              {state.addToClaude ? (
                <a className="b-lnk" href={state.addToClaude} target="_blank" rel="noopener noreferrer">
                  Add to Claude<span className="sr-only"> (opens Claude in a new tab)</span>
                </a>
              ) : (
                <a className="b-lnk" href="/admin/claude">
                  Connect Claude
                </a>
              )}
              , then return here and select “Start in Claude”.
            </>
          )}
        </p>
      )}
      <div className="b-sheetf">
        <span className="b-hint" />
        {way === "claude" && state && (
          <button
            type="button"
            className="k-btn k-btn-alt"
            id="start-in-claude"
            disabled={!connected}
            aria-haspopup={opens ? undefined : "dialog"}
            onClick={() => (opens ? start(opens) : setAsking(true))}
          >
            <BIcon name="spark" size={16} />
            Start in Claude
          </button>
        )}
        <button
          type="button"
          className="k-btn k-btn-pri"
          id="start-building"
          onClick={() => ref.current?.close()}
        >
          Start building
        </button>
      </div>
      {asking && (
        <WhereDialog
          current={opens}
          onChoose={(to) => {
            setOpens(to);
            start(to);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </dialog>
  );
}

/** The order Keep all keeps drafts in: the outline first, so the pages and questions have their places. */
const KIND_ORDER = ["brief", "outline", "page", "block", "questions", "card", "icon", "note"];
const STAGE_ORDER = ["brief", "outline", "content", "test", "look"];

/** The drafts Keep all keeps, in order. Icons sent to choose between are left for the person to choose. */
export function keepAllOrder(drafts: readonly ClaudeDraft[]): ClaudeDraft[] {
  const icons = drafts.filter((d) => d.kind === "icon").length;
  return drafts
    .filter((d) => !(d.kind === "icon" && icons > 1))
    .map((d, i) => ({ d, i }))
    .sort((a, b) => KIND_ORDER.indexOf(a.d.kind) - KIND_ORDER.indexOf(b.d.kind) || a.i - b.i)
    .map((x) => x.d);
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What arrived, in words: "the outline", "3 pages", "questions for 2 tests". */
export function arrivedWords(drafts: readonly ClaudeDraft[]): string[] {
  const n = (kind: string) => drafts.filter((d) => d.kind === kind).length;
  return [
    n("brief") ? "the brief" : "",
    n("outline") ? (n("outline") === 1 ? "the outline" : count(n("outline"), "outline")) : "",
    n("page") ? count(n("page"), "page") : "",
    n("block") ? count(n("block"), "change to a block", "changes to blocks") : "",
    n("questions") ? `questions for ${count(n("questions"), "test")}` : "",
    n("card") ? "the card wording" : "",
    n("icon") ? (n("icon") === 1 ? "an icon" : `${n("icon")} icons to choose from`) : "",
    n("note") ? count(n("note"), "note") : "",
  ].filter(Boolean);
}

/**
 * On coming back to a course with drafts from Claude waiting: what arrived and what to do next. Keep all keeps them
 * in order (the outline first, then the pages and questions); one by one opens Claude's panel on the first stage
 * with a draft waiting.
 */
export function ArrivedDialog({
  claude,
  editable,
  onOneByOne,
  onClose,
}: {
  claude: ClaudeApi;
  editable: boolean;
  onOneByOne: (stage: string) => void;
  onClose: () => void;
}) {
  const ref = useModal();
  // What arrived, as it was when the pop-up opened: it says so still once they are kept.
  const [drafts] = useState(() => claude.state?.drafts ?? []);
  const order = keepAllOrder(drafts);
  const [kept, setKept] = useState<number | null>(null);
  const [said, setSaid] = useState<{ text: string; error: boolean } | null>(null);
  const words = arrivedWords(drafts);
  const list =
    words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "nothing");
  const first = [...drafts].sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage))[0]
    ?.stage;
  // Kept together, and not yet taken back: the answer is Undo or Done (decision 0076).
  const done = claude.keptTogether.length > 0 && said !== null && !said.error;
  const keepAll = async () => {
    setKept(0);
    const reply = await claude.keepAll(
      order.map((d) => d.id),
      setKept,
    );
    setKept(null);
    setSaid({ text: reply.message, error: !reply.ok });
  };
  const undo = async () => {
    const reply = await claude.undoKept(claude.keptTogether);
    setSaid({ text: reply.message, error: !reply.ok });
  };
  return (
    <dialog
      ref={ref}
      className="b-sheet b-ask"
      aria-labelledby="arrived-h"
      aria-describedby="arrived-d"
      data-arrived-dialog=""
      onClose={onClose}
    >
      <div className="b-sheeth">
        <span className="b-mark">
          <BIcon name="spark" size={16} />
        </span>
        <h2 id="arrived-h">While you were away, Claude sent {count(drafts.length, "draft")}</h2>
        <button type="button" className="b-rnd" aria-label="Close" onClick={() => ref.current?.close()}>
          <BIcon name="x" size={16} />
        </button>
      </div>
      <p className="b-note" id="arrived-d">
        Claude sent {list}. Nothing is added to the course until you select “Keep”.{" "}
        {order.length < drafts.length
          ? "“Keep all” adds the drafts in order, starting with the outline. Choose the icon yourself in “Cover and icon”."
          : "“Keep all” adds the drafts in order: the outline, then pages and questions."}
      </p>
      {!editable && <p className="b-hint b-gap">Return the course to draft to keep these drafts.</p>}
      {said && (
        <p
          role={said.error ? "alert" : "status"}
          className={`${said.error ? "b-msg-bad" : "b-msg-ok"} b-gap`}
        >
          {said.text}
        </p>
      )}
      <p className="b-hint b-gap" role="status">
        {kept !== null ? `Keeping ${Math.min(kept + 1, order.length)} of ${order.length}…` : ""}
      </p>
      {done ? (
        <div className="b-sheetf">
          <button
            type="button"
            className="k-btn k-btn-alt"
            id="arrived-undo"
            disabled={claude.busy !== ""}
            onClick={() => void undo()}
          >
            {claude.busy === "undo-kept" ? "Undoing…" : "Undo"}
          </button>
          <span className="b-hint">Undo restores the course and returns the drafts to the list.</span>
          <button
            type="button"
            className="k-btn k-btn-pri"
            id="arrived-done"
            onClick={() => ref.current?.close()}
          >
            Done
          </button>
        </div>
      ) : (
        <div className="b-sheetf">
          <button
            type="button"
            className="k-btn k-btn-alt"
            id="arrived-later"
            onClick={() => ref.current?.close()}
          >
            Later
          </button>
          <span className="b-hint" />
          <button
            type="button"
            className="k-btn k-btn-alt"
            id="arrived-one-by-one"
            onClick={() => {
              if (first) onOneByOne(first);
              ref.current?.close();
            }}
          >
            Review one by one
          </button>
          <button
            type="button"
            className="k-btn k-btn-pri"
            id="arrived-keep-all"
            disabled={!editable || order.length === 0 || kept !== null}
            onClick={() => void keepAll()}
          >
            Keep all
          </button>
        </div>
      )}
    </dialog>
  );
}
