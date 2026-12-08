/**
 * The reports (docs/features/reports.md): each report's name, purpose and columns, with what every column
 * means. Shared by the page, the spreadsheet and the structured file for AI assistants, so all three agree.
 */

export type ReportKey = "overview" | "learners" | "exams" | "topics";
export type Column = { key: string; label: string; description: string; unit?: string };

export const REPORTS: Record<ReportKey, { title: string; purpose: string; columns: Column[] }> = {
  overview: {
    title: "Overview",
    purpose: "Enrolments, progress, completions and exam scores for each course, within the filters.",
    columns: [
      { key: "course", label: "Course", description: "The course title." },
      {
        key: "enrolled",
        label: "Enrolled",
        description: "People enrolled (active, completed or left; not removed).",
        unit: "people",
      },
      {
        key: "notStarted",
        label: "Not started",
        description: "Enrolled people who have not opened the course.",
        unit: "people",
      },
      {
        key: "inProgress",
        label: "In progress",
        description: "People who have started but not completed, including those due soon.",
        unit: "people",
      },
      {
        key: "completed",
        label: "Completed",
        description: "People who have completed the course.",
        unit: "people",
      },
      {
        key: "overdue",
        label: "Overdue",
        description: "People past their due date who have not completed.",
        unit: "people",
      },
      {
        key: "completionRate",
        label: "Completion",
        description: "Completed as a share of enrolled.",
        unit: "percent",
      },
      {
        key: "averageScore",
        label: "Average exam score",
        description: "The mean of each person's latest exam score, for people who have handed in an exam.",
        unit: "percent",
      },
      {
        key: "passRate",
        label: "Pass rate",
        description: "Share of people who have handed in an exam and passed it at least once.",
        unit: "percent",
      },
    ],
  },
  learners: {
    title: "Learners",
    purpose: "One row per person per course: where each person is, their dates, exam result and certificate.",
    columns: [
      { key: "name", label: "Learner", description: "The person's name." },
      { key: "email", label: "Email", description: "The person's email address." },
      { key: "group", label: "Group", description: "The groups the person belongs to, separated by commas." },
      { key: "course", label: "Course", description: "The course title." },
      {
        key: "status",
        label: "Status",
        description: "Not started, In progress, Due soon (within 7 days), Overdue, Complete or Left.",
      },
      {
        key: "progress",
        label: "Progress",
        description: "Required items done as a share of all required items.",
        unit: "percent",
      },
      { key: "enrolled", label: "Enrolled", description: "The date the person was enrolled.", unit: "date" },
      { key: "due", label: "Due", description: "The date the course is due, if it has one.", unit: "date" },
      {
        key: "completed",
        label: "Completed",
        description: "The date the person completed the course.",
        unit: "date",
      },
      {
        key: "latestExam",
        label: "Latest exam",
        description: "The score of the person's latest handed-in exam attempt.",
        unit: "percent",
      },
      {
        key: "latestPassed",
        label: "Latest exam passed",
        description: "Whether that attempt passed (yes or no).",
      },
      { key: "attempts", label: "Attempts", description: "Exam attempts handed in.", unit: "attempts" },
      { key: "certificate", label: "Certificate", description: "The certificate number, once issued." },
      {
        key: "cpdHours",
        label: "CPD hours",
        description: "CPD hours earned, once the course is completed.",
        unit: "hours",
      },
      {
        key: "version",
        label: "Course version",
        description: "The published version of the course the person is taking.",
      },
    ],
  },
  exams: {
    title: "Exam results",
    purpose: "One row per handed-in exam attempt.",
    columns: [
      { key: "name", label: "Learner", description: "The person's name." },
      { key: "email", label: "Email", description: "The person's email address." },
      { key: "group", label: "Group", description: "The groups the person belongs to, separated by commas." },
      { key: "course", label: "Course", description: "The course title." },
      { key: "exam", label: "Exam", description: "The exam's title in the course." },
      {
        key: "attempt",
        label: "Attempt",
        description: "Which attempt this was for the person (1 for the first).",
        unit: "number",
      },
      {
        key: "handedIn",
        label: "Handed in",
        description: "When the attempt was handed in.",
        unit: "date and time",
      },
      { key: "score", label: "Score", description: "The score for the attempt.", unit: "percent" },
      { key: "passed", label: "Passed", description: "Whether the attempt passed (yes or no)." },
      {
        key: "timedOut",
        label: "Time ran out",
        description: "Whether the attempt was handed in because time ran out (yes or no).",
      },
      {
        key: "minutes",
        label: "Time taken",
        description: "Minutes from starting the attempt to handing it in.",
        unit: "minutes",
      },
    ],
  },
  topics: {
    title: "Results by topic",
    purpose:
      "For one exam, the average score in each topic (or learning outcome) for each group or person: a gap analysis of what people know.",
    columns: [
      {
        key: "row",
        label: "Group or learner",
        description: "The group (or person) the row is for. The first row is everyone.",
      },
      {
        key: "people",
        label: "People",
        description: "People whose attempts are counted in the row.",
        unit: "people",
      },
      {
        key: "overall",
        label: "Overall",
        description: "Points scored as a share of points available, across the whole exam.",
        unit: "percent",
      },
    ],
  },
};

