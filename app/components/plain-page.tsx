import type { ReactNode } from "react";
import { KIcon } from "~/components/kanati";

/**
 * A page for people who may not be signed in (certificate checks, policies and statements): the site's name as the
 * way back, the page's heading, then its content in a pane on the neutral window
 * (docs/features/learner-design.md, section 9).
 */
export function PlainPage({
  siteName,
  title,
  sub,
  children,
}: {
  siteName: string;
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="k-plain k-page px-4 pb-12 pt-8 sm:pt-12">
      <div className="k-plain-pane">
        <a href="/" className="k-lnk inline-flex min-h-6 items-center gap-1">
          <KIcon name="back" size={16} />
          {siteName}
        </a>
        <div className="k-hello mt-4">
          <h1>{title}</h1>
          {sub && <p className="k-lead">{sub}</p>}
        </div>
        <div className="k-lstack">{children}</div>
      </div>
    </div>
  );
}
