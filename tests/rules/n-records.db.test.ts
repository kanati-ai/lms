import { and } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { xapiStatements } from "~/db/schema";
import { createConnection, dateConnectionSecrets } from "~/server/xapi/admin.server";
import { fetchToken, sessionCheck } from "~/server/xapi/launch.server";
import { CMI5, VERBS } from "~/server/xapi/statements";
import {
  authenticate,
  basicToken,
  countableFor,
  findStatements,
  LIMITS,
  launchBudget,
  type Requester,
  sha256,
  storeStatements,
} from "~/server/xapi/store.server";
import { ADMIN } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite, SITE_SECRET } from "./support/site";

/** Area N, learning records from course packages: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("n_records");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

const BASE = () => site.services.baseURL;
const services = () => ({
  db: site.db,
  baseURL: BASE(),
  secret: SITE_SECRET,
  siteName: site.services.siteName,
});
const ACTIVITY = "https://lms.example.org/activities/ladders";
const actorOf = (userId: string) => ({ objectType: "Agent", account: { homePage: BASE(), name: userId } });

/** A launch of a course package for a learner, as the site makes one, and the identity its token gives. */
async function launch(
  tag: string,
  o: { kind?: "xapi" | "cmi5"; userId?: string; registration?: string; initialized?: boolean } = {},
) {
  const userId = o.userId ?? (await site.person(`n-${tag}@rules.test`)).id;
  const id = crypto.randomUUID();
  const token = `token-${crypto.randomUUID()}`;
  const fetchCode = `fetch-${crypto.randomUUID()}`;
  const registration = o.registration ?? crypto.randomUUID();
  await site.q(
    `insert into xapi_sessions (id, user_id, package_id, attempt_id, registration, activity_id, actor, kind, token_hash, fetch_hash, expires_at, initialized_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now() + interval '12 hours', $11)`,
    [
      id,
      userId,
      crypto.randomUUID(),
      crypto.randomUUID(),
      registration,
      ACTIVITY,
      JSON.stringify(actorOf(userId)),
      o.kind ?? "xapi",
      await sha256(token),
      await sha256(fetchCode),
      o.initialized ? new Date() : null,
    ],
  );
  const who = (await authenticate(site.db, `Basic ${basicToken(id, token)}`)) as Requester;
  return { id, userId, registration, who, fetchCode: `${id}.${fetchCode}` };
}
const record = (userId: string, verb: string, o: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  actor: actorOf(userId),
  verb: { id: verb },
  object: { objectType: "Activity", id: ACTIVITY },
  ...o,
});
const store = (who: Requester, input: unknown[], check?: Parameters<typeof storeStatements>[3]["check"]) =>
  storeStatements(services(), who, input, { version: "1.0.3", check });
const storedCount = async (ids: string[]) =>
  (await site.q(`select 1 from xapi_statements where id = any($1::uuid[])`, [ids])).length;

describe.skipIf(!hasDatabase)(
  "N2 a batch of learning records is stored whole or not at all, within the limits for one launch",
  () => {
    it("N2 three records with one bad: none is stored", async () => {
      const l = await launch("n2-bad");
      const good = [record(l.userId, VERBS.answered), record(l.userId, VERBS.answered)];
      const r = await store(l.who, [...good, { ...record(l.userId, VERBS.answered), mood: "odd" }]);
      expect(r.ok).toBe(false);
      expect(await storedCount(good.map((g) => g.id))).toBe(0);
    });
    it("N2 three good records: all are stored", async () => {
      const l = await launch("n2-good");
      const three = [1, 2, 3].map(() => record(l.userId, VERBS.answered));
      expect((await store(l.who, three)).ok).toBe(true);
      expect(await storedCount(three.map((g) => g.id))).toBe(3);
    });
    it("N2 a record sent again unchanged: left as it was", async () => {
      const l = await launch("n2-again");
      const one = record(l.userId, VERBS.answered);
      await store(l.who, [one]);
      const [before] = await site.q<{ stored: Date }>(`select stored from xapi_statements where id = $1`, [
        one.id,
      ]);
      const again = await store(l.who, [one]);
      expect(again.ok && again.stored).toEqual([]);
      const [after] = await site.q<{ stored: Date }>(`select stored from xapi_statements where id = $1`, [
        one.id,
      ]);
      expect(after?.stored).toEqual(before?.stored);
    });
    it("N2 more records in one go, or in a minute, than a launch may send: refused, to try again later", async () => {
      const l = await launch("n2-many");
      const tooMany = Array.from({ length: 1_001 }, () => record(l.userId, VERBS.answered));
      expect(await store(l.who, tooMany)).toMatchObject({ ok: false, status: 413 });
      const s = (l.who as { session: { id: string } }).session;
      expect(await launchBudget(site.db, s, LIMITS.launchPerMinute)).toBeNull();
      expect(await launchBudget(site.db, s, 1)).toMatchObject({ status: 429 });
    });
  },
);

