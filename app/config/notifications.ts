import * as z from "zod";

/**
 * The emails the site sends automatically (docs/features/notifications-and-email-log.md): what each is, who
 * gets it, the details it can fill in, and its settings in the configuration model. Shared by the admin
 * pages, the learner's preferences and the sending code.
 */

export const emailKeys = [
  "enrolled",
  "dueSoon",
  "overdue",
  "stalled",
  // A learner's plan (decision 0073): the reminder they asked for, and follow-up quizzes after a course.
  "lessonReminder",
  "followUp",
  // Evidence tasks and live sessions (decision 0077): evidence handed in to mark, evidence marked, a session's reminder.
  "evidenceHandedIn",
  "evidenceMarked",
  "sessionReminder",
  // Attendance marked at a live session (decision 0081): the learner is told, Did not attend above all.
  "attendanceMarked",
  "examResult",
  "certificate",
  "certificateExpiring",
  "groupSummary",
  "reviewRequest",
  "reviewChanges",
  "reviewApproved",
  // The Review stage (decision 0075): a reminder, a reviewer taken off, the designer's questions, each reviewer's
  // verdict, and the final approver's sign-off.
  "reviewReminder",
  "reviewWithdrawn",
  "reviewQuestions",
  "reviewVerdict",
  "reviewSignoff",
  "mention",
  "helpRequest",
  "helpReply",
  "adminSummary",
  "signIn",
  // Course purchases (decision 42): always sent, and listed only while the Integrations package is on.
  "courseBought",
  "accessEnded",
  "accessEndedDispute",
  "paymentFailed",
] as const;
export type EmailKey = (typeof emailKeys)[number];

export function isEmailKey(value: string): value is EmailKey {
  return (emailKeys as readonly string[]).includes(value);
}

/**
 * Every kind of email in the log: the configurable ones, the two welcomes (edited elsewhere) and security notices,
 * whose wording is fixed below.
 */
export type LogKind = EmailKey | "welcome" | "lead-welcome" | "security" | "addon";

/**
 * Security notices (security review of 10 November, S5 and S6). Their wording is fixed and they cannot be switched
 * off, so nobody who has taken over an account or the site's settings can silence one. Besides the details every
 * email has, they fill in {when}, {contact} and the details each one stores.
 */
