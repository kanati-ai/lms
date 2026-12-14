import type { GuideInput } from "~/config/guides";

/**
 * Guides for group leads and expert reviewers (docs/features/training-and-guides.md, section 1), and the course
 * authors' guides to answering reviews and the second sign-in check. The how-tos run in this order on the sample
 * academy: the group lead's, then the reviewer's, then the author's answers to the reviewer's comments.
 */
export const staffGuides: GuideInput[] = [
  {
    id: "LED-PEO-HT-01",
    title: "Add a person to your group",
    reader: "lead",
    area: "people",
    kind: "howto",
    summary: "Give someone new an account in your group, so they can sign in and be enrolled on courses.",
    as: "lead",
    steps: [
      {
        say: "Select **People** under Your group in the menu, then **Add person**. To add many people at once from a spreadsheet, select **Add several people** instead.",
        do: [{ go: "/manage" }, { click: { role: "button", name: "Add person" } }],
        see: { role: "dialog", name: "Add a person to North West team" },
        shot: "Adding a person to your group",
      },
      {
        say: "Enter their **Name** and **Email address**, then select **Add to** and your group's name. They join your group as a learner. Someone who already has an account cannot be added here; ask an administrator to add them to your group.",
        within: { role: "dialog", name: "Add a person to North West team" },
        do: [
          { fill: { label: "Name", value: "Nadia Osei" } },
          { fill: { label: "Email address", value: "nadia.osei@northfield.example" } },
          { click: { role: "button", name: "Add to North West team" } },
        ],
        see: { text: "1 person added to North West team." },
      },
      {
        say: "To send them a way in, choose them in the list: the panel beside it shows them, with **Send the welcome email** and **Send a sign-in link**. The **Welcome email** column shows whether it has been sent.",
        do: [],
        see: { text: "Nadia Osei" },
        shot: "Your group's people, with the new person in the list",
      },
    ],
  },
  {
    id: "LED-PEO-HT-02",
    title: "Follow your group's progress",
    reader: "lead",
    area: "people",
    kind: "howto",
    summary:
      "See how your group is getting on with each course, then look at one person's courses, results and activity.",
    as: "lead",
    steps: [
      {
        say: "Select **Courses and progress** under Your group. Each course your group's people are on has a row: enrolled, not started, in progress, completed, overdue and completion, with the average exam score and pass rate. To narrow it, choose a **Course** or dates and select **Apply**.",
        do: [{ go: "/manage" }, { click: { role: "link", name: "Courses and progress" } }],
        see: { role: "heading", name: "Overview" },
        shot: "Courses and progress for your group",
      },
      {
        say: "To look at one person, select **People** under Your group, then their name. The panel beside the list shows their courses and what is overdue; select **Open full page** for everything. **Overview** shows their courses with progress and due dates, and their certificates.",
        do: [
          { go: "/manage" },
          { click: { role: "link", name: "Daniel Wright" } },
          { click: { role: "link", name: "Open full page for Daniel Wright" } },
        ],
        see: { role: "heading", name: "Daniel Wright" },
        shot: "A person's page, with their courses and certificates",
      },
      {
        say: "Select **Performance** to see their score in each exam topic beside your group's average. **Activity** shows their time learning and their sign-ins.",
        do: [{ click: { role: "link", name: "Performance" } }],
        see: { role: "heading", name: "Strengths and gaps across every exam" },
        shot: "A person's exam topics beside the group's average",
      },
    ],
  },
  {
    id: "LED-CRS-HT-01",
    title: "Enrol your group's people on a course",
    reader: "lead",
    area: "courses",
    kind: "howto",
    summary: "Put some or all of your group's people on a published course.",
    as: "lead",
    steps: [
      {
        say: "Select **People** under Your group and tick the people to enrol. Then select **Enrol on a course** above the list, or **Enrol them on a course** in the panel beside it.",
        do: [
          { go: "/manage" },
          { check: { label: "Select Grace Lewis" } },
          { click: { role: "button", name: "Enrol on a course" } },
        ],
        see: { role: "dialog", name: "Enrol people in North West team" },
        shot: "Enrolling the people ticked in the list",
      },
      {
        say: "Choose the **Course**. Leave **The people ticked in the list** chosen, or choose everyone in your group, then select **Enrol**. People are enrolled only on a course that is open to them, and the message names anyone it is not open to.",
        within: { role: "dialog", name: "Enrol people in North West team" },
        do: [
          { choose: { label: "Course", option: "First Aid Awareness" } },
          { click: { role: "button", name: "Enrol" } },
        ],
        see: { text: "1 person enrolled." },
      },
      {
        say: "To give someone a due date, open them from **People** and select **Open full page**. Open the menu beside the course, set **Due date for** the course and select **Save the due date**. You cannot enrol yourself or change your own courses from your group's pages; ask an administrator.",
        do: [
          { click: { role: "link", name: "Daniel Wright" } },
          { click: { role: "link", name: "Open full page" } },
        ],
        see: { role: "heading", name: "Daniel Wright" },
      },
    ],
  },
  {
    id: "LED-RPT-HT-01",
    title: "Run and export a report on your group",
    reader: "lead",
    area: "reports",
    kind: "howto",
    summary: "See who in your group has done what, filter it, and take it away as a spreadsheet.",
    as: "lead",
    steps: [
      {
        say: "Select **Reports** under Your group. Choose **Learners**, **Exam results** or **Results by topic** at the top. Every report covers your group's people only.",
        do: [{ go: "/manage" }, { click: { role: "link", name: "Reports" } }],
        see: { role: "heading", name: "Learners" },
        shot: "The Learners report on your group, with its filters",
      },
      {
        say: "Use the filters to narrow it down, for example **Status**, and select **Apply**.",
        do: [
          { choose: { label: "Status", option: "Overdue" } },
          { click: { role: "button", name: "Apply" } },
        ],
        see: { text: "Daniel Wright" },
      },
      {
        say: "Select **Export to spreadsheet** to download the report with every row the filters find. **Download for AI** saves the same report as a file to give an AI assistant.",
        do: [{ click: { role: "button", name: "Export to spreadsheet" } }],
        see: { text: "Spreadsheet made with" },
      },
    ],
  },
  {
    id: "LED-HLP-HT-01",
    title: "Answer your group's help requests",
    reader: "lead",
    area: "help",
    kind: "howto",
    summary:
      "Reply to someone in your group who asked for help, with the page they asked from shown beside it. This works once an administrator sets **Who answers** to **Each group's lead, with administrators as a fallback** in the Help settings.",
    as: "lead",
    steps: [
      {
        say: "Select **Help requests** under Your group in the menu. **New** lists the requests from your group's people still waiting for a reply; **Answered** and **Closed** hold the rest.",
        do: [{ go: "/home" }, { click: { role: "link", name: "Help requests" } }],
        see: { role: "heading", name: "Help requests" },
        shot: "Help requests from the group's people",
      },
      {
        say: "Open the request. The page it was asked from is shown with it.",
        do: [{ click: { role: "link", name: "Amira Hassan" } }],
        // The course's name, whichever of its pages the question was asked from.
        see: { text: "Manual Handling at Work:" },
      },
      {
        say: "Select **Open and answer**, write your reply and select **Send reply**. They get it by email and in their notifications. When it is sorted, select **Close this request**. Requests from someone in a group with no lead or manager go to administrators, who can see and answer every request.",
        do: [
          { click: { role: "link", name: "Open and answer" } },
          {
            fill: {
              label: "Your reply",
              value: "There is a transcript under the video: try that while we look at it.",
            },
          },
          { click: { role: "button", name: "Send reply" } },
        ],
        see: { text: "Reply sent" },
      },
    ],
  },
  {
    id: "LED-EXM-EX-01",
    title: "Reading the Exam integrity report",
    reader: "lead",
    area: "exams",
    kind: "explainer",
    summary:
      "The Exam integrity report lists your group's exam attempts that the answer-pattern checks flagged for a person to look at.",
    paragraphs: [
      "Select **Reports** under Your group, then **Exam integrity**. **Flagged attempts** lists your group's people only, newest first. A flag is a reason to look, never a finding: it does not change a result, is not shown to the candidate on the site (a free retake is offered without saying why) and is not sent to another system.",
      "Each row gives the person and attempt number, the exam, the score, **Why it was flagged** and a **Status**. Select **Record and answers** to see the attempt's questions and answers and, if the exam keeps a record of each attempt, what happened during it.",
      "The reasons come from the checks the exam has switched on. Shared wrong answers: on the questions both were given, at least 4 of this person's wrong answers, and at least three quarters of them, are the same as another candidate's; both attempts are flagged, each naming the other. A score jump: the score rose by more than the exam's chosen number of points since the person's previous attempt. Fast correct answers: at least 3 right answers in under the exam's chosen number of seconds each. Leaving the exam page more than the exam's chosen number of times. The last two need the exam's record of each attempt.",
      "Administrators review each flag. **To review** means nobody has yet; **No action** means it was looked at and left; **Free retake offered** means the person was given an extra attempt on a different paper, and their result stands unless they choose to take it. You see the status but do not review.",
      "**Questions shown most often** covers every exam on the site, with how often each question was answered right. A question shown very often, or almost always answered right, is worth replacing: tell whoever builds the course.",
    ],
  },
  {
    id: "REV-REV-HT-01",
    title: "Check a draft and leave comments",
    reader: "reviewer",
    area: "reviews",
    kind: "howto",
    summary:
      "Go through a draft course you have been asked to review and pin comments to the parts that need work.",
    as: "reviewer",
    steps: [
      {
        say: "Select **Reviews** in the menu. **Waiting for me**, with the number in brackets, lists the courses you have been asked to review, with the date each is due.",
        do: [{ go: "/admin/reviews" }],
        see: { role: "link", name: "Leading Safe Teams" },
        shot: "The courses waiting for your review",
      },
      {
        say: "Select the course: the round, who sent it and each reviewer's decision show beside the list. Select **Open the review**. It opens on the **Overview**: who sent the round and their note, the date to review by, the course's details and what it was built from. The list on the left has every page of the course, then **Your decision**; a number beside a page is its open comments.",
        do: [
          { click: { role: "link", name: "Leading Safe Teams" } },
          { click: { role: "link", name: "Open the review" } },
        ],
        see: { role: "heading", name: "Leading Safe Teams" },
        shot: "A draft course under review: its Overview, with the list of pages and the comments",
      },
      {
        say: "Select **Start reviewing** to see each page as learners will, and **Checked, next** to tick the page off and go on. Select the comment button beside the part you want to comment on. To quote some words, select them on the page first; to propose new words, use the pencil button beside it instead. Write your comment, choose a label if one fits, and say whether it is **Must fix** or a **Suggestion**. Type @ to mention someone who can see the draft, and attach files, pictures or links if they help, or record a spoken comment and write what you said. Select **Add comment**. It appears under **Comments** on the right, with a number that is also pinned beside the place.",
        do: [
          { click: { role: "link", name: "Start reviewing" } },
          { click: { role: "button", name: "Comment on this heading" } },
          { fill: { label: "Your comment", value: "Could the heading say who this applies to?" } },
          { click: { role: "button", name: "Add comment" } },
        ],
        see: { text: "Could the heading say who this applies to?" },
        shot: "A new comment pinned to the course's content",
      },
    ],
  },
  {
    id: "REV-REV-HT-02",
    title: "Approve a draft or ask for changes",
    reader: "reviewer",
    area: "reviews",
    kind: "howto",
    summary: "Give your decision on a review round once you have been through the draft.",
    as: "reviewer",
    steps: [
      {
        say: "When you have been through the course, select **Your decision**, the last step in the list of pages. It lists what you raised and has a box for a note.",
        do: [
          { go: "/admin/courses/{course:Leading Safe Teams}/review" },
          { click: { role: "link", name: "Your decision" } },
        ],
        see: { text: "A note with your decision (optional)" },
        shot: "Your decision, with what you raised and a note",
      },
      {
        say: "Add a short note if you like, then select **Ask for changes** or **Approve**. Nothing is decided yet: the next step says what will happen and shows your note, with **Go back** if you want to change either. Select **Confirm: ask for changes** (or **Confirm approval**) to decide. Once every reviewer has decided, the course is approved if all approved, or goes back to draft for the author if anyone asked for changes.",
        do: [
          {
            fill: {
              label: "A note with your decision (optional)",
              value: "Scenario 2 needs a clearer outcome, as commented.",
            },
          },
          { click: { role: "button", name: "Ask for changes" } },
          { click: { role: "button", name: "Confirm: ask for changes" } },
        ],
        see: { text: "You asked for changes" },
      },
    ],
  },
  {
    id: "AUT-REV-HT-01",
    title: "Answer review comments",
    reader: "author",
    area: "reviews",
    kind: "howto",
    summary:
      "Reply to the reviewers' comments on your course, mark them resolved and read the round's report.",
    as: "admin",
    steps: [
      {
        say: "Open the course in the course builder, go to the **Review** stage and select **Read and answer comments** (or open the review from **Reviews** in the menu). The list on the left shows how many comments are open on each page; under **Comments** on the right, **Mine** lists your own comments and **Everyone's**, with the number in brackets, lists every reviewer's.",
        do: [
          { go: "/admin/courses/{course:Leading Safe Teams}?stage=review" },
          { click: { role: "link", name: "Read and answer comments" } },
        ],
        see: { role: "heading", name: "Leading Safe Teams" },
        shot: "The review, with the list of pages and the comments beside the course",
      },
      {
        say: "Open a page with comments and select **Everyone's**. Write your answer in the **Reply** box under a comment and select **Reply**. The reviewer sees it with their comment.",
        do: [
          { click: { role: "link", name: "Start reviewing" } },
          { click: { role: "button", name: "Everyone's" } },
          { fill: { label: "Reply to Dr Helen Marsh", value: "Added this year's figure to the draft." } },
          { click: { role: "button", name: "Reply" } },
        ],
        see: { text: "Added this year's figure to the draft." },
      },
      {
        say: "When a comment is dealt with, select **Resolve**. It stays on the page, marked resolved, and you can select **Reopen** if it needs more work. A comment marked **Must fix** has its number filled in. Where a reviewer suggested new words, the card shows the words now and the words suggested; once the course is back in draft, **Accept** puts the new words in the page for you and resolves the comment, and Change history can undo it.",
        do: [{ click: { role: "button", name: "Resolve" } }],
        see: { text: "Round 1 · Suggestion · resolved" },
      },
      {
        say: "On the **Overview**, select **Round 1 report** for every comment in the round, grouped by where it was left, with the replies and whether each is open or resolved. It prints cleanly, and **Download the structured file (for AI)** gives the same comments to an AI assistant.",
        do: [
          { go: "/admin/courses/{course:Leading Safe Teams}/review" },
          { click: { role: "link", name: "Round 1 report" } },
        ],
        see: { role: "heading", name: "Leading Safe Teams: review round 1" },
        shot: "The round's report, with every comment and reply",
      },
    ],
  },
  {
    id: "AUT-SEC-QA-01",
    title: "How do I set up the authenticator app, and use a backup code?",
    reader: "author",
    area: "security",
    kind: "answer",
    summary:
      "If your user type needs a second sign-in check, **Set up multi-factor authentication** appears the first time you sign in after it is switched on. In an authenticator app on your phone, add an account and scan the QR code (or type the key shown), enter the 6-digit code under **Code** and select **Check the code**. Keep the backup codes shown next somewhere safe: they are not shown again. At each later sign-in, enter the app's code and select **Sign in**. Lost your phone? Enter a backup code instead; each works once. Five wrong codes end the sign-in.",
  },
  {
    id: "REP-RPT-EX-01",
    title: "What you can see as a reporter",
    reader: "reporter",
    area: "reports",
    kind: "explainer",
    summary:
      "A user type that may see reports, and not change the site, opens the dashboard and Reports. It sees every learner's progress and results; it changes nothing.",
    paragraphs: [
      "**Reports** in the menu has four reports, each a tab at the top: **Overview** (each course's figures), **Learners** (one row for each person on each course), **Exam results** (one row for each handed-in attempt) and **Results by topic** (one exam's average score in each topic, for everyone and for each group). Point at a column's name to see what it means.",
      "Each report has filters, such as **Course**, **Group**, **From** and **To**, applied with **Apply**. **Export to spreadsheet** takes away every row the filters find, and **Download for AI** saves the same report as a file to give an AI assistant.",
      "**Exam integrity**, the last tab, lists exam attempts the answer-pattern checks flagged for a person to look at, with the reasons. Opening an attempt's record and answers, and deciding what happens about a flag, need a user type that manages people.",
      "The dashboard shows the figures, groups and courses that come from reports: the key figures, the groups furthest behind, the courses with most learners and the weakest exam topics, each opening for more.",
    ],
  },
  {
    id: "REP-RPT-HT-01",
    title: "Run and export a report",
    reader: "reporter",
    area: "reports",
    kind: "howto",
    summary: "See who has done what, filter it, and take it away as a spreadsheet.",
    as: "admin",
    steps: [
      {
        say: "Select **Reports** in the menu and choose a report, for example **Learners**. Use the filters to narrow it down and select **Apply**.",
        do: [{ go: "/admin/reports?report=learners" }],
        see: { role: "button", name: "Export to spreadsheet" },
      },
      {
        say: "Select **Export to spreadsheet**, then download the file. **Download for AI** saves the same report as a file to give an AI assistant.",
        do: [{ click: { role: "button", name: "Export to spreadsheet" } }],
        see: { text: "Spreadsheet made with" },
      },
    ],
  },
];
