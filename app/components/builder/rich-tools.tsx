import { useEffect, useRef, useState } from "react";
import { lineHtml, lineMarkup, toggleMark } from "~/components/course-text";
import { type Align, type Block, TABLE_LIMITS } from "~/config/course-model";
import { type AnyColour, asColour, isHexColour, type PlainMark, TEXT_COLOURS } from "~/config/markup";
import { colourWarning, STANDARD_COLOURS } from "~/config/text-colour";
import { Field } from "./frame";
import { BIcon, type BIconName } from "./icons";

/**
 * The richer tools of a page's toolbar in its pop-up (docs/features/course-builder.md, "Formatting text"; decision
 * 0078): the style of the selected words (body text, heading, subheading, callout), their colour (the site's own
 * palette, or any colour: decision 0091), their alignment, and the editor of a table. Each is one of the builder's own controls; the page keeps
 * what they do in its blocks, never as HTML.
 */

/** The styles a run of words can take, as the Style list names them. */
export const STYLES = [
  { key: "text", label: "Body text" },
  { key: "h2", label: "Heading" },
  { key: "h3", label: "Subheading" },
  { key: "callout", label: "Callout" },
] as const;
export type StyleKey = (typeof STYLES)[number]["key"];

/** The style of a block, when it is a run of words. */
export function styleOf(b: Block | null): StyleKey | null {
  if (!b) return null;
  if (b.type === "text" || b.type === "callout") return b.type;
  if (b.type === "heading") return b.level === 3 ? "h3" : "h2";
  return null;
}

/** The Style list in the toolbar: what the selected words are, and what they can be turned into. */
export function StyleChoice({
  block,
  disabled,
  onChoose,
}: {
  block: Block | null;
  disabled: boolean;
  onChoose: (style: StyleKey) => void;
}) {
  const style = styleOf(block);
  return (
    <select
      className="b-tsel"
      aria-label="Style"
      title={
        style === null
          ? "Styles and formatting apply to body text only. Click in the text to use them."
          : undefined
      }
      value={style ?? ""}
      disabled={disabled || style === null}
      onChange={(e) => onChoose(e.target.value as StyleKey)}
      data-style-choice=""
    >
      {/* Styles are for the page's own text: with the title, key point, a picture or other part chosen, the list says so (it cannot be opened). */}
      {style === null && <option value="">Style: page text only</option>}
      {STYLES.map((s) => (
        <option key={s.key} value={s.key}>
          {s.label}
        </option>
      ))}
    </select>
  );
}

const closeMenu = (el: HTMLElement) => {
  const menu = el.closest("details");
  if (menu instanceof HTMLDetailsElement) menu.open = false;
};

/**
 * Text colour (decision 0091): Automatic takes the colour off; Course colours are the site's own six, which have a
 * shade for each look, and the course's scheme where it has one; then standard colours, any colour by its picker or
 * its code, and the picked colours this course already uses. A picked colour is used exactly as it is in both
 * looks: one that is hard to read says so here before it is applied (for a colour given by its code), and once
 * applied above the page, where the item's place is given.
 */
