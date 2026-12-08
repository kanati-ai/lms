import { parseDemoMode } from "../app/config/demo-visitors";
import { loadExamples } from "../app/server/demo/examples.server";
import { sql } from "./db";

/**
 * Replaces a site's courses with the six example courses and gives it 100 made-up learners in eight teams, keeping
 * the site's own people, settings, branding and groups (app/server/demo/examples.server.ts).
 * Usage: DEMO_DATABASE_URL=... npm run demo:courses
 * With DEMO_MODE=visitors (the visitor demo, decision 0030) it also makes the four made-up people visitors look
 * round as; without it, they are removed.
 */
export const refreshCourses = (count = 100) =>
  loadExamples((q, p) => sql(q, p), {
    count,
    keep: "people",
    visitors: parseDemoMode(process.env.DEMO_MODE) === "visitors",
  });

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await refreshCourses(Number(process.env.DEMO_LEARNERS ?? 100));
  console.log(`Loaded ${r.courses} courses, ${r.learners} learners in ${r.groups} teams.`);
}
