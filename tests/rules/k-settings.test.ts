import { afterEach, describe, expect, it, vi } from "vitest";
import { textOn } from "~/config/accent";
import { fullChanges } from "~/config/claude-settings";
import { contrastRatio } from "~/config/contrast";
import { schemeProblem } from "~/config/course-look";
import { defaultHelp, describeHelpChange, helpSchema } from "~/config/help";
import { videoFor } from "~/config/help-videos";
import { defaultSettings, diffSection, settingsSchema, upgradeStored } from "~/config/model";
import { numberProblem, readNumber } from "~/config/number-field";
import { HOME_TOUR, SETTINGS_TOUR } from "~/config/role-tours";
import { readabilityProblem, shownRatio } from "~/config/skins";
import { mayTakeTour, offerTour, type TourPerson } from "~/config/tour-offer";
import { endOfDayInLondon, keyEndProblem } from "~/lib/key-dates";
import { releaseMark } from "~/server/app-version";
import { canonicalRedirect } from "~/server/canonical";
import { formStamp, formTiming } from "~/server/form-timing";
import { isAdditive } from "~/server/migration-safety";
import { typedAddressProblem } from "~/server/outgoing";
import { clientAddress, UNKNOWN_ADDRESS } from "~/server/rate-limit.server";
import { databaseEncryptionProblem, readinessProblems, unsafeSecret } from "~/server/readiness";
import { defaultsFor } from "~/server/response-defaults";
import { securityHeaders } from "~/server/security";
import { httpsTarget, trustedClientAddress } from "../../server/hardening";
import { lastResortHandler, UNEXPECTED } from "../../server/logging";

/** Area K, settings, safety of the site and its history: the rules that need no database (docs/testing/rules.json). */

const SECRET = "k-rules-secret-0123456789abcdefghijklmnopqrstuvwxyzAB"; // gitleaks:allow
afterEach(() => vi.restoreAllMocks());

describe("K1 every setting is checked against the one model, and stored sign-in times above the limits are brought within them", () => {
  const site = () => structuredClone(defaultSettings("Rules site").site);
  it("K1 a section with every value in its right form: accepted", () => {
    expect(
      settingsSchema.site.safeParse({
        ...site(),
        name: "Plumbing Academy",
        supportEmail: "help@example.org",
      }).success,
    ).toBe(true);
  });
  it("K1 a site name left empty, or a support address that is not one: refused, saying which", () => {
    const empty = settingsSchema.site.safeParse({ ...site(), name: "  " });
    expect(empty.success).toBe(false);
    expect(empty.error?.issues[0]?.path).toEqual(["name"]);
    const bad = settingsSchema.site.safeParse({ ...site(), supportEmail: "not an address" });
    expect(bad.error?.issues[0]?.path).toEqual(["supportEmail"]);
  });
  it("K1 a value of the wrong kind: refused", () => {
    expect(settingsSchema.site.safeParse({ ...site(), updateCheck: "yes" }).success).toBe(false);
    const stored = upgradeStored("sessions", { learnerDays: 99_999, staffIdleMinutes: null });
    expect(stored.learnerDays).toBeLessThan(99_999);
    expect(stored.staffIdleMinutes).not.toBeNull();
  });
});

describe("K2 a preview of a change lists exactly the values that would differ", () => {
  const before = defaultSettings("Rules site");
  it("K2 one value changed: that value alone is listed, with what it was and what it would be", () => {
    const changes = diffSection("site", before.site, { ...before.site, name: "Plumbing Academy" });
    expect(changes).toEqual([
      { field: "name", label: expect.any(String), before: "Rules site", after: "Plumbing Academy" },
    ]);
  });
  it("K2 nothing changed: nothing is listed", () => {
    expect(diffSection("site", before.site, structuredClone(before.site))).toEqual([]);
    expect(fullChanges("site", before.site, structuredClone(before.site))).toEqual([]);
  });
  it("K2 a value inside a group changed: listed on its own row. A list changed: shown whole, before and after", () => {
    const after = structuredClone(before.sessions);
    after.linkMinutes = after.linkMinutes === 5 ? 6 : 5;
    after.domains = ["example.org", "northwind.co.uk"];
    const rows = fullChanges("sessions", before.sessions, after);
    expect(rows).toHaveLength(2);
    const list = rows.find((r) => r.after.join(" ").includes("northwind.co.uk"));
    expect(list?.after.join(" ")).toContain("example.org");
  });
});

