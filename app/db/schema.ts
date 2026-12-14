import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { session, user } from "./auth-schema";
import { sealedBoolean, sealedJson, sealedLeaves, sealedReal, sealedText } from "./sealed";

/** Site-wide settings, validated by the configuration model before they are written. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only record of administrative actions, by people and by the AI assistant. */
export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  actorId: text("actor_id"),
  actorKind: text("actor_kind").notNull(),
  action: text("action").notNull(),
  /** What the action was on, as people read it (a course's title, a person's name): stored encrypted. */
  target: sealedText("target"),
  /** The ids of what it was on (`userId`, `courseId`) stay readable, so records are found by them. */
  details: sealedLeaves<unknown>("details"),
});

/** Fixed-window request counters, used to limit sign-in requests per address and per connection. */
export const requestLimits = pgTable("request_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
  count: integer("count").notNull(),
});

/** Every change to a setting, with the values before and after, so any change can be reviewed and undone. */
export const settingChanges = pgTable("setting_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  actorId: text("actor_id"),
  actorKind: text("actor_kind").notNull(),
  key: text("key").notNull(),
  before: sealedLeaves<unknown>("before").notNull(),
  after: sealedLeaves<unknown>("after").notNull(),
  undoOf: uuid("undo_of"),
});

/**
 * Groups: customer organisations, such as client companies or departments. Changed only through the configuration
 * route in `app/server/groups.server.ts`, which records every change for undo and audit.
 */
export const groups = pgTable(
  "groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    ref: text("ref").notNull().default(""),
    description: text("description").notNull().default(""),
    leadUserId: text("lead_user_id").references(() => user.id, { onDelete: "set null" }),
    /** How people join by rule (docs/features/admin-completion.md, section 2); null for by hand only. */
    rule: jsonb("rule"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("groups_name_unique").on(sql`lower(${t.name})`),
    index("groups_lead_idx").on(t.leadUserId),
  ],
);

/** Who is in which group. A person can be in several groups. Changed only through `app/server/members.server.ts`. */
export const groupMembers = pgTable(
  "group_members",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "restrict" }),
    /** manual (by hand, import or the group lead) or rule (added by the group's rule, and taken out by it). */
    source: text("source").notNull().default("manual"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.groupId] }), index("group_members_group_idx").on(t.groupId)],
);

/** Every email waiting to go or sent, with retries (decision 0009, docs/features/notifications-and-email-log.md). */
export const emailSends = pgTable(
  "email_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id").notNull(),
    kind: text("kind").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
    toEmail: sealedText("to_email").notNull(),
    /** A keyed hash of the address, to find an email by the address it went to (decision 0059). */
    toHash: text("to_hash"),
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: sealedText("last_error"),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** What an automatic email is about (an enrolment and due date, a certificate, a week): queued once only. */
    ref: text("ref"),
    /** The details known when it was queued; the wording is filled in when it is sent. */
    data: sealedLeaves<unknown>("data"),
    /** What was sent, for the log. Sign-in emails are kept without their link. */
    subject: sealedText("subject"),
    body: sealedText("body"),
    /** Each failed try and the email service's answer. */
    tries: jsonb("tries").notNull().default([]),
  },
  (t) => [
    index("email_sends_due_idx").on(t.status, t.nextAttemptAt),
    index("email_sends_user_idx").on(t.userId, t.kind),
    index("email_sends_batch_idx").on(t.batchId),
    index("email_sends_created_idx").on(t.createdAt),
    index("email_sends_to_idx").on(t.toHash),
    uniqueIndex("email_sends_once").on(t.kind, t.userId, t.ref),
  ],
);

/** The emails a person has turned off for themselves (only ones the site lets people turn off). */
export const emailPreferences = pgTable("email_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  off: text("off").array().notNull().default(sql`'{}'::text[]`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** When each person first and last signed in, kept after their sessions end. */
export const personActivity = pgTable("person_activity", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  firstSignedInAt: timestamp("first_signed_in_at", { withTimezone: true }).notNull().defaultNow(),
  lastSignedInAt: timestamp("last_signed_in_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The search index of people's names and email addresses, which are stored encrypted (decision 0059): one keyed
 * hash for each word of a name, for the whole email address and for its domain. Searching hashes the words typed
 * and matches them here, so whole words and whole addresses are found without the names being readable.
 */
export const personSearch = pgTable(
  "person_search",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    hash: text("hash").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.hash] }), index("person_search_hash_idx").on(t.hash)],
);

/**
 * Courses and course templates (decision 0007). The working draft is one validated document
 * (`app/config/course-model.ts`); publishing copies it into `course_versions`, which never change.
 * Changed only through `app/server/courses.server.ts`.
 */
export const courses = pgTable(
  "courses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    isTemplate: boolean("is_template").notNull().default(false),
    title: text("title").notNull(),
    state: text("state").notNull().default("draft"),
    draft: jsonb("draft").notNull(),
    draftRev: integer("draft_rev").notNull().default(1),
    publishedVersion: integer("published_version"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Who made the course or template: shown as its author. Null for those made before it was recorded. */
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When the course or template was put in the recycle bin, and by whom (decision 0067). While it is there it is
     * left out of every list and nobody can open it; it is deleted for good 30 days later, or when an administrator
     * empties it from the bin.
     */
    binnedAt: timestamp("binned_at", { withTimezone: true }),
    binnedBy: text("binned_by"),
    /**
     * The last number given to a review comment on the course. It only goes up, so a comment removed, even the
     * latest, never has its number given to another (docs/features/course-reviews.md, "Comments").
     */
    lastCommentNumber: integer("last_comment_number").notNull().default(0),
  },
  (t) => [index("courses_template_idx").on(t.isTemplate, t.updatedAt)],
);

/** Published versions of a course: an exact, unchanging copy of the draft at the moment of publishing. */
export const courseVersions = pgTable(
  "course_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    content: jsonb("content").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
    publishedBy: text("published_by"),
    /** The "What's new" note written on publishing (from Compare); null for versions published before it. */
    notes: text("notes"),
  },
  (t) => [uniqueIndex("course_versions_unique").on(t.courseId, t.version)],
);