export const securityNotices = {
  emailChanged: {
    subject: "The email address you sign in to {site} with was changed",
    body: "Hello {firstName},\n\n{changedBy} changed the email address you sign in to {site} with, on {when}. Sign-in links now go to the new address, and this address can no longer be used to sign in.\n\nIf you did not expect this, contact {contact} straight away.",
  },
  claudeConnected: {
    subject: "You connected {app} to {site}",
    body: "Hello {firstName},\n\nOn {when} you allowed {app} to work for you on {site}. The connection was handed to {returnsTo}.\n\n{app} can only see and do what you can, and nothing changes until you check and save it on the site. You can disconnect it any time in Settings, Integrations, Connect Claude.\n\nIf this was not you, or you do not recognise {returnsTo}, disconnect it there now and contact {contact}.",
  },
  // Changes to how a person signs in (ASVS 4.0.3 V2.2.3, V2.5.5, V2.8.5).
  checkSetUp: {
    subject: "Multi-factor authentication was set up for {site}",
    body: "Hello {firstName},\n\nOn {when} an authenticator app was set up for your account on {site}, and new backup codes were made. From now on each sign-in asks for a code from that app.\n\nIf this was not you, contact {contact} straight away.",
  },
  checkReset: {
    subject: "Your multi-factor authentication for {site} was reset",
    body: "Hello {firstName},\n\nOn {when} an administrator reset the multi-factor authentication on your account on {site}. Your authenticator app and backup codes no longer work there; you set up your app again at your next sign-in.\n\nIf you did not ask for this, contact {contact} straight away.",
  },
  backupCodeUsed: {
    subject: "A backup code was used to sign in to {site}",
    body: "Hello {firstName},\n\nOn {when} one of your backup codes was used to sign in to {site}, in place of a code from your authenticator app. You have {left} backup codes left.\n\nIf this was not you, someone may have your backup codes: contact {contact} straight away.",
  },
  codeReused: {
    subject: "A sign-in code for {site} was used twice",
    body: "Hello {firstName},\n\nOn {when} someone tried to sign in to {site} as you with a code from your authenticator app that had already been used. It was refused.\n\nIf this was not you, someone may have your sign-in email and have seen a code: contact {contact} straight away.",
  },
  newDevice: {
    subject: "New sign-in to {site}",
    body: "Hello {firstName},\n\nOn {when} your account on {site} was signed in to from a device or browser it has not been used on before: {device}.\n\nIf this was you, there is nothing to do. If not, sign that device out in Account settings, Where you're signed in, and contact {contact}.",
  },
  passkeyAdded: {
    subject: "A passkey was added to your account on {site}",
    body: 'Hello {firstName},\n\nOn {when} a passkey or security key called "{passkey}" was added to your account on {site}. It can now be used to sign in.\n\nIf this was not you, remove it in Account settings and contact {contact} straight away.',
  },
  passkeyRemoved: {
    subject: "A passkey was removed from your account on {site}",
    body: 'Hello {firstName},\n\nOn {when} the passkey or security key called "{passkey}" was removed from your account on {site}. It can no longer be used to sign in.\n\nIf this was not you, contact {contact} straight away.',
  },
  /** To the administrators named in Security alerts, when unusual activity passes its setting (docs/it/logs-and-alerts.md). */
  securityAlert: {
    subject: "Security alert on {site}: {what}, {count} in an hour",
    body: "Hello {firstName},\n\n{site} has counted {what}: {count} within an hour, up to {time} (UK time). That is the number its Security alerts setting tells you about.\n\nThe site's audit log records the alert, and the hosting's log holds each one, with when it happened and which page or sign-in it was for. Look there to see whether someone is trying to get in, or whether something on the site is going wrong:\n\n{auditLink}\n\nYou get these alerts because you look after the site's security. Contact {contact} if you were not expecting this.",
  },
} as const;
export type SecurityNotice = keyof typeof securityNotices;

export type Audience = "learners" | "leads" | "staff" | "always";

/** Details every email can fill in. */
const COMMON = ["name", "firstName", "site", "signInLink", "contact"];

export const emailInfo: Record<
  EmailKey,
  {
    label: string;
    about: string;
    audience: Audience;
    placeholders: string[];
    required?: string[];
    /** Part of a purchase (decision 42): always sent, it cannot be switched off or turned off by the person. */
    fixed?: true;
  }
