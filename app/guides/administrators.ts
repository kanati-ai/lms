import type { GuideInput } from "~/config/guides";

/** Guides for administrators (docs/features/training-and-guides.md, section 6). */
export const adminGuides: GuideInput[] = [
  {
    id: "ADM-PEO-HT-01",
    title: "Add a person",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary: "Give one person an account, so they can sign in and be enrolled on courses.",
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu, then **Add people** and **Add person**.",
        do: [
          { go: "/admin/people" },
          { click: { role: "button", name: "Add people" } },
          { click: { role: "link", name: "Add person" } },
        ],
        see: { role: "region", name: "Add a person" },
      },
      {
        say: "Enter their **Name** and **Email address**, choose their **User type**, then select **Review**.",
        within: { role: "region", name: "Add a person" },
        do: [
          { fill: { label: "Name", value: "Rosa Bianchi" } },
          { fill: { label: "Email address", value: "rosa.bianchi@northfield.example" } },
          { choose: { label: "User type", option: "learner" } },
          { click: { role: "button", name: "Review" } },
        ],
        see: { text: "Check this change" },
        shot: "Adding a person, with the change to check before it is saved",
      },
      {
        say: "Check the details and select **Add person**. If you left **Send them the welcome email** ticked, they get an email with a link to sign in.",
        do: [{ click: { role: "button", name: "Add person" } }],
        see: { text: "Rosa Bianchi added" },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-02",
    title: "Add people from a spreadsheet",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary: "Add or update many people at once from an Excel or CSV file, and put them in groups.",
    as: "admin",
    steps: [
      {
        say: "On **People**, select **Add people**, then **Import from a spreadsheet**. Choose what the file holds, for example **People allocated into groups**.",
        do: [
          { go: "/admin/people" },
          { click: { role: "button", name: "Add people" } },
          { click: { role: "link", name: "Import from a spreadsheet" } },
          { check: { label: "People allocated into groups" } },
        ],
        see: { role: "heading", name: "Import from a spreadsheet" },
      },
      {
        say: "Choose your file, check the columns are matched, and select **Check rows**.",
        do: [
          { upload: { label: "Choose an Excel or CSV file", file: "new-starters.csv" } },
          { click: { role: "button", name: "Check rows" } },
        ],
        see: { role: "region", name: "Check before applying" },
        shot: "Every row checked before anything is changed",
      },
      {
        say: "Read what will happen to each row. Rows with a problem are skipped and say why. Select **Apply** to make the changes; you can undo the whole import afterwards.",
        do: [],
        see: { role: "button", name: "Apply 3 rows" },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-03",
    title: "Make a group",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Groups hold people who belong together, such as a team or an organisation, and can be enrolled on courses together.",
    as: "admin",
    steps: [
      {
        say: "Select **Groups** under People, then **Add group**.",
        do: [{ go: "/admin/groups" }, { click: { role: "link", name: "Add group" } }],
        see: { role: "region", name: "Add a group" },
      },
      {
        say: "Enter the group's **Name** and, if you like, a reference and a group lead. Select **Review**, check the change and select **Apply**.",
        within: { role: "region", name: "Add a group" },
        do: [
          { fill: { label: "Name", value: "Leeds office" } },
          { check: { label: "Send the group lead their welcome email" } },
          { click: { role: "button", name: "Review" } },
        ],
        see: { text: "Check this change" },
        shot: "A new group, with the change to check before it is saved",
      },
      {
        say: "The group is added. Open it to add people, or set a rule so people join it automatically.",
        do: [{ click: { role: "button", name: "Apply" } }],
        see: { text: "Leeds office added" },
      },
    ],
  },
  {
    id: "ADM-CRS-HT-01",
    title: "Enrol people on a course",
    reader: "admin",
    area: "courses",
    kind: "howto",
    summary: "Put people, or a whole group, on a course, with a due date if you want one.",
    as: "admin",
    steps: [
      {
        say: "Open the course from **Courses**, go to its **Publish** stage and select **Learners and enrolment**.",
        do: [
          { go: "/admin/courses/{course:Data Protection Basics}?stage=publish" },
          { click: { role: "link", name: "Learners and enrolment" } },
        ],
        see: { role: "heading", name: "Data Protection Basics: learners" },
      },
      {
        say: "Select **Enrol people** at the top of the page.",
        do: [{ click: { role: "button", name: "Enrol people" } }],
        see: { role: "dialog", name: "Enrol people on Data Protection Basics" },
      },
      {
        say: "Enter their email addresses, one to a line, and select **Enrol**. To enrol a group, choose it under **Group to enrol** instead; people who join the group later are enrolled too.",
        within: { role: "dialog", name: "Enrol people on Data Protection Basics" },
        do: [
          { fill: { label: "Email addresses", value: "chloe.evans@northfield.example" } },
          { click: { role: "button", name: "Enrol" } },
        ],
        see: { text: "1 person enrolled" },
        shot: "The course's learners, with people and groups to enrol",
      },
    ],
  },
  {
    id: "ADM-RPT-HT-01",
    title: "Run and export a report",
    reader: "admin",
    area: "reports",
    kind: "howto",
    summary: "See who has done what, filter it, and take it away as a spreadsheet.",
    as: "admin",
    steps: [
      {
        say: "Select **Reports** in the menu and choose a report, for example **Learners**. Use the filters to narrow it down.",
        do: [{ go: "/admin/reports?report=learners" }],
        see: { role: "button", name: "Export to spreadsheet" },
        shot: "A report with its filters",
      },
      {
        say: "Select **Export to spreadsheet**, then download the file.",
        do: [{ click: { role: "button", name: "Export to spreadsheet" } }],
        see: { text: "Spreadsheet made with" },
      },
    ],
  },
  {
    id: "ADM-HLP-HT-01",
    title: "Set the support options",
    reader: "admin",
    area: "help",
    kind: "howto",
    summary:
      "Choose how learners can reach you: help requests, email, phone, live chat or a forum. Learners only see the ones switched on.",
    as: "admin",
    steps: [
      {
        say: "Select **Help** under Settings. Switch on the support options you offer, such as **Show a phone number**; each one's details appear beneath its switch for you to fill in, such as the phone number and its opening hours.",
        do: [
          { go: "/admin/help" },
          { check: { label: "Show a phone number" } },
          { fill: { label: "Phone number", value: "0161 496 0142" } },
          { fill: { label: "Opening hours", value: "Monday to Friday, 8am to 6pm" } },
        ],
        see: { role: "heading", name: "Phone" },
        shot: "The support options on the Help settings page, with phone switched on",
      },
      {
        say: "Select **Review and save**, check the changes listed under **Changes** and select **Save**, which says how many changes it saves. Learners see the change straight away, and the page offers **Undo**.",
        do: [
          { click: { role: "button", name: "Review and save" } },
          // On the sample academy the phone is already on, so only its opening hours change.
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Help saved." },
      },
    ],
  },
  {
    id: "ADM-HLP-HT-02",
    title: "Answer a help request",
    reader: "admin",
    area: "help",
    kind: "howto",
    summary: "Reply to someone who asked for help. You can see the page they asked from and their record.",
    as: "admin",
    steps: [
      {
        say: "Select **Help requests** under Messages and choose the request: the question shows in full beside the list. Select **Open and answer**. The page it was asked from is shown with it.",
        do: [
          { go: "/admin/help-requests" },
          { click: { role: "link", name: "Ella Thompson" } },
          { click: { role: "link", name: "Open and answer" } },
        ],
        see: { text: "Asked from Manual Handling at Work" },
        shot: "A help request, with the page it was asked from",
      },
      {
        say: "Write your reply and select **Send reply**. They get it by email and in their notifications. When it is sorted, select **Close this request**.",
        do: [
          {
            fill: {
              label: "Your reply",
              value: "Thanks: there is a transcript under the video while we fix it.",
            },
          },
          { click: { role: "button", name: "Send reply" } },
        ],
        see: { text: "Reply sent" },
      },
    ],
  },
  {
    id: "ADM-SET-HT-01",
    title: "Brand the site",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary: "Show your organisation's logo and main colour across the site and on certificates.",
    as: "admin",
    steps: [
      {
        say: "Select **Site and branding** under Settings. Under **Name and logo**, upload your logo and describe it for people who cannot see it. Under **Colour**, choose one of the ready-made colours or type your own **Main colour**. The previews change as you go.",
        within: { role: "region", name: "Colour" },
        do: [{ go: "/admin/settings" }, { fill: { label: "Main colour", value: "#2b4c7e" } }],
        see: { role: "region", name: "Colour" },
        shot: "Site and branding, with a new main colour",
      },
      {
        say: "Select **Review and save**. Check the change listed under **Changes**, then select **Save 1 change**. The site shows your branding straight away, and **Undo** puts it back. Colours that are too hard to read together are refused.",
        do: [
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Site and branding saved." },
      },
    ],
  },
  {
    id: "ADM-SEC-HT-01",
    title: "Publish the terms of use and privacy notice",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Everyone accepts your terms of use and confirms they have read your privacy notice before using the site, and again when you change them.",
    as: "admin",
    steps: [
      {
        say: "Select **Terms and privacy** under Settings, then **Write the first version** under Terms of use. Write or paste the text, then select **Preview as a learner**.",
        do: [
          { go: "/admin/terms" },
          { click: { role: "link", name: "Write the first version" } },
          {
            fill: {
              label: "The text",
              value: "Use this site for your own learning, and keep your sign-in links to yourself.",
            },
          },
          { click: { role: "button", name: "Preview as a learner" } },
        ],
        see: { role: "button", name: "Publish version 1" },
        shot: "The terms of use, previewed as a learner sees them",
      },
      {
        say: "Select **Publish version 1**. Everyone, you included, is asked to accept the terms before carrying on. Do the same for the privacy notice.",
        do: [{ click: { role: "button", name: "Publish version 1" } }],
        see: { text: "terms of use" },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-04",
    title: "Deactivate or reactivate a person",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Stop someone signing in without losing anything about them. Their sessions end at once and their records are kept.",
    paragraphs: [
      "A deactivated person cannot sign in and is sent no sign-in link. You cannot deactivate yourself, and there must always be at least one active administrator.",
      "To delete an account for good, open the person's page and use **Data protection** under **Notes and record**.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu and tick the person, or several people. Their actions show in the panel beside the list.",
        do: [{ go: "/admin/people" }, { check: { label: "Select Olivia Green" } }],
        see: { role: "region", name: "Actions" },
      },
      {
        say: "In the panel, select **Deactivate**.",
        within: { role: "region", name: "Actions" },
        do: [{ click: { role: "button", name: "Deactivate" } }],
        see: { text: "Check this change before applying it" },
        shot: "Deactivating a person, with the change to check before it is applied",
      },
      {
        say: "Check who it covers and select **Apply**. The change is listed in the change history.",
        do: [{ click: { role: "button", name: "Apply" } }],
        see: { text: "Saved: Deactivated 1 person." },
      },
      {
        say: "If you chose the wrong person, select **Undo** straight away. Later, show **Deactivated** above the list, tick the person and choose **Reactivate**.",
        do: [{ click: { role: "button", name: "Undo" } }],
        see: { text: "Undone: Deactivated 1 person." },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-05",
    title: "Send the welcome email",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Tell people their account is ready. The welcome email links to the site's sign-in page, so it never expires.",
    paragraphs: [
      "You change the welcome email's words under **People settings**. To send one person a sign-in link straight away, open their page and select **Send a sign-in link**.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu and tick the people to send it to. **Not signed in yet**, above the list, shows only the people still to sign in. Their actions show in the panel beside the list.",
        do: [{ go: "/admin/people" }, { check: { label: "Select Noah Clarke" } }],
        see: { role: "region", name: "Actions" },
      },
      {
        say: "In the panel, select **Send welcome email**.",
        within: { role: "region", name: "Actions" },
        do: [{ click: { role: "button", name: "Send welcome email" } }],
        see: { text: "Check this change before applying it" },
        shot: "Sending the welcome email, with how many people get it and who is skipped",
      },
      {
        say: "The check says how many people get it and who is skipped, such as people already sent it. Select **Send**. Sending carries on if you leave the page, and each email is in the audit log.",
        do: [{ click: { role: "button", name: "Send" } }],
        see: { text: "the welcome email" },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-06",
    title: "View the site as a learner",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "See the site exactly as one learner sees it, to answer their question or check what they are offered.",
    paragraphs: [
      "You can view as someone with no administration rights only. Nothing can be changed while you view, and each visit is recorded in the audit log. The view ends when you select **Back to administration**, open any administration page, sign out or after 30 minutes.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu, choose the person by their name, then **Open full page** and **More**.",
        do: [
          { go: "/admin/people" },
          { click: { role: "link", name: "Ben Carter" } },
          { click: { role: "link", name: "Open full page" } },
          { click: { role: "button", name: "More" } },
        ],
        see: { role: "button", name: "View as learner" },
      },
      {
        say: "Select **View as learner**. Their Home page opens under a banner saying whose view it is.",
        do: [{ click: { role: "button", name: "View as learner" } }],
        see: { text: "Nothing can be changed" },
        shot: "The site as a learner sees it, under the viewing banner",
      },
      {
        say: "When you have finished, select **Back to administration** in the banner. You return to their page.",
        do: [{ click: { role: "link", name: "Back to administration" } }],
        see: { role: "heading", name: "Ben Carter" },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-07",
    title: "Read a person's page and download their record",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Everything about one person in one place: their courses, results, activity and emails, and their whole record to download.",
    paragraphs: [
      "**Overview** shows their figures, anything that needs attention (such as an overdue course), their courses, certificates and details. **Performance** shows their score in each topic, their practice and every exam attempt. **Activity** shows where they are signed in now, their time learning and their sign-ins. **Emails** lists every email sent to them. **Notes and record** holds notes, the terms they accepted, changes administrators made and their whole record.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu, select the person's name, then **Open full page**.",
        do: [
          { go: "/admin/people" },
          { click: { role: "link", name: "Ben Carter" } },
          { click: { role: "link", name: "Open full page" } },
        ],
        see: { role: "heading", name: "Ben Carter" },
      },
      {
        say: "Select **Performance** to see their results by topic and their exam attempts. **See answers** opens the exact questions and answers of one attempt.",
        do: [{ click: { role: "link", name: "Performance" } }],
        see: { role: "region", name: "Exam attempts" },
        shot: "A person's exam results by topic and their attempts",
      },
      {
        say: "Select **Notes and record**. Under their whole record, choose **PDF**, **Spreadsheet** or **File for AI**. It holds every course, result, certificate and CPD hour, for them, their employer or an auditor.",
        do: [{ click: { role: "link", name: "Notes and record" } }],
        see: { role: "button", name: "Spreadsheet" },
      },
    ],
  },
  {
    id: "ADM-PEO-EX-01",
    title: "Reading an exam attempt",
    reader: "admin",
    area: "people",
    kind: "explainer",
    summary:
      "An attempt's page shows exactly the questions that attempt was given, the person's answers, the right answers and the marks.",
    paragraphs: [
      "Open it from a person's page: select **Performance**, then **See answers** beside the attempt. The top shows when it was handed in, the score and whether it passed.",
      "Each question shows its topic, their answer, the right answer, the points scored and, where it was recorded, the time spent on it. An attempt that is not handed in yet shows their answers so far, without the right answers or marks.",
      "If the exam records what happens during an attempt, **What happened during this attempt** lists each moment, such as leaving the exam page or pasting text. An attempt can be **Flagged** for a person to look at; a flag is a reason to look, not a finding.",
      "Questions and answers are cleared after the time set under **Data retention**. After that the page keeps only the result.",
    ],
  },
  {
    id: "ADM-PEO-HT-08",
    title: "Add people to a group",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary: "Put people who already have an account into a group, by finding them on the group's page.",
    paragraphs: [
      "When people can be in one group only (**Group settings**), adding someone takes them out of any other group. Removing someone from a group does not remove their account.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Groups** under People, choose the group by its name and select **Open full page**.",
        do: [
          { go: "/admin/groups" },
          { click: { role: "link", name: "North West team" } },
          { click: { role: "link", name: "Open full page" } },
        ],
        see: { role: "region", name: "Add people to this group" },
      },
      {
        say: "Under **Add people to this group**, type part of a name or email address in **Find people by name or email**. Matches appear as you type.",
        do: [
          { fill: { label: "Find people by name or email", value: "Zara" } },
          { click: { role: "button", name: "Find" } },
        ],
        see: { text: "zara.ahmed@northfield.example" },
        shot: "People found to add to a group, with the groups they are already in",
      },
      {
        say: "Tick the people to add and select **Review**. Check the change, then select **Apply**. It is listed in the change history, where it can be undone.",
        see: { role: "button", name: "Review" },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-09",
    title: "Fill a group by a rule",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Let a rule keep a group's people up to date, from their email address or their profile fields, as people are added and their details change.",
    paragraphs: [
      "Everyone who matches the rule is in the group, and you can still add others by hand. A rule takes out only the people it added: people added by hand, by an import or by the group lead stay. Every rule change is in the change history, with undo.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Groups** under People, choose the group by its name and select **Open full page**.",
        do: [
          { go: "/admin/groups" },
          { click: { role: "link", name: "Partner colleges" } },
          { click: { role: "link", name: "Open full page" } },
        ],
        see: { role: "region", name: "How people join" },
      },
      {
        say: "Under **How people join**, choose **By rule, and manually**. Give the condition, such as an email address ending, and add more with **+ Add a condition**; all of them must hold. Choose what happens **When someone stops matching**, then select **Check**.",
        within: { role: "region", name: "How people join" },
        do: [
          {
            click: {
              role: "radio",
              name: "By rule, and manually Everyone who matches the rule is in the group; others can still be added manually.",
            },
          },
          { fill: { label: "Condition 1: value", value: "@partner-college.example" } },
          { choose: { label: "When someone stops matching", option: "remove" } },
          { click: { role: "button", name: "Check" } },
        ],
        see: { text: "Check before saving:" },
        shot: "A group's rule, with how many people match it before it is saved",
      },
      {
        say: "The check says how many people match now and how many will be added or taken out. Select **Save rule**.",
        do: [{ click: { role: "button", name: "Save rule" } }],
        see: { text: "The rule is saved and applied." },
      },
    ],
  },
  {
    id: "ADM-PEO-HT-10",
    title: "Make someone a group's manager",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "A group manager looks after one group's people: they add people to it, enrol them on courses and follow their progress and reports. They see no other group's people.",
    paragraphs: [
      "What a manager may do is the same for every manager. They cannot change user types, deactivate or delete accounts, edit names or email addresses, reset progress or change settings.",
      "While **Group leads manage their own group** is on in **Group settings**, a group's lead manages it without being added.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Groups** under People, choose the group by its name and select **Open full page**.",
        do: [
          { go: "/admin/groups" },
          { click: { role: "link", name: "Yorkshire team" } },
          { click: { role: "link", name: "Open full page" } },
        ],
        see: { role: "region", name: "Who manages this group" },
      },
      {
        say: "Under **Who manages this group**, enter the **Email address of someone with an account** and select **Add a manager**. A learner becomes a Group manager, and becomes a learner again when they stop managing their last group. They keep their own learning.",
        within: { role: "region", name: "Who manages this group" },
        do: [
          {
            fill: {
              label: "Email address of someone with an account",
              value: "liam.murphy@northfield.example",
            },
          },
          { click: { role: "button", name: "Add a manager" } },
        ],
        see: { text: "Liam Murphy now manages Yorkshire team." },
        shot: "A group's managers, with a new manager added",
      },
    ],
  },
  {
    id: "ADM-PEO-RF-01",
    title: "Group settings",
    reader: "admin",
    area: "people",
    kind: "reference",
    summary:
      "**Group settings**, beside **Groups**, holds the settings for every group. Each change is listed before it is saved, kept in the change history and can be undone.",
    paragraphs: [
      "**Group rules**: **People can be in** **Several groups** (the starting setting) or **One group only**. With one group only, joining a group takes a person out of any other. Saving the switch to it is refused while anyone is in several groups: the page then lists each of them with their groups, the one they joined first chosen, and **Changes** says who leaves which groups. Choose the group each keeps and save again.",
      "**Group managers**: **Group leads manage their own group**. On (the starting setting), whoever is a group's lead manages it without being added. Off, only the people added as managers on the group's page manage it.",
      "**Group lead's welcome email**: the **Subject** and **Text** of the email sent to a group's lead when you choose to, from the Groups list or when adding a group or setting its lead. The placeholders {name}, {firstName}, {site}, {group} and {signInLink} are filled in for each lead. Under them, the email as it reads with sample details follows what you type.",
      "A setting you change is marked with a dot, and a bar at the bottom of the page counts the changes not saved, with **Discard** to put them all back. Select **Review and save** to see each change listed in words under **Changes**, with **Put back** beside it, then select **Save**, which says how many changes it saves. Every saved change is listed in **Change history**, where it can be undone, and the page offers **Undo** straight away.",
    ],
  },
  {
    id: "ADM-PEO-EX-02",
    title: "User types and what each may do",
    reader: "admin",
    area: "people",
    kind: "explainer",
    summary:
      "A person's user type decides what they can do on the site. Give each person the fewest rights their work needs.",
    paragraphs: [
      "Six user types are built in. **Administrator** can do everything, including settings and who has which user type. **Content manager** builds courses and runs their review rounds. **Reviewer** reviews draft courses and sees nothing else in administration. **Reporter** sees progress and results reports. **Group manager** manages the people in the groups they look after. **Learner** takes courses and has no administration. A demonstration site also offers **Demo administrator**.",
      "The rights are: **Change settings and branding**, **Manage people and user types**, **Manage groups**, **Build and edit courses**, **Review draft courses**, **See reports** and **See the audit log**. Someone whose user type has none of these rights, other than a group manager, can be viewed as a learner.",
      "Nobody can give a user type, or a right, they do not have themselves. When you change people's user type from the People list, the check says what they gain and lose. There must always be at least one active administrator.",
      "When the built-in types do not fit, make your own under **People settings** and tick only the rights it needs. People whose own user type is later deleted are treated as learners.",
    ],
  },
  {
    id: "ADM-PEO-HT-11",
    title: "Make your own user type",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Add a user type with only the rights a job needs, such as someone who runs reports and manages groups.",
    paragraphs: [
      "You can have up to 50 user types of your own. Built-in user types cannot be changed. Every change is in the change history, where it can be undone.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu, then **People settings**. Above **User types**, select **New user type**.",
        do: [{ go: "/admin/people/settings" }, { click: { role: "button", name: "New user type" } }],
        see: { role: "dialog", name: "Add a user type" },
      },
      {
        say: "Give it a **Name** and a **Description**, and select **Create user type**. It starts with no rights.",
        within: { role: "dialog", name: "Add a user type" },
        do: [
          { fill: { label: "Name", value: "Course coordinator" } },
          { fill: { label: "Description", value: "Runs reports and looks after groups." } },
          { click: { role: "button", name: "Create user type" } },
        ],
        see: { text: "Saved: Added Course coordinator." },
      },
      {
        say: "In the table, tick the rights it needs in its column. The page says how many people the change reaches. Select **Review and save** to see each change listed under **Changes**.",
        do: [
          { check: { label: "Course coordinator: See reports" } },
          { check: { label: "Course coordinator: Manage groups" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Nothing changes for anyone until you save" },
        shot: "A new user type with two rights ticked, and the changes listed before they are saved",
      },
      {
        say: "Select **Save 2 changes**. You can now give the user type to people on **People**.",
        do: [{ click: { role: "button", name: "Save 2 changes" } }],
        see: { text: "Saved: Course coordinator: gains" },
      },
    ],
  },
  {
    id: "ADM-PEO-RF-02",
    title: "People settings",
    reader: "admin",
    area: "people",
    kind: "reference",
    summary:
      "**People settings**, beside **People**, holds the user types, the demonstration site and the welcome email. Each change is listed before it is saved, kept in the change history and can be undone.",
    paragraphs: [
      "**User types**: a table of rights against user types, with how many people have each type. Built-in types are shown but cannot be changed. **New user type** adds your own; tick its rights in its column, and the page says how many people the change reaches.",
      "**Your own user types**: rename a user type or change its description and select **Save**, or delete it: it goes at once, and the message that says so has **Undo**, which puts it back. A name can be up to 40 characters and cannot be the name of another user type. These save straight away.",
      "**Demonstration site**: a switch, shown to people who can change settings. It makes the site one that people try out, where you can give the Demo administrator type. Leave it off for a site used for real training.",
      "**Welcome email**: the **Subject** and **Text** of the email sent to new people when you choose to, from the People list or when adding someone. The placeholders {name}, {firstName}, {site} and {signInLink} are filled in for each person; {signInLink} is the site's sign-in page. Under them, the email as it reads with sample details follows what you type.",
      "A right, switch or text you change is marked with a dot, and a bar at the bottom of the page counts the changes not saved, with **Discard** to put them all back. Select **Review and save** to see each change listed in words under **Changes**, with **Put back** beside it, then select **Save**, which says how many changes it saves. Every saved change is listed in **Change history**, where it can be undone, and the page offers **Undo** straight away.",
    ],
  },
  {
    id: "ADM-PEO-HT-12",
    title: "Add a profile field",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Add your own field to every person's record, such as a membership number or job role. It appears on their page, in People, imports, exports and reports, and can decide who may take a course.",
    as: "admin",
    steps: [
      {
        say: "Select **Profile fields** under People, then **Add a field**.",
        do: [{ go: "/admin/profile-fields" }, { click: { role: "link", name: "Add a field" } }],
        see: { role: "region", name: "Add a field" },
      },
      {
        say: "Give it a **Name** and choose its **Type**. For a choice list, put each choice on its own line. Choose **Who fills it in** and tick any of the options under it, then select **Review**.",
        within: { role: "region", name: "Add a field" },
        do: [
          { fill: { label: "Name", value: "Job role" } },
          { choose: { label: "Type", option: "choice" } },
          { fill: { label: "Choices, one per line", value: "Site manager\nSupervisor\nOperative" } },
          { choose: { label: "Who fills it in", option: "admin-visible" } },
          { click: { role: "button", name: "Review" } },
        ],
        see: { text: "Added the field Job role" },
        shot: "A new profile field, with the change to check before it is applied",
      },
      {
        say: "Check the change and select **Apply**. You can undo it from the change history.",
        do: [{ click: { role: "button", name: "Apply" } }],
        see: { text: "Saved. Listed in the change history." },
      },
    ],
  },
  {
    id: "ADM-PEO-RF-03",
    title: "Profile field options",
    reader: "admin",
    area: "people",
    kind: "reference",
    summary:
      "What each option of a profile field means. A site can have up to 50 fields, each with its own name.",
    paragraphs: [
      "**Name**: up to 60 characters. **Type**: **Text**, **Number**, **Date**, **Yes or no**, **Choice list (one answer)** or **Choice list (several answers)**. **Help text**: up to 200 characters, shown with the field. **Choices, one per line**: for a choice list, up to 100 choices.",
      "**Format (optional)**: for a text field, a pattern the value must follow. A is any letter, 9 any digit and anything else must appear as written, so AA999999 means two letters then six digits.",
      "**Who fills it in**: **Administrators only**, which the person does not see; **Administrators (the person sees it)**, shown to the person but not changed by them; or **The person**, from their own profile. A required field the person fills in is asked for after they sign in, until they complete it.",
      "**Required**: a form that holds the field cannot be saved with it empty. **No two people may have the same value**: not for yes or no fields, choice lists with several answers or personal fields. **Personal or sensitive**: kept encrypted, and left out of reports, the file for AI, the People list's filters and columns, and what group managers see.",
      "**Move up** and **Move down** change the order. A field with values cannot be removed or change type: select **Retire** and its values are kept, and **Bring back** restores it. Every change is checked before it is applied and can be undone.",
    ],
  },
  {
    id: "ADM-PEO-HT-13",
    title: "Reset someone's progress",
    reader: "admin",
    area: "people",
    kind: "howto",
    summary:
      "Start someone's course again, for example after a long break or a failed exam. Their earlier record is kept.",
    paragraphs: [
      "A reset clears the pages and items they had done, so the course is no longer complete and starts again from the beginning. Exam attempts before the reset stay on their page, marked before a reset, but no longer count. Certificates already issued are kept. Each reset is recorded with who made it, when and the reason.",
      "You can also reset progress or give another exam attempt from a course's **Learners** page.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People** in the menu, choose the person by their name, then **Open full page**.",
        do: [
          { go: "/admin/people" },
          { click: { role: "link", name: "Ben Carter" } },
          { click: { role: "link", name: "Open full page" } },
        ],
        see: { role: "region", name: "Courses" },
        shot: "A person's courses, each with its own menu",
      },
      {
        say: "Under **Courses**, open the menu beside the course and select **Reset progress on** the course. Give a reason if you like, and confirm.",
        see: { role: "region", name: "Courses" },
      },
      {
        say: "To see every reset and extra attempt, select **Progress resets** under People. Search by person or course, choose **All**, **Progress reset** or **Extra attempt** above the list, and the period under **Filters**. Choose one to see it in full, with the way to the earlier record. **Download spreadsheet** takes the list away.",
        do: [{ go: "/admin/progress-resets" }],
        see: { role: "link", name: "Download spreadsheet" },
      },
    ],
  },
  {
    id: "ADM-CRS-EX-01",
    title: "How the course builder works",
    reader: "admin",
    area: "courses",
    kind: "explainer",
    summary:
      "Every course is designed on one **Design** screen, then reviewed and published, however it starts. The builder saves as you work, and nothing reaches learners until the course is reviewed, approved and published.",
    paragraphs: [
      "Start a course from **New course** on the **Courses** page: from scratch (a blank course or a ready-made shape), from one of your templates (**Start from a template**), by importing course packages, with Claude, or by copying a course you have published. Each way leads to the same **Design** screen. Drafts you have started are listed first, under **Carry on with a draft**.",
      "The bar along the top of the builder holds three stages: **Design**, **Review** (checks, a preview and reviewers) and **Publish** (who gets it, and publishing, locked until the reviewers approve the version). At its right is the stage's own button: **Send for review** on Review, **Publish version 1** on Publish. A tick shows a stage that is done.",
      "**Design** shows the course home on one line, with **Preview as a learner**, **Outcome map** and **Edit course home** (the goal at work, the title, summary, who it is for and the outcomes, beside a preview of the course home). Under it, a bar of things to add (a **Module**; a **Page**, **Video**, **Document**, **Worked example**, **Slides**, **Audio** or **Course package**; a **Knowledge check**, **Exam**, **Scenario**, **Evidence task**, **Live session** or **Feedback form**) sits above the modules, shown as numbered cards: select a card and click something in the bar, or drag it into a card. Select an item on a card to open it in a pop-up over **Design**, with its toolbar, **Full screen** and its settings beside it; a module's settings open from **Settings** on its card. On the left, **Settings** holds the course size, how people move through it, completion and the certificate, and the price; **Library** holds the sources and media. The panel on the right has three tabs: **Checks** (what must be fixed before review, and what is worth doing, each with **Add for Claude**), **Comments** (reviewers' comments as threads) and **Claude**. **Review** and **Publish** have the same three tabs. Beside an item in its pop-up, tabs show its settings, the **Coach** and **Claude**; a new course asks once which you want to start with. Designing needs a laptop or a bigger screen.",
      "Changes are saved as you type: beside the course's name in the top bar it says **Saving…** and then **Saved**. **More for this course** holds **Find and replace**, **Preview as a learner**, **Sources**, the course's **Learners** and **Reviews**, **Change history** and copying the course or saving it as a template.",
      "**Review** lists everything that still needs doing before the course can go for review, and **Fix** takes you straight to the place. When the list is done, send the course to its reviewers. While it is in review the course is locked for editing.",
      "Once every reviewer approves, publish it in the **Publish** stage with **Publish version 1**. A published version is kept exactly as it is. Later edits make a new draft, which needs review again before it is published as the next version. Under **When a new version is published** you choose whether people already on the course keep the version they started or move to the new one between modules.",
      "The builder works on any screen. Below laptop width it is one column: the stage's tools are one menu, and **Modules** (or the **Library**) and the panel for the way you work open as sheets from the bar at the foot of the window. On a phone the stages are one menu at the top.",
    ],
  },
  {
    id: "ADM-CRS-HT-02",
    title: "Start a new course",
    reader: "admin",
    area: "courses",
    kind: "howto",
    summary:
      "Start a course from scratch and write its brief: its title, its one-line summary and what people will be able to do.",
    as: "admin",
    steps: [
      {
        say: "Select **Courses** in the menu, then **New course**.",
        do: [{ go: "/admin/courses" }, { click: { role: "link", name: "New course" } }],
        see: { role: "heading", name: "How would you like to begin?" },
      },
      {
        say: "Under **Start from scratch**, leave **Blank course** chosen and select **Start from scratch**.",
        do: [
          { choose: { label: "Start from", option: "Blank course" } },
          { click: { role: "button", name: "Start from scratch" } },
        ],
        see: { role: "dialog", name: "How do you want to build this course?" },
      },
      {
        say: "A new course asks once how you want to build it: by yourself, with a coach, or with Claude. Leave **Build it myself** chosen and select **Start building**. The course builder opens on **Design**, with **Edit course home** open.",
        do: [{ click: { role: "button", name: "Start building" } }],
        see: { role: "heading", name: "The course" },
      },
      {
        say: "Enter the course's **Title** and **Summary**, the one line on its card. Under **Learning outcomes**, select **Add an outcome** and write the first one, starting with a doing word. The builder saves as you type.",
        do: [
          { fill: { label: "Title", value: "Handling Customer Data" } },
          {
            fill: {
              label: "Summary",
              value: "Keep customers' details safe, from the first call to deleting the record.",
            },
          },
          { click: { role: "button", name: "Add an outcome" } },
          { fill: { label: "Outcome 1", value: "Check who is asking before sharing details" } },
        ],
        see: { text: "All changes saved" },
        shot: "Edit course home on a new course, with its title, summary and first outcome",
      },
      {
        say: "Select **Done** to see the course's modules on **Design**, under the bar of things to add. You can stop at any time and carry on from **Courses**; learners see nothing until the course is published.",
        do: [{ click: { role: "button", name: "Done" } }],
        see: { role: "heading", name: "Modules" },
      },
    ],
  },
  {
    id: "ADM-CRS-HT-03",
    title: "Copy a course",
    reader: "admin",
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
    id: "ADM-CRS-HT-04",
    title: "Add a course's sources",
    reader: "admin",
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
    id: "ADM-EXM-HT-01",
    title: "Choose an exam's integrity settings",
    reader: "admin",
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
  {
    id: "ADM-RVW-HT-01",
    title: "Send a course for review",
    reader: "admin",
    area: "reviews",
    kind: "howto",
    summary:
      "Choose who checks a course before it is published, and by when. Reviewers are emailed a link, and the course is locked for editing while it is in review.",
    as: "admin",
    steps: [
      {
        say: "Open the course in the course builder and go to the **Review** stage. A line above **Reviewers for this course** says how many things are still to put right; **Go to Checks** lists them, each with **Fix**. A course can be sent once nothing is left.",
        do: [{ go: "/admin/courses/{course:Copy of First Aid Awareness}?stage=review" }],
        see: { role: "heading", name: "Reviewers for this course" },
      },
      {
        say: "Under **Send for review**, type a reviewer's name under **Reviewers** and choose **Add** beside them: anyone whose user type can review courses. Each one chosen shows as a name tag. Check the **Review by** date (a week from today unless you change it) and add a **Brief for reviewers (optional)** if you like.",
        within: { role: "form", name: "Send for review (round 1)" },
        do: [
          { fill: { label: "Add a reviewer", value: "Helen" } },
          { click: { role: "button", name: "Add Dr Helen Marsh" } },
          {
            fill: {
              label: "Brief for reviewers (optional)",
              value: "Please check the first aid steps against current guidance.",
            },
          },
        ],
        see: { role: "button", name: "Send to the reviewers" },
        shot: "Choosing the reviewers and the date to review by",
      },
      {
        say: "Select **Send to the reviewers**. Once every reviewer has decided, the course is approved if they all approved, and can then be published in the **Publish** stage; if any of them asked for changes, it comes back to you as a draft. **Take out of review** stops the round early.",
        within: { role: "form", name: "Send for review (round 1)" },
        do: [{ click: { role: "button", name: "Send to the reviewers" } }],
        see: { text: "Sent for review (round 1)." },
      },
    ],
  },
  {
    id: "ADM-CRS-HT-05",
    title: "Add a category or tag",
    reader: "admin",
    area: "courses",
    kind: "howto",
    summary:
      "Categories group the courses in the Catalogue, in the order you set; tags help people filter it. A course has one category and any number of tags.",
    as: "admin",
    steps: [
      {
        say: "Select **Categories and tags** under Courses. Under **Categories**, enter the **New category** and select **Add**.",
        within: { role: "region", name: "Categories" },
        do: [
          { go: "/admin/categories" },
          { fill: { label: "New category", value: "Data protection" } },
          { click: { role: "button", name: "Add" } },
        ],
        see: { text: "Added Data protection." },
      },
      {
        say: "Under **Tags**, enter the **New tag** and select **Add**. Each change is listed in the change history and can be undone.",
        within: { role: "region", name: "Tags" },
        do: [{ fill: { label: "New tag", value: "Refresher" } }, { click: { role: "button", name: "Add" } }],
        see: { text: "Added Refresher." },
        shot: "Categories and tags, with how many courses use each",
      },
      {
        say: "Choose them for a course in **Edit course home**, on its **Design** screen: the **Category** under **The course**, and the **Tags** under **Not shown to learners**.",
        do: [
          { go: "/admin/courses/{course:Handling Customer Data}?stage=brief" },
          { choose: { label: "Category", option: "Data protection" } },
          { check: { label: "Refresher" } },
        ],
        see: { text: "All changes saved" },
      },
      {
        say: "To rename, reorder, merge or delete one, choose it in its list: the ways to change it are in the panel beside the lists. A category or tag that a course uses can be merged into another but not deleted, so no course is left without it.",
        do: [{ go: "/admin/categories" }],
        see: { role: "heading", name: "Tags" },
      },
    ],
  },
  {
    id: "ADM-CRS-HT-06",
    title: "Preview a course as a learner",
    reader: "admin",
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
    id: "ADM-CRS-EX-02",
    title: "Build a course with Claude",
    reader: "admin",
    area: "courses",
    kind: "explainer",
    summary:
      "Claude can draft a whole course in your own Claude app, from the course's sources. Each stage it drafts arrives in the course builder for you to check, change and keep. Review and publishing stay with you.",
    paragraphs: [
      "Start one from **New course**: enter the course title under **Build with Claude** and select **Build with Claude**. For a course you have already started, choose **Build with Claude** from **More for this course** in the builder.",
      "The page sets out four steps. First, connect your Claude app: until it is connected the step says **Connect Claude to this site first**, and **Add to Claude** opens Claude with this site filled in (**Connect Claude** has every step). Second, put your material in the course's **Sources**, where Claude reads it. Third, select **Copy request** and paste the request into a new conversation in Claude; Claude asks what it needs to know before it starts. Fourth, check each stage as it arrives.",
      "**Arrived from Claude**, beside the steps, shows which of the Brief, Outline, Content, Test and Look have arrived and how many drafts are waiting for you. It shows only what Claude has sent; to see what it is doing now, look in your Claude app. **See every draft** lists them all.",
      "Claude drafts those five stages and stops. It never publishes a course. Open each draft, then keep or discard it. You can carry on by hand, or go back to Claude, at any point.",
    ],
  },
  {
    id: "ADM-CRS-RF-01",
    title: "The Courses page",
    reader: "admin",
    area: "courses",
    kind: "reference",
    summary:
      "Every course on the site, with each one's state and author, and the actions for copying, templates, archiving and deleting.",
    paragraphs: [
      "**Courses** in the menu opens the list. Its views are **Courses**, **Templates**, **Question banks** and **Recycle bin**, switched from the bar under the top of the page; each view has the same top, with its own main button. **Search courses** finds a course by its title, and **New course** starts one. Someone who can only review courses sees just the courses they were asked to review.",
      "Above the list, a bar shows how many courses are draft (grey), in review (amber), approved (blue), live (green) or archived (pale grey), in the same colours as each course's status; select a part to list only those, and again to list them all. Select **Archived** to see the archive. The headings sort the list.",
      "Each row shows the course's icon and title, its category, its **Author** (who made it; **Not recorded** for courses made before authors were kept), how many modules it has and when it last changed. Its tag says whether it is a **Draft**, **In review**, **Approved** or **Archived**, and **Live: version** shows the version learners get, if it has been published.",
      "Choose a row to see the course in the panel beside the list, with its actions. **Open** (to the course builder) and **Preview as learner** are always there. **Copy this course** makes a new draft called \"Copy of\" and the course's name, with all its details, modules, items and pages, and none of its versions, learners or results. **Save as a template** keeps the course's shape for reuse on the **Templates** view.",
      "**Archive this course** is offered for every course: no one new can enrol, and people already on it can finish. **Unarchive this course** brings it back. A course that has been published is archived, never deleted, so its learners' records are kept.",
      "**Delete this course** is offered for a course that has never been published. It asks first, then moves the course to the **Recycle bin**, where it can be restored for 30 days with everything it had.",
      "On the **Templates** view, **New template** starts an empty template in the course builder, and a template's actions are **Copy this template**, **New course from this template** and **Delete this template**, which moves it to the recycle bin. A template is never published. A course made from one is independent of it; **New course** also offers your templates under **Start from a template**.",
      "The same copy, template and archive actions are in **More for this course** in the course builder.",
    ],
  },
  {
    id: "ADM-CRS-RF-03",
    title: "The recycle bin",
    reader: "admin",
    area: "courses",
    kind: "reference",
    summary:
      "A deleted course, template or question bank waits in the recycle bin for 30 days with everything it had, and can be restored. After that it is deleted for good.",
    paragraphs: [
      "**Recycle bin** is the last of the **Courses** views. It lists what has been deleted, newest first, with whether it was a course, a template or a question bank, when it was deleted and by whom, and the day it will be deleted for good.",
      "While something is in the bin nobody can open it, and it is left out of every list, review and report. Nothing of it is removed: a course keeps its reviews, comments, sources, files and any enrolments, and a bank keeps its questions.",
      "Choose a row, then **Restore** to put it back where it was, as it was. **Delete for good** asks first, then deletes it at once with everything it had; this cannot be undone. Whatever is still in the bin 30 days after it was deleted is deleted for good automatically, and a course's stored files are removed then too.",
      "Only courses that have never been published, templates and question banks go in the bin. A published course is archived instead, so its learners' records are kept, and a question bank whose questions a course uses is kept. People are never put in the bin: deleting a person deletes them, as data protection asks.",
      "Every move into the bin, out of it and every final deletion is recorded in the **Audit log**.",
    ],
  },
  {
    id: "ADM-CRS-RF-02",
    title: "Package check rules",
    reader: "admin",
    area: "courses",
    kind: "reference",
    summary:
      "Every SCORM, cmi5 or xAPI package uploaded to a course is checked against the same rules, whatever tool made it. You choose whether a package that fails them holds its course back.",
    paragraphs: [
      "The **Package check rules** page opens from the **package check rules** link on a course's **Package checks** page, and from **About this rule** on each finding.",
      "**When a package fails its checks** holds the one setting: **Hold the course back until it is fixed**. On, which is how every site starts, a course can't go to review or be published until its packages pass or an administrator records an exception; a package that has not been checked is held back too. Off, the findings are shown but don't hold the course back. Select **Save** to keep a change. It applies to every course on the site, is listed in the change history and can be undone. Only someone who can manage settings can change it; others see which way it is set.",
      "The rules themselves are the same on every site. **Accessibility** (to WCAG 2.2 AA): **A description for every picture**, **Captions for every video**, **The page's language is set**, **Headings in order**, **Everything works by keyboard**, **Nothing flashes** and **Text can be enlarged**. **Safety**: **Nothing loaded from other websites** and **No code hidden in pictures**. **SCORM**: **The package reports to the site**.",
      "Each rule says what it checks, **Why we check this** and **How to meet it**, so whoever made the package knows what to change.",
    ],
  },
  {
    id: "ADM-CRS-EX-04",
    title: "Mark evidence and record who attended a live session",
    reader: "admin",
    area: "courses",
    kind: "explainer",
    summary:
      "Learners hand in evidence for evidence tasks and book places on live sessions from the course. **Evidence to mark** and **Live sessions**, under **Courses**, are where people who build courses mark the evidence and record who attended.",
    paragraphs: [
      "**Evidence to mark** lists what learners have handed in, oldest first, with the task, the course, when it was handed in and how many files it has. **Marked** shows what has been decided. Select **Mark** to open one: the task and what it is judged against, the learner's note, their pictures shown and their other files to download.",
      "Choose **Accepted** when it meets what it is judged against, or **Needs more**, and write a comment for the learner (needed for Needs more: say what to add or change). Select **Save the decision**. The learner sees the comment in the course and is emailed. A required evidence task counts as done only once accepted; after Needs more the learner adds to it and hands it in again, and it comes back to the list. Nobody marks their own evidence, and every decision is in the audit log.",
      "Only the learner and people whose user type builds courses can open the files. They are kept for as long as the learner's place on the course, are in the learner's download of their data, and are deleted when the learner is.",
      "**Live sessions** lists the live sessions in the published courses, soonest first, with the places booked (of the places available, when the session has a limit) and how many attended. Open a session to see who has booked. Once it has started, choose **Attended** or **Did not attend** for each person and select **Save attendance**; before then the page only lists who has a place. Attending completes the session for that learner, which may complete their course.",
      "Learners book a place and can cancel it until the session starts; a full session takes no more bookings. Each booked learner gets **Live session reminder** a day before; its timing and wording, and the two evidence emails, are in **Notifications**.",
    ],
  },
  {
    id: "ADM-CRS-EX-03",
    title: "Read a package's check results",
    reader: "admin",
    area: "courses",
    kind: "explainer",
    summary:
      "A course's **Package checks** page shows what was found in each package it uses, how to fix it and what the package reports to the site when it is played.",
    paragraphs: [
      "Open it from the package's item in the **Content** stage, with **View package checks (accessibility, safety)**, or from **See the checks on this course's packages** in the **Review** stage. The page says at the top whether failed checks hold the course back on this site.",
      "Each package says **Passed all** its checks, or how many there are **to fix**. Each finding names its group (accessibility, safety or SCORM), what is wrong and where, why we check it, **How to fix it** and **About this rule**, which opens the rule on the **Package check rules** page. Fix the package in the tool that made it, then upload it again so the checks run on the new copy.",
      "When failed checks hold the course back, an administrator can **Accept an exception** instead: say why the package can be used as it is and select **Record the exception**. The reason is kept with the package and shown beside its findings, and the course can then go to review and be published.",
      "**Test run** plays the package and shows what it tells the site as you go: whether it reported at all, its bookmark, completion, pass or fail, score, whether it closed the session and any values the site refused. Nothing is recorded against anyone. **Record this test run** keeps a summary on the page. A test run needs the site's content address for SCORM packages to be set up.",
    ],
  },
  {
    id: "ADM-EXM-EX-01",
    title: "The Exam integrity report",
    reader: "admin",
    area: "exams",
    kind: "explainer",
    summary:
      "The attempts that an exam's answer-pattern checks flagged for a person to look at, what happened to each and the questions shown most often. A flag is a reason to look, not a finding.",
    paragraphs: [
      "Open it from **Reports**, with **Exam integrity** beside the other reports. Everyone who can see reports can read it. Reviewing a flag takes someone who can manage people.",
      "**Flagged attempts** lists each flagged attempt: who and which attempt, the exam, the score, **Why it was flagged** and its status (**To review**, **No action** or **Free retake offered**). An attempt is flagged by the checks chosen in the exam's integrity settings: two candidates sharing most of the same wrong answers, several correct answers given very fast, a big jump in score between attempts, or leaving the exam page many times. **Record and answers** opens the attempt itself.",
      "**Review** opens the flag. Add a **Note (seen by administrators only)** if you like, then choose **No action** or **Offer a free retake on a different paper**. A free retake adds an attempt drawn from questions the person has not seen and tells them it is available; their result stands unless they choose to retake. Every review is in the audit log.",
      "A flag never changes a result, is never shown to the candidate on the site (a free retake is offered without saying why) and is never sent to another system.",
      "**Questions shown most often** lists the exam questions drawn most, with their topic, how many times each was shown and how often it was answered right. Questions shown very often, or almost always answered right, are worth replacing.",
    ],
  },
  {
    id: "ADM-RVW-EX-01",
    title: "How a review round works",
    reader: "admin",
    area: "reviews",
    kind: "explainer",
    summary:
      "Reviewers check a course before it is published, in rounds. Each round has its reviewers, a date to review by, comments pinned to the places they are about and a decision from every reviewer.",
    paragraphs: [
      "A round starts when the course is sent from the **Review** stage of the course builder. The course is locked for editing while it is in review, and the round records the versions of the course's sources it was built from.",
      "Reviewers find the courses waiting for them under **Reviews** in the menu. The course's review fills the window and goes in one line: an **Overview** (who sent the round, the date to review by, the course home, its settings and the sources it was built from), then each page as learners will see it, then the decision. The pages are listed on the left and the comments are in a panel on the right. A comment button sits beside every block, item and setting, and text selected first is quoted in the comment. Each comment has a number, which is also on a pin beside its place in the course. Comments can mention people who can see the draft: the course's builders and the round's reviewers. Anyone who can comment can reply; the course's builders, or the person who wrote a comment, can **Resolve** it.",
      "Each reviewer ends at **Your decision** and chooses **Approve** or **Ask for changes**, with a short note if they like, then confirms it on a step that says what will happen. When every reviewer has decided, the round closes. If all of them approved, the course is approved and can be published in the **Publish** stage. If anyone asked for changes, the course goes back to draft with the comments kept, ready for the next round. **Take out of review** in the **Review** stage ends a round early and makes the course a draft again.",
      "In a later round, what changed since the last one is marked **Changed**, and **Only what changed** narrows the list of pages to it, so reviewers can see what is new.",
      "The **Review report** for a round, opened from the **Review** stage or from the round's report link on the review's Overview, gathers its comments by place, with any quoted text, who wrote each, whether it is open or resolved and the replies. It prints cleanly. **Download the structured file (for AI)** gives the same comments as a file an AI assistant can work from.",
    ],
  },
  {
    id: "ADM-RVW-EX-02",
    title: "The Review stage, reviewers and the final sign-off",
    reader: "admin",
    area: "reviews",
    kind: "explainer",
    summary:
      "The course builder's Review stage is where the designer follows a review round by round: who is reviewing, what each has said, the questions to ask them, and, where the site asks for one, the final approver who signs a version off.",
    paragraphs: [
      "**Review and sign-off** in Settings sets one rule for every course on the site: **No review needed**, **A review** (every reviewer approves the version before it is published) or **A review and a final sign-off** (every reviewer approves, then one named final approver signs the version off before **Publish** opens). The site checks the rule again whenever anyone publishes. The **Review** stage says which rule applies, and **See the rule** sets out all three.",
      "**Rounds** lists each round with when it was sent, how it ended and how many of its comments are done, and shows where the latest has got to: sent, reviewing, back with you, then the next round or the sign-off. Under **Reviewers for this course** the course is sent for review with its reviewers, a **Brief for reviewers**, a date to review by and, where the rule asks for one, the **Final approver**.",
      "**Round 1 · by reviewer** has a card for each reviewer with how far they have got, their verdict and their comments as a conversation. **Remind** emails them that the round is waiting; **Replace** passes their part to someone else, who picks up their comments and the pages they checked; **Withdraw** takes them off the round and tells them it is no longer needed, keeping their comments. Each asks first. **Ask a question** on a comment adds a question that waits in the tray above the cards; **Send to** sends a reviewer all of yours in one message, and they answer beside each comment, even after their round has come back. A comment is resolved when you change the place it is about, or with **Resolve**.",
      "**Claude for this review**, turned on by the designer, lets their own Claude summarise the round: points raised twice, disagreements, what it can fix from the sources and what to ask. Claude prepares the summary, and the sign-off brief, as changes you check and save; nothing is added until you save it. **Sign-off brief** is what they read on their page; change it as you like.",
      "Reviewers can review **The whole course** on one page, with a **Comment** button on every item, or step through it with **Preview as a learner**. **Finish my review** beside their verdict sends it, after asking first. A reviewer can turn on their own Claude for the review they are on: it reads only that review, and drafts comments they keep or discard. What they ask it stays in their Claude app.",
      "The final approver gets one page, **Final sign-off**: whether the version is ready, the sign-off brief, links to the course, what changed and the review record, each round's verdicts, then **Sign off** or **Send back with a note**, which returns the course to its designer as a draft. Someone who designs and reviews a course, or signs it off, switches between their roles from **You're the**.",
    ],
  },
  {
    id: "ADM-RPT-RF-01",
    title: "The reports and what their columns mean",
    reader: "admin",
    area: "reports",
    kind: "reference",
    summary:
      "Reports has four reports of its own, each a tab at the top of the page. Point at a column's name to see what it means; the spreadsheet and Download for AI have the same columns.",
    paragraphs: [
      "**Overview** gives each course's figures within the filters: **Enrolled** (active, completed or left; not removed), **Not started**, **In progress** (including people due soon), **Completed**, **Overdue** (past their due date and not completed), **Completion** (completed as a share of enrolled), **Average exam score** (the mean of each person's latest exam score) and **Pass rate** (the share of people who handed in an exam and passed it at least once). The totals for all courses are shown above the table.",
      "**Learners** has one row for each person on each course: their name, email and groups, the course, **Status** (Not started, In progress, Due soon within 7 days, Overdue, Complete or Left), **Progress** (required items done as a share of all required items), the dates they were enrolled, are due and completed, their latest exam score and whether it passed, how many attempts they handed in, the certificate number once issued, the CPD hours once completed and the **Course version** they are taking.",
      "**Exam results** has one row for each handed-in exam attempt: the person, their groups, the course and exam, which attempt it was, when it was handed in, the score, whether it passed, whether **Time ran out** and the **Time taken** in minutes.",
      "**Results by topic** shows, for one exam, the average score in each topic for everyone and then for each group, as points scored out of points available. Choose the exam first. **Compare** shows the rows by group, by learner or by the answers to a choice list profile field, **Show by** switches from topics to learning outcomes, and **Attempts** counts each person's latest, each person's best or every attempt. Each cell's colour shows how far it is above or below the pass mark, and a line above the table names the weakest topic.",
      "On the other three reports the filters are **Course**, **Group**, **From** and **To**; on **Overview** and **Learners**, **Dates are** chooses whether the dates are when people were enrolled or when they completed. **Learners** and **Exam results** also have **Search** by name or email and, when the site has profile fields that are not personal, a **Profile field** filter and a column for each such field; **Learners** adds **Status**. Select **Apply** to use them.",
      "**Exam integrity** opens the integrity report, and an add-on that is switched on may add reports of its own as further tabs. People see Reports when their user type includes seeing reports.",
    ],
  },
  {
    id: "ADM-RPT-HT-02",
    title: "Set up certificates",
    reader: "admin",
    area: "reports",
    kind: "howto",
    summary:
      "Choose who signs the certificates, which courses give one and how long they last. A certificate is issued when someone completes a course that gives one, with a number anyone can check on the site.",
    paragraphs: [
      "Each certificate shows your logo and colour, the learner, the course, the date they completed it, the CPD hours if the course has any, their organisation (their first group, in alphabetical order) and a code to scan that opens the check page. The learner, course, date, CPD hours, organisation and expiry date are fixed when it is issued; the look and the signer are the current ones each time it is downloaded, so changing who signs changes certificates already issued too. The rest of a certificate's wording cannot be changed.",
      "A certificate expires only when its course says how long certificates last. One issued before that was set has no expiry date, and keeps none unless it is issued again.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Site and branding** under Settings. Under **Certificates**, enter who signs them in **Signed by** and **Their role**. You can add a picture of the signature too. Leave **Signed by** blank for no signature.",
        within: { role: "region", name: "Certificates" },
        do: [
          { go: "/admin/settings" },
          { fill: { label: "Signed by", value: "Priya Shah" } },
          { fill: { label: "Their role", value: "Head of Learning" } },
        ],
        see: { role: "region", name: "Certificates" },
        shot: "The certificate settings, with a preview of a certificate",
      },
      {
        say: "Select **Review and save**, check the changes listed under **Changes** and select **Save 2 changes**.",
        do: [
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 2 changes" } },
        ],
        see: { text: "Site and branding saved." },
      },
      {
        say: "For each course, open it from **Courses**. On **Design**, under **Settings** on the left, open **Certificate**: choose **Standard certificate**, or **None** for a course that gives none. To make its certificates expire, enter a number of months in **Certificate validity (months)**; leave it blank and they never expire. It counts for certificates issued once you publish the course again. The CPD hours come from **Edit course home**.",
        do: [{ go: "/admin/courses/{course:Data Protection Basics}?stage=design" }],
        see: { text: "Certificate" },
      },
    ],
  },
  {
    id: "ADM-RPT-HT-03",
    title: "Connect another learning tool to the record store",
    reader: "admin",
    area: "reports",
    kind: "howto",
    summary:
      "The site keeps its own xAPI record store. Give another learning tool a connection so it can send its records here or read them, and, if you want, send a copy of every new record to your organisation's own record store.",
    paragraphs: [
      "Records about people on the site are linked to them by their email address. A connection can be ended at any time: choose it in the **Connections** list and end it from the panel beside the list. It stops working straight away and cannot be restarted, so you would make a new one.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Integrations** under Settings, then **Set up** under **Learning record connections** (**Manage** once something is set up).",
        do: [{ go: "/admin/integrations" }],
        see: { role: "region", name: "Learning record connections" },
      },
      {
        say: "Select **Connect a learning tool**, above the list of connections (or in its place while there are none).",
        do: [
          { go: "/admin/xapi-connections" },
          { click: { role: "button", name: "Connect a learning tool" } },
        ],
        see: { role: "dialog", name: "Connect a learning tool" },
      },
      {
        say: "Give the connection a **Name**, such as the tool it is for. Leave **May send records here** on, switch on **May read every record kept here** only if the tool needs to read them, and select **Make the connection**.",
        within: { role: "dialog", name: "Connect a learning tool" },
        do: [
          { fill: { label: "Name", value: "Practice simulator" } },
          { click: { role: "button", name: "Make the connection" } },
        ],
        see: { text: "Copy the secret now" },
        shot: "A new connection, with the record store's address, its key and its secret",
      },
      {
        say: "Copy the **Record store address (endpoint)**, the **Key (username)** and the **Secret (password)** into the other tool. The secret is shown only once.",
        do: [],
        see: { role: "region", name: "Connections" },
      },
      {
        say: "To send a copy of every new record to another record store, fill in **The other record store's address (endpoint)**, which starts with https://, **The key it gave you** and **The secret it gave you** under **Forward a copy to another record store**. Switch on **Forward a copy of every record** and select **Save the forwarding settings**. Records are still kept here if it cannot be reached.",
        within: { role: "region", name: "Forward a copy to another record store" },
        do: [
          {
            fill: {
              label: "The other record store's address (endpoint)",
              value: "https://records.northfield.example/xapi/",
            },
          },
        ],
        see: { role: "button", name: "Save the forwarding settings" },
      },
    ],
  },
  {
    id: "ADM-RPT-EX-01",
    title: "Learning records: what the list shows",
    reader: "admin",
    area: "reports",
    kind: "explainer",
    summary:
      "Learning records is a step-by-step record of what people did inside cmi5 and xAPI courses and in other learning tools connected to the site: who did what, and when. Use it to check what someone did in a course, or for an audit.",
    paragraphs: [
      "Type a name or email address in the search box, choose a course and what happened (such as Started, Completed, Passed or Answered) in the lists beside it, then select **Show**. Dates, with **From** and **To**, are under **Filters**. Previews and test runs are left out unless you tick **Include previews and test runs**, also under **Filters**.",
      "**How questions were answered** lists each question people answered, hardest first, with how many answers there were, from how many people and the share that were right. **Records** lists every record, newest first: when, who, what happened, to what, the result and where it came from: a course on this site, a connection (by its name) or the site itself.",
      "**Download as a spreadsheet** and **Download for AI (JSON)**, at the top of the page, give the records that match the filters, up to 50,000. Other tools send their records to the site through a connection made under Settings, Integrations, Learning record connections.",
    ],
  },
  {
    id: "ADM-MSG-HT-01",
    title: "Change an email's wording, or switch it off",
    reader: "admin",
    area: "messages",
    kind: "howto",
    summary:
      "Every email the site sends is listed under Notifications and email log, with when it is sent and whether people can turn it off. Change what an email says, when it is sent, or whether it is sent at all.",
    paragraphs: [
      "The switch beside each email switches it on or off. Nothing is saved straight away: a changed email is marked with a dot, a bar at the bottom of the page counts the changes, and **Review and save** lists each one in words under **Changes**, with **Put back** beside it, before you select **Save**, which says how many changes it saves. The sign-in link is always sent. Each saved change is listed in Change history and can be undone.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Notifications and email log** under Messages, then **Edit** beside the email, for example **Exam result**.",
        do: [{ go: "/admin/notifications" }, { click: { role: "link", name: "Edit Exam result" } }],
        see: { role: "heading", name: "Exam result" },
      },
      {
        say: "Change the **Subject** or the **Message**. Choose one of the details listed under the message, such as the course's title, to put it where the cursor is; each person's own details are filled in. The sample email under the wording shows the change as you type. To stop it being sent, switch off **Send this email** under **When it is sent**. Select **Review and save**.",
        do: [
          { fill: { label: "Subject", value: "Your result for {exam} in {course}" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Nothing changes for anyone until you save" },
        shot: "An email's wording, with the change listed and the sample email",
      },
      {
        say: "Check the change listed under **Changes**, then select **Save 1 change**. **Put back the original wording** puts the wording it came with back in the form, to check and save in the same way.",
        do: [{ click: { role: "button", name: "Save 1 change" } }],
        see: { text: "Exam result saved." },
      },
      {
        say: "To put it back as it was, select **Undo**. To see the email as people get it, select **Send me a test**: it goes to your own address.",
        do: [
          { click: { role: "button", name: "Undo" } },
          { click: { role: "button", name: "Send me a test" } },
        ],
        see: { text: "A test has been sent to" },
      },
    ],
  },
  {
    id: "ADM-MSG-HT-02",
    title: "Find an email in the log and send it again",
    reader: "admin",
    area: "messages",
    kind: "howto",
    summary:
      "The email log keeps every email the site has sent for 12 months: whether it was sent, is waiting, failed or was not sent, and why. Send one again from it.",
    paragraphs: [
      "A failed email is tried again as it was; an email that was sent is sent again as a new copy, to the person's current address. Sign-in emails are logged without their link and cannot be sent again. **Daily limit**, on the list of emails, sets the most automatic emails sent in a day, saved with **Review and save** like the emails' switches; sign-in links are never held back.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Notifications and email log** under Messages, then **Email log**.",
        do: [{ go: "/admin/notifications" }, { click: { role: "link", name: "Email log" } }],
        see: { role: "region", name: "Email log" },
      },
      {
        say: "Type a name or email address in the search box, select **Filters** to choose a status, an email, a group or a period, and select **Show**.",
        do: [
          { fill: { label: "Search by name or email", value: "priya.shah@northfield.example" } },
          { click: { role: "button", name: "Filters" } },
          { click: { role: "button", name: "Show" } },
        ],
        see: { role: "region", name: "Email log" },
        shot: "The email log, searched for one person",
      },
      {
        say: "Choose an email in the list to see, beside the list, what happened to it, the likely cause of a problem and the email as sent, then select **Send again**. To send several, tick them in the list and select **Send again** beside it.",
        do: [
          { click: { role: "link", name: "Exam result: Sample course" } },
          { click: { role: "button", name: "Send again" } },
        ],
        see: { text: "1 email is being sent again." },
      },
    ],
  },
  {
    id: "ADM-HLP-HT-03",
    title: "Write Help's common questions",
    reader: "admin",
    area: "help",
    kind: "howto",
    summary:
      "Common questions appear on the Help page, and in the Help panel beside the kind of page you choose; those for **Anywhere** are shown beside pages that have none of their own. Add up to 30, each with its answer.",
    as: "admin",
    steps: [
      {
        say: "Select **Help** under Settings. Under **Common questions**, each question has its **Question**, its **Answer** and **Show in the Help panel on**: the kind of page it is shown beside, such as **Courses**, or **Anywhere**.",
        do: [{ go: "/admin/help" }],
        see: { role: "heading", name: "Common questions" },
      },
      {
        say: "Change a question or its answer where it is. For a new one, select **+ Add a question** at the end of the list and fill it in; **Remove question** takes one out.",
        within: { role: "region", name: "Common questions" },
        do: [{ fill: { label: "Question", value: "How do I sign in to the academy?" } }],
        see: { role: "button", name: "+ Add a question" },
        shot: "A common question with its answer, on the Help settings page",
      },
      {
        say: "Under **First visit** you can also switch on **First-visit tour**, a short tour of the menu, shown once to each person when they first open their home page or a course. Select **Review and save**, check the change listed under **Changes** and select **Save 1 change**. Learners see it straight away, and the page offers **Undo**.",
        do: [
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Help saved. Learners see the new help straight away." },
      },
    ],
  },
  {
    id: "ADM-HLP-HT-04",
    title: "Switch the getting-started courses off",
    reader: "admin",
    area: "help",
    kind: "howto",
    summary:
      "Every new site has two getting-started courses, made from the guides: one for learners in the catalogue and one for administrators. Switching them off hides them and keeps everyone's progress.",
    as: "admin",
    steps: [
      {
        say: "Select **Help** under Settings and find **Getting-started courses** under **First visit**.",
        do: [{ go: "/admin/help" }],
        see: { role: "region", name: "First visit" },
        shot: "The getting-started courses switch on the Help settings page",
      },
      {
        say: "Switch off **Getting-started courses**, select **Review and save**, check the change listed under **Changes** and select **Save 1 change**. The courses are hidden straight away.",
        do: [
          { click: { role: "switch", name: "Getting-started courses" } },
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Help saved. Learners see the new help straight away." },
      },
      {
        say: "To bring them back, switch it on again, select **Review and save** and **Save 1 change**. Everyone's progress is still there.",
        do: [
          { click: { role: "switch", name: "Getting-started courses" } },
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Help saved. Learners see the new help straight away." },
      },
    ],
  },
  {
    id: "ADM-HLP-QA-01",
    title: "What does Send feedback send to Kanati?",
    reader: "admin",
    area: "help",
    kind: "answer",
    summary:
      "Only what the page lists before you send: what it is (a bug, a problem or an idea), your words, the page it is about and a screenshot if you add them, your email address if you leave **Kanati can reply to me at** ticked, the site's address, the version of Kanati LMS and your browser. Nothing else from the site is sent: no learners, courses or settings. Whoever hosts the site can switch it off, and the page then gives an email address to write to instead.",
  },
  {
    id: "ADM-STA-EX-01",
    title: "The dashboard and Actions",
    reader: "admin",
    area: "start",
    kind: "explainer",
    summary:
      "The dashboard is the first page of administration. The middle of the page shows how the site is doing: a picture of this month day by day, tiles of key figures, then courses, groups and recent activity. What needs you is in a panel on the right. Each person sees the parts their user type allows.",
    paragraphs: [
      "**Actions** is the panel on the right, with a count of things to do, most urgent first. Select a row to see its detail under the list, with its actions at the foot of the panel: people overdue on courses, deadlines in the next week with people still to remind, exam attempts flagged for a check, requests to delete an account, certificates expiring in the next 30 days, courses waiting for your review, emails that failed to send, a new version of Kanati LMS, add-ons that have been withdrawn and help requests waiting to be answered. **Getting the site ready** lists the steps left before the site is ready, the next one as a button. With nothing to do it says **Nothing needs you right now.** **Show or hide Actions**, at the right of the top bar, folds the panel away and keeps the count on the button. On a phone the panel comes after the page.",
      "With the people overdue showing, you can tick people and select **Remind them**, which shows the overdue email before it is sent, or **Email their group leads**, which sends each lead their group's summary now. You can also give them a new due date 7, 14 or 30 days from today with **Set the new due date**.",
      "A help request shows in the panel with the person's message and a box to reply in: **Send reply** sends it without leaving the dashboard, and they get it by email and in their notifications. **Open the request** opens its own page, where you can see every message and close it. With several waiting, choose one from the list.",
      "With a deadline showing, the panel lists who has not started and who is part-way through. **Remind the 2 who have not started** (with however many there are) sends those who have not started the Due soon email, and **Remind all 8 still to finish** sends it to everyone still to finish; each shows the email first. Anyone reminded about the course in the last day, by you or automatically, is left out, and so is anyone who has turned these emails off.",
      "The picture at the top draws a figure for each day of this month up to today. **Activity**, **Finished** and **Time** switch it between people active, courses finished and hours spent learning. Today is marked, and the deadlines coming up are on the same line, each with how many people are due and when; people overdue are marked in red. Select a deadline to see who it is for in the panel on the right. **The figures as a table** gives every day's figures in words.",
      "The tiles under it hold the key figures: active learners, courses finished, courses under way, exams passed first time, time spent learning and people active each day for five weeks. Select a tile, a topic or a day to see its breakdown in the panel on the right, with a button to the report or page it comes from.",
      "Under the tiles are the courses with the most learners, who is on track, the groups furthest behind (select one to see its overdue people), the latest courses started and finished, and recent changes, which you can undo.",
    ],
  },
  {
    id: "ADM-STA-EX-02",
    title: "Finding your way round the site",
    reader: "admin",
    area: "start",
    kind: "explainer",
    summary:
      "The menu down the left holds your own learning first, then your group if you manage one, then Administration. The top bar names the page you are on, with a way back to the page above it.",
    paragraphs: [
      "Administration is in headings: Dashboard, People, Courses, Reports, Messages, Settings and Records. Each opens to show its pages, except Settings, which is one item: each Settings page lists the others beside it. You see only the pages your user type allows. A number beside an item means something is waiting for you, such as new help requests. **Show or hide the menu**, at the left of the top bar, hides the menu or brings it back.",
      "The top bar shows the page's name and its main actions, with search, your notifications and Help. On a page with guides of its own, Help is **Help for this page** and opens those guides beside the page. **Need help?**, at the foot of every page, does the same.",
      "Before the page's name in the top bar, the arrow and the name of the page above it take you up one step: from a person to **People**, from a Settings page to **Settings**. It always leads to the same place, wherever you came from. On a phone it is above the page.",
      "Your name, at the foot of the menu, opens the account menu: your profile, account settings, notification preferences, language, accessibility settings, privacy and your data, **Appearance** and **Sign out**. **Appearance** switches between light, dark and matching your device (**Auto**). On a phone the main places are in a bar along the bottom, and the account menu is at the top.",
    ],
  },
  {
    id: "ADM-SET-RF-01",
    title: "Site and branding settings",
    reader: "admin",
    area: "settings",
    kind: "reference",
    summary:
      "Every setting on **Site and branding** under Settings: the site's name and logo, its colour, the sign-in page, emails, certificates, file storage, and its version and updates.",
    paragraphs: [
      "Each setting is a row in its group, and each group ends with a preview that changes as you type. A setting you change is marked with a dot, and a bar at the bottom of the page counts the changes not saved, with **Discard** to put them all back. Select **Review and save** to see each change listed in words under **Changes**, with **Put back** beside it, then select **Save**, which says how many changes it saves. Each part you save is listed in the change history, where it can be undone, and the page offers **Undo** straight away. **See it as a learner** opens the site as learners see it.",
      "**Name and logo.** **Site name** is shown at the top of the menu, in the browser tab, in emails and on certificates. **Web address** is set when the site is installed and cannot be changed here. **Logo** takes a PNG, JPEG or WebP of up to 1 MB; square works best. **Logo description** is what screen readers read aloud, usually the organisation's name. **Browser tab icon** takes a square PNG of up to 200 KB. **Use the logo as the browser tab icon** is used when there is no browser tab icon of its own; otherwise the Kanati mark is shown.",
      "**Colour.** One **Main colour** fills the main buttons, colours links, icons and the icon of the place you are in the menu, colours courses that have no colour of their own, and faintly tints the side menu. The top bar and the page stay neutral on every site. Choose a ready-made colour, pick one, or type a colour code; **Reset to default** brings back the Kanati blue. **Readability** checks the words on buttons, links and icons in light and dark against WCAG 2.2 AA, and a colour that neither white nor near-black words can be read on is refused.",
      "**Sign-in page.** **Welcome heading** and **Welcome text** sit on a card over the **Background picture**: landscape, at least 1,200 pixels across, up to 5 MB. Without a picture the card sits on a plain background. **Focal point** is the part of the picture that stays in view on every screen: click or drag on the picture, or use the arrow keys.",
      "**Emails.** **Sender name** is shown in people's inboxes; blank uses the site name. **Sender address** is the address emails come from; blank uses the site's own. The line under it says whether the address has been set up to send the site's email, and until it is, emails come from the site's own address. **Logo and colour in emails** off sends plain emails with a coloured button. Replies to the site's emails go to **Support email**.",
      "**Certificates.** Every certificate carries your logo, your colour and a check code. **Signed by** and **Their role** add who signs them; leave **Signed by** blank for no signature. **Signature** takes a picture of the signature, a PNG or JPEG at least 200 pixels across and up to 1 MB.",
      "**File storage.** **File storage your hosting plan includes** is how many GB of file storage your hosting provider's plan gives the site, as a number such as 10; leave it blank if you don't know. The group says how much the site's files take now. With it set, course designers see in the course builder's library how much of it their course uses and how much is left, warned when it is nearly full or over.",
      "**Version and updates.** **This site runs** gives the version, which is also at the foot of every page. **Newest version** says what the last check found; **Check now** looks straight away. **Check for new versions** is on unless you switch it off: once a day the site reads a public list of releases, which carries nothing about the site's people or settings, and a newer version appears on the dashboard under **Actions**.",
    ],
  },
  {
    id: "ADM-SET-HT-02",
    title: "Use your own words with Labels",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "Change the site's main words to your organisation's own, such as Department for Group, across the menus, pages, lists and reports.",
    paragraphs: [
      "Labels covers six words: group, group lead, learner, course, certificate and exam. Your words show in the menus, page titles, lists, learners' pages, reports, guides and help hints. Emails keep the standard words; change an email's own wording on the Notifications page. Names people have typed, such as a group's name or a course's title, never change.",
      "Give a word for one and a word for many, or leave both blank for the standard word. Each word can be up to 40 characters. Under **How it reads**, a sample sentence shows your words as you type them. **Back to standard words** empties every word; the emptied words are listed as changes for you to check before you save.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Labels** under Settings. Under a standard word, type your word for one and your word for many, then select **Review and save**.",
        do: [
          { go: "/admin/labels" },
          { fill: { label: "Your word for one group", value: "Department" } },
          { fill: { label: "Your word for many groups", value: "Departments" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Nothing changes for anyone until you save" },
        shot: "Labels, with the new words, the sample sentence and the changes listed before saving",
      },
      {
        say: "Check the changes listed under **Changes** and the sample sentence, then select **Save 2 changes**. The new words show across the site straight away, and the change is listed in the change history.",
        do: [{ click: { role: "button", name: "Save 2 changes" } }],
        see: { text: "Labels saved. The new words show across the site." },
      },
      {
        say: "To go back, select **Undo**, or undo the change later from the change history.",
        do: [{ click: { role: "button", name: "Undo" } }],
        see: { text: "Undone. The labels are back to how they were." },
      },
    ],
  },
  {
    id: "ADM-SET-EX-01",
    title: "How add-ons work",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "An add-on is a feature made outside Kanati LMS that adds something to named places in the site, such as a page, a dashboard panel or a report. It is switched off until you switch it on.",
    paragraphs: [
      "Add-ons are built into a site when it is installed or updated: each one is put in the site's add-ons folder, checked and built in. A running site never fetches code, so nothing can be added from the **Add-ons** page. To add a published add-on, use the **Catalogue** tab: it is added with a guided update and arrives switched off.",
      "**Add-ons and skins** under Settings lists every add-on built into the site, under **On this site**, with what it adds and a switch. An add-on that does not work with the version the site runs cannot be switched on, and says why.",
      "Switching one on goes by way of its own page. Select its switch, or open it and select **Switch on**: **Check before switching on** lists exactly the access it will get, what it adds and anything it sends off the site. Select **Switch on** followed by its name to confirm. An add-on gets only the access it asks for. It can never see exam answers, the audit log, sign-in details, notes or the site's settings, and it can contact only the addresses it names. Anything it sends off the site is listed in your privacy notice while it is switched on.",
      "An add-on with settings of its own shows them under **Its settings** on its page. A setting you change is marked with a dot and counted in a bar at the bottom of the page; select **Review and save** to see each change listed in words under **Changes**, then select **Save**, which says how many changes it saves. The page offers **Undo** straight away. They can be changed whether it is on or off.",
      "**Switch off** takes away what it added straight away. Switching on, switching off and every change to its settings are listed in the change history and can be undone. To take an add-on off the site altogether, switch it off and have it taken out with a guided update.",
    ],
  },
  {
    id: "ADM-SET-EX-02",
    title: "Add-ons and skins from the catalogue",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "The **Catalogue** tab of Add-ons lists the add-ons and skins Kanati has checked and published, and those sent in that are waiting for review.",
    paragraphs: [
      "The site reads the list of published add-ons once a day, with its check for new versions, while **Check for new versions** is on in Site and branding. Opening the page reads nothing new; **Check now** reads the list straight away.",
      "**Verified** means Kanati has reviewed the add-on or skin and published it with its seal, so a site can add it. **Community** means it has been sent in and passed Kanati's automatic checks (security, accessibility, licence and working with this version) but is waiting for Kanati's review. No site can add it until it is marked Verified. The catalogue opens with **Verified only** ticked; untick it to see the others.",
      "Each card says whether it works with this site, is already on it, or won't work with the version the site runs. Its page shows what it adds, what it needs, anything it sends off the site, the checks it passed and its versions.",
      "A skin holds no code. **Add to this site** shows **Check before adding**; select **Add to Skins** and it is checked and added straight away. It changes nothing until you choose it on the **Skins** tab and save.",
      "An add-on with code is added with a guided update, because a running site never loads code. **Add to this site** gives the words to ask Claude in the folder the site was installed from, with **Copy the words**. Claude downloads it, checks Kanati's seal, puts it in the site's add-ons folder and updates the site with a backup first. It arrives switched off, and you check its access on its own page before you switch it on.",
    ],
  },
  {
    id: "ADM-SET-HT-03",
    title: "Choose a skin",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "A skin sets the site's surfaces, shapes, type and shadows. Your colour, logo and words from Site and branding stay on top of any skin.",
    paragraphs: [
      "Every skin works in light and dark. Kanati Glass is the standard look. A skin that is not readable with your main colour cannot be chosen, and says why. To add a skin of your own, select **How to make a skin**, then **Add a skin file**; the file is checked straight away and refused, with the reason, if its words or edges would be hard to read.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Add-ons and skins** under Settings, then the **Skins** tab. Under **Choose a skin**, select a skin: the whole page shows it straight away, and **Readability with your colour** shows its checks in light and dark.",
        do: [{ go: "/admin/add-ons/skins" }],
        see: { role: "region", name: "Choose a skin" },
        shot: "Skins, with each skin drawn as a small window and the readability checks below",
      },
      {
        say: "A skin other than the one the site uses is marked as a change not saved. Select **Review and save** to see it listed under **Changes**, then select **Save 1 change** to use it. Everyone sees it the next time a page opens, and the page offers **Undo** straight away; it is also in the change history. Leaving the page without saving asks first, and keeps the skin the site has now.",
        see: { text: "The skin the site uses" },
      },
    ],
  },
  {
    id: "ADM-SET-EX-03",
    title: "The Integrations page",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "**Integrations** under Settings shows everything the site connects to, as tiles, each named in plain words with its known technical term under it.",
    paragraphs: [
      "Each tile says what it does and how it stands: **On**, **Off** or **Action needed** when something needs your attention. Its button opens the page where it is set up: **Set up** before it has been set up, and **Manage** after. Everything is off until you set it up and switch it on. Changes to settings are listed in the change history, where they can be undone, and keys in the audit log. You see only the tiles your user type may open.",
      "**Set up on this site** holds **Learning record connections**: sending a copy of every learning record to your organisation's own learning record store, or letting other learning tools send theirs to this site.",
      "**AI: two different ways to use it** holds two tiles. **AI built into this site** holds one key from your organisation, which pays Anthropic for each request made with it; it is off until you add a key. Today the key is used only to check it, with **Test the connection** on its page. **Your own Claude app** lets each member of staff use the Claude app they already have to work with this site, signed in as themselves and paid for by their own Claude plan, with nothing to pay on the site.",
      "Neither is needed: the site works fully without AI, and switching one on does not switch on the other. Either way, AI can only do what the signed-in person may do, and every change it proposes is shown to them before it is saved.",
    ],
  },
  {
    id: "ADM-INS-QA-01",
    title: "What does Install statistics send, and how do I switch it off?",
    reader: "admin",
    area: "install",
    kind: "answer",
    summary:
      "Once a week the site can send Kanati a short report of counts and versions, with sizes in bands and never a name, email address, course title, anything typed or any key; **See exactly what is sent** on **Install statistics** under Settings shows the next report in full. To stop it, switch off **Send install statistics**, select **Review and save** and then **Save 1 change** (the first time, **Confirm these choices** saves the switches as they are). **Share more**, off unless you switch it on, adds how quickly pages answered and how many errors of each kind there were.",
  },
  {
    id: "ADM-INS-EX-01",
    title: "New versions and updating your site",
    reader: "admin",
    area: "install",
    kind: "explainer",
    summary:
      "How the site tells you a new version of Kanati LMS is out, how it is updated and how to go back.",
    paragraphs: [
      "While **Check for new versions** is on in **Site and branding**, under **Version and updates**, the site reads a public list of releases once a day. It sends nothing about the site's people or settings, and switching Install statistics off never stops it. **Check now** looks straight away.",
      "When a newer version is released, people who can change settings see it on the dashboard under **Actions**, with each new version's date and notes. A version with an urgent security fix is marked as one.",
      "For a site installed with the Kanati installer, select **Update now**, on the dashboard or in **Version and updates**. A Kanati page opens in a new tab: sign in there with the email you installed with, or the site's first administrator's, and the code it emails you, then connect your hosting again when it asks. Kanati backs up the site, updates it, checks it, puts the old version back if anything goes wrong, and then withdraws its access. You do not need Claude for it. For a site you installed yourself, ask Claude in the folder the site was installed from: \"Update Kanati LMS\". Claude backs up the site first, and puts the old version back if anything goes wrong.",
      "After an update made this way, **Version and updates** offers **Go back to the previous version**. It opens the same Kanati page, puts the version before back and keeps your data as it is, so nothing entered since is lost.",
    ],
  },
  // Order matters for the screens check: ADM-SEC-HT-06 undoes the newest change in Change history, which is the
  // one ADM-SEC-HT-05 has just saved.
  {
    id: "ADM-SEC-RF-01",
    title: "Sign-in and sessions settings",
    reader: "admin",
    area: "security",
    kind: "reference",
    summary:
      "Every setting on **Sign-in and sessions**, under Settings: how long people stay signed in, how long a sign-in link works, who must also give a code from an authenticator app, who can get a link and how long sign-in records are kept.",
    paragraphs: [
      "**Staying signed in.** **Learners stay signed in for** and **Staff stay signed in for** set how long a sign-in lasts: from 1 day to 30 days for learners (30 days on a new site) and from 1 hour to 12 hours for staff (12 hours). **Sign learners out after no activity** signs a learner out when they have not used the site for that long, and **Never** turns this off, as it is on a new site. **Sign staff out after no activity** is 5 to 30 minutes (30 minutes on a new site). Staff means anyone whose user type has administration rights, including group managers. Shorter times are safer on shared computers.",
      "**Sign-in links.** **A sign-in link works for** 5 or 10 minutes (10 minutes on a new site), and each link works only once.",
      "**Multi-factor authentication (MFA).** People also type a six-digit code from an authenticator app on their phone after the emailed link, or use a passkey. Every user type with administration rights, including group managers, always has it: those switches are on and can't be turned off. For any other user type, switch it on here. The guide on turning it on for a user type says what happens next.",
      "**Who can get a sign-in link.** With **People can sign themselves up** off, only people added by an administrator, a group manager or an import can get a link. Switched on, it shows two more settings: anyone whose email address is at one of the **Email domains for self sign-up** gets a link and an account as a learner, and **They become learners in this group** puts them in a group. Everyone else is told to ask their administrator.",
      "**Records.** **Keep sign-ins and learning time for** sets how long the sign-in history and the daily learning time are kept, from 3 months to 10 years (2 years on a new site). Older records are deleted automatically, so say so in your privacy notice.",
      "A setting you change is marked with a dot, and a bar at the bottom of the page counts the changes not saved, with **Discard** to put them all back. Select **Review and save** to see each change listed in words under **Changes**, with **Put back** beside it, then select **Save**, which says how many changes it saves. Every saved change is listed in **Change history**, where it can be undone, and the page offers **Undo** straight away.",
      "**Signed in now** shows how many people are signed in, on how many devices. **Sign everyone out (except you)** asks you first; select **Sign everyone out** to sign out everyone else; they each need a new emailed link.",
    ],
  },
  {
    id: "ADM-SEC-HT-02",
    title: "Choose how long people stay signed in",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Set how long a sign-in lasts for learners and for staff, and when people are signed out for not using the site.",
    as: "admin",
    steps: [
      {
        say: "Select **Sign-in and sessions** under Settings. Under **Staying signed in**, choose how long learners and staff stay signed in, for example 14 days in **Learners stay signed in for**, and when each is signed out for not using the site.",
        do: [
          { go: "/admin/sign-in" },
          { choose: { label: "Learners stay signed in for", option: "14 days" } },
        ],
        see: { role: "region", name: "Staying signed in" },
        shot: "Sign-in and sessions, with how long learners and staff stay signed in",
      },
      {
        say: "Select **Review and save**. Check the change listed under **Changes**, then select **Save 1 change**. The change is listed in **Change history**, where it can be undone.",
        do: [
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Sign-in and sessions saved." },
      },
    ],
  },
  {
    id: "ADM-SEC-HT-03",
    title: "Let people sign themselves up",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Let people with an email address at your organisation's domain get a sign-in link without being added first. They join as learners.",
    paragraphs: [
      "Someone who signs themselves up is asked their name the first time and accepts the terms like everyone else. Their email address must be at one of the domains exactly; anyone else is told to ask their administrator.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Sign-in and sessions** under Settings. Under **Who can get a sign-in link**, switch on **People can sign themselves up**. Enter your domains in **Email domains for self sign-up**, separated by commas, and choose a group under **They become learners in this group** if you want one. Then select **Review and save**.",
        do: [
          { go: "/admin/sign-in" },
          { check: { label: "People can sign themselves up" } },
          { fill: { label: "Email domains for self sign-up", value: "northfield.example" } },
          { choose: { label: "They become learners in this group", option: "North West team" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Nothing changes for anyone until you save" },
        shot: "Self sign-up switched on for one email domain, with the changes listed before they are saved",
      },
      {
        say: "Check the changes listed under **Changes** and select **Save 3 changes**. From now on, people at those domains can ask for a sign-in link on the sign-in page.",
        do: [{ click: { role: "button", name: "Save 3 changes" } }],
        see: { text: "Sign-in and sessions saved." },
      },
    ],
  },
  {
    id: "ADM-SEC-HT-04",
    title: "Turn on the second sign-in check (MFA) for a user type",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Ask people of chosen user types for a six-digit code from an authenticator app after the emailed sign-in link, so someone who gets into their email still cannot get into the site. User types with administration rights always have it.",
    paragraphs: [
      "The next time each of them opens a page, they set up their app: they scan a QR code, type a code and keep ten backup codes. From then on every sign-in asks for a code, or a passkey they have added in Account settings.",
      "Switching a user type off stops the code being asked for. Their app stays set up, so switching it on again asks for a code with no new set-up.",
      "If someone loses their phone and their backup codes, open their page under **People**, choose **Activity** and select **Reset MFA**, which shows once they have set up their app, then **Reset MFA** again in the box that asks you first. They set up their app again at their next sign-in, and the reset is recorded in the audit log.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Sign-in and sessions** under Settings. Under **Multi-factor authentication (MFA)**, switch on each user type that should give a code, for example **Learner**. The user types with administration rights are already on.",
        do: [{ go: "/admin/sign-in" }, { check: { label: "Learner" } }],
        see: { text: "When you switch a user type on" },
        shot: "Multi-factor authentication switched on for learners",
      },
      {
        say: "Select **Review and save**, check the change listed under **Changes** and select **Save 1 change**.",
        do: [
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Sign-in and sessions saved." },
      },
    ],
  },
  {
    id: "ADM-SEC-RF-02",
    title: "Data retention settings",
    reader: "admin",
    area: "security",
    kind: "reference",
    summary:
      "**Data retention**, under Settings, sets how long each kind of record is kept before it is deleted automatically. The clear-out runs every hour, and each one that deletes anything is recorded in the audit log.",
    paragraphs: [
      "The starting values are suggestions only: set your own to match your privacy notice. Each period can be 6 months, or 1, 2, 3, 5, 6, 7 or 10 years, or **Keep**, which never deletes that kind of record.",
      "**Learning records and certificates**: courses, progress, results and certificates, counted from the person's last activity on each course, so someone still working on a course keeps their record. 6 years on a new site.",
      "**Accounts not used**: deactivated people who have not signed in since, deleted with their records. Anyone still active is never removed this way. 2 years on a new site.",
      "**Email log**: every email sent, with its tries. It has no **Keep**, as the log must be cleared out. 1 year on a new site.",
      "**Exam answers**: the questions drawn, each answer and what was recorded during the exam. The result and score stay, so records and reports still show who passed. 6 years on a new site.",
      "**Review comments**: comments on draft courses, counted from the end of their review round. Kept on a new site.",
      "**Audit log**: administrative actions. 7 years on a new site.",
      "**Sign-ins and learning time** are set on **Sign-in and sessions**, under **Records**, and shown here.",
      "**Next clear-out** says what the next clear-out, within the hour, would delete with the periods saved now, and **See what will go** lists it. A shorter period deletes records for good: undoing the change puts the period back but cannot bring deleted records back.",
    ],
  },
  {
    id: "ADM-SEC-HT-05",
    title: "Change how long records are kept",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Choose how long the site keeps each kind of record, such as the email log, before the hourly clear-out deletes it.",
    as: "admin",
    steps: [
      {
        say: "Select **Data retention** under Settings. Choose a new period for each kind of record you want to change, for example 2 years for **Email log**, then select **Review and save**.",
        do: [
          { go: "/admin/retention" },
          { choose: { label: "Email log", option: "2 years" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Email log: 1 year becomes 2 years" },
        shot: "Data retention, with the change listed before it is saved",
      },
      {
        say: "Check the change listed under **Changes** and select **Save 1 change**. The next clear-out uses the new periods, and the change is listed in **Change history**.",
        do: [{ click: { role: "button", name: "Save 1 change" } }],
        see: { text: "Data retention saved. The next clear-out uses the new periods." },
      },
    ],
  },
  {
    id: "ADM-SEC-HT-06",
    title: "Undo a change",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Put a setting or another change back to how it was, from **Change history**. Undoing is itself recorded as a change.",
    paragraphs: [
      "**Change history** lists the 50 most recent changes, newest first. Each says what was changed, when and who made it, and whether Claude prepared it. You see the changes your user type lets you make.",
      "If the same thing has been changed again since, undo the later change first. A few changes, such as adding a course source, cannot be undone from here.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Change history** under Records. Find the change you want to put back.",
        do: [{ go: "/admin/history" }],
        see: { role: "button", name: "Undo this change" },
        shot: "Change history, newest change first",
      },
      {
        say: "Select **Undo this change** beside it, or choose the change to see every line of it first and undo it from there. The earlier value comes back straight away, and the undo is listed at the top marked (undo).",
        do: [{ click: { role: "button", name: "Undo this change" } }],
        see: { text: "Undone." },
      },
    ],
  },
  {
    id: "ADM-SEC-EX-01",
    title: "The audit log",
    reader: "admin",
    area: "security",
    kind: "explainer",
    summary:
      "The **Audit log**, under Records, is the site's record of administrative actions: what was done, to whom, when and by whom.",
    paragraphs: [
      "It shows the most recent 100 entries, newest first. Entries cannot be edited or deleted from it. They are kept for as long as **Audit log** is set on **Data retention** (7 years on a new site).",
      "It records actions such as changing settings and undoing them, adding people and changing their user type, changes to groups and who is in them, imports, enrolments, publishing and archiving courses, signing people out, viewing the site as a learner, saving or removing the AI key, connecting Claude and ending a connection, and each clear-out that deletes records. Saving a key records that it was saved, never the key itself.",
      "Each entry names who did it by their email address, or as the installer, the AI assistant, the site itself or an add-on.",
      "**Change history** is the place to put a change back; the audit log is the lasting record and has no undo. Only user types with **See the audit log** can open it; of the built-in user types, only **Administrator** has it.",
    ],
  },
  {
    id: "ADM-SEC-HT-08",
    title: "Choose when security alerts are sent",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Be told by email when there is more unusual activity in an hour than you expect: refused sign-ins, refused pages, rejected entries, limits reached or flagged exam attempts.",
    paragraphs: [
      "The site records each of these in its log as it happens. When there are more of one kind in an hour than the number you set, the people you choose get an email and the alert goes in the audit log. A number of 0 sends no alert for that kind.",
      "If nobody is chosen under **Who is told**, every administrator is told. Anyone who can see the audit log can be chosen. The newest alerts are listed under **Recent alerts**.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Security alerts** under Settings. Under **When to alert**, set how many of each kind in an hour should send an alert, such as **Refused sign-ins**. Then select **Review and save**.",
        do: [
          { go: "/admin/security-alerts" },
          { fill: { label: "Refused sign-ins", value: "25" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Nothing changes for anyone until you save" },
        shot: "Security alerts with a new number for refused sign-ins, listed before it is saved",
      },
      {
        say: "Check the change listed under **Changes** and select **Save 1 change**. Alerts are sent with the new number from now on.",
        do: [{ click: { role: "button", name: "Save 1 change" } }],
        see: { text: "Security alerts saved." },
      },
    ],
  },
  {
    id: "ADM-SEC-EX-02",
    title: "Change the site's secret",
    reader: "admin",
    area: "security",
    kind: "explainer",
    summary:
      "The site's secret is the one value everything it keeps encrypted depends on. Change it once a year, and straight away if someone who should not have it may have seen it.",
    paragraphs: [
      "The secret is kept in the hosting's settings, never on the site, so the site cannot change it itself. Whoever looks after the site's hosting changes it, by the steps in the installation guide under **Changing the site's secret**: the old secret is kept beside the new one while everything the site keeps encrypted is encrypted again, and then removed.",
      "When it is changed, everyone is signed out and signs in again. Sign-in links already emailed still work. Nothing kept encrypted is lost while the old secret is kept until the last step.",
      "A year after the site's secret was last changed, the dashboard reminds the people who look after the site's settings. The reminder goes once the new secret is in use.",
    ],
  },
  {
    id: "ADM-SEC-HT-07",
    title: "Answer a request to see or delete someone's data",
    reader: "admin",
    area: "security",
    kind: "howto",
    summary:
      "Give someone a file of everything the site holds about them, or delete their account, from their page under **People**.",
    paragraphs: [
      "People can download their own data and ask for their account to be deleted from their account's privacy page. A request to delete is shown at the top of **People** and on their page, where **Close the request** keeps the account and asks for a note for the record.",
      "Deleting is refused for your own account and for the last administrator.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **People**, choose the person, then **Open full page** and **Notes and record**. Under **Data protection**, select **Export everything we hold** to download a file of all their personal data: account, groups, sign-ins, learning, answers, certificates, notes and emails. The download is recorded in the audit log.",
        do: [
          { go: "/admin/people?q=Ryan" },
          { click: { role: "link", name: "Ryan Fletcher" } },
          { click: { role: "link", name: "Open full page" } },
          { click: { role: "link", name: "Notes and record" } },
        ],
        see: { role: "link", name: "Export everything we hold" },
        shot: "A person's Notes and record, with Data protection",
      },
      {
        say: "To delete their account, select the delete button under **Data protection**, which names them, such as **Delete Ryan's account**.",
        within: { role: "region", name: "Data protection" },
        do: [{ click: { role: "button", name: "Delete Ryan's account" } }],
        see: { role: "dialog", name: "Delete Ryan Fletcher's account?" },
      },
      {
        say: "Type their email address to confirm and select **Delete the account**. Their name and email address are removed everywhere, with everything held about them alone, such as sign-ins, notes, groups, help requests and certificates, and they are signed out. Their learning records are kept without anything that identifies them, so reports still add up. It cannot be undone.",
        within: { role: "dialog", name: "Delete Ryan Fletcher's account?" },
        do: [
          {
            fill: { label: "Type their email address to confirm", value: "ryan.fletcher@northfield.example" },
          },
          { click: { role: "button", name: "Delete the account" } },
        ],
        see: { text: "Deleted. Their learning records are kept" },
      },
    ],
  },
  {
    id: "ADM-AIS-HT-01",
    title: "Add your organisation's Claude key",
    reader: "admin",
    area: "ai",
    kind: "howto",
    summary:
      "Switch on AI built into this site, with one key from Anthropic for the whole site. Your organisation pays Anthropic for each request. The site works fully with AI switched off.",
    paragraphs: [
      "The key is stored encrypted and never shown again; the page shows only its last four characters. Saving or removing it is recorded in the audit log, and switching AI on or off is listed in **Change history**. Leave **Model** blank for the recommended model.",
      "For people to use their own Claude app with the site instead, paid for by their own Claude plan, use **Connect Claude**.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Integrations** under Settings, then **Set up** under **AI built into this site** (**Manage** once it is set up).",
        do: [{ go: "/admin/ai" }],
        see: { text: "Claude on this site" },
      },
      {
        say: "Switch on **Use AI on this site** and paste your organisation's key from Anthropic into the key field. Select **Review and save**, check the two changes listed under **Changes** (the key reads only as a new key) and select **Save 2 changes**.",
        do: [
          { check: { label: "Use AI on this site" } },
          { fill: { label: "Anthropic API key", value: "made-up-key-for-the-guides-0000" } }, // gitleaks:allow
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 2 changes" } },
        ],
        see: { text: "AI saved." },
        shot: "AI built into this site, switched on with a key saved",
      },
      {
        say: "Select **Test the connection** to check that Anthropic accepts the key and offers the model. To stop using the key, select **Remove the saved key**.",
        do: [],
        see: { role: "button", name: "Remove the saved key" },
      },
    ],
  },
  {
    id: "ADM-AIS-HT-02",
    title: "Connect your own Claude app",
    reader: "admin",
    area: "ai",
    kind: "howto",
    summary:
      "Let staff use the Claude app they already use with this site, each signed in as themselves and paid for by their own Claude plan.",
    paragraphs: [
      "Connections end after 90 days unused, and when a person is signed out everywhere, deactivated or deleted, or their email address or user type changes. Administrators see everyone's connections and can disconnect any of them; other staff see and disconnect their own. Switching **Claude connections for this site** off, and saving, stops every connection working; the change is listed in **Change history**, where it can be undone.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Integrations** under Settings, then **Set up** under **Your own Claude app**. Under **Site-wide**, switch on **Claude connections for this site**, select **Review and save** and then **Save 1 change**.",
        do: [
          { go: "/admin/integrations" },
          { click: { role: "link", name: "Set up your own Claude app" } },
          { check: { label: "Claude connections for this site" } },
          { click: { role: "button", name: "Review and save" } },
          { click: { role: "button", name: "Save 1 change" } },
        ],
        see: { text: "Claude connections are on." },
        shot: "Connect Claude, switched on, with Add to Claude",
      },
      {
        say: "Select **Add to Claude**. Claude opens in a new tab with this site filled in: press **Add**, then sign in with your email when asked (and your authenticator code, if you use one) and approve the connection. Back on **Connect Claude**, **Waiting for your Claude app to connect** turns to **Connected** by itself, and your connection is listed under **Connected**, with **Disconnect**. It works wherever you use Claude with that account.",
        do: [],
        see: { text: "Waiting for your Claude app to connect" },
      },
      {
        say: "Using the Claude desktop app, or the link does not open? Select **Or add it by hand**. In Claude, open **Customize**, then **Connectors**, press **+ Add**, then **Add custom connector**, give it a name and paste the address (select **Copy** beside it), then sign in and approve. On a Team or Enterprise plan an owner adds it first, under **Organization settings**, **Connectors**, or with **Your organisation uses Claude Team or Enterprise?** on this page.",
        do: [],
        see: { text: "Or add it by hand" },
      },
    ],
  },
  {
    id: "ADM-AIS-EX-01",
    title: "What Claude can and cannot do",
    reader: "admin",
    area: "ai",
    kind: "explainer",
    summary:
      "A Claude app connected to the site can only see and do what the person who connected it can, and every change it prepares waits for that person to check and save it on the site.",
    paragraphs: [
      "Claude can look up courses, groups, people, progress and settings, without asking, as looking changes nothing.",
      "It can prepare changes for you to save: enrolling people or a group on a published course, adding a person or changing their name or email, deactivating or reactivating people or changing their user type, adding or changing a group and who is in it, and changing settings such as the site and its branding, the welcome page, emails, Labels and Help.",
      "Some settings are changed only on their own pages, because of what they decide, including **Sign-in and sessions**, **Data retention**, **AI**, user types, group rules, categories and tags, profile fields, **Install statistics**, add-ons and the **Connect Claude** switch itself. Claude never changes an uploaded file such as the logo.",
      "In the course builder, Claude collects the jobs you hand over, reads the course and its source documents, and sends back drafts of the brief, outline, pages, questions, card wording and icon for you to keep or discard.",
      "Claude never publishes a course or deletes anything. Outside a hand-over from the course builder, it can save an icon on a course that is still a draft.",
    ],
  },
  {
    id: "ADM-AIS-EX-02",
    title: "Checking a change Claude prepared",
    reader: "admin",
    area: "ai",
    kind: "explainer",
    summary:
      "When Claude prepares a change, it gives you a link to **Check before saving** on the site. Nothing changes until you select **Save** there.",
    paragraphs: [
      "The page says who it was prepared for and when, and shows what will change: for an enrolment, each person now and after saving; for settings, each setting now and after saving. Only the person it was prepared for can open it.",
      "A settings change is worked out again from the settings as they are when you open the page, so it shows exactly what saving would change. If that is no longer possible, for example because the setting has been changed since, the page says why and there is no **Save**.",
      "Select **Save** to make the change, or **Cancel** to drop it. A saved change is listed in **Change history**, marked as prepared by Claude, where it can be undone. A prepared change expires after 24 hours: ask Claude to prepare it again.",
    ],
  },
];
