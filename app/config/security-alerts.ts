import * as z from "zod";

/**
 * Security alerts (docs/it/logs-and-alerts.md): which unusual activity raises an alert, how much of it in an hour,
 * and which administrators are told. Part of the one configuration model (app/config/model.ts), changed on its own
 * Settings page with the change history and undo like every other setting.
 */

/** What can raise an alert, in the order the page lists them. */
export const ALERT_KINDS = [
  "signInRefusals",
  "accessRefusals",
  "rejectedInput",
  "limitsReached",
  "examFlags",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

/** For each kind: its name on the page, its help, and its words in an alert ("{count} refused sign-ins"). */
export const ALERT_INFO: Record<AlertKind, { label: string; about: string; what: string }> = {
  signInRefusals: {
    label: "Refused sign-ins",
    about:
      "Sign-in links that did not work (unknown, already used or run out) and wrong codes at the multi-factor authentication (MFA) check",
    what: "refused sign-ins",
  },
  accessRefusals: {
    label: "Refused pages and actions",
    about:
      "Someone asked for a page or an action their user type does not allow, or that needs them signed in",
    what: "refused requests for pages or actions",
  },
  rejectedInput: {
    label: "Rejected entries",
    about: "Forms and requests the site refused because what was sent was not acceptable",
    what: "rejected entries",
  },
  limitsReached: {
    label: "Limits reached",
    about:
      "One of the site's limits on how many requests may come in a short time was reached (sign-in emails, connections and the like), counted once each time a limit is reached",
    what: "limits reached",
  },
  examFlags: {
    label: "Flagged exam attempts",
    about: "Exam attempts the integrity checks flagged for a person to review",
    what: "exam attempts flagged by the integrity checks",
  },
};

const perHour = z
  .number()
  .int("Give a whole number.")
  .min(0, "Give 0 for no alert, or a number from 1.")
  .max(100_000, "At most 100,000 an hour.");

export const securityAlertsSchema = z.object({
  /** The administrators told; none named means every administrator. */
  people: z.array(z.string().min(1).max(64)).max(20, "Name at most 20 people."),
  signInRefusals: perHour,
  accessRefusals: perHour,
  rejectedInput: perHour,
  limitsReached: perHour,
  examFlags: perHour,
});
export type SecurityAlerts = z.infer<typeof securityAlertsSchema>;

export function defaultSecurityAlerts(): SecurityAlerts {
  return {
    people: [],
    signInRefusals: 20,
    accessRefusals: 50,
    rejectedInput: 200,
    limitsReached: 5,
    examFlags: 5,
  };
}

export const securityAlertsLabels: Record<string, string> = {
  people: "Who is told",
  ...Object.fromEntries(ALERT_KINDS.map((k) => [k, `${ALERT_INFO[k].label} in an hour before an alert`])),
};

/** A threshold in words: "20 in an hour", or "No alert" for 0. */
export const thresholdWords = (n: number) =>
  n === 0 ? "No alert" : `${n.toLocaleString("en-GB")} in an hour`;