describe("K3 a number typed into a setting is kept only within its rule", () => {
  const rule = { min: 1, max: 10 };
  it('K3 "5" in a box for 1 to 10: kept', () => {
    expect(readNumber("5", rule)).toEqual({ ok: true, value: 5 });
  });
  it('K3 "0", "11" or "2.5" in the same box: refused, saying the rule and what the setting stays at', () => {
    for (const typed of ["0", "11", "2.5"]) expect(readNumber(typed, rule).ok).toBe(false);
    const words = numberProblem("11", rule, 4);
    expect(words).toMatch(/1 to 10/);
    expect(words).toMatch(/stays at 4/);
  });
  it('K3 a box that takes halves: "2.5" is kept', () => {
    expect(readNumber("2.5", { ...rule, step: 0.5 })).toEqual({ ok: true, value: 2.5 });
  });
  it("K3 an empty box that may be empty: kept as empty. One that may not: refused", () => {
    expect(readNumber("", { ...rule, empty: "for no limit" })).toEqual({ ok: true, value: null });
    expect(readNumber("", rule).ok).toBe(false);
  });
});

describe("K4 a site refuses to go live without https, with a weak secret, or with an unencrypted database connection", () => {
  // A made-up value shaped like a real random secret, with no words in it.
  const RANDOM = "q7Vx2LmN9pR4tY8wZ1cB6dF3gH5jK0sAe2Wu"; // gitleaks:allow
  const live = {
    production: true,
    baseURL: "https://lms.northwind.co.uk",
    secret: RANDOM,
    emailConfigured: true,
  };
  it("K4 a live site at an http address: stopped, saying so", () => {
    expect(readinessProblems({ ...live, baseURL: "http://lms.northwind.co.uk" }).join(" ")).toMatch(/https/);
  });
  it("K4 a secret under 32 characters: stopped", () => {
    expect(readinessProblems({ ...live, secret: "short-secret-123" }).join(" ")).toMatch(/32/);
  });
  it("K4 a known example secret, or one made of a few repeated characters: stopped", () => {
    expect(unsafeSecret("better-auth-secret-12345678901234567890")).toBe(true);
    expect(unsafeSecret("abababababababababababababababababab")).toBe(true);
    expect(readinessProblems({ ...live, secret: "a".repeat(40) }).length).toBeGreaterThan(0);
  });
  it("K4 a database on another machine without an encrypted connection: stopped. One on this computer: allowed", () => {
    expect(databaseEncryptionProblem("postgres://lms:pw@db.northwind.co.uk:5432/lms")).not.toBeNull();
    expect(
      databaseEncryptionProblem("postgres://lms:pw@db.northwind.co.uk:5432/lms?sslmode=verify-full"),
    ).toBeNull();
    expect(databaseEncryptionProblem("postgres://lms:pw@localhost:5432/lms")).toBeNull();
  });
  it("K4 everything in order: nothing is listed", () => {
    expect(readinessProblems(live)).toEqual([]);
  });
});

