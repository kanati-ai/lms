import type { CSSProperties } from "react";
import { ICONS } from "./icon-drawings";

export type IconName = keyof typeof ICONS;

/** Each area's colour, for light and dark mode (docs/features/menu-and-page-frame.md). */
const TONES: Partial<Record<IconName, [string, string]>> = {
  home: ["#2F6FDE", "#8AB6F2"],
  learning: ["#0E8278", "#6FD0C6"],
  catalogue: ["#7044D0", "#BBA2F2"],
  record: ["#B5730A", "#F0C065"],
  certificate: ["#B5730A", "#F0C065"],
  manage: ["#0E7A5F", "#74D3B4"],
  dashboard: ["#3B5BDB", "#9DB0F6"],
  people: ["#1B7F4D", "#7CD3A3"],
  groups: ["#1B7F4D", "#7CD3A3"],
  courses: ["#2F6FDE", "#8AB6F2"],
  reviews: ["#2F6FDE", "#8AB6F2"],
  reports: ["#C2571A", "#F2A774"],
  messages: ["#B53A74", "#EE93BE"],
  settings: ["#4F5966", "#B4BDC9"],
  records: ["#0E8278", "#6FD0C6"],
  audit: ["#0E8278", "#6FD0C6"],
  help: ["#4F5966", "#B4BDC9"],
};

/**
 * An icon from the Kanati LMS set. "colour" draws it in its area's colour; "plain" in the surrounding text
 * colour; "grey" for items not built yet. Always decorative: give the control around it a name.
 */
export function Icon({
  name,
  className = "h-5 w-5",
  tone = "plain",
}: {
  name: IconName;
  className?: string;
  tone?: "colour" | "plain" | "grey";
}) {
  const drawing = ICONS[name];
  const colours = tone === "colour" ? TONES[name] : undefined;
  return (
    <svg
      viewBox="0 0 24 24"
      className={`oslms-icon shrink-0 ${className}`}
      data-tone={colours ? "colour" : tone === "grey" ? "grey" : "plain"}
      style={colours ? ({ "--icon": colours[0], "--icon-dark": colours[1] } as CSSProperties) : undefined}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // The drawings are fixed strings in this codebase, never from people's input.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed icon drawings
      dangerouslySetInnerHTML={{
        __html: `<g fill="currentColor" fill-opacity="0.2" stroke="none">${drawing.f}</g>${drawing.d}`,
      }}
    />
  );
}
