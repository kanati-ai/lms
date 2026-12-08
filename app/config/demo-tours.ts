import { VISITOR_ACCOUNTS, type VisitorKind } from "./demo-visitors";

/**
 * The tours of the visitor demo (docs/features/demo-site.md, "Tours"; decision 0031): short walks round one page each,
 * a few pop-ups long, offered only on a site with DEMO_MODE=visitors. Each step points at one real thing on the page,
 * found by `target` (a list of CSS selectors: the first one showing on the screen is used, so a step can name the
 * top bar's button on a computer and the page's own on a phone). A step whose thing is not on the page, or not
 * showing at this width, is left out rather than pointing at nothing.
 *
 * The words say what each thing does on a real site and, where it is locked here, why.
 */

export type TourStep = {
  target: string;
  heading: string;
  text: string;
  /** Locked in the demo: the pop-up says so with the same lock as the page. */
  locked?: boolean;
  /** Only for these people (all when not given). */
  for?: VisitorKind[];
  /**
   * The screen widths, in pixels, at which the thing usually shows (the menu's links only on a computer, say), for the
   * number of steps the list of tours gives. Whether a step is shown is always decided by the page itself.
   */
  width?: { min?: number; max?: number };
  /** Shown only when the page has one (a course in review, say): left out of the usual number of steps. */
  sometimes?: boolean;
};

/** The side menu shows its links only on a computer; the course builder needs a laptop or desktop. */
const MENU_OPEN = { min: 1024 };

/** The button that opens a page's right panel, while the panel is folded away (docs/features/next-gen-look.md). */
const PANEL_BUTTON = 'html[data-k-panel="closed"] #topbar button[aria-controls="side-panel"]';

/** The demo's own places a tour may start on, found when the visitor's pages load. */
export type TourPlaces = {
  /** A course for the course builder: one not in review, so its publishing stage shows. */
  course: string | null;
  /** The course in review, with its open round and reviewers' comments. */
  review: string | null;
  /** A course the made-up learner is part way through. */
  learn: string | null;
  /** The team manager's team's page. */
  team: string | null;
  /** True while the hosting has add-ons and skins on (decision 64); their tour is offered only then. */
  addons?: boolean;
};

export type Tour = {
  id: string;
  name: string;
  /** Who can take it: the pages it shows are theirs. */
  for: VisitorKind[];
  /** The page it runs on, or null when the demo has none to show (the tour is then not offered). */
  page: (who: VisitorKind, places: TourPlaces) => string | null;
  /** True on a page the tour runs on as it is. */
  here: (pathname: string, who: VisitorKind) => boolean;
  steps: TourStep[];
  /** A tour of add-ons and skins: there is none while the hosting has them off (decision 64). */
  addons?: true;
};

const ALL: VisitorKind[] = ["admin", "manager", "creator", "learner"];
/** The people who build and review courses. */
const BUILDERS: VisitorKind[] = ["admin", "creator"];
/** The first of several things that shows: the top bar's button on a computer, the page's own on a phone. */
const either = (...selectors: string[]) => selectors.join(", ");
const topOrPage = (inner: string) => either(`#topbar ${inner}`, `#content ${inner}`);

const MENU_WORDS: Record<VisitorKind, string> = {
  admin:
    "The menu holds everything an administrator looks after: people, courses, reports, messages and settings, and the learner's own pages at the top.",
  manager:
    "The menu leads to your own courses and record, and under Your group to your team's people, progress and reports.",
  creator:
    "The menu holds the courses you build, their categories and the reviews waiting for you, with your own learning at the top.",
  learner: "The menu leads to your courses, your record of what you have finished, the catalogue and help.",
};

