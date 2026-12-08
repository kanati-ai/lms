/**
 * The review screen's own line icons (docs/features/course-reviews.md, "The review screen"), on the course view's
 * 24 grid. Always decorative: the control or words beside each one carry its name.
 */

const S =
  'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"';
const P = {
  // A comment.
  say: `<path ${S} d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-6.2L8.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/>`,
  // The Overview.
  over: `<rect x="4" y="4" width="7" height="7" rx="2" ${S}/><rect x="13" y="4" width="7" height="7" rx="2" ${S}/><rect x="4" y="13" width="7" height="7" rx="2" ${S}/><rect x="13" y="13" width="7" height="7" rx="2" ${S}/>`,
  // The decision.
  flag: `<path ${S} d="M6 20.5V4.5M6 5h11l-2.5 4 2.5 4H6"/>`,
  // A source file.
  file: `<path ${S} d="M7.5 3.8h6l4 4v10.4a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2V5.8a2 2 0 0 1 2-2zM13.5 3.8v4h4"/>`,
  // Suggest an edit.
  edit: `<path ${S} d="M4.5 19.5h4l10-10-4-4-10 10zM13 7l4 4"/>`,
  // Mark an area of a picture.
  box: `<rect x="4.5" y="6" width="15" height="12" rx="2" ${S} stroke-dasharray="3 2.4"/>`,
  // A link.
  link: `<path ${S} d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1"/>`,
  // A file attached.
  clip: `<path ${S} d="M18.5 11.5 12 18a4 4 0 0 1-5.7-5.7l7-7a2.7 2.7 0 0 1 3.8 3.8l-6.8 6.8a1.3 1.3 0 0 1-1.9-1.9l6-6"/>`,
  // A spoken comment.
  mic: `<rect x="9" y="3.5" width="6" height="11" rx="3" ${S}/><path ${S} d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>`,
  // Stop recording.
  stop: `<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>`,
  // Remove.
  x: `<path ${S} d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>`,
  // Checked.
  tick: `<path ${S} d="m6 12.5 4 4 8-9"/>`,
  // A moment of a video.
  time: `<circle cx="12" cy="12" r="8" ${S}/><path ${S} d="M12 7.5V12l3 2"/>`,
} as const;
export type RvIconName = keyof typeof P;

export function RvIcon({ name, size = 18 }: { name: RvIconName; size?: number }) {
  return (
    <svg
      className="cv-i"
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
