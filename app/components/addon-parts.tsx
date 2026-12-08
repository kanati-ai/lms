import { Component, type ReactNode, useSyncExternalStore } from "react";
import { NavLink } from "react-router";
import { avatarColour } from "~/components/kanati";

/**
 * Parts the Add-ons pages share (docs/features/add-ons.md): the tabs across the top, and an add-on's square icon.
 */

/** The one line under the heading of the Add-ons pages. */
export const ADDONS_SUB = "Settings · extra features, and how the site looks";

/** "13 November 2026, 14:05", as the site's other checks say it. */
export const checkedWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });

/** "2026-11-13" as "13 November 2026". */
export const longDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** The tabs of the Add-ons pages. Each is a page of its own, so they are links, with the current one marked. */
export function AddonTabs({ count }: { count: number }) {
  return (
    <nav aria-label="Add-ons pages" className="k-seg k-seg-lg" data-addon-tabs="">
      <NavLink to="/admin/add-ons" end>
        On this site ({count})
      </NavLink>
      <NavLink to="/admin/add-ons/catalogue">Catalogue</NavLink>
      <NavLink to="/admin/add-ons/skins">Skins</NavLink>
    </nav>
  );
}

/** An add-on's icon: its first letter on a colour of its own. Decorative: its name is always written beside it. */
export function AddonIcon({ name, big = false }: { name: string; big?: boolean }) {
  return (
    <span
      className={`k-ao-ic ${big ? "k-ao-ic-big" : ""}`}
      style={{ background: avatarColour(name) }}
      aria-hidden="true"
    >
      {name.trim()[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

/** A line of a list on an add-on's page, with its mark: something it adds, needs, sends or cannot do. */
export function AddonLine({
  mark,
  children,
  note,
}: {
  mark: "adds" | "needs" | "sends" | "never";
  children: ReactNode;
  note?: ReactNode;
}) {
  const sign = { adds: "+", needs: "i", sends: "!", never: "✓" }[mark];
  return (
    <li data-mark={mark}>
      <span className={`k-ao-m k-ao-m-${mark}`} aria-hidden="true">
        {sign}
      </span>
      <span>
        {children}
        {note ? <small>{note}</small> : null}
      </span>
    </li>
  );
}

/** True once the page has started in the browser; false while it is drawn on the server and as it is taken over. */
const noChange = () => () => {};
function useInBrowser() {
  return useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
}

/**
 * Keeps a fault in an add-on's own screen inside that screen: the page around it, and the rest of the product,
 * carry on. The fault is in the browser's console for whoever looks after the site.
 *
 * An add-on's screen is drawn only in the browser. On the server a fault in it could not be caught: it would take
 * the whole page down. So the server leaves its place empty, and the browser draws it as soon as the page starts.
 */
export function AddonBoundary({ name, children }: { name: string; children: ReactNode }) {
  const inBrowser = useInBrowser();
  if (!inBrowser) return <div data-addon-waiting="" aria-busy="true" />;
  return <AddonCatch name={name}>{children}</AddonCatch>;
}

class AddonCatch extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error(`Add-on screen, ${this.props.name}`, error);
  }
  override render() {
    return this.state.failed ? (
      <p role="alert" className="k-note k-note-bad" data-addon-broken="">
        This part of {this.props.name} could not be shown.
      </p>
    ) : (
      this.props.children
    );
  }
}

/** The words shown where an add-on's own part could not be loaded. */
export function AddonProblem({ message }: { message: string }) {
  return (
    <p role="alert" className="k-note k-note-bad" data-addon-problem="">
      {message}
    </p>
  );
}
