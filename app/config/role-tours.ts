/**
 * Guided tours of the site's main screens (docs/features/course-builder.md, section 40; decisions 0095 and 0102): a
 * short walk round one screen, a pop-up at a time beside the real thing it describes, saying where to press and what
 * happens. Each step finds its thing by `target` (CSS selectors, the first showing is used); a step whose thing is not
 * on the screen just now is left out. Each tour is offered once, the first time a person who may use its screen opens
 * it (rules B51, B52, K21, K22; app/config/tour-offer.ts), and Help on the screen starts it at any time.
 */
export type RoleTourStep = { target: string; heading: string; text: string };
/**
 * Who a tour is for (rule B51): everyone signed in, people with any administration rights ("staff"), people with one
 * of the named permissions, a group's managers, or a reviewer of the course on screen.
 */
export type TourWho =
  | { everyone: true }
  | { staff: true }
  | { anyOf: readonly string[] }
  | { groupManager: true }
  | { reviewer: true };
export type RoleTour = { id: string; name: string; who?: TourWho; steps: RoleTourStep[] };

/** The reviewer's screen, from the Overview. */
export const REVIEW_TOUR: RoleTour = {
  id: "review",
  name: "Reviewing a course",
  who: { reviewer: true },
  steps: [
    {
      target: "#review-top .rv-tcrs",
      heading: "The course and the round",
      text: "This is the course you are reviewing, the round and the date your review is due. The arrow leaves the review; your comments are kept.",
    },
    {
      target: '#review-pages, button[aria-controls="review-pages"]:not(.cv-btoc)',
      heading: "What to review",
      text: "The list of what to review. Start at Overview, then open each item in order. A number beside an item is its open comments. “Your decision” comes last, then each round's report.",
    },
    {
      target: "[data-review-sbar]",
      heading: "Two ways to read it",
      text: "“The whole course” shows every module on one page. “Preview as a learner” steps through it an item at a time. On an item, View as shows it on a computer, a tablet or a phone.",
    },
    {
      target: '[data-tour="review-comment"], [data-outcomes] .rv-lacts button, .rv-lacts button',
      heading: "Comment on anything",
      text: "Press the Comment button beside what you want to comment on. On an item you can select words first to quote them, suggest an edit, or mark an area of a picture.",
    },
    {
      target: '#review-comments, button[aria-controls="review-comments"]',
      heading: "Your comments",
      text: "Mine lists the comments you have made; Everyone's shows the other reviewers' too. Mark a comment “Must fix” when the course cannot go out without the change.",
    },
    {
      target: '#review-comments [data-verdict], [data-review-step="decision"]',
      heading: "Give your decision",
      text: "When you have read the course, choose “Approve this version” or “Ask for changes”, then “Finish my review”. The designer is told, and sees your comments.",
    },
    {
      target: "#review-help",
      heading: "Help when you need it",
      text: "This button runs the tour again at any time.",
    },
  ],
};

/** The designer's Design screen. */
export const DESIGN_TOUR: RoleTour = {
  id: "design",
  name: "Designing a course",
  who: { anyOf: ["courses.manage"] },
  steps: [
    {
      target: "#stages",
      heading: "Three stages",
      text: "Design is where you build the course. Review sends it to reviewers and shows their comments. Publish makes it live for learners.",
    },
    {
      target: "[data-home-line]",
      heading: "The course home",
      text: "“Edit course home” sets the title, summary and learning outcomes. “Course look” sets colours, a logo and a background. “Outcome map” shows what teaches and tests each outcome.",
    },
    {
      target: "[data-drag-bar]",
      heading: "Add modules and items",
      text: "Press Module to add a module. Press Page, Video, Knowledge check or any other item to add it to the selected module, or drag it into the module you want.",
    },
    {
      target: ".b-mgrid",
      heading: "Your modules",
      text: "Press a module's name to open its first item and start writing. Press any item to edit it. Drag modules and items to reorder them.",
    },
    {
      target: "#builder-left",
      heading: "Settings and Library",
      text: "Settings holds the course's order, when it is complete, its certificate and what happens with new versions. Library holds the files you have uploaded.",
    },
    {
      target: "[data-design-panel]",
      heading: "Checks, comments and Claude",
      text: "Checks lists what to fix before review, each with a Fix button. The next tab holds reviewers' comments, with “Go to it”. Claude lists requests for your own Claude.",
    },
    {
      target: "#open-preview",
      heading: "See it as a learner",
      text: "“Preview as a learner” opens the course exactly as learners will see it, on a computer or a phone.",
    },
    {
      target: "#stage-review",
      heading: "Send it for review",
      text: "When Checks has nothing left to fix, open Review, choose reviewers and send the course.",
    },
  ],
};