/** Files uploaded for courses (images, videos, captions, documents), kept even when a draft stops using them, as versions may. */
export const courseFiles = pgTable(
  "course_files",
  {
    key: text("key").primaryKey(),
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    contentType: text("content_type").notNull(),
    uploadedBy: text("uploaded_by"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("course_files_course_idx").on(t.courseId)],
);

/**
 * SCORM packages uploaded for courses (decision 0008). Each file of a package is stored under
 * scorm/<package id>/<path> and served only from the separate content address.
 */
export const scormPackages = pgTable(
  "scorm_packages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "set null" }),
    /** uploading, then ready once every file has arrived. */
    state: text("state").notNull().default("uploading"),
    version: text("version").notNull(),
    title: text("title").notNull(),
    launch: text("launch").notNull(),
    fileName: text("file_name").notNull(),
    /** Pass mark, launch data and time limits read from the manifest. */
    info: jsonb("info").notNull(),
    /** Every file the package declared when the upload started: [{ path, size }]. */
    files: jsonb("files").notNull(),
    fileCount: integer("file_count").notNull(),
    totalBytes: integer("total_bytes").notNull(),
    uploadedBy: text("uploaded_by"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    /** The checks on the package once uploaded (docs/features/package-checks.md). */
    checks: jsonb("checks"),
    /** An administrator's recorded exception for failed checks: { by, name, reason, at }. */
    checksAccepted: sealedLeaves<unknown>("checks_accepted"),
  },
  (t) => [index("scorm_packages_course_idx").on(t.courseId)],
);

/** Files of a package that have arrived, so an upload is accepted only once it is complete. */
export const scormPackageFiles = pgTable(
  "scorm_package_files",
  {
    packageId: uuid("package_id")
      .notNull()
      .references(() => scormPackages.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    size: integer("size").notNull(),
  },
  (t) => [primaryKey({ columns: [t.packageId, t.path] })],
);

/**
 * One learner's attempts at a SCORM item. Every attempt is kept. `packageRev` changes when an author
 * replaces a package and chooses that learners start again.
 */
export const scormAttempts = pgTable(
  "scorm_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    userId: text("user_id").notNull(),
    packageId: uuid("package_id").notNull(),
    packageRev: integer("package_rev").notNull(),
    number: integer("number").notNull(),
    /** Every value the package has saved, keyed by data model element. */
    data: sealedJson<unknown>("data").notNull(),
    completion: text("completion").notNull().default("not attempted"),
    success: text("success").notNull().default("unknown"),
    scorePercent: sealedReal("score_percent"),
    /** Time in finished sessions, and in the session in progress, in seconds. */
    earlierSeconds: real("earlier_seconds").notNull().default(0),
    sessionSeconds: real("session_seconds").notNull().default(0),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    index("scorm_attempts_person_idx").on(t.courseId, t.itemId, t.userId),
    uniqueIndex("scorm_attempts_number").on(t.courseId, t.itemId, t.userId, t.packageRev, t.number),
  ],
);

/** Question banks: questions are kept here and reused by knowledge checks and exams (decision 0007). */
export const questionBanks = pgTable("question_banks", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** When the bank was put in the recycle bin, and by whom (decision 0067), as for courses. */
  binnedAt: timestamp("binned_at", { withTimezone: true }),
  binnedBy: text("binned_by"),
});

/** A question as it is now. Its earlier versions, and the version each answer saw, are in question_versions. */
export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bankId: uuid("bank_id")
      .notNull()
      .references(() => questionBanks.id, { onDelete: "cascade" }),
    format: text("format").notNull(),
    status: text("status").notNull().default("draft"),
    topic: text("topic").notNull().default(""),
    content: jsonb("content").notNull(),
    version: integer("version").notNull().default(1),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("questions_bank_idx").on(t.bankId, t.topic)],
);

/** Every version of a question. A version that has been answered is never changed. */
export const questionVersions = pgTable(
  "question_versions",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    content: jsonb("content").notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.questionId, t.version] })],
);

/** Learners' answers to questions, each tied to the exact version they saw. */
export const questionResponses = pgTable(
  "question_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: uuid("question_id").notNull(),
    version: integer("version").notNull(),
    userId: text("user_id").notNull(),
    /** check (practice) or exam. */
    context: text("context").notNull(),
    courseId: uuid("course_id"),
    itemId: text("item_id"),
    response: sealedJson<unknown>("response").notNull(),
    correct: sealedBoolean("correct").notNull(),
    score: sealedReal("score").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("question_responses_question_idx").on(t.questionId, t.version)],
);

/**
 * Exam attempts. Each keeps the exact questions it drew (with their versions) and every answer, so later
 * changes to questions or courses never alter it. Results change only through exam_result_changes.
 */
export const examAttempts = pgTable(
  "exam_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    courseVersion: integer("course_version").notNull(),
    itemId: text("item_id").notNull(),
    userId: text("user_id").notNull(),
    number: integer("number").notNull(),
    questions: jsonb("questions").notNull(),
    answers: sealedJson<unknown>("answers").notNull(),
    /** In forward-only exams, the furthest question reached; earlier answers can no longer change. */
    position: integer("position").notNull().default(0),
    /** The time allowed and any adjustment, as they were when the attempt started. */
    allowedSeconds: integer("allowed_seconds"),
    adjustment: jsonb("adjustment"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** True when the time ran out and the attempt was handed in for the learner. */
    timedOut: boolean("timed_out").notNull().default(false),
    // Results are stored encrypted (ASVS 6.1.1, decision 0059): app/db/sealed.ts.
    score: sealedReal("score"),
    maxScore: sealedReal("max_score"),
    percent: sealedReal("percent"),
    passed: sealedBoolean("passed"),
    results: sealedJson<unknown>("results"),
  },
  (t) => [
    index("exam_attempts_person_idx").on(t.courseId, t.itemId, t.userId),
    uniqueIndex("exam_attempts_number").on(t.courseId, t.itemId, t.userId, t.number),
  ],
);