> = {
  enrolled: {
    label: "New course for you",
    about: "The course, its due date and a link to start",
    audience: "learners",
    placeholders: [...COMMON, "course", "dueDate", "courseLink"],
  },
  dueSoon: {
    label: "Due soon",
    about: "A nudge before a course is due",
    audience: "learners",
    placeholders: [...COMMON, "course", "dueDate", "progress", "progressLine", "goLine", "courseLink"],
  },
  overdue: {
    label: "Overdue",
    about: 'Also what "Remind them" on the dashboard sends',
    audience: "learners",
    placeholders: [...COMMON, "course", "dueDate", "progress", "progressLine", "goLine", "courseLink"],
  },
  stalled: {
    label: "Nudge when someone stalls",
    about: "For learners who started a course and then stopped",
    audience: "learners",
    placeholders: [...COMMON, "course", "dueDate", "progress", "courseLink"],
  },
  lessonReminder: {
    label: "Lesson reminder",
    about: "The reminder learners ask for when they plan a course: their next lesson and the time it takes",
    audience: "learners",
    placeholders: [...COMMON, "course", "lesson", "minutes", "finishDate", "time", "courseLink"],
  },
  followUp: {
    label: "Follow-up quiz",
    about: "A few questions a week, a month and later after finishing a course, so it sticks",
    audience: "learners",
    placeholders: [...COMMON, "course", "after", "questions", "followUpLink"],
  },
  evidenceHandedIn: {
    label: "Evidence to mark",
    about: "A learner handed in evidence for an evidence task, with a link to mark it",
    audience: "staff",
    placeholders: [...COMMON, "course", "task", "sender", "evidenceLink"],
  },
  evidenceMarked: {
    label: "Your evidence has been marked",
    about:
      "Accepted, or what more is needed, with the marker's comment and what that means for finishing the course",
    audience: "learners",
    placeholders: [...COMMON, "course", "task", "verdict", "comment", "detail", "taskLink"],
  },
  sessionReminder: {
    label: "Live session reminder",
    about: "Before a live session they booked a place on: when, where and how to join",
    audience: "learners",
    placeholders: [...COMMON, "course", "session", "when", "where", "taskLink"],
  },
  attendanceMarked: {
    label: "Your attendance has been marked",
    about: "Attended or did not attend a live session, and what that means for finishing the course",
    audience: "learners",
    placeholders: [...COMMON, "course", "session", "verdict", "detail", "taskLink"],
  },
  examResult: {
    label: "Exam result",
    about: "Passed or not, with results by topic when the exam shows them",
    audience: "learners",
    placeholders: [...COMMON, "course", "exam", "result", "topics", "courseLink"],
  },
  certificate: {
    label: "Certificate ready",
    about: "With the certificate attached as a PDF",
    audience: "learners",
    placeholders: [...COMMON, "course", "certificateNumber", "certificateLink"],
  },
  certificateExpiring: {
    label: "Certificate expiring",
    about: "Links to the course to renew it",
    audience: "learners",
    placeholders: [...COMMON, "course", "expiryDate", "courseLink"],
  },
  groupSummary: {
    label: "Weekly group summary",
    about: "Who is overdue or due soon in their groups",
    audience: "leads",
    placeholders: [...COMMON, "groups", "overdueList", "dueSoonList", "manageLink"],
  },
  reviewRequest: {
    label: "Please review",
    about: "A draft course is waiting for them",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "reviewBy", "note", "sender", "reviewLink"],
  },
  reviewChanges: {
    label: "Changes asked for",
    about: "The reviewers of a course they sent for review asked for changes",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "openComments", "notes", "reviewLink"],
  },
  reviewApproved: {
    label: "Approved, ready to publish",
    about: "Every reviewer of a course they sent for review approved it",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "notes", "reviewLink", "publishLink"],
  },
  reviewReminder: {
    label: "Review reminder",
    about: "The designer reminded them that a course is waiting for their review",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "reviewBy", "sender", "reviewLink"],
  },
  reviewWithdrawn: {
    label: "Review no longer needed",
    about: "The designer took them off a course's review, or passed it to someone else",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "sender"],
  },
  reviewQuestions: {
    label: "Questions about your comments",
    about: "The designer asked about their review comments, all in one message",
    audience: "staff",
    placeholders: [...COMMON, "course", "sender", "questionList", "reviewLink"],
  },
  reviewVerdict: {
    label: "A reviewer has finished",
    about: "A reviewer or the final approver finished with a course they sent for review",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "reviewer", "verdict", "note", "reviewLink"],
  },
  reviewSignoff: {
    label: "Ready for your sign-off",
    about: "Every reviewer approved a course they are the final approver for",
    audience: "staff",
    placeholders: [...COMMON, "course", "round", "sender", "signoffLink"],
  },
  mention: {
    label: "You were mentioned",
    about: "Someone mentioned them in a review comment",
    audience: "staff",
    placeholders: [...COMMON, "course", "sender", "comment", "commentLink"],
  },
  helpRequest: {
    label: "Someone asked for help",
    about: "A help request to answer, with the page it was asked from",
    audience: "staff",
    placeholders: [...COMMON, "sender", "place", "message", "requestLink"],
  },
  helpReply: {
    label: "A reply to your help request",
    about: "The reply, with a link to the request",
    audience: "learners",
    placeholders: [...COMMON, "sender", "place", "message", "requestLink"],
  },
  adminSummary: {
    label: "Weekly admin summary",
    about: 'The dashboard\'s "Needs your attention", by email',
    audience: "staff",
    placeholders: [...COMMON, "attentionList", "dashboardLink"],
  },
  signIn: {
    label: "Sign-in link",
    about: "Needed to sign in, so it cannot be switched off",
    audience: "always",
    placeholders: ["site", "link", "minutes"],
    required: ["link"],
  },
  courseBought: {
    label: "Course bought",
    about: "Confirms a purchase; for a new buyer the link also signs them in",
    audience: "learners",
    placeholders: [...COMMON, "course", "amount", "courseLink"],
    required: ["courseLink"],
    fixed: true,
  },
  accessEnded: {
    label: "Access ended after a refund",
    about: "Sent when a full refund ends their access",
    audience: "learners",
    placeholders: [...COMMON, "course", "amount"],
    fixed: true,
  },
  accessEndedDispute: {
    label: "Access ended after a lost dispute",
    about: "Sent when a dispute over their payment, which the organisation lost, ends their access",
    audience: "learners",
    placeholders: [...COMMON, "course", "amount"],
    fixed: true,
  },
  paymentFailed: {
    label: "Payment didn't go through",
    about: "Sent when a payment that takes time to clear fails",
    audience: "learners",
    placeholders: [...COMMON, "course", "amount", "courseLink"],
    fixed: true,
  },
};

