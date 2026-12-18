/**
 * The visitor demo (docs/features/demo-site.md, "Visitors"; decision 0030): a site that anyone may look round, where
 * nothing a visitor does is kept and nobody can enter any data. Switched on only by the site's environment
 * (DEMO_MODE=visitors), never by a setting, so no request can switch it off.
 *
 * Every request is sorted here, on the server (the real safeguard) and in the browser (which marks the locked
 * buttons), by the same rules:
 * - open: reading a page, and the few changes listed on purpose below (getting in, signing out, error reports);
 * - try: the server answers as if all were well but keeps nothing (taking a course, the course builder);
 * - locked: refused, with words saying it is locked on purpose and what a real site would do.
 * Changes are locked unless listed, so a page added later is locked until someone opens it here on purpose.
 */

/** The words on every locked button, link and form, and at the start of every refusal. */
export const LOCKED_WORDS = "Locked in the demo";
/** The words wherever a change shows on screen but is not kept. */
export const NOT_SAVED_WORDS = "Not saved: this is the demo";

/** The line at the top of every signed-in page of a visitor demo. */
export const VISITOR_BANNER = "Look at everything and try things: what you change is not saved.";

/** The values DEMO_MODE may take. Anything else stops the site from starting (app/server/readiness.ts). */
export type DemoMode = "off" | "visitors";

/** Reads DEMO_MODE: unset or empty is off; "visitors" is the visitor demo; anything else is null (a mistake). */
export function parseDemoMode(raw: string | undefined | null): DemoMode | null {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "" || value === "off") return "off";
  if (value === "visitors") return "visitors";
  return null;
}

/** The four made-up people a visitor can look round as, each made by the example set (app/server/demo). */
export const VISITOR_ACCOUNTS = {
  admin: {
    email: "demo.administrator@example.com",
    name: "Morgan Ellis",
    role: "admin",
    label: "Look around as an administrator",
    hint: "Courses, people, reports and every setting.",
    lands: "/admin",
  },
  manager: {
    email: "demo.manager@example.com",
    name: "Priya Shah",
    role: "group-manager",
    label: "Look around as a team manager",
    hint: "One team: its people, their progress and reports.",
    lands: "/manage",
  },
  creator: {
    email: "demo.creator@example.com",
    name: "Jordan Reid",
    role: "content-manager",
    label: "Look around as a course creator",
    hint: "Builds courses and sends them for review.",
    lands: "/admin/courses",
  },
  learner: {
    email: "demo.learner@example.com",
    name: "Sam Taylor",
    role: "learner",
    label: "Look around as a learner",
    hint: "Six example courses to take, part done.",
    lands: "/home",
  },
} as const;
export type VisitorKind = keyof typeof VISITOR_ACCOUNTS;
export const isVisitorKind = (v: unknown): v is VisitorKind =>
  typeof v === "string" && Object.hasOwn(VISITOR_ACCOUNTS, v);

/** How long a visitor's sign-in lasts, and how long it may sit unused. */
export const VISITOR_SESSION_HOURS = 2;
export const VISITOR_IDLE_MINUTES = 30;
/** How many times one network may get in within 15 minutes. */
export const VISITOR_ENTRIES_PER_15_MINUTES = 30;

/** Changes let through as they are: each by its page and, where the page does more than one thing, its intent. */
const OPEN_CHANGES: { path: RegExp; intents?: string[] }[] = [
  // Getting in, with one of the four buttons on the sign-in page.
  { path: /^\/$/, intents: ["enter"] },
  // Signing out, from the account menu, the account page, and the pages shown before the site.
  { path: /^\/(account|consent|welcome)$/, intents: ["sign-out"] },
  { path: /^\/api\/auth\/sign-out$/ },
  // Error reports from browsers: they hold no personal data and say when the demo breaks.
  { path: /^\/api\/client-log$/ },
  // Counting who a course rule reaches, for the course builder: it reads and changes nothing.
  { path: /^\/admin\/courses\/[^/]+\/rule-count$/ },
  // Spreadsheets of the people and groups chosen on a list (sent as a form, as the choice can be long): they read and
  // change nothing, and everyone in the demo is made up.
  { path: /^\/admin\/(people|groups)\/export$/ },
  // Practice in a course (knowledge checks and quick questions): the server holds the answers and marks them, and
  // on the demo it keeps nothing (security review M4).
  { path: /^\/learn\/[^/]+\/check$/ },
];