export function ColourMenu({
  disabled,
  onColour,
  scheme,
  used,
}: {
  disabled: boolean;
  onColour: (colour: AnyColour | null) => void;
  /** The course's own two colours, when it has a scheme. */
  scheme?: { main: string; heading: string } | null;
  /** The picked colours already in the course. */
  used: readonly AnyColour[];
}) {
  // The colour code as typed. It starts empty and has no length limit: a limit on a box that is already full throws
  // away what is typed over the whole of it.
  const [code, setCode] = useState("");
  const typed = asColour(code.trim());
  const picked = typed && isHexColour(typed) ? typed : null;
  const swatches = (
    <span className="b-swset" aria-hidden="true">
      {TEXT_COLOURS.slice(0, 3).map((c) => (
        <i key={c.name} className="k-sw" data-c={c.name} />
      ))}
    </span>
  );
  // Greyed out while nothing that takes colour is selected, as the toolbar's other tools are.
  if (disabled)
    return (
      <button type="button" className="b-tool" aria-label="Text colour" title="Text colour" disabled>
        {swatches}
        <BIcon name="down" size={16} />
      </button>
    );
  const choose = (colour: AnyColour | null, from: HTMLElement) => {
    onColour(colour);
    closeMenu(from);
  };
  /** One picked colour as a square to press, named for people who cannot see it. */
  const square = (value: AnyColour, name: string, group: string) => (
    <button
      key={`${group}:${value}`}
      type="button"
      className="b-sq"
      data-colour={value}
      aria-label={name}
      title={name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => choose(value, e.currentTarget)}
    >
      <i style={{ background: value }} aria-hidden="true" />
    </button>
  );
  const own = [
    scheme && isHexColour(scheme.main.toLowerCase())
      ? square(scheme.main.toLowerCase() as AnyColour, "The course's main colour", "scheme")
      : null,
    scheme &&
    isHexColour(scheme.heading.toLowerCase()) &&
    scheme.heading.toLowerCase() !== scheme.main.toLowerCase()
      ? square(scheme.heading.toLowerCase() as AnyColour, "The course's heading colour", "scheme")
      : null,
  ].filter(Boolean);
  const warning = picked ? colourWarning(picked) : "";
  return (
    <details className="b-menuwrap b-colmenu" data-k-pop data-colour-menu="">
      <summary className="b-tool" aria-label="Text colour" title="Text colour">
        {swatches}
        <BIcon name="down" size={16} />
      </summary>
      <div className="b-menu b-colpick">
        <button
          type="button"
          data-colour="none"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => choose(null, e.currentTarget)}
        >
          <i className="k-sw none" aria-hidden="true" />
          Automatic
        </button>
        <p className="b-menucap">Course colours</p>
        {TEXT_COLOURS.map((c) => (
          <button
            key={c.name}
            type="button"
            data-colour={c.name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => choose(c.name, e.currentTarget)}
          >
            <i className="k-sw" data-c={c.name} aria-hidden="true" />
            <span className="k-tc" data-c={c.name}>
              {c.label}
            </span>
          </button>
        ))}
        {own.length > 0 && (
          <div className="b-sqs" data-scheme-colours="">
            {own}
          </div>
        )}
        <p className="b-menucap">Standard colours</p>
        <div className="b-sqs" data-standard-colours="">
          {STANDARD_COLOURS.map((c) => square(c.value, c.name, "standard"))}
        </div>
        <p className="b-menucap">More colours</p>
        <div className="b-colmore">
          <input
            type="color"
            aria-label="More colours: colour picker"
            value={picked ?? "#000000"}
            onChange={(e) => setCode(e.target.value)}
          />
          <input
            type="text"
            className="k-field"
            aria-label="Colour code"
            value={code}
            placeholder="#rrggbb"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={code.trim() !== "" && !picked}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !picked) return;
              e.preventDefault();
              choose(picked, e.currentTarget);
            }}
          />
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            data-colour-apply=""
            disabled={!picked}
            onClick={(e) => picked && choose(picked, e.currentTarget)}
          >
            Apply
          </button>
        </div>
        {warning && (
          <p className="b-hint b-colwarn" role="status" data-colour-warning="">
            {warning}
          </p>
        )}
        {used.length > 0 && (
          <>
            <p className="b-menucap">Used in this course</p>
            <div className="b-sqs" data-used-colours="">
              {used.slice(0, 20).map((c) => square(c, c, "used"))}
            </div>
          </>
        )}
        <p className="b-hint">Use colour for emphasis only. Do not rely on colour to convey meaning.</p>
      </div>
    </details>
  );
}

const ALIGN_TOOLS: { key: Align | "start"; label: string; icon: BIconName }[] = [
  { key: "start", label: "Align left", icon: "alignl" },
  { key: "center", label: "Centre", icon: "alignc" },
  { key: "end", label: "Align right", icon: "alignr" },
];

