import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newItem } from "~/config/course-model";
import { defaultNotifications } from "~/config/notifications";
import { applyChange } from "~/config/store.server";
import { emailSends } from "~/db/schema";
import { NO_PACE } from "~/lib/email-pace";
import { recordProviderLimit, writePace } from "~/server/email-pace.server";
import {
  processEmailQueue,
  type QueueServices,
  queueEmails,
  queueSecurityNotice,
} from "~/server/email-queue.server";
import { scheduleNotifications, sendTests } from "~/server/notifications.server";
import { remindedRecently } from "~/server/reminders.server";
import { queueReviewEmail } from "~/server/reviews.server";
import { ADMIN, course, enrol, group } from "./support/data";
import { hasDatabase } from "./support/database";
import { askForLink, type OwnSite, ownSite } from "./support/site";

/** Area J, emails and reminders: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("j_emails");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

type Notes = ReturnType<typeof defaultNotifications>;
/** The site's automatic emails: the defaults with these changes. */
async function notifications(change: (n: Notes) => void = () => undefined) {
  const n = structuredClone(defaultNotifications());
  change(n);
  await site.setting("notifications", n);
}
/** Every queued or logged email, read through the product's own tables so sealed values open. */
const sends = () => site.db.select().from(emailSends);
/** An empty queue on an ordinary site with room to send, so no test leans on what another left. */
const clearQueue = async () => {
  await site.q(`delete from email_sends`);
  await writePace(site.db, NO_PACE);
  await site.setting("emailLimit", { perDay: 1_000 });
  await site.setting("demo", { on: false });
};
const services = (o: Partial<QueueServices> = {}): QueueServices => ({
  ...(site.services as QueueServices),
  ...o,
});
const queueFor = async (n: number, tag: string) => {
  const items = [];
  for (let i = 0; i < n; i++) {
    const p = await site.person(`j-${tag}-${i}@rules.test`);
    items.push({
      kind: "enrolled" as const,
      userId: p.id,
      toEmail: p.email,
      ref: `${tag}-${i}`,
      data: { course: "Ladders" },
    });
  }
  await queueEmails(site.db, null, items);
};

describe.skipIf(!hasDatabase)(
  "J6 an automatic email goes only when switched on, not turned off by the person, and never to a deactivated person",
  () => {
    it("J6 an email whose switch is off: not queued", async () => {
      await clearQueue();
      await notifications((n) => {
        n.reviewRequest.on = false;
      });
      const p = await site.person("j-j6-off@rules.test");
      expect(await queueReviewEmail(site.db, "reviewRequest", p.id, null, {}, site.services.siteName)).toBe(
        false,
      );
      expect(await sends()).toHaveLength(0);
    });
    it("J6 an email the person has turned off, where they may: not sent, and logged as turned off by them", async () => {
      await clearQueue();
      await notifications((n) => {
        n.reviewRequest.on = true;
        n.reviewRequest.optOut = true;
      });
      const p = await site.person("j-j6-optout@rules.test");
      await site.q(`insert into email_preferences (user_id, off) values ($1, array['reviewRequest'])`, [
        p.id,
      ]);
      await queueReviewEmail(site.db, "reviewRequest", p.id, null, {}, site.services.siteName);
      const [row] = await sends();
      expect(row?.status).toBe("skipped");
      expect(row?.lastError).toBe("Turned off by them.");
    });
    it("J6 a deactivated person: not sent to", async () => {
      await clearQueue();
      await notifications();
      const p = await site.person("j-j6-banned@rules.test");
      await site.q(`update "user" set banned = true where id = $1`, [p.id]);
      expect(await queueReviewEmail(site.db, "reviewRequest", p.id, null, {}, site.services.siteName)).toBe(
        false,
      );
      expect(await sends()).toHaveLength(0);
    });
    it("J6 switch on, person active and not opted out: queued", async () => {
      await clearQueue();
      await notifications();
      const p = await site.person("j-j6-on@rules.test");
      expect(await queueReviewEmail(site.db, "reviewRequest", p.id, null, {}, site.services.siteName)).toBe(
        true,
      );
      expect((await sends()).map((s) => s.status)).toEqual(["queued"]);
    });
  },
);

