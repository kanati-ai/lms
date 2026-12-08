import { type ReactNode, useEffect, useRef } from "react";
import { Link } from "react-router";
import { BIcon, type BIconName } from "./icons";

/**
 * The builder's toolbar (docs/features/course-builder.md, "The toolbar"), under the top bar like a word processor's:
 * Undo and Redo first, then the tools for the stage on screen in named groups, the rarer ones under More, and at its
 * right how the page is shown (Computer, Tablet or Phone) and Help. Every tool is one of the builder's own actions;
 * one that cannot be used on what is selected is greyed out, with a hint that says why. In one column (a phone, or a
 * laptop zoomed in) the stage's tools are one menu.
 */

export type Tool = {
  key: string;
  /** Its word, shown beside its icon where there is room, and always its name. */
  label: string;
  icon?: BIconName;
  onClick?: () => void;
  /** A page of the site: a link rather than a button. */
  to?: string;
  /** An address outside the builder's own pages (the learner's preview). */
  href?: string;
  disabled?: boolean;
  pressed?: boolean;
  /** Drawn in the tool's place in the toolbar (a control of its own, such as Turn into); the menu uses the tool. */
  control?: ReactNode;
  /** Only in the toolbar, or only in the one-column menu. */
  only?: "bar" | "menu";
};

export type ToolGroup = {
  key: string;
  /** The group's name, shown before it and read out for it. */
  label: string;
  tools: Tool[];
  /** The rarer tools, under More. */
  more?: Tool[];
  /** The name of the menu the rarer tools are under, when the toolbar has more than one (More kinds of question). */
  moreLabel?: string;
  /** Said after the group while its tools cannot be used ("Select a block to change it"). */
  hint?: string;
  /** Its tools are icons, each named in its tip and for a screen reader (Bold, Move up). */
  compact?: boolean;
  /** Its name is not shown, as its one tool says it (Question bank); it is still read out. */
  bare?: boolean;
};

export type ViewWidth = "desktop" | "tablet" | "phone";
export const VIEW_WORDS: Record<ViewWidth, string> = {
  desktop: "Computer",
  tablet: "Tablet",
  phone: "Phone",
};

function ToolButton({
  tool,
  inMenu = false,
  compact = false,
}: {
  tool: Tool;
  inMenu?: boolean;
  compact?: boolean;
}) {
  const body = (
    <>
      {tool.icon && <BIcon name={tool.icon} size={16} />}
      <span className={inMenu ? undefined : compact && tool.icon ? "sr-only" : "b-tl"}>{tool.label}</span>
    </>
  );
  const cls = inMenu ? undefined : "b-tool";
  if ((tool.to || tool.href) && !tool.disabled)
    return tool.to ? (
      <Link className={cls} to={tool.to} title={inMenu ? undefined : tool.label}>
        {body}
      </Link>
    ) : (
      <a className={cls} href={tool.href} title={inMenu ? undefined : tool.label}>
        {body}
      </a>
    );
  return (
    <button
      type="button"
      className={cls}
      title={inMenu ? undefined : tool.label}
      disabled={tool.disabled}
      aria-pressed={tool.pressed}
      onClick={tool.onClick}
    >
      {body}
    </button>
  );
}

