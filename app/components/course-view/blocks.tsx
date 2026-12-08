import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { type Block, blockFilled, type Item, type MediaWidth, widthOf } from "~/config/course-model";
import { markQuick, type QuickMark } from "~/config/practice";
import { AddonBlockView } from "../addon-course";
import { CourseLine, CourseText } from "../course-text";
import { CvIcon } from "./icons";

/**
 * A page's blocks as the learner sees them (docs/features/course-view.md, sections 4 and 9). The same component
 * draws the course view, the builder's Preview, Claude's drafts in the builder and the review screens.
 */

export const fileUrl = (key: string) => `/files/${key}`;

/**
 * Marks a quick question inside a page on the server, for a learner's page, whose quick questions hold no answers
 * (security review M4). Left unset (the builder's Preview, the review screens), the block marks itself.
 */
export const QuickMarking = createContext<
  ((blockId: string, optionId: string) => Promise<QuickMark | null>) | null
>(null);

/** A quick question inside a page: answered by a tap, explained at once, never counted or recorded. */
export function QuickQuestion({
  text,
  options,
  heading = "h2",
  tag = "Quick question",
  title = "It doesn't count",
  ask,
}: {
  text: string;
  /** With `ask`, only each answer's id and words are used: the server says which is right. */
  options: { id: string; text: string; correct?: boolean; feedback?: string }[];
  heading?: "h2" | "h3";
  tag?: string;
  /** The words of its heading, after the tag. */
  title?: string;
  /** Marks the answer picked on the server; without it the question marks itself from its options. */
  ask?: (optionId: string) => Promise<QuickMark | null>;
}) {
  const [picked, setPicked] = useState<{ id: string; mark: QuickMark } | null>(null);
  const latest = useRef("");
  const id = useId().replace(/:/g, "");
  const H = heading;
  const pick = async (optionId: string) => {
    latest.current = optionId;
    const m = ask
      ? await ask(optionId)
      : markQuick(
          options.map((o) => ({ ...o, correct: Boolean(o.correct), feedback: o.feedback ?? "" })),
          optionId,
        );
    // Only the last answer picked is shown, whichever reply comes back first.
    if (m && latest.current === optionId) setPicked({ id: optionId, mark: m });
  };
  return (
    <section className="cv-quick" aria-labelledby={`${id}-q`} data-quick-question="">
      <H id={`${id}-h`} className="cv-kind">
        <span>{tag}</span>
        <span aria-hidden="true">·</span>
        <span className="sr-only">: </span>
        <span>{title}</span>
      </H>
      <p className="cv-q" id={`${id}-q`}>
        {text}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of answer buttons, named by the question, not a form. */}
      <div className="cv-wopts" role="group" aria-labelledby={`${id}-q`}>
        {options.map((o, i) => {
          const state = picked?.id === o.id ? (picked.mark.correct ? "is-right" : "is-wrong") : "";
          return (
            <button
              key={o.id}
              type="button"
              className={`cv-wopt ${state}`}
              aria-pressed={picked?.id === o.id}
              onClick={() => void pick(o.id)}
            >
              {/* The answer's letter; once picked, a tick or a cross in its place, with the same in words. */}
              <span className="cv-wl" aria-hidden="true">
                {state ? (
                  <CvIcon name={state === "is-right" ? "tick" : "cross"} size={16} />
                ) : (
                  String.fromCharCode(65 + (i % 26))
                )}
              </span>
              <span>{o.text}</span>
              {state && (
                <span className="sr-only">{state === "is-right" ? "(right)" : "(not this one)"}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="cv-wfb" role="status">
        {picked && (
          <p>
            <b>{picked.mark.correct ? "Right." : "Not quite."}</b> {picked.mark.says}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * One frame for every kind of media (docs/features/course-view.md, section 4a): a plate that holds it, then one
 * line saying what it is, its caption and what you can do with it. Words that go with it (a picture's description,
 * a video's transcript) show and hide under the line.
 */
export function MediaFrame({
  kind,
  caption,
  width = "column",
  plate = "",
  more,
  actions,
  children,
  ...rest
}: {
  /** What it is, in a word or two: "Picture", "Video · 2 min". */
  kind: string;
  caption?: ReactNode;
  /** The reading column, wider than the column, or the whole pane. */
  width?: "column" | "wide" | "full";
  /** More class names for the plate: "v" for a dark one, "doc" and "pack" for their heights. */
  plate?: string;
  more?: { label: string; content: ReactNode };
  actions?: ReactNode;
  children: ReactNode;
} & { [attr: `data-${string}`]: string }) {
  const [open, setOpen] = useState(false);
  const id = useId().replace(/:/g, "");
  return (
    <figure className={`cv-media${width === "column" ? "" : ` ${width}`}`} {...rest}>
      <div className={`cv-plate${plate ? ` ${plate}` : ""}`}>{children}</div>
      <figcaption>
        <div className="cv-mline">
          <span className="cv-kind">{kind}</span>
          <span className="cv-capt">{caption}</span>
          {more && (
            <button
              type="button"
              className="cv-tbtn"
              aria-expanded={open}
              aria-controls={`${id}-more`}
              onClick={() => setOpen((o) => !o)}
            >
              {more.label}
            </button>
          )}
          {actions}
        </div>
        {more && (
          <div className="cv-more" id={`${id}-more`} hidden={!open} data-media-more="">
            {more.content}
          </div>
        )}
      </figcaption>
    </figure>
  );
}

/** A picture at full size, over the course: a dialog that Escape or Close shuts. */
function PictureViewer({
  src,
  alt,
  caption,
  onClose,
}: {
  src: string;
  alt: string;
  caption: string;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
  }, []);
  return createPortal(
    <div
      className="cv-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="Picture, full size"
      data-picture-viewer=""
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
        // Close is the one thing to press, so Tab stays on it.
        if (e.key === "Tab") {
          e.preventDefault();
          close.current?.focus();
        }
      }}
    >
      <div className="cv-vh">
        <h2>Picture</h2>
        <button ref={close} type="button" className="cv-ib" aria-label="Close" onClick={onClose}>
          <CvIcon name="x" size={16} />
        </button>
      </div>
      <div className="cv-vb">
        <img src={src} alt={alt} />
      </div>
      {caption && <p className="cv-vc">{caption}</p>}
    </div>,
    document.body,
  );
}

/**
 * A video's length in whole minutes (at least one), read from the file once the browser knows it, also when it
 * knew it before the page's scripts were ready. Null until then, or when the file does not say.
 */
export function useVideoMinutes(ref: RefObject<HTMLVideoElement | null>, src: string) {
  const [minutes, setMinutes] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again whenever the file changes.
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const read = () => {
      const seconds = video.duration;
      setMinutes(Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : null);
    };
    if (video.readyState >= 1) read();
    video.addEventListener("loadedmetadata", read);
    return () => video.removeEventListener("loadedmetadata", read);
  }, [ref, src]);
  return minutes;
}

/**
 * A video in the media frame: never starts by itself, captions on where there are any, the transcript under the
 * line. A video item and a video inside a page are both drawn by this.
 */
export function VideoFrame({
  fileKey,
  captionsKey,
  describedKey,
  lang,
  transcript,
  kind,
  caption,
  width = "wide",
  label,
  onEnded,
}: {
  fileKey: string;
  captionsKey: string;
  /** The same video with audio description, when the author has added one (WCAG 1.2.5). */
  describedKey?: string;
  /** The language of the captions: the course's, or English. */
  lang?: string;
  transcript: string;
  kind: string;
  caption: ReactNode;
  width?: MediaWidth;
  /** The video's name for a screen reader, when its caption does not give it. */
  label?: string;
  onEnded?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  // Audio description: the described version plays from the same point, playing on if it was playing.
  const [described, setDescribed] = useState(false);
  const resume = useRef<{ at: number; playing: boolean } | null>(null);
  const shownKey = described && describedKey ? describedKey : fileKey;
  const switchDescribed = () => {
    const v = ref.current;
    resume.current = v ? { at: v.currentTime, playing: !v.paused } : null;
    setDescribed((d) => !d);
  };
  // Captions show from the start: the browser's own "default" is not followed by every browser.
  // biome-ignore lint/correctness/useExhaustiveDependencies: set once for each video.
  useEffect(() => {
    const track = ref.current?.textTracks?.[0];
    if (track) track.mode = "showing";
  }, [shownKey, captionsKey]);
  // Its length, from the file itself when the course does not give one.
  const minutes = useVideoMinutes(ref, fileKey);
  const shownKind = kind.includes("·") || minutes === null ? kind : `${kind} · ${minutes} min`;
  return (
    <MediaFrame
      kind={shownKind}
      caption={caption}
      width={width}
      plate="v"
      data-video=""
      more={
        transcript
          ? {
              label: "Transcript",
              content: (
                <div data-transcript="">
                  <CourseText text={transcript} />
                </div>
              ),
            }
          : undefined
      }
    >
      {/* biome-ignore lint/a11y/useMediaCaption: captions are added below when the author has uploaded them. */}
      <video
        ref={ref}
        controls
        playsInline
        preload="metadata"
        src={fileUrl(shownKey)}
        aria-label={label}
        onEnded={onEnded}
        onLoadedMetadata={(e) => {
          const r = resume.current;
          if (!r) return;
          resume.current = null;
          e.currentTarget.currentTime = r.at;
          if (r.playing) void e.currentTarget.play().catch(() => {});
        }}
      >
        {captionsKey && (
          <track
            kind="captions"
            src={fileUrl(captionsKey)}
            srcLang={lang || "en"}
            label={lang && lang !== "en" && !lang.startsWith("en-") ? "Captions" : "English"}
            default
          />
        )}
      </video>
      {describedKey && (
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm cv-audesc"
          aria-pressed={described}
          onClick={switchDescribed}
          data-audio-description=""
        >
          Audio description {described ? "on" : "off"}
        </button>
      )}
    </MediaFrame>
  );
}

/** A document inside a page: one line with Open and Download, as learners see it (the builder shows the same). */
export function DocumentLine({ block }: { block: Extract<Block, { type: "document" }> }) {
  if (!block.fileKey) return <p className="cv-missing">No document selected</p>;
  const name = block.caption.trim() || block.fileName || "Document";
  const width = widthOf(block);
  return (
    <div className={`cv-docl${width === "column" ? "" : ` ${width}`}`} data-document-block="">
      <span className="cv-docpic" aria-hidden="true">
        <CvIcon name="doc" size={20} />
      </span>
      <div className="min-w-0">
        <b>{name}</b>
        <small>Document{block.fileName ? ` · ${block.fileName}` : ""}</small>
      </div>
      <a
        href={fileUrl(block.fileKey)}
        target="_blank"
        rel="noreferrer"
        className="cv-tbtn"
        aria-label={`Open ${name} (opens in a new tab)`}
      >
        Open
      </a>
      <a href={`${fileUrl(block.fileKey)}?download=1`} className="cv-tbtn" aria-label={`Download ${name}`}>
        Download
      </a>
    </div>
  );
}

function Picture({ block }: { block: Extract<Block, { type: "image" }> }) {
  const [big, setBig] = useState(false);
  const enlarge = useRef<HTMLButtonElement>(null);
  if (!block.imageKey) return <p className="cv-missing">No picture selected</p>;
  return (
    <>
      <MediaFrame
        kind="Picture"
        caption={block.caption}
        // Beside the words it explains, a picture keeps to its half of the row.
        width={block.beside ? "column" : widthOf(block)}
        data-picture=""
        more={
          block.description?.trim()
            ? { label: "Description", content: <p data-picture-description="">{block.description}</p> }
            : undefined
        }
        actions={
          <button
            ref={enlarge}
            type="button"
            className="cv-tbtn"
            aria-haspopup="dialog"
            onClick={() => setBig(true)}
          >
            Enlarge
          </button>
        }
      >
        <img src={fileUrl(block.imageKey)} alt={block.alt} />
      </MediaFrame>
      {big && (
        <PictureViewer
          src={fileUrl(block.imageKey)}
          alt={block.alt}
          caption={block.caption}
          onClose={() => {
            setBig(false);
            enlarge.current?.focus();
          }}
        />
      )}
    </>
  );
}

/**
 * A table (decision 0078): a real table with its caption, the first row as column headings when it holds them, and
 * on a narrow screen a frame that scrolls sideways, reachable from the keyboard and named by the caption.
 */
function TableView({ block }: { block: Extract<Block, { type: "table" }> }) {
  const [head, ...body] = block.header ? block.rows : [null, ...block.rows];
  const name = block.caption.trim() || "Table";
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a frame that scrolls must be reachable from the keyboard (WCAG 2.1.1).
    <section className="cv-table" aria-label={name} tabIndex={0} data-table="">
      <table>
        {block.caption.trim() && <caption>{block.caption}</caption>}
        {head && (
          <thead>
            <tr>
              {head.map((cell, c) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity beyond their place.
                <th key={c} scope="col">
                  <CourseLine text={cell} />
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {body.map((row, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity beyond their place.
            <tr key={r}>
              {(row ?? []).map((cell, c) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity beyond their place.
                <td key={c}>
                  <CourseLine text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A callout's kind in words, as the course builder names them, and its mark. */
const CALLOUT = {
  note: { words: "Note", icon: "info" },
  key: { words: "Key point", icon: "mark" },
  fault: { words: "If you find a fault", icon: "alert" },
} as const;

export function BlockView({ block }: { block: Block }) {
  const marking = useContext(QuickMarking);
  switch (block.type) {
    case "heading":
      // A real heading at its level, so a screen reader's list of headings follows the page (WCAG 1.3.1).
      return block.level === 3 ? (
        <h3 className="cv-bh cv-bh3" style={block.align ? { textAlign: block.align } : undefined}>
          {block.text}
        </h3>
      ) : (
        <h2 className="cv-bh" style={block.align ? { textAlign: block.align } : undefined}>
          {block.text}
        </h2>
      );
    case "text":
      return block.align ? (
        <div style={{ textAlign: block.align }}>
          <CourseText text={block.text} className="cv-text" />
        </div>
      ) : (
        <CourseText text={block.text} className="cv-text" />
      );
    case "table":
      return <TableView block={block} />;
    case "callout": {
      const tone = block.tone ?? "note";
      return (
        <div className={`cv-rule ${tone}`} data-callout={tone} role="note">
          <span className="cv-mk" aria-hidden="true">
            <CvIcon name={CALLOUT[tone].icon} size={16} />
          </span>
          <div className="min-w-0">
            <span className="cv-kind">{CALLOUT[tone].words}</span>
            {block.title?.trim() && <b className="block">{block.title}</b>}
            <CourseText text={block.text} />
          </div>
        </div>
      );
    }
    case "image":
      return <Picture block={block} />;
    case "video":
      return block.fileKey ? (
        <VideoFrame
          fileKey={block.fileKey}
          captionsKey={block.captionsKey}
          describedKey={block.describedKey}
          transcript={block.transcript}
          kind="Video"
          caption={block.caption}
          width={widthOf(block)}
          label={block.caption.trim() ? undefined : "Video"}
        />
      ) : (
        <p className="cv-missing">No video selected</p>
      );
    case "document":
      return <DocumentLine block={block} />;
    case "steps":
      return (
        <ol className="cv-checks" data-steps="">
          {block.steps.map((s, i) => (
            <li key={s.id}>
              <span className="cv-num" aria-hidden="true">
                {i + 1}
              </span>
              <div className="min-w-0">
                <span className="sr-only">Step {i + 1}: </span>
                {s.title && <h3>{s.title}</h3>}
                {s.text && <p>{s.text}</p>}
              </div>
            </li>
          ))}
        </ol>
      );
    case "example":
      return (
        <section className="cv-ex" data-example="" aria-label={`Worked example: ${block.title}`}>
          <span className="cv-tag">Worked example</span>
          {block.title && <h2 className="cv-h2">{block.title}</h2>}
          <ol className="cv-exsteps">
            {block.steps.map((s, i) => (
              <li key={s.id} className={s.key ? "key" : ""}>
                <span className="cv-exn" aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  {s.key && <span className="sr-only">The key step: </span>}
                  {s.text}
                </span>
              </li>
            ))}
          </ol>
          {block.outcome && <p className="cv-exout">{block.outcome}</p>}
        </section>
      );
    case "question":
      return (
        <QuickQuestion
          text={block.text}
          options={block.options}
          ask={marking ? (optionId) => marking(block.id, optionId) : undefined}
        />
      );
    case "addon":
      return <AddonBlockView block={block} />;
  }
}

/**
 * A page's blocks in order. A picture set to sit beside the words it explains is drawn beside the block after it
 * on a wide screen, and above it on a narrow one.
 */
export function PageBlocks({ blocks: all }: { blocks: Block[] }) {
  // A block with nothing in it yet (a heading with no words, a picture with no file) is left out for learners: an
  // empty heading is still read out as one, and "No picture selected" is a note for the designer (FA2).
  const blocks = all.filter(blockFilled);
  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    const next = blocks[i + 1];
    if (b.type === "image" && b.beside && next) {
      out.push(
        <div key={b.id} className="cv-beside" data-beside="">
          <BlockView block={b} />
          <div className="min-w-0">
            <BlockView block={next} />
          </div>
        </div>,
      );
      i++;
      continue;
    }
    out.push(<BlockView key={b.id} block={b} />);
  }
  return <>{out}</>;
}

/** A page item: its key point first, then its blocks. */
export function PageItemView({ item }: { item: Extract<Item, { kind: "page" }> }) {
  return (
    <>
      {item.lead?.trim() && (
        <p className="cv-lead" data-page-lead="">
          {item.lead}
        </p>
      )}
      <div className="cv-body">
        <PageBlocks blocks={item.blocks} />
      </div>
    </>
  );
}
