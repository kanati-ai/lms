import type { ItemKind } from "~/config/course-model";

/**
 * The course builder's line icons (docs/features/course-builder.md): drawn for this product on a 24 by 24 grid,
 * in the colour of the words around them. Always decorative: the control around one carries the name.
 */
const DOT = 'fill="currentColor" stroke="none"';
export const B_ICONS = {
  folder:
    '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  tick: '<path stroke-width="1.75" d="M5.5 12.6l4.2 4.2 8.8-9.4"/>',
  spark: `<path ${DOT} d="M12 3.2l1.9 5.3a2 2 0 0 0 1.2 1.2l5.3 1.9-5.3 1.9a2 2 0 0 0-1.2 1.2L12 20l-1.9-5.3a2 2 0 0 0-1.2-1.2L3.6 11.6l5.3-1.9a2 2 0 0 0 1.2-1.2z"/>`,
  eye: '<path d="M2.5 12s3.5-6.5 9.500-6.500S21.500 12 21.500 12s-3.500 6.500-9.500 6.500S2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.8"/>',
  dots: `<g ${DOT}><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></g>`,
  page: '<rect x="5" y="3.5" width="14" height="17" rx="3"/><path d="M8.5 8.5h7M8.500 12h7M8.500 15.500h4"/>',
  video: `<rect x="3.5" y="5.5" width="17" height="13" rx="3.5"/><path ${DOT} d="M10.3 9.2v5.600l4.800-2.800z"/>`,
  document:
    '<path d="M7.5 3.5h6L18 8v10a2.5 2.5 0 0 1-2.5 2.500h-8A2.500 2.500 0 0 1 5 18V6a2.500 2.500 0 0 1 2.500-2.500z"/><path d="M13.500 3.500V8H18"/>',
  scorm: '<path d="M12 3.2 19.8 7.6v8.8L12 20.8 4.2 16.4V7.6zM4.2 7.6 12 12l7.800-4.400M12 12v8.800"/>',
  check: `<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.8a2.4 2.4 0 1 1 3.500 2.100c-.700.400-1.200.900-1.200 1.700"/><circle cx="12" cy="16.400" r=".9" ${DOT}/>`,
  exam: '<path d="M12 3.5l7 2.500v5.500c0 4.200-2.900 7.300-7 9-4.100-1.700-7-4.800-7-9V6z"/><path d="M8.800 12l2.300 2.300 4.200-4.500"/>',
  plus: '<path stroke-width="1.75" d="M12 5.5v13M5.500 12h13"/>',
  x: '<path stroke-width="1.75" d="M7 7l10 10M17 7 7 17"/>',
  list: `<path d="M10 7h9M10 12h9M10 17h9"/><g ${DOT}><circle cx="5.5" cy="7" r="1.3"/><circle cx="5.500" cy="12" r="1.3"/><circle cx="5.500" cy="17" r="1.3"/></g>`,
  steps:
    '<path d="M11 7h8.5M11 12h8.5M11 17h8.5"/><path stroke-width="1.75" d="M5 5.6l1.3-.9v4.4M4.6 10.9c.3-.6.9-.9 1.5-.8.7.1 1.1.6 1 1.2-.1.5-.5.9-1 1.3l-1.6 1.3h2.7M4.6 15.5h2.6l-1.3 1.5c.8 0 1.4.5 1.4 1.2 0 .7-.6 1.2-1.4 1.2-.5 0-1-.2-1.3-.6"/>',
  done: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.2l2.5 2.5 4.9-5.2"/>',
  warn: `<path d="M12 4.4 20.3 18.8H3.7z"/><path d="M12 10.2v3.6"/><circle cx="12" cy="16.2" r=".9" ${DOT}/>`,
  swap: '<path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/>',
  info: `<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.9" r=".9" ${DOT}/>`,
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.500 5.500V5A1.500 1.500 0 0 0 14 3.500H6A1.500 1.500 0 0 0 4.500 5v8A1.500 1.500 0 0 0 6 14.500h.500"/>',
  desktop: '<rect x="3" y="4.5" width="18" height="12" rx="2.5"/><path d="M9 20h6M12 16.500V20"/>',
  tablet: '<rect x="5" y="3" width="14" height="18" rx="2.8"/><path d="M11 17.800h2"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.6"/><path d="M11 17.800h2"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  left: '<path stroke-width="1.75" d="M14.5 6l-6 6 6 6"/>',
  right: '<path stroke-width="1.75" d="M9.5 6l6 6-6 6"/>',
  up: '<path stroke-width="1.75" d="M6 14.5l6-6 6 6"/>',
  down: '<path stroke-width="1.75" d="M6 9.5l6 6 6-6"/>',
  grip: `<g ${DOT}><circle cx="9" cy="6.5" r="1.4"/><circle cx="15" cy="6.5" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="17.500" r="1.4"/><circle cx="15" cy="17.500" r="1.4"/></g>`,
  trash:
    '<path d="M5 7h14M9.5 7V5.200A1.200 1.200 0 0 1 10.700 4h2.600a1.200 1.200 0 0 1 1.200 1.200V7M7 7l.8 11.200A1.800 1.800 0 0 0 9.600 20h4.800a1.800 1.800 0 0 0 1.800-1.800L17 7"/>',
  text: '<path d="M5 7h14M5 12h14M5 17h9"/>',
  heading: '<path stroke-width="1.75" d="M6 5v14M18 5v14M6 12h12"/>',
  picture:
    '<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4.500 17l4.500-4 3.500 3 3-2.500 4 3.500"/>',
  callout: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.600v5.400"/><circle cx="12" cy="16.200" r=".9" ${DOT}/>`,
  crop: '<path d="M7 3v14h14M3 7h14v14"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h9.500a5.500 5.500 0 0 1 0 11H9"/>',
  redo: '<path d="M16 5l4 4-4 4"/><path d="M20 9h-9.500a5.500 5.500 0 0 0 0 11H15"/>',
  people:
    '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c0-3 2.700-5 6-5s6 2 6 5"/><path d="M16 5.800a3 3 0 0 1 0 5.600M17.500 14.400c2.100.6 3.500 2.300 3.500 4.600"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.500V12l3 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4.500h11l-2.500 4 2.500 4H6"/>',
  book: '<path d="M5 5.500A2.500 2.500 0 0 1 7.500 3H19v15H7.500A2.500 2.500 0 0 0 5 20.500z"/><path d="M5 20.500A2.500 2.500 0 0 0 7.500 23H19"/>',
  upload: '<path d="M12 15.500V5M7.500 9 12 4.500 16.500 9M5 19.500h14"/>',
  help: `<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.8a2.4 2.4 0 1 1 3.500 2.100c-.700.400-1.200.900-1.200 1.700"/><circle cx="12" cy="16.400" r=".9" ${DOT}/>`,
  sidel: '<rect x="3.5" y="5" width="17" height="14" rx="3.5"/><path d="M9.5 5v14"/>',
  sider: '<rect x="3.5" y="5" width="17" height="14" rx="3.5"/><path d="M14.5 5v14"/>',
  settings:
    '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  /** The person themselves, building by hand. */
  person: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c0-3.900 3.100-6.500 7-6.500s7 2.600 7 6.500"/>',
  /** The coach: a light bulb, for tips. */
  bulb: '<path d="M12 3.500a6 6 0 0 1 3.600 10.800c-.700.500-1.100 1.300-1.100 2.200v.500h-5v-.500c0-.900-.400-1.700-1.100-2.200A6 6 0 0 1 12 3.500z"/><path d="M9.500 20.500h5"/>',
  /** Bold and italic text, as letters drawn in line. */
  bold: '<path d="M7.500 5h5.500a3.500 3.500 0 0 1 0 7H7.500zM7.500 12h6.500a3.500 3.500 0 0 1 0 7H7.500z"/>',
  italic: '<path d="M10 5h7M7 19h7M14.500 5l-5 14"/>',
  /** Underlining, highlighting, alignment and a table, for the page's richer toolbar (decision 0078). */
  underline: '<path d="M7.500 4.500v6.500a4.500 4.500 0 0 0 9 0V4.500M6 20h12"/>',
  highlight: '<path d="M14.500 4.500l5 5-8 8H6.500v-5zM4 20h16"/>',
  alignl: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  alignc: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  alignr: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  table:
    '<rect x="3.500" y="4.500" width="17" height="15" rx="2.500"/><path d="M3.500 9.500h17M3.500 14.500h17M12 9.500v10"/>',
  /** Locked: Publish before the reviewers approve. */
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  /** A painter's palette: Course look. */
  palette:
    '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 2-.9 2-1.900 0-1.200-.9-1.700-.9-2.700 0-1 .8-1.900 2-1.900h1.700a3.700 3.700 0 0 0 3.700-3.700C20.500 6.100 16.700 3.500 12 3.500z"/><circle cx="7.800" cy="11" r="1"/><circle cx="10.500" cy="7.500" r="1"/><circle cx="14.500" cy="7.500" r="1"/>',
  /** A map of what links to what: the outcome map. */
  map: '<circle cx="6" cy="6.5" r="2.2"/><circle cx="18" cy="6.5" r="2.2"/><circle cx="12" cy="17.5" r="2.2"/><path d="M8.2 6.5h7.6M7.2 8.4l3.6 7.200M16.8 8.4l-3.6 7.200"/>',
  /** A worked example: numbered steps with a tick at the end. */
  example:
    '<path d="M11 6.500h8.500M11 12h8.500M11 17.500h5"/><circle cx="5.800" cy="6.500" r="1.800"/><circle cx="5.800" cy="12" r="1.800"/><path d="M4.300 17.300l1.200 1.200 2.300-2.500"/>',
  /** A scenario: a path that splits at a decision. */
  scenario:
    '<circle cx="5.500" cy="12" r="2"/><path d="M7.500 12h4l5-5.500M11.500 12l5 5.500"/><path d="M15 5h3v3M15 19h3v-3"/>',
  /** Slides: a screen on a stand. */
  slides: '<rect x="3.500" y="4.500" width="17" height="11.500" rx="2"/><path d="M12 16v3.500M8.500 20h7"/>',
  /** Audio: a speaker with sound coming from it. */
  audio:
    '<path d="M4.500 9.500h3.500L12.500 5.500v13L8 14.500H4.500z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>',
  /** An evidence task: a camera, for a photo of the work. */
  evidence:
    '<rect x="3.500" y="7" width="17" height="12" rx="2.500"/><circle cx="12" cy="13" r="3"/><path d="M9 7l1.300-2h3.400L15 7"/>',
  /** A live session: a calendar page. */
  live: '<rect x="4" y="5.500" width="16" height="14.500" rx="2.500"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4"/>',
  /** A feedback form: a sheet with lines and boxes. */
  form: '<rect x="5" y="3.500" width="14" height="17" rx="2.500"/><path d="M11 8.500h5M11 12.500h5M11 16.500h3"/><path d="M8 8.500h.5M8 12.500h.5M8 16.500h.5"/>',
  /** A part of the course: a box with its heading. */
  part: '<rect x="3.500" y="5" width="17" height="14" rx="3"/><path d="M3.500 9.500h17"/>',
} as const;
export type BIconName = keyof typeof B_ICONS;

export function BIcon({
  name,
  size = 17,
  className = "",
}: {
  name: BIconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={`b-i ${className}`}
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
      // The drawings are fixed strings in this file, never from people's input.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed icon drawings
      dangerouslySetInnerHTML={{ __html: B_ICONS[name] }}
    />
  );
}

/**
 * A kind of item, as its line icon in the quiet ink. A kind is told apart by its drawing and its name, never by a
 * colour of its own (docs/features/next-gen-look.md, rule 6).
 */
export function KindTile({ kind, size = 17 }: { kind: ItemKind; round?: boolean; size?: number }) {
  return (
    <span className="b-kt">
      <BIcon name={kind} size={size} />
    </span>
  );
}
