import { describe, expect, it } from "vitest";
import { MOST, upgradeStored } from "~/config/model";
import { safeNext } from "~/config/next";
import { LONGEST_WAIT_MS, nextEnd, plan, WARN_MS } from "~/lib/session-timing";
import { authPathOpen } from "~/server/auth-paths";
import { HTTPS_COOKIE_PREFIX, SESSION_COOKIES } from "~/server/cookie-names";
import { signedSession } from "~/server/request-limits";
import { isStaffType, sessionEnds, sessionVerdict } from "~/server/session.server";
import { checkNeeded } from "~/server/sign-in-check.server";
import { linkLimitOffForTests } from "~/server/test-link-limit";
import { testSignInsOn } from "~/server/test-sign-ins";
import { codeFor, fromBase32, matchingStep, newSecret, stepAt } from "~/server/totp";
import { checkAssertion, Refused, toB64url } from "~/server/webauthn";

/** Area A, signing in and sessions: the rules decided in plain code (docs/testing/rules.json). */

describe("A4 after signing in, a person is sent only to a page of this site", () => {
  it("A4 asked to go to /record: sent to /record", () => {
    expect(safeNext("/record")).toBe("/record");
  });
  it("A4 asked to go to another site's full address: sent to Home", () => {
    expect(safeNext("https://evil.example/record")).toBe("/home");
  });
  it("A4 asked to go to an address starting // or holding a backslash: sent to Home", () => {
    expect(safeNext("//evil.example/x")).toBe("/home");
    expect(safeNext("/\\evil.example")).toBe("/home");
  });
  it("A4 asked to go back to the sign-in page, or to an address under /api: sent to Home", () => {
    expect(safeNext("/sign-in")).toBe("/home");
    expect(safeNext("/api/auth/sign-out")).toBe("/home");
  });
  it("A4 asked to go to an address over 500 characters long: sent to Home", () => {
    expect(safeNext(`/record?x=${"a".repeat(500)}`)).toBe("/home");
  });
});

describe("A5 a session ends at its longest age and after its idle time", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const rules = { days: 1, idleMinutes: 30 };
  it("A5 a session younger than its longest age and used within its idle time: still good", () => {
    expect(sessionVerdict({ createdAt: ago(60), updatedAt: ago(10) }, rules, now)).toBe("ok");
  });
  it("A5 a session one minute older than its longest age: ended as expired", () => {
    expect(sessionVerdict({ createdAt: ago(24 * 60 + 1), updatedAt: ago(1) }, rules, now)).toBe("expired");
  });
  it("A5 a session unused for one minute longer than its idle time: ended as idle", () => {
    expect(sessionVerdict({ createdAt: ago(60), updatedAt: ago(31) }, rules, now)).toBe("idle");
  });
  it("A5 a session with no idle limit, unused for a week but within its age: still good", () => {
    const s = { createdAt: ago(8 * 24 * 60), updatedAt: ago(7 * 24 * 60) };
    expect(sessionVerdict(s, { days: 30, idleMinutes: null }, now)).toBe("ok");
  });
  it("A5 the two ends given are its start plus the longest age, and its last use plus the idle time", () => {
    const s = { createdAt: ago(60), updatedAt: ago(10) };
    expect(sessionEnds(s, rules)).toEqual({
      idleEndsAt: new Date(ago(10).getTime() + 30 * 60_000).toISOString(),
      endsAt: new Date(ago(60).getTime() + 86_400_000).toISOString(),
    });
  });
  it("A5 a group manager and anyone with an administration right are held to the staff limits; a learner is not", () => {
    const custom = [
      { key: "trainer", label: "Trainer", description: "", permissions: ["reports.view" as const] },
    ];
    expect(isStaffType("group-manager", custom)).toBe(true);
    expect(isStaffType("admin", custom)).toBe(true);
    expect(isStaffType("trainer", custom)).toBe(true);
    expect(isStaffType("learner", custom)).toBe(false);
  });
});