/** A page open in its editor. */
export const PAGE_TOUR: RoleTour = {
  id: "page",
  name: "Editing a page",
  who: { anyOf: ["courses.manage"] },
  steps: [
    {
      target: "#item-pane",
      heading: "Write here",
      text: "This is the page. Press any block to edit it. Press the plus between blocks, or Insert in the toolbar, to add text, a picture, a video, a table or a question.",
    },
    {
      target: "#builder-tools",
      heading: "The toolbar",
      text: "Undo and Redo, Insert, then styles for the words you have selected: bold, colour, lists and links. The arrows move the selected block up or down.",
    },
    {
      target: "[data-live-preview]",
      heading: "Live preview",
      text: "The page as learners see it, updating as you type. Press a block here to select it in the editor. The toolbar's Computer, Tablet and Phone buttons change its width.",
    },
    {
      target: "[data-panel-rail], #pop-side",
      heading: "More beside the page",
      text: "“This item” holds its settings and the outcomes it covers. Library holds your files. Coach gives advice on the page. Claude takes requests for your own Claude.",
    },
    {
      target: "#pop-items, [data-pop-items]",
      heading: "Move between items",
      text: "Open another item of the module from here, or use Previous item and Next item at the bottom.",
    },
    {
      target: "dialog[data-pop='item'] .b-popf .k-btn-pri",
      heading: "Done",
      text: "Your work is saved as you type. Done closes the page and returns to the Design screen.",
    },
  ],
};

const PANEL = ".k-rp";
const LIST = ".k-ltable-wrap";
const MAIN_BUTTONS = "#topbar .k-acts, .k-phead .k-pacts";
const menuLink = (to: string) =>
  `nav[aria-label="Main"] a[href="${to}"], nav[aria-label="Tabs"] a[href="${to}"]`;

/** The learner's Home. */
export const HOME_TOUR: RoleTour = {
  id: "home",
  name: "Your Home",
  who: { everyone: true },
  steps: [
    {
      target: "[data-carry-on], [data-nothing-yet]",
      heading: "Your next lesson",
      text: "The course and lesson to do next, with how far you have got. Press Start or Continue to go straight to it.",
    },
    {
      target: '[data-tile="needs"], [data-needs-none]',
      heading: "Actions",
      text: "Anything waiting for you, such as something overdue, a follow-up to answer or a certificate to collect.",
    },
    {
      target: '[data-tile="soon"]',
      heading: "Coming up",
      text: "Your next due dates, and any certificate about to run out.",
    },
    {
      target: menuLink("/learning"),
      heading: "Learning",
      text: "Every course you have left to do, with how far you have got and when each is due.",
    },
    {
      target: menuLink("/help"),
      heading: "Help",
      text: "Answers to common questions, and how to reach a person if you are stuck. Help on any screen also runs its tour again.",
    },
  ],
};

/** A course, open in the course view. */
export const COURSE_TOUR: RoleTour = {
  id: "course",
  name: "Taking a course",
  who: { everyone: true },
  steps: [
    {
      target: "#play-contents",
      heading: "Contents",
      text: "Opens the list of the course's modules and lessons, showing what you have finished.",
    },
    {
      target: "#play-bar .cv-where",
      heading: "Where you are",
      text: "The lesson you are on, and where it sits in the course.",
    },
    {
      target: 'a[aria-label^="Next:"], button[aria-label^="Next:"]',
      heading: "Next",
      text: "Moves on to the next part. Your place is saved as you go, so you can stop and carry on later from Home.",
    },
    {
      target: '#play-bar button[aria-label="Help for this page"]',
      heading: "Help",
      text: "Questions about the course, how to reach a person, and this tour again.",
    },
  ],
};

/** The administrator's Dashboard. */
export const DASHBOARD_TOUR: RoleTour = {
  id: "dashboard",
  name: "The Dashboard",
  who: { staff: true },
  steps: [
    {
      target: 'section[aria-labelledby="figures-h"]',
      heading: "Key figures",
      text: "How many people are active, finishing courses and passing exams first time, and the time they spend learning. Press a tile to see more.",
    },
    {
      target: 'section[aria-labelledby="more-h"]',
      heading: "Courses, groups and recent activity",
      text: "Each course and group at a glance, who is on track, and what has changed lately.",
    },
    {
      target: PANEL,
      heading: "Actions",
      text: "What needs you now, such as help requests to answer and people falling behind. On a new site, the jobs that get it ready are listed here.",
    },
    {
      target: "#menu",
      heading: "The menu",
      text: "Every part of the site you look after, as your rights allow.",
    },
  ],
};

/** People. */
export const PEOPLE_TOUR: RoleTour = {
  id: "people",
  name: "People and groups",
  who: { anyOf: ["people.manage"] },
  steps: [
    {
      target: MAIN_BUTTONS,
      heading: "Add people",
      text: "Add one person, or many at once from a spreadsheet. Each row is checked before anything is saved.",
    },
    {
      target: 'form[aria-label="Find people"]',
      heading: "Find people",
      text: "Search by name or email. Filters narrows the list by user type, group or a field of their profile.",
    },
    {
      target: LIST,
      heading: "Everyone on the site",
      text: "Press a person to see their details and courses beside the list. Tick several to act on them together.",
    },
    {
      target: menuLink("/admin/groups"),
      heading: "Groups",
      text: "Teams or member organisations. Each group has managers who look after its people only.",
    },
  ],
};