/** Changes the server answers as if they worked, keeping nothing (see app/server/demo/visitors.server.ts). */
const TRY_CHANGES: RegExp[] = [
  // Taking a course: time spent, the place reached, packages and exams.
  /^\/learn\/[^/]+\/(time|place)$/,
  /^\/learn\/[^/]+\/(scorm|exam)\/[^/]+$/,
  // The course builder's saving as the author types.
  /^\/admin\/courses\/[^/]+\/save$/,
];

/** Addresses refused even for reading: connections from outside, and the sign-in library's own steps. */
const CLOSED_READS: RegExp[] = [
  /^\/mcp(\/|$)/,
  /^\/xapi(\/|$)/,
  /^\/xapi-session\//,
  /^\/connect\//,
  /^\/\.well-known\/(oauth|openid)/,
  /^\/api\/auth\/(?!get-session$|error$)/,
  // Checking on a batch of emails also sends the next few.
  /^\/admin\/email-progress\//,
  // The Integrations package's ways in from outside: another system's API, and sign-in with an organisation's own
  // login, which would send the visitor to another site. Nothing on the demo is set up for either.
  /^\/api\/v1(\/|$)/,
  /^\/sso\//,
  /^\/sign-in\/sso\//,
];

/** What a real site would do, by where the request was going, for the words of a refusal. */
const WOULD: [RegExp, string][] = [
  [
    /^\/(mcp|connect)(\/|$)|^\/\.well-known\/|^\/api\/auth\/oauth2|^\/admin\/(claude|ai)(\/|$)|^\/admin\/courses\/[^/]+\/(claude|drafts|build)$/,
    "this connects Claude, or asks it to draft a course",
  ],
  [/^\/xapi/, "this records learning sent in from other systems"],
  // The Integrations package: each page says what it would do with another of the organisation's systems.
  [
    /^\/admin\/integrations\/payments|^\/admin\/purchases|^\/buy\/|^\/api\/v1\/integrations\/stripe/,
    "this connects Stripe, prices a course, refunds a purchase or takes a payment",
  ],
  [
    /^\/admin\/integrations\/connections|^\/api\/v1(\/|$)/,
    "this lets another system enrol people or read their results",
  ],
  [
    /^\/admin\/integrations\/sso|^\/sso\/|^\/sign-in\/sso\//,
    "this sets up sign-in with an organisation's own login",
  ],
  [/^\/admin\/integrations\/webhooks/, "this tells another system when something happens on the site"],
  [/^\/admin\/integrations\/hosting/, "this saves the keys that read the site's hosting costs"],
  [/^\/$|^\/api\/auth\//, "this emails you a sign-in link"],
  [/^\/admin\/(history|audit)$/, "this undoes a change to the site's settings"],
  [/^\/admin\/(add-ons|skins)(\/|$)/, "this adds, switches on or sets up an add-on or a skin"],
  [/^\/admin\/(notifications|email-progress)(\/|$)/, "this changes the wording of emails, or sends them"],
  [
    /^\/admin\/(settings|sign-in|labels|retention|terms|help|profile-fields|categories|xapi-connections)$|^\/admin\/(people|groups)\/settings$|^\/admin\/courses\/package-rules$/,
    "this changes the site's settings, and Change history can undo it",
  ],
  [/^\/admin\/people(\/|$)/, "this adds, imports, changes, enrols or removes people"],
  [/^\/admin\/groups(\/|$)/, "this creates or changes groups and who is in them"],
  [
    /^\/admin\/courses\/[^/]+\/review|^\/admin\/reviews$/,
    "this saves your comments on a draft course, or approves it",
  ],
  [/^\/admin\/courses\/banks(\/|$)/, "this changes or imports questions in a question bank"],
  [/^\/admin\/courses(\/|$)/, "this creates, uploads to, publishes or changes a course"],
  [/^\/admin\/(progress-resets|reports|learning-records)(\/|$)/, "this resets or changes learners' progress"],
  [
    /^\/(admin\/)?help-requests(\/|$)|^\/help(\/|$)/,
    "this sends your question or reply to the people who help",
  ],
  [/^\/manage(\/|$)/, "this adds people to your team or changes them"],
  [/^\/account(\/|$)/, "this saves your profile and choices, or asks for or deletes your data"],
  [/^\/learn\/|^\/catalogue$/, "this enrols you on a course, or records your progress"],
  [/^\/(consent|welcome)$/, "this records that you have read the terms and privacy notice"],
];

/**
 * Links that open a page or box for a change the demo locks: adding, importing, editing. They still open, so a visitor
 * can see the form, but carry the lock from the start, so nobody fills anything in before finding out. Each is read
 * with its query (`/admin/people?add=1`), and its words are those of the change it leads to.
 */
const ENTRY_LINKS: RegExp[] = [
  /^\/admin\/people\?(.*&)?add=/,
  /^\/admin\/(people|groups)\/import$/,
  /^\/admin\/groups\?(.*&)?(add|edit)=/,
  /^\/admin\/courses\/new$/,
  /^\/admin\/courses\/banks\/[^/]+\/import$/,
  /^\/admin\/profile-fields\?(.*&)?(add|edit)=/,
  /^\/admin\/terms\?(.*&)?edit=/,
  /^\/admin\/notifications\/(?!file$)[^?]+$/,
  /^\/manage\/[^/]+\/add$/,
  /^\/admin\/integrations\/connections\?(.*&)?(add|edit)=[^&]/,
  /^\/admin\/integrations\/(sso|webhooks)\/new$/,
];

/** For a link (its address and query) that leads into a locked change: the words of its lock; otherwise null. */
export function visitorEntry(href: string): string | null {
  const [path = "", query] = href.split("?");
  const at = visitorPath(path);
  const full = query === undefined ? at : `${at}?${query}`;
  return ENTRY_LINKS.some((p) => p.test(full)) ? lockedMessage(at) : null;
}

/** The words of a refusal for a request going to `path`. */
export function lockedMessage(path: string): string {
  const would = WOULD.find(([p]) => p.test(path))?.[1] ?? "this saves your change";
  return `${LOCKED_WORDS}. On a real site, ${would}.`;
}

/** Every refusal's words, once each, so the page can hold one description for screen readers to read for each. */
export const LOCKED_MESSAGES: string[] = [
  ...new Set([...WOULD.map(([, w]) => `${LOCKED_WORDS}. On a real site, ${w}.`), lockedMessage("/x")]),
];

/** A short stable id for a refusal's words, for the descriptions the page holds. */
export const lockedMessageId = (message: string) =>
  `demo-why-${Math.max(0, LOCKED_MESSAGES.indexOf(message))}`;

/**
 * An address as the rules read it: decoded, without React Router's ".data" ending or a final slash. An address that
 * cannot be decoded is kept as it is, so it matches nothing open and is locked.
 */
export function visitorPath(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    path = pathname;
  }
  path = path.replace(/\/_\.data$/, "/").replace(/\.data$/, "");
  return path.replace(/\/+$/, "") || "/";
}

/** True for an address whose changes need their intent read to be sorted. */
export const visitorNeedsIntent = (path: string) => OPEN_CHANGES.some((c) => c.intents && c.path.test(path));

export type VisitorVerdict = { kind: "open" } | { kind: "try" } | { kind: "locked"; message: string };

/** How a visitor demo treats a request: `path` as read by visitorPath, `intent` for the pages that need it. */
export function visitorVerdict(method: string, path: string, intent = ""): VisitorVerdict {
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") {
    return CLOSED_READS.some((p) => p.test(path))
      ? { kind: "locked", message: lockedMessage(path) }
      : { kind: "open" };
  }
  if (OPEN_CHANGES.some((c) => c.path.test(path) && (!c.intents || c.intents.includes(intent))))
    return { kind: "open" };
  if (TRY_CHANGES.some((p) => p.test(path))) return { kind: "try" };
  return { kind: "locked", message: lockedMessage(path) };
}
