import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { userTypeOf } from "~/config/permissions";
import { emailConfirmLink, hasFreshProof, takeConfirmLink } from "~/server/fresh-proof.server";
import { landingFor } from "~/server/landing.server";
import { limitKey } from "~/server/rate-limit.server";
import { requestSignInLink } from "~/server/sign-in.server";
import { checkCode, newBackupCodes, setUpKey } from "~/server/sign-in-check.server";
import { codeFor, fromBase32, stepAt } from "~/server/totp";
import { hasDatabase } from "./support/database";
import { askForLink, type OwnSite, openLink, ownSite, SITE_SECRET, signIn } from "./support/site";

/** Area A, signing in and sessions: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("a_signing_in");
}, 60_000);
afterAll(async () => {
  await site?.close();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Moves the clock the sign-in library reads forward, as if `minutes` had passed. */
function later(minutes: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + minutes * 60_000);
}

describe.skipIf(!hasDatabase)(
  "A1 a sign-in link works once, for 10 minutes at most or the site's shorter time",
  () => {
    // Each test starts from the site's own link time; the tests of a shorter one set it themselves.
    beforeEach(async () => {
      if (hasDatabase) await site.setting("sessions", {});
    });
    it("A1 a link opened within its time: the person is signed in", async () => {
      await site.person("a1-in-time@rules.test");
      expect(await openLink(site, await askForLink(site, "a1-in-time@rules.test"))).not.toBeNull();
    });
    it("A1 the same link opened a second time: refused", async () => {
      await site.person("a1-twice@rules.test");
      const link = await askForLink(site, "a1-twice@rules.test");
      expect(await openLink(site, link)).not.toBeNull();
      expect(await openLink(site, link)).toBeNull();
    });
    it("A1 a link opened 11 minutes after it was sent: refused", async () => {
      await site.person("a1-late@rules.test");
      const link = await askForLink(site, "a1-late@rules.test");
      later(11);
      expect(await openLink(site, link)).toBeNull();
    });
    it("A1 a link opened 9 minutes after it was sent: the person is signed in", async () => {
      await site.person("a1-nine@rules.test");
      const link = await askForLink(site, "a1-nine@rules.test");
      later(9);
      expect(await openLink(site, link)).not.toBeNull();
    });
    it("A1 with the site set to 5 minutes, a link opened after 6: refused", async () => {
      await site.setting("sessions", { linkMinutes: 5 });
      await site.person("a1-five-late@rules.test");
      const link = await askForLink(site, "a1-five-late@rules.test");
      later(6);
      expect(await openLink(site, link)).toBeNull();
    });
    it("A1 with the site set to 5 minutes, a link opened after 4: the person is signed in", async () => {
      await site.setting("sessions", { linkMinutes: 5 });
      await site.person("a1-five-in@rules.test");
      const link = await askForLink(site, "a1-five-in@rules.test");
      later(4);
      expect(await openLink(site, link)).not.toBeNull();
      await site.setting("sessions", {});
    });
  },
);