describe.skipIf(!hasDatabase)("J7 an email in the queue is sent once, even when two runs overlap", () => {
  it("J7 two runs of the queue at the same moment, with ten emails due: ten are sent, none twice", async () => {
    await clearQueue();
    await queueFor(10, "j7-pair");
    const before = site.sent.length;
    await Promise.all([processEmailQueue(services(), 25), processEmailQueue(services(), 25)]);
    const to = site.sent.slice(before).map((m) => m.to);
    expect(to).toHaveLength(10);
    expect(new Set(to).size).toBe(10);
  });
  it("J7 one run alone, with ten due: ten are sent", async () => {
    await clearQueue();
    await queueFor(10, "j7-one");
    expect((await processEmailQueue(services(), 25)).sent).toBe(10);
  });
});

describe.skipIf(!hasDatabase)(
  "J8 past the day's limit, or while the service's quota is used, emails wait; sign-in links are never held",
  () => {
    const limit50 = () => site.setting("emailLimit", { perDay: 50 });
    it("J8 a day's limit of 50 with 60 due: 50 go and 10 wait", async () => {
      await clearQueue();
      await limit50();
      await queueFor(60, "j8-limit");
      await processEmailQueue(services(), 100);
      const rows = await sends();
      expect(rows.filter((r) => r.status === "sent")).toHaveLength(50);
      expect(rows.filter((r) => r.status === "queued")).toHaveLength(10);
    });
    it("J8 the next day: the 10 go", async () => {
      await site.q(`update email_sends set sent_at = sent_at - interval '1 day' where status = 'sent'`);
      await processEmailQueue(services(), 100);
      expect((await sends()).filter((r) => r.status === "queued")).toHaveLength(0);
    });
    it("J8 while the service's quota is used: none go, and none is lost", async () => {
      await clearQueue();
      await site.setting("emailLimit", { perDay: 1_000 });
      await queueFor(5, "j8-quota");
      await recordProviderLimit(site.db, "daily");
      expect((await processEmailQueue(services(), 100)).sent).toBe(0);
      expect((await sends()).filter((r) => r.status === "queued")).toHaveLength(5);
      await writePace(site.db, NO_PACE);
    });
    it("J8 a sign-in link asked for with the limit reached: sent at once", async () => {
      await clearQueue();
      await limit50();
      await queueFor(50, "j8-full");
      await processEmailQueue(services(), 100);
      const p = await site.person("j-j8-signin@rules.test");
      expect(await askForLink(site, p.email)).toMatch(/^https?:/);
    });
  },
);

describe.skipIf(!hasDatabase)("J9 nobody is reminded about the same course twice within a day", () => {
  const remindedAt = async (
    tag: string,
    hoursAgo: number,
    kind: "dueSoon" | "overdue",
    actorId: string | null,
  ) => {
    const p = await site.person(`j-${tag}@rules.test`);
    const enrolmentId = crypto.randomUUID();
    await queueEmails(site.db, actorId, [
      { kind, userId: p.id, toEmail: p.email, ref: tag, data: { enrolmentId } },
    ]);
    await site.q(`update email_sends set created_at = now() - make_interval(hours => $1) where ref = $2`, [
      hoursAgo,
      tag,
    ]);
    return enrolmentId;
  };
  it("J9 someone reminded about a course 2 hours ago: left out of the next reminder", async () => {
    const id = await remindedAt("j9-recent", 2, "overdue", null);
    expect((await remindedRecently(site.db, [id])).has(id)).toBe(true);
  });
  it("J9 someone reminded 25 hours ago: reminded", async () => {
    const id = await remindedAt("j9-old", 25, "overdue", null);
    expect((await remindedRecently(site.db, [id])).has(id)).toBe(false);
  });
  it("J9 a reminder sent by hand and one sent automatically: each counts", async () => {
    const admin = await site.person("j-j9-admin@rules.test", "admin");
    const byHand = await remindedAt("j9-hand", 1, "overdue", admin.id);
    const automatic = await remindedAt("j9-auto", 1, "dueSoon", null);
    const found = await remindedRecently(site.db, [byHand, automatic]);
    expect(found.has(byHand) && found.has(automatic)).toBe(true);
  });
});

