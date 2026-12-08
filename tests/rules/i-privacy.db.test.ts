import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newItem } from "~/config/course-model";
import { examIntegrityFlags, siteSecrets, user } from "~/db/schema";
import { integrationConnections, integrationPeople } from "~/integrations/connections/schema";
import { erasePerson } from "~/integrations/connections/store.server";
import { ssoPeople } from "~/integrations/sso/schema";
import { erasePeople } from "~/integrations/sso/state.server";
import { queueEvent } from "~/integrations/webhooks/events.server";
import { setWebhooksHost } from "~/integrations/webhooks/host";
import { eraseFromMessages } from "~/integrations/webhooks/index.server";
import { webhookMessages } from "~/integrations/webhooks/schema";
import { saveKey } from "~/server/ai.server";
import { openPersonal, rememberPreviousSecret, sealPersonal } from "~/server/crypto.server";
import { startExam, submitExam } from "~/server/exams.server";
import { reviewFlag } from "~/server/integrity.server";
import { enrolPeople, learnerCourse } from "~/server/learning.server";
import { exportEverything } from "~/server/person.server";
import { reencryptAll } from "~/server/reencrypt.server";
import { TEST_SITE_SECRET } from "../site-secret";
import { ADMIN, bank, course, examItem, group } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite, SITE_SECRET, signIn } from "./support/site";