/** Reasonable adjustments for one person on one exam: extra time or no time limit. */
export const examAdjustments = pgTable(
  "exam_adjustments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    userId: text("user_id").notNull(),
    extraPercent: integer("extra_percent").notNull().default(0),
    noLimit: boolean("no_limit").notNull().default(false),
    note: text("note").notNull().default(""),
    /** Attempts allowed on top of the exam's own limit. */
    extraAttempts: integer("extra_attempts").notNull().default(0),
    grantedBy: text("granted_by"),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("exam_adjustments_person").on(t.courseId, t.itemId, t.userId)],
);

/** Every change made to an exam result after it was marked, with the reason. */
export const examResultChanges = pgTable("exam_result_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  attemptId: uuid("attempt_id")
    .notNull()
    .references(() => examAttempts.id, { onDelete: "cascade" }),
  // The result before and after, stored encrypted like the attempt's own (decision 0059).
  before: sealedJson<unknown>("before").notNull(),
  after: sealedJson<unknown>("after").notNull(),
  reason: sealedText("reason").notNull(),
  changedBy: text("changed_by"),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Who is enrolled on which course, and on which published version. A row is kept when someone leaves or is
 * removed, so their record stays; enrolling again reopens it.
 */
export const enrolments = pgTable(
  "enrolments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseVersion: integer("course_version").notNull(),
    /** admin, group or self. */
    source: text("source").notNull(),
    /** active, completed, left or removed. */
    status: text("status").notNull().default("active"),
    enrolledBy: text("enrolled_by"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    accessEndsAt: timestamp("access_ends_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** When progress was last reset: work before this no longer counts (it is kept). */
    resetAt: timestamp("reset_at", { withTimezone: true }),
    /** The learner's place: the item they last opened, when, and on what (docs/features/course-view.md). */
    placeItemId: text("place_item_id"),
    placeAt: timestamp("place_at", { withTimezone: true }),
    placeDevice: text("place_device"),
    /**
     * The learner's plan for the course (docs/features/learner-plan.md, decision 0073): their role, how much they
     * knew, when they are reminded, and the modules a needs check showed they know. Null until they make one.
     */
    plan: jsonb("plan"),
  },
  (t) => [
    uniqueIndex("enrolments_person").on(t.courseId, t.userId),
    index("enrolments_user_idx").on(t.userId),
  ],
);

/** Groups whose members are enrolled on a course automatically, including people who join later. */
export const courseGroups = pgTable(
  "course_groups",
  {
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    assignedBy: text("assigned_by"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.groupId] })],
);

/** Pages, videos and documents a learner has finished. */
export const itemProgress = pgTable(
  "item_progress",
  {
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }).notNull().defaultNow(),
    /** How it was done when not by the learner opening it: "needs-check" for a module the needs check showed they know. */
    via: text("via"),
  },
  (t) => [primaryKey({ columns: [t.enrolmentId, t.itemId] })],
);

/**
 * Follow-up quizzes after a course (docs/features/learner-plan.md, decision 0073): one row for each a learner is
 * given, a set number of days after finishing. It keeps the questions drawn, with the outcomes each covers, and once
 * answered the results by outcome (stored encrypted, decision 0059), which is what the course's designer sees.
 */
export const followUps = pgTable(
  "follow_ups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    /** Days after finishing it is given: 7, 30, 90 or 180. */
    day: integer("day").notNull(),
    /** The questions drawn, in order: id, version and the outcomes (by place in the list) each covers. */
    questions: jsonb("questions").notNull(),
    /** Once answered: for each outcome, how many of its questions were right. */
    results: sealedJson<unknown>("results"),
    drawnAt: timestamp("drawn_at", { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("follow_ups_enrolment_day").on(t.enrolmentId, t.day)],
);

/**
 * A learner's answers to a feedback form in a course (decision 0074): one row for each learner and form, the latest
 * answers kept. Stored encrypted (decision 0059); the designer sees them counted, never by name.
 */
export const formResponses = pgTable(
  "form_responses",
  {
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    /** The answer chosen for each question, by its id, and the comment if one was written. */
    answers: sealedJson<unknown>("answers").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.enrolmentId, t.itemId] })],
);

/**
 * A learner's evidence for an evidence task (decision 0077): one for each place on a course and task. It is kept
 * while the learner gathers it (`draft`), then handed in (`waiting`) until an assessor marks it `accepted` or `more`
 * (needs more), with a comment. A required task counts as done only once accepted. The note and the comment are
 * stored encrypted (decision 0059).
 */
export const evidenceSubmissions = pgTable(
  "evidence_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    status: text("status").notNull().default("draft"),
    note: sealedText("note").notNull().default(""),
    handedInAt: timestamp("handed_in_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    comment: sealedText("comment").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("evidence_submissions_place_idx").on(t.enrolmentId, t.itemId),
    index("evidence_submissions_status_idx").on(t.status, t.handedInAt),
  ],
);

/**
 * The files a learner adds to their evidence (decision 0077), kept in storage under evidence/ and reached only through
 * the evidence's own address, which checks who is asking. Deleting a row queues its file for deletion from storage.
 */
