import { type ReactNode, useContext } from "react";
import { UNSAFE_DataRouterDataContext as RouterDataContext, useLocation, useMatches } from "react-router";
import { Big } from "~/components/dash-figures";
import { PanelFacts } from "~/components/list-parts";

/**
 * The parts of a detail page in the next-gen look (docs/features/next-gen-look.md, "Detail pages"): one person,
 * group, question, report or request, filling the main pane. A short summary at the top says who or what it is,
 * its key facts as dense rows and where it fits; its figures follow in identical tiles; its sections are dense rows
 * under fine lines. Its actions are in the pane's top bar, given by the route's handle (`frame.actions`), and
 * repeated in the page's own heading on a phone, where the top bar is not shown.
 *
 * The tiles are the dashboard's own (`k-dtile`, `Big` and the figures in app/components/dash-figures.tsx), and the
 * facts are the rows the list pattern's right panel uses (`PanelFacts`), so a thing reads the same in a list's
 * panel and on its own page.
 */

/**
 * The page: one column at most 1200 pixels wide, 960 for a page that is mostly reading (`narrow`) and 1440 for a
 * report's wide tables (`wide`).
 */
export function DetailPage({
  narrow = false,
  wide = false,
  className = "",
  children,
}: {
  narrow?: boolean;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const width = narrow ? "max-w-[960px]" : wide ? "max-w-[1440px]" : "max-w-[1200px]";
  return <div className={`k-page k-dp mx-auto ${width} ${className}`}>{children}</div>;
}

/**
 * The summary at the top: a mark (initials or an icon), a line or two about the thing, its key facts as name and
 * value rows, and anything that belongs with them (a status). Named for screen readers by `label`.
 */
export function DetailSummary({
  label,
  mark,
  lines,
  facts,
  children,
}: {
  label: string;
  mark?: ReactNode;
  lines?: ReactNode;
  facts?: { name: string; value: ReactNode }[];
  children?: ReactNode;
}) {
  return (
    <section aria-label={label} className="k-dp-sum">
      {(mark || lines) && (
        <div className="k-dp-who">
          {mark}
          <div className="k-dp-lines">{lines}</div>
        </div>
      )}
      {facts && facts.length > 0 && <PanelFacts facts={facts} />}
      {children}
    </section>
  );
}

/** The figures: identical tiles in a grid, as a list a screen reader can count. */
export function DetailFigures({ label = "Figures", children }: { label?: string; children: ReactNode }) {
  return (
    <div className="k-dp-tw">
      <ul aria-label={label} className="k-dgrid k-dp-tiles">
        {children}
      </ul>
    </div>
  );
}

/**
 * One tile: its label, one big number with a few quiet words after it, and, where the figure can be drawn, a small
 * picture of it beside the number (one of the dashboard's figures). `cap` is a quiet line under the number.
 */
export function DetailFigure({
  label,
  value,
  small,
  cap,
  bad = false,
  children,
}: {
  label: ReactNode;
  /** Left out where the figure writes its own number (a half ring). */
  value?: ReactNode;
  small?: ReactNode;
  cap?: ReactNode;
  /** Red, for a figure that counts what is overdue or failed and is above nought. */
  bad?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="k-dtile" data-bad={bad ? "" : undefined}>
      <p className="k-dth">{label}</p>
      <div className="k-dtb">
        {value !== undefined && (
          <div className="k-dcol">
            <Big small={small}>{value}</Big>
            {cap ? <p className="k-dcap">{cap}</p> : null}
          </div>
        )}
        {children}
      </div>
    </li>
  );
}

/**
 * A section of the page: a small heading, anything at its right (a link, a quiet button), then its rows. A region
 * named by its heading.
 */
export function DetailSection({
  id,
  title,
  hint,
  aside,
  className = "",
  children,
}: {
  id: string;
  title: ReactNode;
  /** A help hint (`<HelpHint>`), beside the heading. */
  hint?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={`k-dp-sec ${className}`}>
      <div className="k-dp-sh">
        <h2 id={id} className="k-dp-st">
          {title}
        </h2>
        {hint}
        {aside ? <div className="k-dp-sa">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * The answer to the last form sent from this page, wherever on the screen it is read: the page's actions sit in
 * the frame's top bar, outside the page itself, and a pop-up there shows a refusal inside itself as one in the page
 * would. The answer belongs to the page shown (the last route matched).
 */
export function usePageAction<T>(): T | undefined {
  const state = useContext(RouterDataContext);
  const leaf = useMatches().at(-1)?.id;
  return leaf ? (state?.actionData?.[leaf] as T | undefined) : undefined;
}

/**
 * Where a form in the top bar sends to: the page shown, with its address's search part kept (a tab), as a form
 * inside the page would. A form outside the page would otherwise send to the frame's own route.
 */
export function usePageAddress() {
  const { pathname, search } = useLocation();
  return `${pathname}${search}`;
}