/** A course's learners: where people are enrolled. */
export const ENROL_TOUR: RoleTour = {
  id: "enrol",
  name: "Enrolling people",
  who: { anyOf: ["courses.manage", "people.manage"] },
  steps: [
    {
      target: MAIN_BUTTONS,
      heading: "Enrol people",
      text: "Enrol people by email, or whole groups, with a due date if you want one. A group's later members are enrolled when they next open their learning.",
    },
    {
      target: 'ul[aria-label="Groups enrolled"]',
      heading: "Groups enrolled",
      text: "The groups enrolled on this course.",
    },
    {
      target: '[aria-label="Find learners"]',
      heading: "Find learners",
      text: "Search the course's learners. The counts above the list show how many are at each stage; press one to show only those.",
    },
    {
      target: LIST,
      heading: "The learners",
      text: "Each learner's status and progress. Press a learner to see their due date and how they were enrolled, and to change either.",
    },
  ],
};

/** Reports. */
export const REPORTS_TOUR: RoleTour = {
  id: "reports",
  name: "Reports",
  who: { anyOf: ["reports.view"] },
  steps: [
    {
      target: 'nav[aria-label="Reports"]',
      heading: "Choose a report",
      text: "Enrolments, progress, completions and scores, and exam results by topic.",
    },
    {
      target: '[aria-label="Choose what the report shows"]',
      heading: "What it shows",
      text: "Narrow the report by course, group and dates.",
    },
    {
      target: MAIN_BUTTONS,
      heading: "Download it",
      text: "Download the report as it is shown, to open elsewhere or keep.",
    },
  ],
};

/** Settings. */
export const SETTINGS_TOUR: RoleTour = {
  id: "settings",
  name: "Settings",
  who: { anyOf: ["settings.manage"] },
  steps: [
    {
      target: ".st-col",
      heading: "Sections",
      text: "Each part of the site's settings. Press one to open it.",
    },
    {
      target: '[data-settings="page"] form, [data-settings] form',
      heading: "Change a setting",
      text: "Change what you need, then press Review and save to check the changes before they are saved. Every change is recorded.",
    },
    {
      target: PANEL,
      heading: "Changes",
      text: "The latest changes to the settings, with who made them. A change can be undone from here.",
    },
  ],
};

/** A group manager's own group. */
export const TEAM_TOUR: RoleTour = {
  id: "team",
  name: "Your group",
  who: { groupManager: true },
  steps: [
    {
      target: MAIN_BUTTONS,
      heading: "Add people",
      text: "Add person adds one; Add several people adds many at once from a spreadsheet. The people you add join your group as learners.",
    },
    {
      target: '[aria-label="Find people"]',
      heading: "Find people",
      text: "Search your group's people by name or email. Enrol on a course enrols the people you tick, or everyone in the group.",
    },
    {
      target: "[data-group-people]",
      heading: "Your people",
      text: "Everyone in your group, with how far each has got. Tick people to act on several at once.",
    },
    {
      target: PANEL,
      heading: "The person chosen",
      text: "Press a person to see their courses and anything late here.",
    },
  ],
};

/** Every tour, in the order Help lists them. */
export const ROLE_TOURS: readonly RoleTour[] = [
  HOME_TOUR,
  COURSE_TOUR,
  DASHBOARD_TOUR,
  PEOPLE_TOUR,
  ENROL_TOUR,
  REPORTS_TOUR,
  SETTINGS_TOUR,
  TEAM_TOUR,
  DESIGN_TOUR,
  PAGE_TOUR,
  REVIEW_TOUR,
];

/** The screens of the page frame that have a tour, by their address. The builder and review screens run their own. */
const SCREENS: readonly [RegExp, RoleTour][] = [
  [/^\/home\/?$/, HOME_TOUR],
  [/^\/learn\/[^/]+\/?$/, COURSE_TOUR],
  [/^\/admin\/?$/, DASHBOARD_TOUR],
  [/^\/admin\/people\/?$/, PEOPLE_TOUR],
  [/^\/admin\/courses\/[^/]+\/learners\/?$/, ENROL_TOUR],
  [/^\/admin\/reports\/?$/, REPORTS_TOUR],
  [/^\/admin\/settings\/?$/, SETTINGS_TOUR],
  [/^\/manage\/[^/]+\/?$/, TEAM_TOUR],
];

/** The tour of the screen at this address, if it has one. */
export function tourForScreen(pathname: string): RoleTour | null {
  return SCREENS.find(([re]) => re.test(pathname))?.[1] ?? null;
}
