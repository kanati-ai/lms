/**
 * The icon set (decision 61): one outline drawing each on a 24 by 24 grid, drawn for this product, with one line
 * weight (1.75) in the colour of the words around them, at 16, 20 or 24 pixels. The drawings are markup strings so
 * the server and the browser draw the same thing.
 */
export const K_ICONS = {
  home: '<path d="M4 10.4 12 4l8 6.4V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  learning:
    '<path d="M3.5 5.5A1.5 1.5 0 0 1 5 4h4a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H5a1.5 1.5 0 0 1-1.5-1.5zM20.5 5.5A1.5 1.5 0 0 0 19 4h-4a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H19a1.5 1.5 0 0 0 1.5-1.5z"/>',
  record: '<circle cx="12" cy="9" r="5.5"/><path d="m8.5 13.3-1 7.2L12 18l4.5 2.5-1-7.2"/>',
  catalogue:
    '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  help: '<circle cx="12" cy="12" r="8.75"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.2.9-1.2 1.8M12 16.6h.01"/>',
  guides: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3.6L6 20V5a1 1 0 0 1 1-1z"/>',
  manage:
    '<path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z"/><circle cx="12" cy="10" r="2.2"/><path d="M8.6 16a3.8 3.8 0 0 1 6.8 0"/>',
  dashboard:
    '<rect x="4" y="4" width="6.5" height="8.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="5" rx="1.5"/><rect x="13.5" y="12" width="6.5" height="8" rx="1.5"/><rect x="4" y="15.5" width="6.5" height="4.5" rx="1.5"/>',
  people:
    '<circle cx="9" cy="8.5" r="3.25"/><path d="M3.5 19.5c0-3.1 2.5-5 5.5-5s5.5 1.9 5.5 5"/><circle cx="16.75" cy="9.25" r="2.5"/><path d="M16.5 14.5c2.4 0 4 1.5 4 4"/>',
  courses:
    '<path d="M7 4h10.5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M8.5 8.5h6M8.5 12h4"/>',
  reports: '<path d="M5.5 20v-7M12 20V4M18.5 20v-11"/>',
  messages:
    '<path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.5V16.5h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/>',
  settings:
    '<path d="M4 7h7M15.5 7H20M4 12h2.5M11 12h9M4 17h8M16.5 17H20"/><circle cx="13.25" cy="7" r="2.25"/><circle cx="8.75" cy="12" r="2.25"/><circle cx="14.25" cy="17" r="2.25"/>',
  audit:
    '<rect x="5.5" y="4.5" width="13" height="16" rx="2"/><path d="M9.5 3.5h5v2.5h-5zM8.5 10.5h7M8.5 14h7M8.5 17.5h4"/>',
  search: '<circle cx="11" cy="11" r="6.25"/><path d="m15.75 15.75 4 4"/>',
  bell: '<path d="M12 3.5a5.75 5.75 0 0 0-5.75 5.75v3.25L4.75 16h14.5l-1.5-3.5V9.25A5.75 5.75 0 0 0 12 3.5zM9.75 19a2.4 2.4 0 0 0 4.5 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.75v2M12 19.25v2M2.75 12h2M19.25 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4"/>',
  moon: '<path d="M20 14.2A8 8 0 0 1 9.8 4a8 8 0 1 0 10.2 10.2z"/>',
  auto: '<circle cx="12" cy="12" r="8.25"/><path d="M12 3.75v16.5"/><path d="M12 3.75a8.25 8.25 0 0 1 0 16.5" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  side: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M9.5 5v14"/>',
  chev: '<path d="m9.5 6 6 6-6 6"/>',
  back: '<path d="m14.5 6-6 6 6 6"/>',
  updown: '<path d="m8 10 4-4 4 4M8 14l4 4 4-4"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>',
  clock: '<circle cx="12" cy="12" r="8.75"/><path d="M12 7.5V12l3 2"/>',
  check: '<circle cx="12" cy="12" r="8.75"/><path d="m8.25 12.25 2.5 2.5 5-5.25"/>',
  info: '<circle cx="12" cy="12" r="8.75"/><path d="M12 11v5M12 8h.01"/>',
  alert:
    '<path d="M10.3 4.5a2 2 0 0 1 3.4 0l7.4 12.6a2 2 0 0 1-1.7 3H4.6a2 2 0 0 1-1.7-3zM12 9.5v4M12 16.75h.01"/>',
  flag: '<path d="M6 20.5V4.5M6 5h11l-2.5 4 2.5 4H6"/>',
  mail: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  person: '<circle cx="12" cy="8" r="3.75"/><path d="M4.5 20c0-3.7 3.4-6 7.5-6s7.5 2.3 7.5 6"/>',
  tick: '<path d="m5.5 12.5 4.25 4.25 8.75-9.5"/>',
  x: '<path d="m7 7 10 10M17 7 7 17"/>',
  download: '<path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15.5V5M7.5 9 12 4.5 16.5 9M5 19.5h14"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 5.5v-.5a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 5v8A1.5 1.5 0 0 0 6 14.5h.5"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  signout: '<path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14.5 8l4 4-4 4M18.5 12h-9"/>',
  wrench:
    '<path d="M20 7.5a4.75 4.75 0 0 1-6.3 5.6l-6.3 6.3a1.8 1.8 0 0 1-2.6-2.6l6.3-6.3A4.75 4.75 0 0 1 16.7 4.2l-2.9 2.9.6 2.6 2.6.6z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3M12 14.5v2"/>',
  bag: '<path d="M9 7.5V6.5a3 3 0 0 1 6 0v1M5 7.5h14l-1.2 11a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/>',
  send: '<path d="M4.5 4.5 20 12 4.5 19.5 7 12zM7 12h6"/>',
  key: '<circle cx="8" cy="12" r="4"/><path d="M12 12h8.5M17.5 12v3M20.5 12v2"/>',
  spark:
    '<path d="M12 3.5 13.7 9a2 2 0 0 0 1.3 1.3l5.5 1.7-5.5 1.7a2 2 0 0 0-1.3 1.3L12 20.5 10.3 15A2 2 0 0 0 9 13.7L3.5 12 9 10.3A2 2 0 0 0 10.3 9z"/>',
  phone: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M10.5 17.5h3"/>',
  window: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 8.5h17"/>',
  calendar: '<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/>',
  video: '<rect x="3" y="6.5" width="12.5" height="11" rx="2"/><path d="m15.5 10.5 5-3v9l-5-3"/>',
  addon: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
  external:
    '<path d="M13.5 4.5h6v6M19.5 4.5 11 13M17.5 14v4.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V8A1.5 1.5 0 0 1 6 6.5h4.5"/>',
  /** A note pinned to the page (Review notes, decision 65). */
  note: '<path d="M6 4h8.5L19 8.5V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M14.5 4v4.5H19M8.5 12.5h7M8.5 16h4.5"/>',
  /** The recycle bin, and deleting into it (decision 67). */
  trash:
    '<path d="M5 7h14M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M7 7l.8 11.2A1.8 1.8 0 0 0 9.6 20h4.8a1.8 1.8 0 0 0 1.8-1.8L17 7M10.5 10.5v6M13.5 10.5v6"/>',
  /** A box with its lid: archiving a course. */
  archive:
    '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5M10 12.5h4"/>',
  /** Bringing something back: out of the archive or the recycle bin. */
  restore: '<path d="M8 5 4 9l4 4"/><path d="M4 9h9.5a5.5 5.5 0 0 1 0 11H9"/>',
} as const;

export type KIconName = keyof typeof K_ICONS;

/** An icon from the set. Always decorative: give the control around it a name. */
export function KIcon({
  name,
  size = 20,
  className = "",
}: {
  name: KIconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={`k-ic ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // The drawings are fixed strings in this codebase, never from people's input.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed icon drawings
      dangerouslySetInnerHTML={{ __html: K_ICONS[name] }}
    />
  );
}