/** Area I, personal data, privacy and keeping records: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("i_privacy");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

describe.skipIf(!hasDatabase)(
  "I15 a person's export holds everything about them and nothing about anyone else",
  () => {
    /** A learner in a group, signed in, on a course, with an exam handed in and reviewed, enrolled by a named administrator. */
    async function learnerWithHistory(tag: string) {
      const admin = await site.person(`i-${tag}-admin@rules.test`, "admin");
      const other = await site.person(`i-${tag}-other@rules.test`);
      const p = await site.person(`i-${tag}@rules.test`);
      await site.q(`update "user" set name = $1 where id = $2`, [
        await sealPersonal(TEST_SITE_SECRET, "Adele Administrator"),
        admin.id,
      ]);
      await site.q(`update "user" set name = $1 where id = $2`, [
        await sealPersonal(TEST_SITE_SECRET, "Otto Othercandidate"),
        other.id,
      ]);
      const [named] = await site.db.select({ name: user.name }).from(user).where(eq(user.id, other.id));
      if (named?.name !== "Otto Othercandidate")
        throw new Error("The other candidate's name was not stored readably.");
      await group(site, `I15 ${tag} team`, { members: [p.id] });
      const b = await bank(site, `I15 ${tag} bank`, 3);
      const exam = examItem(b.id, 2) as { id: string };
      const c = await course(site, {
        title: `I15 ${tag} course`,
        items: [
          { ...newItem("page", "First"), blocks: [{ id: crypto.randomUUID(), type: "text", text: "Read." }] },
          exam,
        ] as never,
      });
      const enrolled = await enrolPeople(site.db, { id: admin.id, kind: "person" }, c, [p.email]);
      if (!enrolled.ok) throw new Error(enrolled.message);
      await adoptPrivacy();
      await signIn(site, p.email);
      const lc = await learnerCourse(site.db, p.id, c);
      const item = lc?.doc.modules.flatMap((m) => m.items).find((i) => i.id === exam.id);
      const s = await startExam(site.db, {
        courseId: c,
        courseVersion: lc?.enrolment.courseVersion as number,
        item: item as never,
        userId: p.id,
      });
      if (!s.ok) throw new Error(s.message);
      await submitExam(site.db, {
        attemptId: s.attempt.attemptId,
        userId: p.id,
        courseId: c,
        item: item as never,
      });
      await site.db.insert(examIntegrityFlags).values({
        attemptId: s.attempt.attemptId,
        courseId: c,
        itemId: exam.id,
        userId: p.id,
        reasons: [] as never,
      } as never);
      await reviewFlag(
        site.db,
        { id: admin.id, kind: "person" },
        s.attempt.attemptId,
        "no-action",
        "Compared with Otto Othercandidate's attempt.",
        SITE_SECRET,
      );
      return { p, c, attemptId: s.attempt.attemptId };
    }
    let privacyDone = false;
    async function adoptPrivacy() {
      if (privacyDone) return;
      const { adoptStandardPrivacy } = await import("~/server/policies.server");
      await adoptStandardPrivacy(site.db, ADMIN, site.services.siteName);
      privacyDone = true;
    }
    it("I15 a person's export: holds their groups, sign-ins, courses, attempts and emails", async () => {
      const { p, c, attemptId } = await learnerWithHistory("i15-holds");
      const out = (await exportEverything(site.db, p.id, SITE_SECRET)) as Record<string, unknown>;
      const text = JSON.stringify(out);
      expect(text).toContain("I15 i15-holds team");
      expect(text).toContain(c);
      expect(text).toContain(attemptId);
      expect(text).toContain(p.email);
      expect(Object.keys(out)).toEqual(expect.arrayContaining(["account", "examAttempts", "emails"]));
      expect(text).toMatch(/sign/i);
    });
    it("I15 the administrator who enrolled them, and other candidates named by a check: not named in it", async () => {
      const { p } = await learnerWithHistory("i15-others");
      const text = JSON.stringify(await exportEverything(site.db, p.id, SITE_SECRET));
      expect(text).not.toMatch(/Adele Administrator|i15-others-admin@/);
      expect(text).not.toMatch(/Otto Othercandidate|i15-others-other@/);
    });
    it("I15 it holds no secret, and no right answers", async () => {
      const { p } = await learnerWithHistory("i15-secret");
      const text = JSON.stringify(await exportEverything(site.db, p.id, SITE_SECRET));
      expect(text).not.toContain(SITE_SECRET);
      expect(text).not.toMatch(/"correct":true|correct_responses|correctResponsesPattern/);
    });
    it("I15 asked for someone who does not exist: nothing", async () => {
      expect(await exportEverything(site.db, "no-such-person", SITE_SECRET)).toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)(
  "I18 changing the site's secret writes every stored personal value again under the new one",
  () => {
    const NEW = "i18-new-secret-0123456789abcdefghijklmnopqrstuvwxyz0"; // gitleaks:allow
    const STRANGER = "i18-unknown-secret-0123456789abcdefghijklmnopqrstu"; // gitleaks:allow
    let own: OwnSite;
    beforeAll(async () => {
      if (!hasDatabase) return;
      own = await ownSite("i18_secret");
      await own.person("i-i18-a@rules.test");
      await own.person("i-i18-b@rules.test");
    }, 60_000);
    afterAll(async () => {
      rememberPreviousSecret(NEW, undefined);
      await own?.close();
    });
    const names = () =>
      own.q<{ id: string; name: string; email: string }>(`select id, name, email from "user"`);
    it("I18 after the secret is changed and everything written again: every stored value reads under the new secret alone", async () => {
      rememberPreviousSecret(NEW, TEST_SITE_SECRET);
      await reencryptAll(own.pool, NEW);
      rememberPreviousSecret(NEW, undefined);
      for (const row of await names()) {
        expect(typeof (await openPersonal(NEW, row.name))).toBe("string");
        expect(String(await openPersonal(NEW, row.email))).toMatch(/@rules\.test$/);
      }
    });
    it("I18 a value already under the new secret: left as it is", async () => {
      // Everything written under the new secret first, whatever ran before; then the change is made again.
      rememberPreviousSecret(NEW, TEST_SITE_SECRET);
      await reencryptAll(own.pool, NEW);
      const before = await names();
      const results = await reencryptAll(own.pool, NEW);
      rememberPreviousSecret(NEW, undefined);
      expect(await names()).toEqual(before);
      const people = results.find((r) => r.name === "People's names");
      expect(people?.rewritten).toBe(0);
      expect(people?.alreadyCurrent).toBeGreaterThan(0);
    });
    it("I18 a value that could not be read: reported, not lost silently", async () => {
      // A person of this test's own, so the unreadable name never reaches the other tests here.
      const p = await own.person(`i-i18-unreadable-${crypto.randomUUID().slice(0, 6)}@rules.test`);
      const unreadable = await sealPersonal(STRANGER, "Written under a secret nobody has");
      await own.q(`update "user" set name = $1 where id = $2`, [unreadable, p.id]);
      try {
        rememberPreviousSecret(NEW, TEST_SITE_SECRET);
        const results = await reencryptAll(own.pool, NEW);
        expect(results.find((r) => r.name === "People's names")?.unreadable).toBeGreaterThan(0);
        expect(
          (await own.q<{ name: string }>(`select name from "user" where id = $1`, [p.id]))[0]?.name,
        ).toBe(unreadable);
      } finally {
        rememberPreviousSecret(NEW, undefined);
        await own.q(`delete from "user" where id = $1`, [p.id]);
      }
    });
  },
);

describe.skipIf(!hasDatabase)(
  "I19 a saved key for another service is stored encrypted, and only its last four characters are shown",
  () => {
    const KEY = "sk-test-0123456789abcdefWXYZ"; // gitleaks:allow
    it("I19 a key saved: what is stored is not the key, and only its last four characters are kept to show", async () => {
      expect((await saveKey(site.db, SITE_SECRET, ADMIN, KEY)).ok).toBe(true);
      const [row] = await site.db.select().from(siteSecrets);
      expect(row?.value).not.toContain(KEY);
      expect(row?.value).not.toContain("0123456789abcdef");
      expect(row?.hint).toBe("WXYZ");
    });
    it("I19 a key that is too short, or has a space in it: refused", async () => {
      expect((await saveKey(site.db, SITE_SECRET, ADMIN, "sk-short")).ok).toBe(false);
      expect((await saveKey(site.db, SITE_SECRET, ADMIN, "sk-test 0123456789abcdef")).ok).toBe(false);
    });
    it("I19 the change history and the audit log: neither holds the key", async () => {
      await saveKey(site.db, SITE_SECRET, ADMIN, KEY);
      const history = JSON.stringify(await site.q(`select * from setting_changes`));
      const audit = JSON.stringify(await site.q(`select * from audit_events`));
      expect(history).not.toContain("0123456789abcdef");
      expect(audit).not.toContain("0123456789abcdef");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "I21 a deleted person is removed from what other systems are sent or hold about them",
  () => {
    const hook = {
      id: crypto.randomUUID(),
      name: "HR system",
      url: "https://hr.example.org/hooks",
      events: ["person.deleted", "course.completed"],
      on: true,
    };
    beforeAll(async () => {
      if (!hasDatabase) return;
      setWebhooksHost({ on: true });
      await site.setting("webhooks", { webhooks: [hook] });
    });
    afterAll(() => setWebhooksHost({ on: false }));
    async function personWithMessages(tag: string) {
      const p = await site.person(`i-${tag}@rules.test`);
      await queueEvent(
        site.db,
        "course.completed" as never,
        { person: { id: p.id, email: p.email } },
        { userId: p.id },
      );
      return p;
    }
    const messagesFor = (userId: string | null) =>
      site.db
        .select()
        .from(webhookMessages)
        .then((rows) => rows.filter((r) => userId === null || r.userId === userId));
    const erase = (userId: string) =>
      site.db.transaction(async (tx) => {
        await eraseFromMessages(tx, userId);
        await erasePerson(tx as never, userId);
        await erasePeople(tx as never, userId);
      });
    it("I21 a person is deleted with a webhook message about them still to send: it is not sent", async () => {
      const p = await personWithMessages("i21-waiting");
      const [msg] = await messagesFor(p.id);
      await erase(p.id);
      const [after] = (await site.db.select().from(webhookMessages)).filter((m) => m.id === msg?.id);
      expect(after?.status).toBe("cancelled");
    });
    it("I21 messages kept about them: their email address is gone from each", async () => {
      const p = await personWithMessages("i21-email");
      const [msg] = await messagesFor(p.id);
      await erase(p.id);
      const [after] = (await site.db.select().from(webhookMessages)).filter((m) => m.id === msg?.id);
      expect(after?.body).not.toContain(p.email);
      expect(after?.userId).toBeNull();
    });
    it("I21 their reference in another system's connection, and their single sign-on record: gone", async () => {
      const p = await site.person("i-i21-refs@rules.test");
      const [conn] = await site.db
        .insert(integrationConnections)
        .values({
          name: "HR",
          keyPrefix: `kp_${crypto.randomUUID().slice(0, 8)}`,
          keyHash: crypto.randomUUID(),
          permissions: [],
        } as never)
        .returning({ id: integrationConnections.id });
      await site.db
        .insert(integrationPeople)
        .values({ connectionId: conn?.id as string, userId: p.id, externalRef: "EMP-001" } as never);
      await site.db.insert(ssoPeople).values({ connectionId: crypto.randomUUID(), userId: p.id } as never);
      await erase(p.id);
      expect(await site.q(`select 1 from integration_people where user_id = $1`, [p.id])).toHaveLength(0);
      expect(await site.q(`select 1 from sso_people where user_id = $1`, [p.id])).toHaveLength(0);
    });
    it("I21 what other systems are then told: that they were deleted, by id only", async () => {
      const p = await personWithMessages("i21-told");
      await erase(p.id);
      const told = (await site.db.select().from(webhookMessages)).filter(
        (m) => m.event === "person.deleted" && m.body.includes(p.id),
      );
      expect(told).toHaveLength(1);
      const body = JSON.parse(told[0]?.body as string) as { data: { person: Record<string, unknown> } };
      expect(body.data.person).toEqual({ id: p.id });
    });
    it("I21 messages about other people: still sent", async () => {
      const other = await personWithMessages("i21-other");
      const p = await personWithMessages("i21-deleted");
      await erase(p.id);
      const [theirs] = await messagesFor(other.id);
      expect(theirs?.status).toBe("waiting");
      expect(theirs?.body).toContain(other.email);
    });
  },
);
