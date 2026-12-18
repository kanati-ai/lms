import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settingChanges } from "~/db/schema";
import { changeCatalogue } from "~/server/catalogue.server";
import { changeState } from "~/server/courses.server";
import { syncGroup } from "~/server/group-rules.server";
import { applyGroupChange } from "~/server/groups.server";
import { applyImport, checkImport, undoImport } from "~/server/imports.server";
import {
  assignGroup,
  ensureGroupEnrolments,
  learnerCourse,
  markDone,
  removeEnrolment,
} from "~/server/learning.server";
import { applyMembership } from "~/server/members.server";
import { changeRole } from "~/server/people.server";
import { applyBulkPeople } from "~/server/people-admin.server";
import { deletePerson } from "~/server/person.server";
import { adoptStandardPrivacy } from "~/server/policies.server";
import { requestSignInLink } from "~/server/sign-in.server";
import { undoAnyChange } from "~/server/user-types.server";
import { ADMIN, ALL, course, enrol, group } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite, signIn } from "./support/site";

/** Area F, people, groups and enrolment: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("f_people");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

/** Every right an administrator has, so nothing is beyond them. */
const FULL = { permissions: [...ALL, "purchases.view" as const], custom: [] };
const members = async (groupId: string) =>
  (await site.q<{ user_id: string }>(`select user_id from group_members where group_id = $1`, [groupId])).map(
    (r) => r.user_id,
  );
const enrolledOn = async (courseId: string) =>
  (
    await site.q<{ user_id: string }>(
      `select user_id from enrolments where course_id = $1 and status <> 'removed'`,
      [courseId],
    )
  ).map((r) => r.user_id);
const changeRow = async (id: string) =>
  (await site.db.select().from(settingChanges).where(eq(settingChanges.id, id)).limit(1))[0] as never;