describe("K5 every answer carries the security headers, and a page's scripts run only with that page's one-off code", () => {
  it("K5 every answer: tells the browser not to guess file types, not to be framed by other sites, and how much to say of where it came from", () => {
    const h = securityHeaders({ production: false });
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBeTruthy();
  });
  it("K5 a live site: also tells the browser to use https only", () => {
    expect(securityHeaders({ production: true })["Strict-Transport-Security"]).toMatch(/max-age=/);
    expect(securityHeaders({ production: false })["Strict-Transport-Security"]).toBeUndefined();
  });
  it("K5 a page's script rule: names that page's one-off code and no other inline script", () => {
    const csp = securityHeaders({ production: true, nonce: "abc123" })["Content-Security-Policy"] as string;
    const scripts = csp.split("; ").find((d) => d.startsWith("script-src")) as string;
    expect(scripts).toBe("script-src 'self' 'nonce-abc123'");
    expect(scripts).not.toMatch(/unsafe-inline/);
  });
  it("K5 a course preview shown inside the site's own page: may be framed by the site, and by nothing else", () => {
    const h = securityHeaders({ production: true, selfFrame: true });
    expect(h["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'self'");
  });
  it("K5 an answer with no caching rule: marked not to be stored. An answer for programs: marked as a download", () => {
    expect(defaultsFor(new Headers({ "Content-Type": "text/html" }), "/home")["Cache-Control"]).toBe(
      "no-store",
    );
    expect(
      defaultsFor(new Headers({ "Content-Type": "application/json" }), "/api/v1/courses")[
        "Content-Disposition"
      ],
    ).toMatch(/^attachment/);
  });
});

describe("K6 a request to any address but the site's own is sent on to the site's own", () => {
  const base = "https://lms.northwind.co.uk";
  it("K6 a request at an earlier address of the site: sent on, for good, to the same page at the site's own", () => {
    const r = canonicalRedirect(new Request("https://old.workers.dev/courses/1?tab=a"), base);
    expect(r?.status).toBe(301);
    expect(r?.headers.get("Location")).toBe(`${base}/courses/1?tab=a`);
  });
  it("K6 a request at the site's own address: left alone", () => {
    expect(canonicalRedirect(new Request(`${base}/home`), base)).toBeNull();
  });
  it("K6 a path written to look like another site: still lands on the site's own address", () => {
    const r = canonicalRedirect(new Request("https://old.workers.dev//evil.example.org/x"), base);
    expect(new URL(r?.headers.get("Location") as string).host).toBe("lms.northwind.co.uk");
  });
});

describe("K7 a key's end date must not have passed and be at most two years ahead; it stops at the end of that day, UK time", () => {
  const now = new Date("2026-12-07T15:00:00Z");
  const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  it("K7 today as the end date: accepted, and the key works until the end of today. Yesterday: refused", () => {
    expect(keyEndProblem(day(0), now)).toBeNull();
    expect(endOfDayInLondon(day(0)).toISOString()).toBe("2026-12-07T23:59:59.000Z");
    expect(keyEndProblem(day(-1), now)).not.toBeNull();
  });
  it("K7 a date more than two years ahead: refused", () => {
    expect(keyEndProblem(day(740), now)).not.toBeNull();
  });
  it("K7 something that is not a date: refused", () => {
    expect(keyEndProblem("next year", now)).not.toBeNull();
  });
  it("K7 a key ending on 30 June: stops at the last second of 30 June in London. One ending on 31 December: the last second there", () => {
    expect(endOfDayInLondon("2027-06-30").toISOString()).toBe("2027-06-30T22:59:59.000Z");
    expect(endOfDayInLondon("2027-12-31").toISOString()).toBe("2027-12-31T23:59:59.000Z");
  });
  it("K7 a date two years less a day ahead: accepted", () => {
    expect(keyEndProblem(day(729), now)).toBeNull();
  });
});

describe("K8 an address typed in for the site to send to must be https, carry no credentials, and not point inside the network", () => {
  const base = "https://lms.northwind.co.uk";
  it("K8 an http address: refused", () => {
    expect(typedAddressProblem("http://hr.northwind.co.uk/hook", base)).not.toBeNull();
  });
  it("K8 an address carrying a name and password: refused", () => {
    expect(typedAddressProblem("https://user:pass@hr.northwind.co.uk/hook", base)).not.toBeNull();
  });
  it("K8 an address on this computer, or in a private network: refused", () => {
    for (const a of [
      "https://127.0.0.1/hook",
      "https://localhost/hook",
      "https://10.0.0.5/hook",
      "https://192.168.1.10/hook",
      "https://[::1]/hook",
    ])
      expect(typedAddressProblem(a, base)).not.toBeNull();
  });
  it("K8 a public https address: accepted", () => {
    expect(typedAddressProblem("https://hr.northwind.co.uk/hook", base)).toBeNull();
  });
  it("K8 something that is not an address: refused", () => {
    expect(typedAddressProblem("not an address", base)).not.toBeNull();
  });
});

describe("K9 a form sent back faster than a person could write it, or without the page's own stamp, is refused", () => {
  const now = Date.UTC(2026, 11, 7, 15, 0, 0);
  it("K9 a form with no stamp, or a made-up one: refused", async () => {
    expect(await formTiming(undefined, SECRET, 2_000, now)).toBe("no-stamp");
    expect(await formTiming(`${now - 10_000}.${"a".repeat(32)}`, SECRET, 2_000, now)).toBe("no-stamp");
  });
  it("K9 a form whose stamp is too old, or from the future: refused", async () => {
    expect(await formTiming(await formStamp(SECRET, now - 25 * 3_600_000), SECRET, 2_000, now)).toBe(
      "no-stamp",
    );
    expect(await formTiming(await formStamp(SECRET, now + 5 * 60_000), SECRET, 2_000, now)).toBe("no-stamp");
  });
  it("K9 a form sent back sooner than its least time: refused as too quick", async () => {
    expect(await formTiming(await formStamp(SECRET, now - 500), SECRET, 2_000, now)).toBe("too-quick");
  });
  it("K9 a form sent back after its least time: accepted", async () => {
    expect(await formTiming(await formStamp(SECRET, now - 5_000), SECRET, 2_000, now)).toBe("ok");
  });
});

describe("K10 a contrast ratio is worked out by the accessibility standard's own sum, and shown rounded down", () => {
  it("K10 black on white: 21 to 1. A colour on itself: 1 to 1", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#1f6f78", "#1f6f78")).toBeCloseTo(1, 5);
  });
  it("K10 a ratio of 4.49: shown as 4.4, never 4.5", () => {
    expect(shownRatio(4.49)).toBe("4.4 to 1");
  });
});

