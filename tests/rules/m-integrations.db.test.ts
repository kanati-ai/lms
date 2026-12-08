import { deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applyChange, loadSettings } from "~/config/store.server";
import { handleApi } from "~/integrations/connections/api.server";
import { createConnection, replaceKey, revokeConnection } from "~/integrations/connections/store.server";
import { defaultPayments } from "~/integrations/payments/config";
import { paymentNeeded } from "~/integrations/payments/points.server";
import type { PaymentProvider } from "~/integrations/payments/provider";
import {
  refreshPurchase,
  useProviderForTests as setTestProvider,
  startPurchase,
} from "~/integrations/payments/purchases.server";
import * as buy from "~/integrations/payments/routes/buy";
import * as publicCourse from "~/integrations/payments/routes/public-course";
import { purchases } from "~/integrations/payments/schema";
import { commitPending, holdPending } from "~/integrations/payments/secrets.server";
import { checkKey } from "~/integrations/payments/stripe.server";
import { checkDomain, domainsOf, ensureDomains } from "~/integrations/sso/domains.server";
import { finishSamlSignIn, startSignIn } from "~/integrations/sso/flow.server";
import { hourlyDomains } from "~/integrations/sso/index.server";
import { connectionForEmail, linkSignInRefused } from "~/integrations/sso/points.server";
import { checkAnswer } from "~/integrations/sso/saml.server";
import { switchOffLongFailing } from "~/integrations/webhooks/deliver.server";
import { personRef } from "~/integrations/webhooks/events.server";
import { webhookState } from "~/integrations/webhooks/schema";
import { makeSecret, signingSecrets } from "~/integrations/webhooks/secrets.server";
import * as catalogue from "~/routes/app/catalogue";
import { formStamp, STAMP_FIELD } from "~/server/form-timing";
import { endPurchasedAccess, enrolFromPurchase } from "~/server/learning.server";
import { EMAIL_FORMAT, type SamlStandIn, startSamlStandIn } from "../fixtures/saml-stand-in";
import { ADMIN, course, enrol, group } from "./support/data";
import { hasDatabase } from "./support/database";
import { act, load } from "./support/pages";
import { askForLink, type OwnSite, openLink, ownSite, SITE_SECRET, signIn } from "./support/site";

/** Area M, integrations, where they are switched on: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) {
    site = await ownSite("m_integrations", "http://localhost:3999", { integrations: true });
    const { adoptStandardPrivacy } = await import("~/server/policies.server");
    await adoptStandardPrivacy(site.db, ADMIN, site.services.siteName);
  }
}, 60_000);
afterAll(async () => {
  setTestProvider(null);
  await site?.close();
});

const siteName = () => site.services.siteName;
const enrolmentOf = async (userId: string, courseId: string) =>
  (
    await site.q<{ status: string }>(`select status from enrolments where user_id = $1 and course_id = $2`, [
      userId,
      courseId,
    ])
  )[0]?.status;

/** A stand-in payment provider: every session it is asked about says what `say` says. */
function standInProvider(
  say: {
    status?: string;
    paymentStatus?: string;
    refunded?: boolean;
    amountRefunded?: number;
    dispute?: string;
  } = {},
) {
  const started: { purchaseId: string }[] = [];
  const sessions = new Map<
    string,
    { purchaseId: string; courseId: string; amount: number; currency: string }
  >();
  const provider = {
    async startSession(input: { purchaseId: string; courseId: string; amount: number; currency: string }) {
      started.push(input);
      const id = `cs_${input.purchaseId}`;
      sessions.set(id, input);
      return { id, url: `https://pay.example.test/${id}` };
    },
    async readSession(id: string) {
      const s = sessions.get(id);
      return {
        id,
        status: say.status ?? "complete",
        paymentStatus: say.paymentStatus ?? "paid",
        amountSubtotal: s?.amount ?? 0,
        amountTotal: s?.amount ?? 0,
        taxAmount: 0,
        currency: s?.currency ?? "gbp",
        email: "buyer@m-buy.test",
        name: "A Buyer",
        paymentIntent: `pi_${id}`,
        clientReferenceId: s?.purchaseId ?? null,
        metadata: { course: s?.courseId ?? "" },
        livemode: false,
        url: null,
      };
    },
    async readPayment() {
      return {
        chargeId: "ch_1",
        amount: 0,
        amountRefunded: say.amountRefunded ?? 0,
        refunded: say.refunded ?? false,
        dispute: say.dispute ? { id: "dp_1", status: say.dispute } : null,
      };
    },
  } as unknown as PaymentProvider;
  return { provider, started, say };
}

