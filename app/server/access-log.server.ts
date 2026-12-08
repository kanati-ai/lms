import type { Actor } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { AppServices } from "~/server/services";

/**
 * Who looked at or downloaded people's personal data, and when (ASVS 8.3.5): a person's record, people lists,
 * reports, private profile fields, exam adjustment notes and the files that carry them. Each view or download is
 * one audit log entry naming what was opened (a person by their id, a list or report by its name, how many people
 * a download held), never the data itself. Actions start "access.", so they are told apart from changes.
 *
 * The visitor demo writes nothing as pages open (decision 0030), so nothing is recorded there.
 */

export type AccessAction =
  /** A person's record (their page and its tabs, or one of their exam attempts). */
  | "access.person"
  /** A list of people on screen (people, learning records, email log, progress resets). */
  | "access.list"
  /** A report on screen. */
  | "access.report"
  /** The exam adjustment notes of a course, shown to its builders. */
  | "access.adjustments"
  /** A file carrying people's personal data. */
  | "access.download"
  /** Claude looked people up through the person's connection. */
  | "access.claude-people"
  /** Claude read a course's learners and their progress through the person's connection. */
  | "access.claude-progress";

/** What a download held, by name (details.what). */
export type DownloadKind =
  | "people"
  | "groups"
  | "report"
  | "learning-record"
  | "learning-record-pdf"
  | "learning-records"
  | "terms-acceptances"
  | "email-log"
  | "progress-resets";

type Details = { [key: string]: string | number | boolean | null | undefined };

export async function recordAccess(
  services: Pick<AppServices, "db" | "demoVisitors">,
  actor: Actor,
  action: AccessAction,
  target: string,
  details: Details = {},
): Promise<void> {
  if (services.demoVisitors) return;
  await services.db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action,
    target,
    details: Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined)),
  });
}