describe("K11 a main colour, a skin or a course scheme whose words cannot be read is refused or flagged", () => {
  it("K11 a dark main colour: white words, readable", () => {
    expect(textOn("#0b2e59")).toMatchObject({ name: "White", ok: true });
  });
  it("K11 a pale main colour: near-black words, readable", () => {
    expect(textOn("#f5d76e")).toMatchObject({ name: "Near-black", ok: true });
  });
  it("K11 a main colour on which neither reaches 4.5 to 1: marked as unusable", () => {
    expect(textOn("#777777").ok).toBe(false);
  });
  it("K11 a skin that fails a readability check: refused, naming the check and its ratio", () => {
    const words = readabilityProblem([
      { ok: true, text: "Body text on the page", ratio: 12, least: 4.5 },
      { ok: false, text: "Link text on cards", ratio: 3.21, least: 4.5 },
    ] as never);
    expect(words).toContain("Link text on cards");
    expect(words).toContain("3.2 to 1");
    expect(readabilityProblem([{ ok: true, text: "x", ratio: 7, least: 4.5 }] as never)).toBeNull();
  });
  it("K11 a course scheme whose main colour cannot carry button words, or whose colours are not written as colours: refused", () => {
    expect(schemeProblem({ main: "#777777", heading: "#111111" } as never)).not.toBe("");
    expect(schemeProblem({ main: "teal", heading: "#111111" } as never)).not.toBe("");
    expect(schemeProblem({ main: "#0b2e59", heading: "#111111" } as never)).toBe("");
  });
});