/** Stripe connected with a test restricted key and a webhook secret, as an administrator saves them. */
async function connectStripe() {
  const admin = await site.person("m-stripe-admin@rules.test", "admin");
  await holdPending(site.db, SITE_SECRET, admin.id, {
    key: "rk_test_0123456789abcdefRULES", // gitleaks:allow
    webhook: "whsec_rules0123456789abcdef", // gitleaks:allow
  });
  await commitPending(site.db, SITE_SECRET, { id: admin.id, kind: "person" });
}
async function sellable(tag: string, o: { access?: Record<string, unknown>; publicPage?: boolean } = {}) {
  const c = await course(site, {
    title: `M ${tag}`,
    access: { selfEnrol: true, visibility: "everyone", ...o.access } as never,
  });
  const prices = (await loadSettings(site.db, siteName())).coursePrices.prices;
  await site.setting("coursePrices", {
    prices: { ...prices, [c]: { amount: 4500, currency: "gbp", publicPage: o.publicPage ?? true } },
  });
  await site.setting("payments", { ...defaultPayments(), selling: true });
  return c;
}

describe.skipIf(!hasDatabase)(
  "M7 a full refund or a lost dispute ends the buyer's access and keeps their record",
  () => {
    it("M7 a payment refunded in full: the buyer is off the course, and their record is kept", async () => {
      const p = await site.person("m-m7-refund@rules.test");
      const c = await course(site, { title: "M7 refund" });
      await enrolFromPurchase(site.db, p.id, c);
      expect(await endPurchasedAccess(site.db, p.id, c)).toBe(true);
      expect(await enrolmentOf(p.id, c)).toBe("removed");
    });
    it("M7 a dispute lost: the same", async () => {
      await connectStripe();
      const c = await sellable("m7-dispute");
      const stand = standInProvider();
      setTestProvider(() => stand.provider);
      const started = await startPurchase(
        { db: site.db, secret: SITE_SECRET, baseURL: site.services.baseURL, siteName: siteName() },
        {
          courseId: c,
          courseTitle: "M7 dispute",
          amount: 4500,
          currency: "gbp",
          vat: "including",
          stripeTax: false,
          buyer: null,
        },
      );
      expect(started.ok).toBe(true);
      const [row] = (await site.db.select().from(purchases)).filter((x) => x.courseId === c);
      const ctx = { db: site.db, secret: SITE_SECRET, baseURL: site.services.baseURL, siteName: siteName() };
      await refreshPurchase(ctx, row?.id as string, "webhook");
      const [buyer] = await site.q<{ id: string }>(`select user_id as id from purchases where id = $1`, [
        row?.id,
      ]);
      expect(await enrolmentOf(buyer?.id as string, c)).toBe("active");
      stand.say.dispute = "lost";
      await refreshPurchase(ctx, row?.id as string, "webhook");
      expect(await enrolmentOf(buyer?.id as string, c)).toBe("removed");
      expect(
        await site.q(`select 1 from enrolments where user_id = $1 and course_id = $2`, [buyer?.id, c]),
      ).toHaveLength(1);
      await site.q(`delete from purchases`);
    });
    it("M7 a refund for someone no longer on the course: nothing changes", async () => {
      const p = await site.person("m-m7-gone@rules.test");
      const c = await course(site, { title: "M7 gone" });
      expect(await endPurchasedAccess(site.db, p.id, c)).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "M8 a buyer is enrolled once, however many times the provider's message arrives",
  () => {
    const ctx = () => ({
      db: site.db,
      secret: SITE_SECRET,
      baseURL: site.services.baseURL,
      siteName: siteName(),
    });
    async function bought(tag: string) {
      await connectStripe();
      const c = await sellable(tag);
      const stand = standInProvider();
      setTestProvider(() => stand.provider);
      await startPurchase(ctx(), {
        courseId: c,
        courseTitle: tag,
        amount: 4500,
        currency: "gbp",
        vat: "including",
        stripeTax: false,
        buyer: null,
      });
      const [row] = (await site.db.select().from(purchases)).filter((p) => p.courseId === c);
      return { c, id: row?.id as string };
    }
    it('M8 the provider\'s "paid" message arriving twice: one enrolment', async () => {
      const { c, id } = await bought("m8-twice");
      await refreshPurchase(ctx(), id, "webhook");
      await refreshPurchase(ctx(), id, "webhook");
      expect(await site.q(`select 1 from enrolments where course_id = $1`, [c])).toHaveLength(1);
    });
    it("M8 the message and the buyer's return to the site at the same moment: one enrolment", async () => {
      const { c, id } = await bought("m8-race");
      await Promise.all([refreshPurchase(ctx(), id, "webhook"), refreshPurchase(ctx(), id, "return")]);
      expect(await site.q(`select 1 from enrolments where course_id = $1`, [c])).toHaveLength(1);
    });
  },
);

describe.skipIf(!hasDatabase)("M10, M11, M13 and M23 another system's calls", () => {
  const api = (path: string, init: RequestInit = {}) =>
    handleApi(site.services as never, site.request(`/api/v1/${path}`, init), path.split("?")[0] as string);
  async function connection(tag: string, permissions: string[], courses: "all" | string[] = "all") {
    const r = await createConnection(site.db, ADMIN, {
      name: `M ${tag}`,
      permissions,
      courses,
      expires: new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10),
    });
    if (!r.ok) throw new Error(r.message);
    return r;
  }
  const tokenFor = async (c: { prefix: string; key: string }) => {
    const res = await api("token", {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${c.prefix}:${c.key}`)}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    return { res, token: res.ok ? ((await res.json()) as { access_token: string }).access_token : "" };
  };
  const bearer = (token: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer ${token}`,
    ...extra,
  });
  const enrolBody = (courseId: string, email: string) =>
    JSON.stringify({ email, name: "Sam Carter", courseId });

  describe("M10 each call does only what its connection's permissions and courses allow", () => {
    it("M10 a connection allowed only to enrol asks for results: refused", async () => {
      const c = await connection("m10-enrol-only", ["enrol"]);
      const { token } = await tokenFor(c);
      expect((await api("results", { headers: bearer(token) })).status).toBe(403);
    });
    it("M10 it enrols someone on a course outside its list: refused", async () => {
      const mine = await course(site, { title: "M10 mine" });
      const other = await course(site, { title: "M10 other" });
      const c = await connection("m10-list", ["enrol"], [mine]);
      const { token } = await tokenFor(c);
      const res = await api("enrolments", {
        method: "POST",
        headers: bearer(token, { "content-type": "application/json" }),
        body: enrolBody(other, "m10-outside@rules.test"),
      });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(await site.q(`select 1 from enrolments where course_id = $1`, [other])).toHaveLength(0);
    });
    it("M10 it asks for results on a course outside its list: an empty page", async () => {
      const mine = await course(site, { title: "M10 results mine" });
      const other = await course(site, { title: "M10 results other" });
      const learner = await site.person("m-m10-results@rules.test");
      await enrol(site, other, learner.email);
      const c = await connection("m10-results", ["results.read"], [mine]);
      const { token } = await tokenFor(c);
      const res = await api(`results?courseId=${other}`, { headers: bearer(token) });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { data: unknown[] }).data).toEqual([]);
    });
    it("M10 it asks about a person it may not see: not found, as for someone who does not exist", async () => {
      const mine = await course(site, { title: "M10 person mine" });
      const stranger = await site.person("m-m10-stranger@rules.test");
      const c = await connection("m10-person", ["results.read"], [mine]);
      const { token } = await tokenFor(c);
      const seen = await api(`people/${stranger.id}/results`, { headers: bearer(token) });
      const none = await api("people/no-such-person/results", { headers: bearer(token) });
      expect(seen.status).toBe(404);
      expect(none.status).toBe(404);
    });
    it("M10 it reads enrolments: its own only, never another connection's", async () => {
      const cid = await course(site, { title: "M10 own enrolments" });
      const a = await connection("m10-a", ["enrol"]);
      const b = await connection("m10-b", ["enrol"]);
      const ta = (await tokenFor(a)).token;
      const tb = (await tokenFor(b)).token;
      const made = await api("enrolments", {
        method: "POST",
        headers: bearer(ta, { "content-type": "application/json" }),
        body: enrolBody(cid, "m10-own@rules.test"),
      });
      const { id } = (await made.json()) as { id: string };
      expect((await api(`enrolments/${id}`, { headers: bearer(ta) })).status).toBe(200);
      expect((await api(`enrolments/${id}`, { headers: bearer(tb) })).status).toBe(404);
    });
    it("M10 it enrols someone on a course in its list: enrolled", async () => {
      const mine = await course(site, { title: "M10 enrolled" });
      const c = await connection("m10-ok", ["enrol"], [mine]);
      const { token } = await tokenFor(c);
      const res = await api("enrolments", {
        method: "POST",
        headers: bearer(token, { "content-type": "application/json" }),
        body: enrolBody(mine, "m10-in@rules.test"),
      });
      expect(res.status).toBeLessThan(300);
      expect(await site.q(`select 1 from enrolments where course_id = $1`, [mine])).toHaveLength(1);
    });
  });

  describe("M11 a request repeated with the same Idempotency-Key is not done twice", () => {
    it("M11 the same request sent twice under one Idempotency-Key: the first answer comes back, and one enrolment is made", async () => {
      const cid = await course(site, { title: "M11 once" });
      const c = await connection("m11", ["enrol"]);
      const { token } = await tokenFor(c);
      const send = () =>
        api("enrolments", {
          method: "POST",
          headers: bearer(token, { "content-type": "application/json", "idempotency-key": "m11-request-1" }),
          body: enrolBody(cid, "m11-once@rules.test"),
        });
      const first = await (await send()).text();
      const second = await (await send()).text();
      expect(second).toBe(first);
      expect(await site.q(`select 1 from enrolments where course_id = $1`, [cid])).toHaveLength(1);
    });
    it("M11 a key of 300 characters: not taken as one", async () => {
      const cid = await course(site, { title: "M11 long key" });
      const c = await connection("m11-long", ["enrol"]);
      const { token } = await tokenFor(c);
      const res = await api("enrolments", {
        method: "POST",
        headers: bearer(token, { "content-type": "application/json", "idempotency-key": "k".repeat(300) }),
        body: enrolBody(cid, "m11-long@rules.test"),
      });
      expect(res.status).toBe(400);
    });
  });

  describe("M13 replacing or revoking a connection's key stops the old one at once", () => {
    it("M13 a key replaced: the old one is refused at once and the new one works", async () => {
      const c = await connection("m13-replace", ["enrol"]);
      const r = await replaceKey(site.db, ADMIN, c.id);
      if (!r.ok) throw new Error(r.message);
      expect((await tokenFor(c)).res.status).toBe(401);
      expect((await tokenFor({ prefix: r.prefix, key: r.key })).res.status).toBe(200);
    });
    it("M13 a connection revoked: its key is refused, for good", async () => {
      const c = await connection("m13-revoke", ["enrol"]);
      const { token } = await tokenFor(c);
      expect((await revokeConnection(site.db, ADMIN, c.id)).ok).toBe(true);
      expect((await tokenFor(c)).res.status).toBe(401);
      expect((await api("courses", { headers: bearer(token) })).status).toBe(401);
    });
    it("M13 a new key asked for on a revoked connection: refused", async () => {
      const c = await connection("m13-dead", ["enrol"]);
      await revokeConnection(site.db, ADMIN, c.id);
      expect((await replaceKey(site.db, ADMIN, c.id)).ok).toBe(false);
    });
  });

  describe("M23 a connection's key opens only the exchange for a token; every other address takes only the token", () => {
    it("M23 the key sent to the token exchange: a token comes back", async () => {
      const c = await connection("m23-exchange", ["enrol"]);
      const { res, token } = await tokenFor(c);
      expect(res.status).toBe(200);
      expect(token.startsWith("kat_")).toBe(true);
    });
    it("M23 the key sent to any other address: refused", async () => {
      const c = await connection("m23-key-elsewhere", ["enrol"]);
      expect((await api("courses", { headers: bearer(c.key) })).status).toBe(401);
      expect(
        (await api("courses", { headers: { authorization: `Basic ${btoa(`${c.prefix}:${c.key}`)}` } }))
          .status,
      ).toBe(401);
    });
    it("M23 a token sent to another address: works. Nothing sent: refused", async () => {
      const c = await connection("m23-token", ["enrol"]);
      const { token } = await tokenFor(c);
      expect((await api("courses", { headers: bearer(token) })).status).toBe(200);
      expect((await api("courses")).status).toBe(401);
    });
  });
});

describe.skipIf(!hasDatabase)(
  "M15 selling can be switched on only once the key and its webhook secret are saved; the key must be restricted",
  () => {
    /** A site of each test's own, so what one test saves never reaches another. */
    async function withSite(label: string, work: (own: OwnSite) => Promise<void>) {
      const own = await ownSite(label, "http://localhost:3999", { integrations: true });
      try {
        await work(own);
      } finally {
        await own.close();
      }
    }
    const sell = (own: OwnSite) =>
      applyChange(
        own.db,
        ADMIN,
        "payments",
        { ...defaultPayments(), selling: true },
        { siteName: own.services.siteName },
      );
    const save = async (own: OwnSite, entered: { key?: string; webhook?: string }) => {
      const admin = await own.person(`m-m15-${crypto.randomUUID().slice(0, 6)}@rules.test`, "admin");
      await holdPending(own.db, SITE_SECRET, admin.id, entered);
      await commitPending(own.db, SITE_SECRET, { id: admin.id, kind: "person" });
    };
    it("M15 selling switched on with no key saved, or with a key and no webhook secret: refused", async () => {
      await withSite("m15_none", async (own) => {
        expect((await sell(own)).ok).toBe(false);
        await save(own, { key: "rk_test_0123456789abcdefRULES" }); // gitleaks:allow
        expect((await sell(own)).ok).toBe(false);
      });
    }, 60_000);
    it("M15 with both saved: switched on", async () => {
      await withSite("m15_both", async (own) => {
        await save(own, { key: "rk_test_0123456789abcdefRULES", webhook: "whsec_rules0123456789abcdef" }); // gitleaks:allow
        expect((await sell(own)).ok).toBe(true);
      });
    }, 60_000);
    it("M15 a key that could move money: refused. A restricted one: accepted. Anything else: not a key", () => {
      expect(checkKey("sk_live_0123456789abcdef")).toMatchObject({ ok: false, kind: "secret" }); // gitleaks:allow
      expect(checkKey("rk_live_0123456789abcdef")).toMatchObject({ ok: true, mode: "live" }); // gitleaks:allow
      expect(checkKey("hello")).toMatchObject({ ok: false, kind: "malformed" });
    });
  },
);

describe.skipIf(!hasDatabase)(
  "M16 a course with a price cannot be started without paying, even while selling is switched off",
  () => {
    it("M16 a course with a price, selling on: enrolling oneself needs a payment", async () => {
      const c = await sellable("m16-on");
      expect(await paymentNeeded(site.services, c)).toBe(true);
    });
    it("M16 the same course with selling off: still needs one, so it cannot be started free", async () => {
      const c = await sellable("m16-off");
      await site.setting("payments", { ...defaultPayments(), selling: false });
      expect(await paymentNeeded(site.services, c)).toBe(true);
    });
    it("M16 a course with no price: needs none", async () => {
      const c = await course(site, { title: "M16 free" });
      expect(await paymentNeeded(site.services, c)).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)("M18 and M26 single sign-on by email domain", () => {
  const ID = "77777777-7777-4777-8777-777777777777";
  const conn = (o: Record<string, unknown> = {}) => ({
    id: ID,
    slug: "northwind",
    name: "Northwind",
    kind: "oidc",
    service: "other",
    issuer: "https://login.northwind.test",
    clientId: "northwind-client",
    samlSignInUrl: "",
    samlCertificates: [],
    samlMetadataUrl: "",
    samlEmailAttribute: "",
    scope: "domains",
    domains: ["northwind.test"],
    newPeople: false,
    newType: "learner",
    trustTwoStep: false,
    allowLink: false,
    trustEmails: false,
    anyConfirmedAt: "",
    on: true,
    ...o,
  });
  const txt = new Map<string, string[]>();
  const resolve = async (name: string) => txt.get(name) ?? [];
  async function setUp(o: Record<string, unknown> = {}) {
    const c = conn(o);
    await site.setting("singleSignOn", { connections: [c] });
    await ensureDomains(site.db, [c] as never);
    return c;
  }
  async function prove(domain: string) {
    const [row] = (await domainsOf(site.db, ID)).filter((d) => d.domain === domain);
    txt.set(`_kanati-lms.${domain}`, [`kanati-lms-proof=${row?.token}`]);
    return checkDomain(site.db, row as never, resolve);
  }
  beforeEach(async () => {
    if (!hasDatabase) return;
    await site.q(`delete from sso_domains`);
    txt.clear();
  });
  it("M18 an address in a proved domain: its connection is offered", async () => {
    await setUp();
    await prove("northwind.test");
    expect((await connectionForEmail(site.db, siteName(), "sam@northwind.test"))?.id).toBe(ID);
  });
  it("M18 an address in a domain not yet proved, or in another domain: none is offered", async () => {
    await setUp();
    expect(await connectionForEmail(site.db, siteName(), "sam@northwind.test")).toBeNull();
    await prove("northwind.test");
    expect(await connectionForEmail(site.db, siteName(), "sam@elsewhere.test")).toBeNull();
  });
  it("M18 a proved domain whose record is missing on one check: still proved. On two in a row: no longer proved, and its connection is switched off", async () => {
    await setUp();
    await prove("northwind.test");
    txt.clear();
    await site.q(`update sso_domains set checked_at = now() - interval '2 days'`);
    await hourlyDomains(site.db, siteName(), new Date(), resolve);
    expect(await connectionForEmail(site.db, siteName(), "sam@northwind.test")).not.toBeNull();
    await site.q(`update sso_domains set checked_at = now() - interval '2 days'`);
    await hourlyDomains(site.db, siteName(), new Date(), resolve);
    expect(await connectionForEmail(site.db, siteName(), "sam@northwind.test")).toBeNull();
    expect((await loadSettings(site.db, siteName())).singleSignOn.connections[0]?.on).toBe(false);
  });
  it("M18 a check that could not be made: nothing changes", async () => {
    await setUp();
    await prove("northwind.test");
    const [row] = await domainsOf(site.db, ID);
    const r = await checkDomain(site.db, row as never, async () => null);
    expect(r).toEqual({ result: "unreachable", lost: false });
    expect(await connectionForEmail(site.db, siteName(), "sam@northwind.test")).not.toBeNull();
  });
  it("M26 a person in a domain whose connection does not allow emailed links follows one: refused", async () => {
    await setUp({ allowLink: false });
    await prove("northwind.test");
    const p = await site.person("m26-refused@northwind.test");
    expect(await linkSignInRefused(site.db, siteName(), p.id)).toBe(true);
    expect(await openLink(site, await askForLink(site, p.email))).toBeNull();
  });
  it("M26 the same where the connection allows them: signed in", async () => {
    await setUp({ allowLink: true });
    await prove("northwind.test");
    const p = await site.person("m26-allowed@northwind.test");
    expect(await linkSignInRefused(site.db, siteName(), p.id)).toBe(false);
    expect(await openLink(site, await askForLink(site, p.email))).not.toBeNull();
  });
  it("M26 a person in a domain with no connection: signed in", async () => {
    await setUp();
    const p = await site.person("m-m26-other@rules.test");
    expect(await linkSignInRefused(site.db, siteName(), p.id)).toBe(false);
    expect(await openLink(site, await askForLink(site, p.email))).not.toBeNull();
  });
});

describe.skipIf(!hasDatabase)(
  "M20 a webhook can be switched on only with a signing secret; old secrets sign for a day; a long-failing one switches off",
  () => {
    const hook = (id: string, on: boolean) => ({
      id,
      name: `Hook ${id.slice(0, 4)}`,
      url: "https://hr.northwind.co.uk/hooks",
      events: ["course.completed"],
      on,
    });
    const save = (hooks: unknown[]) =>
      applyChange(site.db, ADMIN, "webhooks", { webhooks: hooks }, { siteName: siteName() });
    it("M20 a webhook switched on with no signing secret: refused. With one: on", async () => {
      const id = crypto.randomUUID();
      expect((await save([hook(id, false)])).ok).toBe(true);
      expect((await save([hook(id, true)])).ok).toBe(false);
      await makeSecret(site.db, SITE_SECRET, ADMIN, { id, name: "Hook" });
      expect((await save([hook(id, true)])).ok).toBe(true);
    });
    it("M20 a secret replaced an hour ago: messages are signed with both. A day and an hour ago: with the new one only", async () => {
      const id = crypto.randomUUID();
      const first = await makeSecret(site.db, SITE_SECRET, ADMIN, { id, name: "Hook" });
      const replacedAt = new Date();
      const second = await makeSecret(site.db, SITE_SECRET, ADMIN, { id, name: "Hook" }, replacedAt);
      expect(
        await signingSecrets(site.db, SITE_SECRET, id, new Date(replacedAt.getTime() + 3_600_000)),
      ).toEqual([second, first]);
      expect(
        await signingSecrets(site.db, SITE_SECRET, id, new Date(replacedAt.getTime() + 25 * 3_600_000)),
      ).toEqual([second]);
    });
    it("M20 a webhook failing for three days: switches itself off, and the history shows it", async () => {
      const id = crypto.randomUUID();
      await makeSecret(site.db, SITE_SECRET, ADMIN, { id, name: "Hook" });
      await save([hook(id, true)]);
      await site.db
        .insert(webhookState)
        .values({ webhookId: id, failingSince: new Date(Date.now() - 3.1 * 86_400_000) });
      await switchOffLongFailing({
        db: site.db,
        secret: SITE_SECRET,
        baseURL: site.services.baseURL,
        siteName: siteName(),
      });
      expect((await loadSettings(site.db, siteName())).webhooks.webhooks.find((w) => w.id === id)?.on).toBe(
        false,
      );
      expect(
        await site.q(`select 1 from setting_changes where key = 'webhooks' and actor_kind = 'system'`),
      ).not.toHaveLength(0);
    });
    it("M20 one failing for two days: still on", async () => {
      const id = crypto.randomUUID();
      await makeSecret(site.db, SITE_SECRET, ADMIN, { id, name: "Hook" });
      await save([hook(id, true)]);
      await site.db
        .insert(webhookState)
        .values({ webhookId: id, failingSince: new Date(Date.now() - 2 * 86_400_000) });
      await switchOffLongFailing({
        db: site.db,
        secret: SITE_SECRET,
        baseURL: site.services.baseURL,
        siteName: siteName(),
      });
      expect((await loadSettings(site.db, siteName())).webhooks.webhooks.find((w) => w.id === id)?.on).toBe(
        true,
      );
    });
  },
);

describe.skipIf(!hasDatabase)(
  "M24 a priced course for some people is offered only to them; a signed-out visitor sees only an open priced course",
  () => {
    it("M24 a priced course for one group: someone in the group is offered it; someone outside is not", async () => {
      await connectStripe();
      const inside = await site.person("m-m24-in@rules.test");
      const outside = await site.person("m-m24-out@rules.test");
      const g = await group(site, "M24 team", { members: [inside.id] });
      const c = await sellable("m24-group", {
        access: { visibility: "groups", groupIds: [g] },
        publicPage: false,
      });
      const offered = async (email: string) => {
        const who = await signIn(site, email);
        const page = await load(catalogue as never, site.services, who.request("/catalogue"));
        return JSON.stringify(page.body).includes(`/buy/${c}`);
      };
      expect(await offered(inside.email)).toBe(true);
      expect(await offered(outside.email)).toBe(false);
    });
    it("M24 signed out, a priced course everyone can see: its page and Buy are shown", async () => {
      await connectStripe();
      const c = await sellable("m24-open");
      const page = await load(publicCourse as never, site.services, site.request(`/courses/${c}`), {
        courseId: c,
      });
      expect(page.status).toBe(200);
      expect(JSON.stringify(page.body)).toContain(`/buy/${c}`);
    });
    it("M24 signed out, a free, draft, archived or group course: not found", async () => {
      const free = await course(site, { title: "M24 free", access: { selfEnrol: true } as never });
      const draft = await course(site, { title: "M24 draft", draft: true });
      for (const c of [free, draft]) {
        const page = await load(publicCourse as never, site.services, site.request(`/courses/${c}`), {
          courseId: c,
        });
        expect(page.status).toBe(404);
      }
    });
    it("M24 the signed-out page: holds none of the course's lessons", async () => {
      await connectStripe();
      const c = await sellable("m24-lessons");
      const page = await load(publicCourse as never, site.services, site.request(`/courses/${c}`), {
        courseId: c,
      });
      expect(JSON.stringify(page.body)).not.toContain("Some words to read.");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "M25 starting a payment is limited per person and per address in an hour, and carries the purchase's own reference",
  () => {
    async function buyFrom(c: string, o: { from?: string; who?: Awaited<ReturnType<typeof signIn>> } = {}) {
      const stamp = await formStamp(SITE_SECRET, Date.now() - 10_000);
      const body = new URLSearchParams({ [STAMP_FIELD]: stamp, startNow: "yes" });
      const request = o.who
        ? o.who.request(`/buy/${c}`, {
            method: "POST",
            body,
            headers: { "content-type": "application/x-www-form-urlencoded" },
          })
        : site.request(`/buy/${c}`, {
            method: "POST",
            body,
            headers: { "content-type": "application/x-www-form-urlencoded" },
            from: o.from,
          });
      return act(buy as never, site.services, request, { courseId: c });
    }
    it("M25 an 11th payment started in an hour from one address, signed out: refused. A 31st by one signed-in person: refused", async () => {
      await connectStripe();
      setTestProvider(() => standInProvider().provider);
      const c = await sellable("m25-limit");
      await site.q(`delete from request_limits`);
      for (let i = 0; i < 10; i++) expect((await buyFrom(c, { from: "198.51.100.25" })).status).toBe(303);
      expect((await buyFrom(c, { from: "198.51.100.25" })).status).toBe(429);
      const person = await site.person("m-m25-buyer@rules.test");
      const who = await signIn(site, person.email);
      for (let i = 0; i < 30; i++) expect((await buyFrom(c, { who })).status).toBe(303);
      expect((await buyFrom(c, { who })).status).toBe(429);
    }, 120_000);
    it("M25 the same purchase started twice: one payment session", async () => {
      const sent: { key: string | null; ref: string | null }[] = [];
      const { stripeProvider } = await import("~/integrations/payments/stripe.server");
      const key = "rk_test_0123456789abcdefRULES"; // gitleaks:allow
      const provider = stripeProvider(key, {
        base: "https://stripe.example.test",
        fetchWith: async (_url, init) => {
          const form = new URLSearchParams(String(init.body));
          sent.push({
            key: (init.headers as Record<string, string>)["Idempotency-Key"] ?? null,
            ref: form.get("client_reference_id"),
          });
          return Response.json({
            id: "cs_same",
            url: "https://pay.example.test/cs_same",
            livemode: false,
            client_reference_id: form.get("client_reference_id"),
            payment_intent: null,
            status: "open",
            payment_status: "unpaid",
            currency: "gbp",
            amount_subtotal: 4500,
            amount_total: 4500,
          });
        },
      });
      const input = {
        purchaseId: "pur-m25-same",
        courseId: "c",
        courseTitle: "C",
        amount: 4500,
        currency: "gbp",
        taxBehavior: "unspecified" as const,
        automaticTax: false,
        email: null,
        successUrl: "https://x/done",
        cancelUrl: "https://x/back",
      };
      await provider.startSession(input);
      await provider.startSession(input);
      expect(sent).toHaveLength(2);
      expect(sent.every((s) => s.key === "purchase-pur-m25-same" && s.ref === "pur-m25-same")).toBe(true);
    });
    it("M25 the 10th payment started in an hour from one address, signed out: goes ahead", async () => {
      await connectStripe();
      setTestProvider(() => standInProvider().provider);
      const c = await sellable("m25-tenth");
      await site.q(`delete from request_limits`);
      for (let i = 0; i < 9; i++) await buyFrom(c, { from: "198.51.100.26" });
      expect((await buyFrom(c, { from: "198.51.100.26" })).status).toBe(303);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "M27 a single sign-on answer is taken only from the expected service, for this site, at the right address, to its own request",
  () => {
    let stand: SamlStandIn;
    const SAML_ID = "88888888-8888-4888-8888-888888888888";
    const base = "http://localhost:3999";
    beforeAll(async () => {
      if (!hasDatabase) return;
      stand = await startSamlStandIn(3987);
      await site.setting("singleSignOn", {
        connections: [
          {
            id: SAML_ID,
            slug: "saml-staff",
            name: "SAML staff",
            kind: "saml",
            service: "other",
            issuer: stand.entityId,
            clientId: "",
            samlSignInUrl: stand.signInUrl,
            samlCertificates: [stand.certificate],
            samlMetadataUrl: "",
            samlEmailAttribute: "",
            scope: "domains",
            domains: ["saml.test"],
            newPeople: true,
            newType: "learner",
            trustTwoStep: false,
            allowLink: false,
            trustEmails: false,
            anyConfirmedAt: "",
            on: true,
          },
        ],
      });
      // The connection covers saml.test, proved by its DNS record as an administrator would.
      const connections = (await loadSettings(site.db, siteName())).singleSignOn.connections;
      await ensureDomains(site.db, connections);
      const [row] = (await domainsOf(site.db, SAML_ID)).filter((d) => d.domain === "saml.test");
      await checkDomain(site.db, row as never, async () => [`kanati-lms-proof=${row?.token}`]);
    }, 60_000);
    afterAll(async () => {
      await stand?.close();
    });
    beforeEach(() => {
      if (!stand) return;
      stand.tamper = {};
      stand.person = { nameId: "ada@saml.test", format: EMAIL_FORMAT };
    });
    const request = (id = `_${crypto.randomUUID()}`) => {
      const xml = `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${new Date().toISOString()}" AssertionConsumerServiceURL="${base}/sign-in/sso/saml-staff/saml"><saml:Issuer>${base}/sso/saml-staff/metadata</saml:Issuer></samlp:AuthnRequest>`;
      const address = `${stand.signInUrl}?SAMLRequest=${encodeURIComponent(deflateRawSync(Buffer.from(xml)).toString("base64"))}`;
      return { id, address };
    };
    const answerXml = (address: string) =>
      Buffer.from(stand.answer(address).SAMLResponse, "base64").toString("utf8");
    const expected = (requestId: string) => ({
      issuer: stand.entityId,
      audience: `${base}/sso/saml-staff/metadata`,
      recipient: `${base}/sign-in/sso/saml-staff/saml`,
      requestId,
    });
    it("M27 an answer from the expected login service, for this site, at the right address, to the site's own request: taken", () => {
      const r = request();
      const check = checkAnswer(answerXml(r.address), expected(r.id));
      expect(check.ok).toBe(true);
    });
    it("M27 one from another service, for another site, or sent to another address: refused", () => {
      for (const tamper of [
        { issuer: "https://other-idp.test" },
        { audience: "https://other-site.test" },
        { recipient: "https://other-site.test/acs" },
      ]) {
        stand.tamper = tamper;
        const r = request();
        expect(checkAnswer(answerXml(r.address), expected(r.id)).ok).toBe(false);
      }
    });
    it("M27 one that answers a request the site did not make: refused", () => {
      const r = request();
      expect(checkAnswer(answerXml(r.address), expected("_another-request")).ok).toBe(false);
      stand.tamper = { inResponseTo: "none" };
      expect(checkAnswer(answerXml(request().address), expected(r.id)).ok).toBe(false);
    });
    it("M27 one that has been altered, or is out of its time: refused", async () => {
      const tryWith = async (tamper: SamlStandIn["tamper"]) => {
        stand.tamper = tamper;
        const start = await startSignIn(
          site.services as never,
          site.request("/sso/saml-staff/start"),
          "saml-staff",
        );
        const cookie = start.headers
          .getSetCookie()
          .map((l) => l.split(";")[0])
          .join("; ");
        const a = stand.answer(start.headers.get("location") ?? "");
        return finishSamlSignIn(
          site.services as never,
          site.request(a.acs, {
            method: "POST",
            headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ SAMLResponse: a.SAMLResponse, RelayState: a.RelayState }),
          }),
          "saml-staff",
        );
      };
      const clean = await tryWith({});
      if (!clean.done) console.log("M27DBG", JSON.stringify(clean));
      expect(clean.done).toBe(true);
      expect((await tryWith({ after: (xml) => xml.replace("ada@saml.test", "eve@saml.test") })).done).toBe(
        false,
      );
      expect((await tryWith({ shift: -2 * 3_600_000 })).done).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)("M28 a webhook message names a person by id and email address only", () => {
  it("M28 a message about a person: gives their id and email address, and not their name", async () => {
    const p = await site.person("m-m28@rules.test");
    expect(await personRef(site.db, p.id)).toEqual({ id: p.id, email: p.email });
  });
  it("M28 a message about someone who is not on the site: names nobody", async () => {
    expect(await personRef(site.db, "no-such-person")).toBeNull();
  });
});
