import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_SECONDS, isIdempotencyKey, KEY_START } from "~/integrations/connections/model";
import {
  decodeCursor,
  encodeCursor,
  queryFingerprint,
  type ResultsFilters,
} from "~/integrations/connections/results";
import { makeKey } from "~/integrations/connections/store.server";
import { issueToken, keyFingerprint, readToken } from "~/integrations/connections/tokens.server";
import { writingPermissions } from "~/integrations/hosting/cloudflare";
import { costOf, forecastOf } from "~/integrations/hosting/costs";
import { formatMoney, parseAmount, priceProblem } from "~/integrations/payments/config";
import { matches, stateFrom } from "~/integrations/payments/purchases.server";
import { signForTest, verifySignature as verifyStripe } from "~/integrations/payments/stripe.server";
import { needsConfirmation, newTypeProblem, samlSwitchOnProblem } from "~/integrations/sso/checks.server";
import type { SsoConnection } from "~/integrations/sso/config";
import { addressProblem, hostProblem } from "~/integrations/webhooks/addresses";
import { nextWait } from "~/integrations/webhooks/deliver.server";
import { checkDestination } from "~/integrations/webhooks/send";
import { newSecret, signatureHeader, verifySignature } from "~/integrations/webhooks/signing";
import { rememberPreviousSecret } from "~/server/crypto.server";
import { makeCertificate } from "../fixtures/saml-stand-in";

/** Area M, integrations, where they are switched on: the rules that need no database (docs/testing/rules.json). */

const SECRET = "m-rules-0123456789abcdefghijklmnopqrstuvwxyzABCDEF"; // gitleaks:allow
const OLD = "m-rules-old-0123456789abcdefghijklmnopqrstuvwxyzAB"; // gitleaks:allow

describe("M1 a price as typed becomes the right amount in pence, within the least and most a course can cost", () => {
  it('M1 "45": 4500 pence. "45.5": 4550. "£1,200": 120000', () => {
    expect(parseAmount("45")).toBe(4500);
    expect(parseAmount("45.5")).toBe(4550);
    expect(parseAmount("£1,200")).toBe(120000);
  });
  it('M1 "45.505": refused, not rounded', () => {
    expect(parseAmount("45.505")).toBeNull();
    expect(priceProblem("45.505", "gbp")).not.toBe("");
  });
  it("M1 a price below nothing, or words: refused, saying why", () => {
    expect(priceProblem("-5", "gbp")).toMatch(/less than nothing/);
    expect(priceProblem("forty", "gbp")).toMatch(/not a price/);
  });
  it("M1 a price under the least the payment provider takes, or over 100,000: refused", () => {
    expect(priceProblem("0.10", "gbp")).toMatch(/below/);
    expect(priceProblem("100000.01", "gbp")).toMatch(/at most/);
  });
  it('M1 4500 pence shown: "£45". 4550: "£45.50"', () => {
    expect(formatMoney(4500, "gbp")).toBe("£45");
    expect(formatMoney(4550, "gbp")).toBe("£45.50");
  });
  it("M1 a price of exactly 100,000: accepted", () => {
    expect(priceProblem("100000", "gbp")).toBe("");
  });
});