describe("K12 a change to the database counts as safe to roll back only when it adds and takes nothing away", () => {
  it("K12 a change that adds a table or a column: counts as only adding", () => {
    expect(
      isAdditive(
        'CREATE TABLE "notes" ("id" uuid PRIMARY KEY);\nALTER TABLE "user" ADD COLUMN "nickname" text;',
      ),
    ).toBe(true);
  });
  it("K12 a change that removes or renames a column: does not", () => {
    expect(isAdditive('ALTER TABLE "user" DROP COLUMN "nickname";')).toBe(false);
    expect(isAdditive('ALTER TABLE "user" RENAME COLUMN "nickname" TO "alias";')).toBe(false);
  });
  it("K12 a change that says of itself it is not only adding: does not", () => {
    expect(isAdditive('-- not additive: rewrites old rows\nUPDATE "user" SET "role" = \'learner\';')).toBe(
      false,
    );
  });
  it("K12 a removal written only inside a comment: ignored", () => {
    expect(isAdditive('-- once we DROP COLUMN "x" this goes\nALTER TABLE "user" ADD COLUMN "y" text;')).toBe(
      true,
    );
  });
});

describe("K15 the visitor's address is taken from the trusted source only; one that cannot be told still counts", () => {
  it("K15 no proxy trusted: the connection's own address is used, whatever address the visitor claims", () => {
    expect(
      trustedClientAddress({ "x-forwarded-for": "1.2.3.4" }, "203.0.113.7", { header: null, hops: 1 }),
    ).toBe("203.0.113.7");
  });
  it("K15 a proxy trusted: the address it reports is used", () => {
    expect(
      trustedClientAddress({ "x-forwarded-for": "6.6.6.6, 198.51.100.9" }, "10.0.0.1", {
        header: "x-forwarded-for",
        hops: 1,
      }),
    ).toBe("198.51.100.9");
  });
  it("K15 a proxy trusted but reporting nothing: the address cannot be told, and the request is counted with others like it", () => {
    expect(trustedClientAddress({}, "10.0.0.1", { header: "x-forwarded-for", hops: 1 })).toBeNull();
    expect(clientAddress(new Request("https://lms.example.org/"))).toBe(UNKNOWN_ADDRESS);
  });
  it("K15 an address that is not in an address's form: treated as unknown", () => {
    expect(
      clientAddress(
        new Request("https://lms.example.org/", { headers: { "cf-connecting-ip": "not-an-ip" } }),
      ),
    ).toBe(UNKNOWN_ADDRESS);
    expect(
      trustedClientAddress({ "x-real-ip": "hello world" }, "10.0.0.1", { header: "x-real-ip", hops: 1 }),
    ).toBeNull();
  });
});

describe("K16 a request that reached a live site over plain http is sent on to https", () => {
  const trust = { header: "x-forwarded-for", hops: 1 };
  it("K16 a trusted proxy says the request came over plain http to a live site: sent on to the same page over https", () => {
    expect(
      httpsTarget({ "x-forwarded-proto": "http" }, "/courses/1?tab=a", "https://lms.northwind.co.uk", trust),
    ).toBe("https://lms.northwind.co.uk/courses/1?tab=a");
  });
  it("K16 it says https: left alone", () => {
    expect(
      httpsTarget({ "x-forwarded-proto": "https" }, "/courses/1", "https://lms.northwind.co.uk", trust),
    ).toBeNull();
  });
  it("K16 no proxy trusted: left alone", () => {
    expect(
      httpsTarget({ "x-forwarded-proto": "http" }, "/courses/1", "https://lms.northwind.co.uk", {
        header: null,
        hops: 1,
      }),
    ).toBeNull();
  });
});