export const evidenceFiles = pgTable(
  "evidence_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => evidenceSubmissions.id, { onDelete: "cascade" }),
    ownerId: text("owner_id").notNull(),
    key: text("key").notNull(),
    name: sealedText("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("evidence_files_submission_idx").on(t.submissionId)],
);

/**
 * Places booked on a live session (decision 0077): one for each place on a course and session, removed when the
 * learner cancels. The organiser marks who attended (`yes` or `no`); attending completes the item.
 */
export const liveBookings = pgTable(
  "live_bookings",
  {
    enrolmentId: uuid("enrolment_id")
      .notNull()
      .references(() => enrolments.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    bookedAt: timestamp("booked_at", { withTimezone: true }).notNull().defaultNow(),
    attended: text("attended"),
    markedAt: timestamp("marked_at", { withTimezone: true }),
    markedBy: text("marked_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [primaryKey({ columns: [t.enrolmentId, t.itemId] }), index("live_bookings_item_idx").on(t.itemId)],
);

/** Certificates issued on completion, with everything printed on them fixed at the time of issue. */
export const certificates = pgTable(
  "certificates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    enrolmentId: uuid("enrolment_id").references(() => enrolments.id, { onDelete: "set null" }),
    userId: text("user_id").notNull(),
    courseId: uuid("course_id"),
    courseVersion: integer("course_version").notNull(),
    // The name printed on it, stored encrypted (decision 0059).
    learnerName: sealedText("learner_name").notNull(),
    courseTitle: text("course_title").notNull(),
    organisation: text("organisation").notNull().default(""),
    cpdHours: real("cpd_hours"),
    /** The course's logo when the certificate was issued (decision 0089), as a stored file; null for none. */
    courseLogoKey: text("course_logo_key"),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /**
     * When finishing was taken back (decision 0081), and why in plain words: the certificate is kept, so its code
     * says it was withdrawn and when, but is no longer offered or counted. Null while it stands.
     */
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawnReason: text("withdrawn_reason"),
  },
  (t) => [
    uniqueIndex("certificates_number").on(t.number),
    index("certificates_user_idx").on(t.userId),
    // Found from the enrolment it was issued for, on Home and in reports: without this, every certificate is read.
    index("certificates_enrolment_idx").on(t.enrolmentId),
  ],
);

/** A course's reference material (docs/features/course-reviews.md). Never shown to learners. */
export const courseSources = pgTable(
  "course_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** brief, lms, package or background. */
    use: text("use").notNull(),
    version: integer("version").notNull().default(1),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("course_sources_course_idx").on(t.courseId)],
);

/** Every version of a source file. */
export const courseSourceVersions = pgTable(
  "course_source_versions",
  {
    sourceId: uuid("source_id")
      .notNull()
      .references(() => courseSources.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    fileKey: text("file_key").notNull(),
    fileName: text("file_name").notNull(),
    size: integer("size").notNull(),
    contentType: text("content_type").notNull(),
    uploadedBy: text("uploaded_by"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.version] })],
);

/** A round of review: who reviews, by when, and a copy of the course and its sources as sent. */
export const reviewRounds = pgTable(
  "review_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    content: jsonb("content").notNull(),
    sources: jsonb("sources").notNull(),
    note: sealedText("note").notNull().default(""),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    sentBy: text("sent_by"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    /** approved or changes, once every reviewer has decided. */
    outcome: text("outcome"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    // Added with the Review stage (decision 0075).
    /** The final approver named for this round, whose sign-off opens Publish where the site's rule asks for one. */
    approverId: text("approver_id"),
    /** What the final approver reads on their page, written by the course's designer. */
    approverBrief: sealedText("approver_brief").notNull().default(""),
    /** The final approver's verdict: signed or returned, once given. */
    signoff: text("signoff"),
    signoffNote: sealedText("signoff_note").notNull().default(""),
    signoffAt: timestamp("signoff_at", { withTimezone: true }),
    /** Whether the designer turned on Claude's summary of this round, and the summary they kept. */
    summaryOn: boolean("summary_on").notNull().default(false),
    summary: sealedText("summary").notNull().default(""),
    /** Whether the final approver turned on their own Claude for this sign-off. */
    approverClaude: boolean("approver_claude").notNull().default(false),
  },
  (t) => [uniqueIndex("review_rounds_number").on(t.courseId, t.number)],
);

export const reviewReviewers = pgTable(
  "review_reviewers",
  {
    roundId: uuid("round_id")
      .notNull()
      .references(() => reviewRounds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    /** approve or changes, once decided. */
    decision: text("decision"),
    note: sealedText("note").notNull().default(""),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    // Added with the Review stage (decision 0075).
    /** The reviewer this one took over from, whose comments so far they pick up. */
    handedFrom: text("handed_from"),
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
    /** Whether this reviewer turned on their own Claude for this review. */
    claude: boolean("claude").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.roundId, t.userId] })],
);

/**
 * Reviewers taken off a round (decision 0075): withdrawn, or replaced by someone else. Their comments stay with the
 * course; this keeps who left and when, for the designer's record of the round.
 */
