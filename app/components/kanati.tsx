import type { ReactNode } from "react";
import { Form } from "react-router";
import { KIcon, type KIconName } from "./k-icons";

/**
 * Small shared parts of the Kanati style that need more than a class name
 * (docs/features/kanati-style.md, "Shared parts"). The class names themselves are in app/app.css.
 */

export { KIcon, type KIconName };

/** Class names for the shared parts, for pages that build their own markup. */
export const k = {
  card: "k-card",
  button: "k-btn k-btn-alt",
  primary: "k-btn k-btn-pri",
  small: "k-btn-sm",
  pill: "k-pill",
  chip: "k-chip",
  segmented: "k-seg",
  switch: "k-switch",
  field: "k-field",
  select: "k-select",
  table: "k-table",
  tag: "k-tag",
} as const;

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?"
  );
}

/** Colours white letters can be read on (each at least 4.5 to 1): the mark of an add-on that has no icon. */
const MARKS = [
  "#3A6FD8",
  "#C2410C",
  "#0E7A47",
  "#7C4DEB",
  "#C41E78",
  "#0B7582",
  "#4B55E8",
  "#A8540A",
  "#2D7D9A",
  "#64748B",
];

/** The same name always gets the same colour. */
export function avatarColour(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  return MARKS[h % MARKS.length] as string;
}

/**
 * A person's initials in a neutral circle (docs/features/next-gen-look.md, "The controls"): colour is kept for
 * what it means. Decorative: their name is always written beside it.
 */
export function Avatar({ name, size, className = "" }: { name: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`k-avt ${className}`}
      style={size ? { width: size, height: size } : undefined}
    >
      {initials(name)}
    </span>
  );
}

const TAGS = {
  ok: "k-tag-ok",
  warn: "k-tag-warn",
  bad: "k-tag-bad",
  accent: "k-tag-acc",
  plain: "",
} as const;

/**
 * A status mark: a small dot and words. The mark always draws its own dot, so `dot` is kept only for the pages
 * that pass it. The "bad" tone, in red, is for overdue, failed or behind only.
 */
export function Tag({
  tone = "plain",
  dot = false,
  className = "",
  children,
}: {
  tone?: keyof typeof TAGS;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`k-tag ${TAGS[tone]} ${className}`}>
      {dot && <i />}
      {children}
    </span>
  );
}

/** A coloured square holding a white icon, as at the start of a "Actions" row. */
export function IconSquare({ icon, colour, big = true }: { icon: KIconName; colour: string; big?: boolean }) {
  return (
    <span
      className={`k-tl ${big ? "k-tl-big" : ""}`}
      style={{ background: colour, "--on": colour } as React.CSSProperties}
    >
      <KIcon name={icon} size={big ? 19 : 15} />
    </span>
  );
}

/**
 * A page's heading, its one line and its main actions for phones, where the top bar is not shown. On tablets
 * and computers the top bar carries all three (a route handle with `frame.title: "heading"`).
 */
export function PhoneHead({
  title,
  sub,
  children,
  foot = false,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  /**
   * The page's main action goes in a bar at the foot of a phone's screen, above its menu bar, where a thumb reaches
   * it (decision 61). For a list page whose main action adds to the list.
   */
  foot?: boolean;
}) {
  return (
    <div className="k-phead">
      <h1>{title}</h1>
      {sub ? <p className="k-lead">{sub}</p> : null}
      {children ? <div className={foot ? "k-pacts k-pfoot" : "k-pacts"}>{children}</div> : null}
    </div>
  );
}

/**
 * One setting in a card of settings: its name and a line about it on the left, its control on the right.
 * `fit` keeps a switch or a short control at its own width; `wide` gives a long one the whole row.
 */
export function SetRow({
  label,
  htmlFor,
  hint,
  hintId,
  fit = false,
  wide = false,
  help,
  children,
}: {
  label: ReactNode;
  /** The control the name labels. Without it the name is plain words (the control has its own name). */
  htmlFor?: string;
  hint?: ReactNode;
  hintId?: string;
  fit?: boolean;
  wide?: boolean;
  /** A help hint for the setting (`<HelpHint>`), beside its name. */
  help?: ReactNode;
  children?: ReactNode;
}) {
  const name = htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>;
  return (
    <div className={`k-set ${wide ? "k-set-wide" : ""}`}>
      <div className="k-set-t">
        {help ? (
          <span className="flex items-center gap-1">
            {name}
            {help}
          </span>
        ) : (
          name
        )}
        {hint ? (
          <span id={hintId} className="k-set-d">
            {hint}
          </span>
        ) : null}
      </div>
      {children ? <div className={`k-set-c ${fit ? "fit" : ""}`}>{children}</div> : null}
    </div>
  );
}

/** A card's header: its title (a heading at the level given), a line under it, and actions at the right. */
export function CardHead({
  id,
  title,
  sub,
  level = 2,
  hint,
  children,
}: {
  id?: string;
  title: ReactNode;
  sub?: ReactNode;
  level?: 2 | 3;
  /** A help hint for the card (`<HelpHint>`), beside its title and outside the heading. */
  hint?: ReactNode;
  children?: ReactNode;
}) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <div className="k-ch">
      <div className="min-w-0">
        {hint ? (
          <div className="flex items-center gap-1">
            <H id={id} className="k-ct">
              {title}
            </H>
            {hint}
          </div>
        ) : (
          <H id={id} className="k-ct">
            {title}
          </H>
        )}
        {sub ? <p className="k-cs">{sub}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center justify-end gap-2">{children}</div> : null}
    </div>
  );
}

export type RowAction =
  | { kind: "link"; label: string; to: string }
  | {
      kind: "post";
      label: string;
      /** Hidden fields sent with the form. */
      fields: Record<string, string>;
      action?: string;
      reloadDocument?: boolean;
      danger?: boolean;
    };

/**
 * The three-dot menu on a row: a small glass panel of links and actions. It opens without scripts (a
 * disclosure); the page frame closes it on Escape, on a choice outside it, or when focus leaves.
 */
export function RowMenu({ name, actions, note }: { name: string; actions: RowAction[]; note?: string }) {
  return (
    <details className="k-rmenuwrap" data-k-pop>
      <summary className="k-dots">
        <KIcon name="more" />
        <span className="sr-only">Actions for {name}</span>
      </summary>
      <div className="k-rmenu k-glass">
        {actions.map((a) =>
          a.kind === "link" ? (
            <a key={a.label} href={a.to} className="k-pr">
              {a.label}
            </a>
          ) : (
            <Form key={a.label} method="post" action={a.action} reloadDocument={a.reloadDocument}>
              {Object.entries(a.fields).map(([n, v]) => (
                <input key={n} type="hidden" name={n} value={v} />
              ))}
              <button type="submit" className={`k-pr ${a.danger ? "out" : ""}`}>
                {a.label}
              </button>
            </Form>
          ),
        )}
        {note && <p className="k-pnote">{note}</p>}
      </div>
    </details>
  );
}
