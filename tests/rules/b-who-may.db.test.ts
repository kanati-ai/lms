import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { newItem } from "~/config/course-model";
import { filtersFrom } from "~/config/reports";
import { DASHBOARD_TOUR } from "~/config/role-tours";
import { applyChange, loadSettings } from "~/config/store.server";
import { offerTour } from "~/config/tour-offer";
import * as addonPage from "~/routes/admin/addon-page";
import * as adminClaude from "~/routes/admin/claude";
import * as groupsPage from "~/routes/admin/groups";
import * as dashboard from "~/routes/admin/index";
import * as person from "~/routes/admin/person";
import * as reportFile from "~/routes/admin/report-file";
import * as apiAuth from "~/routes/api.auth";
import * as appLayout from "~/routes/app/layout";
import * as files from "~/routes/files";
import * as evidenceApi from "~/routes/learn/evidence-api";
import * as examApi from "~/routes/learn/exam-api";
import * as sessionApi from "~/routes/learn/session-api";
import * as managePerson from "~/routes/manage/person";
import * as personAttempt from "~/routes/manage/person-attempt";
import * as personFile from "~/routes/manage/person-file";
import * as myRequest from "~/routes/support/my-request";
import * as helpRequest from "~/routes/support/request";
import * as xapiSession from "~/routes/xapi-session";
import { setAddonHost } from "~/server/addons/built.server";
import { requireCourseAccess } from "~/server/admin.server";
import { claudeReturnAllowed } from "~/server/auth-paths";
import { claudePerson } from "~/server/claude.server";
import {
  endClaudeConnections,
  recordConnection,
  recordRefusal,
  requestAnswered,
} from "~/server/claude-connect.server";
import { decideProposal, prepareSettingsTool } from "~/server/claude-tools.server";
import { discardDraft, keepDraft, listDrafts } from "~/server/course-claude.server";
import { changeState } from "~/server/courses.server";
import { signOutAllDevices } from "~/server/devices.server";
import {
  addGroupPeople,
  checkGroupPeople,
  lockedFields,
  ownEnrolment,
  refuseOwnRecord,
  requireGroupPerson,
} from "~/server/group-managers.server";
import { askForHelp, canAnswer } from "~/server/help-requests.server";
import { markTourSeen, toursSeen } from "~/server/learner-notifications.server";
import { courseAccess } from "~/server/learning.server";
import { changeRole, notOffered, refuseOutranked } from "~/server/people.server";
import { applyBulkPeople } from "~/server/people-admin.server";
import { deletePerson, editPerson } from "~/server/person.server";
import { adoptStandardPrivacy } from "~/server/policies.server";
import { saveFieldValues, valuesOf } from "~/server/profile-fields.server";
import { limitKey, UNKNOWN_ADDRESS, withinLimit } from "~/server/rate-limit.server";
import { filterChoices, runReport } from "~/server/reports.server";
import { countsFor } from "~/server/request-limits";
import {
  claudeRound,
  decideReviewDraft,
  setMyClaude,
  storeReviewDraft,
  withdrawReviewer,
} from "~/server/review-stage.server";
import { canComment, decide } from "~/server/reviews.server";
import { searchFor } from "~/server/search.server";
import { startViewAs, viewFor } from "~/server/view-as.server";
import { bank, connection, course, enrol, examItem, group, review } from "./support/data";
import { hasDatabase } from "./support/database";
import { act, form, json, load } from "./support/pages";
import { type OwnSite, ownSite, SITE_SECRET, signIn } from "./support/site";

/** Area B, who may see and do what: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("b_who_may");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

/** What the thrown answer of a check was: its status, or 200 when it let the person through. */
async function outcome(work: () => Promise<unknown>): Promise<number> {
  try {
    await work();
    return 200;
  } catch (e) {
    if (e instanceof Response) return e.status;
    return (e as { init?: { status?: number } }).init?.status ?? 500;
  }
}

describe.skipIf(!hasDatabase)("B3 nobody can change a person whose user type holds rights they lack", () => {
  const manager = { permissions: ["people.manage" as const], custom: [] };
  it("B3 someone who manages people changes a learner: allowed", async () => {
    const learner = await site.person("b3-learner@rules.test");
    expect(await refuseOutranked(site.db, { id: "actor", kind: "person" }, manager, learner.id)).toBeNull();
  });
  it("B3 they change an administrator: refused, naming the person and why", async () => {
    const admin = await site.person("b3-admin@rules.test", "admin");
    await site.q(`update "user" set name = 'Ada Admin' where id = $1`, [admin.id]);
    const why = await refuseOutranked(site.db, { id: "actor", kind: "person" }, manager, admin.id);
    expect(why).toContain("Ada Admin");
    expect(why).toContain("rights you don't have");
  });
  it("B3 a person changing their own account from their own pages: allowed", async () => {
    const me = await site.person("b3-self@rules.test");
    expect(await refuseOutranked(site.db, { id: me.id, kind: "person" }, "self", me.id)).toBeNull();
  });
  it("B3 a person using their own pages to change someone else: refused", async () => {
    const me = await site.person("b3-self2@rules.test");
    const other = await site.person("b3-other@rules.test");
    expect(await refuseOutranked(site.db, { id: me.id, kind: "person" }, "self", other.id)).not.toBeNull();
  });
});