export const reviewLeft = pgTable(
  "review_left",
  {
    roundId: uuid("round_id")
      .notNull()
      .references(() => reviewRounds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    /** The reviewer who took over, when they were replaced. */
    replacedBy: text("replaced_by"),
    leftAt: timestamp("left_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roundId, t.userId] })],
);

/**
 * Comments a reviewer's own Claude drafted for them (decision 0075), seen only by that reviewer until they keep one,
 * which makes it a comment of theirs, or discard it, which deletes it.
 */
export const reviewDrafts = pgTable(
  "review_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    roundId: uuid("round_id")
      .notNull()
      .references(() => reviewRounds.id, { onDelete: "cascade" }),
    authorId: text("author_id").notNull(),
    anchor: jsonb("anchor").notNull(),
    text: sealedText("text").notNull(),
    label: text("label").notNull().default(""),
    severity: text("severity").notNull().default("suggestion"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("review_drafts_author_idx").on(t.authorId, t.courseId)],
);

/** Review comments, pinned to where they were made, with replies. */
export const reviewComments = pgTable(
  "review_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    roundId: uuid("round_id").references(() => reviewRounds.id, { onDelete: "set null" }),
    parentId: uuid("parent_id"),
    authorId: text("author_id").notNull(),
    /** Where the comment is pinned: an item, a block, course details or rules, an item's settings, or a package screen. */
    anchor: jsonb("anchor").notNull(),
    text: sealedText("text").notNull(),
    imageKey: text("image_key"),
    /** The people mentioned with @, as user ids. */
    mentions: jsonb("mentions").notNull().default([]),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Added with the reviewer's tools (decision 0057). Comments made before them have no label and are suggestions.
    /** A one-tap label (app/config/review-model.ts, COMMENT_LABELS), or empty. */
    label: text("label").notNull().default(""),
    /** must (must fix) or suggestion. */
    severity: text("severity").notNull().default("suggestion"),
    /** The wording a reviewer suggests in place of the words the comment quotes; null for an ordinary comment. */
    suggestion: sealedText("suggestion"),
    /** When a course builder accepted the suggested wording into the draft, and who. */
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: text("accepted_by"),
    /**
     * A comment's number on the course, given when it is made and kept for good, so a removed comment leaves a gap
     * rather than renumbering the ones after it. Replies have none.
     */
    number: integer("number"),
    // Added with the Review stage (decision 0075).
    /**
     * A designer's reply held back until they send all their questions to the reviewer in one go; seen only by its
     * writer while held.
     */
    held: boolean("held").notNull().default(false),
    /** How a comment came to be done: "changed" when the designer changed the place it is about. */
    resolvedHow: text("resolved_how").notNull().default(""),
  },
  (t) => [
    index("review_comments_course_idx").on(t.courseId),
    uniqueIndex("review_comments_number_unique").on(t.courseId, t.number),
  ],
);

/**
 * What a reviewer attaches (decision 0057): a file, a picture, a link or a spoken comment on a comment, or a
 * reference of their own for a round (no comment). Files are kept in storage under review/ and reached only through
 * the review, which checks who is asking.
 */
export const reviewAttachments = pgTable(
  "review_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => reviewComments.id, { onDelete: "cascade" }),
    /** For a reference: the round it goes to the author with. */
    roundId: uuid("round_id").references(() => reviewRounds.id, { onDelete: "cascade" }),
    ownerId: text("owner_id").notNull(),
    /** file, picture, link or recording. */
    kind: text("kind").notNull(),
    name: sealedText("name").notNull(),
    /** For a picture: the short description its attacher gave, its text alternative (WCAG 1.1.1). */
    description: sealedText("description"),
    url: text("url"),
    fileKey: text("file_key"),
    contentType: text("content_type"),
    size: integer("size"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("review_attachments_comment_idx").on(t.commentId),
    index("review_attachments_round_idx").on(t.roundId),
  ],
);

/** The pages a reviewer has ticked off as checked in a round (decision 0057). */
export const reviewChecks = pgTable(
  "review_checks",
  {
    roundId: uuid("round_id")
      .notNull()
      .references(() => reviewRounds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    itemId: text("item_id").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roundId, t.userId, t.itemId] })],
);

/**
 * Stored files waiting to be deleted (decision 0057): queued where the database change happens (a comment
 * deleted by the clear-out, a person deleted) and deleted from storage by the hourly job, which holds the storage.
 */
export const storageDeletions = pgTable("storage_deletions", {
  key: text("key").primaryKey(),
  queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The stored files of a deleted course (decision 0063), held while the deletion can still be undone: its uploads
 * (`file`), its SCORM packages (`package`, keyed `scorm/<package id>/`), its source documents (`source`) and what
 * reviewers attached (`review`). Undoing the deletion takes its uploads and packages back; once it can no longer be
 * undone, the hourly clean-up deletes each one no other course still uses.
 */
export const deletedCourseFiles = pgTable(
  "deleted_course_files",
  {
    key: text("key").primaryKey(),
    kind: text("kind").notNull(),
    courseId: uuid("course_id").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("deleted_course_files_due_idx").on(t.deletedAt),
    index("deleted_course_files_course_idx").on(t.courseId),
  ],
);

/** Sign-ins and sign-in links asked for (docs/features/person-page.md). Device and browser only; no address. */
export const signInEvents = pgTable(
  "sign_in_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** signed-in or link-requested. */
    kind: text("kind").notNull(),
    device: text("device").notNull().default(""),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sign_in_events_user_idx").on(t.userId, t.at)],
);

/** Time learning, per person, course and day, counted only while the person is active on a course page. */
export const learningTime = pgTable(
  "learning_time",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    seconds: integer("seconds").notNull().default(0),
    sessions: integer("sessions").notNull().default(0),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.courseId, t.day] }),
    // Who learnt on each day, for the dashboard: without it, a large site's every day of learning was sorted.
    index("learning_time_day_user_idx").on(t.day, t.userId),
  ],
);

/** Published versions of the terms of use and the privacy notice (docs/features/terms-and-privacy.md). Never changed. */
export const policyVersions = pgTable(
  "policy_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    doc: text("doc").notNull(),
    version: integer("version").notNull(),
    body: text("body").notNull(),
    changes: text("changes").notNull().default(""),
    /** Whether everyone must accept this version again. */
    reaccept: boolean("reaccept").notNull().default(true),
    publishedBy: text("published_by"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("policy_versions_doc_version").on(t.doc, t.version)],
);

/** Who accepted (or confirmed reading) which version, and when. */
export const policyAcceptances = pgTable(
  "policy_acceptances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    doc: text("doc").notNull(),
    version: integer("version").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("policy_acceptances_user_idx").on(t.userId, t.doc)],
);

/** People who signed themselves up (docs/features/sign-in-and-sessions.md), until they have given their name. */
export const selfSignups = pgTable("self_signups", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

/** Requests from people to have their account deleted, until an administrator closes them. */
export const deletionRequests = pgTable(
  "deletion_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by"),
    note: sealedText("note").notNull().default(""),
  },
  (t) => [index("deletion_requests_open_idx").on(t.closedAt)],
);

/** How many times each question has been shown in exams since it was last brought back (docs/features/exam-integrity.md). */
export const questionExposure = pgTable("question_exposure", {
  questionId: uuid("question_id").primaryKey(),
  shown: integer("shown").notNull().default(0),
  since: timestamp("since", { withTimezone: true }).notNull().defaultNow(),
});