/** Left, centre or right for the selected heading or text. */
export function AlignChoice({
  value,
  disabled,
  onAlign,
}: {
  value: Align | undefined;
  disabled: boolean;
  onAlign: (align: Align | undefined) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here.
    <span className="b-tseg" role="group" aria-label="Alignment">
      {ALIGN_TOOLS.map((a) => (
        <button
          key={a.key}
          type="button"
          className="b-tool"
          aria-label={a.label}
          title={a.label}
          aria-pressed={!disabled && (value ?? "start") === a.key}
          disabled={disabled}
          onClick={() => onAlign(a.key === "start" ? undefined : a.key)}
        >
          <BIcon name={a.icon} size={16} />
        </button>
      ))}
    </span>
  );
}

type Table = Extract<Block, { type: "table" }>;

/** A new table: a heading row and two rows of two cells. */
export const blankTable = (id: string): Table => ({
  id,
  type: "table",
  caption: "",
  header: true,
  rows: [
    ["", ""],
    ["", ""],
    ["", ""],
  ],
});

/** The cell last written in, for the toolbar's Bold, Italic, Underline and Highlight: they act on the words chosen there. */
export type CellAt = { r: number; c: number; mark: (mark: PlainMark) => void };
export const cellId = (blockId: string, r: number, c: number) => `tcell-${blockId}-${r}-${c}`;

const CELL_COMMAND = { bold: "bold", italic: "italic", underline: "underline" } as const;

/**
 * One cell of a table, edited in place as its words will look: bold, italic, underlined and highlighted words are
 * shown so, never as their marks, and the toolbar says which of them the words at the cursor have. A cell holds one
 * line, so Enter adds no line break, and what is pasted comes in as plain words.
 */
function CellText({
  id,
  label,
  value,
  heading,
  editable,
  onChange,
  onFull,
  onCell,
}: {
  id: string;
  label: string;
  value: string;
  heading: boolean;
  editable: boolean;
  onChange: (markup: string) => void;
  /** Told when a change would take the cell past its limit; the cell is then left as it was. */
  onFull: () => void;
  onCell: (mark: (mark: PlainMark) => void) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lastSent = useRef<string | null>(null);
  // The words last chosen in this cell, so a tool pressed in the toolbar acts on them.
  const chosen = useRef<Range | null>(null);
  // Load the words when they change from outside (undo, a kept draft), never while the author types.
  useEffect(() => {
    const el = ref.current;
    if (!el || value === lastSent.current) return;
    el.innerHTML = lineHtml(value);
    lastSent.current = value;
  }, [value]);
  const keep = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && ref.current?.contains(sel.getRangeAt(0).commonAncestorContainer))
      chosen.current = sel.getRangeAt(0).cloneRange();
  };
  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const md = lineMarkup(el);
    if (md === lastSent.current) return;
    if (md.length > TABLE_LIMITS.cell) {
      el.innerHTML = lineHtml(lastSent.current ?? "");
      onFull();
      return;
    }
    lastSent.current = md;
    onChange(md);
  };
  const mark = (m: PlainMark) => {
    const el = ref.current;
    if (!el) return;
    // The words chosen before the toolbar was pressed: taken first, as focusing the cell again says where it is now.
    const was = chosen.current;
    el.focus();
    const sel = window.getSelection();
    if (was && sel && el.contains(was.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(was);
    }
    if (m === "highlight") toggleMark(el, { kind: "mark" });
    else document.execCommand(CELL_COMMAND[m], false);
    emit();
    keep();
  };
  const tell = () => {
    keep();
    onCell(mark);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a text box cannot show bold, underlined or highlighted words.
    <div
      ref={ref}
      id={id}
      role="textbox"
      aria-label={label}
      aria-readonly={editable ? undefined : true}
      tabIndex={0}
      contentEditable={editable}
      suppressContentEditableWarning
      className={`k-field b-tcell${heading ? " b-th" : ""}`}
      data-cell=""
      onInput={emit}
      onFocus={tell}
      onKeyUp={tell}
      onMouseUp={tell}
      onBlur={() => {
        keep();
        emit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/\s+/g, " "));
      }}
    />
  );
}

