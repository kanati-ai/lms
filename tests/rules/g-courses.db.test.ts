import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newItem } from "~/config/course-model";
import { scormPackages } from "~/db/schema";
import { changeState, deleteCourse, getCourse, listCourses, saveDraft } from "~/server/courses.server";
import { learnerCourse, versionDoc } from "~/server/learning.server";
import { bookSession, cancelSession, markAttendance } from "~/server/live-sessions.server";
import { heldBack } from "~/server/package-checks/packages.server";
import { binBank, binCourse, restoreFromBin } from "~/server/recycle-bin.server";
import { filterChoices } from "~/server/reports.server";
import { signOff } from "~/server/review-stage.server";
import { addReferences, removeComment, removeReference } from "~/server/review-tools.server";
import { addComment, decide, resolveComment, sendForReview } from "~/server/reviews.server";
import { ADMIN, ALL, bank, course, enrol, examItem, readyDoc } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite } from "./support/site";

/** Area G, building, reviewing and publishing courses: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("g_courses");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const mail = () => ({
  email: site.services.email,
  baseURL: site.services.baseURL,
  siteName: site.services.siteName,
});
const as = (id: string) => ({ id, kind: "person" as const });
const stateOf = async (courseId: string) =>
  (await site.q<{ state: string }>(`select state from courses where id = $1`, [courseId]))[0]?.state;

/** A draft course under a review rule, and reviewers who may review it. */
async function inReview(
  tag: string,
  o: { rule?: "review" | "signoff"; reviewers?: number; approver?: boolean } = {},
) {
  const c = await course(site, { title: `G ${tag}`, draft: true });
  await site.setting("courseReview", { rule: o.rule ?? "review" });
  const reviewers = [];
  for (let i = 0; i < (o.reviewers ?? 1); i++)
    reviewers.push(await site.person(`g-${tag}-r${i}@rules.test`, "reviewer"));
  const approver = o.approver ? await site.person(`g-${tag}-approver@rules.test`, "reviewer") : null;
  const sent = await sendForReview(
    site.db,
    ADMIN,
    [...ALL],
    [],
    c,
    { reviewerIds: reviewers.map((r) => r.id), dueDate: day(7), note: "", approverId: approver?.id },
    mail(),
  );
  if (!sent.ok) throw new Error(sent.message);
  return { c, reviewers, approver };
}

