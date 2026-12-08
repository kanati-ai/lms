import { Link } from "react-router";

/** Pieces shared by the notifications pages, the person page and the dashboard. */

const TZ = "Europe/London";

export function when(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString("en-GB", { timeZone: TZ });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  if (day(d) === day(now)) return `Today ${time}`;
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return `Yesterday ${time}`;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: TZ })} ${time}`;
}

export function timeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
}

const PILL: Record<string, { text: string; className: string }> = {
  sent: { text: "Sent", className: "k-tag-ok" },
  queued: { text: "Waiting", className: "k-tag-acc" },
  failed: { text: "Failed", className: "k-tag-bad" },
  skipped: { text: "Not sent", className: "" },
};

export function StatusPill({ status, text }: { status: string; text?: string }) {
  const p = PILL[status] ?? PILL.skipped;
  return <span className={`k-tag ${p?.className}`}>{text ?? p?.text}</span>;
}

/** An on/off switch that submits its form. Announced as a switch with its state. */
export function SwitchButton({
  on,
  label,
  disabled,
  locked,
}: {
  on: boolean;
  label: string;
  disabled?: boolean;
  locked?: boolean;
}) {
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled || locked}
      className="k-switch"
    />
  );
}

export function LogLink({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <Link to={`/admin/notifications?tab=log&days=365&q=${encodeURIComponent(q)}`} className="k-lnk">
      {children}
    </Link>
  );
}