describe("M2 a purchase counts as paid only when the provider's session matches it, and each word sets the right state", () => {
  const purchase = {
    id: "pur-1",
    stripeSessionId: "cs_1",
    courseId: "course-1",
    currency: "gbp",
    amount: 4500,
    testMode: false,
  } as never;
  const session = (o: Record<string, unknown> = {}) =>
    ({
      id: "cs_1",
      status: "complete",
      paymentStatus: "paid",
      amountSubtotal: 4500,
      amountTotal: 5400,
      taxAmount: 900,
      currency: "gbp",
      email: null,
      name: null,
      paymentIntent: "pi_1",
      clientReferenceId: "pur-1",
      metadata: { course: "course-1" },
      livemode: true,
      url: null,
      ...o,
    }) as never;
  const pay = (o: Record<string, unknown> = {}) => ({
    chargeId: "ch_1",
    amount: 5400,
    amountRefunded: 0,
    refunded: false,
    dispute: null,
    ...o,
  });
  it("M2 a session matching the purchase in every way: counts", () => {
    expect(matches(purchase, session())).toBe(true);
  });
  it("M2 one that differs in amount, in currency or in course: does not", () => {
    expect(matches(purchase, session({ amountSubtotal: 100 }))).toBe(false);
    expect(matches(purchase, session({ currency: "eur" }))).toBe(false);
    expect(matches(purchase, session({ metadata: { course: "course-2" } }))).toBe(false);
  });
  it("M2 a test session against a live purchase: does not", () => {
    expect(matches(purchase, session({ livemode: false }))).toBe(false);
  });
  it("M2 the provider says paid: paid. Complete but unpaid: waiting. Refunded in full: refunded. In part: part-refunded", () => {
    expect(stateFrom(session(), pay(), "started")).toBe("paid");
    expect(stateFrom(session({ paymentStatus: "unpaid" }), null, "started")).toBe("waiting");
    expect(stateFrom(session(), pay({ refunded: true, amountRefunded: 5400 }), "paid")).toBe("refunded");
    expect(stateFrom(session(), pay({ amountRefunded: 1000 }), "paid")).toBe("part-refunded");
  });
  it("M2 a dispute opened: disputed. Lost: dispute lost. A session that ran out before paying: not completed", () => {
    expect(stateFrom(session(), pay({ dispute: { id: "dp_1", status: "needs_response" } }), "paid")).toBe(
      "disputed",
    );
    expect(stateFrom(session(), pay({ dispute: { id: "dp_1", status: "lost" } }), "disputed")).toBe(
      "dispute-lost",
    );
    expect(stateFrom(session({ status: "expired", paymentStatus: "unpaid" }), null, "started")).toBe(
      "not-completed",
    );
  });
});

describe("M3 an outgoing webhook is signed so its receiver can check it", () => {
  const now = Date.UTC(2026, 11, 7, 12, 0, 0);
  const ts = Math.floor(now / 1000);
  const body = '{"type":"course.completed"}';
  const headers = async (secrets: string[], at = ts) => ({
    id: "msg_1",
    timestamp: String(at),
    signature: await signatureHeader(secrets, "msg_1", at, body),
  });
  it("M3 a message checked with its own secret: passes", async () => {
    const s = newSecret();
    expect(await verifySignature(s, await headers([s]), body, now)).toBe(true);
  });
  it("M3 the same message with its body changed: fails", async () => {
    const s = newSecret();
    expect(await verifySignature(s, await headers([s]), '{"type":"course.failed"}', now)).toBe(false);
  });
  it("M3 a message 6 minutes old: fails. One 4 minutes old: passes", async () => {
    const s = newSecret();
    expect(await verifySignature(s, await headers([s], ts - 360), body, now)).toBe(false);
    expect(await verifySignature(s, await headers([s], ts - 240), body, now)).toBe(true);
  });
  it("M3 a message signed with two secrets: passes with either", async () => {
    const a = newSecret();
    const b = newSecret();
    const h = await headers([a, b]);
    expect(await verifySignature(a, h, body, now)).toBe(true);
    expect(await verifySignature(b, h, body, now)).toBe(true);
  });
  it("M3 checked with another secret: fails", async () => {
    expect(await verifySignature(newSecret(), await headers([newSecret()]), body, now)).toBe(false);
  });
});

describe("M4 a webhook that fails is tried again after growing waits, then stops", () => {
  it("M4 after a first failed try: another is due, after a short wait", () => {
    const wait = nextWait(1, () => 0);
    expect(wait).not.toBeNull();
    expect(wait as number).toBeLessThanOrEqual(5 * 60_000);
  });
  it("M4 each wait is longer than the one before, with a little added at random", () => {
    const waits: number[] = [];
    for (let t = 1; nextWait(t, () => 0) !== null; t++) waits.push(nextWait(t, () => 0) as number);
    for (let i = 1; i < waits.length; i++) expect(waits[i] as number).toBeGreaterThan(waits[i - 1] as number);
    expect(nextWait(1, () => 0.99)).toBeGreaterThan(nextWait(1, () => 0) as number);
    expect(nextWait(1, () => 0.99)).toBeLessThanOrEqual(Math.round((nextWait(1, () => 0) as number) * 1.1));
  });
  it("M4 after the last try: no more are made", () => {
    let t = 1;
    while (nextWait(t) !== null) t++;
    expect(nextWait(t)).toBeNull();
    expect(t).toBeGreaterThan(2);
  });
});

