import {
  type CSSProperties,
  forwardRef,
  type MutableRefObject,
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AddonBlockEdit,
  AddonBlockMissing,
  AddonBlockView,
  type AddonCoursePart,
  blankAddonBlock,
  useAddonBlockCheck,
  useAddonCourseParts,
} from "~/components/addon-course";
import { useIconFor } from "~/components/brand-context";
import { BlockView, fileUrl } from "~/components/course-player";
import {
  clearColour,
  domToMarkup,
  linkAround,
  markupToHtml,
  setLink,
  splitAtLines,
  toggleMark,
  type WrapMark,
} from "~/components/course-text";
import { HelpHint } from "~/components/help-hint";
import { type LinkChoice, LinkPop } from "~/components/link-pop";
import type { BlockPayload } from "~/config/course-claude";
import {
  type Align,
  type Block,
  type BlockType,
  blockFilled,
  blockWords,
  type Item,
  isMediaBlock,
  isTextBlock,
  kindLabel,
  MEDIA_WIDTHS,
  moduleHeading,
  newId,
  newModule,
  widthOf,
} from "~/config/course-model";
import { pageWords, placeOf } from "~/config/course-stages";
import {
  type AnyColour,
  colourLabel,
  isHexColour,
  type PlainMark,
  parseInline,
  plainInline,
  TEXT_COLOURS,
} from "~/config/markup";
import { coloursUsed, colourWarning, warningIn } from "~/config/text-colour";
import {
  CalloutSettings,
  ExampleEditor,
  PictureExtras,
  QuestionBlockEditor,
  StepsEditor,
} from "./block-editors";
import { DraftCard } from "./claude-panel";
import { findItem, move, SidePanel, useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { Field, Inspector } from "./frame";
import { GoneArea, GoneLabel, goneMark, useGoneComment } from "./gone-comment";
import { BIcon, type BIconName, KindTile } from "./icons";
import {
  AudioEditor,
  EvidenceEditor,
  FormEditor,
  LiveEditor,
  ScenarioEditor,
  SlidesEditor,
  WorkedExampleEditor,
} from "./item-editors";
import { blockForMedia, DocumentBlockEdit, VideoBlockEdit, WIDTH_WORDS, WidthChoice } from "./media";
import { ItemSettings } from "./outline";
import { PackageEditor } from "./package";
import { CopyToPage, LayoutChoice } from "./page-tools";
import { useInItemPop } from "./pop-context";
import {
  AlignChoice,
  blankTable,
  type CellAt,
  ColourMenu,
  cellId,
  STYLES,
  StyleChoice,
  type StyleKey,
  styleOf,
  TableEditor,
} from "./rich-tools";
import { StageWork } from "./stage-work";
import { type ToolGroup, VIEW_WORDS, type ViewWidth } from "./toolbar";
import { CAPTIONS_IN_USE, captionsHelp, UploadField } from "./uploads";

/**
 * Content (docs/features/course-builder.md, "Content"): the selected item's editor. A page is shown as the
 * learner will see it, at the width View as chooses, and edited in place: choosing a block selects it, the
 * toolbar's Format and Block tools and the inspector follow the kind of block, and new blocks come from Insert. Video, document and package items have their
 * editors here too.
 */

/** The kinds of block the product itself has. Add-ons may add more (docs/features/add-ons.md). */
type OwnBlockType = Exclude<BlockType, "addon">;
const BLOCKS: { type: OwnBlockType; label: string; icon: BIconName }[] = [
  { type: "text", label: "Text", icon: "text" },
  { type: "heading", label: "Heading", icon: "heading" },
  { type: "image", label: "Picture", icon: "picture" },
  { type: "video", label: "Video", icon: "video" },
  { type: "document", label: "Document", icon: "document" },
  { type: "callout", label: "Callout", icon: "callout" },
  { type: "table", label: "Table", icon: "table" },
  { type: "steps", label: "Steps", icon: "steps" },
  { type: "example", label: "Worked example", icon: "book" },
  { type: "question", label: "Quick question", icon: "check" },
];
const blockName = (t: BlockType) =>
  BLOCKS.find((x) => x.type === t)?.label ?? (t === "addon" ? "Block from an add-on" : t);
/** A block's name in words: an add-on's block by its own label, and a heading of the second level a subheading. */
const nameOf = (b: Block) =>
  b.type === "addon" ? b.label : b.type === "heading" && b.level === 3 ? "Subheading" : blockName(b.type);
/** The kinds Insert shows in the toolbar; the rest are under its More. */
const INSERT_FIRST: BlockType[] = ["image", "video", "callout", "table", "question"];
/** The kinds that are a run of words, which can be turned into one another. */
const TEXT_KINDS: BlockType[] = ["text", "heading", "callout"];

function newBlock(type: OwnBlockType): Block {
  const id = newId();
  switch (type) {
    case "image":
      return { id, type, imageKey: "", alt: "", caption: "" };
    case "video":
      return { id, type, fileKey: "", fileName: "", captionsKey: "", transcript: "", caption: "" };
    case "document":
      return { id, type, fileKey: "", fileName: "", caption: "" };
    case "table":
      return blankTable(id);
    case "steps":
      return { id, type, steps: [{ id: newId(), title: "", text: "" }] };
    case "example":
      return { id, type, title: "", steps: [{ id: newId(), text: "", key: false }], outcome: "" };
    case "question":
      return {
        id,
        type,
        text: "",
        options: [
          { id: newId(), text: "", correct: true, feedback: "" },
          { id: newId(), text: "", correct: false, feedback: "" },
        ],
      };
    default:
      return { id, type, text: "" };
  }
}

/** The words of course text without their marks, on one line: what a heading keeps when text becomes one. */
const plainWords = (text: string) =>
  text
    .split("\n")
    .map((l) => plainInline(parseInline(l)).trim())
    .filter(Boolean)
    .join(" ");

/**
 * A text block turned into another text kind, keeping its words (and a callout's settings, and how it lines up).
 * A heading takes the words without their marks; `level` 3 makes it a subheading.
 */
function turned(b: Block, type: BlockType, level?: 3): Block {
  if (!isTextBlock(b) || !TEXT_KINDS.includes(type)) return b;
  const align = b.type !== "callout" && b.align ? { align: b.align } : {};
  if (type === "callout")
    return b.type === "callout" ? b : { id: b.id, type: "callout", text: b.text.slice(0, 2000) };
  if (type === "heading")
    return {
      id: b.id,
      type: "heading",
      text: (b.type === "heading" ? b.text : plainWords(b.text)).slice(0, 200),
      ...(level ? { level } : {}),
      ...align,
    };
  return { id: b.id, type: "text", text: b.text.slice(0, 10_000), ...align };
}

type TextHandle = {
  run: (command: string, arg?: string) => void;
  focus: () => void;
  /** Highlights or colours the chosen words; null takes their colour off. */
  mark: (mark: WrapMark | null) => void;
  /** The text cut round the lines the chosen words are on, for a style that applies to them alone. */
  split: () => ReturnType<typeof splitAtLines>;
  /** The chosen words and the link they are in, for the Link pop-up. */
  linkChoice: () => LinkChoice;
  /** Makes the chosen words a link, changes the link they are in, or takes it off (null). */
  link: (href: string | null) => void;
};

/** Course text edited in place, looking as it will to the learner. The docked toolbar drives it. */
const PageText = forwardRef<
  TextHandle,
  {
    value: string;
    label: string;
    disabled: boolean;
    placeholder?: string;
    align?: Align;
    onChange: (markup: string) => void;
    onSlash: () => void;
  }
>(function PageText({ value, label, disabled, placeholder, align, onChange, onSlash }, handle) {
  const ref = useRef<HTMLDivElement>(null);
  const lastSent = useRef<string | null>(null);
  // The words last chosen in this editor, so a tool pressed in the toolbar acts on them.
  const chosen = useRef<Range | null>(null);
  const keep = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && ref.current?.contains(sel.getRangeAt(0).commonAncestorContainer))
      chosen.current = sel.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (chosen.current && sel && el.contains(chosen.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(chosen.current);
    }
  };
  // Load the text when it changes from outside (undo, a kept draft), never while the author types.
  useEffect(() => {
    const el = ref.current;
    if (!el || value === lastSent.current) return;
    el.innerHTML = markupToHtml(value);
    lastSent.current = value;
  }, [value]);
  const emit = () => {
    if (!ref.current) return;
    const md = domToMarkup(ref.current);
    if (md === lastSent.current) return;
    if (md.trim() === "/") {
      ref.current.innerHTML = "";
      lastSent.current = "";
      onChange("");
      onSlash();
      return;
    }
    lastSent.current = md;
    onChange(md);
  };
  useImperativeHandle(handle, () => ({
    focus: () => ref.current?.focus(),
    run: (command, arg) => {
      restore();
      document.execCommand(command, false, arg);
      emit();
    },
    mark: (mark) => {
      const el = ref.current;
      if (!el) return;
      restore();
      if (mark ? toggleMark(el, mark) : clearColour(el)) emit();
      keep();
    },
    split: () => (ref.current ? splitAtLines(ref.current, chosen.current) : null),
    linkChoice: () => {
      const el = ref.current;
      const around = el ? linkAround(el, chosen.current) : null;
      return { words: chosen.current?.toString() ?? "", href: around?.getAttribute("href") ?? null };
    },
    link: (href) => {
      const el = ref.current;
      if (!el || !setLink(el, chosen.current, href)) return;
      emit();
      keep();
    },
  }));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a text area cannot show bold, lists or links while typing.
    <div
      ref={ref}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      tabIndex={0}
      contentEditable={!disabled}
      suppressContentEditableWarning
      data-placeholder={placeholder}
      // An empty block shows what to do in it, so a new page's first block is seen before it is clicked.
      data-empty={placeholder && !value.trim() ? "" : undefined}
      aria-placeholder={placeholder}
      className="course-richtext b-rt"
      style={align ? { textAlign: align } : undefined}
      onInput={emit}
      onBlur={() => {
        keep();
        emit();
      }}
      onKeyUp={keep}
      onMouseUp={keep}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
    />
  );
});

