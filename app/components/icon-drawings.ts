/**
 * The Kanati LMS icon set, drawn for this product (docs/features/menu-and-page-frame.md): 24 by 24, a line
 * drawing with a soft tinted shape behind it, so each icon reads at a glance when the menu is collapsed.
 * The drawings are markup strings so the server and the browser render exactly the same thing.
 */
export const ICONS = {
  home: {
    f: '<path d="M5 10.5 12 5l7 5.5V19a1 1 0 0 1-1 1h-3.5v-5h-5v5H6a1 1 0 0 1-1-1z"/>',
    d: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V19a1 1 0 0 0 1 1h3.5v-5.5h4V20h3.5a1 1 0 0 0 1-1V9.5"/>',
  },
  learning: {
    f: '<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5z"/>',
    d: '<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/><path d="M15.5 5.2V10l1.5-1 1.5 1V5.3"/>',
  },
  catalogue: {
    f: '<rect x="13" y="4" width="7" height="7" rx="1.5"/>',
    d: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><path d="M16.5 13.5v6M13.5 16.5h6"/>',
  },
  record: {
    f: '<circle cx="12" cy="9.5" r="5.5"/>',
    d: '<circle cx="12" cy="9.5" r="5.5"/><path d="m9 14.2-1.5 6 4.5-2.4 4.5 2.4-1.5-6"/><path d="m9.8 9.6 1.5 1.5 3-3"/>',
  },
  upcoming: {
    f: '<rect x="4" y="5.5" width="16" height="5" rx="1"/>',
    d: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/><circle cx="12" cy="15.5" r="2.2"/>',
  },
  resources: {
    f: '<path d="M3.5 8h17v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    d: '<path d="M3.5 18V6.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M3.5 10h17"/>',
  },
  live: {
    f: '<rect x="3.5" y="7" width="12" height="10" rx="2"/>',
    d: '<rect x="3.5" y="7" width="12" height="10" rx="2"/><path d="m15.5 10.5 5-3v9l-5-3"/><circle cx="7" cy="10" r="1" fill="currentColor" stroke="none"/>',
  },
  discussions: {
    f: '<path d="M4 6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3H6a2 2 0 0 1-2-2z"/>',
    d: '<path d="M4 6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3H6a2 2 0 0 1-2-2z"/><path d="M16 8.5h2a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2v3l-3.5-3H11a2 2 0 0 1-1.6-.8"/>',
  },
  skills: {
    f: '<path d="m12 3.5 7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z"/>',
    d: '<path d="m12 3.5 7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z"/><path d="m12.8 7.5-3 5h4.4l-3 4.5"/>',
  },
  achievements: {
    f: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/>',
    d: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4.5v1.5A3 3 0 0 0 7.5 10.5M17 6h2.5v1.5a3 3 0 0 1-3 3"/><path d="M12 14v3.5M8.5 20.5h7M9.5 17.5h5v3h-5z"/>',
  },
  shop: {
    f: '<path d="M5 8.5h14l-1 11.5H6z"/>',
    d: '<path d="M5 8.5h14l-1 11.5H6z"/><path d="M9 11V7a3 3 0 0 1 6 0v4"/>',
  },
  dashboard: {
    f: '<rect x="4" y="4" width="7" height="9" rx="1.5"/><rect x="13" y="15" width="7" height="5" rx="1.5"/>',
    d: '<rect x="4" y="4" width="7" height="9" rx="1.5"/><rect x="13" y="4" width="7" height="5" rx="1.5"/><rect x="13" y="11" width="7" height="9" rx="1.5"/><rect x="4" y="15" width="7" height="5" rx="1.5"/>',
  },
  people: {
    f: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0z"/>',
    d: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0"/><circle cx="16.5" cy="9" r="2.5"/><path d="M15.5 14.2a4.6 4.6 0 0 1 5 5.3"/>',
  },
  groups: {
    f: '<rect x="5" y="4" width="9" height="16" rx="1"/>',
    d: '<rect x="5" y="4" width="9" height="16" rx="1"/><path d="M14 9h4a1 1 0 0 1 1 1v10H14"/><path d="M8 7.5h3M8 10.5h3M8 13.5h3M9.5 20v-3"/><path d="M3.5 20h17"/>',
  },
  courses: {
    f: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/>',
    d: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11v4.5c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3V11"/><path d="M21.5 9v5"/>',
  },
  reviews: {
    f: '<path d="M6 3.5h8l4 4V20H6z"/>',
    d: '<path d="M14 3.5H6.5a1 1 0 0 0-1 1V19.5a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V8z"/><path d="M14 3.5V8h4.5"/><path d="m9 14 2 2 4-4.5"/>',
  },
  reports: {
    f: '<rect x="5" y="12" width="3.5" height="7" rx="1"/><rect x="10.25" y="9" width="3.5" height="10" rx="1"/><rect x="15.5" y="6" width="3.5" height="13" rx="1"/>',
    d: '<path d="M3.5 20.5h17"/><rect x="5" y="12" width="3.5" height="7" rx="1"/><rect x="10.25" y="9" width="3.5" height="10" rx="1"/><rect x="15.5" y="6" width="3.5" height="13" rx="1"/>',
  },
  messages: {
    f: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/>',
    d: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  },
  settings: {
    f: '<path d="M9.38 5.62L10.21 3.18L13.79 3.18L14.62 5.62L14.66 5.63L16.97 4.50L19.50 7.03L18.37 9.34L18.38 9.38L20.82 10.21L20.82 13.79L18.38 14.62L18.37 14.66L19.50 16.97L16.97 19.50L14.66 18.37L14.62 18.38L13.79 20.82L10.21 20.82L9.38 18.38L9.34 18.37L7.03 19.50L4.50 16.97L5.63 14.66L5.62 14.62L3.18 13.79L3.18 10.21L5.62 9.38L5.63 9.34L4.50 7.03L7.03 4.50L9.34 5.63Z"/>',
    d: '<path d="M9.38 5.62L10.21 3.18L13.79 3.18L14.62 5.62L14.66 5.63L16.97 4.50L19.50 7.03L18.37 9.34L18.38 9.38L20.82 10.21L20.82 13.79L18.38 14.62L18.37 14.66L19.50 16.97L16.97 19.50L14.66 18.37L14.62 18.38L13.79 20.82L10.21 20.82L9.38 18.38L9.34 18.37L7.03 19.50L4.50 16.97L5.63 14.66L5.62 14.62L3.18 13.79L3.18 10.21L5.62 9.38L5.63 9.34L4.50 7.03L7.03 4.50L9.34 5.63Z"/><circle cx="12" cy="12" r="2.6"/>',
  },
  records: {
    f: '<rect x="5.5" y="5" width="13" height="15.5" rx="2"/>',
    d: '<rect x="5.5" y="5" width="13" height="15.5" rx="2"/><path d="M9 3.5h6v3H9z"/><path d="M8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
  },
  manage: {
    f: '<path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z"/>',
    d: '<path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z"/><circle cx="12" cy="10" r="2.2"/><path d="M8.5 16a3.8 3.8 0 0 1 7 0"/>',
  },
  help: {
    f: '<circle cx="12" cy="12" r="8.5"/>',
    d: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8v.5"/><circle cx="12" cy="16.8" r=".9" fill="currentColor" stroke="none"/>',
  },
  search: {
    f: '<circle cx="10.5" cy="10.5" r="6"/>',
    d: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  },
  bell: {
    f: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5z"/>',
    d: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  },
  moon: {
    f: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
    d: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
  },
  sun: {
    f: '<circle cx="12" cy="12" r="4"/>',
    d: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  },
  collapse: {
    f: '<rect x="3.5" y="4.5" width="6" height="15" rx="1.5"/>',
    d: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/><path d="m16 9.5-2.5 2.5 2.5 2.5"/>',
  },
  expand: {
    f: '<rect x="3.5" y="4.5" width="6" height="15" rx="1.5"/>',
    d: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/><path d="m13.5 9.5 2.5 2.5-2.5 2.5"/>',
  },
  menu: { f: "", d: '<path d="M4 7h16M4 12h16M4 17h10"/>' },
  chevron: { f: "", d: '<path d="m9.5 6.5 5.5 5.5-5.5 5.5"/>' },
  more: {
    f: "",
    d: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  },
  signout: {
    f: '<path d="M4 4.5h8v15H4z"/>',
    d: '<path d="M12 4.5H5.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H12"/><path d="M9 12h11M16.5 8.5 20 12l-3.5 3.5"/>',
  },
  account: {
    f: '<circle cx="12" cy="8.5" r="4"/>',
    d: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  },
  certificate: {
    f: '<circle cx="12" cy="9.5" r="5.5"/>',
    d: '<circle cx="12" cy="9.5" r="5.5"/><path d="m9 14.2-1.5 6 4.5-2.4 4.5 2.4-1.5-6"/><path d="m9.8 9.6 1.5 1.5 3-3"/>',
  },
  audit: {
    f: '<rect x="5.5" y="5" width="13" height="15.5" rx="2"/>',
    d: '<rect x="5.5" y="5" width="13" height="15.5" rx="2"/><path d="M9 3.5h6v3H9z"/><path d="M8.5 11h7M8.5 14.5h7M8.5 18h4"/>',
  },
  device: {
    f: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/>',
    d: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M12 16v4M8.5 20h7"/>',
  },
} as const;
