import { loadSettings } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { Database } from "~/server/db";
import { ensureDemoPrivacy } from "~/server/policies.server";
import { loadExamples } from "./examples.server";

/** A database connection that runs plain SQL, as the scheduled run's own connection does. */
type Connection = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
};

/**
 * The nightly reset of a demonstration site (docs/features/demo-site.md): its courses, groups and learners go back to
 * the example set; staff accounts and settings stay. Does nothing on an ordinary site. Recorded in the audit log.
 * On the visitor demo (decision 0030) it runs whatever the setting says, and puts back the made-up people visitors
 * look round as.
 */
export async function resetDemoSite(
  db: Database,
  connection: Connection,
  siteName: string,
  options: { visitors?: boolean } = {},
) {
  const visitors = Boolean(options.visitors);
  if (!visitors && !(await loadSettings(db, siteName)).demo.on) return null;
  const result = await loadExamples(async (q, p) => (await connection.query(q, p)).rows, {
    keep: "staff",
    visitors,
  });
  // Its learners can use the site only once a privacy notice is published (ASVS 8.3.3).
  await ensureDemoPrivacy(db, (await loadSettings(db, siteName)).site.name);
  await db.insert(auditEvents).values({
    actorId: null,
    actorKind: "system",
    action: "demo.reset",
    target: "Demonstration site",
    details: result,
  });
  return result;
}
