/** What Send feedback offers and limits (decision 35), shared by the page and the server. */
export const FEEDBACK_URL = "https://install.kanati.ai/feedback";
export const FEEDBACK_EMAIL = "hello@kanati.ai";
export const KINDS = ["bug", "problem", "idea"] as const;
export type FeedbackKind = (typeof KINDS)[number];
export const KIND_LABELS: Record<FeedbackKind, string> = {
  bug: "Bug: something doesn't work as it should",
  problem: "Problem: I'm stuck or something is confusing",
  idea: "Idea: something that would make it better",
};
/** Pictures up to this size, so the whole report stays within what Kanati accepts. */
export const MAX_PICTURE_BYTES = 1_700_000;
/** Short names for the kinds, for lists and the dashboard. */
export const KIND_SHORT: Record<FeedbackKind, string> = { bug: "Bug", problem: "Problem", idea: "Idea" };
/** How Kanati says a report stands, and the words people see for it. */
export const STATUSES = ["new", "fixing", "fixed", "wont-do"] as const;
export type FeedbackStatus = (typeof STATUSES)[number];
export const STATUS_WORDS: Record<FeedbackStatus, string> = {
  new: "Received",
  fixing: "Being worked on",
  fixed: "Done",
  "wont-do": "Not planned",
};
export const statusOf = (v: unknown): FeedbackStatus =>
  STATUSES.includes(v as FeedbackStatus) ? (v as FeedbackStatus) : "new";
