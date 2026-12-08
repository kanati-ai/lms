import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { filtersFrom } from "~/config/reports";
import * as checkPage from "~/routes/check";
import { learnerCourse, markDone } from "~/server/learning.server";
import { runReport } from "~/server/reports.server";
import { course, enrol, group } from "./support/data";
import { hasDatabase } from "./support/database";
import { load } from "./support/pages";
import { type OwnSite, ownSite } from "./support/site";

/** Area E, certificates, the learning record and reports: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("e_records");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

const opts = () => ({ siteName: site.services.siteName });

/** A person who has finished a one-page course, so holds its certificate. Returns the certificate's number. */
async function finished(tag: string, courseId?: string) {
  const p = await site.person(`e-${tag}@rules.test`);
  const c = courseId ?? (await course(site, { title: `E ${tag}` }));
  await enrol(site, c, p.email);
  const [e] = await site.q<{ id: string }>(
    `select id from enrolments where user_id = $1 and course_id = $2`,
    [p.id, c],
  );
  const lc = await learnerCourse(site.db, p.id, c);
  const itemId = lc?.doc.modules[0]?.items[0]?.id as string;
  const done = await markDone(site.db, p.id, c, itemId, opts());
  if (!done.ok) throw new Error(done.message);
  const [cert] = await site.q<{ number: string; id: string }>(
    `select id, number from certificates where user_id = $1 and course_id = $2`,
    [p.id, c],
  );
  return { p, c, enrolmentId: e?.id as string, number: cert?.number as string, certId: cert?.id as string };
}
const check = async (asked: string) => {
  const a = await load(
    checkPage as never,
    site.services,
    site.request(`/check/${encodeURIComponent(asked)}`),
    {
      number: asked,
    },
  );
  return a as { status: number; body: { found: Record<string, unknown> | null } };
};

describe.skipIf(!hasDatabase)(
  "E4 checking a certificate's number in public says whether it is genuine",
  () => {
    it("E4 a number typed in small letters without its dashes: found", async () => {
      const { number } = await finished("e4-typed");
      const a = await check(number.replace(/-/g, "").toLowerCase());
      expect(a.status).toBe(200);
      expect(a.body.found?.number).toBe(number);
    });
    it("E4 a certificate that stands: its details as printed", async () => {
      const { number } = await finished("e4-stands");
      const a = await check(number);
      expect(Object.keys(a.body.found ?? {}).sort()).toEqual(
        [
          "completed",
          "courseTitle",
          "cpdHours",
          "expired",
          "expires",
          "learnerName",
          "number",
          "organisation",
          "withdrawn",
        ].sort(),
      );
      expect(a.body.found).toMatchObject({ number, courseTitle: "E e4-stands", withdrawn: null });
      expect(JSON.stringify(a.body)).not.toMatch(/@rules\.test|userId|enrolmentId/);
    });
    it("E4 a withdrawn certificate: found, with when and why it was withdrawn", async () => {
      const { number, certId } = await finished("e4-withdrawn");
      await site.q(
        `update certificates set withdrawn_at = now(), withdrawn_reason = 'Attendance was corrected.' where id = $1`,
        [certId],
      );
      const a = await check(number);
      expect(a.status).toBe(200);
      const w = a.body.found?.withdrawn as { on: string; why: string };
      expect(w.why).toBe("Attendance was corrected.");
      expect(w.on.length).toBeGreaterThan(0);
    });
    it("E4 a number that is not a certificate's, or not in a number's shape: not found", async () => {
      expect((await check("ZZZZ-ZZZZ-ZZZZ")).status).toBe(404);
      expect((await check("not a number")).body.found).toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "E5 a report's figures are counted from the records, within the filters chosen",
  () => {
    const overview = (params: Record<string, string>) =>
      runReport(site.db, "overview", filtersFrom(new URLSearchParams(params)));
    it("E5 three people on a course, two finished: the report says two of three", async () => {
      const c = await course(site, { title: "E5 three" });
      await finished("e5-a", c);
      await finished("e5-b", c);
      const third = await site.person("e-e5-c@rules.test");
      await enrol(site, c, third.email);
      const r = await overview({ course: c });
      expect(r.totals).toMatchObject({ enrolled: 3, completed: 2 });
    });
    it("E5 filtered to one group: only that group's people are counted", async () => {
      const c = await course(site, { title: "E5 group" });
      const inside = await finished("e5-in", c);
      await finished("e5-out", c);
      const g = await group(site, "E5 team", { members: [inside.p.id] });
      const r = await overview({ course: c, group: g });
      expect(r.totals).toMatchObject({ enrolled: 1, completed: 1 });
    });
    it("E5 filtered to one course: only that course's records are counted", async () => {
      const one = await course(site, { title: "E5 one" });
      const other = await course(site, { title: "E5 other" });
      await finished("e5-one", one);
      await finished("e5-other-a", other);
      await finished("e5-other-b", other);
      const r = await overview({ course: one });
      expect(r.totals).toMatchObject({ enrolled: 1, completed: 1 });
      expect((r.rows as { course: string }[]).map((x) => x.course)).toEqual(["E5 one"]);
    });
  },
);
