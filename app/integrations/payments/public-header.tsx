import type { ReactNode } from "react";
import { Link } from "react-router";
import { SiteMark } from "~/components/connect-claude";

/**
 * The top of the pages people who are not signed in see while buying (decision 42): the site's own logo and name,
 * leading to the storefront, and Sign in. In the site's own branding, as the sign-in page is.
 */
export function PublicFrame({
  siteName,
  logoKey,
  next,
  children,
}: {
  siteName: string;
  logoKey: string;
  /** Where signing in leads afterwards. */
  next: string;
  children: ReactNode;
}) {
  return (
    <div className="k-plain px-4 pb-12 pt-6 sm:pt-8">
      <div className="mx-auto max-w-[1180px] space-y-4">
        <header className="flex items-center justify-between gap-3">
          <Link to="/courses" className="flex min-w-0 items-center gap-2" style={{ textDecoration: "none" }}>
            <SiteMark logoKey={logoKey} className="h-8" />
            <span className="truncate text-base font-semibold tracking-tight">{siteName}</span>
          </Link>
          <Link to={`/?next=${encodeURIComponent(next)}`} className="k-btn k-btn-alt">
            Sign in
          </Link>
        </header>
        {children}
      </div>
    </div>
  );
}