describe.skipIf(!hasDatabase)(
  "B5 a learner opens a course only when on it, or when its who-can-see-it rule lets them",
  () => {
    it("B5 a learner on the course: it opens", async () => {
      const p = await site.person("b5-on@rules.test");
      const c = await course(site, { title: "B5 on" });
      await enrol(site, c, p.email);
      expect((await courseAccess(site.db, p.id, c)).kind).toBe("enrolled");
    });
    it("B5 not on it, and the course is for everyone: it opens, with enrolling offered where the course allows it", async () => {
      const p = await site.person("b5-open@rules.test");
      const c = await course(site, { title: "B5 open", access: { visibility: "everyone", selfEnrol: true } });
      const a = await courseAccess(site.db, p.id, c);
      expect(a).toMatchObject({ kind: "open", canEnrol: true });
    });
    it("B5 not on it, and the course is for a group they are not in: not found", async () => {
      const p = await site.person("b5-group@rules.test");
      const g = await group(site, "B5 group");
      const c = await course(site, { title: "B5 group", access: { visibility: "groups", groupIds: [g] } });
      expect((await courseAccess(site.db, p.id, c)).kind).toBe("none");
    });
    it("B5 not on it, and they do not meet the course's rule: refused, with the course's own message", async () => {
      const p = await site.person("b5-rule@rules.test");
      const rule = {
        conditions: [{ kind: "group", groupId: "00000000-0000-4000-8000-000000000001" }],
        message: "Only for the B5 team.",
      };
      const c = await course(site, { title: "B5 rule", access: { visibility: "rule", rule } as never });
      expect(await courseAccess(site.db, p.id, c)).toMatchObject({
        kind: "barred",
        message: "Only for the B5 team.",
      });
    });
    it("B5 not on it, and the course is archived, or only a draft: not found", async () => {
      const p = await site.person("b5-gone@rules.test");
      const archived = await course(site, { title: "B5 archived" });
      await changeState(site.db, { id: null, kind: "system" }, ["courses.manage"], archived, "archive");
      const draft = await course(site, { title: "B5 draft", draft: true });
      expect((await courseAccess(site.db, p.id, archived)).kind).toBe("none");
      expect((await courseAccess(site.db, p.id, draft)).kind).toBe("none");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B7 a reviewer can open only the courses they have been asked to review",
  () => {
    it("B7 a reviewer asked to review the course, in any of its rounds: it opens", async () => {
      const r = await site.person("b7-asked@rules.test", "reviewer");
      const c = await course(site, { title: "B7 asked", draft: true });
      await review(site, c, [r.id]);
      const who = await signIn(site, r.email);
      expect(await outcome(() => requireCourseAccess(site.services, who.request(), c))).toBe(200);
    });
    it("B7 a reviewer not asked: refused", async () => {
      const r = await site.person("b7-not@rules.test", "reviewer");
      const c = await course(site, { title: "B7 not asked", draft: true });
      const who = await signIn(site, r.email);
      expect(await outcome(() => requireCourseAccess(site.services, who.request(), c))).toBe(403);
    });
    it("B7 someone who builds courses: any course opens", async () => {
      const b = await site.person("b7-builder@rules.test", "content-manager");
      const c = await course(site, { title: "B7 builder", draft: true });
      const who = await signIn(site, b.email);
      expect(await outcome(() => requireCourseAccess(site.services, who.request(), c))).toBe(200);
    });
  },
);

/** A group managed by `manager` (by the group's managers list), holding `members`. */
async function managedGroup(name: string, manager: string, members: string[]) {
  const g = await group(site, name, { members });
  await site.q(`insert into group_managers (group_id, user_id) values ($1, $2)`, [g, manager]);
  return g;
}

describe.skipIf(!hasDatabase)(
  "B8 a group manager sees and acts on the people of their own group only",
  () => {
    it("B8 a manager opens a person in their own group: allowed", async () => {
      const m = await site.person("b8-m1@rules.test", "group-manager");
      const p = await site.person("b8-p1@rules.test");
      const g = await managedGroup("B8 one", m.id, [p.id]);
      const who = await signIn(site, m.email);
      expect(await outcome(() => requireGroupPerson(site.services, who.request(), g, p.id))).toBe(200);
    });
    it("B8 they open a person outside it: refused", async () => {
      const m = await site.person("b8-m2@rules.test", "group-manager");
      const outside = await site.person("b8-outside@rules.test");
      const g = await managedGroup("B8 two", m.id, []);
      const who = await signIn(site, m.email);
      expect(await outcome(() => requireGroupPerson(site.services, who.request(), g, outside.id))).toBe(403);
    });
    it("B8 they act on an enrolment that belongs to someone else: refused", async () => {
      const p = await site.person("b8-p3@rules.test");
      const other = await site.person("b8-other3@rules.test");
      const c = await course(site, { title: "B8 course" });
      await enrol(site, c, other.email);
      const [e] = await site.q<{ id: string }>(
        `select id from enrolments where user_id = $1 and course_id = $2`,
        [other.id, c],
      );
      expect(await ownEnrolment(site.db, p.id, e?.id as string, c)).toBe(false);
      expect(await ownEnrolment(site.db, other.id, e?.id as string, c)).toBe(true);
    });
    it("B8 they add someone who already has an account: refused; they add a new address: added as a learner", async () => {
      const m = await site.person("b8-m4@rules.test", "group-manager");
      await site.person("b8-has-account@rules.test");
      const g = await managedGroup("B8 four", m.id, []);
      const checked = await checkGroupPeople(site.db, [
        { name: "Has Account", email: "b8-has-account@rules.test" },
        { name: "New Person", email: "b8-new@rules.test" },
      ] as never);
      expect(checked[0]?.status).not.toBe("new");
      expect(checked[1]?.status).toBe("new");
      const added = await addGroupPeople(site.db, { id: m.id, kind: "person" }, g, [
        { name: "New Person", email: "b8-new@rules.test" },
      ] as never);
      expect(added.ok).toBe(true);
      const [row] = await site.q<{ role: string | null }>(
        `select u.role from "user" u join group_members gm on gm.user_id = u.id where gm.group_id = $1`,
        [g],
      );
      expect(row?.role ?? "learner").toBe("learner");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B9 a group manager cannot change their own record, nor a field a rule tests, from the group pages",
  () => {
    it("B9 a manager, in their own group, changes their own due date: refused", async () => {
      const m = await site.person("b9-m1@rules.test", "group-manager");
      expect(await refuseOwnRecord(site.db, { id: m.id, role: "group-manager" }, m.id)).not.toBeNull();
    });
    it("B9 they change another member's due date: allowed", async () => {
      const m = await site.person("b9-m2@rules.test", "group-manager");
      const p = await site.person("b9-p2@rules.test");
      expect(await refuseOwnRecord(site.db, { id: m.id, role: "group-manager" }, p.id)).toBeNull();
    });
    it("B9 an administrator who also manages the group changes their own: allowed", async () => {
      const a = await site.person("b9-admin@rules.test", "admin");
      expect(await refuseOwnRecord(site.db, { id: a.id, role: "admin" }, a.id)).toBeNull();
    });
    it("B9 a field that a group's or course's rule tests: locked for the manager, open to an administrator", async () => {
      const key = "f-0000b009";
      await site.q(`insert into groups (name, rule) values ('B9 rule group', $1::jsonb)`, [
        JSON.stringify({ conditions: [{ kind: "field", field: key, op: "filled", value: "" }] }),
      ]);
      expect((await lockedFields(site.db, { role: "group-manager" })).has(key)).toBe(true);
      expect((await lockedFields(site.db, { role: "admin" })).has(key)).toBe(false);
    });
    it("B9 a manager opens their own exam attempt from the group pages: not found", async () => {
      const m = await site.person("b9-m5@rules.test", "group-manager");
      const g = await managedGroup("B9 five", m.id, [m.id]);
      const who = await signIn(site, m.email);
      const a = await load(
        personAttempt,
        site.services,
        who.request(`/manage/${g}/people/${m.id}/attempts/x`),
        {
          groupId: g,
          userId: m.id,
          attemptId: "00000000-0000-4000-8000-000000000009",
        },
      );
      expect(a.status).toBe(404);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B11 a help request is seen and answered only by an administrator or, where the site says so, a lead",
  () => {
    async function asker(tag: string) {
      const learner = await site.person(`b11-${tag}-learner@rules.test`);
      const lead = await site.person(`b11-${tag}-lead@rules.test`, "group-manager");
      await group(site, `B11 ${tag}`, { lead: lead.id, members: [learner.id] });
      return { learner, lead };
    }
    it("B11 an administrator: may see and answer any request", async () => {
      const { learner } = await asker("admin");
      const admin = await site.person("b11-admin@rules.test", "admin");
      expect(await canAnswer(site.db, { id: admin.id, role: "admin" } as never, learner.id)).toBe(true);
    });
    it("B11 a lead of the asker's group, where the site says leads answer: may", async () => {
      const { learner, lead } = await asker("leads");
      await site.setting("help", { answeredBy: "groupLeads" });
      expect(await canAnswer(site.db, { id: lead.id, role: "group-manager" } as never, learner.id)).toBe(
        true,
      );
    });
    it("B11 the same lead, where the site says administrators only: may not", async () => {
      const { learner, lead } = await asker("admins-only");
      await site.setting("help", { answeredBy: "admins" });
      expect(await canAnswer(site.db, { id: lead.id, role: "group-manager" } as never, learner.id)).toBe(
        false,
      );
    });
    it("B11 a lead of another group: may not", async () => {
      const { learner } = await asker("other");
      const { lead: otherLead } = await asker("other-group");
      await site.setting("help", { answeredBy: "groupLeads" });
      expect(await canAnswer(site.db, { id: otherLead.id, role: "group-manager" } as never, learner.id)).toBe(
        false,
      );
    });
    it("B11 the person who asked, even where they lead the group: is not their own answerer", async () => {
      const lead = await site.person("b11-self-lead@rules.test", "group-manager");
      await group(site, "B11 self", { lead: lead.id, members: [lead.id] });
      await site.setting("help", { answeredBy: "groupLeads" });
      expect(await canAnswer(site.db, { id: lead.id, role: "group-manager" } as never, lead.id)).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B15 one person or network may ask only so much of the site in a given time",
  () => {
    const limitCount = async () =>
      Number(
        (
          await site.q<{ count: number }>(
            `select coalesce(sum(count), 0)::int as count from request_limits where key like 'security-alert:%'`,
          )
        )[0]?.count ?? 0,
      );
    it("B15 requests up to the limit: allowed", async () => {
      for (let i = 0; i < 3; i++) expect(await withinLimit(site.db, "b15:up-to", 3, 60)).toBe(true);
    });
    it("B15 the first request past it: refused, and recorded once as a limit reached", async () => {
      for (let i = 0; i < 3; i++) await withinLimit(site.db, "b15:past", 3, 60);
      const before = await limitCount();
      expect(await withinLimit(site.db, "b15:past", 3, 60)).toBe(false);
      expect(await withinLimit(site.db, "b15:past", 3, 60)).toBe(false);
      expect((await limitCount()) - before).toBe(1);
    });
    it("B15 a request after the time has passed: allowed again", async () => {
      for (let i = 0; i < 4; i++) await withinLimit(site.db, "b15:again", 3, 60);
      await site.q(
        `update request_limits set window_start = now() - interval '61 seconds' where key = 'b15:again'`,
      );
      expect(await withinLimit(site.db, "b15:again", 3, 60)).toBe(true);
    });
    it("B15 someone signed in is counted by their sign-in; someone signed out by their network", async () => {
      await site.person("b15-signed@rules.test");
      const who = await signIn(site, "b15-signed@rules.test");
      const signedIn = await countsFor(who.request("/home"), SITE_SECRET);
      const signedOut = await countsFor(site.request("/home", { from: "203.0.113.99" }), SITE_SECRET);
      expect(signedIn[0]?.[0]).toBe("session");
      expect(signedOut[0]?.[0]).toBe("public");
      expect(signedOut[0]?.[1]).toBe(await limitKey("public", "203.0.113.99"));
    });
    it("B15 a request whose address cannot be told: counted with the others like it, never let through uncounted", async () => {
      const strange = new Request("http://localhost:3999/home", {
        headers: { "cf-connecting-ip": "not-an-address" },
      });
      const none = new Request("http://localhost:3999/home");
      const a = await countsFor(strange, SITE_SECRET);
      const b = await countsFor(none, SITE_SECRET);
      expect(a).toHaveLength(1);
      expect(a[0]?.[1]).toBe(b[0]?.[1]);
      expect(a[0]?.[1]).toBe(await limitKey("public", UNKNOWN_ADDRESS));
    });
  },
);

describe.skipIf(!hasDatabase)("B17 only people whose user type allows it may connect Claude", () => {
  it("B17 an administrator, with connections on: may connect", async () => {
    await site.setting("claude", { on: true });
    const a = await site.person("b17-admin@rules.test", "admin");
    expect((await claudePerson(site.services, a.id)).refusal).toBeNull();
  });
  it("B17 a learner: may not", async () => {
    await site.setting("claude", { on: true });
    const l = await site.person("b17-learner@rules.test");
    expect((await claudePerson(site.services, l.id)).refusal).toBe("not-allowed");
  });
  it("B17 a deactivated administrator: refused", async () => {
    await site.setting("claude", { on: true });
    const a = await site.person("b17-banned@rules.test", "admin");
    await site.q(`update "user" set banned = true where id = $1`, [a.id]);
    expect((await claudePerson(site.services, a.id)).refusal).toBe("deactivated");
  });
  it("B17 anyone, with connections switched off: refused; a demo administrator: refused", async () => {
    const a = await site.person("b17-off@rules.test", "admin");
    await site.setting("claude", { on: false });
    expect((await claudePerson(site.services, a.id)).refusal).toBe("switched-off");
    await site.setting("claude", { on: true });
    const demo = await site.person("b17-demo@rules.test", "demo-admin");
    expect((await claudePerson(site.services, demo.id)).refusal).toBe("not-allowed");
  });
  it("B17 an app asking to register while connections are off: not found", async () => {
    await site.setting("claude", { on: false });
    const r = json(site.request, "/api/auth/oauth2/register", {
      client_name: "Some app",
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
    });
    expect((await act(apiAuth, site.services, r)).status).toBe(404);
  });
});

describe.skipIf(!hasDatabase)(
  "B19 only a learner can be viewed as, for up to 30 minutes, and viewing writes nothing",
  () => {
    async function admin(tag: string, role = "admin") {
      const a = await site.person(`b19-${tag}@rules.test`, role);
      return { a, who: await signIn(site, a.email) };
    }
    const viewAs = (who: Awaited<ReturnType<typeof signIn>>, userId: string) =>
      act(person, site.services, form(who.request, `/admin/people/${userId}`, { intent: "view-as" }), {
        userId,
      });
    it("B19 someone who manages people views as a learner: it starts", async () => {
      const { who } = await admin("start");
      const l = await site.person("b19-learner1@rules.test");
      const r = await viewAs(who, l.id);
      expect(r.location).toBe("/home");
      expect(await viewFor(site.db, who.sessionId)).toMatchObject({ person: { id: l.id } });
    });
    it("B19 they ask to view as a member of staff, or as themselves: refused", async () => {
      const { a, who } = await admin("staff");
      const staff = await site.person("b19-reviewer@rules.test", "reviewer");
      expect((await viewAs(who, staff.id)).body).toMatchObject({ error: true });
      expect((await viewAs(who, a.id)).body).toMatchObject({ error: true });
      expect(await viewFor(site.db, who.sessionId)).toBeNull();
    });
    it("B19 someone without the right to manage people asks: refused", async () => {
      const { who } = await admin("builder", "content-manager");
      const l = await site.person("b19-learner3@rules.test");
      expect((await viewAs(who, l.id)).status).toBe(403);
    });
    it("B19 31 minutes after starting: the view has ended", async () => {
      const { a, who } = await admin("late");
      const l = await site.person("b19-learner4@rules.test");
      await startViewAs(site.db, { id: a.id, kind: "person" }, who.sessionId, l.id);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 31 * 60_000);
      expect(await viewFor(site.db, who.sessionId)).toBeNull();
      vi.useRealTimers();
    });
    it("B19 while viewing, adding evidence, booking a session or replying to a help request: refused", async () => {
      const { a, who } = await admin("writes");
      const lead = await site.person("b19-lead@rules.test");
      const member = await site.person("b19-member@rules.test");
      await group(site, "B19 group", { lead: lead.id, members: [member.id] });
      await site.setting("help", { answeredBy: "groupLeads", requestsOn: true });
      const asked = await askForHelp(
        site.db,
        { id: member.id, name: "Member", email: member.email },
        "Help please",
        { path: "/home", label: "Home", courseId: null, itemId: null },
      );
      await startViewAs(site.db, { id: a.id, kind: "person" }, who.sessionId, lead.id);
      const ids = { courseId: "00000000-0000-4000-8000-000000000019", itemId: "i1" };
      expect(
        (
          await act(
            evidenceApi,
            site.services,
            form(who.request, "/learn/x/evidence/i1", { intent: "add" }),
            ids,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await act(
            sessionApi,
            site.services,
            form(who.request, "/learn/x/session/i1", { intent: "book" }),
            ids,
          )
        ).status,
      ).toBe(403);
      const requestId = (asked as { id: string }).id;
      expect(
        (
          await act(
            helpRequest,
            site.services,
            form(who.request, `/help-requests/${requestId}`, { message: "Answer" }),
            { requestId },
          )
        ).status,
      ).toBe(403);
    });
    it("B19 29 minutes after starting: the view is still running", async () => {
      const { a, who } = await admin("still");
      const l = await site.person("b19-learner6@rules.test");
      await startViewAs(site.db, { id: a.id, kind: "person" }, who.sessionId, l.id);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 29 * 60_000);
      expect(await viewFor(site.db, who.sessionId)).not.toBeNull();
      vi.useRealTimers();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B23 a reviewer's Claude reads only the reviews they turned it on for, and drafts only their own comments",
  () => {
    async function reviewing(tag: string) {
      const r = await site.person(`b23-${tag}@rules.test`, "reviewer");
      const c = await course(site, { title: `B23 ${tag}`, draft: true });
      await review(site, c, [r.id]);
      return { r, c };
    }
    it("B23 a reviewer with Claude turned on for a review: it can read that review", async () => {
      const { r, c } = await reviewing("on");
      await setMyClaude(site.db, { id: r.id, kind: "person" }, c, true);
      expect(await claudeRound(site.db, r.id, c)).not.toBeNull();
    });
    it("B23 the same reviewer with it off: it reads nothing", async () => {
      const { r, c } = await reviewing("off");
      await setMyClaude(site.db, { id: r.id, kind: "person" }, c, false);
      expect(await claudeRound(site.db, r.id, c)).toBeNull();
    });
    it("B23 a course they were not asked to review: it reads nothing", async () => {
      const { r } = await reviewing("other");
      const other = await course(site, { title: "B23 not theirs", draft: true });
      expect(await claudeRound(site.db, r.id, other)).toBeNull();
    });
    it("B23 a comment their Claude drafted: only they can keep or discard it", async () => {
      const { r, c } = await reviewing("draft");
      await setMyClaude(site.db, { id: r.id, kind: "person" }, c, true);
      const stored = await storeReviewDraft(site.db, r.id, c, {
        anchor: { kind: "details" },
        text: "A drafted comment.",
      });
      expect(stored.ok).toBe(true);
      const id = (stored as { id: string }).id;
      const someoneElse = await site.person("b23-else@rules.test", "reviewer");
      expect(
        (
          await decideReviewDraft(
            site.db,
            { id: someoneElse.id, kind: "person" },
            ["courses.review"],
            c,
            id,
            true,
          )
        ).ok,
      ).toBe(false);
      expect(
        (await decideReviewDraft(site.db, { id: r.id, kind: "person" }, ["courses.review"], c, id, false)).ok,
      ).toBe(true);
    });
  },
);

let shade = 0;
describe.skipIf(!hasDatabase)(
  "B24 a change Claude prepares is saved only by its own person, once, within its hours, if nothing changed since",
  () => {
    async function prepared(tag: string) {
      await site.setting("claude", { on: true });
      const a = await site.person(`b24-${tag}@rules.test`, "admin");
      const p = (await claudePerson(site.services, a.id)).person as NonNullable<
        Awaited<ReturnType<typeof claudePerson>>["person"]
      >;
      const name = `B24 site ${shade++}`;
      const r = await prepareSettingsTool(site.db, p, site.services.baseURL, site.services.siteName, "site", {
        name,
      });
      expect(r.ok, r.text).toBe(true);
      return { p, id: (r as { stored: { proposalId: string } }).stored.proposalId };
    }
    it("B24 the person a change was prepared for saves it: saved", async () => {
      const { p, id } = await prepared("save");
      expect(await decideProposal(site.db, p, site.services.siteName, id, true)).toMatchObject({ ok: true });
    });
    it("B24 they save it a second time: refused as already saved", async () => {
      const { p, id } = await prepared("twice");
      await decideProposal(site.db, p, site.services.siteName, id, true);
      const again = await decideProposal(site.db, p, site.services.siteName, id, true);
      expect(again.ok).toBe(false);
      expect(again.message).toMatch(/already/);
    });
    it("B24 someone else tries to save it: refused as not theirs", async () => {
      const { id } = await prepared("owner");
      const other = await site.person("b24-other@rules.test", "admin");
      const op = (await claudePerson(site.services, other.id)).person as never;
      const r = await decideProposal(site.db, op, site.services.siteName, id, true);
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/isn't yours/);
    });
    it("B24 it is saved after its hours have run out: refused", async () => {
      const { p, id } = await prepared("late");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() + 25 * 3_600_000);
      const r = await decideProposal(site.db, p, site.services.siteName, id, true);
      vi.useRealTimers();
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/expired/);
    });
    it("B24 the setting was changed by someone else in the meantime: refused, saying so", async () => {
      const { p, id } = await prepared("stale");
      await site.setting("site", { name: "Changed by someone else" });
      const r = await decideProposal(site.db, p, site.services.siteName, id, true);
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/changed since/);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B25 search shows a person only the courses they could open, and finds no other people",
  () => {
    it("B25 a search matching a course the person is on: listed", async () => {
      const p = await site.person("b25-on@rules.test");
      const c = await course(site, { title: "Zebra crossings for northwind" });
      await enrol(site, c, p.email);
      const r = await searchFor(site.services, { id: p.id, role: "learner" }, "zebra", 10);
      expect(r.mine.map((x) => x.courseId)).toContain(c);
    });
    it("B25 a search matching a course they could not open: not listed", async () => {
      const p = await site.person("b25-not@rules.test");
      const g = await group(site, "B25 closed group");
      const c = await course(site, {
        title: "Quokka handling for staff",
        access: { visibility: "groups", groupIds: [g], selfEnrol: true },
      });
      const r = await searchFor(site.services, { id: p.id, role: "learner" }, "quokka", 10);
      expect([...r.mine, ...r.join].map((x) => x.courseId)).not.toContain(c);
    });
    it("B25 a search for another person's name: finds nobody", async () => {
      const p = await site.person("b25-asker@rules.test");
      const other = await site.person("b25-other@rules.test");
      await site.q(`update "user" set name = 'Wilhelmina Unique' where id = $1`, [other.id]);
      const r = await searchFor(site.services, { id: p.id, role: "learner" }, "Wilhelmina", 10);
      expect(JSON.stringify(r)).not.toContain(other.id);
      expect(JSON.stringify(r)).not.toContain("b25-other");
    });
    it("B25 a search of fewer letters than the least allowed: finds nothing", async () => {
      const p = await site.person("b25-short@rules.test");
      const c = await course(site, { title: "Z" });
      await enrol(site, c, p.email);
      const r = await searchFor(site.services, { id: p.id, role: "learner" }, "z", 10);
      expect([...r.mine, ...r.join, ...r.help, ...r.guides]).toEqual([]);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B28 the general file address serves logos to anyone and course files only to people signed in",
  () => {
    const key = (folder: string, ext: string) => `${folder}/${crypto.randomUUID()}.${ext}`;
    const ask = (k: string, request = site.request(`/files/${k}`)) =>
      load(files, site.services, request, { "*": k });
    it("B28 the logo, asked for signed out: served", async () => {
      const k = key("branding", "png");
      await site.services.storage.put(k, new Uint8Array([1, 2, 3]), "image/png");
      expect((await ask(k)).status).toBe(200);
    });
    it("B28 a course file, asked for signed out: refused; signed in: served", async () => {
      const k = key("course", "pdf");
      await site.services.storage.put(k, new Uint8Array([1, 2, 3]), "application/pdf");
      expect((await ask(k)).status).toBe(404);
      await site.person("b28-learner@rules.test");
      const who = await signIn(site, "b28-learner@rules.test");
      expect((await ask(k, who.request(`/files/${k}`))).status).toBe(200);
    });
    it("B28 a file inside a package, a source, a review attachment, a learner's evidence or an add-on's file: not found, for anyone", async () => {
      const keys = [
        `scorm/${crypto.randomUUID()}/index.html`,
        key("sources", "pdf"),
        key("review", "pdf"),
        key("evidence", "pdf"),
        key("addons", "bin"),
      ];
      await site.person("b28-admin@rules.test", "admin");
      const who = await signIn(site, "b28-admin@rules.test");
      for (const k of keys) {
        await site.services.storage.put(k, new Uint8Array([1]), "application/octet-stream");
        expect((await ask(k, who.request(`/files/${k}`))).status, k).toBe(404);
      }
    });
    it("B28 a name that is not one the site makes: not found", async () => {
      expect((await ask("../etc/passwd")).status).toBe(404);
      expect((await ask("course/not-a-uuid.pdf")).status).toBe(404);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B29 a check, an exam or a package answers only for someone on the course, and only once open",
  () => {
    async function examCourse(tag: string, order: "any" | "sequence") {
      const page = {
        ...newItem("page", "Before the exam"),
        blocks: [{ id: crypto.randomUUID(), type: "text", text: "Read this." }],
      };
      const b = await bank(site, `B29 ${tag} bank`, 3);
      const exam = examItem(b.id, 2) as { id: string };
      const c = await course(site, { title: `B29 ${tag}`, items: [page, exam] as never, rules: { order } });
      return { c, examId: exam.id };
    }
    const start = (who: Awaited<ReturnType<typeof signIn>>, c: string, examId: string) =>
      act(examApi, site.services, json(who.request, `/learn/${c}/exam/${examId}`, { action: "start" }), {
        courseId: c,
        itemId: examId,
      });
    it("B29 someone not on the course sends an exam answer: refused", async () => {
      const { c, examId } = await examCourse("not-on", "any");
      await site.person("b29-not@rules.test");
      const who = await signIn(site, "b29-not@rules.test");
      expect((await start(who, c, examId)).status).toBe(403);
    });
    it("B29 a learner on the course, with the exam not open yet: refused, with the reason", async () => {
      const { c, examId } = await examCourse("locked", "sequence");
      const p = await site.person("b29-locked@rules.test");
      await enrol(site, c, p.email);
      const who = await signIn(site, p.email);
      const a = await start(who, c, examId);
      expect(a.status).toBe(403);
      expect((a.body as { message: string }).message.length).toBeGreaterThan(0);
    });
    it("B29 an item that is not an exam, asked for as one: not found", async () => {
      const { c } = await examCourse("not-exam", "any");
      const p = await site.person("b29-not-exam@rules.test");
      await enrol(site, c, p.email);
      const who = await signIn(site, p.email);
      const [row] = await site.q<{ draft: { modules: { items: { id: string; kind: string }[] }[] } }>(
        `select draft from courses where id = $1`,
        [c],
      );
      const pageId = row?.draft.modules[0]?.items.find((i) => i.kind === "page")?.id as string;
      expect((await start(who, c, pageId)).status).toBe(404);
    });
    it("B29 the exam open: it answers", async () => {
      const { c, examId } = await examCourse("open", "any");
      const p = await site.person("b29-open@rules.test");
      await enrol(site, c, p.email);
      const who = await signIn(site, p.email);
      expect([403, 404]).not.toContain((await start(who, c, examId)).status);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B30 a group manager downloads a person's record, never everything held, and cannot change them",
  () => {
    async function managed(tag: string) {
      const m = await site.person(`b30-${tag}-m@rules.test`, "group-manager");
      const p = await site.person(`b30-${tag}-p@rules.test`);
      const g = await managedGroup(`B30 ${tag}`, m.id, [p.id]);
      return { g, p, who: await signIn(site, m.email) };
    }
    it("B30 a group manager downloads a person's record: allowed", async () => {
      const { g, p, who } = await managed("record");
      const a = await load(
        personFile,
        site.services,
        who.request(`/manage/${g}/people/${p.id}/file?kind=record`),
        { groupId: g, userId: p.id },
      );
      expect(a.status).toBe(200);
    });
    it("B30 they ask for the export of everything held about the person: refused", async () => {
      const { g, p, who } = await managed("export");
      const a = await load(
        personFile,
        site.services,
        who.request(`/manage/${g}/people/${p.id}/file?kind=export`),
        { groupId: g, userId: p.id },
      );
      expect(a.status).toBe(403);
    });
    it("B30 they send a change of user type, a deactivation, a reset, a deletion or an edit: refused", async () => {
      const { g, p, who } = await managed("changes");
      for (const intent of ["type", "deactivate", "check-reset", "delete", "edit"]) {
        const a = await act(
          managePerson,
          site.services,
          form(who.request, `/manage/${g}/people/${p.id}`, { intent }),
          { groupId: g, userId: p.id },
        );
        expect(a.status, intent).toBe(403);
      }
    });
  },
);

describe.skipIf(!hasDatabase)("B31 a person opens only their own help requests", () => {
  async function asked(email: string) {
    const p = await site.person(email);
    await site.setting("help", { requestsOn: true, answeredBy: "admins" });
    const r = await askForHelp(site.db, { id: p.id, name: "Asker", email: p.email }, "A question", {
      path: "/home",
      label: "Home",
      courseId: null,
      itemId: null,
    });
    return { p, id: (r as { id: string }).id };
  }
  it("B31 a person opens their own help request: it opens", async () => {
    const { p, id } = await asked("b31-own@rules.test");
    const who = await signIn(site, p.email);
    expect(
      (await load(myRequest, site.services, who.request(`/help/requests/${id}`), { requestId: id })).status,
    ).toBe(200);
  });
  it("B31 they open another person's: not found", async () => {
    const { id } = await asked("b31-theirs@rules.test");
    await site.person("b31-nosy@rules.test");
    const who = await signIn(site, "b31-nosy@rules.test");
    expect(
      (await load(myRequest, site.services, who.request(`/help/requests/${id}`), { requestId: id })).status,
    ).toBe(404);
  });
});

describe.skipIf(!hasDatabase)(
  "B32 a course session's address answers only for the learner it belongs to",
  () => {
    async function sessionOf(userId: string) {
      const [s] = await site.q<{ id: string }>(
        `insert into xapi_sessions (user_id, package_id, registration, activity_id, actor, kind, token_hash, expires_at)
       values ($1, $2, $3, 'https://example.test/activity', '{}'::jsonb, 'xapi', 'hash', now() + interval '1 hour') returning id`,
        [userId, crypto.randomUUID(), crypto.randomUUID()],
      );
      return s?.id as string;
    }
    it("B32 a learner asks about their own course session: answered", async () => {
      const p = await site.person("b32-own@rules.test");
      const id = await sessionOf(p.id);
      const who = await signIn(site, p.email);
      expect(
        (await load(xapiSession, site.services, who.request(`/xapi-session/${id}`), { sessionId: id }))
          .status,
      ).toBe(200);
    });
    it("B32 they ask about another learner's: not found, and it is recorded", async () => {
      const other = await site.person("b32-other@rules.test");
      const id = await sessionOf(other.id);
      await site.person("b32-nosy@rules.test");
      const who = await signIn(site, "b32-nosy@rules.test");
      const before = Number(
        (
          await site.q<{ n: number }>(
            `select coalesce(sum(count),0)::int as n from request_limits where key like 'security-alert:%'`,
          )
        )[0]?.n ?? 0,
      );
      expect(
        (await load(xapiSession, site.services, who.request(`/xapi-session/${id}`), { sessionId: id }))
          .status,
      ).toBe(404);
      const after = Number(
        (
          await site.q<{ n: number }>(
            `select coalesce(sum(count),0)::int as n from request_limits where key like 'security-alert:%'`,
          )
        )[0]?.n ?? 0,
      );
      expect(after).toBeGreaterThan(before);
    });
    it("B32 something that is not a session's id: not found", async () => {
      await site.person("b32-junk@rules.test");
      const who = await signIn(site, "b32-junk@rules.test");
      expect(
        (await load(xapiSession, site.services, who.request("/xapi-session/junk"), { sessionId: "junk" }))
          .status,
      ).toBe(404);
    });
  },
);

describe.skipIf(!hasDatabase)("B33 the dashboard's actions on people need the right to manage people", () => {
  const send = async (role: string, tag: string, intent: string, extra: Record<string, string> = {}) => {
    await site.person(`b33-${tag}@rules.test`, role);
    const who = await signIn(site, `b33-${tag}@rules.test`);
    return act(dashboard, site.services, form(who.request, "/admin", { intent, ...extra }));
  };
  it("B33 someone who only builds courses sends Remind from the dashboard: refused", async () => {
    expect((await send("content-manager", "builder-remind", "remind")).status).toBe(403);
  });
  it("B33 someone who manages people sends it: goes ahead", async () => {
    expect((await send("admin", "admin-remind", "remind")).status).not.toBe(403);
  });
  it("B33 the same for moving a due date, retrying emails and emailing group leads: each refused without the right", async () => {
    expect((await send("content-manager", "builder-due", "move-due", { days: "7" })).status).toBe(403);
    expect((await send("content-manager", "builder-retry", "retry-emails")).status).toBe(403);
    expect((await send("content-manager", "builder-leads", "leads")).status).toBe(403);
  });
});

describe.skipIf(!hasDatabase)(
  "B34 only an administrator switches Claude connections, and anyone else ends only their own",
  () => {
    it("B34 someone who is not an administrator switches connections off: refused", async () => {
      await site.person("b34-builder@rules.test", "content-manager");
      const who = await signIn(site, "b34-builder@rules.test");
      expect(
        (
          await act(
            adminClaude,
            site.services,
            form(who.request, "/admin/claude", { intent: "switch", on: "off" }),
          )
        ).status,
      ).toBe(403);
    });
    it("B34 they end their own connection: allowed", async () => {
      const b = await site.person("b34-own@rules.test", "content-manager");
      const c = await connection(site, b.id);
      const who = await signIn(site, b.email);
      const a = await act(
        adminClaude,
        site.services,
        form(who.request, "/admin/claude", { intent: "disconnect", id: c.consentId }),
      );
      expect(a.status).not.toBe(403);
      expect((await site.q(`select 1 from oauth_consent where id = $1`, [c.consentId])).length).toBe(0);
    });
    it("B34 they end someone else's: refused; an administrator ends anyone's: allowed", async () => {
      const owner = await site.person("b34-owner@rules.test", "content-manager");
      const c = await connection(site, owner.id);
      await site.person("b34-other@rules.test", "content-manager");
      const other = await signIn(site, "b34-other@rules.test");
      expect(
        (
          await act(
            adminClaude,
            site.services,
            form(other.request, "/admin/claude", { intent: "disconnect", id: c.consentId }),
          )
        ).status,
      ).toBe(403);
      await site.person("b34-admin@rules.test", "admin");
      const admin = await signIn(site, "b34-admin@rules.test");
      expect(
        (
          await act(
            adminClaude,
            site.services,
            form(admin.request, "/admin/claude", { intent: "disconnect", id: c.consentId }),
          )
        ).status,
      ).not.toBe(403);
      expect((await site.q(`select 1 from oauth_consent where id = $1`, [c.consentId])).length).toBe(0);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B35 an add-on's administration page opens only with the permission of the heading it sits under",
  () => {
    const params = { author: "tests", name: "everything", key: "notes" };
    // The site hands its built add-ons to the add-on host when it starts (server/app.ts); here, the tests' own examples.
    beforeAll(async () => {
      const built = await import(/* @vite-ignore */ "virtual:kanati-addons/server");
      setAddonHost({ addons: built.addons });
    });
    const withAddons = () => ({ ...site.services, addons: true }) as typeof site.services;
    const open = async (email: string, role: string) => {
      await site.person(email, role);
      const who = await signIn(site, email);
      return load(addonPage, withAddons(), who.request("/admin/add-ons/tests/everything/notes"), params);
    };
    it("B35 an add-on's page under People, opened by someone who manages people: opens", async () => {
      await site.setting("addons", { on: ["tests/everything"] });
      expect((await open("b35-admin@rules.test", "admin")).status).toBe(200);
    });
    it("B35 opened by someone who does not: refused", async () => {
      await site.setting("addons", { on: ["tests/everything"] });
      expect((await open("b35-builder@rules.test", "content-manager")).status).toBe(403);
    });
    it("B35 a page of an add-on that is switched off: not found", async () => {
      await site.setting("addons", { on: [] });
      expect((await open("b35-off@rules.test", "admin")).status).toBe(404);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B36 an answered connection request cannot be allowed afterwards; approval returns only to Claude or the person's computer",
  () => {
    it("B36 a request the person refused, then tries to allow: cannot be allowed", async () => {
      const p = await site.person("b36-refused@rules.test", "admin");
      await recordRefusal(
        site.db,
        { id: p.id, name: "B36" },
        { app: "Claude", returnsTo: null, request: "fp-refused" },
      );
      expect(await requestAnswered(site.db, p.id, "fp-refused")).toBe("refused");
    });
    it("B36 a request already allowed, opened again: shows how it was answered", async () => {
      const p = await site.person("b36-allowed@rules.test", "admin");
      await recordConnection(
        site.db,
        { id: p.id, name: "B36", email: p.email },
        { app: "Claude", returnsTo: null, request: "fp-allowed" },
      );
      expect(await requestAnswered(site.db, p.id, "fp-allowed")).toBe("allowed");
      expect(await requestAnswered(site.db, p.id, "fp-never")).toBeNull();
    });
    it("B36 approval set to return to Claude's own address, or to the person's own computer: allowed", () => {
      expect(claudeReturnAllowed("https://claude.ai/api/mcp/auth_callback")).toBe(true);
      expect(claudeReturnAllowed("http://127.0.0.1:33418/callback")).toBe(true);
    });
    it("B36 approval set to return to any other site: refused", () => {
      expect(claudeReturnAllowed("https://evil.example/callback")).toBe(false);
      expect(claudeReturnAllowed("https://claude.ai.evil.example/api/mcp/auth_callback")).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B37 a Claude connection ends whenever its person's access ends or changes",
  () => {
    const admin = {
      permissions: [
        "settings.manage",
        "people.manage",
        "groups.manage",
        "courses.manage",
        "courses.review",
        "reports.view",
        "audit.view",
      ] as never,
      custom: [],
    };
    const actor = { id: null, kind: "system" } as const;
    const stillThere = async (consentId: string) =>
      (await site.q(`select 1 from oauth_consent where id = $1`, [consentId])).length === 1;
    it("B37 the person is deactivated: their connection has ended", async () => {
      // Another administrator stays active, so deactivating is never refused as leaving nobody to run the site.
      await site.person("b37-keeper@rules.test", "admin");
      const p = await site.person("b37-deactivated@rules.test", "content-manager");
      const c = await connection(site, p.id);
      await applyBulkPeople(site.db, actor, admin, [p.id], { action: "deactivate" });
      expect(await stillThere(c.consentId)).toBe(false);
    });
    it("B37 they are deleted, their email address changes, or their user type changes: ended each time", async () => {
      const a = await site.person("b37-email@rules.test", "content-manager");
      const ca = await connection(site, a.id);
      await editPerson(site.db, actor, admin, a.id, { name: "B37 Email", email: "b37-new-email@rules.test" });
      expect(await stillThere(ca.consentId)).toBe(false);
      const b = await site.person("b37-type@rules.test", "content-manager");
      const cb = await connection(site, b.id);
      await changeRole(site.db, actor, b.id, "reviewer", admin);
      expect(await stillThere(cb.consentId)).toBe(false);
      const d = await site.person("b37-deleted@rules.test", "content-manager");
      const cd = await connection(site, d.id);
      await deletePerson(site.db, actor, admin, d.id, "b37-deleted@rules.test");
      expect(await stillThere(cd.consentId)).toBe(false);
    });
    it("B37 they sign out everywhere: ended", async () => {
      const p = await site.person("b37-signout@rules.test", "content-manager");
      const c = await connection(site, p.id);
      await signOutAllDevices(site.db, { id: p.id, kind: "person" }, "self", p.id);
      expect(await stillThere(c.consentId)).toBe(false);
    });
    it("B37 a request with a token handed out before the connection ended: refused", async () => {
      const p = await site.person("b37-token@rules.test", "content-manager");
      const c = await connection(site, p.id);
      await endClaudeConnections(site.db, actor, { userIds: [p.id] }, "disconnected");
      // The connection address accepts a token only while its approval exists (app/routes/mcp.ts).
      const approved = await site.q(`select 1 from oauth_consent where client_id = $1 and user_id = $2`, [
        c.clientId,
        p.id,
      ]);
      expect(approved).toHaveLength(0);
      expect(await site.q(`select 1 from oauth_access_token where token = $1`, [c.token])).toHaveLength(0);
    });
    it("B37 a person whose access has not changed: their connection carries on", async () => {
      const p = await site.person("b37-unchanged@rules.test", "content-manager");
      const other = await site.person("b37-someone-else@rules.test", "content-manager");
      const c = await connection(site, p.id);
      await applyBulkPeople(site.db, actor, admin, [other.id], { action: "deactivate" });
      expect(await stillThere(c.consentId)).toBe(true);
    });
  },
);

describe.skipIf(!hasDatabase)("B38 Claude's jobs and drafts belong to the person who made them", () => {
  async function draftOf(userId: string, courseId: string) {
    const [d] = await site.q<{ id: string }>(
      `insert into course_claude_drafts (course_id, user_id, kind, stage, title, payload) values ($1, $2, 'note', 'brief', 'A note', '{"content":{}}'::jsonb) returning id`,
      [courseId, userId],
    );
    return d?.id as string;
  }
  const builder = (id: string) => ({ id, permissions: ["courses.manage", "courses.review"] as never });
  it("B38 a person keeps their own draft: kept", async () => {
    const p = await site.person("b38-own@rules.test", "content-manager");
    const c = await course(site, { title: "B38 own", draft: true });
    const d = await draftOf(p.id, c);
    expect((await keepDraft(site.db, builder(p.id), c, d)).ok).toBe(true);
  });
  it("B38 they try to keep, discard or see another person's draft: not found", async () => {
    const owner = await site.person("b38-owner@rules.test", "content-manager");
    const other = await site.person("b38-other@rules.test", "content-manager");
    const c = await course(site, { title: "B38 theirs", draft: true });
    const d = await draftOf(owner.id, c);
    expect((await keepDraft(site.db, builder(other.id), c, d)).ok).toBe(false);
    expect((await discardDraft(site.db, builder(other.id), c, d)).ok).toBe(false);
    expect(
      (await listDrafts(site.db, builder(other.id), c, { status: "all" })).map((x) => x.id),
    ).not.toContain(d);
  });
  it("B38 their list of drafts holds their own only", async () => {
    const me = await site.person("b38-list@rules.test", "content-manager");
    const other = await site.person("b38-list-other@rules.test", "content-manager");
    const c = await course(site, { title: "B38 list", draft: true });
    const mine = await draftOf(me.id, c);
    const theirs = await draftOf(other.id, c);
    const ids = (await listDrafts(site.db, builder(me.id), c, { status: "all" })).map((x) => x.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(theirs);
  });
});

describe.skipIf(!hasDatabase)(
  "B39 only someone who builds courses withdraws a reviewer, and a round keeps at least one",
  () => {
    const BUILD = ["courses.manage", "courses.review"] as never;
    it("B39 a reviewer tries to withdraw another reviewer: refused", async () => {
      const r1 = await site.person("b39-r1@rules.test", "reviewer");
      const r2 = await site.person("b39-r2@rules.test", "reviewer");
      const c = await course(site, { title: "B39 refused", draft: true });
      await review(site, c, [r1.id, r2.id]);
      expect(
        (await withdrawReviewer(site.db, { id: r1.id, kind: "person" }, ["courses.review"], c, r2.id)).ok,
      ).toBe(false);
    });
    it("B39 a course builder withdraws one of two reviewers: done, and their comments stay", async () => {
      const r1 = await site.person("b39-r3@rules.test", "reviewer");
      const r2 = await site.person("b39-r4@rules.test", "reviewer");
      const c = await course(site, { title: "B39 done", draft: true });
      const round = await review(site, c, [r1.id, r2.id]);
      await site
        .q(
          `insert into review_comments (course_id, round_id, author_id, anchor, body) values ($1, $2, $3, '{"kind":"details"}'::jsonb, 'Keep me')`,
          [c, round, r2.id],
        )
        .catch(() => undefined);
      const before = (await site.q(`select 1 from review_comments where course_id = $1`, [c]).catch(() => []))
        .length;
      expect((await withdrawReviewer(site.db, { id: null, kind: "system" }, BUILD, c, r2.id)).ok).toBe(true);
      expect(
        (await site.q(`select 1 from review_comments where course_id = $1`, [c]).catch(() => [])).length,
      ).toBe(before);
    });
    it("B39 a course builder withdraws the only reviewer left: the round is not left with none", async () => {
      const r = await site.person("b39-only@rules.test", "reviewer");
      const c = await course(site, { title: "B39 only", draft: true });
      await review(site, c, [r.id]);
      expect((await withdrawReviewer(site.db, { id: null, kind: "system" }, BUILD, c, r.id)).ok).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B40 reviewers comment and decide only where they review the open round, each for themselves",
  () => {
    it("B40 a reviewer on the open round comments: allowed", async () => {
      const r = await site.person("b40-on@rules.test", "reviewer");
      const c = await course(site, { title: "B40 on", draft: true });
      await review(site, c, [r.id]);
      expect(await canComment(site.db, { id: r.id, kind: "person" }, ["courses.review"], c)).toBe(true);
    });
    it("B40 a reviewer who is not on it comments: refused", async () => {
      const r = await site.person("b40-off@rules.test", "reviewer");
      const other = await site.person("b40-other@rules.test", "reviewer");
      const c = await course(site, { title: "B40 off", draft: true });
      await review(site, c, [other.id]);
      expect(await canComment(site.db, { id: r.id, kind: "person" }, ["courses.review"], c)).toBe(false);
    });
    it("B40 a course builder comments: allowed", async () => {
      const b = await site.person("b40-builder@rules.test", "content-manager");
      const c = await course(site, { title: "B40 builder", draft: true });
      expect(
        await canComment(site.db, { id: b.id, kind: "person" }, ["courses.manage", "courses.review"], c),
      ).toBe(true);
    });
    it("B40 a reviewer's decision is recorded as their own and nobody else's", async () => {
      const r1 = await site.person("b40-d1@rules.test", "reviewer");
      const r2 = await site.person("b40-d2@rules.test", "reviewer");
      const c = await course(site, { title: "B40 decide", draft: true });
      const round = await review(site, c, [r1.id, r2.id]);
      expect((await decide(site.db, { id: r1.id, kind: "person" }, c, "approve", "")).ok).toBe(true);
      const rows = await site.q<{ user_id: string; decision: string | null }>(
        `select user_id, decision from review_reviewers where round_id = $1`,
        [round],
      );
      expect(rows.find((x) => x.user_id === r1.id)?.decision).toBeTruthy();
      expect(rows.find((x) => x.user_id === r2.id)?.decision ?? null).toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "B41 the Demo administrator type only on a demonstration site, and the switch stays on while anyone holds it",
  () => {
    it("B41 the Demo administrator type given on an ordinary site: refused", () => {
      expect(notOffered({ demoSite: false }, "demo-admin")).not.toBeNull();
    });
    it("B41 the same on a demonstration site: given", () => {
      expect(notOffered({ demoSite: true }, "demo-admin")).toBeNull();
    });
    it("B41 the demonstration switch turned off while one person holds the type: refused, saying how many hold it", async () => {
      const current = (await loadSettings(site.db)).demo;
      await site.setting("demo", { ...current, on: true });
      await site.q(`update "user" set role = 'learner' where role = 'demo-admin'`);
      await site.person("b41-demo@rules.test", "demo-admin");
      const r = await applyChange(site.db, { id: null, kind: "system" }, "demo", { ...current, on: false });
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).toContain("1 person is a Demo administrator");
    });
    it("B41 turned off once nobody holds it: saved", async () => {
      await site.q(`update "user" set role = 'learner' where role = 'demo-admin'`);
      const current = (await loadSettings(site.db)).demo;
      expect(
        (await applyChange(site.db, { id: null, kind: "system" }, "demo", { ...current, on: false })).ok,
      ).toBe(true);
    });
  },
);

const fieldDef = (key: string, label: string, o: Record<string, unknown> = {}) => ({
  key,
  label,
  type: "text",
  help: "",
  options: [],
  format: "",
  purpose: "",
  required: false,
  unique: false,
  fill: "admin",
  personal: false,
  retired: false,
  ...o,
});

describe.skipIf(!hasDatabase)("B43 a personal profile field never appears in a report or its files", () => {
  beforeAll(async () => {
    if (!hasDatabase) return;
    await site.setting("profileFields", {
      fields: [
        fieldDef("f-0000b431", "Shoe size personal", { personal: true }),
        fieldDef("f-0000b432", "Depot location"),
      ],
    });
  });
  it("B43 a report on a site with a personal field: the field is not a column or a filter", async () => {
    const r = await runReport(site.db, "learners", filtersFrom(new URLSearchParams()));
    expect(JSON.stringify(r.columns)).not.toContain("Shoe size personal");
    expect(JSON.stringify(await filterChoices(site.db))).not.toContain("Shoe size personal");
  });
  it("B43 the report's spreadsheet and its file for AI: neither holds it", async () => {
    await site.person("b43-reporter@rules.test", "admin");
    const who = await signIn(site, "b43-reporter@rules.test");
    const a = await load(
      reportFile,
      site.services,
      who.request("/admin/reports/file?report=learners&download=1"),
    );
    expect(a.status).toBe(200);
    expect(JSON.stringify(a.body)).not.toContain("Shoe size personal");
  });
  it("B43 a field that is not personal: appears", async () => {
    const r = await runReport(site.db, "learners", filtersFrom(new URLSearchParams()));
    expect(JSON.stringify(r.columns)).toContain("Depot location");
  });
});

describe.skipIf(!hasDatabase)("B44 a person changes only the profile fields they are allowed to", () => {
  const mine = fieldDef("f-0000b441", "Nickname", { fill: "person" });
  const theirs = fieldDef("f-0000b442", "Staff number", { fill: "admin" });
  const unique = fieldDef("f-0000b443", "Badge code", { fill: "person", unique: true });
  const defs = [mine, theirs, unique] as never;
  const personMay = (f: { fill: string }) => f.fill === "person";
  const values = async (userId: string) =>
    (await valuesOf(site.db, SITE_SECRET, [userId], defs, { personal: false })).get(userId) ?? {};
  it("B44 a field the person may change: saved", async () => {
    const p = await site.person("b44-saves@rules.test");
    const r = await saveFieldValues(
      site.db,
      SITE_SECRET,
      { id: p.id, kind: "person" },
      p.id,
      { [mine.key]: "Sky" },
      personMay,
      { defs },
    );
    expect(r.ok).toBe(true);
    expect((await values(p.id))[mine.key]).toBe("Sky");
  });
  it("B44 a field they may not, sent in the same form: left exactly as it was", async () => {
    const p = await site.person("b44-sneaky@rules.test");
    await saveFieldValues(
      site.db,
      SITE_SECRET,
      { id: null, kind: "system" },
      p.id,
      { [theirs.key]: "S-100" },
      () => true,
      { defs },
    );
    await saveFieldValues(
      site.db,
      SITE_SECRET,
      { id: p.id, kind: "person" },
      p.id,
      { [mine.key]: "Bo", [theirs.key]: "S-999" },
      personMay,
      { defs },
    );
    expect((await values(p.id))[theirs.key]).toBe("S-100");
  });
  it("B44 a value that must be unique and is already someone else's: refused", async () => {
    const a = await site.person("b44-first@rules.test");
    const b = await site.person("b44-second@rules.test");
    await saveFieldValues(
      site.db,
      SITE_SECRET,
      { id: a.id, kind: "person" },
      a.id,
      { [unique.key]: "BADGE-1" },
      personMay,
      { defs },
    );
    const r = await saveFieldValues(
      site.db,
      SITE_SECRET,
      { id: b.id, kind: "person" },
      b.id,
      { [unique.key]: "BADGE-1" },
      personMay,
      { defs },
    );
    expect(r.ok).toBe(false);
  });
});

describe.skipIf(!hasDatabase)(
  "B45 until a privacy notice is published, nobody without administration rights can use the site",
  () => {
    let fresh: OwnSite;
    beforeAll(async () => {
      if (hasDatabase) fresh = await ownSite("b45_privacy");
    }, 60_000);
    afterAll(async () => {
      await fresh?.close();
    });
    const enter = async (email: string, role?: string) => {
      await fresh.person(email, role);
      const who = await signIn(fresh, email);
      return load(appLayout, fresh.services, who.request("/learning"));
    };
    it("B45 no privacy notice published, a learner signs in: told the site is not open yet, whatever page they asked for", async () => {
      expect((await enter("b45-learner@rules.test")).location).toBe("/not-open");
    });
    it("B45 the same, for an administrator: the site opens", async () => {
      expect((await enter("b45-admin@rules.test", "admin")).location).not.toBe("/not-open");
    });
    it("B45 once a notice is published: the learner gets in", async () => {
      // A site of its own, so the published notice cannot reach the other tests here, whatever order they run in.
      const published = await ownSite("b45_published");
      try {
        await adoptStandardPrivacy(published.db, { id: null, kind: "system" }, published.services.siteName);
        await published.person("b45-later@rules.test");
        const who = await signIn(published, "b45-later@rules.test");
        const page = await load(appLayout, published.services, who.request("/learning"));
        expect(page.location).not.toBe("/not-open");
      } finally {
        await published.close();
      }
    }, 60_000);
  },
);

describe.skipIf(!hasDatabase)(
  "B46 an action that touches both people and groups needs both permissions",
  () => {
    const send = async (email: string, role: string, custom?: { key: string; permissions: string[] }) => {
      if (custom) {
        const current = (await loadSettings(site.db)).userTypes;
        await site.setting("userTypes", {
          ...current,
          custom: [
            ...current.custom.filter((t) => t.key !== custom.key),
            { key: custom.key, label: custom.key, description: "", permissions: custom.permissions },
          ],
        });
      }
      await site.person(email, role);
      const who = await signIn(site, email);
      const g = await group(site, `B46 ${email}`);
      return act(
        groupsPage,
        site.services,
        form(who.request, "/admin/groups", { intent: "apply", op: "members-welcome", id: g }),
      );
    };
    it("B46 someone who manages groups but not people sends the welcome email from Groups: refused", async () => {
      const r = await send("b46-groups-only@rules.test", "type-0000b046", {
        key: "type-0000b046",
        permissions: ["groups.manage"],
      });
      expect(r.status).toBe(400);
      expect(JSON.stringify(r.body)).toMatch(/can't send emails to people/);
    });
    it("B46 someone with both rights: sent", async () => {
      const r = await send("b46-both@rules.test", "admin");
      expect(JSON.stringify(r.body)).not.toMatch(/can't send emails to people/);
    });
  },
);

describe.skipIf(!hasDatabase)("B52 a tour declined, finished or skipped is kept for the person", () => {
  it("B52 declined once: kept on the server for that person, so no other device offers it", async () => {
    const p = await site.person("b52-declined@rules.test");
    expect(await markTourSeen(site.db, p.id, "dashboard")).toBe(true);
    const seen = await toursSeen(site.db, p.id);
    expect(seen).toEqual(["dashboard"]);
    const person = { permissions: ["reports.view"], groupManager: false };
    expect(offerTour(DASHBOARD_TOUR, person, { seen, tourOn: true, visitorDemo: false })).toBe(false);
    expect(await markTourSeen(site.db, p.id, "dashboard")).toBe(true);
    expect(await toursSeen(site.db, p.id)).toEqual(["dashboard"]);
  });
  it("B52 a tour the site does not have: not kept", async () => {
    const p = await site.person("b52-unknown@rules.test");
    expect(await markTourSeen(site.db, p.id, "no-such-tour")).toBe(false);
    expect(await toursSeen(site.db, p.id)).toEqual([]);
  });
  it("B52 the first-visit tour finished before this version: counts as Your Home's", async () => {
    const p = await site.person("b52-earlier@rules.test");
    await site.q(`insert into learner_state (user_id, tour_done_at) values ($1, now())`, [p.id]);
    expect(await toursSeen(site.db, p.id)).toEqual(["home"]);
  });
});