export const TOURS: Tour[] = [
  {
    id: "welcome",
    name: "Welcome",
    for: ALL,
    page: (who) => VISITOR_ACCOUNTS[who].lands,
    // The team manager lands on their team's page, whose address names the team.
    here: (p, who) =>
      who === "manager" ? /^\/manage(\/[^/]+)?$/.test(p) : p === VISITOR_ACCOUNTS[who].lands,
    steps: [
      {
        target: "[data-demo-banner]",
        heading: "This is the demo",
        text: "Everyone and everything here is made up. Look at anything, and try things: what you change shows on screen but is not saved.",
      },
      {
        target: "[data-demo-banner] [data-demo-pill]",
        heading: "Locked on purpose",
        text: "Buttons with a lock and the words “Locked in the demo” work on a real site. Here they are switched off, so every visitor sees the same examples.",
      },
      ...ALL.map(
        (who): TourStep => ({
          target: either('nav[aria-label="Main"]', 'nav[aria-label="Tabs"]'),
          heading: "Finding your way",
          text: MENU_WORDS[who],
          for: [who],
        }),
      ),
      ...ALL.map(
        (who): TourStep => ({
          target: either(".k-side .k-acct", ".k-ptop .k-pav"),
          heading: "Be someone else",
          text: `You are ${VISITOR_ACCOUNTS[who].name}, made up for the demo. To look round as someone else, open this menu, sign out and choose again.`,
          for: [who],
        }),
      ),
      {
        target: "[data-demo-tours-open]",
        heading: "More tours",
        text: "Take a tour lists the tours for the page you are on, then all the others. The ones you have seen are ticked.",
      },
    ],
  },
  {
    id: "course",
    name: "Taking a course",
    for: ["learner"],
    page: (_who, places) => (places.learn ? `/learn/${places.learn}` : null),
    here: (p) => /^\/learn\/[^/]+$/.test(p) && p !== "/learn/example",
    steps: [
      {
        target: "#play-progress",
        heading: "How far you have got",
        text: "These marks are the pages of the course, grouped by module, with the one you are on picked out. They fill in as you go.",
      },
      {
        // The list itself where it is open beside the page; its button where it is folded, and on a phone.
        target: "#contents .cv-tlist, #play-contents, nav.cv-nav .cv-fm",
        heading: "Contents",
        text: "Contents lists every page, check and exam, ticks the ones you have done and takes you straight to any of them.",
      },
      {
        target: ".cv-main [data-demo-not-saved]",
        heading: "Try it all",
        text: "Read the pages, answer the checks and take the exam. On a real site your progress and results are kept; here they last until you leave.",
      },
      {
        target: "#page-title",
        heading: "One page at a time",
        text: "Each page is short. Pages hold text, pictures, video, quick questions, and packages made in other tools.",
      },
      {
        target: 'nav.cv-nav[aria-label="Pages"]',
        heading: "Move on when you are ready",
        text: "Back and Next move through the course. On a real site it remembers where you stopped, on any device.",
      },
    ],
  },
  {
    id: "help",
    name: "Getting help",
    for: ALL,
    page: () => "/help",
    here: (p) => p === "/help",
    steps: [
      {
        target: "#help-faq",
        heading: "Common questions",
        text: "Most answers are here. Your organisation chooses the questions and writes the answers.",
      },
      {
        target: "#ask-h",
        heading: "Ask a question",
        text: "On a real site your question goes to the people who help, and the answer comes back by email and in your notifications. It is locked here, as nobody would read it.",
        locked: true,
      },
      {
        target: "#help-guides",
        heading: "Guides",
        text: "Step-by-step guides for everything you can do on the site, checked against the site as it is now.",
      },
      {
        target: "#help-other",
        heading: "Other ways to get help",
        text: "Your organisation can add an email address, a phone number and other ways to reach the people who help.",
      },
    ],
  },
  {
    id: "team",
    name: "Your team at a glance",
    for: ["manager"],
    page: (_who, places) => places.team,
    here: (p) => /^\/manage(\/[^/]+)?$/.test(p),
    steps: [
      {
        target: "#group-name",
        heading: "Your team",
        text: "As a team manager you see only the people in your team: here, the Sales team.",
      },
      {
        target: 'ul[aria-label="Figures"]',
        heading: "How the team is doing",
        text: "Who has not signed in yet, how many courses are under way and overdue, and the team's exam results.",
      },
      {
        target: '[data-tour="team-add"]',
        heading: "Add people",
        text: "On a real site you add new starters to your team here, one at a time or from a spreadsheet. It is locked here so the team stays the same for every visitor.",
        locked: true,
      },
      {
        target: '[data-tour="team-enrol"]',
        heading: "Put people on a course",
        text: "On a real site you choose people and put them on a course, with a date to finish by. Locked in the demo.",
        locked: true,
      },
      {
        target: 'nav[aria-label="Your group"]',
        heading: "Progress and reports",
        text: "Courses and progress shows who is on track. Reports gives you your team's figures to download.",
        width: MENU_OPEN,
      },
    ],
  },
  {
    id: "dashboard",
    name: "The dashboard",
    for: ["admin"],
    page: () => "/admin",
    here: (p) => p === "/admin",
    steps: [
      // Actions is the dashboard's right panel. Where it is folded away (a tablet, or a visitor who folded
      // it), its two steps point at the button that opens it.
      {
        target: `${PANEL_BUTTON}, #side-panel .k-ny-list`,
        heading: "Actions",
        text: "Things only you can move on, such as people overdue on courses and certificates about to run out. Choose one to see it underneath, with a button to deal with it.",
      },
      {
        target: `${PANEL_BUTTON}, #side-panel a[data-pick="ready"]`,
        heading: "Getting the site ready",
        text: "The steps a new site takes before people join. Each one leads to the page that does it.",
      },
      {
        // The picture's own heading: its figure and the switch. The whole picture leaves a pop-up no room beside it.
        target: "section.k-dhero .k-dhh",
        heading: "The site in time",
        text: "A figure for each day of this month, with today marked and the deadlines coming up on the same line. Choose a deadline to see who it is for.",
      },
      {
        // The first of the tiles, for the same reason.
        target: 'section[aria-labelledby="tile-active"]',
        heading: "Key figures",
        text: "The figures that show how learning is going. Each one opens the people or courses behind it.",
      },
      {
        target: "section.k-dtile:has(#changes-h)",
        heading: "Recent changes",
        text: "Every change to the site's settings is listed, and most can be undone. Undo is locked in the demo.",
      },
    ],
  },
  {
    id: "people",
    name: "Adding people and groups",
    for: ["admin"],
    page: () => "/admin/people",
    here: (p) => p === "/admin/people",
    steps: [
      {
        target: 'form[aria-label="Find people"]',
        heading: "Everyone on the site",
        text: "The list shows everyone, with their user type, courses and where they stand. Search, filter, and choose anyone to see their courses beside the list.",
      },
      {
        target: topOrPage('[data-tour="add-people"]'),
        heading: "Add people",
        text: "On a real site this adds someone and emails them a link to sign in. It is locked here so the examples stay the same for every visitor.",
        locked: true,
      },
      {
        target: topOrPage('a[href="/admin/people/import"]'),
        heading: "Import from a spreadsheet",
        text: "On a real site you add many people at once from a spreadsheet and put them in groups. The page opens here so you can see it, but adding is locked.",
        locked: true,
      },
      {
        target: '#content table tbody tr:first-child, #content [role="list"] > :first-child',
        heading: "One person",
        text: "Open anyone to see their courses, results and certificates. Changing, enrolling and removing people are locked in the demo.",
      },
      {
        target: 'nav[aria-label="Main"] a[href="/admin/groups"]',
        heading: "Groups",
        text: "Groups hold people together: teams, sites or departments. A course can go to a whole group, and a group can fill itself by a rule, such as everyone in one office.",
        width: MENU_OPEN,
      },
    ],
  },
  {
    id: "builder",
    name: "Building a course",
    for: BUILDERS,
    page: (_who, places) => (places.course ? `/admin/courses/${places.course}` : null),
    here: (p) => /^\/admin\/courses\/[^/]+$/.test(p) && !/\/(new|banks|package-rules)$/.test(p),
    steps: [
      {
        target: "#stages",
        heading: "Three stages",
        text: "A course is designed on one screen, then reviewed, then published. Each stage shows whether it is done.",
      },
      {
        target: "#sources",
        heading: "Sources",
        text: "The documents a course is built from, such as a policy or a slide deck, so what it teaches stays true to them.",
      },
      {
        target: "[data-builder-bar] [data-demo-not-saved]",
        heading: "Try it: nothing is kept",
        text: "Change any title, text or question: it shows while you stay on this page. On a real site it saves as you type.",
      },
      {
        target: ".b-mode",
        heading: "On your own or with Claude",
        text: "Build it yourself, or hand jobs to Claude, which drafts the brief, outline, pages and questions for you to keep or throw away. Asking Claude is locked in the demo.",
      },
      {
        target: "#preview",
        heading: "Preview",
        text: "See the course as a learner will, at any stage.",
      },
      {
        target: "#stage-publish",
        heading: "Publish",
        text: "When the course is ready, Publish puts it live and chooses who gets it. Publishing is locked here, so the examples stay as they are.",
        locked: true,
      },
    ],
  },
  {
    id: "review",
    name: "Reviewing a draft course",
    for: BUILDERS,
    page: (_who, places) => {
      // The course in review; on a demo without one, the review page of another course still shows the tools.
      const id = places.review ?? places.course;
      return id ? `/admin/courses/${id}/review` : null;
    },
    here: (p) => /^\/admin\/courses\/[^/]+\/review$/.test(p),
    steps: [
      {
        // The list of pages beside the page; on a tablet or a phone, the button that opens it.
        target: '#review-pages [data-contents], #review-frame button[aria-controls="review-pages"]',
        heading: "The draft, page by page",
        text: "Before a course goes live, reviewers go through it in one line: an overview, each page just as learners will see it, then their decision.",
      },
      {
        target: '[data-tour="review-comment"]',
        heading: "Comment on anything",
        text: "Reviewers comment on any page, block or setting, and the designer answers each one. Commenting is locked in the demo, so nothing is saved.",
        locked: true,
      },
      {
        // The comments panel beside the page; while it is folded away, its button.
        target: '#review-comments .cv-hh, #review-bar button[aria-controls="review-comments"]',
        heading: "Comments beside the course",
        text: "Comments on the page you are looking at sit here, each with its number and its replies, so nobody hunts through emails.",
      },
      {
        target: '[data-tour="review-decide"]',
        heading: "Approve or ask for changes",
        text: "When a course is in review, each reviewer ends here, approves it or asks for changes, and confirms. Deciding is locked in the demo.",
        locked: true,
        sometimes: true,
      },
      {
        // A review has no site menu: the way back to Reviews is at the top of its list of pages.
        target: '#review-pages a[href="/admin/reviews"]',
        heading: "Reviews waiting for you",
        text: "Reviews lists the drafts waiting for you and every course in review.",
        width: MENU_OPEN,
      },
    ],
  },
  {
    id: "reports",
    name: "Reports",
    for: ["admin"],
    page: () => "/admin/reports",
    here: (p) => p === "/admin/reports",
    steps: [
      {
        target: 'nav[aria-label="Reports"]',
        heading: "Choose a report",
        text: "The overview, learners, courses, groups and more, each one tap away.",
      },
      {
        target: "form:has(#f-course)",
        heading: "Narrow it down",
        text: "Choose a course, a group and dates, then Apply.",
      },
      {
        // The two downloads are the page's own buttons: in the top bar, or under the page's heading on a phone.
        target: topOrPage(".k-btn"),
        heading: "Take it with you",
        text: "Download any report as a spreadsheet, or as a file to give an AI assistant. Downloads work in the demo, as everyone in it is made up.",
      },
    ],
  },
  {
    id: "brand",
    name: "Your site, your brand",
    for: ["admin"],
    page: () => "/admin/settings",
    here: (p) => p === "/admin/settings",
    steps: [
      {
        target: "#sec-identity-h",
        heading: "Name and logo",
        text: "Your organisation's name and logo, shown in the menu, the browser tab, emails and certificates.",
      },
      {
        target: "#sec-colour-h",
        heading: "Colour",
        text: "Choose one main colour. The site checks that words on it can be read, in light and dark, and says so.",
      },
      {
        target: "#sec-signin-h",
        heading: "Sign-in page",
        text: "Your own words and picture on the page where people sign in.",
      },
      {
        // The button of the Changes panel in the top bar; on a phone, which has no such button, the page's opening line.
        target: either("#topbar .k-ptgl", "#content .st-lead"),
        heading: "Save, and undo",
        text: "On a real site each change is listed under Changes before Save changes the whole site at once, and Change history can undo it. Saving is locked here, so every visitor sees the same site.",
        locked: true,
      },
    ],
  },
  {
    id: "addons",
    name: "Add-ons and skins",
    for: ["admin"],
    addons: true,
    page: (_who, places) => (places.addons ? "/admin/add-ons" : null),
    here: (p) => p === "/admin/add-ons",
    steps: [
      {
        target: "[data-addon-tabs]",
        heading: "Add-ons and skins",
        text: "Add-ons bring new kinds of page, block or report, and skins change the whole look. Both live on these tabs.",
      },
      {
        target: either("[data-addons-empty]", 'section[aria-label="Add-ons on this site"] .k-ao-row'),
        heading: "On this site",
        text: "Each add-on built into the site is listed here, with its own page to check it and switch it on. Switching on is locked in the demo.",
      },
      {
        target: '[data-addon-tabs] a[href="/admin/add-ons/skins"]',
        heading: "Try a skin",
        text: "On the Skins tab, choose a skin and it shows across the page straight away. In the demo it is not saved.",
      },
      {
        target: "section:has(#addons-make-h)",
        heading: "Make your own",
        text: "Anyone can make an add-on: a folder holding one description file. The guide shows how.",
      },
    ],
  },
  {
    id: "claude",
    name: "Working with Claude",
    for: ["admin"],
    page: () => "/admin/claude",
    here: (p) => p === "/admin/claude",
    steps: [
      {
        target: "#use-h",
        heading: "Your own Claude app",
        text: "Each person connects their own Claude app and asks in plain English, such as who is overdue. Claude can see and do only what that person can.",
      },
      {
        target: 'section:has(#switch-h) [data-setting="on"]',
        heading: "Switched off in the demo",
        text: "On a real site an administrator switches connections on here. It is locked in the demo, so Claude cannot connect and nothing leaves it.",
        locked: true,
      },
      {
        target: "#can-h",
        heading: "What Claude can do",
        text: "Look things up, prepare changes for you to check and save, and draft courses in the builder. It never publishes or deletes anything.",
      },
      {
        target: "#conn-h",
        heading: "Who is connected",
        text: "Everyone who has connected Claude, with a way to cut each one off.",
      },
    ],
  },
];