/**
 * A table's editor, under it on the page: its caption, whether the first row is the column headings, each cell,
 * and adding or removing a row or a column. Every cell is named by its row and column (or its heading).
 */
export function TableEditor({
  block,
  editable,
  patch,
  onCell,
  onFull,
}: {
  block: Table;
  editable: boolean;
  patch: (change: Partial<Table>, key?: string) => void;
  /** Told where the cursor is in a cell, so the toolbar's formatting acts on the words chosen there. */
  onCell?: (at: CellAt) => void;
  /** Told when a change would take a cell past its limit. */
  onFull?: () => void;
}) {
  const rows = block.rows;
  const cols = rows[0]?.length ?? 0;
  const setCell = (r: number, c: number, v: string) =>
    patch(
      { rows: rows.map((row, ri) => (ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row)) },
      `t-${block.id}-${r}-${c}`,
    );
  const name = (r: number, c: number) =>
    block.header && r === 0
      ? `Heading of column ${c + 1}`
      : `Row ${block.header ? r : r + 1}, ${block.header && rows[0]?.[c]?.trim() ? rows[0][c] : `column ${c + 1}`}`;
  return (
    <div className="b-tabled" data-table-editor="">
      <Field
        id={`tcap-${block.id}`}
        label="Caption"
        hint="A short description of the table. Screen readers announce the caption first."
      >
        <input
          id={`tcap-${block.id}`}
          className="k-field"
          value={block.caption}
          disabled={!editable}
          maxLength={300}
          onChange={(e) => patch({ caption: e.target.value }, `tcap-${block.id}`)}
        />
      </Field>
      <label className="b-checkrow">
        <input
          type="checkbox"
          className="k-check"
          checked={block.header}
          disabled={!editable}
          onChange={(e) => patch({ header: e.target.checked })}
        />
        <span>First row is a header row</span>
      </label>
      <div className="b-tgrid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(110px, 1fr))` }}>
        {rows.map((row, r) =>
          row.map((cell, c) => (
            <CellText
              // biome-ignore lint/suspicious/noArrayIndexKey: cells have no identity beyond their place in the table.
              key={`${r}-${c}`}
              id={cellId(block.id, r, c)}
              label={name(r, c)}
              value={cell}
              heading={block.header && r === 0}
              editable={editable}
              onChange={(v) => setCell(r, c, v)}
              onFull={() => onFull?.()}
              onCell={(mark) => onCell?.({ r, c, mark })}
            />
          )),
        )}
      </div>
      <div className="b-send b-tablebtns">
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          disabled={!editable || rows.length >= TABLE_LIMITS.rows}
          onClick={() => patch({ rows: [...rows, Array.from({ length: cols }, () => "")] })}
        >
          <BIcon name="plus" size={16} />
          Add a row
        </button>
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          disabled={!editable || rows.length <= (block.header ? 2 : 1)}
          onClick={() => patch({ rows: rows.slice(0, -1) })}
        >
          Remove the last row
        </button>
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          disabled={!editable || cols >= TABLE_LIMITS.columns}
          onClick={() => patch({ rows: rows.map((row) => [...row, ""]) })}
        >
          <BIcon name="plus" size={16} />
          Add a column
        </button>
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          disabled={!editable || cols <= 1}
          onClick={() => patch({ rows: rows.map((row) => row.slice(0, -1)) })}
        >
          Remove the last column
        </button>
      </div>
      <p className="b-hint">
        Up to {TABLE_LIMITS.rows} rows and {TABLE_LIMITS.columns} columns. Wide tables scroll horizontally on
        phones.
      </p>
    </div>
  );
}
