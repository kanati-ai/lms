import {
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useFetcher } from "react-router";
import { fileUrl } from "~/components/course-player";
import { type Mentionable, MentionField, WithMentions } from "~/components/mention-field";
import { demoEntry, useVisitorDemo } from "~/components/visitor-demo";
import type { Course } from "~/config/course-model";
import {
  type Anchor,
  ATTACH,
  anchorLabel,
  COMMENT_LABELS,
  cleanLink,
  clock,
  placeOnPage,
  QUESTION_LABELS,
  severityLabel,
  wordsOfBlock,
} from "~/config/review-model";
import { replyTo } from "~/config/review-stage";
import { RvIcon } from "./icons";
import { markedOn, type Numbered, placeKey } from "./places";
import { measureLength, Recorder, type Recording } from "./recorder";

/**
 * Commenting on the review screen (docs/features/course-reviews.md, "Comments" and "The reviewer's tools"): the
 * buttons and the pins in the margin beside a place, the box a comment is written in, and a comment's card in the
 * comments panel.
 */

type Saved = { message: string; error: boolean };

/**
 * How the box for a new comment opens: as a suggested edit (with the wording to start from, and whether it is for the
 * block's whole text), or on a question.
 */
export type StartMode = { suggest?: string; whole?: boolean; question?: boolean };

/** The most letters a comment's quote keeps (app/config/review-model.ts, anchorSchema). */
const QUOTE_MAX = 500;

export type Reviewing = {
  courseId: string;
  canComment: boolean;
  /** The course's state: a suggestion is accepted into the draft only while it is a draft. */
  courseState: string;
  /** The open round's id, if the course is in review: comments made in it can be removed by their writer. */
  roundId: string | null;
  /** The open comments at each place, by the place's key. */
  open: Map<string, Numbered[]>;
  /** Opens the box for a new comment at a place; focus goes back to `opener` if it is cancelled. */
  start: (anchor: Anchor, opener: HTMLElement, mode?: StartMode) => void;
  /** Shows a comment's card in the comments panel. */
  show: (id: string) => void;
  /** Starts marking an area of the picture at a place. */
  mark: (place: string, anchor: Anchor, opener: HTMLElement) => void;
};
export const ReviewingContext = createContext<Reviewing | null>(null);
export const useReviewing = () => {
  const r = useContext(ReviewingContext);
  if (!r) throw new Error("The review's parts are drawn inside the review screen.");
  return r;
};

/**
 * A comment's number on a pin: filled for must fix, outlined for a suggestion, said in words either way. On a pin
 * (`pin`) a must-fix comment's number has "Must fix" under it in words; on a card its heading says so.
 */
export function PinNumber({
  c,
  off = false,
  named = false,
  pin = false,
}: {
  c: Numbered;
  off?: boolean;
  named?: boolean;
  pin?: boolean;
}) {
  const number = (
    <span className={`rv-pinn tabular-nums${c.severity === "must" ? " must" : ""}${off ? " off" : ""}`}>
      {/* On a card or a row the number is read as "Comment 3"; a pin is a button named in full already. */}
      {named && <span className="sr-only">Comment </span>}
      {c.n}
    </span>
  );
  if (!pin || c.severity !== "must") return number;
  return (
    <>
      {number} <span className="rv-pinw">Must fix</span>
    </>
  );
}

/**
 * The words a pin is read by: its number, whose it is and, for must fix, that it must be fixed. A must-fix pin
 * shows "3 Must fix", so its name has those words in that order.
 */
export const pinName = (c: Numbered) =>
  `Comment ${c.n}${c.severity === "must" ? " must fix" : ""}, by ${c.author}`;

/**
 * A pin for each open comment at a place: the comment's number, in the page's own ink. Pressing it shows the card.
 * A comment marked on a picture or at a moment of a video has its pin there instead.
 */