describe("M5 a connection's token is taken only with a good signature, within its time, and ends when its key is replaced", () => {
  const conn = { id: "conn-1", keyHash: "a1b2c3d4e5f60718293a4b5c6d7e8f90aa" }; // gitleaks:allow
  const now = Date.UTC(2026, 11, 7, 12, 0, 0);
  it("M5 a token read within its time: gives what it was issued for", async () => {
    const { token } = await issueToken(SECRET, conn, now);
    expect(await readToken(SECRET, token, now + 60_000)).toMatchObject({
      ok: true,
      claims: { sub: "conn-1" },
    });
  });
  it("M5 the same token after its time: expired", async () => {
    const { token } = await issueToken(SECRET, conn, now);
    expect(await readToken(SECRET, token, now + (ACCESS_TOKEN_SECONDS + 1) * 1000)).toMatchObject({
      ok: false,
      why: "expired",
    });
  });
  it("M5 a token with one character changed: not valid", async () => {
    const { token } = await issueToken(SECRET, conn, now);
    const i = token.length - 5;
    const changed = `${token.slice(0, i)}${token[i] === "A" ? "B" : "A"}${token.slice(i + 1)}`;
    expect(await readToken(SECRET, changed, now)).toMatchObject({ ok: false, why: "invalid" });
  });
  it("M5 a token carries a mark of the key it came from; another key gives another mark", async () => {
    const { token } = await issueToken(SECRET, conn, now);
    const read = await readToken(SECRET, token, now);
    expect(read.ok && read.claims.kf).toBe(keyFingerprint(conn.keyHash));
    expect(keyFingerprint("ffffffffffffffff0000")).not.toBe(keyFingerprint(conn.keyHash));
  });
  it("M5 a token signed under the previous secret, while the secret is being changed: still valid", async () => {
    const { token } = await issueToken(OLD, conn, now);
    rememberPreviousSecret(SECRET, OLD);
    try {
      expect((await readToken(SECRET, token, now)).ok).toBe(true);
    } finally {
      rememberPreviousSecret(SECRET, undefined);
    }
  });
});

describe("M6 a single sign-on connection cannot be switched on with every certificate run out, or untied without a fresh confirmation", () => {
  const conn = (o: Partial<SsoConnection> = {}): SsoConnection =>
    ({
      id: "44444444-4444-4444-8444-444444444444",
      slug: "staff",
      name: "Staff",
      kind: "saml",
      service: "other",
      issuer: "https://idp.example.test",
      clientId: "",
      samlSignInUrl: "https://idp.example.test/sso",
      samlCertificates: [makeCertificate("In date").base64],
      samlMetadataUrl: "",
      samlEmailAttribute: "",
      scope: "domains",
      domains: ["staff.example"],
      newPeople: false,
      newType: "learner",
      trustTwoStep: false,
      allowLink: false,
      trustEmails: false,
      anyConfirmedAt: "",
      on: true,
      ...o,
    }) as SsoConnection;
  const expired = () => makeCertificate("Run out", 10, new Date(Date.now() - 30 * 86_400_000)).base64;
  it("M6 a SAML connection whose every certificate has run out: cannot be switched on", () => {
    expect(samlSwitchOnProblem(conn({ samlCertificates: [expired()] }))).toMatch(/run out/);
  });
  it("M6 one with a certificate still in date: can", () => {
    expect(
      samlSwitchOnProblem(conn({ samlCertificates: [expired(), makeCertificate("Good").base64] })),
    ).toBeNull();
  });
  it("M6 one not tied to email domains, without its tick: cannot", () => {
    expect(samlSwitchOnProblem(conn({ scope: "any", domains: [], trustEmails: false }))).not.toBeNull();
  });
  it("M6 an untied connection newly switched on, or with its login service changed: needs a fresh confirmation", () => {
    const untied = conn({ scope: "any", domains: [], trustEmails: true });
    expect(needsConfirmation({ ...untied, on: false }, untied)).toBe(true);
    expect(needsConfirmation(untied, { ...untied, issuer: "https://other-idp.example.test" })).toBe(true);
    expect(needsConfirmation(untied, untied)).toBe(false);
  });
  it("M6 a connection tied to domains: needs none", () => {
    expect(needsConfirmation(undefined, conn())).toBe(false);
  });
});