describe.skipIf(!hasDatabase)(
  "G15 sending for review needs able reviewers and a date not passed; the round keeps what was sent",
  () => {
    const send = async (c: string, reviewerIds: string[], dueDate: string) =>
      sendForReview(site.db, ADMIN, [...ALL], [], c, { reviewerIds, dueDate, note: "" }, mail());
    it("G15 no reviewer chosen, or no date: refused", async () => {
      const c = await course(site, { title: "G15 none", draft: true });
      const r = await site.person("g-g15-none@rules.test", "reviewer");
      expect((await send(c, [], day(7))).ok).toBe(false);
      expect((await send(c, [r.id], "")).ok).toBe(false);
    });
    it("G15 a date that has passed: refused", async () => {
      const c = await course(site, { title: "G15 passed", draft: true });
      const r = await site.person("g-g15-passed@rules.test", "reviewer");
      expect((await send(c, [r.id], day(-2))).ok).toBe(false);
    });
    it("G15 a reviewer whose user type cannot review: refused", async () => {
      const c = await course(site, { title: "G15 learner", draft: true });
      const learner = await site.person("g-g15-learner@rules.test");
      expect((await send(c, [learner.id], day(7))).ok).toBe(false);
    });
    it("G15 a sound request: round 1 starts, the course is locked, and the round holds the course and sources as sent", async () => {
      const { c } = await inReview("g15-sound");
      const [round] = await site.q<{
        number: number;
        content: { details: { title: string } };
        sources: unknown[];
      }>(`select number, content, sources from review_rounds where course_id = $1`, [c]);
      expect(round?.number).toBe(1);
      expect(round?.content.details.title).toBe("G g15-sound");
      expect(Array.isArray(round?.sources)).toBe(true);
      expect(await stateOf(c)).toBe("in_review");
      const row = await getCourse(site.db, c);
      const edited = readyDoc({ title: "Changed in review" });
      expect((await saveDraft(site.db, ADMIN, c, row?.draftRev ?? 1, edited)).ok).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G16 a round closes when every reviewer has decided; only the named approver signs off, once, after all approve",
  () => {
    it("G16 one of two reviewers has decided: the round stays open", async () => {
      const { c, reviewers } = await inReview("g16-half", { reviewers: 2 });
      await decide(site.db, as(reviewers[0]?.id as string), c, "approve", "");
      expect(await stateOf(c)).toBe("in_review");
    });
    it("G16 both approve: the round closes as approved", async () => {
      const { c, reviewers } = await inReview("g16-both", { reviewers: 2 });
      for (const r of reviewers) await decide(site.db, as(r.id), c, "approve", "");
      expect(await stateOf(c)).toBe("approved");
      const [round] = await site.q<{ outcome: string; closed_at: Date | null }>(
        `select outcome, closed_at from review_rounds where course_id = $1`,
        [c],
      );
      expect(round?.outcome).toBe("approved");
      expect(round?.closed_at).not.toBeNull();
    });
    it("G16 one asks for changes: the round closes and the course is a draft again", async () => {
      const { c, reviewers } = await inReview("g16-changes", { reviewers: 2 });
      await decide(site.db, as(reviewers[0]?.id as string), c, "approve", "");
      await decide(site.db, as(reviewers[1]?.id as string), c, "changes", "Fix page one.");
      expect(await stateOf(c)).toBe("draft");
    });
    it("G16 someone other than the named final approver signs off: refused", async () => {
      const { c, reviewers } = await inReview("g16-other", { rule: "signoff", approver: true });
      await decide(site.db, as(reviewers[0]?.id as string), c, "approve", "");
      expect((await signOff(site.db, as(reviewers[0]?.id as string), c, "sign", "")).ok).toBe(false);
    });
    it("G16 the approver signs off before every reviewer has approved, or a second time: refused", async () => {
      const { c, reviewers, approver } = await inReview("g16-early", {
        rule: "signoff",
        approver: true,
        reviewers: 2,
      });
      const a = as(approver?.id as string);
      await decide(site.db, as(reviewers[0]?.id as string), c, "approve", "");
      expect((await signOff(site.db, a, c, "sign", "")).ok).toBe(false);
      await decide(site.db, as(reviewers[1]?.id as string), c, "approve", "");
      expect((await signOff(site.db, a, c, "sign", "")).ok).toBe(true);
      expect((await signOff(site.db, a, c, "sign", "")).ok).toBe(false);
    });
    it("G16 the named approver signs off once every reviewer has approved: Publish opens", async () => {
      const { c, reviewers, approver } = await inReview("g16-open", { rule: "signoff", approver: true });
      await decide(site.db, as(reviewers[0]?.id as string), c, "approve", "");
      expect((await changeState(site.db, ADMIN, ALL, c, "publish")).ok).toBe(false);
      expect((await signOff(site.db, as(approver?.id as string), c, "sign", "")).ok).toBe(true);
      expect((await changeState(site.db, ADMIN, ALL, c, "publish")).ok).toBe(true);
      await site.setting("courseReview", { rule: "none" });
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G17 only a course never published can be deleted outright; a published one is archived",
  () => {
    it("G17 a course never published: deleted", async () => {
      const c = await course(site, { title: "G17 draft", draft: true });
      expect((await deleteCourse(site.db, ADMIN, c)).ok).toBe(true);
      expect(await site.q(`select 1 from courses where id = $1`, [c])).toHaveLength(0);
    });
    it("G17 a course that has been published: refused, as it is archived, never deleted", async () => {
      const c = await course(site, { title: "G17 published" });
      expect((await deleteCourse(site.db, ADMIN, c)).ok).toBe(false);
      expect(await site.q(`select 1 from courses where id = $1`, [c])).toHaveLength(1);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G18 a learner on a version sees that version, as published, whatever the draft now says",
  () => {
    async function onVersionOne(tag: string) {
      const p = await site.person(`g-${tag}@rules.test`);
      const c = await course(site, { title: `G ${tag}` });
      await enrol(site, c, p.email);
      const row = await getCourse(site.db, c);
      const changed = {
        ...(row?.doc as object),
        details: { ...row?.doc.details, title: `G ${tag} changed` },
      };
      const saved = await saveDraft(site.db, ADMIN, c, row?.draftRev ?? 1, changed);
      if (!saved.ok) throw new Error(JSON.stringify(saved));
      return { p, c };
    }
    it("G18 a learner on version 1, and the draft is then edited: they still have version 1's content", async () => {
      const { p, c } = await onVersionOne("g18-draft");
      expect((await learnerCourse(site.db, p.id, c))?.doc.details.title).toBe("G g18-draft");
      expect((await versionDoc(site.db, c, 1))?.details.title).toBe("G g18-draft");
    });
    it("G18 version 2 is published and the course says learners stay: they still have version 1", async () => {
      const { p, c } = await onVersionOne("g18-stay");
      expect((await changeState(site.db, ADMIN, ALL, c, "publish")).ok).toBe(true);
      const lc = await learnerCourse(site.db, p.id, c);
      expect(lc?.enrolment.courseVersion).toBe(1);
      expect(lc?.doc.details.title).toBe("G g18-stay");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G19 a place is booked only while open, dated, not started and not full; cancelled only before the start",
  () => {
    const starts = new Date(Date.now() + 3 * 86_400_000);
    const live = (o: Record<string, unknown> = {}) =>
      ({
        ...newItem("live", "Session"),
        startsAt: starts.toISOString().slice(0, 16),
        minutes: 60,
        capacity: 10,
        place: "Room 1",
        ...o,
      }) as never as { id: string };
    async function learnersOn(tag: string, items: unknown[], count = 1, rules: Record<string, unknown> = {}) {
      const c = await course(site, { title: `G ${tag}`, items: items as never, rules: rules as never });
      const people = [];
      for (let i = 0; i < count; i++) {
        const p = await site.person(`g-${tag}-${i}@rules.test`);
        await enrol(site, c, p.email);
        people.push(p);
      }
      return { c, people };
    }
    it("G19 a session not open to the learner yet, with no date, already started or full: each is refused", async () => {
      const first = {
        ...newItem("page", "First"),
        blocks: [{ id: crypto.randomUUID(), type: "text", text: "Read." }],
      };
      const locked = live();
      const a = await learnersOn("g19-locked", [first, locked], 1, { order: "sequence" });
      expect((await bookSession(site.db, a.people[0]?.id as string, a.c, locked.id)).ok).toBe(false);
      const undated = live();
      const b = await learnersOn("g19-undated", [undated]);
      // A published session cannot lack a date, so the date is taken out of the published version afterwards.
      await site.q(
        `update course_versions set content = jsonb_set(content, '{modules,0,items,0,startsAt}', '""') where course_id = $1`,
        [b.c],
      );
      expect((await bookSession(site.db, b.people[0]?.id as string, b.c, undated.id)).ok).toBe(false);
      const started = live();
      const s = await learnersOn("g19-started", [started]);
      expect(
        (
          await bookSession(
            site.db,
            s.people[0]?.id as string,
            s.c,
            started.id,
            new Date(starts.getTime() + 60_000),
          )
        ).ok,
      ).toBe(false);
      const full = live({ capacity: 1 });
      const f = await learnersOn("g19-full", [full], 2);
      await bookSession(site.db, f.people[0]?.id as string, f.c, full.id);
      expect((await bookSession(site.db, f.people[1]?.id as string, f.c, full.id)).ok).toBe(false);
    });
    it("G19 a session with a place left: booked", async () => {
      const item = live();
      const { c, people } = await learnersOn("g19-place", [item]);
      expect((await bookSession(site.db, people[0]?.id as string, c, item.id)).ok).toBe(true);
    });
    it("G19 two learners booking the last place at the same moment: one gets it", async () => {
      const item = live({ capacity: 1 });
      const { c, people } = await learnersOn("g19-race", [item], 2);
      const results = await Promise.all(people.map((p) => bookSession(site.db, p.id, c, item.id)));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(
        await site.q(
          `select 1 from live_bookings b join enrolments e on e.id = b.enrolment_id where e.course_id = $1`,
          [c],
        ),
      ).toHaveLength(1);
    });
    it("G19 cancelled before the start: the place is free again. After the start: refused", async () => {
      const item = live({ capacity: 1 });
      const { c, people } = await learnersOn("g19-cancel", [item], 2);
      const [one, two] = people as unknown as [{ id: string }, { id: string }];
      await bookSession(site.db, one.id, c, item.id);
      expect((await cancelSession(site.db, one.id, c, item.id)).ok).toBe(true);
      expect((await bookSession(site.db, two.id, c, item.id)).ok).toBe(true);
      expect((await cancelSession(site.db, two.id, c, item.id, new Date(starts.getTime() + 60_000))).ok).toBe(
        false,
      );
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G20 attendance is marked only once the session has started, and only for people with a place",
  () => {
    const starts = new Date(Date.now() + 3 * 86_400_000);
    const after = new Date(starts.getTime() + 3_600_000);
    async function booked(tag: string) {
      const item = {
        ...newItem("live", "Session"),
        startsAt: starts.toISOString().slice(0, 16),
        minutes: 60,
        capacity: 10,
        place: "Room 1",
      } as never as { id: string };
      const c = await course(site, { title: `G ${tag}`, items: [item] as never });
      const p = await site.person(`g-${tag}@rules.test`);
      const other = await site.person(`g-${tag}-other@rules.test`);
      await enrol(site, c, p.email, other.email);
      await bookSession(site.db, p.id, c, item.id);
      const admin = await site.person(`g-${tag}-admin@rules.test`, "admin");
      const enrolmentOf = async (userId: string) =>
        (
          await site.q<{ id: string }>(`select id from enrolments where course_id = $1 and user_id = $2`, [
            c,
            userId,
          ])
        )[0]?.id as string;
      return { c, item, p, other, admin: as(admin.id), enrolmentOf };
    }
    const opts = (now: Date) => ({ siteName: site.services.siteName, now });
    it("G20 attendance marked before the session starts: refused", async () => {
      const { c, item, p, admin, enrolmentOf } = await booked("g20-early");
      const r = await markAttendance(
        site.db,
        admin,
        c,
        item.id,
        { [await enrolmentOf(p.id)]: "yes" },
        opts(new Date()),
      );
      expect(r.ok).toBe(false);
    });
    it("G20 someone with no place on the session marked: refused", async () => {
      const { c, item, other, admin, enrolmentOf } = await booked("g20-noplace");
      const r = await markAttendance(
        site.db,
        admin,
        c,
        item.id,
        { [await enrolmentOf(other.id)]: "yes" },
        opts(after),
      );
      expect(r.ok).toBe(false);
    });
    it("G20 a booked learner marked Attended after the start: recorded, and the session is done for them", async () => {
      const { c, item, p, admin, enrolmentOf } = await booked("g20-done");
      const e = await enrolmentOf(p.id);
      expect((await markAttendance(site.db, admin, c, item.id, { [e]: "yes" }, opts(after))).ok).toBe(true);
      expect(
        await site.q(`select 1 from item_progress where enrolment_id = $1 and item_id = $2`, [e, item.id]),
      ).toHaveLength(1);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G21 a comment or a reference is removed only by the person who added it, while its round is open",
  () => {
    const comment = async (c: string, by: string, text = "Check this.", parentId?: string) => {
      const r = await addComment(site.db, as(by), ["courses.review"], c, {
        anchor: { kind: "details" },
        text,
        parentId,
        site: site.services.siteName,
      });
      if (!r.ok) throw new Error(r.message);
      return r.id;
    };
    it("G21 the person who wrote an open comment removes it: gone, with its replies", async () => {
      const { c, reviewers } = await inReview("g21-own");
      const by = reviewers[0]?.id as string;
      const id = await comment(c, by);
      await comment(c, by, "And a reply.", id);
      expect((await removeComment(site.db, site.services.storage, as(by), c, id)).ok).toBe(true);
      expect(await site.q(`select 1 from review_comments where course_id = $1`, [c])).toHaveLength(0);
    });
    it("G21 someone else removes it: refused", async () => {
      const { c, reviewers } = await inReview("g21-else", { reviewers: 2 });
      const id = await comment(c, reviewers[0]?.id as string);
      expect(
        (await removeComment(site.db, site.services.storage, as(reviewers[1]?.id as string), c, id)).ok,
      ).toBe(false);
    });
    it("G21 a resolved comment, or one from an earlier round: cannot be removed", async () => {
      const { c, reviewers } = await inReview("g21-kept");
      const by = reviewers[0]?.id as string;
      const resolved = await comment(c, by, "Resolved one.");
      await resolveComment(site.db, ADMIN, [...ALL], c, resolved);
      expect((await removeComment(site.db, site.services.storage, as(by), c, resolved)).ok).toBe(false);
      const earlier = await comment(c, by, "From round one.");
      await decide(site.db, as(by), c, "changes", "Fix it.");
      await sendForReview(
        site.db,
        ADMIN,
        [...ALL],
        [],
        c,
        { reviewerIds: [by], dueDate: day(7), note: "" },
        mail(),
      );
      expect((await removeComment(site.db, site.services.storage, as(by), c, earlier)).ok).toBe(false);
    });
    it("G21 a reference removed by the reviewer who added it, while the round is open: gone. By anyone else: refused", async () => {
      const { c, reviewers } = await inReview("g21-ref", { reviewers: 2 });
      const [mine, theirs] = reviewers as unknown as [{ id: string }, { id: string }];
      const added = await addReferences(site.db, site.services.storage, as(mine.id), c, [
        { kind: "link", name: "Guidance", url: "https://example.org/guidance" },
      ]);
      if (!added.ok) throw new Error(added.message);
      const [ref] = await site.q<{ id: string }>(`select id from review_attachments where course_id = $1`, [
        c,
      ]);
      expect(
        (await removeReference(site.db, site.services.storage, as(theirs.id), c, ref?.id as string)).ok,
      ).toBe(false);
      expect(
        (await removeReference(site.db, site.services.storage, as(mine.id), c, ref?.id as string)).ok,
      ).toBe(true);
      expect(await site.q(`select 1 from review_attachments where course_id = $1`, [c])).toHaveLength(0);
    });
  },
);

describe.skipIf(!hasDatabase)("G22 a question bank that a course still uses cannot be binned", () => {
  it("G22 a bank whose questions a course's exam uses: cannot be binned", async () => {
    const b = await bank(site, "G22 used", 3);
    await course(site, {
      title: "G22 exam",
      items: [
        { ...newItem("page", "First"), blocks: [{ id: crypto.randomUUID(), type: "text", text: "Read." }] },
        examItem(b.id, 2),
      ] as never,
    });
    expect((await binBank(site.db, ADMIN, b.id)).ok).toBe(false);
  });
  it("G22 a bank no course uses: binned", async () => {
    const b = await bank(site, "G22 unused", 2);
    expect((await binBank(site.db, ADMIN, b.id)).ok).toBe(true);
  });
});

describe.skipIf(!hasDatabase)(
  "G23 a course is held back while one of its packages fails its checks, where the site holds them back",
  () => {
    async function withPackage(o: { findings: number; accepted?: boolean }) {
      const [pkg] = await site.db
        .insert(scormPackages)
        .values({
          state: "ready",
          version: "1.2",
          title: "Package",
          launch: "index.html",
          fileName: "package.zip",
          info: {},
          files: [],
          fileCount: 0,
          totalBytes: 0,
          checks: {
            findings: Array.from({ length: o.findings }, () => ({ rule: "flash", text: "Flashes." })),
            passed: 5 - o.findings,
            total: 5,
            checkedAt: new Date().toISOString(),
          },
          ...(o.accepted
            ? { checksAccepted: { by: "x", name: "Admin", reason: "Agreed", at: new Date().toISOString() } }
            : {}),
        } as never)
        .returning({ id: scormPackages.id });
      return readyDoc({
        items: [{ ...newItem("scorm", "Package"), packageId: pkg?.id, packageName: "package.zip" }] as never,
      });
    }
    it("G23 holding back is on and a package failed its checks: the course is held, saying which package", async () => {
      await site.setting("courseKit", { blockOnFailure: true });
      const words = await heldBack(site.db, await withPackage({ findings: 2 }), site.services.siteName);
      expect(words).toMatch(/failed 2 checks/);
    });
    it("G23 an exception is recorded for that package: not held", async () => {
      await site.setting("courseKit", { blockOnFailure: true });
      expect(
        await heldBack(site.db, await withPackage({ findings: 2, accepted: true }), site.services.siteName),
      ).toBeNull();
    });
    it("G23 holding back is off: not held", async () => {
      await site.setting("courseKit", { blockOnFailure: false });
      expect(await heldBack(site.db, await withPackage({ findings: 2 }), site.services.siteName)).toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "G25 something in the bin is left out of every list and cannot be opened",
  () => {
    const listed = async (c: string) => ({
      builder: (await listCourses(site.db, { templates: false })).some((r) => r.id === c),
      reports: (await filterChoices(site.db)).courses.some((r) => r.id === c),
    });
    it("G25 a binned course: in no list of courses", async () => {
      const c = await course(site, { title: "G25 listed", draft: true });
      expect((await binCourse(site.db, ADMIN, c)).ok).toBe(true);
      expect(await listed(c)).toEqual({ builder: false, reports: false });
    });
    it("G25 opened by its address: not found", async () => {
      const c = await course(site, { title: "G25 opened", draft: true });
      await binCourse(site.db, ADMIN, c);
      expect(await getCourse(site.db, c)).toBeNull();
    });
    it("G25 taken out of the bin: back in the lists", async () => {
      const c = await course(site, { title: "G25 restored", draft: true });
      await binCourse(site.db, ADMIN, c);
      expect((await restoreFromBin(site.db, ADMIN, "course", c)).ok).toBe(true);
      expect(await listed(c)).toEqual({ builder: true, reports: true });
    });
  },
);