describe("A6 sign-in and session times cannot be set longer than the security standard allows", () => {
  const read = (v: Record<string, unknown>) => upgradeStored("sessions", v);
  it("A6 a stored staff limit of 24 hours is read as 12", () => {
    expect(read({ staffHours: 24 }).staffHours).toBe(MOST.staffHours);
  });
  it("A6 a stored learner limit of 60 days is read as 30", () => {
    expect(read({ learnerDays: 60 }).learnerDays).toBe(30);
  });
  it("A6 a stored link time of 15 minutes is read as 10", () => {
    expect(read({ linkMinutes: 15 }).linkMinutes).toBe(10);
  });
  it('A6 a stored staff idle time of "never" is read as 30 minutes', () => {
    expect(read({ staffIdleMinutes: null }).staffIdleMinutes).toBe(30);
  });
  it("A6 values already within the limits are read unchanged, and nothing else in the section is lost", () => {
    const v = { learnerDays: 7, staffHours: 8, staffIdleMinutes: 15, linkMinutes: 5, selfSignUp: true };
    expect(read(v)).toEqual(v);
  });
});

describe("A7 every user type with administration rights is asked for the second sign-in check", () => {
  const custom = [
    { key: "trainer", label: "Trainer", description: "", permissions: ["reports.view" as const] },
  ];
  it("A7 an administrator: asked, whatever the site has chosen", () => {
    expect(checkNeeded("admin", [], custom)).toBe(true);
  });
  it("A7 a group manager: asked", () => {
    expect(checkNeeded("group-manager", [], custom)).toBe(true);
  });
  it("A7 one of the organisation's own user types with a single administration right: asked", () => {
    expect(checkNeeded("trainer", [], custom)).toBe(true);
  });
  it("A7 a learner, with learners not chosen: not asked", () => {
    expect(checkNeeded("learner", [], custom)).toBe(false);
  });
  it("A7 a learner, with learners chosen: asked", () => {
    expect(checkNeeded("learner", ["learner"], custom)).toBe(true);
  });
});

describe("A8 a code from an authenticator app is right only for its own 30 seconds, with one step either side, and works once", () => {
  const secret = newSecret();
  const at = new Date("2026-12-07T12:00:10Z");
  const code = (step: number) => codeFor(fromBase32(secret), step);
  const now = stepAt(at);
  it("A8 the code for the current 30 seconds: accepted", async () => {
    expect(await matchingStep(secret, await code(now), at)).toBe(now);
  });
  it("A8 the code for the 30 seconds before, and for the 30 seconds after: accepted", async () => {
    expect(await matchingStep(secret, await code(now - 1), at)).toBe(now - 1);
    expect(await matchingStep(secret, await code(now + 1), at)).toBe(now + 1);
  });
  it("A8 the code from two steps before: refused", async () => {
    expect(await matchingStep(secret, await code(now - 2), at)).toBeNull();
  });
  it("A8 a code already used, tried again: refused", async () => {
    expect(await matchingStep(secret, await code(now), at, now)).toBeNull();
  });
  it("A8 five digits, or letters: refused; six digits typed with a space in the middle: accepted", async () => {
    const c = await code(now);
    expect(await matchingStep(secret, c.slice(0, 5), at)).toBeNull();
    expect(await matchingStep(secret, "abcdef", at)).toBeNull();
    expect(await matchingStep(secret, `${c.slice(0, 3)} ${c.slice(3)}`, at)).toBe(now);
  });
});