/** A menu that drops from a word in the toolbar (More, or the stage's tools in one column). */
function ToolMenu({
  label,
  icon,
  className,
  children,
  off = false,
}: {
  label: string;
  icon?: BIconName;
  className?: string;
  children: ReactNode;
  /** Every choice in it is unavailable (the course cannot be changed): greyed out as the tools beside it are. */
  off?: boolean;
}) {
  if (off)
    return (
      <button type="button" className={`b-tool${className ? ` ${className}` : ""}`} disabled>
        {icon && <BIcon name={icon} size={16} />}
        <span>{label}</span>
        <BIcon name="down" size={16} />
      </button>
    );
  return (
    <details className={`b-menuwrap${className ? ` ${className}` : ""}`} data-k-pop>
      <summary className="b-tool">
        {icon && <BIcon name={icon} size={16} />}
        <span>{label}</span>
        <BIcon name="down" size={16} />
      </summary>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices are buttons and links. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button or link arrives here as a click. */}
      <div
        className="b-menu b-tmenu"
        onClick={(e) => {
          const chosen = (e.target as HTMLElement).closest("button:not(:disabled), a");
          const menu = e.currentTarget.parentElement;
          if (chosen && menu instanceof HTMLDetailsElement) menu.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

/**
 * The fewest words the toolbar can give up and still fit: each step is drawn in turn until nothing runs over. The
 * last step, for a page's richer toolbar in a narrow pop-up (decision 0078), lets the tools run onto a second line.
 */
function fitBar(el: HTMLElement | null) {
  if (!el) return;
  for (let step = 0; step <= 4; step++) {
    el.dataset.fit = String(step);
    if (el.scrollWidth <= el.clientWidth + 1) return;
  }
}

export function Toolbar({
  history,
  groups,
  view,
  help,
}: {
  history?: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean } | null;
  groups: ToolGroup[];
  view?: { value: ViewWidth; onChange: (w: ViewWidth) => void } | null;
  help: ReactNode;
}) {
  const inMenu = groups.filter((g) => [...g.tools, ...(g.more ?? [])].some((t) => t.only !== "bar"));
  // With less room than its words need (a narrower window, or larger text), the toolbar gives up its words a step at
  // a time: the groups' names, then the tools' words, then View as's words. Each keeps its name for a screen reader.
  const bar = useRef<HTMLDivElement>(null);
  // Fitted again whenever the tools drawn change, and whenever the toolbar's width does.
  useEffect(() => fitBar(bar.current));
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => fitBar(el));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="b-tb" role="toolbar" aria-label="Tools" id="builder-tools" ref={bar}>
      {history && (
        <>
          {/* biome-ignore lint/a11y/useSemanticElements: a named group of buttons inside the toolbar. */}
          <div className="b-tg" role="group" aria-label="Undo and redo">
            <button
              type="button"
              className="b-tool"
              aria-label="Undo"
              title="Undo"
              disabled={!history.canUndo}
              onClick={history.undo}
            >
              <BIcon name="undo" size={16} />
            </button>
            <button
              type="button"
              className="b-tool"
              aria-label="Redo"
              title="Redo"
              disabled={!history.canRedo}
              onClick={history.redo}
            >
              <BIcon name="redo" size={16} />
            </button>
          </div>
          {groups.length > 0 && <i className="b-tsep" aria-hidden="true" />}
        </>
      )}
      {groups.map((g, gi) => (
        <div key={g.key} className="b-tgw">
          {gi > 0 && <i className="b-tsep" aria-hidden="true" />}
          {/* biome-ignore lint/a11y/useSemanticElements: a named group of buttons inside the toolbar. */}
          <div className="b-tg" role="group" aria-label={g.label} data-tools={g.key}>
            {!g.bare && (
              <span className="b-glab" aria-hidden="true">
                {g.label}
              </span>
            )}
            {g.tools
              .filter((t) => t.only !== "menu")
              .map((t) =>
                t.control ? (
                  <span key={t.key} className="b-tctl">
                    {t.control}
                  </span>
                ) : (
                  <ToolButton key={t.key} tool={t} compact={g.compact} />
                ),
              )}
            {g.more?.some((t) => t.only !== "menu") && (
              <ToolMenu
                label={g.moreLabel ?? "More"}
                off={g.more.filter((t) => t.only !== "menu").every((t) => t.disabled)}
              >
                {g.more
                  .filter((t) => t.only !== "menu")
                  .map((t) => (
                    <ToolButton key={t.key} tool={t} inMenu />
                  ))}
              </ToolMenu>
            )}
            {g.hint && <span className="b-thint">{g.hint}</span>}
          </div>
        </div>
      ))}
      {inMenu.length > 0 && (
        <ToolMenu label={inMenu[0]?.label ?? "Tools"} icon="plus" className="b-tone">
          {inMenu.map((g) => (
            <div key={g.key}>
              <p className="b-mh">{g.label}</p>
              {[...g.tools, ...(g.more ?? [])]
                .filter((t) => t.only !== "bar")
                .map((t) => (
                  <ToolButton key={t.key} tool={t} inMenu />
                ))}
              {g.hint && <p className="b-thint b-thintm">{g.hint}</p>}
            </div>
          ))}
        </ToolMenu>
      )}
      <span className="b-tsp" />
      {view && (
        <div className="b-viewas">
          <span className="b-vlab" aria-hidden="true">
            View as
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
          <div className="b-vseg" role="group" aria-label="View as">
            {(["desktop", "tablet", "phone"] as const).map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={view.value === w}
                title={VIEW_WORDS[w]}
                onClick={() => view.onChange(w)}
              >
                <BIcon name={w} size={16} />
                <span className="b-vw">{VIEW_WORDS[w]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {help}
    </div>
  );
}
