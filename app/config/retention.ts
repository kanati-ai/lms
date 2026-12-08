import * as z from "zod";

/**
 * Data retention (docs/features/admin-completion.md, section 7): how long each kind of record is kept
 * before the hourly clear-out deletes it. Months, or null to keep. Sign-ins and learning time are set
 * on the Sign-in and sessions page (sessions.keepDays) and shown on the retention page.
 */

export const RETENTION_KEYS = [
  "learning",
  "unusedAccounts",
  "emailLog",
  "examAnswers",
  "reviewComments",
  "audit",
] as const;
export type RetentionKey = (typeof RETENTION_KEYS)[number];

export const RETENTION_INFO: Record<RetentionKey, { label: string; about: string; after: string }> = {
  learning: {
    label: "Learning records and certificates",
    about: "Courses, progress, results and certificates",
    after: "after the person's last activity on the course",
  },
  unusedAccounts: {
    label: "Accounts not used",
    about: "Deactivated people who have not signed in since",
    after: "deleted, with their records",
  },
  emailLog: { label: "Email log", about: "Every email sent, with its tries", after: "deleted" },
  examAnswers: {
    label: "Exam answers",
    about: "The questions drawn, each answer and the in-exam record",
    after: "deleted; the result and score stay",
  },
  reviewComments: {
    label: "Review comments",
    about: "Comments on draft courses, with what is attached to them",
    after: "after their review round ended",
  },
  audit: { label: "Audit log", about: "Administrative actions", after: "deleted" },
};

export const RETENTION_CHOICES = [6, 12, 24, 36, 60, 72, 84, 120] as const;

const months = z
  .union([z.number().int().min(6, "At least 6 months.").max(240, "At most 20 years."), z.null()])
  .refine(
    (v) => v === null || (RETENTION_CHOICES as readonly number[]).includes(v),
    "Choose a period from the list.",
  );

/**
 * Purchase records (decision 42): kept for the organisation's accounts, six years unless it chooses otherwise. Part
 * of this section so it has the same preview, history and undo, but shown on the page only while the Integrations
 * package is on; the integration clears its own records.
 */
export const PURCHASES_INFO = {
  label: "Purchase records",
  about: "Each course bought: amount, date and state, for your accounts",
  after: "deleted",
} as const;

export const retentionSchema = z
  .object({
    ...(Object.fromEntries(RETENTION_KEYS.map((k) => [k, months])) as Record<RetentionKey, typeof months>),
    purchases: months.default(72),
  })
  .refine((r) => r.emailLog !== null, { message: "The email log must be cleared out.", path: ["emailLog"] });
export type Retention = z.infer<typeof retentionSchema>;

/** Starting values only: each organisation sets its own to match its privacy notice. */
export const defaultRetention = (): Retention => ({
  learning: 72,
  unusedAccounts: 24,
  emailLog: 12,
  examAnswers: 72,
  reviewComments: null,
  audit: 84,
  purchases: 72,
});

export function periodLabel(m: number | null) {
  if (m === null) return "Keep";
  if (m % 12 === 0) return m === 12 ? "1 year" : `${m / 12} years`;
  return `${m} months`;
}

export function describeRetentionChange(before: Retention, after: Retention): string[] {
  const lines = RETENTION_KEYS.filter((k) => before[k] !== after[k]).map(
    (k) => `${RETENTION_INFO[k].label}: ${periodLabel(before[k])} → ${periodLabel(after[k])}`,
  );
  if ((before.purchases ?? 72) !== (after.purchases ?? 72))
    lines.push(
      `${PURCHASES_INFO.label}: ${periodLabel(before.purchases ?? 72)} → ${periodLabel(after.purchases ?? 72)}`,
    );
  return lines.length ? lines : ["No visible change"];
}