describe.skipIf(!hasDatabase)(
  "N3 a package's results count only from records sent by a launch of the same attempt for the same learner",
  () => {
    const countable = async (l: Awaited<ReturnType<typeof launch>>) =>
      (
        await site.db
          .select({ id: xapiStatements.id })
          .from(xapiStatements)
          .where(
            and(
              countableFor(site.db, {
                registration: l.registration,
                userId: l.userId,
                actor: actorOf(l.userId),
              }),
            ),
          )
      ).map((r) => r.id);
    it("N3 a record sent by the learner's own launch of this attempt: counts towards the result", async () => {
      const l = await launch("n3-own");
      const one = record(l.userId, VERBS.completed, { context: { registration: l.registration } });
      await store(l.who, [one]);
      expect(await countable(l)).toContain(one.id);
    });
    it("N3 a record sent by another tool's connection: kept, and does not count", async () => {
      const l = await launch("n3-tool");
      const made = await createConnection(site.db, ADMIN, {
        name: "Tool",
        canWrite: true,
        canRead: false,
        expires: new Date(Date.now() + 100 * 86_400_000).toISOString().slice(0, 10),
      });
      if (!made.ok) throw new Error(made.message);
      const tool = (await authenticate(site.db, `Basic ${basicToken(made.key, made.secret)}`)) as Requester;
      const one = record(l.userId, VERBS.passed, { context: { registration: l.registration } });
      expect((await store(tool, [one])).ok).toBe(true);
      expect(await storedCount([one.id])).toBe(1);
      expect(await countable(l)).not.toContain(one.id);
    });
    it("N3 a record sent by another learner's launch: does not count", async () => {
      const mine = await launch("n3-mine");
      const theirs = await launch("n3-theirs", { registration: mine.registration });
      const one = record(theirs.userId, VERBS.completed, { context: { registration: mine.registration } });
      await store(theirs.who, [one]);
      expect(await countable(mine)).not.toContain(one.id);
    });
  },
);