export function Pins({ place }: { place: string }) {
  const { open, show } = useReviewing();
  return (open.get(place) ?? [])
    .filter((c) => !markedOn(c.anchor))
    .map((c) => (
      <button
        key={c.id}
        type="button"
        className={`rv-pin${c.severity === "must" ? " must" : ""}`}
        data-pin={c.id}
        aria-label={`${pinName(c)}: show it`}
        data-tip={pinName(c)}
        onClick={() => show(c.id)}
      >
        <PinNumber c={c} pin />
      </button>
    ));
}

/** The words selected inside the place a button is in (the nearest `data-commentable`), up to 500 letters. */
function selectedIn(button: HTMLElement) {
  const container = button.closest("[data-commentable]");
  const sel = window.getSelection();
  return sel && container && sel.anchorNode && container.contains(sel.anchorNode)
    ? sel.toString().trim().slice(0, 500)
    : "";
}

/**
 * The Comment button for a place. Words selected inside the place when it is pressed are quoted in the comment.
 * `words` shows "Comment" beside the icon; without it the button is the icon, named in full for a screen reader.
 */
export function CommentButton({
  anchor,
  label,
  words = false,
  text = "Comment",
  question = false,
}: {
  /** Where the comment goes; a function when it depends on the moment of pressing (a package's screen). */
  anchor: Anchor | (() => Anchor);
  /** What it is on, after "Comment on": "this text", "the course details". */
  label: string;
  words?: boolean;
  /** The words shown, when they say the whole of it ("Comment on this screen"). */
  text?: string;
  /** The place is a question: the box offers the labels for a question. */
  question?: boolean;
}) {
  const { canComment, courseId, start } = useReviewing();
  const visitors = useVisitorDemo();
  if (!canComment) return null;
  return (
    <button
      type="button"
      className={`rv-cb${words ? " rv-cbw" : ""}`}
      data-tip={words ? undefined : "Comment"}
      data-tour="review-comment"
      {...demoEntry(visitors, `/admin/courses/${courseId}/review`)}
      onClick={(e) => {
        const a = typeof anchor === "function" ? anchor() : anchor;
        const quote = selectedIn(e.currentTarget);
        start(a.kind === "item" && !a.time && !a.area ? { ...a, quote } : a, e.currentTarget, { question });
      }}
    >
      <RvIcon name="say" size={16} />
      {words ? (
        text === "Comment" ? (
          <span>
            Comment<span className="sr-only"> on {label}</span>
          </span>
        ) : (
          <span>{text}</span>
        )
      ) : (
        <span className="sr-only">Comment on {label}</span>
      )}
    </button>
  );
}

/**
 * Suggest an edit: new wording in place of the words selected in the block, or of the block's whole text when
 * nothing is selected. The box starts with the words as they are, to be changed. A whole block's words are kept as
 * the comment's quote too (when they fit), so its card shows them struck through beside the new wording.
 */
export function SuggestButton({ anchor, label, whole }: { anchor: Anchor; label: string; whole: string }) {
  const { canComment, start } = useReviewing();
  if (!canComment || anchor.kind !== "item") return null;
  return (
    <button
      type="button"
      className="rv-cb"
      data-tip="Suggest an edit"
      data-suggest=""
      onClick={(e) => {
        const selected = selectedIn(e.currentTarget);
        const all = whole.trim();
        const quote = selected || (all.length <= QUOTE_MAX ? all : "");
        start({ ...anchor, quote }, e.currentTarget, { suggest: selected || whole, whole: !selected });
      }}
    >
      <RvIcon name="edit" size={16} />
      <span className="sr-only">Suggest an edit to {label}</span>
    </button>
  );
}

/** Mark an area: draw a box on the picture, then comment on it. */
export function AreaButton({ anchor, label }: { anchor: Anchor; label: string }) {
  const { canComment, mark } = useReviewing();
  if (!canComment) return null;
  return (
    <button
      type="button"
      className="rv-cb"
      data-tip="Mark an area"
      data-mark-area=""
      onClick={(e) => mark(placeKey(anchor), anchor, e.currentTarget)}
    >
      <RvIcon name="box" size={16} />
      <span className="sr-only">Mark an area of {label}</span>
    </button>
  );
}

