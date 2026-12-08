/**
 * Guided tours for the people who review and design courses (docs/features/course-builder.md, section 40;
 * decision 0095): a short walk round one screen, a pop-up at a time beside the real thing it describes, saying
 * where to press and what happens. Each step finds its thing by `target` (CSS selectors, the first showing is used);
 * a step whose thing is not on the screen just now is left out. Started by the person, from Help on the screen.
 */
export type RoleTourStep = { target: string; heading: string; text: string };
export type RoleTour = { id: string; name: string; steps: RoleTourStep[] };

/** The reviewer's screen, from the Overview. */
export const REVIEW_TOUR: RoleTour = {
  id: "review",
  name: "Reviewing a course",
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