describe.skipIf(!hasDatabase)("N5 a cmi5 package may send only what the standard allows in a session", () => {
  const cmi5 = (l: Awaited<ReturnType<typeof launch>>, verb: string, o: Record<string, unknown> = {}) =>
    record(l.userId, verb, {
      context: { registration: l.registration, contextActivities: { category: [{ id: CMI5.category }] } },
      ...o,
    });
  const send = async (
    l: Awaited<ReturnType<typeof launch>>,
    list: unknown[],
    mastery: number | null = null,
  ) => {
    const row = await site.db.query.xapiSessions.findFirst({ where: (t, { eq }) => eq(t.id, l.id) });
    return store(l.who, list, sessionCheck(site.db, row as never, mastery));
  };
  it("N5 a record sent before the session has begun, or after it has ended: refused", async () => {
    const early = await launch("n5-early", { kind: "cmi5" });
    expect((await send(early, [cmi5(early, VERBS.completed)])).ok).toBe(false);
    const ended = await launch("n5-ended", { kind: "cmi5", initialized: true });
    await site.q(`update xapi_sessions set terminated_at = now() where id = $1`, [ended.id]);
    expect((await send(ended, [cmi5(ended, VERBS.completed)])).ok).toBe(false);
  });
  it('N5 a second "completed" or "passed": refused. "Failed" after "passed": refused', async () => {
    const l = await launch("n5-twice", { kind: "cmi5", initialized: true });
    expect((await send(l, [cmi5(l, VERBS.completed)])).ok).toBe(true);
    expect((await send(l, [cmi5(l, VERBS.completed)])).ok).toBe(false);
    expect((await send(l, [cmi5(l, VERBS.passed)])).ok).toBe(true);
    expect((await send(l, [cmi5(l, VERBS.passed)])).ok).toBe(false);
    expect((await send(l, [cmi5(l, VERBS.failed)])).ok).toBe(false);
  });
  it('N5 "passed" with a score under the pass mark: refused', async () => {
    const l = await launch("n5-score", { kind: "cmi5", initialized: true });
    expect(
      (await send(l, [cmi5(l, VERBS.passed, { result: { score: { scaled: 0.5 }, success: true } })], 80)).ok,
    ).toBe(false);
  });
  it("N5 a record carrying another attempt's reference: refused", async () => {
    const l = await launch("n5-other", { kind: "cmi5", initialized: true });
    const r = await send(l, [
      cmi5(l, VERBS.completed, {
        context: {
          registration: crypto.randomUUID(),
          contextActivities: { category: [{ id: CMI5.category }] },
        },
      }),
    ]);
    expect(r.ok).toBe(false);
  });
  it("N5 a session in its proper order: stored", async () => {
    const l = await launch("n5-order", { kind: "cmi5" });
    const list = [
      cmi5(l, VERBS.initialized),
      cmi5(l, VERBS.completed),
      cmi5(l, VERBS.passed, { result: { score: { scaled: 0.9 }, success: true } }),
      cmi5(l, VERBS.terminated),
    ];
    expect((await send(l, list, 80)).ok).toBe(true);
    expect(await storedCount(list.map((x) => x.id))).toBe(4);
  });
});

describe.skipIf(!hasDatabase)(
  "N7 a record store connection's secret is shown once, kept only as a hash and given an end date",
  () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    it("N7 a connection made: its secret is given once, and what is stored is not the secret", async () => {
      const made = await createConnection(site.db, ADMIN, {
        name: "N7 tool",
        canWrite: true,
        canRead: true,
        expires: day(100),
      });
      if (!made.ok) throw new Error(made.message);
      const [row] = await site.q<{ secret_hash: string }>(
        `select secret_hash from xapi_connections where key = $1`,
        [made.key],
      );
      expect(row?.secret_hash).not.toBe(made.secret);
      expect(row?.secret_hash).toBe(await sha256(made.secret));
    });
    it("N7 a connection made with no end date, or one over two years ahead: refused", async () => {
      expect(
        (
          await createConnection(site.db, ADMIN, {
            name: "N7 none",
            canWrite: true,
            canRead: false,
            expires: "",
          })
        ).ok,
      ).toBe(false);
      expect(
        (
          await createConnection(site.db, ADMIN, {
            name: "N7 far",
            canWrite: true,
            canRead: false,
            expires: day(800),
          })
        ).ok,
      ).toBe(false);
    });
    it("N7 an older connection with no end date: given one", async () => {
      await site.q(`insert into xapi_connections (name, key, secret_hash) values ('N7 old', 'k_n7old', 'x')`);
      await dateConnectionSecrets(site.db);
      const [row] = await site.q<{ expires_at: Date | null }>(
        `select expires_at from xapi_connections where key = 'k_n7old'`,
      );
      expect(row?.expires_at).not.toBeNull();
    });
  },
);