/**
 * A tool's name shows beside it while a mouse points at it (`data-hover`; a touch never leaves it showing) or it has
 * keyboard focus (`data-tip`, drawn by review.css). Escape, wherever focus is, or pressing the tool hides it until
 * the pointer or focus moves on, so it never stays over what someone is reading, such as the guide to marking an
 * area. It stays while the pointer is on the name itself (WCAG 2.2 1.4.13).
 */
const tipOf = (e: { target: EventTarget }) => (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
const tipKeys = {
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") tipOf(e)?.setAttribute("data-tipoff", "");
  },
  onClick: (e: MouseEvent<HTMLElement>) => tipOf(e)?.setAttribute("data-tipoff", ""),
  onBlur: (e: FocusEvent<HTMLElement>) => tipOf(e)?.removeAttribute("data-tipoff"),
  onPointerOver: (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse") tipOf(e)?.setAttribute("data-hover", "");
  },
  onPointerOut: (e: PointerEvent<HTMLElement>) => {
    const el = tipOf(e);
    if (!el || el.contains(e.relatedTarget as Node | null)) return;
    el.removeAttribute("data-hover");
    el.removeAttribute("data-tipoff");
  },
};

/**
 * The margin beside a place: a column of pins, one for each open comment on it, beside a column of its tools (its
 * Comment button and, where they apply, Suggest an edit and Mark an area). Side by side, the pins add no height to
 * the block until it has more of them than tools.
 */
export function Margin({
  anchor,
  label,
  suggest,
  area = false,
  question = false,
}: {
  anchor: Anchor;
  label: string;
  /** The block's words as written, when it can take a suggested edit. */
  suggest?: string;
  /** The block is a picture: an area of it can be marked. */
  area?: boolean;
  question?: boolean;
}) {
  const margin = useRef<HTMLDivElement>(null);
  // Escape hides a name shown by pointing, wherever focus is on the page.
  useEffect(() => {
    const hide = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      for (const el of margin.current?.querySelectorAll("[data-tip][data-hover]") ?? [])
        el.setAttribute("data-tipoff", "");
    };
    document.addEventListener("keydown", hide);
    return () => document.removeEventListener("keydown", hide);
  }, []);
  return (
    <div ref={margin} className="rv-g" {...tipKeys}>
      <div className="rv-gp">
        <Pins place={placeKey(anchor)} />
      </div>
      <div className="rv-gt">
        <CommentButton anchor={anchor} label={label} question={question} />
        {suggest !== undefined && <SuggestButton anchor={anchor} label={label} whole={suggest} />}
        {area && <AreaButton anchor={anchor} label={label} />}
      </div>
    </div>
  );
}

export const ACCEPT_FILES =
  ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,image/png,image/jpeg,image/webp,image/gif";

const size = (b: number | null) =>
  !b ? "" : b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

/**
 * Choosing files and pictures to attach, in the site's own controls: a button that opens the browser's chooser, and
 * the files chosen listed by name and size, each with Remove. Choosing again adds to the list. The file field itself
 * keeps the list (so a plain form sends it, without the page's scripts), and no more than `max` are kept: choosing
 * more says so at once. With `describe` (a comment's pictures), each picture chosen has a field for a short
 * description, which becomes its text alternative (WCAG 1.1.1); each file sends one `attachment_description`, in
 * the list's order, empty for a file that is not a picture.
 */
