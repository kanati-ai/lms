import type { ReactNode } from "react";
import { Link } from "react-router";
import { KIcon, type KIconName } from "~/components/k-icons";

/**
 * What a page or list shows when there is nothing in it yet (decision 61): an icon, a title, one line saying what will
 * appear here and why it is empty, and the one thing that helps, as a link or a button. A list that is empty only
 * because of its filters says so in a plain line with "Clear the filters" instead; this is for a list with nothing in
 * it at all.
 */
export function EmptyState({
  icon,
  title,
  line,
  action,
  children,
  level = 2,
}: {
  icon: KIconName;
  title: ReactNode;
  /** What will appear here, and why there is nothing yet. */
  line: ReactNode;
  /** The one thing that helps: a link (`to`) to the page where it is done. */
  action?: { label: string; to: string };
  /** In place of `action`, a control of the page's own (a button that opens a box, say). */
  children?: ReactNode;
  /** The title's heading level: 2 on a page of its own, 3 inside a section. */
  level?: 2 | 3;
}) {
  const Title = level === 3 ? "h3" : "h2";
  return (
    <div className="k-empty" data-empty-state="">
      <span className="k-empty-ic" aria-hidden="true">
        <KIcon name={icon} size={24} />
      </span>
      <Title className="k-empty-t">{title}</Title>
      <p className="k-empty-l">{line}</p>
      {action && (
        <Link to={action.to} className="k-btn k-btn-alt">
          {action.label}
        </Link>
      )}
      {children}
    </div>
  );
}
