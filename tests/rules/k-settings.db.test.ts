import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sectionHash } from "~/config/claude-settings";
import { defaultSecurityAlerts } from "~/config/security-alerts";
import { applyChange, loadSettings, undoChange } from "~/config/store.server";
import { settingChanges } from "~/db/schema";
import { resetDemoSite } from "~/server/demo/reset.server";
import { alertRecipients, countTowardsAlert } from "~/server/security-alerts.server";
import { dateSigningKeys } from "~/server/signing-keys.server";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite } from "./support/site";

/** Area K, settings, safety of the site and its history: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("k_settings");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

const siteName = () => site.services.siteName;
const current = async () => (await loadSettings(site.db, siteName())).site;

describe.skipIf(!hasDatabase)(
  "K13 every change to settings goes by one route, is recorded with who made it, and can be undone",
  () => {
    it("K13 a change saved: in the history with who made it and the values before and after, and in the audit log", async () => {
      const admin = await site.person("k-k13-admin@rules.test", "admin");
      const before = await current();
      const r = await applyChange(
        site.db,
        { id: admin.id, kind: "person" },
        "site",
        { ...before, name: "K13 Academy" },
        { siteName: siteName() },
      );
      if (!r.ok || !r.changeId) throw new Error(JSON.stringify(r));
      const [change] = await site.db.select().from(settingChanges).where(eq(settingChanges.id, r.changeId));
      expect(change).toMatchObject({
        actorId: admin.id,
        before: { name: before.name },
        after: { name: "K13 Academy" },
      });
      expect(await site.q(`select 1 from audit_events where actor_id = $1`, [admin.id])).not.toHaveLength(0);
    });
    it("K13 that change undone: the earlier values are back, as a new entry", async () => {
      const before = await current();
      const r = await applyChange(
        site.db,
        { id: null, kind: "system" },
        "site",
        { ...before, name: "K13 Undo" },
        { siteName: siteName() },
      );
      if (!r.ok || !r.changeId) throw new Error(JSON.stringify(r));
      expect((await undoChange(site.db, { id: null, kind: "system" }, r.changeId, siteName())).ok).toBe(true);
      expect((await current()).name).toBe(before.name);
      expect(await site.q(`select 1 from setting_changes where undo_of = $1`, [r.changeId])).toHaveLength(1);
    });
    it("K13 a change that does not fit the model: refused, and nothing is saved", async () => {
      const before = await current();
      const count = (await site.q(`select 1 from setting_changes`)).length;
      const r = await applyChange(
        site.db,
        { id: null, kind: "system" },
        "site",
        { ...before, name: "" },
        { siteName: siteName() },
      );
      expect(r.ok).toBe(false);
      expect((await site.q(`select 1 from setting_changes`)).length).toBe(count);
      expect((await current()).name).toBe(before.name);
    });
    it("K13 a stored value that no longer fits: read as the default", async () => {
      await site.q(
        `insert into settings (key, value) values ('securityAlerts', $1) on conflict (key) do update set value = excluded.value`,
        [JSON.stringify({ people: "not a list", signInRefusals: "lots" })],
      );
      expect((await loadSettings(site.db, siteName())).securityAlerts).toEqual(defaultSecurityAlerts());
      await site.q(`delete from settings where key = 'securityAlerts'`);
    });
    it("K13 a change prepared before someone else's change to the same section: refused as out of date", async () => {
      const prepared = await current();
      const stamp = await sectionHash(prepared);
      await applyChange(
        site.db,
        { id: null, kind: "system" },
        "site",
        { ...prepared, name: "Someone else's change" },
        { siteName: siteName() },
      );
      const r = await applyChange(
        site.db,
        { id: null, kind: "system" },
        "site",
        { ...prepared, name: "Mine" },
        {
          siteName: siteName(),
          unchangedSince: stamp,
        },
      );
      expect(r).toMatchObject({ ok: false, stale: true });
    });
    it("K13 an undo of a change that has been changed again since: refused", async () => {
      const before = await current();
      const first = await applyChange(
        site.db,
        { id: null, kind: "system" },
        "site",
        { ...before, name: "First" },
        { siteName: siteName() },
      );
      if (!first.ok || !first.changeId) throw new Error(JSON.stringify(first));
      await applyChange(
        site.db,
        { id: null, kind: "system" },
        "site",
        { ...before, name: "Second" },
        { siteName: siteName() },
      );
      expect((await undoChange(site.db, { id: null, kind: "system" }, first.changeId, siteName())).ok).toBe(
        false,
      );
      expect((await current()).name).toBe("Second");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "K14 a security alert is raised once when its count reaches the number set, in an hour, to the people named",
  () => {
    const alerts = async () =>
      site.q<{ id: string }>(`select id from audit_events where action = 'security.alert'`);
    const reset = async (threshold: number, people: string[] = []) => {
      await site.q(`delete from request_limits where key like 'security-alert:%'`);
      await site.q(`delete from audit_events where action = 'security.alert'`);
      await site.setting("securityAlerts", { ...defaultSecurityAlerts(), signInRefusals: threshold, people });
    };
    it("K14 a threshold of 20: the 19th event raises nothing; the 20th raises the alert; the 21st raises nothing more", async () => {
      await reset(20);
      for (let i = 0; i < 19; i++) await countTowardsAlert(site.db, "signInRefusals", siteName());
      expect(await alerts()).toHaveLength(0);
      await countTowardsAlert(site.db, "signInRefusals", siteName());
      expect(await alerts()).toHaveLength(1);
      await countTowardsAlert(site.db, "signInRefusals", siteName());
      expect(await alerts()).toHaveLength(1);
    });
    it("K14 an hour later: the count starts again", async () => {
      await reset(20);
      for (let i = 0; i < 25; i++) await countTowardsAlert(site.db, "signInRefusals", siteName());
      await site.q(
        `update request_limits set window_start = now() - interval '61 minutes' where key = 'security-alert:signInRefusals'`,
      );
      expect(await countTowardsAlert(site.db, "signInRefusals", siteName())).toBe(1);
    });
    it("K14 a threshold of nought: never raised", async () => {
      await reset(0);
      for (let i = 0; i < 30; i++)
        expect(await countTowardsAlert(site.db, "signInRefusals", siteName())).toBeNull();
      expect(await alerts()).toHaveLength(0);
    });
    it("K14 people named who can see the audit log: they are told. Nobody named who still can: every administrator is told", async () => {
      const reporter = await site.person("k-k14-learner@rules.test");
      const auditor = await site.person("k-k14-admin@rules.test", "admin");
      await reset(20, [auditor.id]);
      expect(
        (await alertRecipients(site.db, await loadSettings(site.db, siteName()))).map((r) => r.id),
      ).toEqual([auditor.id]);
      await reset(20, [reporter.id]);
      const everyone = (await alertRecipients(site.db, await loadSettings(site.db, siteName()))).map(
        (r) => r.id,
      );
      const admins = (
        await site.q<{ id: string }>(
          `select id from "user" where role = 'admin' and coalesce(banned, false) = false`,
        )
      ).map((r) => r.id);
      expect(new Set(everyone)).toEqual(new Set(admins));
      expect(everyone).not.toContain(reporter.id);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "K19 the key that signs Claude connections is given an end date, so none is used for ever",
  () => {
    const key = (id: string, expires: string | null) =>
      site.q(
        `insert into jwks (id, public_key, private_key, created_at, expires_at) values ($1, 'pub', 'priv', now(), $2)`,
        [id, expires],
      );
    it("K19 a signing key with no end date: given one", async () => {
      await key("k19-undated", null);
      await dateSigningKeys(site.db);
      const [row] = await site.q<{ expires_at: Date | null }>(
        `select expires_at from jwks where id = 'k19-undated'`,
      );
      expect(row?.expires_at).not.toBeNull();
    });
    it("K19 a key that already has one: left alone", async () => {
      await key("k19-dated", "2027-01-01T00:00:00Z");
      await dateSigningKeys(site.db);
      const [row] = await site.q<{ expires_at: Date }>(`select expires_at from jwks where id = 'k19-dated'`);
      expect(new Date(row?.expires_at as Date).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "K20 each nightly reset of a demonstration site puts the example set back and leaves staff and settings alone",
  () => {
    let demo: OwnSite;
    beforeAll(async () => {
      if (!hasDatabase) return;
      demo = await ownSite("k20_demo");
      await demo.setting("demo", { on: true });
    }, 60_000);
    afterAll(async () => {
      await demo?.close();
    });
    const picture = async () => ({
      courses: (
        await demo.q<{ title: string }>(`select title from courses where is_template = false order by title`)
      ).map((r) => r.title),
      groups: (await demo.q<{ name: string }>(`select name from groups order by name`)).map((r) => r.name),
      learners: (
        await demo.q<{ n: number }>(
          `select count(*)::int as n from "user" where coalesce(role, 'learner') = 'learner'`,
        )
      )[0]?.n,
    });
    it("K20 after the nightly reset: the example courses, groups and learners are as they began", async () => {
      await resetDemoSite(demo.db, demo.pool as never, demo.services.siteName);
      const began = await picture();
      expect(began.courses.length).toBeGreaterThan(0);
      await demo.q(`update groups set name = 'Renamed by a visitor' where name = $1`, [began.groups[0]]);
      await demo.person("k-k20-visitor@rules.test");
      await resetDemoSite(demo.db, demo.pool as never, demo.services.siteName);
      expect(await picture()).toEqual(began);
    }, 120_000);
    it("K20 staff accounts and settings: as they were before it", async () => {
      const staff = await demo.person("k-k20-staff@rules.test", "admin");
      await demo.setting("emailLimit", { perDay: 321 });
      await resetDemoSite(demo.db, demo.pool as never, demo.services.siteName);
      expect(await demo.q(`select 1 from "user" where id = $1 and role = 'admin'`, [staff.id])).toHaveLength(
        1,
      );
      expect((await loadSettings(demo.db, demo.services.siteName)).emailLimit.perDay).toBe(321);
    }, 120_000);
    it("K20 an ordinary site: nothing is reset", async () => {
      const before = await site.q(`select id from courses`);
      expect(await resetDemoSite(site.db, site.pool as never, siteName())).toBeNull();
      expect(await site.q(`select id from courses`)).toEqual(before);
    });
    it("K20 the reset: recorded in the audit log", async () => {
      await resetDemoSite(demo.db, demo.pool as never, demo.services.siteName);
      expect(await demo.q(`select 1 from audit_events where action = 'demo.reset'`)).not.toHaveLength(0);
    }, 120_000);
  },
);