/** Emails that are always sent, whatever the switches say: the sign-in link and a purchase's own emails. */
export const alwaysSent = (key: string) => key === "signIn" || Boolean(emailInfo[key as EmailKey]?.fixed);

/** A purchase's own emails, listed in Notifications only while the Integrations package is on (decision 42). */
export const purchaseEmailKeys: readonly EmailKey[] = [
  "courseBought",
  "accessEnded",
  "accessEndedDispute",
  "paymentFailed",
];

export const logLabels: Record<LogKind, string> = {
  ...(Object.fromEntries(emailKeys.map((k) => [k, emailInfo[k].label])) as Record<EmailKey, string>),
  welcome: "Welcome",
  "lead-welcome": "Group lead welcome",
  security: "Security notice",
  addon: "From an add-on",
};

/** How each placeholder reads in the editor's help. */
export const placeholderHelp: Record<string, string> = {
  name: "their full name",
  firstName: "their first name",
  site: "the site's name",
  signInLink: "the address to sign in",
  contact: "who to contact: the support email, or the people who run the site",
  course: "the course's title",
  dueDate: "the due date",
  progress: "how much they have done",
  progressLine:
    'how far they are, in a sentence: "You have done 40% of it so far." or, before they start, "You have not started it yet."',
  goLine: 'the words over the link: "Carry on where you left off:" or, before they start, "Start it here:"',
  courseLink: "a link to the course",
  exam: "the exam's title",
  result: "passed or not, with the score",
  topics: "results by topic",
  certificateNumber: "the certificate's number",
  certificateLink: "a link to the certificate",
  expiryDate: "the date it expires",
  groups: "their groups",
  overdueList: "who is overdue",
  dueSoonList: "who is due soon",
  manageLink: "a link to their groups",
  round: "the review round",
  reviewBy: "the date to review by",
  note: "the sender's note",
  sender: "who sent it",
  reviewLink: "a link to the review",
  openComments: "how many comments are open",
  notes: "each reviewer's decision and note",
  publishLink: "a link to publish the course",
  questionList: "each question, with the comment it is about",
  reviewer: "who finished",
  verdict: "what they decided",
  signoffLink: "a link to the sign-off page",
  attentionList: "what needs attention",
  dashboardLink: "a link to the dashboard",
  comment: "the comment",
  commentLink: "a link to the comment",
  place: "where they asked from",
  message: "their message",
  requestLink: "a link to the request",
  link: "the sign-in link (required)",
  minutes: "how long the link works",
  amount: "the amount paid",
  lesson: "the next lesson, with its number",
  finishDate: "the date their plan finishes",
  time: "the time they chose to be reminded",
  after: 'how long since they finished: "a week", "a month", "3 months"',
  questions: "how many questions it asks",
  followUpLink: "a link to the follow-up quiz",
  task: "the evidence task's title",
  evidenceLink: "a link to mark the evidence",
  taskLink: "a link to the item in the course",
  session: "the live session's title",
  when: "the session's day, time and length",
  where: "where it is, or the link to join",
};