describe("A15 the warning before an automatic sign-out comes early enough, and counts down to the first end", () => {
  const t0 = Date.parse("2026-12-07T12:00:00Z");
  const iso = (ms: number) => new Date(t0 + ms).toISOString();
  it("A15 the idle end comes before the overall end: the warning is for inactivity", () => {
    expect(nextEnd({ idleEndsAt: iso(10 * 60_000), endsAt: iso(60 * 60_000) }).kind).toBe("idle");
  });
  it("A15 the overall end comes first: the warning is for the end of the sign-in", () => {
    expect(nextEnd({ idleEndsAt: iso(60 * 60_000), endsAt: iso(10 * 60_000) }).kind).toBe("overall");
  });
  it("A15 no idle limit: the warning is for the overall end", () => {
    const n = nextEnd({ idleEndsAt: null, endsAt: iso(10 * 60_000) });
    expect(n.kind).toBe("overall");
    expect(n.warnAt).toBe(t0 + 10 * 60_000 - WARN_MS);
  });
  it("A15 the warning is due in under two seconds: it shows now", () => {
    const ends = { idleEndsAt: null, endsAt: iso(WARN_MS + 1_000) };
    expect(plan(ends, t0)).toHaveProperty("warn");
  });
  it("A15 the warning is hours away: the page waits, never longer than its longest wait", () => {
    const ends = { idleEndsAt: null, endsAt: iso(5 * 3_600_000) };
    expect(plan(ends, t0)).toEqual({ waitMs: LONGEST_WAIT_MS });
  });
});

describe("A16 a sign-in cookie without the site's own signature counts as signed out", () => {
  const secret = "a16-site-secret-long-enough-0123456789abcdef"; // gitleaks:allow (test-only value)
  async function sign(token: string) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token)));
    return `${token}.${btoa(String.fromCharCode(...mac))}`;
  }
  const withCookie = (value: string) =>
    new Request("https://academy.example/home", {
      headers: { cookie: `${SESSION_COOKIES[0]}=${encodeURIComponent(value)}` },
    });
  it("A16 a cookie carrying the site's own signature: its sign-in is read", async () => {
    expect(await signedSession(withCookie(await sign("tok123")), secret)).toBe("tok123");
  });
  it("A16 a cookie whose signature has one character changed: counts as signed out", async () => {
    const good = await sign("tok123");
    const i = good.length - 3;
    const bad = good.slice(0, i) + (good[i] === "A" ? "B" : "A") + good.slice(i + 1);
    expect(await signedSession(withCookie(bad), secret)).toBeNull();
  });
  it("A16 a cookie with no signature, or a made-up value: counts as signed out", async () => {
    expect(await signedSession(withCookie("tok123"), secret)).toBeNull();
    expect(await signedSession(withCookie(`tok123.${"x".repeat(44)}`), secret)).toBeNull();
  });
  it("A16 on an https site the sign-in cookie's name begins with the prefix tied to this exact site", () => {
    expect(HTTPS_COOKIE_PREFIX.startsWith("__Host-")).toBe(true);
    expect(SESSION_COOKIES[0]?.startsWith(HTTPS_COOKIE_PREFIX)).toBe(true);
  });
});

describe("A17 only the sign-in library's addresses that the site uses are open", () => {
  it("A17 an address the site uses (following an emailed link): open", () => {
    expect(authPathOpen("/api/auth/magic-link/verify")).toBe(true);
  });
  it("A17 an address the site does not use (signing up with a password): refused", () => {
    expect(authPathOpen("/api/auth/sign-up/email")).toBe(false);
  });
  it("A17 an address outside the sign-in library's own: not one of its open addresses", () => {
    expect(authPathOpen("/admin/people")).toBe(false);
  });
});

describe("A18 the test-only switches cannot come on by accident", () => {
  it('A18 the link limit set to "off" on a test server at this computer\'s address: lifted', () => {
    expect(linkLimitOffForTests({ setting: "off", nodeEnv: "test", baseURL: "http://127.0.0.1:3200" })).toBe(
      true,
    );
  });
  it("A18 the same setting on a site at a public address: not lifted", () => {
    expect(
      linkLimitOffForTests({ setting: "off", nodeEnv: "test", baseURL: "https://academy.example" }),
    ).toBe(false);
  });
  it("A18 the same setting on a server not running as a test: not lifted", () => {
    expect(
      linkLimitOffForTests({ setting: "off", nodeEnv: "production", baseURL: "http://127.0.0.1:3200" }),
    ).toBe(false);
  });
  it('A18 long staff sign-ins set to "on", or " ON ": on', () => {
    expect(testSignInsOn("on")).toBe(true);
    expect(testSignInsOn(" ON ")).toBe(true);
  });
  it('A18 long staff sign-ins set to "true", "yes", "1" or nothing: off', () => {
    for (const v of ["true", "yes", "1", "", undefined]) expect(testSignInsOn(v)).toBe(false);
  });
});