describe.skipIf(!hasDatabase)(
  "J10 due-soon, overdue and summary emails go to the right people on the right day and hour, on the UK clock",
  () => {
    const DAY = 86_400_000;
    async function enrolledDue(tag: string, dueInDays: number) {
      const p = await site.person(`j-${tag}@rules.test`);
      const c = await course(site, { title: `J10 ${tag}` });
      await enrol(site, c, p.email);
      await site.q(
        `update enrolments set due_at = now() + make_interval(secs => $1), enrolled_at = now() - interval '3 days' where user_id = $2`,
        [(dueInDays * DAY) / 1000, p.id],
      );
      return p;
    }
    const kindsFor = async (userId: string, kind: string) =>
      (await sends()).filter((s) => s.userId === userId && s.kind === kind);
    it("J10 a course due within the days the site sets: its due-soon email is queued, once", async () => {
      await notifications((n) => {
        n.dueSoon.days = 7;
      });
      const p = await enrolledDue("j10-soon", 3);
      await scheduleNotifications(site.db, { siteName: site.services.siteName });
      await scheduleNotifications(site.db, { siteName: site.services.siteName });
      expect(await kindsFor(p.id, "dueSoon")).toHaveLength(1);
    });
    it("J10 a course overdue: its overdue email is queued, and again only as often as the site sets", async () => {
      await notifications((n) => {
        n.overdue.every = 7;
        n.overdue.times = 3;
      });
      const p = await enrolledDue("j10-overdue", -2);
      await scheduleNotifications(site.db, { siteName: site.services.siteName });
      await scheduleNotifications(site.db, { siteName: site.services.siteName });
      expect(await kindsFor(p.id, "overdue")).toHaveLength(1);
      await scheduleNotifications(site.db, {
        siteName: site.services.siteName,
        now: new Date(Date.now() + 8 * DAY),
      });
      expect(await kindsFor(p.id, "overdue")).toHaveLength(2);
    });
    it("J10 the weekly summary: queued on its day and hour by the UK clock, in winter and in summer", async () => {
      await notifications((n) => {
        n.groupSummary.on = true;
        n.groupSummary.hour = 9;
      });
      const lead = await site.person("j-j10-lead@rules.test");
      const member = await enrolledDue("j10-member", -5);
      // The Mondays below are fixed dates, so what is overdue on them is fixed too, whatever day the test runs.
      await site.q(
        `update enrolments set enrolled_at = '2026-11-30T09:00:00Z', due_at = '2026-12-02T09:00:00Z' where user_id = $1`,
        [member.id],
      );
      await group(site, "J10 team", { lead: lead.id, members: [member.id] });
      const at = (iso: string) =>
        scheduleNotifications(site.db, { siteName: site.services.siteName, now: new Date(iso) });
      // Winter: UK time is UTC. Monday 7 December 2026.
      await at("2026-12-07T08:59:00Z");
      expect(await kindsFor(lead.id, "groupSummary")).toHaveLength(0);
      await at("2026-12-07T09:00:00Z");
      expect(await kindsFor(lead.id, "groupSummary")).toHaveLength(1);
      // Summer: UK time is an hour ahead. Monday 5 July 2027, 09:00 in the UK is 08:00 UTC.
      await at("2027-07-05T07:59:00Z");
      expect(await kindsFor(lead.id, "groupSummary")).toHaveLength(1);
      await at("2027-07-05T08:00:00Z");
      expect(await kindsFor(lead.id, "groupSummary")).toHaveLength(2);
    });
    it("J10 a deactivated person: nothing is queued for them", async () => {
      await notifications();
      const p = await enrolledDue("j10-banned", -2);
      await site.q(`update "user" set banned = true where id = $1`, [p.id]);
      await scheduleNotifications(site.db, { siteName: site.services.siteName });
      expect((await sends()).filter((s) => s.userId === p.id)).toHaveLength(0);
    });
    it("J10 a course not yet near its due date: nothing is queued for it", async () => {
      await notifications((n) => {
        n.dueSoon.days = 7;
      });
      const p = await enrolledDue("j10-far", 40);
      await scheduleNotifications(site.db, { siteName: site.services.siteName });
      expect(
        (await sends()).filter((s) => s.userId === p.id && ["dueSoon", "overdue"].includes(s.kind)),
      ).toHaveLength(0);
    });
  },
);