describe.skipIf(!hasDatabase)(
  "A2 one address may ask for 5 links in 15 minutes and 20 a day; one connection for 30 in 15",
  () => {
    /** Each request from a connection address of its own unless one is given, so only the limit under test is reached. */
    const ask = (
      email: string,
      from = `198.18.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`,
    ) => requestSignInLink(site.services, site.request("/", { from }), email);
    /** As if the address's 15-minute count began more than 15 minutes ago, so a new one starts. */
    const after15 = async (email: string) =>
      site.q(`update request_limits set window_start = now() - interval '16 minutes' where key = $1`, [
        await limitKey("sign-in:email", email),
      ]);
    const sentTo = (email: string) => site.sent.filter((m) => m.to === email).length;

    /** A fresh address, already asked for `times` links in its current 15 minutes. */
    const asked = async (tag: string, times: number) => {
      const email = `a2-${tag}-${crypto.randomUUID().slice(0, 8)}@rules.test`;
      await site.person(email);
      for (let i = 0; i < times; i++) await ask(email);
      return email;
    };
    /** A fresh address that has had 20 links today, five in each of four 15-minute spells. */
    const dayFull = async (tag: string) => {
      const email = `a2-${tag}-${crypto.randomUUID().slice(0, 8)}@rules.test`;
      await site.person(email);
      for (let chunk = 0; chunk < 4; chunk++) {
        await after15(email);
        const rs = await Promise.all(Array.from({ length: 5 }, () => ask(email)));
        expect(rs.every((r) => r.status === 200)).toBe(true);
      }
      return email;
    };
    /** A connection address of its own for one test, already used for `times` requests for different people. */
    const busyConnection = async (tag: string, times: number) => {
      const from = `192.0.2.${10 + Math.floor(Math.random() * 240)}`;
      await site
        .q(`delete from request_limits where key = $1`, [await limitKey("sign-in:ip", from)])
        .catch(() => undefined);
      const emails = Array.from(
        { length: times },
        (_, i) => `a2-${tag}-${i}-${crypto.randomUUID().slice(0, 6)}@rules.test`,
      );
      for (const e of emails) await site.person(e);
      const results = await Promise.all(emails.map((e) => ask(e, from)));
      return { from, emails, results };
    };

    it("A2 the 5th request for one address in 15 minutes: a link is sent", async () => {
      const email = await asked("five", 4);
      const r = await ask(email);
      expect(r.status).toBe(200);
      expect(sentTo(email)).toBe(5);
    }, 30_000);
    it("A2 the 6th in the same 15 minutes: refused as too many, and nothing is sent", async () => {
      const email = await asked("six", 5);
      const r = await ask(email);
      expect(r.status).toBe(429);
      expect(sentTo(email)).toBe(5);
    }, 30_000);
    it("A2 a request once the 15 minutes have passed: sent again", async () => {
      const email = await asked("later", 5);
      expect((await ask(email)).status).toBe(429);
      await after15(email);
      const r = await ask(email);
      expect(r.status).toBe(200);
      expect(sentTo(email)).toBe(6);
    }, 30_000);
    it("A2 the 20th request for one address in a day, spread out: sent", async () => {
      const email = await dayFull("day20");
      expect(sentTo(email)).toBe(20);
    }, 60_000);
    it("A2 the 21st request for one address in a day, spread out: refused", async () => {
      const email = await dayFull("day21");
      await after15(email);
      const r = await ask(email, "198.51.100.40");
      expect(r.status).toBe(429);
      expect(sentTo(email)).toBe(20);
    }, 60_000);
    it("A2 the 30th request from one connection in 15 minutes: sent", async () => {
      const { emails, results } = await busyConnection("net30", 30);
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(emails.every((e) => sentTo(e) === 1)).toBe(true);
    }, 60_000);
    it("A2 the 31st request from one connection in 15 minutes, each for a different address: refused", async () => {
      const { from } = await busyConnection("net31", 30);
      const email = `a2-net31-last-${crypto.randomUUID().slice(0, 6)}@rules.test`;
      await site.person(email);
      const last = await ask(email, from);
      expect(last.status).toBe(429);
      expect(sentTo(email)).toBe(0);
    }, 60_000);
  },
);

/** A person with an authenticator app set up and confirmed, signed in and asked for a code. */
async function withApp(email: string) {
  await site.person(email);
  const who = await signIn(site, email, { checkPassed: false });
  const key = (await setUpKey(site.db, SITE_SECRET, who.userId)) as string;
  const codes = await newBackupCodes();
  await site.q(
    `update sign_in_checks set confirmed_at = now(), backup_codes = $2::jsonb where user_id = $1`,
    [who.userId, JSON.stringify(codes.kept)],
  );
  const now = new Date();
  const right = await codeFor(fromBase32(key), stepAt(now));
  const wrong = right === "000000" ? "111111" : "000000";
  const attempt = (code: string) =>
    checkCode(site.db, SITE_SECRET, { userId: who.userId, sessionId: who.sessionId, code, at: now });
  return { who, attempt, right, wrong, backups: codes.shown };
}
const sessionExists = async (id: string) =>
  (await site.q(`select 1 from session where id = $1`, [id])).length === 1;

describe.skipIf(!hasDatabase)("A9 after 5 wrong codes the sign-in is ended", () => {
  it("A9 a 4th wrong code: refused, with one try left, and the sign-in carries on", async () => {
    const p = await withApp("a9-four@rules.test");
    for (let i = 0; i < 3; i++) await p.attempt(p.wrong);
    const r = await p.attempt(p.wrong);
    expect(r).toMatchObject({ ok: false, ended: false });
    expect((r as { message: string }).message).toContain("1 try left");
    expect(await sessionExists(p.who.sessionId)).toBe(true);
  });
  it("A9 a 5th wrong code: the sign-in is ended", async () => {
    const p = await withApp("a9-five@rules.test");
    for (let i = 0; i < 4; i++) await p.attempt(p.wrong);
    const r = await p.attempt(p.wrong);
    expect(r).toMatchObject({ ok: false, ended: true });
    expect(await sessionExists(p.who.sessionId)).toBe(false);
  });
  it("A9 a right code after two wrong ones: passes", async () => {
    const p = await withApp("a9-right@rules.test");
    await p.attempt(p.wrong);
    await p.attempt(p.wrong);
    expect(await p.attempt(p.right)).toMatchObject({ ok: true });
  });
});