type MarksAt = { bold: boolean; italic: boolean; underline: boolean; highlight: boolean };
const NO_MARKS: MarksAt = { bold: false, italic: false, underline: false, highlight: false };

/**
 * Which marks the words at the cursor in a page's text or a table's cell already have, kept up to date as the cursor moves, so Bold,
 * Italic, Underline and Highlight say whether they are on, to a screen reader as well as on screen (WCAG 4.1.2).
 */
function useMarksAtCursor(): MarksAt {
  const [marks, setMarks] = useState<MarksAt>(NO_MARKS);
  useEffect(() => {
    const look = () => {
      const node = window.getSelection()?.anchorNode ?? null;
      const start = node instanceof Element ? node : (node?.parentElement ?? null);
      const box = start?.closest(".b-rt, .b-tcell");
      // Leaving the text for the toolbar keeps what the words there have, so a pressed button stays pressed.
      if (!start || !box) return;
      const has = (selector: string) => {
        const el = start.closest(selector);
        return Boolean(el && box.contains(el));
      };
      const next = {
        bold: has("strong, b"),
        italic: has("em, i"),
        underline: has("u"),
        highlight: has("mark"),
      };
      setMarks((was) =>
        was.bold === next.bold &&
        was.italic === next.italic &&
        was.underline === next.underline &&
        was.highlight === next.highlight
          ? was
          : next,
      );
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);
  return marks;
}

/** A heading's box made as tall as its words; left at one line while it is not shown and so has no size. */
function fitHeight(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
}

/**
 * A heading typed in place: one line of words that wraps as the learner's heading does, so a long one is seen
 * whole rather than cut off at the edge of the page. A heading holds no line breaks, so Enter adds none.
 */
function HeadingText({
  label,
  className,
  align,
  value,
  disabled,
  onChange,
}: {
  label: string;
  className: string;
  align?: Align;
  value: string;
  disabled: boolean;
  onChange: (text: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the words, and the size they are drawn at (a heading turned into a subheading is a line of smaller words).
  useEffect(() => fitHeight(ref.current), [value, className]);
  // A heading drawn before its pop-up is open has no size to measure (the pop-up opens just after the page inside it
  // is drawn): it is measured again once it is shown, and whenever its width changes.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = -1;
    const watch = new ResizeObserver(([e]) => {
      const w = Math.round(e?.contentRect.width ?? 0);
      if (w === width) return;
      width = w;
      fitHeight(el);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={label}
      className={className}
      style={align ? { textAlign: align } : undefined}
      value={value}
      disabled={disabled}
      maxLength={200}
      placeholder={label}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n+\s*/g, " "))}
    />
  );
}

type PageItem = Extract<Item, { kind: "page" }>;
type Width = ViewWidth;
/** The width a picture, video or document with its file is drawn at, so its block's outline wraps it; else none. */
const mediaWidthOf = (blk: Block) =>
  (blk.type === "image" && blk.imageKey) || ((blk.type === "video" || blk.type === "document") && blk.fileKey)
    ? widthOf(blk)
    : undefined;
/** How wide the page's sheet is drawn for each, in pixels (the desktop's is its widest: it narrows with the pane). */
const WIDTHS: Record<Width, number> = { phone: 390, tablet: 640, desktop: 840 };
/** A callout's kind in words, as the course view names them. */
const CALLOUT_WORDS = { note: "Note", key: "Key point", fault: "If you find a fault" } as const;

export function ContentStage() {
  const b = useBuilder();
  const inPop = useInItemPop();
  const { doc, editable, setNotice } = b;
  const all = doc.modules.flatMap((m) => m.items);
  const content = all.filter((it) => stageOfItem(it) === "content");
  const at = findItem(doc, b.itemId) ?? findItem(doc, content[0]?.id ?? null);
  const item = at?.item ?? null;
  const [blockId, setBlockId] = useState<string | null>(b.blockId);
  // Fix on the readiness list can lead to a block on a page: it is selected, and what is changed under it (its
  // fields, such as a video's captions) is brought into view.
  const fixBlock = item?.kind === "page" && item.blocks.some((x) => x.id === b.blockId) ? b.blockId : null;
  useEffect(() => {
    if (!fixBlock) return;
    setBlockId(fixBlock);
    const t = window.setTimeout(() => {
      const el = document.querySelector(`[data-block="${CSS.escape(fixBlock)}"]`);
      (el?.querySelector(".b-imgf, .b-blkf") ?? el)?.scrollIntoView({ block: "center" });
    }, 60);
    return () => window.clearTimeout(t);
  }, [fixBlock]);
  const page = item?.kind === "page" ? item : null;
  const block = page ? (page.blocks.find((x) => x.id === blockId) ?? null) : null;
  const blockNumber = page && block ? page.blocks.indexOf(block) + 1 : undefined;
  const place = item ? placeOf(doc, item.id) : null;
  const index = item ? all.findIndex((x) => x.id === item.id) : -1;
  const open = (it: Item | undefined) => it && b.go({ stage: stageOfItem(it), item: it.id });

  // Drafts from Claude for a block on this page sit on the page, under the block they are for.
  const drafts = b.mode === "ai" ? (b.claude.state?.drafts ?? []) : [];
  const inPlace = drafts.filter(
    (d) =>
      d.kind === "block" &&
      page !== null &&
      d.itemId === page.id &&
      page.blocks.some((x) => x.id === d.blockId),
  );

  // What is done to the page and to the selected block, from the toolbar.
  const editors = useRef(new Map<string, TextHandle>());
  const cellAt = useRef<CellAt | null>(null);
  const focusNext = useRef<string | null>(null);
  const setBlocks = (change: (blocks: Block[]) => Block[], key = "") =>
    b.update((d) => {
      const found = page ? findItem(d, page.id) : null;
      if (found?.item.kind === "page") found.item.blocks = change(found.item.blocks);
      return d;
    }, key);
  const patch = (id: string, change: Partial<Block>, key = "") =>
    setBlocks((list) => list.map((x) => (x.id === id ? ({ ...x, ...change } as Block) : x)), key);
  const addonBlocks = useAddonCourseParts().blocks;
  const insert = (atIndex: number, type: OwnBlockType | AddonCoursePart) => {
    const fresh: Block =
      typeof type === "string"
        ? newBlock(type)
        : {
            id: newId(),
            type: "addon",
            addon: type.addon,
            key: type.key,
            label: type.label.slice(0, 60),
            name: type.name.slice(0, 40),
            data: blankAddonBlock(type),
          };
    setBlocks((list) => {
      const copy = [...list];
      copy.splice(atIndex, 0, fresh);
      return copy;
    });
    setBlockId(fresh.id);
    focusNext.current = fresh.id;
    setNotice(`${typeof type === "string" ? blockName(type) : type.label} added.`);
  };
  const si = page && block ? page.blocks.indexOf(block) : -1;
  // From the toolbar a new block goes after the selected one, or at the end of the page.
  const insertHere = (type: OwnBlockType | AddonCoursePart) =>
    page && insert(si > -1 ? si + 1 : page.blocks.length, type);
  const turnInto = (type: BlockType) => {
    if (!block || !isTextBlock(block) || !TEXT_KINDS.includes(type) || block.type === type) return;
    setBlocks((list) => list.map((x) => (x.id === block.id ? turned(x, type) : x)));
    setNotice(`Turned into a ${blockName(type).toLowerCase()}.`);
  };
  // The Style list: body text, a heading, a subheading or a callout.
  // A style applies to the lines the chosen words are on (spec, "Formatting text"): in a run of several lines the
  // block is cut round them, and the lines before and after stay as they were, with their marks.
  const chooseStyle = (style: StyleKey) => {
    if (!block || !isTextBlock(block) || styleOf(block) === style) return;
    const type: BlockType = style === "h2" || style === "h3" ? "heading" : style;
    const level = style === "h3" ? 3 : undefined;
    const cut = block.type === "heading" ? null : editors.current.get(block.id)?.split();
    if (cut?.chosen && (cut.before || cut.after) && block.type !== "heading") {
      const chosenId = newId();
      const rest = (text: string, id: string): Block =>
        block.type === "callout" ? { ...block, id, text, title: undefined } : { ...block, id, text };
      setBlocks((list) =>
        list.flatMap((x) =>
          x.id !== block.id
            ? [x]
            : [
                ...(cut.before ? [{ ...block, text: cut.before } as Block] : []),
                turned({ ...block, id: chosenId, text: cut.chosen } as Block, type, level),
                ...(cut.after ? [rest(cut.after, newId())] : []),
              ],
        ),
      );
      setBlockId(chosenId);
    } else setBlocks((list) => list.map((x) => (x.id === block.id ? turned(x, type, level) : x)));
    setNotice(`Now ${STYLES.find((s) => s.key === style)?.label.toLowerCase() ?? "changed"}.`);
  };
  // The Link pop-up: the chosen words, and the link they are in, while it is open.
  const [linking, setLinking] = useState<{ blockId: string; choice: LinkChoice } | null>(null);
  const aligned = block && (block.type === "text" || block.type === "heading") ? block : null;
  const setAlign = (align: Align | undefined) => {
    if (!aligned) return;
    setBlocks((list) =>
      list.map((x) => {
        if (x.id !== aligned.id || (x.type !== "text" && x.type !== "heading")) return x;
        const { align: _old, ...rest } = x;
        return (align ? { ...rest, align } : rest) as Block;
      }),
    );
    setNotice(align === "center" ? "Centred." : align === "end" ? "Aligned right." : "Aligned left.");
  };
  const markWords = (mark: WrapMark | null) => block && editors.current.get(block.id)?.mark(mark);
  // The picked colours already in the course, for the picker's "Used in this course".
  const usedColours = useMemo(() => coloursUsed(doc), [doc]);
  const colourWords = (colour: AnyColour | null) => {
    markWords(colour ? { kind: "colour", colour } : null);
    // A picked colour that is hard to read is used all the same, and says so (decision 0091).
    const warning = colour && isHexColour(colour) ? colourWarning(colour) : "";
    setNotice(
      colour
        ? `Coloured ${colourLabel(colour).toLowerCase()}.${warning ? ` ${warning}` : ""}`
        : "Colour taken off.",
    );
  };
  const moveBlock = (by: -1 | 1) => {
    if (!page || si < 0) return;
    const to = si + by;
    if (to < 0 || to >= page.blocks.length) return;
    setBlocks((list) => move(list, si, to));
    setNotice(`Block moved to place ${to + 1} of ${page.blocks.length}.`);
  };
  const duplicateBlock = () => {
    if (!block) return;
    const copy = { ...block, id: newId() } as Block;
    setBlocks((list) => {
      const next = [...list];
      next.splice(si + 1, 0, copy);
      return next;
    });
    setBlockId(copy.id);
    setNotice("Block copied.");
  };
  const removeBlock = () => {
    if (!block) return;
    setBlocks((list) => list.filter((x) => x.id !== block.id));
    setBlockId(null);
    setNotice("Block removed. Undo brings it back.");
  };
  const run = (command: string, arg?: string) => block && editors.current.get(block.id)?.run(command, arg);
  const canWrite = editable && page !== null;
  const text = block !== null && (block.type === "text" || block.type === "callout");
  const marksAt = useMarksAtCursor();
  // A table's cells show their words formatted: Bold, Italic, Underline and Highlight act on the words chosen in the
  // cell last written in, and say whether the words at the cursor there have them, as they do for a page's text.
  const table = block?.type === "table" ? block : null;
  const formatCell = (mark: PlainMark) => {
    const at = cellAt.current;
    if (!table || !at || !document.getElementById(cellId(table.id, at.r, at.c))) {
      setNotice("Choose some words in a cell first.");
      return;
    }
    at.mark(mark);
  };
  const formats = text || Boolean(table);
  const media = block !== null && isMediaBlock(block) ? block : null;
  const tools: ToolGroup[] = page
    ? [
        {
          key: "insert",
          label: "Insert",
          tools: BLOCKS.filter((x) => INSERT_FIRST.includes(x.type)).map((x) => ({
            key: x.type,
            label: x.label,
            icon: x.icon,
            disabled: !canWrite,
            onClick: () => insertHere(x.type),
          })),
          more: [
            ...BLOCKS.filter((x) => !INSERT_FIRST.includes(x.type)).map((x) => ({
              key: x.type,
              label: x.label,
              icon: x.icon,
              disabled: !canWrite,
              onClick: () => insertHere(x.type),
            })),
            ...addonBlocks.map((x) => ({
              key: `${x.addon}:${x.key}`,
              label: x.label,
              icon: "scorm" as const,
              disabled: !canWrite,
              onClick: () => insertHere(x),
            })),
          ],
        },
        {
          key: "format",
          label: "Format",
          compact: true,
          hint: editable && !block ? "Select a block to change it" : undefined,
          tools: [
            ...(media
              ? [
                  {
                    key: "width",
                    label: "Width",
                    only: "bar" as const,
                    control: (
                      <WidthChoice
                        block={media}
                        onWidth={(w) => {
                          patch(media.id, { width: w } as Partial<Block>);
                          setNotice(`Shown at ${WIDTH_WORDS[w].toLowerCase()} width.`);
                        }}
                      />
                    ),
                  },
                  ...MEDIA_WIDTHS.map((w) => ({
                    key: `width-${w}`,
                    label: `${WIDTH_WORDS[w]} width`,
                    only: "menu" as const,
                    disabled: !editable,
                    pressed: widthOf(media) === w,
                    onClick: () => patch(media.id, { width: w } as Partial<Block>),
                  })),
                ]
              : [
                  ...BLOCKS.filter((x) => TEXT_KINDS.includes(x.type)).map((x) => ({
                    key: `turn-${x.type}`,
                    label: `Turn into ${x.label.toLowerCase()}`,
                    only: "menu" as const,
                    disabled: !editable || !block || !isTextBlock(block) || block.type === x.type,
                    onClick: () => turnInto(x.type),
                  })),
                ]),
            ...(media
              ? []
              : [
                  {
                    key: "style",
                    label: "Style",
                    only: "bar" as const,
                    control: <StyleChoice block={block} disabled={!editable} onChoose={chooseStyle} />,
                  },
                  {
                    key: "subheading",
                    label: "Turn into subheading",
                    only: "menu" as const,
                    disabled: !editable || !block || !isTextBlock(block) || styleOf(block) === "h3",
                    onClick: () => chooseStyle("h3"),
                  },
                ]),
            {
              key: "bold",
              label: "Bold",
              icon: "bold" as const,
              disabled: !editable || !formats,
              pressed: formats && marksAt.bold,
              onClick: () => (table ? formatCell("bold") : run("bold")),
            },
            {
              key: "italic",
              label: "Italic",
              icon: "italic" as const,
              disabled: !editable || !formats,
              pressed: formats && marksAt.italic,
              onClick: () => (table ? formatCell("italic") : run("italic")),
            },
            {
              key: "underline",
              label: "Underline",
              icon: "underline" as const,
              disabled: !editable || !formats,
              pressed: formats && marksAt.underline,
              onClick: () => (table ? formatCell("underline") : run("underline")),
            },
            {
              key: "colour",
              label: "Text colour",
              only: "bar" as const,
              control: (
                <ColourMenu
                  disabled={!editable || !text}
                  onColour={colourWords}
                  scheme={doc.theme?.scheme}
                  used={usedColours}
                />
              ),
            },
            ...TEXT_COLOURS.map((c) => ({
              key: `colour-${c.name}`,
              label: `Colour: ${c.label}`,
              only: "menu" as const,
              disabled: !editable || !text,
              onClick: () => colourWords(c.name),
            })),
            {
              key: "highlight",
              label: "Highlight",
              icon: "highlight" as const,
              disabled: !editable || !formats,
              pressed: formats && marksAt.highlight,
              onClick: () => (table ? formatCell("highlight") : markWords({ kind: "mark" })),
            },
            {
              key: "align",
              label: "Alignment",
              only: "bar" as const,
              control: (
                <AlignChoice value={aligned?.align} disabled={!editable || !aligned} onAlign={setAlign} />
              ),
            },
            ...(["start", "center", "end"] as const).map((a) => ({
              key: `align-${a}`,
              label: a === "start" ? "Align left" : a === "center" ? "Centre" : "Align right",
              only: "menu" as const,
              disabled: !editable || !aligned,
              pressed: Boolean(aligned) && (aligned?.align ?? "start") === a,
              onClick: () => setAlign(a === "start" ? undefined : a),
            })),
            {
              key: "list",
              label: "Bulleted list",
              icon: "list" as const,
              disabled: !editable || !text,
              onClick: () => run("insertUnorderedList"),
            },
            {
              key: "numbered",
              label: "Numbered steps",
              icon: "steps" as const,
              disabled: !editable || !text,
              onClick: () => run("insertOrderedList"),
            },
            {
              key: "link",
              label: "Link",
              icon: "link" as const,
              disabled: !editable || !text,
              onClick: () => {
                const h = block && editors.current.get(block.id);
                if (block && h) setLinking({ blockId: block.id, choice: h.linkChoice() });
              },
            },
          ],
        },
        {
          key: "block",
          label: "Block",
          compact: true,
          tools: [
            {
              key: "up",
              label: "Move block up",
              icon: "up",
              disabled: !editable || !block || si === 0,
              onClick: () => moveBlock(-1),
            },
            {
              key: "down",
              label: "Move block down",
              icon: "down",
              disabled: !editable || !block || si === page.blocks.length - 1,
              onClick: () => moveBlock(1),
            },
            {
              key: "copy",
              label: "Copy block",
              icon: "copy",
              disabled: !editable || !block,
              onClick: duplicateBlock,
            },
            ...(editable && block
              ? [
                  {
                    key: "copy-to",
                    label: "Copy to another page",
                    only: "bar" as const,
                    control: <CopyToPage block={block} fromId={page.id} />,
                  },
                ]
              : []),
            {
              key: "remove",
              label: "Remove block",
              icon: "trash",
              disabled: !editable || !block,
              onClick: removeBlock,
            },
          ],
        },
      ]
    : [];

  const words = useMemo(() => (item?.kind === "page" ? pageWords(item) : 0), [item]);
  // What is open, where it sits in the course, and the way to the item before it and after it.
  const head = item && place && (
    <div className="b-ctop">
      <KindTile kind={item.kind} />
      <div className="b-t">
        <div className="flex items-center gap-1">
          <h2 id="content-h">{item.title || kindLabel(item.kind)}</h2>
          {item.kind === "page" && <HelpHint id="builder.page" />}
        </div>
        <span>
          Module {place.part} · item {place.n} of {place.of}
          {item.kind === "page" && (
            <>
              {` · shown as on a ${VIEW_WORDS[b.view].toLowerCase()} · `}
              <span data-page-words="">
                {words} {words === 1 ? "word" : "words"} on this page
              </span>
            </>
          )}
        </span>
        {/* A picked colour that is hard to read (decision 0091): said here where it is seen; a screen reader has
            been told already (the builder's notice). */}
        {warningIn(b.notice) && (
          <p className="b-hint b-colsaid" aria-hidden="true" data-colour-said="">
            {warningIn(b.notice)}
          </p>
        )}
      </div>
      {/* In the item's pop-up, Previous item and Next item are at its foot (decision 0074). */}
      {!inPop && (
        <>
          <button
            type="button"
            className="b-ib"
            aria-label="Previous item"
            title="Previous item"
            disabled={index <= 0}
            onClick={() => open(all[index - 1])}
          >
            <BIcon name="left" size={16} />
          </button>
          <button
            type="button"
            className="b-ib"
            aria-label="Next item"
            title="Next item"
            disabled={index >= all.length - 1}
            onClick={() => open(all[index + 1])}
          >
            <BIcon name="right" size={16} />
          </button>
        </>
      )}
    </div>
  );

  // A file from the library goes after the selected block, or at the end of the page.
  const addFromLibrary = (m: Parameters<typeof blockForMedia>[0]) => {
    if (!page) return;
    const fresh = blockForMedia(m);
    setBlocks((list) => {
      const copy = [...list];
      copy.splice(si > -1 ? si + 1 : copy.length, 0, fresh);
      return copy;
    });
    setBlockId(fresh.id);
    setNotice(`${m.name} added to the page.`);
  };
  const addPart = () => {
    const m = newModule("");
    b.update((d) => ({ ...d, modules: [...d.modules, m] }));
    b.go({ stage: "outline", part: m.id, item: null });
    setNotice("Module added.");
  };

  return (
    <StageWork
      tools={tools}
      view={page !== null && Boolean(place)}
      board={page !== null && Boolean(place)}
      library={{ onAdd: addFromLibrary, pageOpen: page !== null && editable, openId: item?.id ?? null }}
      live={page ? { selected: blockId, onSelect: setBlockId } : undefined}
      panel={
        <SidePanel
          offer={{ place: "content", item, block, blockNumber }}
          context={
            item
              ? block
                ? `For the ${nameOf(block).toLowerCase()} you have selected on “${item.title}”.`
                : `For “${item.title}”. Select a block on the page for jobs about that block.`
              : undefined
          }
          inPlace={inPlace.map((d) => d.id)}
          manual={
            item ? (
              <Inspector
                title={block ? nameOf(block) : kindLabel(item.kind)}
                sub={block ? "Selected block" : item.title || "Untitled"}
              >
                {block && page && <BlockInspector item={page} block={block} />}
                {!block && page && (
                  <div className="b-pb">
                    <p className="b-note" data-nothing-selected="">
                      Select a block to edit its settings.
                    </p>
                  </div>
                )}
                <div className="b-pb">
                  <h3 className="b-pt">This {kindLabel(item.kind).toLowerCase()}</h3>
                  <ItemSettings item={item} />
                </div>
              </Inspector>
            ) : (
              <Inspector title="Content" sub="Nothing selected">
                <div className="b-pb">
                  <p className="b-note" data-nothing-selected="">
                    Open an item to edit its settings.
                  </p>
                </div>
              </Inspector>
            )
          }
        />
      }
    >
      {!item || !place ? (
        doc.modules.length === 0 ? (
          <section className="b-grp b-sec b-empty-state" data-start-outline="">
            <h2 className="b-h">Start with the outline</h2>
            <p className="b-p">
              {b.way === "claude"
                ? "Add a module, or ask Claude to propose an outline from the Claude tab."
                : b.way === "coach"
                  ? "Add a module. See the Checks tab for advice on the outline."
                  : "Add a module, then add lessons and checks to the module."}
            </p>
            {editable && (
              <div className="b-send">
                <button type="button" className="k-btn k-btn-alt" onClick={addPart}>
                  <BIcon name="plus" size={16} />
                  Add the first module
                </button>
              </div>
            )}
          </section>
        ) : (
          <section className="b-grp b-sec">
            <h2 className="b-h">Nothing to write yet</h2>
            <p className="b-p">
              This course has no content yet. Add items to a module from the toolbar, then open each item to
              edit it.
            </p>
            <div className="b-send">
              <button type="button" className="k-btn k-btn-alt" onClick={() => b.go({ stage: "outline" })}>
                Go to the modules
              </button>
            </div>
          </section>
        )
      ) : page ? (
        <PageEditor
          key={page.id}
          item={page}
          width={b.view}
          selected={blockId}
          onSelect={setBlockId}
          proposals={inPlace}
          kicker={moduleHeading(place.part, doc.modules[place.part - 1]?.title ?? "")}
          head={head}
          editors={editors}
          cellAt={cellAt}
          focusNext={focusNext}
          insert={insert}
          addonBlocks={addonBlocks}
        />
      ) : (
        <section className="b-grp b-flush" aria-labelledby="content-h" data-content-item={item.id}>
          {head}
          {item.kind === "video" && <VideoEditor item={item} />}
          {item.kind === "document" && <DocumentEditor item={item} />}
          {item.kind === "scenario" && <ScenarioEditor item={item} />}
          {item.kind === "example" && <WorkedExampleEditor item={item} />}
          {item.kind === "slides" && <SlidesEditor item={item} />}
          {item.kind === "audio" && <AudioEditor item={item} />}
          {item.kind === "evidence" && <EvidenceEditor item={item} />}
          {item.kind === "live" && <LiveEditor item={item} />}
          {item.kind === "form" && <FormEditor item={item} />}
          {item.kind === "scorm" && (
            <>
              <div className="b-sec b-sectop">
                <TitleField item={item} />
              </div>
              <PackageEditor item={item} />
            </>
          )}
          {(item.kind === "check" || item.kind === "exam") && (
            <div className="b-sec">
              <p className="b-note">Set up knowledge checks and exams in the Test stage.</p>
              <div className="b-send">
                <button
                  type="button"
                  className="k-btn k-btn-alt"
                  onClick={() => b.go({ stage: "test", item: item.id })}
                >
                  Open it in Test
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      <LinkPop
        choice={linking?.choice ?? null}
        onClose={() => setLinking(null)}
        onDone={(href) => {
          const at = linking?.blockId;
          setLinking(null);
          // Once the pop-up has closed: the page behind it is out of reach while it is open.
          window.setTimeout(() => {
            if (at) editors.current.get(at)?.link(href);
            setNotice(href ? "Link saved." : "Link taken off.");
          }, 0);
        }}
      />
    </StageWork>
  );
}

export function TitleField({ item }: { item: Item }) {
  const { update, editable } = useBuilder();
  return (
    <Field id="i-title" label="Title">
      <input
        id="i-title"
        className="k-field"
        value={item.title}
        disabled={!editable}
        maxLength={200}
        onChange={(e) =>
          update((d) => {
            const at = findItem(d, item.id);
            if (at) at.item.title = e.target.value;
            return d;
          }, `i-title-${item.id}`)
        }
      />
    </Field>
  );
}

export function useSetItem(itemId: string) {
  const { update } = useBuilder();
  return (change: (x: Item) => void, key = "") =>
    update((d) => {
      const at = findItem(d, itemId);
      if (at) change(at.item);
      return d;
    }, key);
}

/**
 * A page on its pasteboard: the page as a learner will see it, in the course view's reading column and its own
 * blocks, at a desktop's, a tablet's or a phone's width. Everything that acts on the page or on the selected block
 * is in one bar that floats at the foot of the pasteboard.
 */
function PageEditor({
  item,
  width,
  selected,
  onSelect,
  proposals,
  kicker,
  head,
  editors,
  cellAt,
  focusNext,
  insert,
  addonBlocks,
}: {
  item: PageItem;
  width: Width;
  selected: string | null;
  onSelect: (id: string | null) => void;
  proposals: NonNullable<ReturnType<typeof useBuilder>["claude"]["state"]>["drafts"];
  /** The part the page is in, as the learner sees it over the page's title. */
  kicker: string;
  /** What is open and the way to the items either side of it. */
  head: ReactNode;
  /** The text editors on the page, by block, which the toolbar's Format tools drive. */
  editors: MutableRefObject<Map<string, TextHandle>>;
  /** The table cell last written in, which the toolbar's Format tools drive when a table is selected. */
  cellAt: MutableRefObject<CellAt | null>;
  /** A block just added, which takes the cursor once it is drawn. */
  focusNext: MutableRefObject<string | null>;
  insert: (at: number, type: OwnBlockType | AddonCoursePart) => void;
  addonBlocks: AddonCoursePart[];
}) {
  const b = useBuilder();
  const { editable, courseId, setNotice } = b;
  const courseColour = useIconFor()(b.doc.details.icon, courseId).from;
  const setItem = useSetItem(item.id);
  const [menu, setMenu] = useState<number | null>(null);
  // The kinds of block opened from a plus between blocks come fully into view.
  const insMenuRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (menu === null) return;
    const reduce =
      document.documentElement.dataset.motion === "reduce" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    insMenuRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [menu]);
  const drag = useRef<number | null>(null);
  const gone = useGoneComment();
  const setBlocks = (change: (blocks: Block[]) => Block[], key = "") =>
    setItem((x) => {
      if (x.kind === "page") x.blocks = change(x.blocks);
    }, key);
  const patch = (id: string, change: Partial<Block>, key = "") =>
    setBlocks((list) => list.map((x) => (x.id === id ? ({ ...x, ...change } as Block) : x)), key);
  const available = useAddonBlockCheck();
  const add = (at: number, type: OwnBlockType | AddonCoursePart) => {
    insert(at, type);
    setMenu(null);
  };
  // A block just added takes the cursor, so typing carries straight on.
  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    const editor = editors.current.get(id);
    if (editor) editor.focus();
    else document.querySelector<HTMLElement>(`[data-block="${id}"] :is(input,textarea,button)`)?.focus();
  });

  const blocks = (
    <>
      {item.blocks.map((blk, bi) => (
        <div key={blk.id} className="b-bw">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: choosing a block with the pointer selects it; with the keyboard, moving into it does. */}
          <div
            className={`b-blk${selected === blk.id ? " sel" : ""}`}
            data-block={blk.id}
            {...goneMark(gone, blk.id)}
            data-kind={blk.type}
            data-label={nameOf(blk)}
            data-w={mediaWidthOf(blk)}
            onFocus={() => onSelect(blk.id)}
            onMouseDown={() => onSelect(blk.id)}
            onDragOver={(e) => {
              if (drag.current !== null) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = drag.current;
              drag.current = null;
              if (from !== null && from !== bi) setBlocks((list) => move(list, from, bi));
            }}
          >
            <span className="sr-only">
              {nameOf(blk)}, block {bi + 1} of {item.blocks.length}
            </span>
            {gone &&
              gone.blockId === blk.id &&
              (gone.area && blk.type === "image" ? (
                <GoneArea area={gone.area} n={gone.n} at={blk.imageKey} />
              ) : (
                <GoneLabel n={gone.n} />
              ))}
            {editable && selected === blk.id && (
              <span
                className="b-bgrip"
                aria-hidden="true"
                draggable
                title="Drag to move this block"
                onDragStart={(e) => {
                  drag.current = bi;
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => {
                  drag.current = null;
                }}
              >
                <BIcon name="grip" size={16} />
              </span>
            )}
            {blk.type === "heading" && (
              <HeadingText
                label={blk.level === 3 ? "Subheading" : "Heading"}
                className={`b-hin${blk.level === 3 ? " lv3" : ""}`}
                align={blk.align}
                value={blk.text}
                disabled={!editable}
                onChange={(t) => patch(blk.id, { text: t }, `b-${blk.id}`)}
              />
            )}
            {blk.type === "text" && (
              <PageText
                ref={(h) => {
                  if (h) editors.current.set(blk.id, h);
                  else editors.current.delete(blk.id);
                }}
                label="Text"
                value={blk.text}
                align={blk.align}
                disabled={!editable}
                placeholder="Type here. To add a picture, video or table, select + below."
                onChange={(t) => patch(blk.id, { text: t }, `b-${blk.id}`)}
                onSlash={() => setMenu(bi + 1)}
              />
            )}
            {blk.type === "callout" && (
              <div className={`cv-rule b-call ${blk.tone ?? "note"}`} data-tone={blk.tone ?? "note"}>
                <span className="cv-mk" aria-hidden="true">
                  <BIcon
                    name={blk.tone === "fault" ? "warn" : blk.tone === "key" ? "flag" : "info"}
                    size={16}
                  />
                </span>
                <div className="min-w-0">
                  <span className="cv-kind">{CALLOUT_WORDS[blk.tone ?? "note"]}</span>
                  {blk.title?.trim() && <b className="block">{blk.title}</b>}
                  <PageText
                    ref={(h) => {
                      if (h) editors.current.set(blk.id, h);
                      else editors.current.delete(blk.id);
                    }}
                    label="Callout text"
                    value={blk.text}
                    disabled={!editable}
                    placeholder="Something to notice"
                    onChange={(t) => patch(blk.id, { text: t }, `b-${blk.id}`)}
                    onSlash={() => setMenu(bi + 1)}
                  />
                </div>
              </div>
            )}
            {blk.type === "image" && (
              <div className="b-imgblk">
                {blk.imageKey ? (
                  <figure className={`cv-media${widthOf(blk) === "column" ? "" : ` ${widthOf(blk)}`}`}>
                    <div className="cv-plate">
                      <img src={fileUrl(blk.imageKey)} alt={blk.alt} />
                    </div>
                    <figcaption className="cv-mline">
                      <span className="cv-kind">Picture</span>
                      {blk.caption && <span className="cv-capt">{blk.caption}</span>}
                    </figcaption>
                  </figure>
                ) : (
                  <p className="b-noimg">No picture selected</p>
                )}
                {(selected === blk.id || !blk.imageKey || !blk.alt.trim()) && (
                  <div className="b-imgf">
                    <UploadField
                      id={`img-${blk.id}`}
                      text="Picture (PNG, JPEG or WebP, up to 5 MB)"
                      kind="image"
                      courseId={courseId}
                      editable={editable}
                      current={blk.imageKey ? (b.fileName(blk.imageKey) ?? "A picture is in use") : ""}
                      onUploaded={(k, n) => {
                        patch(blk.id, { imageKey: k });
                        b.addMedia({
                          key: k,
                          kind: "image",
                          name: n,
                          size: 0,
                          uploadedAt: new Date().toISOString(),
                        });
                      }}
                    />
                    <Field
                      id={`alt-${blk.id}`}
                      label="Alt text"
                      hint="A one-sentence description for screen readers. Required. For a decorative picture, enter “Decorative”."
                    >
                      <input
                        id={`alt-${blk.id}`}
                        className="k-field"
                        value={blk.alt}
                        disabled={!editable}
                        maxLength={300}
                        aria-invalid={Boolean(blk.imageKey && !blk.alt.trim())}
                        onChange={(e) => patch(blk.id, { alt: e.target.value }, `alt-${blk.id}`)}
                      />
                    </Field>
                    <Field id={`cap-${blk.id}`} label="Caption (optional)">
                      <input
                        id={`cap-${blk.id}`}
                        className="k-field"
                        value={blk.caption}
                        disabled={!editable}
                        maxLength={300}
                        onChange={(e) => patch(blk.id, { caption: e.target.value }, `cap-${blk.id}`)}
                      />
                    </Field>
                    <PictureExtras
                      block={blk}
                      editable={editable}
                      patch={(c, key) => patch(blk.id, c, key)}
                    />
                  </div>
                )}
              </div>
            )}
            {blk.type === "video" && (
              <VideoBlockEdit
                block={blk}
                selected={selected === blk.id}
                patch={(c, key) => {
                  patch(blk.id, c, key);
                  if ("fileKey" in c && c.fileKey)
                    b.addMedia({
                      key: c.fileKey,
                      kind: "video",
                      name: String((c as { fileName?: string }).fileName ?? ""),
                      size: 0,
                      uploadedAt: new Date().toISOString(),
                    });
                }}
              />
            )}
            {blk.type === "document" && (
              <DocumentBlockEdit
                block={blk}
                selected={selected === blk.id}
                patch={(c, key) => {
                  patch(blk.id, c, key);
                  if ("fileKey" in c && c.fileKey)
                    b.addMedia({
                      key: c.fileKey,
                      kind: "document",
                      name: String((c as { fileName?: string }).fileName ?? ""),
                      size: 0,
                      uploadedAt: new Date().toISOString(),
                    });
                }}
              />
            )}
            {blk.type === "table" && (
              <div className="b-newblk">
                <div className="b-propview" data-learner-view="">
                  <BlockView block={blk} />
                </div>
                {selected === blk.id && (
                  <TableEditor
                    block={blk}
                    editable={editable}
                    patch={(c, key) => patch(blk.id, c, key)}
                    onFull={() => setNotice("The cell is full, so that change was not made.")}
                    onCell={(at) => {
                      cellAt.current = at;
                    }}
                  />
                )}
                {selected !== blk.id && editable && (
                  <button type="button" className="b-editblk" onClick={() => onSelect(blk.id)}>
                    Edit this table
                  </button>
                )}
              </div>
            )}
            {(blk.type === "steps" || blk.type === "example" || blk.type === "question") && (
              <div className="b-newblk">
                <div className="b-propview" data-learner-view="">
                  <BlockView block={blk} />
                </div>
                {selected === blk.id && blk.type === "steps" && (
                  <StepsEditor block={blk} editable={editable} patch={(c, key) => patch(blk.id, c, key)} />
                )}
                {selected === blk.id && blk.type === "example" && (
                  <ExampleEditor block={blk} editable={editable} patch={(c, key) => patch(blk.id, c, key)} />
                )}
                {selected === blk.id && blk.type === "question" && (
                  <QuestionBlockEditor
                    block={blk}
                    editable={editable}
                    patch={(c, key) => patch(blk.id, c, key)}
                  />
                )}
                {selected !== blk.id && editable && (
                  <button type="button" className="b-editblk" onClick={() => onSelect(blk.id)}>
                    Edit this {blockName(blk.type).toLowerCase()}
                  </button>
                )}
              </div>
            )}
            {blk.type === "addon" &&
              (available(blk.addon, blk.key) ? (
                <div className="b-newblk">
                  {selected === blk.id ? (
                    <AddonBlockEdit
                      block={blk}
                      disabled={!editable}
                      onChange={(data) => patch(blk.id, { data } as Partial<Block>, `b-${blk.id}`)}
                    />
                  ) : (
                    <div className="b-propview" data-learner-view="">
                      <AddonBlockView block={blk} />
                    </div>
                  )}
                  {selected !== blk.id && editable && (
                    <button type="button" className="b-editblk" onClick={() => onSelect(blk.id)}>
                      Edit this {blk.label.toLowerCase()}
                    </button>
                  )}
                </div>
              ) : (
                <div className="b-newblk" data-addon-block-gone="">
                  <AddonBlockMissing block={blk} builder />
                  {editable && (
                    <div className="b-addonkeep">
                      <label className="b-checkrow">
                        <input
                          type="checkbox"
                          className="k-check"
                          checked={blk.keep === true}
                          onChange={(e) =>
                            patch(blk.id, { keep: e.target.checked || undefined } as Partial<Block>)
                          }
                        />
                        <span>Keep this block. Learners will see a note that the block is unavailable.</span>
                      </label>
                      <button
                        type="button"
                        className="k-btn k-btn-alt k-btn-sm"
                        onClick={() => {
                          setBlocks((list) => list.filter((x) => x.id !== blk.id));
                          onSelect(null);
                          setNotice("Block removed. Undo brings it back.");
                        }}
                      >
                        Remove the block
                      </button>
                    </div>
                  )}
                </div>
              ))}
          </div>
          {proposals
            .filter((d) => d.blockId === blk.id)
            .map((d) => {
              const p = d.payload as BlockPayload;
              return (
                <div key={d.id} className="b-blk prop" data-proposal={d.id}>
                  <DraftCard draft={{ ...d, summary: [] }} claude={b.claude} editable={editable}>
                    <p className="b-hint">
                      {p.place === "after"
                        ? "Claude’s draft: a new block to add below"
                        : "Claude’s draft of the block above"}
                    </p>
                    <div className="b-propview">
                      <BlockView block={p.block} />
                    </div>
                  </DraftCard>
                </div>
              );
            })}
          {editable && (
            <div className={`b-ins${menu === bi + 1 ? " show" : ""}`}>
              <button
                type="button"
                aria-expanded={menu === bi + 1}
                aria-label={`Add a block after block ${bi + 1}`}
                onClick={() => setMenu(menu === bi + 1 ? null : bi + 1)}
              >
                <BIcon name="plus" size={16} />
              </button>
            </div>
          )}
          {menu === bi + 1 && (
            <fieldset ref={insMenuRef} className="b-insmenu" aria-label="Kind of block to add">
              {BLOCKS.map((x) => (
                <button key={x.type} type="button" onClick={() => add(bi + 1, x.type)}>
                  <BIcon name={x.icon} size={16} />
                  {x.label}
                </button>
              ))}
              {addonBlocks.map((x) => (
                <button
                  key={`${x.addon}:${x.key}`}
                  type="button"
                  data-addon-kind={`${x.addon}:${x.key}`}
                  onClick={() => add(bi + 1, x)}
                >
                  <BIcon name="scorm" size={16} />
                  {x.label}
                </button>
              ))}
            </fieldset>
          )}
        </div>
      ))}
      {item.blocks.length === 0 && <p className="b-noimg">No content yet. Add a block.</p>}
      {editable && !item.blocks.some(blockFilled) && <LayoutChoice pageId={item.id} />}
    </>
  );

  return (
    <section
      className="b-board"
      data-w={width}
      aria-labelledby="content-h"
      data-content-item={item.id}
      // The course's own colour marks the key point, as it does for the learner.
      style={
        /^#[0-9a-f]{6}$/i.test(courseColour) ? ({ "--cv-course": courseColour } as CSSProperties) : undefined
      }
    >
      {head}
      <div className="b-sheet">
        <div className="cv-card b-page" data-page-width={WIDTHS[width]}>
          <p className="cv-kick">{kicker}</p>
          <input
            id="i-title"
            aria-label="Title"
            className="b-ptitle"
            value={item.title}
            disabled={!editable}
            maxLength={200}
            placeholder="Page title"
            onFocus={() => onSelect(null)}
            onChange={(e) => setItem((x) => (x.title = e.target.value), `i-title-${item.id}`)}
          />
          {/* Seen as well as heard, so the field is still named once typed in (WCAG 3.3.2). */}
          <label className="b-plead-l" htmlFor="i-lead">
            Key point
          </label>
          <textarea
            id="i-lead"
            className="b-plead"
            value={item.lead ?? ""}
            disabled={!editable}
            maxLength={600}
            rows={2}
            placeholder="Key point: the main message in one or two sentences (optional)"
            onFocus={() => onSelect(null)}
            onChange={(e) =>
              setItem((x) => {
                if (x.kind === "page") x.lead = e.target.value;
              }, `i-lead-${item.id}`)
            }
          />
          <div className="cv-body b-blocks">{blocks}</div>
        </div>
      </div>
    </section>
  );
}

function BlockInspector({ item, block }: { item: PageItem; block: Block }) {
  const { update, editable, setNotice } = useBuilder();
  const words = isMediaBlock(block) ? 0 : blockWords(block).split(/\s+/).filter(Boolean).length;
  const turn = (type: BlockType, level?: 3) =>
    update((d) => {
      const at = findItem(d, item.id);
      if (at?.item.kind === "page")
        at.item.blocks = at.item.blocks.map((x) => (x.id === block.id ? turned(x, type, level) : x));
      return d;
    });
  const patchCallout = (change: Partial<Block>, key = "") =>
    update((d) => {
      const at = findItem(d, item.id);
      if (at?.item.kind === "page")
        at.item.blocks = at.item.blocks.map((x) => (x.id === block.id ? ({ ...x, ...change } as Block) : x));
      return d;
    }, key);
  return (
    <>
      {block.type === "callout" && <CalloutSettings block={block} editable={editable} patch={patchCallout} />}
      {block.type === "addon" && (
        <div className="b-pb">
          <div className="b-rule">
            <BIcon name="info" size={16} />
            <span>Added by {block.name}. Edit this block in the form below it.</span>
          </div>
        </div>
      )}
      {isMediaBlock(block) && block.type !== "image" && (
        <div className="b-pb">
          <div className="b-rule">
            <BIcon name="info" size={16} />
            <span>
              Shown at {WIDTH_WORDS[widthOf(block)].toLowerCase()} width.{" "}
              {block.type === "video"
                ? "To change the file, title, captions or transcript, use the fields below the video."
                : "To change the file or display name, use the fields below the block."}{" "}
              Change the width in the toolbar.
            </span>
          </div>
        </div>
      )}
      {!isTextBlock(block) && !isMediaBlock(block) && block.type !== "addon" && (
        <div className="b-pb">
          <div className="b-rule">
            <BIcon name="done" size={16} />
            <span>
              {words} {words === 1 ? "word" : "words"} in this block. Edit the content directly in the block.
            </span>
          </div>
        </div>
      )}
      {isTextBlock(block) && (
        <div className="b-pb">
          <h3 className="b-pt">Turn into</h3>
          {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
          <div className="k-seg" role="group" aria-label="Turn the selected block into">
            {/* A heading and a subheading are each a choice of their own, as in the Style list. */}
            {BLOCKS.filter((x) => TEXT_KINDS.includes(x.type))
              .flatMap((x): { key: string; type: BlockType; label: string; level: 3 | undefined }[] =>
                x.type === "heading"
                  ? [
                      { key: "heading", type: x.type, label: "Heading", level: undefined },
                      { key: "subheading", type: x.type, label: "Subheading", level: 3 as const },
                    ]
                  : [{ key: x.type, type: x.type, label: x.label, level: undefined }],
              )
              .map((x) => (
                <button
                  key={x.key}
                  type="button"
                  aria-pressed={nameOf(block) === x.label}
                  disabled={!editable}
                  onClick={() => {
                    turn(x.type, x.level);
                    setNotice(`Turned into a ${x.label.toLowerCase()}.`);
                  }}
                >
                  {x.label}
                </button>
              ))}
          </div>
          <div className="b-rule" style={{ marginTop: 10 }}>
            <BIcon name="done" size={16} />
            <span>
              {words} {words === 1 ? "word" : "words"} in this block.
            </span>
          </div>
        </div>
      )}
      {block.type === "image" && (
        <div className="b-pb">
          <div className={`b-rule${block.alt.trim() ? "" : " no"}`}>
            <BIcon name={block.alt.trim() ? "done" : "info"} size={16} />
            <span>{block.alt.trim() ? "Alt text added." : "Alt text is missing."}</span>
          </div>
          <p className="b-hint">
            To change the picture, alt text or caption, use the fields below the picture.
          </p>
        </div>
      )}
    </>
  );
}

function VideoEditor({ item }: { item: Extract<Item, { kind: "video" }> }) {
  const b = useBuilder();
  const { editable, courseId } = b;
  const setItem = useSetItem(item.id);
  return (
    <div className="b-sec">
      <TitleField item={item} />
      <UploadField
        id="v-file"
        text="Video (MP4 or WebM, up to 50 MB)"
        kind="video"
        courseId={courseId}
        editable={editable}
        current={item.fileName}
        onUploaded={(k, n) =>
          setItem((x) => {
            if (x.kind === "video") {
              x.fileKey = k;
              x.fileName = n;
            }
          })
        }
      />
      {item.fileKey && (
        // biome-ignore lint/a11y/useMediaCaption: captions are attached once uploaded; this is the author's own preview.
        <video controls preload="metadata" className="b-video" src={fileUrl(item.fileKey)}>
          {item.captionsKey && (
            <track kind="captions" src={fileUrl(item.captionsKey)} srcLang="en" label="English" default />
          )}
        </video>
      )}
      <UploadField
        id="v-captions"
        text="Captions file"
        kind="captions"
        courseId={courseId}
        editable={editable}
        current={item.captionsKey ? (b.fileName(item.captionsKey) ?? CAPTIONS_IN_USE) : ""}
        help={captionsHelp(Boolean(item.captionsKey))}
        onUploaded={(k, n) => {
          b.nameFile(k, n);
          setItem((x) => {
            if (x.kind === "video") x.captionsKey = k;
          });
        }}
      />
      <Field
        id="v-transcript"
        label="Transcript"
        hint="A text version of the video, for people who cannot watch or hear it."
      >
        <textarea
          id="v-transcript"
          className="k-field b-ta"
          value={item.transcript}
          disabled={!editable}
          onChange={(e) =>
            setItem((x) => {
              if (x.kind === "video") x.transcript = e.target.value;
            }, `v-tr-${item.id}`)
          }
        />
      </Field>
    </div>
  );
}

function DocumentEditor({ item }: { item: Extract<Item, { kind: "document" }> }) {
  const { editable, courseId } = useBuilder();
  const setItem = useSetItem(item.id);
  return (
    <div className="b-sec">
      <TitleField item={item} />
      <UploadField
        id="d-file"
        text="Document (PDF, up to 20 MB)"
        kind="document"
        courseId={courseId}
        editable={editable}
        current={item.fileName}
        onUploaded={(k, n) =>
          setItem((x) => {
            if (x.kind === "document") {
              x.fileKey = k;
              x.fileName = n;
            }
          })
        }
      />
      <Field id="d-desc" label="Description (optional)" hint="Shown above the document.">
        <textarea
          id="d-desc"
          className="k-field b-ta"
          value={item.description}
          disabled={!editable}
          maxLength={1000}
          onChange={(e) =>
            setItem((x) => {
              if (x.kind === "document") x.description = e.target.value;
            }, `d-desc-${item.id}`)
          }
        />
      </Field>
      {item.fileKey && (
        <iframe title={`Preview of ${item.title}`} src={fileUrl(item.fileKey)} className="b-docframe" />
      )}
    </div>
  );
}