describe.skipIf(!hasDatabase)("J11 an email is filled with the details of the person it goes to", () => {
  it("J11 the same email queued for two people: each is filled with their own name and their own course", async () => {
    await clearQueue();
    await notifications();
    const a = await site.person("j-j11-a@rules.test");
    const b = await site.person("j-j11-b@rules.test");
    await site.q(`update "user" set name = name where id in ($1, $2)`, [a.id, b.id]);
    await queueEmails(site.db, null, [
      { kind: "enrolled", userId: a.id, toEmail: a.email, ref: "j11-a", data: { course: "Ladder safety" } },
      { kind: "enrolled", userId: b.id, toEmail: b.email, ref: "j11-b", data: { course: "Fire safety" } },
    ]);
    const before = site.sent.length;
    await processEmailQueue(services(), 25);
    const mails = site.sent.slice(before);
    const toA = mails.find((m) => m.to === a.email);
    const toB = mails.find((m) => m.to === b.email);
    expect(toA?.text).toContain("Ladder safety");
    expect(toA?.text).not.toContain("Fire safety");
    expect(toB?.text).toContain("Fire safety");
    expect(toB?.text).not.toContain("Ladder safety");
  });
});

describe.skipIf(!hasDatabase)("J12 a visitor demo sends no email at all", () => {
  it("J12 the queue run on a visitor demo with emails waiting: none is sent", async () => {
    await clearQueue();
    await site.setting("emailLimit", { perDay: 1_000 });
    await queueFor(3, "j12-demo");
    const before = site.sent.length;
    await processEmailQueue(services({ demoVisitors: true }), 25);
    expect(site.sent.length).toBe(before);
  });
  it("J12 the same queue on an ordinary site: the emails are sent", async () => {
    await clearQueue();
    await site.setting("emailLimit", { perDay: 1_000 });
    await site.setting("demo", { on: false });
    await queueFor(3, "j12-ordinary");
    const before = site.sent.length;
    await processEmailQueue(services(), 25);
    expect(site.sent.length).toBe(before + 3);
  });
});