describe("A13 a passkey's answer is accepted only when its signature, the site, the challenge and its counter check out", () => {
  const e = { challenge: "challenge-one", origin: "https://academy.example", rpId: "academy.example" };
  const sha = async (b: Uint8Array) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));
  const text = (s: string) => new TextEncoder().encode(s);
  let pair: CryptoKeyPair;
  let publicKey = "";
  const owner = "user-handle-one";

  async function setUp() {
    if (publicKey) return;
    pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const x = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    // The key as a passkey describes it (COSE): type OKP, algorithm Ed25519, curve Ed25519, the key's 32 bytes.
    publicKey = toB64url(new Uint8Array([0xa4, 0x01, 0x01, 0x03, 0x27, 0x20, 0x06, 0x21, 0x58, 0x20, ...x]));
  }
  async function answer(
    o: {
      counter?: number;
      rpId?: string;
      origin?: string;
      challenge?: string;
      handle?: string;
      badSignature?: boolean;
      key?: CryptoKey;
    } = {},
  ) {
    await setUp();
    const n = o.counter ?? 1;
    const auth = new Uint8Array([
      ...(await sha(text(o.rpId ?? e.rpId))),
      0x05,
      (n >>> 24) & 255,
      (n >>> 16) & 255,
      (n >>> 8) & 255,
      n & 255,
    ]);
    const client = text(
      JSON.stringify({
        type: "webauthn.get",
        challenge: o.challenge ?? e.challenge,
        origin: o.origin ?? e.origin,
      }),
    );
    const signed = new Uint8Array([...auth, ...(await sha(client))]);
    const sig = new Uint8Array(
      await crypto.subtle.sign({ name: "Ed25519" }, o.key ?? pair.privateKey, signed),
    );
    if (o.badSignature) sig[0] = (sig[0] ?? 0) ^ 1;
    return {
      type: "public-key",
      response: {
        clientDataJSON: toB64url(client),
        authenticatorData: toB64url(auth),
        signature: toB64url(sig),
        userHandle: o.handle ?? owner,
      },
    };
  }
  const kept = (counter = 0) => ({ publicKey, counter, userHandle: owner });

  it("A13 a true answer from the person's own key: accepted, and the key's count moves on", async () => {
    const a = await answer({ counter: 5 });
    expect(await checkAssertion(a, e, kept(4))).toBe(5);
  });
  it("A13 an answer with a wrong signature: refused", async () => {
    await expect(
      checkAssertion(await answer({ counter: 5, badSignature: true }), e, kept(4)),
    ).rejects.toBeInstanceOf(Refused);
  });
  it("A13 an answer made for another site's address: refused", async () => {
    await expect(
      checkAssertion(await answer({ counter: 5, origin: "https://evil.example" }), e, kept(4)),
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      checkAssertion(await answer({ counter: 5, rpId: "evil.example" }), e, kept(4)),
    ).rejects.toBeInstanceOf(Refused);
  });
  it("A13 an answer to a different challenge: refused", async () => {
    await expect(
      checkAssertion(await answer({ counter: 5, challenge: "another" }), e, kept(4)),
    ).rejects.toBeInstanceOf(Refused);
  });
  it("A13 an answer naming another person as the key's owner: refused", async () => {
    await expect(
      checkAssertion(await answer({ counter: 5, handle: "someone-else" }), e, kept(4)),
    ).rejects.toBeInstanceOf(Refused);
  });
  it("A13 an answer whose count has not moved on: refused; a key that never counts: accepted", async () => {
    await expect(checkAssertion(await answer({ counter: 4 }), e, kept(4))).rejects.toBeInstanceOf(Refused);
    expect(await checkAssertion(await answer({ counter: 0 }), e, kept(0))).toBe(0);
  });
});
