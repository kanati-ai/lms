/**
 * The course view's own line icons (docs/features/course-view.md), drawn on a 24 grid to match the course view's
 * fine lines. Always decorative: the control or words beside each one carry its name.
 */

const S =
  'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';
const P = {
  back: `<path ${S} d="M14.5 6l-6 6 6 6"/>`,
  next: `<path ${S} d="M9.5 6l6 6-6 6"/>`,
  x: `<path ${S} d="M7 7l10 10M17 7L7 17"/>`,
  toc: `<path ${S} d="M9.5 7h10M9.5 12h10M9.5 17h10"/><circle cx="5" cy="7" r="1.35" fill="currentColor"/><circle cx="5" cy="12" r="1.35" fill="currentColor"/><circle cx="5" cy="17" r="1.35" fill="currentColor"/>`,
  help: `<circle cx="12" cy="12" r="8.6" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M9.7 9.7a2.4 2.4 0 1 1 3.4 2.2c-.7.35-1.1.9-1.1 1.6"/><circle cx="12" cy="16.6" r="1.05" fill="currentColor"/>`,
  tick: `<path ${S} stroke-width="1.75" d="M5.8 12.6l4 4 8.4-9"/>`,
  cross: `<path ${S} stroke-width="1.75" d="M7.5 7.5l9 9M16.5 7.5l-9 9"/>`,
  play: '<path fill="currentColor" d="M8.2 5.4v13.2c0 .8.85 1.3 1.55.9l10.4-6.6a1.05 1.05 0 0 0 0-1.8L9.75 4.5c-.7-.4-1.55.1-1.55.9z"/>',
  doc: `<path ${S} stroke-width="1.75" d="M7 3.5h6.5L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM13.5 3.5V8H18M8.8 12.5h6.4M8.8 16h4.4"/>`,
  clock: `<circle cx="12" cy="12" r="8.6" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M12 7.6V12l3 1.9"/>`,
  again: `<path ${S} stroke-width="1.75" d="M4.8 12a7.2 7.2 0 1 0 2.2-5.2M4.6 4.6v3.6h3.6"/>`,
  down: `<path ${S} d="M12 4.5v10M7.5 10.5 12 15l4.5-4.5M5.5 19.5h13"/>`,
  record: `<circle cx="12" cy="9.2" r="5.4" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M8.4 13.6V20l3.6-1.9 3.6 1.9v-6.4"/>`,
  test: `<path ${S} stroke-width="1.75" d="M8 4.5h8M9 3h6a1 1 0 0 1 1 1v1.2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM7 4.5H6.5A1.5 1.5 0 0 0 5 6v13.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H17M8.6 13l2.2 2.2 4.6-4.8"/>`,
  look: `<path ${S} stroke-width="1.75" d="M13 6.5 18.5 12 13 17.5M5.5 12h12.6"/>`,
  lock: `<rect x="5.5" y="10.5" width="13" height="9.5" rx="2.2" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>`,
  alert: `<path ${S} stroke-width="1.75" d="M12 4.2 21 19.5H3zM12 10v4.4"/><circle cx="12" cy="17" r="1.05" fill="currentColor"/>`,
  key: `<circle cx="12" cy="12" r="8.6" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M12 7.6v5.2"/><circle cx="12" cy="16.3" r="1.15" fill="currentColor"/>`,
  video: `<rect x="3" y="6" width="13" height="12" rx="2.6" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="m16 10.5 5-3v9l-5-3"/>`,
  pack: `<rect x="4" y="4" width="16" height="16" rx="3.2" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M4 9.5h16M9.5 9.5V20"/>`,
  // Contents as a panel beside the page, and the kinds of page it lists.
  side: `<rect x="3.5" y="5" width="17" height="14" rx="3.4" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M9.4 5.2v13.6"/>`,
  page: `<path ${S} stroke-width="1.75" d="M6 6.6h12M6 11.2h12M6 15.8h7.2"/>`,
  /** A scenario: a path that splits at a decision. */
  branch: `<circle cx="5.5" cy="12" r="2" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M7.5 12h4l5-5.5M11.5 12l5 5.5M15 5h3v3M15 19h3v-3"/>`,
  /** Audio: a speaker. */
  sound: `<path ${S} stroke-width="1.75" d="M4.5 9.5H8l4.5-4v13L8 14.5H4.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>`,
  /** A booked session: a calendar page. */
  date: `<rect x="4" y="5.5" width="16" height="14.5" rx="2.5" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>`,
  /** Evidence: a camera. */
  photo: `<rect x="3.5" y="7" width="17" height="12" rx="2.5" ${S} stroke-width="1.75"/><circle cx="12" cy="13" r="3" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M9 7l1.3-2h3.4L15 7"/>`,
  practice: `<circle cx="12" cy="12" r="8.2" ${S} stroke-width="1.75"/><path ${S} stroke-width="1.75" d="M8.5 12.4l2.4 2.4 4.6-5.1"/>`,
  info: `<path ${S} stroke-width="1.75" d="M12 11v5.4"/><circle cx="12" cy="7.4" r="1.2" fill="currentColor"/>`,
  mark: `<path ${S} stroke-width="1.75" d="M12 6.6v6.6"/><circle cx="12" cy="17" r="1.3" fill="currentColor"/>`,
} as const;
export type CvIconName = keyof typeof P;

export function CvIcon({
  name,
  size = 18,
  className = "",
}: {
  name: CvIconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={`cv-i ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed drawings from this file, never user content.
      dangerouslySetInnerHTML={{ __html: P[name] }}
    />
  );
}