/** What happened during an exam attempt: leaving the page or full screen, pasting, reloading, time on questions. */
export const examAttemptEvents = pgTable(
  "exam_attempt_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    questionId: text("question_id"),
    seconds: real("seconds"),
  },
  (t) => [index("exam_attempt_events_attempt_idx").on(t.attemptId, t.at)],
);

/** Attempts the answer-pattern checks flagged for a person to look at, and the outcome of the review. */
export const examIntegrityFlags = pgTable(
  "exam_integrity_flags",
  {
    attemptId: uuid("attempt_id")
      .primaryKey()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull(),
    itemId: text("item_id").notNull(),
    userId: text("user_id").notNull(),
    reasons: sealedLeaves<unknown>("reasons").notNull(),
    status: text("status").notNull().default("review"),
    note: sealedText("note").notNull().default(""),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("exam_integrity_flags_status_idx").on(t.status, t.createdAt)],
);

/** Each person's profile field values (docs/features/profile-fields.md); personal fields are stored encrypted. */
export const personFields = pgTable(
  "person_fields",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fieldKey: text("field_key").notNull(),
    value: text("value").notNull(),
    encrypted: boolean("encrypted").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.fieldKey] }),
    index("person_fields_value_idx").on(t.fieldKey, t.value),
  ],
);

/** People added as managers of a group (group leads can manage their group without a row here). */
export const groupManagers = pgTable(
  "group_managers",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    addedBy: text("added_by"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("group_managers_user_idx").on(t.userId)],
);

/** Administrators' notes about a person. */
export const personNotes = pgTable(
  "person_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    authorId: text("author_id"),
    text: sealedText("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("person_notes_user_idx").on(t.userId)],
);

// Sign-in tables (users, sessions, sign-in links, rate limits), generated by the Better Auth CLI.
/**
 * Changes Claude has prepared for a person through the connection (docs/features/admin-assistant.md, section 4).
 * Nothing is applied until that person saves it on the site's "Check before saving" page, through the normal
 * functions, so Change history, the audit log and undo work as for any change.
 */
export const claudeProposals = pgTable(
  "claude_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "enrol" or "settings". */
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    payload: jsonb("payload").notNull(),
    /** "waiting", "saved", "cancelled". A waiting proposal past its expiry can no longer be saved. */
    status: text("status").notNull().default("waiting"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** The settings change it became, for "prepared by Claude" in Change history. */
    changeId: uuid("change_id"),
  },
  (t) => [index("claude_proposals_user_idx").on(t.userId, t.createdAt)],
);

export * from "./auth-schema";

/** An administrator viewing the site as one learner (docs/features/admin-completion.md, section 1), per signed-in session. */
export const viewingAs = pgTable("viewing_as", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => session.id, { onDelete: "cascade" }),
  adminId: text("admin_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * What the site itself keeps track of between runs, such as the newest version found on the release list
 * (decision 27). Written by the site, never by people: their settings are in `settings`.
 */
export const siteState = pgTable("site_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Secrets an administrator enters, such as an AI provider's key: encrypted, never in the settings or their history. */
export const siteSecrets = pgTable("site_secrets", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  /** The last four characters, to show which key is saved. */
  hint: text("hint").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

/**
 * Per-person state (docs/features/learner-completion.md): notifications read and the tour; and, for everyone,
 * whether they show help hints (docs/features/context-help.md), chosen in Account settings, and the screen tours
 * they have finished, skipped or said no to (rule B52), so none is offered twice on any device.
 */
export const learnerState = pgTable("learner_state", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  notificationsReadAt: timestamp("notifications_read_at", { withTimezone: true }),
  tourDoneAt: timestamp("tour_done_at", { withTimezone: true }),
  toursSeen: jsonb("tours_seen").$type<string[]>().notNull().default([]),
  helpHints: boolean("help_hints").notNull().default(true),
});

/**
 * Help requests (docs/features/learner-journey.md, section 10): a learner asks from any page, with the place
 * attached; administrators (or the group's lead) reply and close.
 */
export const helpRequests = pgTable(
  "help_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The page it was asked from, and what it was about, as shown to whoever answers. */
    path: text("path").notNull().default(""),
    placeLabel: sealedText("place_label").notNull().default(""),
    courseId: uuid("course_id"),
    itemId: text("item_id"),
    status: text("status").notNull().default("new"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [
    index("help_requests_status_idx").on(t.status, t.updatedAt),
    index("help_requests_user_idx").on(t.userId),
  ],
);

/** The messages in a help request: the question first, then replies, oldest first. */
export const helpRequestMessages = pgTable(
  "help_request_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => helpRequests.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    body: sealedText("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("help_request_messages_request_idx").on(t.requestId, t.createdAt)],
);

/**
 * The site's xAPI record store (decision 0016): statements from courses (cmi5 and xAPI launches) and from other
 * learning tools with a connection. A statement is never changed; voiding marks it.
 */
export const xapiStatements = pgTable(
  "xapi_statements",
  {
    id: uuid("id").primaryKey(),
    stored: timestamp("stored", { withTimezone: true }).notNull().defaultNow(),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    /** The actor as one key (mbox, mbox_sha1sum, openid or account), for filtering. */
    actorKey: text("actor_key").notNull(),
    verbId: text("verb_id").notNull(),
    /** The object's id when it is an activity (or the voided statement's id for a voiding statement). */
    objectId: text("object_id").notNull().default(""),
    registration: uuid("registration"),
    statement: jsonb("statement").notNull(),
    voided: boolean("voided").notNull().default(false),
    /** Who sent it: a launch session or a connection. */
    sessionId: uuid("session_id"),
    connectionId: uuid("connection_id"),
    /** The person on the site it is about, when known. */
    userId: text("user_id"),
    /** Sent during a preview or test run, not by a learner. */
    preview: boolean("preview").notNull().default(false),
  },
  (t) => [
    index("xapi_statements_stored_idx").on(t.stored),
    index("xapi_statements_actor_idx").on(t.actorKey),
    index("xapi_statements_verb_idx").on(t.verbId),
    index("xapi_statements_object_idx").on(t.objectId),
    index("xapi_statements_registration_idx").on(t.registration),
    index("xapi_statements_user_idx").on(t.userId),
  ],
);

/** xAPI documents: activity state, activity profiles and agent profiles. */
export const xapiDocuments = pgTable(
  "xapi_documents",
  {
    /** state, activity-profile or agent-profile. */
    kind: text("kind").notNull(),
    activityId: text("activity_id").notNull().default(""),
    agentKey: text("agent_key").notNull().default(""),
    registration: text("registration").notNull().default(""),
    docId: text("doc_id").notNull(),
    contentType: text("content_type").notNull(),
    /** The document as text, or base64 for anything that isn't text. */
    body: text("body").notNull(),
    base64: boolean("base64").notNull().default(false),
    etag: text("etag").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.activityId, t.agentKey, t.registration, t.docId] })],
);