describe("K17 an error nothing else dealt with is answered with a plain page, never its details", () => {
  const answer = () => {
    const res = {
      headersSent: false,
      code: 0,
      body: "",
      status(c: number) {
        this.code = c;
        return this;
      },
      type() {
        return this;
      },
      send(b: string) {
        this.body = b;
        return this;
      },
    };
    return res;
  };
  it("K17 an error nothing else dealt with: answered with a plain page that gives no detail of it", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = answer();
    lastResortHandler(
      new Error("Database password rejected at db.internal"),
      { method: "GET", originalUrl: "/home" } as never,
      res as never,
      () => undefined,
    );
    expect(res.code).toBe(500);
    expect(res.body).toBe(UNEXPECTED);
    expect(res.body).not.toMatch(/password|db\.internal/);
  });
  it("K17 the record of it: holds the page's path, never what followed its question mark", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    lastResortHandler(
      new Error("Broken"),
      { method: "GET", originalUrl: "/courses/1?token=abc123secret" } as never,
      answer() as never,
      () => undefined,
    );
    const line = String(logged.mock.calls[0]?.[0]);
    expect(line).toContain("/courses/1");
    expect(line).not.toContain("abc123secret");
  });
});

describe("K18 the health address shows a mark made from the version, never the version itself", () => {
  it("K18 the same version and key: the same mark every time", async () => {
    expect(await releaseMark(SECRET, "1.0.0-beta.6")).toBe(await releaseMark(SECRET, "1.0.0-beta.6"));
  });
  it("K18 the same version under another key: a different mark", async () => {
    expect(await releaseMark(SECRET, "1.0.0-beta.6")).not.toBe(
      await releaseMark(`${SECRET}x`, "1.0.0-beta.6"),
    );
  });
  it("K18 the mark itself: does not hold the version", async () => {
    const mark = await releaseMark(SECRET, "1.0.0-beta.6");
    expect(mark).not.toContain("1.0.0");
    expect(mark).not.toContain("beta");
  });
});

describe("K21 with the first-visit tour setting off, no tour is offered unprompted", () => {
  const person: TourPerson = { permissions: ["settings.manage"], groupManager: false };
  it("K21 setting off: no tour offered", () => {
    for (const tour of [HOME_TOUR, SETTINGS_TOUR])
      expect(offerTour(tour, person, { seen: [], tourOn: false, visitorDemo: false })).toBe(false);
  });
  it("K21 setting off: every tour the person may use still starts from Help", () => {
    expect(mayTakeTour(HOME_TOUR, person)).toBe(true);
    expect(mayTakeTour(SETTINGS_TOUR, person)).toBe(true);
  });
  it("K21 setting on: offered as usual", () => {
    expect(offerTour(SETTINGS_TOUR, person, { seen: [], tourOn: true, visitorDemo: false })).toBe(true);
  });
});

describe("K22 on the demo site, a screen with a visitor tour offers no other tour", () => {
  const person: TourPerson = { permissions: [], groupManager: false };
  it("K22 the visitor demo: no screen tour offered", () => {
    expect(offerTour(HOME_TOUR, person, { seen: [], tourOn: true, visitorDemo: true })).toBe(false);
  });
  it("K22 an ordinary site: offered", () => {
    expect(offerTour(HOME_TOUR, person, { seen: [], tourOn: true, visitorDemo: false })).toBe(true);
  });
});

describe("K23 Kanati's videos can be switched off, and then Help shows none", () => {
  const list = {
    about: "",
    videos: {
      "ADM-PEO-HT-01": {
        file: "ADM-PEO-HT-01-v1",
        title: "Add one person",
        seconds: 60,
        playlist: "Administrators" as const,
      },
    },
  };
  it("K23 switched off: a guide that has a video shows none", () => {
    expect(videoFor("ADM-PEO-HT-01", true, list)?.file).toBe("ADM-PEO-HT-01-v1");
    expect(videoFor("ADM-PEO-HT-01", false, list)).toBeNull();
  });
  it("K23 a new site, and a site saved before the setting existed: on", () => {
    expect(defaultHelp().videosOn).toBe(true);
    const { videosOn: _, ...older } = defaultHelp();
    expect(helpSchema.parse(older).videosOn).toBe(true);
  });
  it("K23 switching it is listed among the changes as Kanati's videos in Help", () => {
    const before = defaultHelp();
    expect(describeHelpChange(before, { ...before, videosOn: false })).toContain(
      "Kanati's videos in Help: on → off",
    );
  });
});