describe("M9 another system's access token works for 15 minutes, and its key is shown once and kept only as a hash", () => {
  it("M9 a token's life: 15 minutes", () => {
    expect(ACCESS_TOKEN_SECONDS).toBe(15 * 60);
  });
  it("M9 a new key: begins with the key's known start, and the hash kept for it is not the key", async () => {
    const k = await makeKey();
    expect(k.key.startsWith(KEY_START)).toBe(true);
    expect(k.hash).not.toBe(k.key);
    expect(k.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(k.hash).not.toContain(k.key.slice(k.prefix.length + 1));
  });
  it("M9 two new keys: different", async () => {
    expect((await makeKey()).key).not.toBe((await makeKey()).key);
  });
});

describe("M12 a results cursor from another query, address or connection is refused", () => {
  const filters = (o: Partial<ResultsFilters> = {}): ResultsFilters => ({
    courseId: "11111111-1111-4111-8111-111111111111",
    personId: null,
    externalRef: null,
    email: null,
    updatedSince: null,
    ...o,
  });
  const cursorFor = async (connection: string, f: ResultsFilters) =>
    encodeCursor({
      query: await queryFingerprint(connection, "results", f),
      after: "2026-12-07T10:00:00.000000Z",
      id: "22222222-2222-4222-8222-222222222222",
    });
  it("M12 a cursor used with the query it came from: accepted", async () => {
    const cursor = decodeCursor(await cursorFor("conn-a", filters()));
    expect(cursor?.query).toBe(await queryFingerprint("conn-a", "results", filters()));
  });
  it("M12 the same cursor with a different filter, or from another connection: refused", async () => {
    const cursor = decodeCursor(await cursorFor("conn-a", filters()));
    expect(cursor?.query).not.toBe(await queryFingerprint("conn-a", "results", filters({ courseId: null })));
    expect(cursor?.query).not.toBe(await queryFingerprint("conn-b", "results", filters()));
  });
  it("M12 something that is not a cursor: refused", () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor("!!!")).toBeNull();
    expect(isIdempotencyKey("x".repeat(300))).toBe(false);
  });
});

describe("M14 a message from the payment provider is trusted only with a good signature no more than five minutes old", () => {
  const secret = "whsec_rules0123456789abcdef"; // gitleaks:allow
  const body = '{"type":"checkout.session.completed"}';
  const bytes = (s: string) => new TextEncoder().encode(s);
  const now = Date.UTC(2026, 11, 7, 12, 0, 0);
  it("M14 a message with a good signature made now: trusted", async () => {
    const header = await signForTest(body, secret, Math.floor(now / 1000));
    expect(await verifyStripe(bytes(body), header, secret, now)).toEqual({ ok: true });
  });
  it("M14 the same message with its body changed: refused", async () => {
    const header = await signForTest(body, secret, Math.floor(now / 1000));
    expect((await verifyStripe(bytes(`${body} `), header, secret, now)).ok).toBe(false);
  });
  it("M14 a message 6 minutes old: refused", async () => {
    const header = await signForTest(body, secret, Math.floor(now / 1000) - 360);
    expect(await verifyStripe(bytes(body), header, secret, now)).toEqual({ ok: false, reason: "too old" });
  });
  it("M14 a message with no signature: refused", async () => {
    expect(await verifyStripe(bytes(body), null, secret, now)).toEqual({ ok: false, reason: "no signature" });
  });
});

