/** Choices on the email log (docs/features/notifications-and-email-log.md), shared by the page and the server. */
export const PAGE_SIZE = 50;
export const PERIODS = [7, 30, 90, 365] as const;
export const STATUSES = { sent: "Sent", queued: "Waiting", failed: "Failed", skipped: "Not sent" } as const;
export type Status = keyof typeof STATUSES;

export type LogFilters = {
  q: string;
  status: Status | "";
  kind: string;
  group: string;
  days: number;
  page: number;
};