/** One launch of a cmi5 or xAPI course: its one-time fetch code, its token and what it has reported. */
export const xapiSessions = pgTable(
  "xapi_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    packageId: uuid("package_id").notNull(),
    /** The learner's attempt, or none for a preview or test run. */
    attemptId: uuid("attempt_id"),
    registration: uuid("registration").notNull(),
    activityId: text("activity_id").notNull(),
    actor: jsonb("actor").notNull(),
    /** cmi5 or xapi. */
    kind: text("kind").notNull(),
    launchMode: text("launch_mode").notNull().default("Normal"),
    tokenHash: text("token_hash").notNull(),
    fetchHash: text("fetch_hash"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    launchedAt: timestamp("launched_at", { withTimezone: true }).notNull().defaultNow(),
    lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    initializedAt: timestamp("initialized_at", { withTimezone: true }),
    terminatedAt: timestamp("terminated_at", { withTimezone: true }),
    abandonedAt: timestamp("abandoned_at", { withTimezone: true }),
    /** What the launch has reported, in the form SCORM 2004 results are kept (for previews and test runs too). */
    data: jsonb("data").notNull().default({}),
    statements: integer("statements").notNull().default(0),
    satisfiedAt: timestamp("satisfied_at", { withTimezone: true }),
    /** Statements refused under cmi5's rules, for test runs. */
    refused: jsonb("refused").notNull().default([]),
  },
  (t) => [index("xapi_sessions_registration_idx").on(t.registration)],
);

/** Another learning tool allowed to send statements to the site's record store, or read them. */
export const xapiConnections = pgTable("xapi_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  key: text("key").notNull().unique(),
  secretHash: text("secret_hash").notNull(),
  canWrite: boolean("can_write").notNull().default(true),
  canRead: boolean("can_read").notNull().default(false),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  /** The end of the last day the secret works, at most two years after it was made (app/lib/key-dates.ts). */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
});

/** Sending a copy of every statement to another record store (one row at most). */
export const xapiForwarding = pgTable("xapi_forwarding", {
  id: integer("id").primaryKey().default(1),
  on: boolean("on").notNull().default(false),
  endpoint: text("endpoint").notNull(),
  key: text("key").notNull(),
  /** Encrypted with the site's secret. */
  secretEncrypted: text("secret_encrypted").notNull(),
  lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
  lastError: text("last_error"),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Jobs a person lines up for their own Claude while building a course, collected by Claude through its
 * connection (docs/features/course-builder-claude.md, decision 0019).
 */
export const courseClaudeJobs = pgTable(
  "course_claude_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The builder stage it was added from: sources, brief, outline, content, test, look; or build. */
    stage: text("stage").notNull(),
    /** What to do, such as "Make it plainer". */
    action: text("action").notNull(),
    /** Where it points, in the person's words, such as "Page 5, first paragraph". */
    whereLabel: text("where_label").notNull().default(""),
    detail: text("detail").notNull().default(""),
    itemId: text("item_id"),
    blockId: text("block_id"),
    /** "waiting", "handed_over", "collected", "done" or "removed". */
    status: text("status").notNull().default("waiting"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    handedOverAt: timestamp("handed_over_at", { withTimezone: true }),
    collectedAt: timestamp("collected_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    /** Claude's note when it marked the job done. */
    doneNote: text("done_note").notNull().default(""),
  },
  (t) => [index("course_claude_jobs_course_idx").on(t.courseId, t.userId, t.status)],
);

/**
 * Drafts Claude sent for a course, each waiting for the person to keep or discard. The payload was checked
 * against the course model when it arrived and is checked again when kept.
 */
export const courseClaudeDrafts = pgTable(
  "course_claude_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => courseClaudeJobs.id, { onDelete: "set null" }),
    /** "brief", "card", "outline", "page", "block", "questions", "icon" or "note". */
    kind: text("kind").notNull(),
    stage: text("stage").notNull(),
    itemId: text("item_id"),
    blockId: text("block_id"),
    title: text("title").notNull(),
    /** Claude's note to the person. */
    note: text("note").notNull().default(""),
    payload: jsonb("payload").notNull(),
    /** A fingerprint of the target as it was when the draft was sent, to show when it has changed since. */
    basis: text("basis").notNull().default(""),
    /** "waiting", "kept" or "discarded". */
    status: text("status").notNull().default("waiting"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** The Change history entries it became, for "prepared by Claude" and Undo. */
    changeId: uuid("change_id"),
    extraChangeId: uuid("extra_change_id"),
  },
  (t) => [index("course_claude_drafts_course_idx").on(t.courseId, t.userId, t.status)],
);

/**
 * Each person's own record of what their AI has sent the site (decision 0071): when, which tool, what it was in the
 * site's own words, which course, its size and what became of it. Never the content itself, so a discarded draft
 * leaves only this line behind. Seen only by the person it belongs to.
 */
export const claudeArrivals = pgTable(
  "claude_arrivals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    /** What it was, in the site's words ("Page for “Storing chemicals”", "Enrol 3 people on ..."). */
    what: text("what").notNull(),
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "set null" }),
    courseTitle: text("course_title").notNull().default(""),
    bytes: integer("bytes").notNull().default(0),
    /** "waiting", "kept", "discarded", "saved", "cancelled", "done" or "refused". */
    outcome: text("outcome").notNull(),
    /** For a refusal: why, in the site's words, never repeating what was sent. */
    reason: text("reason").notNull().default(""),
    draftId: uuid("draft_id"),
    proposalId: uuid("proposal_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    index("claude_arrivals_user_idx").on(t.userId, t.createdAt),
    index("claude_arrivals_draft_idx").on(t.draftId),
    index("claude_arrivals_proposal_idx").on(t.proposalId),
  ],
);

/** The text taken from one version of a source document, worked out once so it can be read a section at a time. */
export const courseSourceTexts = pgTable(
  "course_source_texts",
  {
    sourceId: uuid("source_id")
      .notNull()
      .references(() => courseSources.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    /** Goes up when the reading code changes, so earlier results are worked out again. */
    reader: integer("reader").notNull(),
    readable: boolean("readable").notNull(),
    /** Why it cannot be read, in plain words. */
    reason: text("reason").notNull().default(""),
    /** How many pages, slides or sheets, where the file has them. */
    units: integer("units"),
    unitName: text("unit_name").notNull().default(""),
    content: text("content").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.version] })],
);