describe.skipIf(!hasDatabase)(
  "F7 assigning a course to a group enrols everyone in it now and everyone who joins later",
  () => {
    it("F7 a course assigned to a group of three: all three are enrolled", async () => {
      const people = await Promise.all([1, 2, 3].map((n) => site.person(`f-f7-three-${n}@rules.test`)));
      const g = await group(site, "F7 three", { members: people.map((p) => p.id) });
      const c = await course(site, { title: "F7 three" });
      expect((await assignGroup(site.db, ADMIN, c, g)).ok).toBe(true);
      expect((await enrolledOn(c)).sort()).toEqual(people.map((p) => p.id).sort());
    });
    it("F7 someone who joins the group later: enrolled on it", async () => {
      const g = await group(site, "F7 later");
      const c = await course(site, { title: "F7 later" });
      await assignGroup(site.db, ADMIN, c, g);
      const late = await site.person("f-f7-late@rules.test");
      await applyMembership(site.db, ADMIN, { add: [{ userId: late.id, groupId: g }], remove: [] });
      await ensureGroupEnrolments(site.db, late.id);
      expect(await enrolledOn(c)).toEqual([late.id]);
    });
    it("F7 someone already on the course: not enrolled twice", async () => {
      const p = await site.person("f-f7-twice@rules.test");
      const c = await course(site, { title: "F7 twice" });
      await enrol(site, c, p.email);
      const g = await group(site, "F7 twice", { members: [p.id] });
      await assignGroup(site.db, ADMIN, c, g);
      await ensureGroupEnrolments(site.db, p.id);
      expect(
        await site.q(`select 1 from enrolments where course_id = $1 and user_id = $2`, [c, p.id]),
      ).toHaveLength(1);
    });
    it("F7 a course archived since: later joiners are not enrolled", async () => {
      const g = await group(site, "F7 archived");
      const c = await course(site, { title: "F7 archived" });
      await assignGroup(site.db, ADMIN, c, g);
      expect((await changeState(site.db, ADMIN, ALL, c, "archive")).ok).toBe(true);
      const late = await site.person("f-f7-archived@rules.test");
      await applyMembership(site.db, ADMIN, { add: [{ userId: late.id, groupId: g }], remove: [] });
      await ensureGroupEnrolments(site.db, late.id);
      expect(await enrolledOn(c)).toEqual([]);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "F8 a group filled by a rule takes in every active person who meets it, and takes out only people the rule added",
  () => {
    const ruled = async (name: string, ending: string) => {
      const g = await group(site, name);
      await site.q(`update groups set rule = $1 where id = $2`, [
        JSON.stringify({ conditions: [{ kind: "email", value: ending }], onStop: "remove" }),
        g,
      ]);
      return g;
    };
    it("F8 a person who meets the rule: put in the group, as the rule's doing", async () => {
      const p = await site.person("sam@f8-meets.test");
      const g = await ruled("F8 meets", "@f8-meets.test");
      await syncGroup(site.db, g);
      const [m] = await site.q<{ source: string }>(
        `select source from group_members where group_id = $1 and user_id = $2`,
        [g, p.id],
      );
      expect(m?.source).toBe("rule");
    });
    it("F8 a person the rule added who no longer meets it: taken out", async () => {
      const p = await site.person("sam@f8-leaves.test");
      const g = await ruled("F8 leaves", "@f8-leaves.test");
      await syncGroup(site.db, g);
      await site.q(`update groups set rule = $1 where id = $2`, [
        JSON.stringify({ conditions: [{ kind: "email", value: "@f8-elsewhere.test" }], onStop: "remove" }),
        g,
      ]);
      await syncGroup(site.db, g);
      expect(await members(g)).not.toContain(p.id);
    });
    it("F8 a person added by hand who does not meet it: stays", async () => {
      const hand = await site.person("f-f8-hand@rules.test");
      const g = await ruled("F8 hand", "@f8-hand.test");
      await applyMembership(site.db, ADMIN, { add: [{ userId: hand.id, groupId: g }], remove: [] });
      await syncGroup(site.db, g);
      expect(await members(g)).toContain(hand.id);
    });
    it("F8 a deactivated person who meets it: not put in", async () => {
      const p = await site.person("sam@f8-banned.test");
      await site.q(`update "user" set banned = true where id = $1`, [p.id]);
      const g = await ruled("F8 banned", "@f8-banned.test");
      await syncGroup(site.db, g);
      expect(await members(g)).not.toContain(p.id);
    });
  },
);

describe.skipIf(!hasDatabase)("F9 where the site allows one group each, nobody is put in two", () => {
  const twoGroups = async (tag: string) => [
    await group(site, `F9 ${tag} one`),
    await group(site, `F9 ${tag} two`),
  ];
  it("F9 on a one-group site, a person in one group is added to another: they are in the new group only", async () => {
    await site.setting("groupRules", { membership: "single" });
    const [one, two] = (await twoGroups("single")) as [string, string];
    const p = await site.person("f-f9-single@rules.test");
    await applyMembership(site.db, ADMIN, { add: [{ userId: p.id, groupId: one }], remove: [] });
    expect(
      (await applyMembership(site.db, ADMIN, { add: [{ userId: p.id, groupId: two }], remove: [] })).ok,
    ).toBe(true);
    expect(await members(one)).not.toContain(p.id);
    expect(await members(two)).toContain(p.id);
    await site.setting("groupRules", { membership: "multiple" });
  });
  it("F9 on a site allowing several: they are in both", async () => {
    await site.setting("groupRules", { membership: "multiple" });
    const [one, two] = (await twoGroups("several")) as [string, string];
    const p = await site.person("f-f9-several@rules.test");
    await applyMembership(site.db, ADMIN, { add: [{ userId: p.id, groupId: one }], remove: [] });
    await applyMembership(site.db, ADMIN, { add: [{ userId: p.id, groupId: two }], remove: [] });
    expect(await members(one)).toContain(p.id);
    expect(await members(two)).toContain(p.id);
  });
  it("F9 two changes at once that would leave someone in two groups on a one-group site: one is refused", async () => {
    await site.setting("groupRules", { membership: "single" });
    const [one, two] = (await twoGroups("race")) as [string, string];
    const p = await site.person("f-f9-race@rules.test");
    // The first change holds the person, as a change under way does, until the second has been tried.
    let release = () => {};
    const released = new Promise<void>((r) => {
      release = r;
    });
    let held = () => {};
    const holding = new Promise<void>((r) => {
      held = r;
    });
    const first = site.db.transaction(async (tx) => {
      await tx.execute(sql`select id from "user" where id = ${p.id} for update`);
      held();
      await released;
      await tx.execute(sql`insert into group_members (user_id, group_id) values (${p.id}, ${one})`);
    });
    await holding;
    const second = await applyMembership(site.db, ADMIN, {
      add: [{ userId: p.id, groupId: two }],
      remove: [],
    });
    release();
    await first;
    await site.setting("groupRules", { membership: "multiple" });
    const inBoth = (await members(one)).includes(p.id) && (await members(two)).includes(p.id);
    expect(inBoth).toBe(false);
    expect(second.ok).toBe(false);
  });
});

describe.skipIf(!hasDatabase)(
  "F10 an import checks every row first, saves the good rows together or not at all, and its undo is guarded",
  () => {
    const access = { permissions: ["people.manage" as const, "groups.manage" as const], custom: [] };
    const rows = (tag: string, n = 2) =>
      Array.from({ length: n }, (_, i) => ({
        name: `Import ${tag} ${i + 1}`,
        email: `f-${tag}-${i + 1}@rules.test`,
      }));
    it("F10 one bad row among good ones: the check names the row and what is wrong", async () => {
      const r = await checkImport(site.db, access, "people", [
        ...rows("f10-check"),
        { name: "Bad", email: "not-an-address" },
      ]);
      if (!r.ok) throw new Error(r.message);
      const problems = r.outcomes.filter((o) => o.status === "problem");
      expect(problems).toHaveLength(1);
      expect(problems[0]?.row).toBeGreaterThan(0);
      expect(problems[0]?.detail.length).toBeGreaterThan(0);
    });
    it("F10 applied: the good rows are saved together, as one entry in the history", async () => {
      const r = await applyImport(site.db, ADMIN, access, "people", [
        ...rows("f10-apply"),
        { name: "Bad", email: "not-an-address" },
      ]);
      if (!r.ok) throw new Error(r.message);
      expect(r.summary.newPeople).toBe(2);
      expect(
        await site.q(`select 1 from setting_changes where id = $1 and key = 'import'`, [r.changeId]),
      ).toHaveLength(1);
    });
    it("F10 a failure part-way through saving: nothing is saved", async () => {
      const before = (await site.q<{ n: number }>(`select count(*)::int as n from "user"`))[0]?.n;
      await site.q(`create or replace function f10_fail() returns trigger language plpgsql as $$
      begin raise exception 'failure part-way'; end $$`);
      await site.q(
        `create trigger f10_fail before insert on setting_changes for each row when (new.key = 'import') execute function f10_fail()`,
      );
      try {
        await expect(applyImport(site.db, ADMIN, access, "people", rows("f10-fail"))).rejects.toThrow();
      } finally {
        await site.q(`drop trigger f10_fail on setting_changes`);
      }
      expect((await site.q<{ n: number }>(`select count(*)::int as n from "user"`))[0]?.n).toBe(before);
    });
    it("F10 undo, with nothing changed since: everything the import did is reversed", async () => {
      const before = (await site.q<{ n: number }>(`select count(*)::int as n from "user"`))[0]?.n;
      const r = await applyImport(site.db, ADMIN, access, "people", rows("f10-undo"));
      if (!r.ok) throw new Error(r.message);
      expect((await undoImport(site.db, ADMIN, await changeRow(r.changeId))).ok).toBe(true);
      expect((await site.q<{ n: number }>(`select count(*)::int as n from "user"`))[0]?.n).toBe(before);
    });
    it("F10 undo after one of its people was changed again, or after someone it added has signed in: refused", async () => {
      const changed = await applyImport(site.db, ADMIN, access, "people", rows("f10-changed"));
      if (!changed.ok) throw new Error(changed.message);
      const [who] = await site.q<{ id: string }>(`select id from "user" order by created_at desc limit 1`);
      await changeRole(site.db, ADMIN, who?.id as string, "reporter", FULL);
      expect((await undoImport(site.db, ADMIN, await changeRow(changed.changeId))).ok).toBe(false);
      await adoptStandardPrivacy(site.db, ADMIN, site.services.siteName);
      const signed = await applyImport(site.db, ADMIN, access, "people", rows("f10-signed", 1));
      if (!signed.ok) throw new Error(signed.message);
      await signIn(site, "f-f10-signed-1@rules.test");
      expect((await undoImport(site.db, ADMIN, await changeRow(signed.changeId))).ok).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "F12 taking someone off a course keeps their record and their completions",
  () => {
    it("F12 a person taken off a course: no longer on it, with their record and any completion kept", async () => {
      const p = await site.person("f-f12-off@rules.test");
      const c = await course(site, { title: "F12 off" });
      await enrol(site, c, p.email);
      const lc = await learnerCourse(site.db, p.id, c);
      await markDone(site.db, p.id, c, lc?.doc.modules[0]?.items[0]?.id as string, {
        siteName: site.services.siteName,
      });
      const r = await removeEnrolment(site.db, ADMIN, c, lc?.enrolment.id as string);
      expect(r.ok).toBe(true);
      expect(await enrolledOn(c)).toEqual([]);
      const [e] = await site.q<{ status: string; completed_at: Date | null }>(
        `select status, completed_at from enrolments where id = $1`,
        [lc?.enrolment.id],
      );
      expect(e).toMatchObject({ status: "removed" });
      expect(e?.completed_at).not.toBeNull();
      expect(
        await site.q(`select 1 from certificates where user_id = $1 and course_id = $2`, [p.id, c]),
      ).toHaveLength(1);
    });
    it("F12 the removal is in the audit log", async () => {
      const p = await site.person("f-f12-audit@rules.test");
      const c = await course(site, { title: "F12 audit" });
      await enrol(site, c, p.email);
      const lc = await learnerCourse(site.db, p.id, c);
      await removeEnrolment(site.db, ADMIN, c, lc?.enrolment.id as string);
      const rows = await site.q<{ details: { courseId: string } }>(
        `select details from audit_events where action = 'course.unenrol'`,
      );
      expect(rows.some((r) => r.details.courseId === c)).toBe(true);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "F13 undoing a recorded change puts back exactly what was there, and is guarded",
  () => {
    const roleChange = async (tag: string) => {
      const p = await site.person(`f-${tag}@rules.test`);
      const r = await changeRole(site.db, ADMIN, p.id, "reporter", FULL);
      if (!r.ok) throw new Error(r.message);
      const [c] = await site.q<{ id: string }>(
        `select id from setting_changes where key = $1 order by changed_at desc limit 1`,
        [`person:${p.id}`],
      );
      return { p, changeId: c?.id as string };
    };
    const roleOf = async (id: string) =>
      (await site.q<{ role: string | null }>(`select role from "user" where id = $1`, [id]))[0]?.role ??
      "learner";
    it("F13 a change undone: the values before it are back, as a new entry in the history", async () => {
      const { p, changeId } = await roleChange("f13-undo");
      expect((await undoAnyChange(site.db, ADMIN, FULL, changeId)).ok).toBe(true);
      expect(await roleOf(p.id)).toBe("learner");
      expect(await site.q(`select 1 from setting_changes where undo_of = $1`, [changeId])).toHaveLength(1);
    });
    it("F13 a change that has been changed again since: undo is refused until the later change is undone", async () => {
      const { p, changeId } = await roleChange("f13-again");
      await changeRole(site.db, ADMIN, p.id, "reviewer", FULL);
      expect((await undoAnyChange(site.db, ADMIN, FULL, changeId)).ok).toBe(false);
      expect(await roleOf(p.id)).toBe("reviewer");
    });
    it("F13 someone without the permission the change needed: cannot undo it", async () => {
      const { p, changeId } = await roleChange("f13-rights");
      const r = await undoAnyChange(site.db, ADMIN, { permissions: ["reports.view"], custom: [] }, changeId);
      expect(r.ok).toBe(false);
      expect(await roleOf(p.id)).toBe("reporter");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "F14 the last administrator cannot be deactivated, deleted or given another user type",
  () => {
    let own: OwnSite;
    beforeAll(async () => {
      if (hasDatabase) own = await ownSite("f14_admins");
    }, 60_000);
    afterAll(async () => {
      await own?.close();
    });
    /**
     * The site's administrators for one test: everyone else is made a learner first, so no test depends on another.
     * `formerAdmin` adds a deactivated administrator alongside, as a site has once someone has left.
     */
    let n = 0;
    async function admins(count: number, o: { formerAdmin?: boolean } = {}) {
      await own.q(`update "user" set role = 'learner' where role = 'admin'`);
      n++;
      const made = [];
      for (let i = 0; i < count; i++) made.push(await own.person(`f-f14-${n}-${i}@rules.test`, "admin"));
      if (o.formerAdmin) {
        const gone = await own.person(`f-f14-${n}-former@rules.test`, "admin");
        await own.q(`update "user" set banned = true where id = $1`, [gone.id]);
      }
      return made;
    }
    const isAdmin = async (id: string) =>
      (await own.q(`select 1 from "user" where id = $1 and role = 'admin'`, [id])).length === 1;
    it("F14 the only administrator is deactivated: refused", async () => {
      const [only] = await admins(1);
      const r = await applyBulkPeople(own.db, ADMIN, FULL, [only?.id as string], { action: "deactivate" });
      expect(r.ok).toBe(false);
    });
    it("F14 one of two administrators is deactivated: allowed", async () => {
      const [, second] = await admins(2);
      const r = await applyBulkPeople(own.db, ADMIN, FULL, [second?.id as string], { action: "deactivate" });
      expect(r.ok).toBe(true);
    });
    it("F14 the only administrator is deleted, or given another user type: refused", async () => {
      for (const formerAdmin of [false, true]) {
        const [a] = await admins(1, { formerAdmin });
        expect((await deletePerson(own.db, ADMIN, FULL, a?.id as string, a?.email as string)).ok).toBe(false);
        const [b] = await admins(1, { formerAdmin });
        const bulk = await applyBulkPeople(own.db, ADMIN, FULL, [b?.id as string], {
          action: "type",
          role: "learner",
        });
        expect(bulk.ok).toBe(false);
        const [c] = await admins(1, { formerAdmin });
        expect((await changeRole(own.db, ADMIN, c?.id as string, "learner", FULL)).ok).toBe(false);
        expect(await isAdmin(c?.id as string)).toBe(true);
      }
    });
  },
);

describe.skipIf(!hasDatabase)("F15 a group with people in it cannot be deleted", () => {
  it("F15 a group with one person in it is deleted: refused, saying to take them out first", async () => {
    const p = await site.person("f-f15-member@rules.test");
    const g = await group(site, "F15 full", { members: [p.id] });
    const r = await applyGroupChange(site.db, ADMIN, { op: "delete", id: g });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toMatch(/out|remove|move/i);
  });
  it("F15 a group with nobody in it: deleted", async () => {
    const g = await group(site, "F15 empty");
    expect((await applyGroupChange(site.db, ADMIN, { op: "delete", id: g })).ok).toBe(true);
    expect(await site.q(`select 1 from groups where id = $1`, [g])).toHaveLength(0);
  });
});

describe.skipIf(!hasDatabase)(
  "F16 a category or tag that courses use can only be merged, never deleted",
  () => {
    const add = async (name: string) => {
      await changeCatalogue(site.db, ADMIN, { op: "add", list: "categories", name });
      const [row] = await site.q<{ value: { categories: { key: string; name: string }[] } }>(
        `select value from settings where key = 'catalogue'`,
      );
      return row?.value.categories.find((c) => c.name === name)?.key as string;
    };
    it("F16 a category a course uses is deleted: refused", async () => {
      const key = await add("F16 Used");
      await course(site, { title: "F16 used", details: { category: "F16 Used" } as never });
      expect((await changeCatalogue(site.db, ADMIN, { op: "delete", list: "categories", key })).ok).toBe(
        false,
      );
    });
    it("F16 the same category merged into another: the course now has the other", async () => {
      const from = await add("F16 Old");
      const into = await add("F16 New");
      await course(site, { title: "F16 merged", details: { category: "F16 Old" } as never });
      expect(
        (await changeCatalogue(site.db, ADMIN, { op: "merge", list: "categories", key: from, into })).ok,
      ).toBe(true);
      const { catalogueUsage } = await import("~/server/catalogue.server");
      const { loadSettings } = await import("~/config/store.server");
      const usage = await catalogueUsage(
        site.db,
        (await loadSettings(site.db, site.services.siteName)).catalogue,
      );
      expect(usage.categories[into]).toBe(1);
    });
    it("F16 a category no course uses: deleted", async () => {
      const key = await add("F16 Unused");
      expect((await changeCatalogue(site.db, ADMIN, { op: "delete", list: "categories", key })).ok).toBe(
        true,
      );
    });
  },
);

describe.skipIf(!hasDatabase)(
  "F17 self sign-up is open only to an address on a listed domain, matched exactly",
  () => {
    let own: OwnSite;
    beforeAll(async () => {
      if (!hasDatabase) return;
      own = await ownSite("f17_signup");
      await adoptStandardPrivacy(own.db, ADMIN, own.services.siteName);
    }, 60_000);
    afterAll(async () => {
      await own?.close();
    });
    const people = async () =>
      (await own.q<{ n: number }>(`select count(*)::int as n from "user"`))[0]?.n ?? 0;
    const ask = (email: string) =>
      requestSignInLink(own.services, own.request("/", { from: "203.0.113.17" }), email);
    it("F17 with example.org listed, someone at example.org signs up: an account is made", async () => {
      await own.setting("sessions", { selfSignUp: true, domains: ["example.org"] });
      const before = await people();
      await ask("sam@example.org");
      expect(await people()).toBe(before + 1);
    });
    it("F17 someone at staff.example.org: no account", async () => {
      await own.setting("sessions", { selfSignUp: true, domains: ["example.org"] });
      const before = await people();
      await ask("sam@staff.example.org");
      expect(await people()).toBe(before);
    });
    it("F17 with self sign-up off: no account for anyone new", async () => {
      await own.setting("sessions", { selfSignUp: false, domains: ["example.org"] });
      const before = await people();
      await ask("alex@example.org");
      expect(await people()).toBe(before);
    });
  },
);
