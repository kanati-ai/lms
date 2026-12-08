import type { GuideInput } from "~/config/guides";

/** Guides for learners (docs/features/training-and-guides.md, section 6). */
export const learnerGuides: GuideInput[] = [
  {
    id: "LRN-STA-QA-01",
    title: "How do I sign in?",
    reader: "learner",
    area: "start",
    kind: "answer",
    places: ["account"],
    summary:
      "Enter your email address on the sign-in page and choose **Email me a sign-in link**. Open the email and select the link: you are signed in. There is no password to remember, and each link works once.",
  },
  {
    id: "LRN-REC-QA-01",
    title: "Where are my certificates?",
    reader: "learner",
    area: "reports",
    kind: "answer",
    places: ["certificates"],
    summary:
      "On **Record**. Each certificate can be downloaded as a PDF, and your whole record can be downloaded as a PDF or a spreadsheet.",
  },
  {
    id: "LRN-LRN-QA-01",
    title: "Can I stop a course and come back later?",
    reader: "learner",
    area: "learning",
    kind: "answer",
    places: ["courses"],
    summary:
      "Yes. Your progress is saved as you go. Open the course again from **Home** or **Learning** and it opens where you left off.",
  },
  {
    id: "LRN-LRN-QA-02",
    title: "What is my plan for a course?",
    reader: "learner",
    area: "learning",
    kind: "answer",
    places: ["courses"],
    summary:
      "When you start a course you see what it is for, then answer up to three quick questions, each with an answer already chosen: your role, how much you know already, and when suits you for a reminder. If you know some of it, a few questions find what you don't know yet, so your plan skips the modules you already know. **Your plan** then shows the date you will finish at a steady pace, and **Start lesson 1** starts it. Short courses go straight in. Reminders come once on working days at the time you chose, until you finish; you can turn them off in **Notification preferences**.",
  },
  {
    id: "LRN-LRN-QA-03",
    title: "What are follow-up questions?",
    reader: "learner",
    area: "learning",
    kind: "answer",
    places: ["courses"],
    summary:
      "A few quick questions about a week and a month after you finish a course, and later for what is easily forgotten, such as what to do in an emergency. They take under 3 minutes, each answer tells you why, and they don't change your certificate. When some are waiting, they show under **Actions** on **Home**.",
  },
  {
    id: "LRN-LRN-QA-04",
    title: "How do I hand in evidence or book a live session?",
    reader: "learner",
    area: "learning",
    kind: "answer",
    places: ["courses"],
    summary:
      "For an evidence task, under **Your evidence** choose **Add files** (a photo from your phone, a PDF or a document) and write a short note if you like, then select **Hand it in**. You'll be emailed when it is marked: **Accepted**, or **Needs more** with a comment saying what to add. For a live session, select **Book a place**, then **Add to calendar**. You can **Cancel my place** until it starts; the session is done once the organiser marks you as attended.",
  },
  {
    id: "LRN-EXM-QA-01",
    title: "What happens if I do not pass an exam?",
    reader: "learner",
    area: "exams",
    kind: "answer",
    places: ["exams"],
    summary:
      "Your result shows which topics to look at again. If the exam allows another attempt, you can try again from the course; otherwise ask for help.",
  },
  {
    id: "LRN-MSG-QA-01",
    title: "How do I choose which emails I get?",
    reader: "learner",
    area: "messages",
    kind: "answer",
    places: ["account"],
    summary:
      "Open your account menu and choose **Notification preferences**. Some emails, such as sign-in links, are always sent.",
  },
  {
    id: "LRN-HLP-QA-01",
    title: "How do I get help?",
    reader: "learner",
    area: "help",
    kind: "answer",
    places: ["courses", "exams", "scorm", "certificates", "account"],
    summary:
      "Select **Help** at the top of a course or exam, or **Help** in the menu. You will see answers for where you are and the ways to reach a person.",
  },
  {
    id: "LRN-HLP-QA-03",
    title: "What are the small help icons, and can I turn them off?",
    reader: "learner",
    area: "help",
    kind: "answer",
    places: ["account"],
    summary:
      "A small help icon sits beside some trickier parts of a page: select it for a short explanation, and **Read the guide** where there is one. **Need help?** at the foot of every page opens Help on that page's guides. To hide the icons, open your account menu, choose **Account settings**, switch off **Show help hints** and select **Save**. **Need help?** stays either way.",
  },
  {
    id: "LRN-HLP-QA-02",
    title: "How do I make the site easier to use, or report a problem with it?",
    reader: "learner",
    area: "help",
    kind: "answer",
    places: ["account"],
    summary:
      "Open your account menu and choose **Accessibility settings**: pick **Light**, **Dark** or **Match this device**, a larger **Text size**, or **Reduce motion and animation**. If something on the site does not work for you, the **Accessibility statement**, linked from **Help** and the sign-in page, gives the address to tell.",
  },
  {
    id: "LRN-STA-QA-02",
    title: "How do I search the site?",
    reader: "learner",
    area: "start",
    kind: "answer",
    summary:
      "Type at least two letters in **Search** at the top of the page, or press Ctrl K (⌘K on a Mac) to get there. Suggestions appear as you type; press Enter to see every result: your courses, courses you can join, Help's questions and the guides.",
  },
  {
    id: "LRN-EXM-QA-02",
    title: "What does an exam notice while I take it?",
    reader: "learner",
    area: "exams",
    kind: "answer",
    places: ["exams"],
    summary:
      "Some exams record when you leave the page (or full screen, if they ask you to use it), paste text or reload the page, and how long each question takes. Such an exam says so under **Before you start**. It helps keep the exam fair and never fails you on its own; a person looks at anything unusual. Some exams also switch pasting off.",
  },
  {
    id: "LRN-SEC-QA-01",
    title: "Why am I asked to accept the terms again?",
    reader: "learner",
    area: "security",
    kind: "answer",
    places: ["account"],
    summary:
      "Your organisation has published a new version of its terms of use or privacy notice. **Before you carry on** shows what changed and the full text: tick each box and select **Continue**. A small correction does not ask again. You can read what you accepted at any time in **Privacy and my data**.",
  },
  {
    id: "LRN-LRN-HT-01",
    title: "Find and start a course",
    reader: "learner",
    area: "learning",
    kind: "howto",
    places: ["courses"],
    summary: "Choose a course for yourself from the catalogue and start it.",
    steps: [
      {
        say: "Select **Catalogue** in the menu.",
        do: [{ go: "/home" }, { click: { role: "link", name: "Catalogue" } }],
        see: { role: "heading", name: "Catalogue" },
        shot: "The catalogue, listing the courses you can choose",
      },
      {
        say: "Find the course you want and select **Start** on its card. You are enrolled and the course opens, ready to start. To read about a course first, select its card anywhere else.",
        do: [{ click: { role: "button", name: "Start: Data Protection Basics" } }],
        see: { role: "heading", name: "Most incidents are preventable" },
        shot: "The course open at its first page",
      },
    ],
  },
  {
    id: "LRN-LRN-HT-02",
    title: "Move round a course",
    reader: "learner",
    area: "learning",
    kind: "howto",
    places: ["courses"],
    summary: "Go from page to page, see where you are, and jump to any part of a course.",
    paragraphs: [
      "A knowledge check asks a few questions, one at a time, to help you remember. Choose an answer and select **Check answer**. If it is wrong, select **Try again**; after two wrong tries the answer is shown with its reason, and **Go over it** takes you to the page that teaches it. It never counts towards your result and has no time limit.",
    ],
    steps: [
      {
        say: "Open the course from **Home** or **Learning**. It opens on what is next for you, the lesson Home names. **Contents**, on the left, lists every module and page, with a tick on the pages you have done and **Here** on the page you are on. Choose a page to go to it. Your place is saved as you go.",
        do: [{ go: "/learn/{course:Manual Handling at Work}" }],
        see: { text: "lessons done" },
        shot: "A page of the course, with Contents listing every module and page beside it",
      },
      {
        say: "The bar above the page shows the page's name, a row of marks for where you are in the course, and **Help**. To give the page more room, select the **Contents** button at the left of that bar, and select it again to bring Contents back. On a phone, Contents is the button in the middle of the bar at the bottom of the screen.",
        do: [],
        see: { role: "button", name: "Contents" },
      },
      {
        say: "On a page with **Mark as done**, select it when you have read the page. Then select **Next**, or **Back** to go back a page. At the end of a module, **Finish Module 1** (and so on) takes you on to the next.",
        do: [
          { go: "/learn/{course:Manual Handling at Work}?at=page-checks" },
          { click: { role: "button", name: "Mark as done" } },
        ],
        see: { role: "link", name: "Finish Module 1" },
        shot: "A page of the course, marked as done",
      },
    ],
  },
  {
    id: "LRN-EXM-HT-01",
    title: "Take an exam",
    reader: "learner",
    area: "exams",
    kind: "howto",
    places: ["exams"],
    summary: "Start an exam in a course, answer the questions and hand it in.",
    steps: [
      {
        say: "Open the course and choose **Final exam** under Exam in **Contents**. Read the details first: the number of questions, any time limit and the pass mark.",
        do: [{ go: "/learn/{course:First Aid Awareness}?at=final-exam" }],
        see: { text: "You need 70% to pass" },
        shot: "The exam's details before you start",
      },
      {
        say: "Select **Start the exam**. Answer each question, then select **Next question**. Your answers are saved as you go, and a timed exam shows the time left.",
        do: [{ click: { role: "button", name: "Start the exam" } }, { check: { label: "True" } }],
        see: { text: "1 of 10 answered" },
        shot: "A question in the exam, with the time left",
      },
      {
        say: "When you have answered every question, select **Hand in**. Your result and the topics to look at again are shown straight away.",
        do: [],
        see: { role: "button", name: "Hand in" },
      },
    ],
  },
  {
    id: "LRN-REC-HT-01",
    title: "Download a certificate or your record",
    reader: "learner",
    area: "reports",
    kind: "howto",
    places: ["certificates"],
    summary: "Keep a copy of a certificate, or your whole record, for CPD evidence or your employer.",
    steps: [
      {
        say: "Select **Record** in the menu.",
        do: [{ go: "/home" }, { click: { role: "link", name: "Record" } }],
        see: { role: "heading", name: "Record" },
        shot: "Record, with the courses you have completed and your certificates",
      },
      {
        say: "To keep one certificate, select **Certificate** beside its course. To keep everything, select **Download PDF** or **Download spreadsheet** under Take it with you.",
        do: [],
        see: { role: "link", name: "Download PDF" },
      },
    ],
  },
  {
    id: "LRN-HLP-HT-01",
    title: "Ask for help from a page",
    reader: "learner",
    area: "help",
    kind: "howto",
    places: ["courses", "exams", "scorm"],
    summary: "Ask a person for help, with the page you are on sent along, so they know what you mean.",
    steps: [
      {
        say: "On the course, select **Help** at the top of the page. A panel opens beside the course.",
        do: [
          { go: "/learn/{course:Manual Handling at Work}" },
          { click: { role: "button", name: "Help for this page" } },
        ],
        see: { role: "dialog", name: "Help" },
        shot: "The Help panel beside a course",
      },
      {
        say: "Under **Ask for help**, write what you need and select **Send**. You will get the reply by email and in your notifications.",
        do: [
          { fill: { label: "Ask for help", value: "The video on this page does not play on my laptop." } },
          { click: { role: "button", name: "Send" } },
        ],
        see: { text: "Sent. You will get the reply by email and in your notifications." },
      },
      {
        say: "Select **Back to the course** to carry on where you were.",
        do: [{ click: { role: "button", name: "Back to the course" } }],
        see: { role: "button", name: "Help for this page" },
      },
    ],
  },
  {
    id: "LRN-STA-HT-01",
    title: "Sign in, on this device or another",
    reader: "learner",
    area: "start",
    kind: "howto",
    places: ["account"],
    summary: "Sign in with a link emailed to you, on a computer or a phone. There is no password.",
    steps: [
      {
        // The check signs out first, to stand for a device where nobody is signed in.
        say: "On a device where you are not signed in, go to the site's address. The sign-in page opens.",
        do: [{ go: "/account" }, { click: { role: "button", name: "Sign out" } }],
        see: { role: "heading", name: "Sign in" },
      },
      {
        say: "Enter your **Email address** and select **Email me a sign-in link**.",
        do: [
          { fill: { label: "Email address", value: "amira.hassan@northfield.example" } },
          { click: { role: "button", name: "Email me a sign-in link" } },
        ],
        see: { role: "heading", name: "Check your email" },
        shot: "Check your email, after asking for a sign-in link",
      },
      {
        say: "Open the email on the device you want to use and select the link: that device is signed in, and any others stay signed in. The link works once and expires after the minutes the email says. Nothing after a couple of minutes? Look in your spam or junk folder, or select **Send it again**. If you typed the wrong address, select **Use a different email**.",
        do: [],
        see: { role: "link", name: "Use a different email" },
      },
    ],
  },
  {
    id: "LRN-STA-HT-02",
    title: "Change your name and how the site looks",
    reader: "learner",
    area: "start",
    kind: "howto",
    places: ["account"],
    summary: "Correct your name, and choose the colours, text size and movement that suit you.",
    steps: [
      {
        say: "Open your account menu, at the foot of the side menu (on a phone, your picture at the top), and choose **My profile**. Change **Your name** and select **Save**. To change your email address, ask your administrator.",
        do: [
          { go: "/account" },
          { fill: { label: "Your name", value: "Amira Hassan" } },
          { click: { role: "button", name: "Save" } },
        ],
        see: { text: "Saved." },
      },
      {
        say: "Select **Accessibility settings**. Under **Appearance** choose **Match this device**, **Light** or **Dark**; under **Text size**, **Standard**, **Large** or **Larger**; and tick **Reduce motion and animation** if movement on screen bothers you. Changes apply straight away and are remembered on this device.",
        do: [{ click: { role: "link", name: "Accessibility settings" } }, { check: { label: "Large" } }],
        see: { text: "Changes apply straight away and are remembered on this device." },
        shot: "Accessibility settings, with a larger text size chosen",
      },
      {
        say: "**Language** shows English (UK), the only language for now.",
        do: [{ click: { role: "link", name: "Language" } }],
        see: { text: "English (UK) is the only language available." },
      },
    ],
  },
  {
    id: "LRN-SEC-HT-01",
    title: "Download your data or ask for your account to be deleted",
    reader: "learner",
    area: "security",
    kind: "howto",
    places: ["account"],
    summary: "Keep a copy of everything the site holds about you, or ask for your account to be removed.",
    steps: [
      {
        say: "Open your account menu and choose **Privacy and my data**. **What you have agreed to** shows which versions of the terms of use and privacy notice you accepted, and when.",
        do: [{ go: "/account/privacy" }],
        see: { role: "heading", name: "What you have agreed to" },
        shot: "Privacy and my data",
      },
      {
        say: "Under **Your data**, select **Download my data**. You get one file, in a form other software can read (JSON), with your account, groups, sign-ins, learning, answers, certificates and emails.",
        do: [],
        see: { role: "link", name: "Download my data" },
      },
      {
        say: "To leave the site, select **Ask for my account to be deleted**, then **Ask for deletion** in the box that asks you first. An administrator will contact you to confirm. Your certificates are deleted with your account, so download any you want to keep from **Record** first.",
        do: [],
        see: { role: "button", name: "Ask for my account to be deleted" },
      },
    ],
  },
];