export interface ReportFilters {
  courseId: string;
  groupId: string;
  from: string;
  to: string;
  dates: "enrolled" | "completed";
  status: string;
  q: string;
  /** Results by topic only. */
  exam: string;
  /** By group, by learner, or by the answers to a choice list profile field (its key). */
  compare: string;
  /** A profile field filter: the field's key, "filled", "empty" or "equals", and a value. */
  field: string;
  fop: "filled" | "empty" | "equals";
  fval: string;
  attempts: "latest" | "best" | "all";
  by: "topic" | "outcome";
}

export function filtersFrom(params: URLSearchParams): ReportFilters {
  const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const pick = <T extends string>(v: string | null, options: readonly T[], fallback: T): T =>
    options.includes(v as T) ? (v as T) : fallback;
  return {
    courseId: params.get("course") ?? "",
    groupId: params.get("group") ?? "",
    from: date(params.get("from")),
    to: date(params.get("to")),
    dates: pick(params.get("dates"), ["enrolled", "completed"] as const, "enrolled"),
    status: params.get("status") ?? "",
    q: (params.get("q") ?? "").slice(0, 100),
    exam: params.get("exam") ?? "",
    compare: /^f-[0-9a-f]{8}$/.test(params.get("compare") ?? "")
      ? (params.get("compare") as string)
      : pick(params.get("compare"), ["group", "learner"] as const, "group"),
    field: /^f-[0-9a-f]{8}$/.test(params.get("field") ?? "") ? (params.get("field") as string) : "",
    fop: pick(params.get("fop"), ["filled", "empty", "equals"] as const, "filled"),
    fval: (params.get("fval") ?? "").slice(0, 200),
    attempts: pick(params.get("attempts"), ["latest", "best", "all"] as const, "latest"),
    by: pick(params.get("by"), ["topic", "outcome"] as const, "topic"),
  };
}

/** A report an add-on adds (docs/features/add-ons.md, the `report` place): `addon:` its add-on's id `:` its key. */
export type AddonReportKey = `addon:${string}`;
const ADDON_REPORT = /^addon:[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*:[a-z][a-z0-9-]{0,39}$/;
export const isAddonReportKey = (v: string | null | undefined): v is AddonReportKey =>
  ADDON_REPORT.test(v ?? "");
export const addonReportKey = (id: string, key: string) => `addon:${id}:${key}` as AddonReportKey;
/** A report's key as part of a file's name. */
export const fileSafe = (key: string) => key.replace(/[^a-z0-9-]+/gi, "-");

export const reportKey = (v: string | null): ReportKey =>
  v === "learners" || v === "exams" || v === "topics" ? v : "overview";