function template(key: EmailKey) {
  const allowed = emailInfo[key].placeholders;
  const required = emailInfo[key].required ?? [];
  const check = (text: string) =>
    [...text.matchAll(/\{([^{}]*)\}/g)].every((m) => allowed.includes(String(m[1])));
  const message = `Use only these placeholders: ${allowed.map((a) => `{${a}}`).join(", ")}.`;
  return {
    subject: z
      .string()
      .trim()
      .min(1, "Enter a subject.")
      .max(150, "Keep the subject under 150 characters.")
      .refine(check, message),
    body: z
      .string()
      .trim()
      .min(1, "Enter the email's text.")
      .max(5000, "Keep the text under 5,000 characters.")
      .refine(check, message)
      .refine(
        (text) => required.every((r) => text.includes(`{${r}}`)),
        `The message must include ${required.map((r) => `{${r}}`).join(", ")}.`,
      ),
  };
}

const flags = { on: z.boolean(), optOut: z.boolean() };
const days = (max: number) => z.number().int().min(1, "At least 1 day.").max(max, `At most ${max} days.`);
const hour = z.number().int().min(0, "Choose an hour.").max(23, "Choose an hour.");

export const notificationsSchema = z.object({
  enrolled: z.object({ ...flags, ...template("enrolled") }),
  dueSoon: z.object({ ...flags, days: days(60), ...template("dueSoon") }),
  overdue: z.object({
    ...flags,
    every: days(60),
    times: z.number().int().min(1, "At least once.").max(10, "At most 10 times."),
    copyLead: z.boolean(),
    ...template("overdue"),
  }),
  stalled: z.object({
    ...flags,
    days: days(90),
    every: days(60),
    times: z.number().int().min(1, "At least once.").max(10, "At most 10 times."),
    ...template("stalled"),
  }),
  lessonReminder: z.object({ ...flags, ...template("lessonReminder") }),
  followUp: z.object({ ...flags, ...template("followUp") }),
  evidenceHandedIn: z.object({ ...flags, ...template("evidenceHandedIn") }),
  evidenceMarked: z.object({ ...flags, ...template("evidenceMarked") }),
  sessionReminder: z.object({ ...flags, days: days(14), ...template("sessionReminder") }),
  attendanceMarked: z.object({ ...flags, ...template("attendanceMarked") }),
  examResult: z.object({ ...flags, ...template("examResult") }),
  certificate: z.object({ ...flags, ...template("certificate") }),
  certificateExpiring: z.object({ ...flags, days: days(180), ...template("certificateExpiring") }),
  groupSummary: z.object({ ...flags, hour, ...template("groupSummary") }),
  reviewRequest: z.object({ ...flags, ...template("reviewRequest") }),
  reviewChanges: z.object({ ...flags, ...template("reviewChanges") }),
  reviewApproved: z.object({ ...flags, ...template("reviewApproved") }),
  reviewReminder: z.object({ ...flags, ...template("reviewReminder") }),
  reviewWithdrawn: z.object({ ...flags, ...template("reviewWithdrawn") }),
  reviewQuestions: z.object({ ...flags, ...template("reviewQuestions") }),
  reviewVerdict: z.object({ ...flags, ...template("reviewVerdict") }),
  reviewSignoff: z.object({ ...flags, ...template("reviewSignoff") }),
  mention: z.object({ ...flags, ...template("mention") }),
  helpRequest: z.object({ ...flags, ...template("helpRequest") }),
  helpReply: z.object({ ...flags, ...template("helpReply") }),
  adminSummary: z.object({ ...flags, hour, ...template("adminSummary") }),
  signIn: z.object({ ...template("signIn") }),
  courseBought: z.object({ ...flags, ...template("courseBought") }),
  accessEnded: z.object({ ...flags, ...template("accessEnded") }),
  accessEndedDispute: z.object({ ...flags, ...template("accessEndedDispute") }),
  paymentFailed: z.object({ ...flags, ...template("paymentFailed") }),
});
export type Notifications = z.infer<typeof notificationsSchema>;

