import * as z from "zod";

/**
 * Help, contact and the first-visit tour (docs/features/learner-completion.md, section 2), and the support
 * channels learners can use (docs/features/learner-journey.md, section 9): written by administrators,
 * changed through the configuration model.
 */

/** Where a Help answer belongs, so the Help panel on that kind of page shows it. */
export const HELP_PLACES = ["", "courses", "exams", "scorm", "certificates", "account"] as const;
export type HelpPlace = (typeof HELP_PLACES)[number];
export const PLACE_LABELS: Record<HelpPlace, string> = {
  "": "Anywhere",
  courses: "Courses",
  exams: "Exams",
  scorm: "SCORM packages",
  certificates: "Certificates and Record",
  account: "Account and sign-in",
};

const link = z.union([
  z.url({ protocol: /^https$/, message: "Enter a link starting https://, or leave it blank." }),
  z.literal(""),
]);

const text = (max: number, what: string) =>
  z.string().trim().max(max, `Keep the ${what} under ${max} characters.`);

export const helpSchema = z
  .object({
    questions: z
      .array(
        z.object({
          q: text(200, "question").min(1, "Write the question."),
          a: text(2000, "answer").min(1, "Write the answer."),
          place: z.enum(HELP_PLACES).default(""),
        }),
      )
      .max(30, "At most 30 questions."),
    contactEmail: z.union([z.email("Enter a valid email address, or leave it blank."), z.literal("")]),
    contactNote: text(200, "note"),
    tourOn: z.boolean(),
    /**
     * Starting a course with a plan (docs/features/learner-plan.md, decision 0073): the course's outcome, up to three
     * quick questions and the learner's plan before the first lesson. Sites saved before it have it on.
     */
    planOn: z.boolean().default(true),
    // The getting-started courses made from the guides (docs/features/training-and-guides.md, section 5).
    startersOn: z.boolean(),
    // Support channels: each is shown to learners only when switched on.
    requestsOn: z.boolean(),
    answeredBy: z.enum(["admins", "groupLeads"]),
    emailOn: z.boolean(),
    phoneOn: z.boolean(),
    phone: z
      .string()
      .trim()
      .max(30, "Keep the phone number under 30 characters.")
      .regex(/^[+0-9 ()-]*$/, "Use only digits, spaces, brackets, dashes and +."),
    phoneHours: text(100, "opening hours"),
    chatOn: z.boolean(),
    chatUrl: link,
    forumOn: z.boolean(),
    forumUrl: link,
  })
  .superRefine((h, ctx) => {
    if (h.phoneOn && !h.phone)
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: "Enter the phone number, or switch phone off.",
      });
    if (h.chatOn && !h.chatUrl)
      ctx.addIssue({
        code: "custom",
        path: ["chatUrl"],
        message: "Enter the live chat link, or switch live chat off.",
      });
    if (h.forumOn && !h.forumUrl)
      ctx.addIssue({
        code: "custom",
        path: ["forumUrl"],
        message: "Enter the forum link, or switch the forum off.",
      });
  });
export type Help = z.infer<typeof helpSchema>;

export const defaultHelp = (): Help => ({
  questions: [
    {
      q: "How do I sign in?",
      a: "Enter your email address on the sign-in page and we will email you a link. Open it on the same device to sign in. There is no password to remember.",
      place: "account",
    },
    {
      q: "Where do I find my certificates?",
      a: "On Record. Each certificate can be downloaded as a PDF, and your whole record can be downloaded too.",
      place: "certificates",
    },
    {
      q: "Can I stop a course and come back later?",
      a: "Yes. Your progress is saved as you go, and the course opens where you left off.",
      place: "courses",
    },
    {
      q: "What happens if I do not pass an exam?",
      a: "Your result shows which topics to look at again. If the exam allows another attempt, you can try again; otherwise ask us.",
      place: "exams",
    },
    {
      q: "How do I change which emails I get?",
      a: "Open your account menu and choose Notification preferences. Some emails, such as sign-in links, are always sent.",
      place: "account",
    },
  ],
  contactEmail: "",
  contactNote: "",
  tourOn: true,
  planOn: true,
  startersOn: true,
  requestsOn: false,
  answeredBy: "admins",
  emailOn: true,
  phoneOn: false,
  phone: "",
  phoneHours: "",
  chatOn: false,
  chatUrl: "",
  forumOn: false,
  forumUrl: "",
});

/** The tour's steps: each points at a menu link by its address. */
export const TOUR_STEPS = [
  {
    to: "/home",
    title: "Home",
    text: "Where you start: what to carry on with, what is due, and your progress.",
  },
  {
    to: "/learning",
    title: "Learning",
    text: "Every course you have left to do, with how far you have got and when each is due.",
  },
  {
    to: "/help",
    title: "Help",
    text: "Answers to common questions, and how to reach a person if you are stuck.",
  },
] as const;

