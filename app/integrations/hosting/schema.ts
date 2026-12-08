import { date, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Hosting costs' own table (decision 62), made by its own database change and never touched by the core: one row
 * for each provider for each day, as read from the organisation's own hosting accounts. Keeping these rows is what
 * lets the Year view reach beyond the three months a provider's own analytics keep. Nothing in it is about a
 * person; the keys used to read it are kept apart, encrypted (secrets.server.ts).
 */
export const hostingDays = pgTable(
  "hosting_days",
  {
    /** The day in the site's time zone, as YYYY-MM-DD. */
    day: date("day", { mode: "string" }).notNull(),
    /** cloudflare or planetscale. */
    provider: text("provider").notNull(),
    /** The plan's name as the provider gave it ("Workers Paid", "PS-5"), or null when it couldn't be read. */
    plan: text("plan"),
    /** The month's use so far, by kind, and which figures this site worked out rather than the provider counted. */
    usage: jsonb("usage").notNull().$type<{ figures: Record<string, number | null>; estimated: string[] }>(),
    /** The provider's charges with their source word, its past bills, and what could not be read. */
    charges: jsonb("charges").notNull().$type<{
      charges: {
        extra: number;
        plan: number;
        currency: string;
        source: "invoiced" | "provider" | "estimate";
      } | null;
      invoices: { month: string; total: number; plan: number | null; extra: number | null }[];
      problems: string[];
    }>(),
    /** Why the day's read failed, in words; the figures are then copied from the day named in `figures_from`. */
    readError: text("read_error"),
    /** The day the figures were read on: this row's day, or an earlier one when today's read failed. */
    figuresFrom: date("figures_from", { mode: "string" }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.day, t.provider] })],
);