describe.skipIf(!hasDatabase)("N8 a launch's token is handed over once", () => {
  it("N8 a launch's token fetched for the first time: handed over", async () => {
    const l = await launch("n8-first", { kind: "cmi5" });
    expect(await fetchToken(site.db, SITE_SECRET, l.fetchCode)).toHaveProperty("auth-token");
  });
  it("N8 fetched a second time: refused", async () => {
    const l = await launch("n8-second", { kind: "cmi5" });
    await fetchToken(site.db, SITE_SECRET, l.fetchCode);
    expect(await fetchToken(site.db, SITE_SECRET, l.fetchCode)).toHaveProperty("error-code");
  });
  it("N8 fetched with a wrong code: refused", async () => {
    const l = await launch("n8-wrong", { kind: "cmi5" });
    expect(await fetchToken(site.db, SITE_SECRET, `${l.id}.not-the-code`)).toHaveProperty("error-code");
  });
});

describe.skipIf(!hasDatabase)(
  "N9 a launch sends and reads records only for its own learner and its own attempt",
  () => {
    it("N9 a launch sends a record about its own learner: stored", async () => {
      const l = await launch("n9-own");
      expect((await store(l.who, [record(l.userId, VERBS.answered)])).ok).toBe(true);
    });
    it("N9 it sends one about another learner: refused", async () => {
      const l = await launch("n9-other");
      const someone = await site.person("n-n9-someone@rules.test");
      expect(await store(l.who, [record(someone.id, VERBS.answered)])).toMatchObject({
        ok: false,
        status: 403,
      });
    });
    it("N9 it reads records: its own learner's, in its own attempt, and no others", async () => {
      const a = await launch("n9-a");
      const earlier = await launch("n9-a-earlier", { userId: a.userId });
      const b = await launch("n9-b");
      const mineNow = record(a.userId, VERBS.answered, { context: { registration: a.registration } });
      const mineBefore = record(a.userId, VERBS.answered, {
        context: { registration: earlier.registration },
      });
      const theirs = record(b.userId, VERBS.answered, { context: { registration: b.registration } });
      await store(a.who, [mineNow]);
      await store(earlier.who, [mineBefore]);
      await store(b.who, [theirs]);
      const r = await findStatements(site.db, a.who, new URLSearchParams(), BASE());
      const ids = JSON.stringify(r.ok ? r.body : {});
      expect(ids).toContain(mineNow.id);
      expect(ids).not.toContain(mineBefore.id);
      expect(ids).not.toContain(theirs.id);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "N10 a launch or a connection can void only records it sent itself; cmi5 can void none; a voiding record cannot be voided",
  () => {
    const voiding = (userId: string, target: string) =>
      record(userId, VERBS.voided, { object: { objectType: "StatementRef", id: target } });
    it("N10 a launch voids a record it sent: voided", async () => {
      const l = await launch("n10-own");
      const one = record(l.userId, VERBS.answered);
      await store(l.who, [one]);
      expect((await store(l.who, [voiding(l.userId, one.id)])).ok).toBe(true);
      expect(
        (await site.q<{ voided: boolean }>(`select voided from xapi_statements where id = $1`, [one.id]))[0]
          ?.voided,
      ).toBe(true);
    });
    it("N10 it voids a record another launch sent: refused", async () => {
      const a = await launch("n10-a");
      const b = await launch("n10-b", { userId: a.userId });
      const one = record(a.userId, VERBS.answered);
      await store(a.who, [one]);
      expect(await store(b.who, [voiding(a.userId, one.id)])).toMatchObject({ ok: false, status: 403 });
    });
    it("N10 a cmi5 course voids anything: refused", async () => {
      const l = await launch("n10-cmi5", { kind: "cmi5", initialized: true });
      const one = record(l.userId, VERBS.answered);
      await store(l.who, [one]);
      expect(await store(l.who, [voiding(l.userId, one.id)])).toMatchObject({ ok: false, status: 403 });
    });
    it("N10 a record that voids is itself voided: refused", async () => {
      const l = await launch("n10-twice");
      const one = record(l.userId, VERBS.answered);
      await store(l.who, [one]);
      const v = voiding(l.userId, one.id);
      await store(l.who, [v]);
      expect(await store(l.who, [voiding(l.userId, v.id)])).toMatchObject({ ok: false, status: 400 });
    });
  },
);