export function describeHelpChange(before: Help, after: Help): string[] {
  const lines: string[] = [];
  const was = new Map(before.questions.map((x) => [x.q, x.a]));
  const now = new Map(after.questions.map((x) => [x.q, x.a]));
  for (const [q, a] of now) {
    if (!was.has(q)) lines.push(`Added the question "${q}"`);
    else if (was.get(q) !== a) lines.push(`Changed the answer to "${q}"`);
  }
  for (const q of was.keys()) if (!now.has(q)) lines.push(`Removed the question "${q}"`);
  if (
    lines.length === 0 &&
    before.questions.map((x) => x.q).join() !== after.questions.map((x) => x.q).join()
  )
    lines.push("Changed the order of the questions");
  if (before.contactEmail !== after.contactEmail)
    lines.push(`Contact email: ${before.contactEmail || "none"} → ${after.contactEmail || "none"}`);
  if (before.contactNote !== after.contactNote) lines.push("Contact note changed");
  const onOff = (v: boolean) => (v ? "on" : "off");
  const channels: [keyof Help, string][] = [
    ["requestsOn", "Help requests"],
    ["emailOn", "Email"],
    ["phoneOn", "Phone"],
    ["chatOn", "Live chat"],
    ["forumOn", "Community forum"],
  ];
  for (const [k, label] of channels)
    if (before[k] !== after[k])
      lines.push(`${label}: ${onOff(Boolean(before[k]))} → ${onOff(Boolean(after[k]))}`);
  if (before.phone !== after.phone)
    lines.push(`Phone number: ${before.phone || "none"} → ${after.phone || "none"}`);
  if (before.phoneHours !== after.phoneHours) lines.push("Opening hours changed");
  if (before.chatUrl !== after.chatUrl)
    lines.push(`Live chat link: ${before.chatUrl || "none"} → ${after.chatUrl || "none"}`);
  if (before.forumUrl !== after.forumUrl)
    lines.push(`Forum link: ${before.forumUrl || "none"} → ${after.forumUrl || "none"}`);
  if (before.answeredBy !== after.answeredBy)
    lines.push(
      `Help requests answered by: ${after.answeredBy === "groupLeads" ? "each group's lead, then administrators" : "administrators"}`,
    );
  const placeOf = new Map(before.questions.map((x) => [x.q, x.place]));
  for (const x of after.questions)
    if (placeOf.has(x.q) && placeOf.get(x.q) !== x.place)
      lines.push(`"${x.q}" now shows in Help for: ${PLACE_LABELS[x.place]}`);
  if (before.startersOn !== after.startersOn)
    lines.push(`Getting-started courses: ${onOff(before.startersOn)} → ${onOff(after.startersOn)}`);
  if (before.planOn !== after.planOn)
    lines.push(`A plan when starting a course: ${onOff(before.planOn)} → ${onOff(after.planOn)}`);
  if (before.tourOn !== after.tourOn)
    lines.push(`First-visit tour: ${before.tourOn ? "on" : "off"} → ${after.tourOn ? "on" : "off"}`);
  return lines.length ? lines : ["No visible change"];
}

/** The support channels learners see: only those switched on (docs/features/learner-journey.md, section 9). */
export type Channels = {
  requestsOn: boolean;
  /** True when nothing else is set up, so questions go to the site's administrators as help requests. */
  fallback: boolean;
  email: string | null;
  note: string;
  phone: string | null;
  hours: string;
  chatUrl: string | null;
  forumUrl: string | null;
};

export function channelsOf(help: Help, siteEmail: string): Channels {
  const email = help.contactEmail || siteEmail;
  const c = {
    email: help.emailOn && email ? email : null,
    note: help.contactNote,
    phone: help.phoneOn && help.phone ? help.phone : null,
    hours: help.phoneHours,
    chatUrl: help.chatOn && help.chatUrl ? help.chatUrl : null,
    forumUrl: help.forumOn && help.forumUrl ? help.forumUrl : null,
  };
  // A learner always has a way to reach a person: with nothing else set up, their questions go to the
  // site's administrators (flagged on the dashboard's Getting the site ready).
  const fallback = !help.requestsOn && !c.email && !c.phone && !c.chatUrl && !c.forumUrl;
  return { requestsOn: help.requestsOn || fallback, fallback, ...c };
}

export const anyChannel = (c: Channels) =>
  c.requestsOn || Boolean(c.email || c.phone || c.chatUrl || c.forumUrl);