describe.skipIf(!hasDatabase)("A10 a backup code works once", () => {
  it("A10 a backup code used for the first time: passes", async () => {
    const p = await withApp("a10-first@rules.test");
    expect(await p.attempt(p.backups[0] as string)).toMatchObject({ ok: true });
  });
  it("A10 the same backup code used again: refused", async () => {
    const p = await withApp("a10-again@rules.test");
    await p.attempt(p.backups[0] as string);
    expect(await p.attempt(p.backups[0] as string)).toMatchObject({ ok: false });
  });
  it("A10 a backup code typed in small letters with spaces in place of dashes: accepted", async () => {
    const p = await withApp("a10-typed@rules.test");
    const typed = (p.backups[1] as string).toLowerCase().replace(/-/g, " ");
    expect(await p.attempt(typed)).toMatchObject({ ok: true });
  });
  it("A10 the same backup code sent twice at the same moment: only one passes", async () => {
    const p = await withApp("a10-race@rules.test");
    const code = p.backups[2] as string;
    const both = await Promise.all([p.attempt(code), p.attempt(code)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe.skipIf(!hasDatabase)(
  "A11 the riskiest actions need fresh proof, given in the last 10 minutes",
  () => {
    it("A11 proof given 9 minutes ago: counts as fresh", async () => {
      await site.person("a11-nine@rules.test");
      const who = await signIn(site, "a11-nine@rules.test");
      expect(await hasFreshProof(site.services, who.request(), new Date(Date.now() + 9 * 60_000))).toBe(true);
    });
    it("A11 proof given 11 minutes ago: does not", async () => {
      await site.person("a11-eleven@rules.test");
      const who = await signIn(site, "a11-eleven@rules.test");
      expect(await hasFreshProof(site.services, who.request(), new Date(Date.now() + 11 * 60_000))).toBe(
        false,
      );
    });
    it("A11 a sign-in that has never given proof: does not", async () => {
      // Someone with an authenticator app proves who they are only by a code; this sign-in has given none.
      const p = await withApp("a11-never@rules.test");
      expect(await hasFreshProof(site.services, p.who.request())).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "A12 an emailed link that proves who someone is works once, for 10 minutes, in the browser that asked",
  () => {
    async function asked(email: string) {
      await site.person(email);
      const who = await signIn(site, email);
      const before = site.sent.length;
      await emailConfirmLink(
        site.services,
        { id: who.userId, email, name: "Rules Person" },
        who.sessionId,
        "/account",
      );
      const text = site.sent
        .slice(before)
        .map((m) => m.text)
        .join(" ");
      const token = text.match(/token=([0-9a-f]{64})/)?.[1] as string;
      return { who, token };
    }
    it("A12 the link opened in the browser that asked, within 10 minutes: proves who they are", async () => {
      const { who, token } = await asked("a12-same@rules.test");
      expect(await takeConfirmLink(site.services, token, who.sessionId)).toMatchObject({ ok: true });
    });
    it("A12 the same link opened again: refused", async () => {
      const { who, token } = await asked("a12-again@rules.test");
      await takeConfirmLink(site.services, token, who.sessionId);
      expect(await takeConfirmLink(site.services, token, who.sessionId)).toMatchObject({ ok: false });
    });
    it("A12 the link opened in another browser: refused, and it is used up", async () => {
      const { who, token } = await asked("a12-other@rules.test");
      const other = await signIn(site, "a12-other@rules.test");
      expect(await takeConfirmLink(site.services, token, other.sessionId)).toMatchObject({ ok: false });
      expect(await takeConfirmLink(site.services, token, who.sessionId)).toMatchObject({ ok: false });
    });
    it("A12 the link opened after 11 minutes: refused", async () => {
      const { who, token } = await asked("a12-late@rules.test");
      later(11);
      expect(await takeConfirmLink(site.services, token, who.sessionId)).toMatchObject({ ok: false });
    });
    it("A12 something that is not one of the site's links: refused", async () => {
      const { who } = await asked("a12-made-up@rules.test");
      expect(await takeConfirmLink(site.services, "f".repeat(64), who.sessionId)).toMatchObject({
        ok: false,
      });
      expect(await takeConfirmLink(site.services, "not-a-token", who.sessionId)).toMatchObject({ ok: false });
    });
  },
);

describe.skipIf(!hasDatabase)(
  "A19 while the site's set-up jobs are not all done, those who look after settings land on the Dashboard after signing in",
  () => {
    const can = (role: string) => userTypeOf(role, []).permissions;
    it("A19 someone who looks after settings, on a site with set-up jobs left: the Dashboard", async () => {
      expect(await landingFor(site.db, can("admin"), { siteName: "Rules Test" })).toBe("/admin");
    });
    it("A19 a learner on the same site: Home", async () => {
      expect(await landingFor(site.db, can("learner"), { siteName: "Rules Test" })).toBe("/home");
    });
    it("A19 a member of staff who does not look after settings, on the same site: Home", async () => {
      expect(can("content-manager").length).toBeGreaterThan(0);
      expect(can("content-manager")).not.toContain("settings.manage");
      expect(await landingFor(site.db, can("content-manager"), { siteName: "Rules Test" })).toBe("/home");
    });
    it("A19 someone who looks after settings, once every set-up job is done: Home", async () => {
      expect(await landingFor(site.db, can("admin"), { siteName: "Rules Test" }, async () => null)).toBe(
        "/home",
      );
    });
  },
);
