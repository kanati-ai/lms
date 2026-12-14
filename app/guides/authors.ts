import type { GuideInput } from "~/config/guides";

/**
 * Guides for course authors (docs/features/training-and-guides.md, section 1). The how-tos run in this order on the
 * sample academy, as the sample administrator, who can do an author's work: they build one course of their own,
 * "Handling Customer Data", from the brief to publishing, with its own question bank, so no sample course another guide
 * relies on is changed.
 */
export const authorGuides: GuideInput[] = [
  {
    id: "AUT-CRS-EX-01",
    title: "How a course is put together",
    reader: "author",
    area: "courses",
    kind: "explainer",
    summary:
      "A course is a set of modules, each holding items in order. What you edit is a draft; publishing keeps it as a numbered version that learners take.",
    paragraphs: [
      "A course is made of modules. Each module holds items in the order learners meet them. An item is one of six kinds: a **Page**, a **Video**, a **Document** (a PDF), a **Course package** (SCORM, cmi5 or xAPI), a **Knowledge check** or an **Exam**. A course can be a single package, your own pages with a test, or any mix of the two.",
      "A page is built from blocks: text, headings, pictures, callouts, steps, worked examples and quick questions. A quick question and a knowledge check are practice and never count. An exam counts towards finishing the course.",
      "Questions are kept in question banks, outside any one course, so several courses can use them. A knowledge check uses questions you choose, or draws them from a bank and topic. An exam has a plan: how many ready questions to draw from each bank and topic, drawn afresh for each attempt.",
      "The course's rules say how people move through it (**Order**) and when it is complete and whether it has a certificate (**Complete when** and **Certificate**), all under **Settings** on the left of the **Design** screen, and when it is due (on **Publish**).",
      "What you edit is always the draft, saved as you work; **Undo** and **Redo** are first in the toolbar under the top bar, on every stage. Publishing keeps the draft exactly as it is as a numbered version. Later edits make a new draft, which is reviewed again before it is published as the next version.",
      "Each enrolment records the version the person is taking. Under **When a new version is published** you choose whether people keep the version they started or move to the new one between modules. Earlier versions are listed under **Published versions** on Publish, and **Restore** makes one the draft again.",
      "Past results stay as they were. Each exam attempt keeps the exact questions and answers it was given. Editing a question someone has already answered makes a new version of it, and the people who answered the earlier one keep the version they saw.",
    ],
  },
  {
    id: "AUT-CRS-HT-01",
    title: "Start a new course",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Open the course builder on a new course and give it a title. Every course is designed on one **Design** screen, then goes to **Review** and **Publish**.",
    as: "admin",
    steps: [
      {
        say: "Select **Courses** in the menu, then **New course**.",
        do: [{ go: "/admin/courses" }, { click: { role: "link", name: "New course" } }],
        see: { role: "heading", name: "How would you like to begin?" },
        shot: "The ways to begin a course, with Design, Review and Publish below them",
      },
      {
        say: "Under **Start from scratch**, choose **Blank course** (or a ready-made shape, or one of your templates) and select **Start from scratch**. The other ways in are **Import a course**, **Build with Claude** and **Copy one of yours**.",
        do: [
          { choose: { label: "Start from", option: "Blank course" } },
          { click: { role: "button", name: "Start from scratch" } },
        ],
        see: { role: "dialog", name: "How do you want to build this course?" },
      },
      {
        say: "A new course asks once how you want to build it: by yourself, with a coach, or with Claude. **Build it myself** is chosen to start with; select **Start building**. Beside each item, its tabs switch between its settings, the **Coach** and **Claude** at any time. To build it in your own Claude straight away, choose **Build it with Claude** and select **Start in Claude**: a new Claude chat opens with the build typed in, and you press send there. If you have not added this site to your Claude yet, the line above the buttons says how, with **Add to Claude**; come back and select **Start in Claude** once it is added.",
        do: [{ click: { role: "button", name: "Start building" } }],
        see: { role: "heading", name: "The course" },
      },
      {
        say: "The builder opens on **Design**, with **Edit course home** open. Type the course's **Title**. Everything you do is saved as you go.",
        do: [{ fill: { label: "Title", value: "Handling Customer Data" } }],
        see: { text: "All changes saved" },
        shot: "A new course open on Design, with Edit course home",
      },
    ],
  },
  {
    id: "AUT-CRS-HT-02",
    title: "Write the brief",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Describe who the course is for and what learners will be able to do afterwards. The outline, the pages and the questions are all checked against these outcomes.",
    as: "admin",
    steps: [
      {
        say: "Open the course and, on the course home line at the top of **Design**, select **Edit course home**. The fields follow the learner's course home from the top: **Cover and icon**, **The course**, **Learning outcomes**, then **Good to know**. Under **The course**, write the one-line **Summary** shown on the catalogue card. Under **Good to know**, fill in the **Audience**. After them come **Goal at work** (the change wanted at work, what people must do on the job, and whether a course is the answer) and **Not shown to learners**. The preview beside the fields shows the course home as learners will see it, as you type.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=brief" },
          {
            fill: {
              label: "Summary",
              value: "Keep customers' details safe, and know what to do if it goes wrong.",
            },
          },
          { fill: { label: "Audience", value: "Anyone who handles customers' details" } },
        ],
        see: { text: "All changes saved" },
        shot: "Edit course home, with the course home as learners will see it beside it",
      },
      {
        say: "Under **Learning outcomes**, select **Add an outcome** and write something people will do that someone could see, starting with a doing word. Words such as understand or know get advice under the outcome. Add each outcome the same way. **Good to know** holds the level and CPD hours, and **Not shown to learners** the target length. The **Course size** (Quick, Standard or In depth; until you choose, the size the course's length suggests is chosen for you) is under **Settings** on the left of **Design**.",
        do: [
          { click: { role: "button", name: "Add an outcome" } },
          { fill: { label: "Outcome 1", value: "Check who is asking before sharing details" } },
        ],
        see: { text: "All changes saved" },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-03",
    title: "Plan the modules",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary: "Set out the course's modules and what sits in each, before writing any of it.",
    as: "admin",
    steps: [
      {
        say: "Go to **Design**. The modules are cards under the bar of things to add. Select a module's card, then choose what to add from the bar: under **Content** a **Page**, **Video**, **Document**, **Worked example**, **Slides**, **Audio** or **Course package**; under **Activities** a **Knowledge check**, **Exam**, **Scenario**, **Evidence task**, **Live session** or **Feedback form**; or drag it into a module. On a smaller screen the least used are under **More**. **Upload files** makes each file an item in the selected module.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Page" } },
        ],
        see: { role: "button", name: "New page" },
      },
      {
        say: "Select the new page on its card. It opens in a pop-up over **Design**: give it a **Title**, and beside it say when it is finished and which outcomes it **Covers**. **Done** closes it. The **Required** pill on its card says whether it counts towards finishing: select it to change that.",
        do: [
          { click: { role: "button", name: "New page" } },
          { fill: { label: "Title", value: "Before you share" } },
        ],
        see: { text: "All changes saved" },
        shot: "The modules as cards, with the bar of things to add above them",
      },
      {
        say: "Back on **Design**, select **Settings for Module 1** on the module's card (or **Module settings** in its menu) to give it a title of its own in **Module title** (without one it is called by its number, such as Module 2), an introduction and when it opens. **Add a module** adds another. **Remove this module**, in its menu, asks first when the module holds anything, and **Undo** brings it back. Drag a module by its top, or an item, to put it somewhere else, or use its menu.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Settings for Module 1" } },
          { fill: { label: "Module title (optional)", value: "Sharing details safely" } },
        ],
        see: { text: "All changes saved" },
        shot: "A module's settings, in a pop-up over the Design screen",
      },
    ],
  },
  {
    id: "AUT-CRS-HT-04",
    title: "Write a page",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary: "Fill in a page, shown as the learner will see it.",
    as: "admin",
    steps: [
      {
        say: "On **Design**, select the page on its module's card. It opens in a pop-up over **Design**, with its toolbar across the top and its settings beside it. **Full screen** gives it the whole window; **Previous item** and **Next item** go through the course without closing it.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Before you share" } },
        ],
        see: { role: "heading", name: "Before you share" },
      },
      {
        say: "Write the page's **Key point** in a sentence or two, then type in the text block. From **Insert** in the toolbar, add a **Picture**, **Video**, **Callout**, **Table** or **Quick question** after the block selected, with **Text**, **Heading**, **Document**, **Steps** and **Worked example** under its **More**, or type / in a text block. In **Format**, **Style** makes the line the cursor is on body text, a heading, a subheading or a callout, leaving the lines around it as they are; **Link** asks for the address the chosen words lead to, starting https://, and on words already in a link changes it or takes it off; choose words to make them bold, italic or underlined, give them one of the site's colours or highlight them, and line them up left, centre or right. **View as** shows the page as on a **Computer**, **Tablet** or **Phone**. The list down the pop-up's left opens the module's other items.",
        do: [
          {
            fill: { label: "Key point", value: "Check who is asking every time, before you share anything." },
          },
          {
            fill: {
              label: "Text",
              value:
                "Ask the caller to give their details from the record, rather than confirming what you read out. If anything does not match, share nothing: note it and tell your supervisor.",
            },
          },
        ],
        see: { text: "All changes saved" },
        shot: "A page being written, shown at the width a learner sees",
      },
    ],
  },
  {
    id: "AUT-CRS-HT-05",
    title: "Make a question bank",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "A question bank holds questions that knowledge checks and exams in any course can use. Make one for each subject.",
    as: "admin",
    steps: [
      {
        say: "On **Courses**, select **Question banks**, then **New question bank**. Type its **Name** and select **Create bank**.",
        do: [
          { go: "/admin/courses/banks" },
          { click: { role: "button", name: "New question bank" } },
          { fill: { label: "Name", value: "Customer data questions" } },
          { click: { role: "button", name: "Create bank" } },
        ],
        see: { role: "heading", name: "Customer data questions" },
        shot: "A new question bank, ready for its first questions",
      },
      {
        say: "Under **About this bank**, add a **Description (optional)** and select **Save**.",
        do: [
          {
            fill: {
              label: "Description (optional)",
              value: "Sharing, storing and deleting customers' records.",
            },
          },
          { click: { role: "button", name: "Save" } },
        ],
        see: { text: "Saved." },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-06",
    title: "Write a question",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary: "Add a question to a bank, with a topic, so checks and exams can draw it.",
    as: "admin",
    steps: [
      {
        say: "On **Question banks**, choose the bank and select **Open**. Select **Add a question** and choose the kind, for example **True or false**.",
        do: [
          { go: "/admin/courses/banks" },
          { click: { role: "link", name: "Customer data questions" } },
          { click: { role: "link", name: "Open Customer data questions" } },
          { click: { role: "button", name: "Add a question" } },
          { click: { role: "link", name: "True or false A statement that is true or false" } },
        ],
        see: { role: "heading", name: "New question: True or false" },
      },
      {
        say: "Write the **Question** and its answer, and give it a **Topic**. Set **Status** to **Ready to use** when it is finished; a draft is not used yet. The preview beside it shows it as a learner sees it on a phone.",
        do: [
          {
            fill: {
              label: "Question",
              value: "You can send a customer's details to your personal email to work on them at home.",
            },
          },
          { check: { label: "False" } },
          { fill: { label: "Topic", value: "Sharing" } },
          { choose: { label: "Status", option: "ready" } },
        ],
        see: { role: "button", name: "Save question" },
        shot: "A true or false question, with its preview on a phone",
      },
      {
        say: "Select **Save question**. If learners have already answered it, saving a change makes a new version, and they keep the version they saw.",
        do: [{ click: { role: "button", name: "Save question" } }],
        see: { text: "Saved." },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-07",
    title: "Import questions from a spreadsheet",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Add many questions of one kind at once from an Excel or CSV file. Every row is checked first, and nothing is added until every row is right.",
    as: "admin",
    steps: [
      {
        say: "On **Question banks**, choose the bank and select **Open**, then **Import from a spreadsheet**. Choose the kind of question the file holds. Each kind has its own Excel template to download, with an example row.",
        do: [
          { go: "/admin/courses/banks" },
          { click: { role: "link", name: "Customer data questions" } },
          { click: { role: "link", name: "Open Customer data questions" } },
          { click: { role: "link", name: "Import from a spreadsheet" } },
        ],
        see: { role: "heading", name: "1. Choose the kind of question" },
      },
      {
        say: "Under **2. Choose the filled-in file**, choose your file. Each row is checked straight away, and any row with a problem says what to fix.",
        do: [
          {
            upload: {
              label: "Excel or CSV file of single choice questions",
              file: "customer-data-questions.csv",
            },
          },
        ],
        see: { text: "All 3 rows are ready to add." },
        shot: "Every row checked before anything is added",
      },
      {
        say: "Select **Add 3 questions** (the number is however many rows you have). The import is one entry in the change history, and **Undo the whole import** takes it back.",
        do: [{ click: { role: "button", name: "Add 3 questions" } }],
        see: { text: "Imported 3 single choice questions" },
      },
    ],
  },
  {
    id: "AUT-EXM-HT-01",
    title: "Set up an exam",
    reader: "author",
    area: "exams",
    kind: "howto",
    summary:
      "Add an exam to a course and set which questions it draws, its pass mark, the attempts allowed and its time limit.",
    as: "admin",
    steps: [
      {
        say: "On **Design**, select the module the exam goes in (usually the last) and choose **Exam** in the bar above the modules (under **More** if the window is narrow). Then select the new exam on its card to set it up.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Exam" } },
          { click: { role: "button", name: "New exam" } },
        ],
        see: { role: "heading", name: "New exam" },
      },
      {
        say: "Select **Add a plan row**, choose the **Bank** and, if you want, a **Topic**, and enter **How many** questions to use. Each attempt gets a new random selection. Add a row for each topic you want covered.",
        do: [
          { click: { role: "button", name: "Add a plan row" } },
          { choose: { label: "Bank", option: "Customer data questions" } },
          { fill: { label: "How many", value: "4" } },
        ],
        see: { text: "4 selected from 4 Ready questions." },
        shot: "An exam's plan, drawing questions from a bank",
      },
      {
        say: "Set the **Pass mark (%)**, the **Attempts allowed** (empty for no limit) and the **Time limit (minutes)** (empty for none). You can also set a wait between attempts, whether learners can go back, and what they see afterwards. Under **Questions**, **Write a new question** writes one in the exam's pop-up, kept in its bank with the outcome it tests; **Edit** and **Another version** work on the questions already there.",
        do: [
          { fill: { label: "Pass mark (%)", value: "80" } },
          { fill: { label: "Attempts allowed", value: "2" } },
          { fill: { label: "Time limit (minutes)", value: "15" } },
        ],
        see: { text: "All changes saved" },
        shot: "The exam's pass mark, attempts and time limit",
      },
    ],
  },
  {
    id: "AUT-CRS-HT-08",
    title: "Choose how the course looks",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Give the course its own icon and colour scheme, and check the wording of its catalogue card. Until you choose, it has an automatic icon and the site's colours.",
    as: "admin",
    steps: [
      {
        say: "On **Design**, select **Edit course home**, then **Icon** or **Cover picture**: **Cover and icon** opens. Keep the **Automatic** icon, ask Claude to draw three, choose a **Picture** and a **Background colour** or your own colours, or select **Upload your own** for an SVG or PNG: square, at least 256 by 256, up to 1 MB. An SVG's shapes are drawn in white; a PNG is drawn as it is on the background colour. The checks beside it say if the icon breaks a rule. The **Cover** is made from the icon unless one was drawn for this course.",
        do: [{ go: "/admin/courses/{course:Handling Customer Data}?stage=look" }],
        see: { role: "heading", name: "Icon" },
        shot: "Choosing the course's icon",
      },
      {
        say: "Under **Preview**, check the catalogue card, and add a **Short name (optional)** to show under the icon on Learning. The **Summary** is changed in **Edit course home**.",
        do: [{ fill: { label: "Short name (optional)", value: "Customer data" } }],
        see: { text: "All changes saved" },
      },
      {
        say: "For the colours of the course's pages, select **Done**, then **Course look** on **Design**. Choose **Site colours**, a ready-made scheme, or **Your own** to give a **Main colour** and a **Heading colour**. **How learners see it** shows the course's first page in the scheme. Shades are adjusted so words stay readable in the light look and the dark look. To offer your own scheme in every course, give it a **Name** and select **Save for every course**. Under **Course logo**, upload a PNG or JPEG and give its **Alt text**: the logo is shown at the top of every page of the course, on the course home and on the certificate. Under **Background**, choose **Colour** or **Picture**, then **The whole course** or **Modules and pages I choose**.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Course look" } },
        ],
        see: { role: "heading", name: "Colour scheme" },
        shot: "Choosing the course's colour scheme",
      },
    ],
  },
  {
    id: "AUT-CRS-HT-09",
    title: "Choose who gets the course",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Set who can see the course, when it is due, how it is completed and whether it has a certificate, before it goes for review.",
    as: "admin",
    steps: [
      {
        say: "Go to the **Publish** stage. Under **Who gets it**, choose **Who can see it**: **Chosen groups**, **Everyone** or **People who meet a rule**. For groups, tick each one.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=publish" },
          { check: { label: "Yorkshire team" } },
        ],
        see: { text: "1 group can see it." },
        shot: "Who gets the course, with what publishing will do beside it",
      },
      {
        say: "Choose whether learners can enrol themselves or leave, and when the course is **Due**. When it is complete, the certificate and what happens to people part way through when a new version is published are under **Complete when**, **Certificate** and **New versions**, in **Settings** on the left of **Design**.",
        do: [
          { choose: { label: "Due", option: "days" } },
          { fill: { label: "Days after enrolment", value: "30" } },
        ],
        see: { text: "All changes saved" },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-10",
    title: "Check a course and send it for review",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "See what is left to put right, try the course as a learner, and send it to reviewers. A course is published only once its reviewers approve it.",
    as: "admin",
    steps: [
      {
        say: "Go to the **Review** stage. If anything is left to put right first, it says how many and **Go to Checks** takes you to them on the Design screen, each with **Fix**. To try it as a learner first, use **Preview as a learner** on the Design screen. Nothing you do there is recorded.",
        do: [{ go: "/admin/courses/{course:Handling Customer Data}?stage=review" }],
        see: { role: "heading", name: "Reviewers for this course" },
        shot: "The Review stage: the rounds, the rule and who reviews the course",
      },
      {
        say: "Under **Reviewers**, type a reviewer's name and choose **Add** beside them; each one chosen shows as a name tag, with a button to take them off. Add a **Brief for reviewers** if you like (what to check, and against what), set **Review by**, then select **Send to the reviewers**. They are emailed a link, and the course is locked for editing while it is in review.",
        do: [
          { fill: { label: "Add a reviewer", value: "Priya" } },
          { click: { role: "button", name: "Add Priya Shah priya.shah@northfield.example" } },
          {
            fill: {
              label: "Brief for reviewers (optional)",
              value: "Please check the guidance on sharing details.",
            },
          },
          { click: { role: "button", name: "Send to the reviewers" } },
        ],
        see: { text: "Sent for review (round 1)." },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-11",
    title: "Publish a course",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "When every reviewer has approved a course, publish it. Publishing keeps this version exactly as it is; later changes become a new draft.",
    as: "admin",
    steps: [
      {
        say: "Each reviewer opens the course's review from **Reviews**, goes to **Your decision** at the end of its list of pages and selects **Approve**, then **Confirm approval**, or **Ask for changes**. When every reviewer has approved, the course is approved. If anyone asks for changes, the course comes back to you as a draft once everyone has decided.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}/review" },
          { click: { role: "link", name: "Your decision" } },
          { click: { role: "button", name: "Approve" } },
          { click: { role: "button", name: "Confirm approval" } },
        ],
        see: { text: "Every reviewer approved: the course is approved and ready to publish." },
      },
      {
        say: "Go to the **Publish** stage and select **Publish version 1**. The people you chose can now see it. To enrol people, select **Learners and enrolment** under **Who gets it**.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=publish" },
          { click: { role: "button", name: "Publish version 1" } },
        ],
        see: { text: "Published as version 1." },
        shot: "A course just published as version 1",
      },
    ],
  },
  {
    id: "AUT-CRS-HT-12",
    title: "Add a SCORM package to a course",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Put a SCORM 1.2 or SCORM 2004 package from an authoring tool into a course, as one item alongside your own pages and test.",
    as: "admin",
    steps: [
      {
        say: "On **Design**, select the module it belongs in and choose **Course package** in the bar above the modules (under **More** if the window is narrow). You can also use **Upload files**, or drop the .zip on the module's card.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Course package" } },
        ],
        see: { role: "button", name: "New course package" },
      },
      {
        say: "Select the new course package on its card to open it, give it a **Title**, and choose the .zip your authoring tool exported under **Course package (.zip)**. It can be up to 500 MB unpacked, with no single file over 50 MB. It is checked as it is uploaded, and what was read from it is shown.",
        do: [
          { click: { role: "button", name: "New course package" } },
          { fill: { label: "Title", value: "Spotting phishing emails package" } },
          { upload: { label: "Course package (.zip)", file: "spotting-phishing-scorm.zip" } },
        ],
        see: { text: "Kind: SCORM 1.2" },
        shot: "A course package, with what was read from it",
      },
      {
        say: "Beside it, choose when it is **Done when**, a **Pass mark (%)** if it should differ from the package's own, the **Attempts allowed** and the **Score that counts**. Once it is uploaded, select **Try it as a learner** to go through it, and **View package checks (accessibility, safety)** for what the checks found.",
        do: [],
        see: { text: "Score that counts" },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-13",
    title: "Add a cmi5 or xAPI course",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Courses made as cmi5 (with a cmi5.xml) or xAPI (with a tincan.xml) are uploaded, played, tried and checked the same way as SCORM packages.",
    as: "admin",
    steps: [
      {
        say: "To start a new course from one or more packages, select **New course** and, under **Import a course**, choose the .zip files or drop them there. The builder opens on **Design** with each package as an item.",
        do: [{ go: "/admin/courses/new" }],
        see: { role: "region", name: "Import a course" },
        shot: "Importing cmi5, xAPI or SCORM packages as a new course",
      },
      {
        say: "To add one to a course you are building, select its module on **Design** and choose **Course package** in the bar above the modules (under **More** if the window is narrow), then select the new course package on its card, give it a **Title** and choose the .zip under **Course package (.zip)**. Once uploaded, it shows whether it was read as cmi5 or xAPI. A cmi5 course hosted on another website, or one that asks for its own window, opens in its own window for learners.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Course package" } },
          { click: { role: "button", name: "New course package" } },
          { fill: { label: "Title", value: "Safe lifting package" } },
          { upload: { label: "Course package (.zip)", file: "safe-lifting-cmi5.zip" } },
        ],
        see: { text: "Kind: cmi5" },
        shot: "A cmi5 course added to a course",
      },
    ],
  },
  {
    id: "AUT-CRS-EX-02",
    title: "What the package checks look for",
    reader: "author",
    area: "courses",
    kind: "explainer",
    summary:
      "Every SCORM, cmi5 or xAPI package uploaded to a course is checked for accessibility and safety, whatever tool made it, and can be test-run to see what it reports to the site.",
    paragraphs: [
      "The checks run as the package is uploaded; a failure does not stop the upload. Open the results from the package on **Content** with **View package checks (accessibility, safety)**, or from **Review** with **See the checks on this course's packages**. Each finding says what is wrong, which file it is in, why we check it and how to fix it, with a link to its rule on **Package check rules**.",
      "For accessibility, the checks look for a description on every picture (or a mark that it is decorative), captions on every video, each page saying what language it is in, headings that do not skip a level, everything clickable being reachable by keyboard without the page changing the keyboard order, nothing that flashes or blinks, and text that can be enlarged to at least twice its size.",
      "For safety, they look for scripts or other files loaded from outside websites, links that are not secure, and code hidden inside SVG pictures.",
      "Fix a finding in the tool that made the package, export it again and upload it on the same item. Choose **Learners keep their progress (for corrections to the same course)** or **Learners start again (their earlier attempts are kept on record)**.",
      "The checks cannot see flashing inside videos or animations, or keyboard use inside a package's own scripts. Where the site is set up for it, **Start a test run** on the Package checks page plays the package and shows what it reports as it goes: progress, bookmark, completion, pass or fail, score, and any values the site refused. **Record this test run** keeps it with the package; a run that reported nothing, or had values refused, adds a finding.",
      "By default, a package that fails its checks holds the course back from review and publishing until it passes. An administrator can switch this off on **Package check rules**, or record on the Package checks page why an exception is accepted for one package.",
    ],
  },
  {
    id: "AUT-AIS-HT-01",
    title: "Connect your own Claude app",
    reader: "author",
    area: "ai",
    kind: "howto",
    summary:
      "Connect the Claude app you already use, signed in as yourself, so it can help build courses and prepare changes for you to check. It sees and does only what you can.",
    as: "admin",
    steps: [
      {
        say: "Select **Integrations** under Settings, then **Set up** or **Manage** on **Your own Claude app**. If the page says Claude connections are switched off, an administrator switches on **Claude connections for this site** here, then selects **Review and save** and **Save 1 change**.",
        do: [
          { go: "/admin/claude" },
          { check: { label: "Claude connections for this site" } },
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Claude connections are on." },
      },
      {
        say: "Select **Add to Claude**. Claude opens in a new tab with this site filled in: press **Add**, then sign in with your email when asked (and your authenticator code, if you use one) and approve the connection. Back on **Connect Claude**, **Waiting for your Claude app to connect** turns to **Connected** by itself.",
        do: [],
        see: { text: "Waiting for your Claude app to connect" },
        shot: "Connect Claude with Add to Claude",
      },
      {
        say: "Using the Claude desktop app, or the link does not open? Select **Or add it by hand**. In Claude, open **Customize**, then **Connectors**, press **+ Add**, then **Add custom connector**, give it a name and paste the address (select **Copy** beside it), then sign in and approve.",
        do: [],
        see: { text: "Or add it by hand" },
      },
      {
        say: "Back on this page, your connection is listed with when it was last used. **Disconnect** ends it. **What Claude can do** says what it may look up and prepare; it never publishes a course or deletes anything.",
        do: [],
        see: { role: "heading", name: "What Claude can do" },
      },
    ],
  },
  {
    id: "AUT-AIS-HT-02",
    title: "Send work to Claude and check its drafts",
    reader: "author",
    area: "ai",
    kind: "howto",
    summary:
      "Collect what you want Claude to do as you build, send it to your own Claude in one go, and keep or discard each draft it sends back. Nothing in the course changes until you keep a draft.",
    as: "admin",
    steps: [
      {
        say: "On **Design**, open the **Claude** tab in the panel on the right. It works in four steps: **For Claude** (what you have collected), **Send to Claude**, **With Claude** (what is out with Claude) and **Back from Claude** (drafts to keep or discard). **How Kanati works with Claude**, at the top, shows the steps as a picture. Beside an item in its pop-up, its **Claude** tab shows the same steps for that item alone; **Review** and **Publish** show only their own.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=design" },
          { click: { role: "button", name: "Claude" } },
        ],
        see: { role: "button", name: "How Kanati works with Claude" },
        shot: "The Claude tab beside the Design screen, with its four steps",
      },
      {
        say: "Collect what you want done. Press **Add for Claude** on anything under **Checks**, or choose a job under **Add for Claude** in the Claude tab; select it again to take it off. Each waits under **For Claude**, kept for you and this course, on any computer.",
        do: [{ click: { role: "button", name: "Suggest three summaries" } }],
        see: { text: "Requests not sent yet." },
      },
      {
        say: "Select **Send to Claude**. The first time, choose where you use Claude: the Claude app or your web browser. A new Claude chat opens with your request typed in; press send there. Claude reads its briefing and the course's sources through your connection, asks you anything it needs, and sends each piece of work back as a draft. If you have not connected Claude yet, the tab offers **Connect Claude** first.",
        do: [],
        see: { text: "Send to Claude" },
        shot: "Send to Claude, with where Claude opens",
      },
      {
        say: "Drafts wait under **Back from Claude**, and on the course's **Drafts from Claude** page. Coming back to the course with drafts waiting, a pop-up says what arrived: **Keep all**, **Review one by one** or **Later**; after **Keep all**, **Undo** takes them all back. On each draft, **Show me** opens what it is for, then **Keep** or **Discard**. A kept draft is one entry in the change history and can be undone. A course in review cannot take drafts: return it to draft first.",
        do: [{ go: "/admin/courses/{course:Handling Customer Data}/drafts" }],
        see: { role: "heading", name: "Waiting for you (0)" },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-14",
    title: "Copy a course",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Start a new course from one you have already published, and change only what is different. The copy is taken from the course as it stands in the course builder, changes not yet published included. It is a new draft with none of the original's learners or results.",
    as: "admin",
    steps: [
      {
        say: "Select **Courses** in the menu, then **New course**. Under **Copy one of yours**, choose the course to copy.",
        do: [
          { go: "/admin/courses" },
          { click: { role: "link", name: "New course" } },
          { choose: { label: "Course to copy", option: "First Aid Awareness" } },
        ],
        see: { role: "button", name: "Copy it" },
        shot: "The ways to start a course, with a published course chosen to copy",
      },
      {
        say: 'Select **Copy it**. The copy opens in the course builder as a draft called "Copy of" and the course\'s name. Change its title and anything else, then send it for review and publish it like any new course.',
        do: [{ click: { role: "button", name: "Copy it" } }],
        see: { role: "heading", name: "The course" },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-15",
    title: "Add a course's sources",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Keep the documents a course is built from with the course: policies, guidance, slides and notes. Learners never see them, and Claude reads them from here when you ask it to work on the course.",
    as: "admin",
    steps: [
      {
        say: "Open the course in the course builder, open **More for this course** in the top bar and select **Sources**. The **Library** beside the page lists them too.",
        do: [{ go: "/admin/courses/{course:Copy of First Aid Awareness}/sources" }],
        see: { role: "heading", name: "Add sources" },
      },
      {
        say: "Under **Add sources**, choose the **Files** to add, say what each is for under **Use** (such as **Background**) and select **Upload**. Word, PDF, PowerPoint, Excel, CSV, text, images and video can be added, up to 50 MB each.",
        within: { role: "form", name: "Add sources" },
        do: [
          { upload: { label: "Files", file: "new-starters.csv" } },
          { choose: { label: "Use", option: "Background" } },
          { click: { role: "button", name: "Upload" } },
        ],
        see: { text: '"new starters" added.' },
        shot: "A course's sources, with a file just added",
      },
      {
        say: "Each source says whether Claude can read it. To rename one, upload a newer version or remove it, choose the three dots beside it. Each time the course is sent for review, the versions of its sources are recorded under **Built from**.",
        do: [],
        see: { role: "heading", name: "Course sources" },
      },
    ],
  },
  {
    id: "AUT-CRS-HT-16",
    title: "Preview a course as a learner",
    reader: "author",
    area: "courses",
    kind: "howto",
    summary:
      "Go through a course exactly as a learner will, before or after it is published. Nothing you do in the preview is recorded.",
    as: "admin",
    steps: [
      {
        say: "Open the course in the course builder and, on **Design**, select **Preview as a learner** beside the course's title. The course home opens in a pop-up as learners will see it; **Computer** and **Phone** at the top change its width.",
        do: [
          { go: "/admin/courses/{course:Manual Handling at Work}?stage=design" },
          { click: { role: "button", name: "Preview as a learner" } },
        ],
        see: { text: "Actions in the preview are not saved." },
        shot: "A course previewed as a learner sees it",
      },
      {
        say: "To go through the whole course as a learner would, select **Open it in full**. When you have finished, select **Back to the course builder**.",
        do: [
          { click: { role: "link", name: "Open it in full" } },
          { click: { role: "link", name: "Back to the course builder" } },
        ],
        see: { role: "button", name: "Preview as a learner" },
      },
    ],
  },
  {
    id: "AUT-EXM-HT-02",
    title: "Choose an exam's integrity settings",
    reader: "author",
    area: "exams",
    kind: "howto",
    summary:
      "Decide what an exam records about each attempt and which answer patterns it flags for a person to look at. A flag never changes a result.",
    as: "admin",
    steps: [
      {
        say: "Open the course in the course builder, go to the **Test** stage and select the exam. Its **Exam integrity** settings are under its other settings.",
        do: [{ go: "/admin/courses/{course:Copy of First Aid Awareness}?stage=test" }],
        see: { role: "region", name: "Exam integrity" },
      },
      {
        say: "Under **A record of each attempt**, tick **Record leaving the exam page or window, leaving full screen, pasting, reloading the page and time on each question**. With the record on, you can also ask candidates to use full screen and block pasting into answers. Candidates are told before they start what is recorded.",
        within: { role: "region", name: "Exam integrity" },
        do: [
          {
            check: {
              label:
                "Record leaving the exam page or window, leaving full screen, pasting, reloading the page and time on each question",
            },
          },
          { check: { label: "Ask candidates to use full screen" } },
        ],
        see: { text: "All changes saved" },
        shot: "An exam's integrity settings, with the record of each attempt switched on",
      },
      {
        say: "Under **Answer-pattern checks after the exam**, tick the checks you want and set their limits, such as how many seconds counts as a fast answer. The checks for fast answers and for leaving the page need the record. Anything flagged goes to the **Exam integrity** report, where the only outcomes are no action or a free retake on a different paper.",
        within: { role: "region", name: "Exam integrity" },
        do: [],
        see: { text: "Two candidates sharing most of the same wrong answers" },
      },
    ],
  },
];
