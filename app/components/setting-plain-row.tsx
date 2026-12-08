import type { ReactNode } from "react";

/**
 * A row of the settings form's look (`st-row`, app/settings.css) for a form that is not a settings form: making a
 * connection, a record's own fields, an item in a list. Its name labels its control when `htmlFor` is given, and
 * its help describes the control when the control points to `helpId`. Nothing here is held as a change waiting to
 * be saved: these forms save, or act, when their own button is pressed.
 */
export function PlainRow({
  label,
  htmlFor,
  help,
  helpId,
  wide = false,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  help?: ReactNode;
  helpId?: string;
  wide?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={wide ? "st-row st-row-wide" : "st-row"}>
      <div className="st-lb">
        <span className="st-name">{htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}</span>
        {help && (
          <span id={helpId} className="st-help">
            {help}
          </span>
        )}
      </div>
      {children && <div className="st-ctl">{children}</div>}
    </div>
  );
}

/** The buttons at the foot of a tile that holds a form of its own. */
export function TileActions({ children }: { children: ReactNode }) {
  return (
    <div className="st-acts" style={{ paddingTop: 10 }}>
      {children}
    </div>
  );
}