export function defaultNotifications(): Notifications {
  // House style (docs/features/notifications-and-email-log.md, "How the emails read"): "Hello {firstName}," first,
  // the key fact next, a short line ending in a colon that names the button, and no sign-off: every email ends with
  // the site's name, its address and why the email came.
  return {
    enrolled: {
      on: true,
      optOut: true,
      subject: "New course for you: {course}",
      body: "Hello {firstName},\n\nYou have been enrolled on {course}. Due date: {dueDate}.\n\nStart the course:\n\n{courseLink}",
    },
    dueSoon: {
      on: true,
      optOut: true,
      days: 7,
      subject: "{course} is due on {dueDate}",
      body: "Hello {firstName},\n\n{course} is due on {dueDate}. {progressLine}\n\n{goLine}\n\n{courseLink}",
    },
    overdue: {
      on: true,
      optOut: false,
      every: 7,
      times: 3,
      copyLead: true,
      subject: "{course} is overdue",
      body: "Hello {firstName},\n\n{course} was due on {dueDate} and is not finished yet. {progressLine}\n\n{goLine}\n\n{courseLink}\n\nIf you need more time, contact {contact}.",
    },
    stalled: {
      on: true,
      optOut: true,
      days: 14,
      every: 7,
      times: 2,
      subject: "Pick up where you left off: {course}",
      body: "Hello {firstName},\n\nYou have done {progress} of {course} so far.\n\nCarry on where you left off:\n\n{courseLink}",
    },
    // About the learner's real need: the lesson, the time it takes and the date it keeps them on track for.
    lessonReminder: {
      on: true,
      optOut: true,
      subject: "{course}: {minutes} minutes today",
      body: "Hello {firstName},\n\nNext in {course}: {lesson}. It takes about {minutes} minutes, and keeps you on track to finish by {finishDate}.\n\nCarry on:\n\n{courseLink}\n\nYou asked to be reminded at {time} on working days, until you finish.",
    },
    followUp: {
      on: true,
      optOut: true,
      subject: "{course}: {questions} questions to keep it fresh",
      body: "Hello {firstName},\n\nIt is {after} since you finished {course}. {questions} quick questions, under 3 minutes, show what has stuck. Your answers don't change your certificate.\n\nAnswer them here:\n\n{followUpLink}",
    },
    evidenceHandedIn: {
      on: true,
      optOut: true,
      subject: "Evidence to mark: {task}",
      body: "Hello {firstName},\n\n{sender} has handed in evidence for {task} in {course}.\n\nMark it:\n\n{evidenceLink}",
    },
    evidenceMarked: {
      on: true,
      optOut: false,
      subject: "Your evidence for {task}: {verdict}",
      body: "Hello {firstName},\n\nYour evidence for {task} in {course} has been marked: {verdict}.\n\n{comment}\n\n{detail}\n\nSee it in the course:\n\n{taskLink}",
    },
    sessionReminder: {
      on: true,
      optOut: true,
      days: 1,
      subject: "Coming up: {session}",
      body: "Hello {firstName},\n\nYou have a place on {session}, part of {course}: {when}. Where: {where}.\n\nIf you can no longer go, cancel your place so someone else can have it:\n\n{taskLink}",
    },
    attendanceMarked: {
      on: true,
      optOut: false,
      subject: "Your attendance at {session}: {verdict}",
      body: "Hello {firstName},\n\nYour attendance at {session} in {course} has been marked: {verdict}.\n\n{detail}\n\nSee it in the course:\n\n{taskLink}",
    },
    examResult: {
      on: false,
      optOut: true,
      subject: "Your result: {exam}",
      body: "Hello {firstName},\n\nYour result in {exam} ({course}): {result}.\n\n{topics}\n\nSee your results:\n\n{courseLink}",
    },
    certificate: {
      on: true,
      optOut: true,
      subject: "Your certificate for {course}",
      body: "Hello {firstName},\n\nWell done on completing {course}. Your certificate, number {certificateNumber}, is attached.\n\nDownload your certificate:\n\n{certificateLink}",
    },
    certificateExpiring: {
      on: true,
      optOut: true,
      days: 30,
      subject: "Your {course} certificate expires on {expiryDate}",
      body: "Hello {firstName},\n\nYour certificate for {course} expires on {expiryDate}. Take the course again to renew it.\n\nRenew your certificate:\n\n{courseLink}",
    },
    groupSummary: {
      on: true,
      optOut: true,
      hour: 8,
      subject: "This week in {groups}",
      body: "Hello {firstName},\n\nHere is who in {groups} needs to finish their courses.\n\nOverdue:\n{overdueList}\n\nDue in the next 14 days:\n{dueSoonList}\n\nSee your groups:\n\n{manageLink}",
    },
    reviewRequest: {
      on: true,
      optOut: false,
      subject: "Please review: {course}",
      body: "Hello {firstName},\n\n{sender} has asked you to review {course} (round {round}) by {reviewBy}.\n\n{note}\n\nReview the course:\n\n{reviewLink}",
    },
    reviewChanges: {
      on: true,
      optOut: false,
      subject: "Changes asked for: {course}",
      body: "Hello {firstName},\n\nThe reviewers of {course} have all decided, and changes were asked for in round {round}. The course is back in draft for you, with {openComments} open.\n\n{notes}\n\nRead the comments:\n\n{reviewLink}",
    },
    reviewApproved: {
      on: true,
      optOut: false,
      subject: "Approved, ready to publish: {course}",
      body: "Hello {firstName},\n\nEvery reviewer of {course} approved it in round {round}, so it is ready to publish.\n\n{notes}\n\nPublish the course:\n\n{publishLink}",
    },
    reviewReminder: {
      on: true,
      optOut: false,
      subject: "Reminder: please review {course}",
      body: "Hello {firstName},\n\n{sender} is reminding you that round {round} of {course} is waiting for your review, by {reviewBy}.\n\nReview the course:\n\n{reviewLink}",
    },
    reviewWithdrawn: {
      on: true,
      optOut: false,
      subject: "Review no longer needed: {course}",
      body: "Hello {firstName},\n\n{sender} no longer needs your review of {course} in round {round}. Your comments so far are kept with the course. There is nothing more for you to do.",
    },
    reviewQuestions: {
      on: true,
      optOut: false,
      subject: "Questions about your comments: {course}",
      body: "Hello {firstName},\n\n{sender} has questions about your comments on {course}:\n\n{questionList}\n\nAnswer beside each comment:\n\n{reviewLink}",
    },
    reviewVerdict: {
      on: true,
      optOut: true,
      subject: "{reviewer} has finished: {course}",
      body: "Hello {firstName},\n\n{reviewer} has finished with round {round} of {course}: {verdict}.\n\n{note}\n\nSee the review:\n\n{reviewLink}",
    },
    reviewSignoff: {
      on: true,
      optOut: false,
      subject: "Ready for your sign-off: {course}",
      body: "Hello {firstName},\n\nEvery reviewer approved round {round} of {course}. {sender} has named you as its final approver: Publish opens once you sign it off.\n\nRead the brief and sign it off, or send it back:\n\n{signoffLink}",
    },
    mention: {
      on: true,
      optOut: true,
      subject: "{sender} mentioned you: {course}",
      body: "Hello {firstName},\n\n{sender} mentioned you in a review comment on {course}:\n\n{comment}\n\nSee the comment:\n\n{commentLink}",
    },
    helpRequest: {
      on: true,
      optOut: true,
      subject: "{sender} asked for help",
      body: "Hello {firstName},\n\n{sender} asked for help from {place}:\n\n{message}\n\nReply to them:\n\n{requestLink}",
    },
    helpReply: {
      on: true,
      optOut: false,
      subject: "{sender} replied to your question",
      body: "Hello {firstName},\n\n{sender} replied to your question:\n\n{message}\n\nSee the whole conversation:\n\n{requestLink}",
    },
    adminSummary: {
      on: false,
      optOut: true,
      hour: 8,
      subject: "This week on {site}",
      body: "Hello {firstName},\n\nThese need your attention:\n\n{attentionList}\n\nOpen the dashboard:\n\n{dashboardLink}",
    },
    signIn: {
      subject: "Sign in to {site}",
      body: "Use this link to sign in to {site}. It works once and expires in {minutes} minutes:\n\n{link}\n\nIf you did not ask to sign in, you can ignore this email. Nobody can sign in without the link.",
    },
    courseBought: {
      on: true,
      optOut: false,
      subject: "Course bought: {course}",
      body: "Hello {firstName},\n\nThank you for buying {course} for {amount}. It is yours now. Stripe emails your receipt separately.\n\nStart the course:\n\n{courseLink}\n\nIf the link has expired, sign in to {site} with this email address.",
    },
    accessEnded: {
      on: true,
      optOut: false,
      subject: "Your access to {course} has ended",
      body: "Hello {firstName},\n\nYour payment of {amount} for {course} was refunded, so you no longer have the course. Your progress is kept if you buy it again.\n\nIf you have questions, contact {contact}.",
    },
    accessEndedDispute: {
      on: true,
      optOut: false,
      subject: "Your access to {course} has ended",
      body: "Hello {firstName},\n\nYour payment of {amount} for {course} was reversed by your bank or card provider, so you no longer have the course. Your progress is kept if you buy it again.\n\nIf you have questions, contact {contact}.",
    },
    paymentFailed: {
      on: true,
      optOut: false,
      subject: "Your payment for {course} didn't go through",
      body: "Hello {firstName},\n\nYour payment of {amount} for {course} didn't go through, so you haven't been charged and the course isn't yours yet. You can try again from the course's page:\n\n{courseLink}",
    },
  };
}