describe("M17 people who arrive by single sign-on are never given an administrator's or a managing user type", () => {
  const custom = [
    {
      key: "type-0000aa01",
      label: "Office manager",
      description: "",
      permissions: ["settings.manage" as const],
    },
    { key: "type-0000aa02", label: "Trainer", description: "", permissions: ["reports.view" as const] },
  ];
  it("M17 the Administrator type chosen for new people: refused", () => {
    expect(newTypeProblem("admin", custom)).not.toBeNull();
  });
  it("M17 one of the organisation's own types that changes settings or manages people: refused", () => {
    expect(newTypeProblem("type-0000aa01", custom)).toMatch(/Office manager/);
  });
  it("M17 the Learner type: accepted", () => {
    expect(newTypeProblem("learner", custom)).toBeNull();
  });
  it("M17 a type that does not exist: refused", () => {
    expect(newTypeProblem("type-0000ffff", custom)).not.toBeNull();
  });
});

describe("M19 a webhook is never sent to an address not on the public internet, or that resolves to one", () => {
  const resolves = (ips: string[]) => async () => ips;
  it("M19 an address in a private range, on this computer, or a cloud service's own internal address: refused", () => {
    for (const ip of ["10.1.2.3", "192.168.0.5", "172.16.4.4", "127.0.0.1", "::1", "169.254.169.254"])
      expect(addressProblem(ip)).not.toBeNull();
  });
  it("M19 a name that means something only inside a network, or with no dot: refused", () => {
    expect(hostProblem("intranet")).not.toBeNull();
    expect(hostProblem("printer.local")).not.toBeNull();
    expect(hostProblem("localhost")).not.toBeNull();
  });
  it("M19 a public name that leads to a private address: refused", async () => {
    expect(
      await checkDestination(
        new URL("https://hr.northwind.co.uk/hook"),
        { allowLocal: false },
        resolves(["10.0.0.7"]),
      ),
    ).toEqual({
      why: "private",
    });
  });
  it("M19 a public address: allowed", async () => {
    expect(
      await checkDestination(
        new URL("https://hr.northwind.co.uk/hook"),
        { allowLocal: false },
        resolves(["8.8.8.8"]),
      ),
    ).toBeNull();
    expect(addressProblem("8.8.8.8")).toBeNull();
  });
});

describe("M21 hosting cost figures come from the providers' own figures or published prices; the forecast from the month's pace", () => {
  const day = (o: Record<string, unknown>) =>
    ({
      day: "2026-11-10",
      provider: "cloudflare",
      plan: "paid",
      usage: {},
      estimated: [],
      charges: null,
      invoices: [],
      problems: [],
      error: null,
      figuresFrom: "2026-11-10",
      readAt: new Date("2026-11-10T12:00:00Z"),
      ...o,
    }) as never;
  it("M21 a provider that gives its own charges: the cost is those charges", () => {
    expect(costOf(day({ charges: { plan: 5, extra: 2.5, source: "billed" } }))).toMatchObject({
      plan: 5,
      extra: 2.5,
      total: 7.5,
      source: "billed",
    });
  });
  it("M21 a provider that gives only usage: the cost is worked out at the published prices, and marked as our estimate", () => {
    expect(costOf(day({ usage: { requests: 1_000 } }))?.source).toBe("estimate");
  });
  it("M21 ten days into a 30-day month with 3 of extra use: the forecast is the plan's price plus 9", () => {
    expect(forecastOf({ plan: 5, extra: 3, total: 8, source: "billed" } as never, "2026-11-10")).toBe(14);
  });
  it("M21 no cost known: no forecast", () => {
    expect(forecastOf(null, "2026-11-10")).toBeNull();
  });
});

describe("M22 a hosting token that can change things, where reading is all that is needed, is refused", () => {
  const token = (names: string[]) => ({
    policies: [{ effect: "allow", permission_groups: names.map((name) => ({ name })) }],
  });
  it("M22 a token that can change things: named as such, and refused", () => {
    expect(writingPermissions(token(["Account Analytics Read", "Workers Scripts Write"]))).toEqual([
      "Workers Scripts Write",
    ]);
  });
  it("M22 a token that can only read: accepted", () => {
    expect(writingPermissions(token(["Account Analytics Read", "Billing Read"]))).toEqual([]);
  });
});