/** The tour with this id. */
export const tourById = (id: string) => TOURS.find((t) => t.id === id);

/** The steps of a tour for one person, before the page is checked for what it shows. */
export const stepsFor = (tour: Tour, who: VisitorKind) =>
  tour.steps.filter((s) => !s.for || s.for.includes(who));

/** How many steps a tour usually has for one person at one screen width, for the list of tours. */
export const usualSteps = (tour: Tour, who: VisitorKind, screen: number) =>
  stepsFor(tour, who).filter(
    (s) => !s.sometimes && (s.width?.min ?? 0) <= screen && screen <= (s.width?.max ?? Infinity),
  ).length;

/**
 * Tours one person can take, those for the page they are on first. The tour of add-ons and skins is left out while
 * the hosting has them off (decision 64).
 */
export function toursFor(who: VisitorKind, pathname: string, addons = true) {
  const offered = TOURS.filter((t) => !t.addons || addons);
  const mine = offered.filter((t) => t.for.includes(who));
  return {
    here: mine.filter((t) => t.here(pathname, who)),
    others: mine.filter((t) => !t.here(pathname, who)),
    elsewhere: offered.filter((t) => !t.for.includes(who)),
  };
}

/** Which people a tour is for, in words, for the list of tours ("As the learner"). */
export function tourPeople(tour: Tour): string {
  const names: Record<VisitorKind, string> = {
    admin: "the administrator",
    manager: "the team manager",
    creator: "the course creator",
    learner: "the learner",
  };
  return `As ${tour.for.map((w) => names[w]).join(" or ")}`;
}

/** The key a seen tour is remembered by, in the visitor's own browser: each person's tours are their own. */
export const seenKey = (id: string, who: VisitorKind) => `${id}@${who}`;
/** Where the browser keeps the tours a visitor has seen (nothing is sent to the server). */
export const SEEN_STORE = "oslms.demo.tours";