/** The settings each email has besides its wording, in words, for previews and the change history. */
export function describeEmailChange(key: EmailKey, before: object, after: object): string[] {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  const label = emailInfo[key].label;
  const lines: string[] = [];
  const names: Record<string, string> = {
    on: "Sent",
    optOut: "People can turn it off",
    days: key === "stalled" ? "Days without progress" : "Days before",
    every: "Repeat every (days)",
    times: "Times at most",
    copyLead: "Copy group leads into the last one",
    hour: "Hour on Mondays",
  };
  const show = (field: string, v: unknown) =>
    typeof v === "boolean"
      ? field === "on"
        ? v
          ? "on"
          : "off"
        : v
          ? "yes"
          : "no"
      : field === "hour"
        ? clock(Number(v))
        : String(v);
  for (const field of Object.keys(names))
    if (field in a && JSON.stringify(b[field]) !== JSON.stringify(a[field]))
      lines.push(`${label}: ${names[field]} ${show(field, b[field])} → ${show(field, a[field])}`);
  if (b.subject !== a.subject) lines.push(`${label}: subject changed`);
  if (b.body !== a.body) lines.push(`${label}: message changed`);
  return lines;
}

/** An hour of the day as people say it: 8am, 12 noon, 5pm. */
export function clock(h: number): string {
  if (h === 0) return "midnight";
  if (h === 12) return "12 noon";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

/** Every change between two versions of the notifications setting, in words. */
export function describeNotificationsChange(before: Notifications, after: Notifications): string[] {
  return emailKeys.flatMap((k) => describeEmailChange(k, before[k] ?? {}, after[k] ?? {}));
}