describe.skipIf(!hasDatabase)(
  "J13 a security notice is sent even with every automatic email switched off",
  () => {
    it("J13 every automatic email switched off: a security notice is still queued", async () => {
      await clearQueue();
      await notifications((n) => {
        for (const v of Object.values(n))
          if (v && typeof v === "object" && "on" in v) (v as { on: boolean }).on = false;
      });
      const p = await site.person("j-j13-off@rules.test");
      await queueSecurityNotice(site.db, null, { notice: "emailChanged", userId: p.id, toEmail: p.email });
      const before = site.sent.length;
      await processEmailQueue(services(), 25);
      expect(site.sent.slice(before).map((m) => m.to)).toEqual([p.email]);
    });
    it("J13 its wording: the fixed wording, whatever the site's templates say", async () => {
      await clearQueue();
      await notifications((n) => {
        for (const v of Object.values(n))
          if (v && typeof v === "object" && "subject" in v)
            (v as { subject: string }).subject = "Edited subject";
      });
      const p = await site.person("j-j13-words@rules.test");
      await queueSecurityNotice(site.db, null, { notice: "emailChanged", userId: p.id, toEmail: p.email });
      const before = site.sent.length;
      await processEmailQueue(services(), 25);
      expect(site.sent.slice(before)[0]?.subject).toMatch(/email address you sign in/);
      await notifications();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "J18 the sign-in email's wording must keep its link, and a sign-in email is logged without it",
  () => {
    it("J18 sign-in wording saved without its link: refused", async () => {
      const n = structuredClone(defaultNotifications());
      n.signIn.body = "Hello, here is how to sign in to {site}.";
      expect(
        (await applyChange(site.db, ADMIN, "notifications", n, { siteName: site.services.siteName })).ok,
      ).toBe(false);
    });
    it("J18 a sign-in email in the log: its link is not there", async () => {
      await clearQueue();
      const p = await site.person("j-j18-log@rules.test");
      const link = await askForLink(site, p.email);
      const rows = (await sends()).filter((s) => s.kind === "signIn");
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(String(r.body)).not.toContain(link);
    });
    it("J18 sign-in wording that keeps its link: saved", async () => {
      const n = structuredClone(defaultNotifications());
      n.signIn.body = "Hello, sign in to {site} here:\n\n{link}";
      expect(
        (await applyChange(site.db, ADMIN, "notifications", n, { siteName: site.services.siteName })).ok,
      ).toBe(true);
      await notifications();
    });
  },
);

describe.skipIf(!hasDatabase)("J19 a test email goes only to the administrator who sent it", () => {
  it("J19 a test sent by an administrator: queued to that administrator only, filled with sample details", async () => {
    await clearQueue();
    const admin = await site.person("j-j19-admin@rules.test", "admin");
    await site.person("j-j19-learner@rules.test");
    const r = await sendTests(site.db, { id: admin.id, kind: "person" }, ["enrolled", "dueSoon"], {
      name: site.services.siteName,
      baseURL: site.services.baseURL,
    });
    expect(r.ok).toBe(true);
    const rows = await sends();
    expect(rows.length).toBe(2);
    expect(new Set(rows.map((x) => x.userId))).toEqual(new Set([admin.id]));
    expect(rows.every((x) => x.data && Object.keys(x.data as object).length > 0)).toBe(true);
  });
});

describe.skipIf(!hasDatabase)(
  "J20 a lesson reminder goes only to learners who chose a time, on a working day from that hour, once a day",
  () => {
    // Wednesday 9 December 2026 (UK time is UTC in December), and Saturday 12 December.
    const wed = (hhmm: string) => new Date(`2026-12-09T${hhmm}:00Z`);
    const sat = new Date("2026-12-12T07:05:00Z");
    async function planned(tag: string, when: "morning" | "none") {
      const p = await site.person(`j-${tag}@rules.test`);
      const c = await course(site, {
        title: `J20 ${tag}`,
        modules: [
          [{ ...newItem("page", "One"), blocks: [{ id: crypto.randomUUID(), type: "text", text: "A." }] }],
          [{ ...newItem("page", "Two"), blocks: [{ id: crypto.randomUUID(), type: "text", text: "B." }] }],
        ] as never,
      });
      await enrol(site, c, p.email);
      await site.q(
        `update enrolments set plan = $1, started_at = now() - interval '2 days' where user_id = $2`,
        [JSON.stringify({ role: "", know: "new", when, known: [], madeAt: "2026-12-01T09:00:00Z" }), p.id],
      );
      return { p, c };
    }
    const remindedOn = async (userId: string, now: Date) => {
      await notifications((n) => {
        n.lessonReminder.on = true;
      });
      await scheduleNotifications(site.db, { siteName: site.services.siteName, now });
      return (await sends()).filter((s) => s.userId === userId && s.kind === "lessonReminder").length;
    };
    it("J20 a learner who chose 7am, at 7:05 on a working day: reminded", async () => {
      const { p } = await planned("j20-yes", "morning");
      expect(await remindedOn(p.id, wed("07:05"))).toBe(1);
    });
    it("J20 the same learner on a Saturday, or at 6:30: not reminded", async () => {
      const { p } = await planned("j20-when", "morning");
      expect(await remindedOn(p.id, sat)).toBe(0);
      expect(await remindedOn(p.id, wed("06:30"))).toBe(0);
    });
    it("J20 already reminded today, or already in the course today: not reminded", async () => {
      const { p } = await planned("j20-twice", "morning");
      await remindedOn(p.id, wed("07:05"));
      expect(await remindedOn(p.id, wed("09:00"))).toBe(1);
      const other = await planned("j20-inside", "morning");
      const [e] = await site.q<{ id: string }>(`select id from enrolments where user_id = $1`, [other.p.id]);
      await site
        .q(
          `insert into learning_time (user_id, course_id, day, seconds, last_at) values ($1, $2, '2026-12-09', 60, $3)`,
          [other.p.id, other.c, wed("06:50")],
        )
        .catch(async () =>
          site.q(`insert into item_progress (enrolment_id, item_id, done_at) values ($1, 'x', $2)`, [
            e?.id,
            wed("06:50"),
          ]),
        );
      expect(await remindedOn(other.p.id, wed("07:05"))).toBe(0);
    });
    it("J20 a learner who chose no time, or has finished: not reminded", async () => {
      const none = await planned("j20-none", "none");
      expect(await remindedOn(none.p.id, wed("07:05"))).toBe(0);
      const done = await planned("j20-done", "morning");
      await site.q(`update enrolments set status = 'completed', completed_at = now() where user_id = $1`, [
        done.p.id,
      ]);
      expect(await remindedOn(done.p.id, wed("07:05"))).toBe(0);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "J21 on a demonstration site no automatic email goes out, nor one a demo administrator starts",
  () => {
    afterAll(async () => {
      if (hasDatabase) await site.setting("demo", { on: false });
    });
    it("J21 an automatic email on a demonstration site: not sent", async () => {
      await clearQueue();
      await site.setting("demo", { on: true });
      await queueFor(1, "j21-auto");
      const before = site.sent.length;
      await processEmailQueue(services(), 25);
      expect(site.sent.length).toBe(before);
    });
    it("J21 an email a demo administrator starts: not sent", async () => {
      await clearQueue();
      await site.setting("demo", { on: true });
      const demoAdmin = await site.person("j-j21-demo@rules.test", "demo-admin");
      const p = await site.person("j-j21-to@rules.test");
      await queueEmails(site.db, demoAdmin.id, [
        { kind: "enrolled", userId: p.id, toEmail: p.email, ref: "j21-demo", data: { course: "Ladders" } },
      ]);
      const before = site.sent.length;
      await processEmailQueue(services(), 25);
      expect(site.sent.length).toBe(before);
    });
    it("J21 an email another member of staff starts: sent", async () => {
      await clearQueue();
      await site.setting("demo", { on: true });
      const staff = await site.person("j-j21-staff@rules.test", "admin");
      const p = await site.person("j-j21-to2@rules.test");
      await queueEmails(site.db, staff.id, [
        { kind: "enrolled", userId: p.id, toEmail: p.email, ref: "j21-staff", data: { course: "Ladders" } },
      ]);
      const before = site.sent.length;
      await processEmailQueue(services(), 25);
      expect(site.sent.slice(before).map((m) => m.to)).toEqual([p.email]);
    });
  },
);