/**
 * An add-on's own records (docs/features/add-ons.md, access `storage.own`): values it keeps by key. Each row
 * belongs to one add-on, and the interface an add-on is handed reads and writes only its own.
 */
export const addonRecords = pgTable(
  "addon_records",
  {
    addonId: text("addon_id").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.addonId, t.key] })],
);

/**
 * Each add-on's own files (access `storage.own`, docs/add-ons/interface.md): the add-on's name for each, where the
 * site's file storage keeps it, and its type and size. No other add-on can reach them.
 */
export const addonFiles = pgTable(
  "addon_files",
  {
    addonId: text("addon_id").notNull(),
    name: text("name").notNull(),
    storageKey: text("storage_key").notNull(),
    type: text("type").notNull(),
    size: integer("size").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.addonId, t.name] })],
);

/**
 * A person's second sign-in check (decision 0034): their authenticator app's key, encrypted with the site's
 * secret, and their unused backup codes, as hashes only. Not confirmed until the first right code.
 */
export const signInChecks = pgTable("sign_in_checks", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  secret: text("secret").notNull(),
  backupCodes: jsonb("backup_codes").$type<string[]>().notNull().default([]),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  /** The last time step a code was accepted for, so a code works once. */
  lastStep: integer("last_step"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Where each sign-in stands with the second check: wrong codes so far, and when it was passed. */
export const sessionChecks = pgTable("session_checks", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => session.id, { onDelete: "cascade" }),
  passedAt: timestamp("passed_at", { withTimezone: true }),
  failures: integer("failures").notNull().default(0),
  /** The last time the person proved who they are in this sign-in, for the riskiest actions (ASVS 4.0.3 V4.3.3). */
  provedAt: timestamp("proved_at", { withTimezone: true }),
});

/**
 * Passkeys and security keys (ASVS 4.0.3 V2.3.2; app/server/passkeys.server.ts): the public key an authenticator
 * made for this site, never anything secret. The counter shows up a copied key.
 */
export const passkeys = pgTable(
  "passkeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The authenticator's own id for the key, base64url. */
    credentialId: text("credential_id").notNull(),
    /** The public key as a COSE key, base64url. */
    publicKey: text("public_key").notNull(),
    algorithm: integer("algorithm").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("passkeys_credential_unique").on(t.credentialId),
    index("passkeys_user_idx").on(t.userId),
  ],
);

/**
 * Browsers a person has signed in on, known by a random token in a cookie of their own and kept here only as a
 * hash, so a sign-in from any other browser sends them a notice (ASVS 4.0.3 V2.2.3).
 */
export const knownDevices = pgTable(
  "known_devices",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    device: text("device").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.tokenHash] })],
);

/**
 * Feedback a member of staff sent to Kanati (decision 0035), so they can see what they sent and how it stands.
 * The check code Kanati gave it, encrypted with the site's secret, is what lets the site ask Kanati for its status.
 */
export const feedbackReports = pgTable(
  "feedback_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reference: text("reference").notNull(),
    kind: text("kind").notNull(),
    message: text("message").notNull(),
    page: text("page").notNull().default(""),
    check: text("check"),
    /** Kanati's word for how it stands: new, fixing, fixed or wont-do. */
    status: text("status").notNull().default("new"),
    note: text("note"),
    statusCheckedAt: timestamp("status_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("feedback_reports_user_idx").on(t.userId, t.createdAt)],
);

/**
 * Review notes (decision 65): notes an administrator leaves on parts of a test site as they step through it, and the
 * developer's reply. Kept until deleted; nothing about the person beyond their id. Only where the hosting switches
 * Review notes on.
 */
export const reviewNotes = pgTable(
  "review_notes",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The page's address (path and query, with token-like values hidden) and its title. */
    path: text("path").notNull(),
    title: text("title").notNull().default(""),
    /** A short CSS selector for the part noted, and the first 120 characters of its visible text. */
    selector: text("selector").notNull().default(""),
    elementText: text("element_text").notNull().default(""),
    /** The window's width in pixels, and light or dark. */
    viewport: integer("viewport").notNull().default(0),
    scheme: text("scheme").notNull().default("light"),
    text: text("text").notNull(),
    /** open or done. */
    status: text("status").notNull().default("open"),
    reply: text("reply"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
  },
  (t) => [
    index("review_notes_status_idx").on(t.status, t.createdAt),
    index("review_notes_path_idx").on(t.path),
    index("review_notes_user_idx").on(t.userId),
  ],
);