export function FilePicker({
  id,
  name = "attachment",
  label,
  max,
  tooMany,
  describe = false,
  onChange,
}: {
  id: string;
  name?: string;
  /** The button's words, which name the field. */
  label: string;
  /** The most files the list keeps. */
  max: number;
  /** What to say when more than `max` are chosen. */
  tooMany: string;
  /** Ask for a short description of each picture. */
  describe?: boolean;
  onChange?: (count: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState("");
  const keep = (list: File[]) => {
    const el = input.current;
    if (el && typeof DataTransfer !== "undefined") {
      const dt = new DataTransfer();
      for (const f of list) dt.items.add(f);
      el.files = dt.files;
    }
    setFiles(list);
    onChange?.(list.length);
  };
  return (
    <div className="rv-pick" data-file-picker="">
      <input
        ref={input}
        id={id}
        name={name}
        type="file"
        multiple
        accept={ACCEPT_FILES}
        className="rv-pickin"
        onChange={(e) => {
          const chosen = [...(e.currentTarget.files ?? [])];
          // Choosing again adds to what is already chosen, once each.
          const all = [
            ...files,
            ...chosen.filter((f) => !files.some((g) => g.name === f.name && g.size === f.size)),
          ];
          setProblem(all.length > max ? tooMany : "");
          keep(all.slice(0, Math.max(0, max)));
        }}
      />
      <label htmlFor={id} className="cv-tbtn rv-pickb">
        <RvIcon name="clip" size={16} />
        {label}
      </label>
      {files.length > 0 && (
        <ul className="rv-atts" aria-label="Files you are attaching" data-chosen-files="">
          {files.map((f, i) => {
            const picture = f.type.startsWith("image/");
            const field = `${id}-describe-${i}`;
            return (
              <li key={`${f.name}-${f.size}`} className={`rv-att${describe && picture ? " rv-attd" : ""}`}>
                <RvIcon name={picture ? "box" : "file"} size={16} />
                <span>{f.name}</span>
                <small>{size(f.size)}</small>
                <button
                  type="button"
                  className="rv-attx"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => {
                    setProblem("");
                    keep(files.filter((_, j) => j !== i));
                    input.current?.focus();
                  }}
                >
                  <RvIcon name="x" size={16} />
                </button>
                {describe &&
                  (picture ? (
                    <span className="rv-desc">
                      <label htmlFor={field}>
                        Describe this picture in a few words, for anyone who cannot see it
                      </label>
                      <input
                        id={field}
                        name="attachment_description"
                        className="k-field"
                        type="text"
                        maxLength={ATTACH.descriptionLetters}
                        aria-required="true"
                        data-picture-description=""
                      />
                    </span>
                  ) : (
                    <input type="hidden" name="attachment_description" value="" />
                  ))}
              </li>
            );
          })}
        </ul>
      )}
      {problem && (
        <p role="alert" className="rv-err">
          {problem}
        </p>
      )}
    </div>
  );
}

/** The box a new comment is written in, at the top of the comments panel. */
export function Composer({
  anchor,
  mode = {},
  doc,
  people,
  onSaved,
  onCancel,
}: {
  anchor: Anchor;
  mode?: StartMode;
  doc: Course;
  people: Mentionable[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const fetcher = useFetcher<Saved>();
  const saved = fetcher.state === "idle" && Boolean(fetcher.data) && !fetcher.data?.error;
  // biome-ignore lint/correctness/useExhaustiveDependencies: told once, when the comment has been saved.
  useEffect(() => {
    if (saved) onSaved();
  }, [saved]);
  const suggesting = mode.suggest !== undefined;
  // The box opens in the panel beside the page: it is brought into view, ready to type in.
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
    const first = box.current?.querySelector<HTMLTextAreaElement>(
      suggesting ? "#comment-wording" : "#comment-text",
    );
    first?.focus({ preventScroll: true });
    if (suggesting) first?.select();
  }, [suggesting]);
  const [label, setLabel] = useState("");
  const [severity, setSeverity] = useState<"suggestion" | "must">("suggestion");
  const [links, setLinks] = useState<{ url: string; name: string }[]>([]);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [recording, setRecording] = useState<Recording | null>(null);
  const [fileCount, setFileCount] = useState(0);
  const [problem, setProblem] = useState("");
  const labels = mode.question ? QUESTION_LABELS : COMMENT_LABELS;
  const quote = anchor.kind === "item" ? anchor.quote : "";
  // What a comment can still carry besides the files: its links and its spoken comment count towards the five.
  const roomForFiles = ATTACH.perComment - links.length - (recording ? 1 : 0);
  const addLink = () => {
    const url = (document.getElementById("comment-link") as HTMLInputElement | null)?.value ?? "";
    const name = (document.getElementById("comment-link-name") as HTMLInputElement | null)?.value ?? "";
    const link = cleanLink(url, name);
    if (!link) {
      setLinkError("Give a web address, such as https://example.org/page.");
      return;
    }
    setLinks((l) => [...l, link]);
    setLinking(false);
    setLinkError("");
  };
  // A message goes as soon as what caused it is put right; the site's answer to the last try goes too once anything
  // in the box changes.
  const [dismissed, setDismissed] = useState<Saved | null>(null);
  const clearProblem = () => {
    if (problem) setProblem("");
    if (fetcher.data?.error) setDismissed(fetcher.data);
  };
  const error = problem || (fetcher.data?.error && fetcher.data !== dismissed ? fetcher.data.message : "");
  return (
    <fetcher.Form
      ref={box}
      method="post"
      encType="multipart/form-data"
      className="rv-comp"
      aria-labelledby="comment-new"
      onInput={(e) => {
        if ((e.target as HTMLElement).id === "comment-text") clearProblem();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const text = String(fd.get("text") ?? "").trim();
        if (recording && !text) {
          setProblem("Write what you said too, so that everyone can read it.");
          form.querySelector<HTMLElement>("#comment-text")?.focus();
          return;
        }
        if (!suggesting && !text && !label) {
          setProblem("Choose a label or write a comment.");
          form.querySelector<HTMLElement>("#comment-text")?.focus();
          return;
        }
        // Each picture is described: the words are what someone who cannot see it is told it shows.
        const undescribed = [...form.querySelectorAll<HTMLInputElement>("[data-picture-description]")].find(
          (el) => !el.value.trim(),
        );
        if (undescribed) {
          setProblem("Describe each picture in a few words, for anyone who cannot see it.");
          undescribed.focus();
          return;
        }
        setProblem("");
        for (const l of links) fd.append("link", JSON.stringify(l));
        if (recording) {
          fd.append(
            "recording",
            new File([recording.blob], `spoken.${recording.extension}`, { type: recording.type }),
          );
          // Its length, kept with it: a recording made in the browser does not always say how long it is.
          fd.append("recording_seconds", String(recording.seconds));
        }
        fetcher.submit(fd, { method: "post", encType: "multipart/form-data" });
      }}
    >
      <input type="hidden" name="intent" value="comment" />
      <input type="hidden" name="anchor" value={JSON.stringify(anchor)} />
      <input type="hidden" name="label" value={label} />
      <input type="hidden" name="severity" value={severity} />
      <h3 className="rv-on" id="comment-new">
        {suggesting ? "Suggest an edit to" : "New comment on"} {anchorLabel(anchor, doc)}
      </h3>
      {/* A whole block's words are in the box to change, so they are not quoted above it as well. */}
      {quote && !(suggesting && mode.whole) && (
        <blockquote className="rv-cq" data-comment-quote="">
          {quote}
        </blockquote>
      )}
      {suggesting && (
        <div className="rv-fld">
          <label htmlFor="comment-wording">
            {mode.whole ? "Your wording for the whole block" : "Your wording for these words"}
          </label>
          <textarea
            id="comment-wording"
            name="suggestion"
            className="k-field"
            rows={3}
            maxLength={4000}
            defaultValue={mode.suggest}
          />
        </div>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that choose one label, or none, not a form field. */}
      <div className="k-chips rv-labs" role="group" aria-label="Label (optional)">
        {labels.map((l) => (
          <button
            key={l}
            type="button"
            className="k-chip"
            aria-pressed={label === l}
            onClick={() => {
              setLabel(label === l ? "" : l);
              if (label !== l) clearProblem();
            }}
          >
            {l}
          </button>
        ))}
      </div>
      <MentionField
        people={people}
        multiline
        id="comment-text"
        name="text"
        label={suggesting ? "Why (if it is not obvious)" : "Your comment"}
        placeholder={suggesting ? "Why (if it is not obvious)" : "What should change?"}
        className="k-field"
        required={false}
      />
      <Recorder
        recording={recording}
        onChange={(r) => {
          setRecording(r);
          if (!r) clearProblem();
        }}
      />
      {(links.length > 0 || linking) && (
        <ul className="rv-atts" aria-label="Links you are attaching">
          {links.map((l, i) => (
            <li key={l.url} className="rv-att">
              <RvIcon name="link" size={16} />
              <span>{l.name}</span>
              <button
                type="button"
                className="rv-attx"
                aria-label={`Remove the link ${l.name}`}
                onClick={() => setLinks((x) => x.filter((_, j) => j !== i))}
              >
                <RvIcon name="x" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {linking && (
        <div className="rv-linkf">
          <label htmlFor="comment-link">Link</label>
          <input
            id="comment-link"
            className="k-field"
            type="text"
            inputMode="url"
            placeholder="https://"
            aria-invalid={linkError ? true : undefined}
            aria-describedby={linkError ? "comment-link-error" : undefined}
            onInput={() => setLinkError("")}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addLink();
              }
            }}
          />
          <label htmlFor="comment-link-name">What it is (optional)</label>
          <input id="comment-link-name" className="k-field" type="text" maxLength={200} />
          {linkError && (
            <p role="alert" className="rv-err" id="comment-link-error">
              {linkError}
            </p>
          )}
          <div className="rv-crow">
            <button type="button" className="cv-tbtn" onClick={() => setLinking(false)}>
              Cancel
            </button>
            <button type="button" className="cv-tbtn" onClick={addLink}>
              Add the link
            </button>
          </div>
        </div>
      )}
      <div className="rv-tools">
        <FilePicker
          id="comment-files"
          label="Attach files or pictures"
          describe
          max={roomForFiles}
          tooMany={`A comment can carry up to ${ATTACH.perComment} files and links in all, so only the first ${Math.max(0, roomForFiles)} ${roomForFiles === 1 ? "file was" : "files were"} kept.`}
          onChange={(n) => {
            setFileCount(n);
            clearProblem();
          }}
        />
        {!linking && links.length + fileCount + (recording ? 1 : 0) < ATTACH.perComment && (
          <button type="button" className="cv-tbtn" onClick={() => setLinking(true)}>
            <RvIcon name="link" size={16} />
            Add a link
          </button>
        )}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: two buttons that choose one of two, not a form field. */}
      <div className="k-seg rv-sev" role="group" aria-label="Must fix, or a suggestion">
        <button
          type="button"
          aria-pressed={severity === "suggestion"}
          onClick={() => setSeverity("suggestion")}
        >
          Suggestion
        </button>
        <button type="button" aria-pressed={severity === "must"} onClick={() => setSeverity("must")}>
          Must fix
        </button>
      </div>
      {error && (
        <p role="alert" className="rv-err">
          {error}
        </p>
      )}
      <div className="rv-crow">
        <button type="button" className="k-btn k-btn-alt" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="k-btn k-btn-pri" disabled={fetcher.state !== "idle"}>
          {suggesting ? "Add suggestion" : "Add comment"}
        </button>
      </div>
    </fetcher.Form>
  );
}

/**
 * A saved spoken comment on its card: its name with its length, and its player. The length shown in words is read
 * from the sound itself, as the player reads it, in whole seconds, so the two always agree; until it is known the
 * length kept when it was recorded is shown.
 */
function Voice({ src, name, author }: { src: string; name: string; author: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    const el = audio.current;
    return el ? measureLength(el, (s) => setSeconds(Math.floor(s))) : undefined;
  }, []);
  return (
    <>
      <span className="rv-vt">
        <RvIcon name="mic" size={16} />
        <span data-voice-length="">{seconds !== null ? `Spoken comment, ${clock(seconds)}` : name}</span>
        <span className="rv-vs">The words above are what was said.</span>
      </span>
      {/* biome-ignore lint/a11y/useMediaCaption: what was said is written out in the comment above it. */}
      <audio ref={audio} controls preload="metadata" src={src} aria-label={`Spoken comment by ${author}`} />
    </>
  );
}

/** What is attached to a comment: pictures shown, files to download, links to open, a spoken comment to play. */
function Attachments({ c, courseId }: { c: Numbered; courseId: string }) {
  if (c.attachments.length === 0) return null;
  const href = (id: string) => `/admin/courses/${courseId}/review/files/${id}`;
  return (
    <ul className="rv-atts" aria-label={`Attached to comment ${c.n}`}>
      {c.attachments.map((a) =>
        a.kind === "recording" ? (
          <li key={a.id} className="rv-voice" data-recording="">
            <Voice src={href(a.id)} name={a.name} author={c.author} />
          </li>
        ) : a.kind === "picture" ? (
          <li key={a.id} className="rv-attp">
            <a href={href(a.id)} target="_blank" rel="noopener noreferrer">
              {/* Its description, never its file name (WCAG 1.1.1); one attached before descriptions says so. */}
              <img
                src={href(a.id)}
                alt={
                  a.description
                    ? `Attached by ${c.author}: ${a.description}`
                    : `A picture attached by ${c.author}, not described`
                }
                className="rv-cimg"
              />
            </a>
          </li>
        ) : a.kind === "link" ? (
          <li key={a.id} className="rv-att">
            <RvIcon name="link" size={16} />
            <a href={a.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow">
              {a.name}
              <span className="sr-only"> (link, opens in a new tab)</span>
            </a>
          </li>
        ) : (
          <li key={a.id} className="rv-att">
            <RvIcon name="clip" size={16} />
            <a href={href(a.id)} download>
              {a.name}
              <span className="sr-only"> (download)</span>
            </a>
            <small>{size(a.size)}</small>
          </li>
        ),
      )}
    </ul>
  );
}

/** One comment in the comments panel: its number, who wrote it, what it quotes, its replies and what can be done. */
export function CommentCard({
  c,
  doc,
  me,
  showWhere,
  onGo,
  canReply,
  people,
}: {
  c: Numbered;
  doc: Course;
  me: { id: string; canManage: boolean };
  /** Say where the comment is: in the list of every open comment. */
  showWhere: boolean;
  onGo: () => void;
  canReply: boolean;
  people: Mentionable[];
}) {
  const fetcher = useFetcher<Saved>();
  const { courseId, courseState, roundId } = useReviewing();
  // Resolving is the designer's job (decision 0096); a reviewer edits or removes their own comment instead.
  const canResolve = me.canManage;
  const canRemove = c.authorId === me.id && !c.resolved && Boolean(roundId) && c.roundId === roundId;
  // Removing takes two presses: Remove asks first, as a comment and its replies cannot be brought back.
  const [removing, setRemoving] = useState(false);
  const keepIt = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (removing) keepIt.current?.focus();
    else if (asked.current) removeButton.current?.focus();
  }, [removing]);
  // A suggestion for a whole block made before its words were kept with it shows the block's words as they are.
  const quote = c.anchor.kind === "item" ? c.anchor.quote : "";
  const was = quote || (c.suggestion !== null && !c.accepted ? wordsOfBlock(c.anchor, doc) : "");
  const where = showWhere ? anchorLabel(c.anchor, doc) : placeOnPage(c.anchor, doc);
  return (
    <li
      id={`comment-${c.id}`}
      tabIndex={-1}
      className={`rv-cc${c.resolved ? " res" : ""}`}
      data-comment={c.n}
      data-severity={c.severity}
    >
      <div className="rv-ch">
        <PinNumber c={c} off={c.resolved} named />
        <b>{c.author}</b>
        <small>
          {c.round ? `Round ${c.round}` : "Between rounds"} · {severityLabel(c.severity)}
          {c.resolved ? " · resolved" : ""}
        </small>
      </div>
      {(c.label || c.suggestion !== null) && (
        <p className="rv-tags">
          {c.suggestion !== null && <span className="rv-tag">Suggested edit</span>}
          {c.label && (
            <span className="rv-tag" data-label="">
              {c.label}
            </span>
          )}
        </p>
      )}
      {where && (
        <p className="rv-cw" data-comment-place="">
          {where}
        </p>
      )}
      {c.suggestion !== null ? (
        <div className="rv-cq rv-sg" data-suggestion="">
          {was ? (
            <>
              <span className="rv-sgk">Now</span>
              <del>{was}</del>
              <span className="rv-sgk">Suggested</span>
              <ins>{c.suggestion}</ins>
            </>
          ) : (
            <>
              <span className="rv-sgk">Suggested wording for the whole block</span>
              <ins>{c.suggestion}</ins>
            </>
          )}
        </div>
      ) : (
        quote && (
          <blockquote className="rv-cq" data-comment-quote="">
            {quote}
          </blockquote>
        )
      )}
      {c.text && (
        <p className="rv-ct">
          <WithMentions text={c.text} names={c.mentions} />
        </p>
      )}
      {c.imageKey && <img src={fileUrl(c.imageKey)} alt={`Attached by ${c.author}`} className="rv-cimg" />}
      <Attachments c={c} courseId={courseId} />
      {c.accepted && <p className="rv-cw">Accepted into the draft.</p>}
      {c.replies.map((r) => (
        <div key={r.id} className="rv-rep">
          <b>{r.author}</b>
          <p>
            <WithMentions text={r.text} names={r.mentions} />
          </p>
        </div>
      ))}
      {fetcher.data?.error && (
        <p role="alert" className="rv-err">
          {fetcher.data.message}
        </p>
      )}
      <div className="rv-cf">
        <button type="button" className="cv-tbtn" onClick={onGo}>
          Go to it
        </button>
        {canResolve && (
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value={c.resolved ? "reopen" : "resolve"} />
            <input type="hidden" name="commentId" value={c.id} />
            <button type="submit" className="cv-tbtn">
              {c.resolved ? "Reopen" : "Resolve"}
            </button>
          </fetcher.Form>
        )}
        {me.canManage && c.suggestion !== null && !c.accepted && !c.resolved && courseState === "draft" && (
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="accept" />
            <input type="hidden" name="commentId" value={c.id} />
            <button type="submit" className="cv-tbtn" aria-label={`Accept suggestion ${c.n} into the draft`}>
              Accept
            </button>
          </fetcher.Form>
        )}
        {canRemove && !removing && (
          <button
            ref={removeButton}
            type="button"
            className="cv-tbtn"
            aria-label={`Remove comment ${c.n}`}
            onClick={() => {
              asked.current = true;
              setRemoving(true);
            }}
          >
            Remove
          </button>
        )}
      </div>
      {canRemove && removing && (
        <fetcher.Form method="post" className="rv-rmq" data-remove-confirm="">
          <input type="hidden" name="intent" value="remove" />
          <input type="hidden" name="commentId" value={c.id} />
          <p id={`remove-${c.id}`}>
            Remove comment {c.n}
            {c.replies.length
              ? ` and ${c.replies.length === 1 ? "its reply" : `its ${c.replies.length} replies`}`
              : ""}
            ? It cannot be brought back.
          </p>
          <div className="rv-crow">
            <button ref={keepIt} type="button" className="cv-tbtn" onClick={() => setRemoving(false)}>
              Keep it
            </button>
            <button
              type="submit"
              className="cv-tbtn rv-danger"
              aria-describedby={`remove-${c.id}`}
              disabled={fetcher.state !== "idle"}
            >
              Remove comment {c.n}
            </button>
          </div>
        </fetcher.Form>
      )}
      {me.canManage && c.suggestion !== null && !c.accepted && !c.resolved && courseState !== "draft" && (
        <p className="rv-cw">You can accept this once the course is back in draft.</p>
      )}
      {/* A question about my comment can be answered even once the designer's change has marked the comment done. */}
      {canReply &&
        (!c.resolved || (c.authorId === me.id && (c.replies.at(-1)?.authorId ?? me.id) !== me.id)) && (
          <fetcher.Form method="post" encType="multipart/form-data" className="rv-reply">
            <input type="hidden" name="intent" value="comment" />
            <input type="hidden" name="parentId" value={c.id} />
            <MentionField
              people={people}
              id={`reply-${c.id}`}
              name="text"
              label={replyTo(c, me.id)}
              placeholder="Reply"
              className="k-field"
            />
            <button type="submit" className="cv-tbtn">
              Reply
            </button>
          </fetcher.Form>
        )}
    </li>
  );
}
