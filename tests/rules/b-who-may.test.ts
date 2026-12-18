import { describe, expect, it } from "vitest";
import { adminMenuFor, menuPermission } from "~/config/admin-menu";
import { claudeMayPrepare, fixedFieldChanged } from "~/config/claude-settings";
import { blankCourse, type Course, type Item, newItem } from "~/config/course-model";
import { coursesViews } from "~/config/courses-views";
import { demoRefusal } from "~/config/demo";
import { parseDemoMode, visitorVerdict } from "~/config/demo-visitors";
import { HELD_BACK, learnerDoc } from "~/config/learner-doc";
import { learnerMenuFor } from "~/config/learner-menu";
import { type CustomType, can, isStaff, typesChangeAllowed, userTypeOf, within } from "~/config/permissions";
import { phoneBarFor } from "~/config/phone-bar";
import type { Condition, FieldDef } from "~/config/profile-fields";
import { meetsRule } from "~/config/profile-fields";
import {
  COURSE_TOUR,
  DASHBOARD_TOUR,
  DESIGN_TOUR,
  ENROL_TOUR,
  HOME_TOUR,
  PAGE_TOUR,
  PEOPLE_TOUR,
  REPORTS_TOUR,
  REVIEW_TOUR,
  SETTINGS_TOUR,
  TEAM_TOUR,
  tourForScreen,
} from "~/config/role-tours";
import { mayTakeTour, offerTour, type TourPerson, withTourSeen } from "~/config/tour-offer";
import { requireIntegrations } from "~/integrations/guard.server";
import { requireAddons } from "~/server/addons/guard.server";
import { BRIEFINGS, briefingFor, getBriefingTool, rolesFor } from "~/server/briefings.server";
import { toolsFor } from "~/server/claude-tools.server";
import { groupFilters } from "~/server/group-managers.server";
import { methodRefusal, requestRefusal } from "~/server/request-checks";
import { reviewNotesFor } from "~/server/review-notes/switch";
import { crossSiteRefusal } from "~/server/security";
import { securityEventFor } from "~/server/security-events";

/** Area B, who may see and do what: the rules decided in plain code (docs/testing/rules.json). */

const trainer: CustomType = {
  key: "trainer",
  label: "Trainer",
  description: "",
  permissions: ["reports.view"],
};

describe("B1 a person may do only what their user type's permissions say", () => {
  it("B1 an administrator asked whether they may change settings: yes", () => {
    expect(can("admin", "settings.manage")).toBe(true);
  });
  it("B1 a learner asked the same: no", () => {
    expect(can("learner", "settings.manage")).toBe(false);
  });
  it("B1 a reviewer: may review courses, may not manage people", () => {
    expect(can("reviewer", "courses.review")).toBe(true);
    expect(can("reviewer", "people.manage")).toBe(false);
  });
  it("B1 a person whose stored user type has since been deleted: treated as a learner, with no administration", () => {
    expect(isStaff("deleted-type", [trainer])).toBe(false);
    expect(can("deleted-type", "reports.view", [trainer])).toBe(false);
  });
  it("B1 one of the organisation's own types with one right: that right and no other", () => {
    expect(can("trainer", "reports.view", [trainer])).toBe(true);
    expect(can("trainer", "people.manage", [trainer])).toBe(false);
    expect(can("trainer", "settings.manage", [trainer])).toBe(false);
  });
});

describe("B2 nobody can give a user type, or a person, rights they do not hold themselves", () => {
  const actor = ["people.manage"] as const;
  const type = (key: string, permissions: CustomType["permissions"]): CustomType => ({
    key,
    label: key,
    description: "",
    permissions,
  });
  it("B2 someone who manages people makes a user type holding only that right: allowed", () => {
    expect(within(actor, ["people.manage"])).toBe(true);
    expect(typesChangeAllowed(actor, [], [type("helper", ["people.manage"])])).toBe(true);
  });
  it("B2 they make one that also changes settings: refused", () => {
    expect(typesChangeAllowed(actor, [], [type("helper", ["people.manage", "settings.manage"])])).toBe(false);
  });
  it("B2 they change a type that holds a right they lack, even to take that right away: refused", () => {
    const before = [type("lead", ["people.manage", "settings.manage"])];
    expect(typesChangeAllowed(actor, before, [type("lead", ["people.manage"])])).toBe(false);
  });
  it("B2 a type they leave unchanged, whatever it holds, does not stop their other changes", () => {
    const big = type("owner", ["settings.manage", "audit.view"]);
    expect(typesChangeAllowed(actor, [big], [big, type("helper", ["people.manage"])])).toBe(true);
  });
});

describe("B4 each administration page is shown and opened only with the permission it needs", () => {
  const settingsPages = (held: Parameters<typeof adminMenuFor>[0]) =>
    adminMenuFor(held)
      .find((g) => g.label === "Settings")
      ?.pages.filter((p) => p.to) ?? [];
  it("B4 someone with the right to change settings: Settings pages are in their menu", () => {
    expect(settingsPages(["settings.manage"]).length).toBeGreaterThan(0);
  });
  it("B4 someone without it: they are not", () => {
    expect(settingsPages(["people.manage", "reports.view"])).toEqual([]);
  });
  it("B4 a page of the Integrations package: in nobody's menu while the package is off", () => {
    const all = [
      "settings.manage",
      "people.manage",
      "groups.manage",
      "courses.manage",
      "courses.review",
      "reports.view",
      "audit.view",
      "purchases.view",
    ] as const;
    const pages = adminMenuFor(all, { integrations: false }).flatMap((g) => g.pages.map((p) => p.to));
    expect(pages).not.toContain("/admin/purchases");
    expect(adminMenuFor(all, { integrations: true }).flatMap((g) => g.pages.map((p) => p.to))).toContain(
      "/admin/purchases",
    );
  });
  it("B4 a page that names no permission in the menu's list: the lookup stops with an error", () => {
    expect(() => menuPermission("/admin/a-page-nobody-listed")).toThrow();
  });
});

describe("B6 a person meets a rule only when every condition holds for their own profile", () => {
  const field = (key: string, o: Partial<FieldDef> = {}): FieldDef =>
    ({
      key,
      label: key,
      type: "text",
      help: "",
      options: [],
      format: "",
      purpose: "",
      required: false,
      unique: false,
      fill: "person",
      personal: false,
      retired: false,
      ...o,
    }) as FieldDef;
  const fields = [
    field("f-00000001"),
    field("f-00000002"),
    field("f-00000003", { retired: true }),
    field("f-00000004", { personal: true }),
    field("f-00000005", { type: "choices", options: ["Red", "Blue", "Green"] }),
  ];
  const c = (
    f: string,
    op: Condition extends infer C ? (C extends { op: infer O } ? O : never) : never,
    value = "",
  ): Condition => ({ kind: "field", field: f, op, value }) as Condition;
  const person = (values: Record<string, string>, groupIds: string[] = []) => ({ values, groupIds });
  it("B6 every condition holds for the person: they meet the rule", () => {
    const rule = [c("f-00000001", "equals", "Plumber"), c("f-00000002", "filled")];
    expect(meetsRule(rule, person({ "f-00000001": "Plumber", "f-00000002": "123" }), fields)).toBe(true);
  });
  it("B6 one condition fails: they do not", () => {
    const rule = [c("f-00000001", "equals", "Plumber"), c("f-00000002", "filled")];
    expect(meetsRule(rule, person({ "f-00000001": "Plumber", "f-00000002": "" }), fields)).toBe(false);
  });
  it("B6 a rule with no conditions: nobody meets it", () => {
    expect(meetsRule([], person({ "f-00000001": "x" }), fields)).toBe(false);
  });
  it("B6 a condition on a retired field, or a personal one: never met", () => {
    expect(meetsRule([c("f-00000003", "filled")], person({ "f-00000003": "x" }), fields)).toBe(false);
    expect(meetsRule([c("f-00000004", "filled")], person({ "f-00000004": "x" }), fields)).toBe(false);
  });
  it('B6 "is filled in" against an empty value: not met; a choice field with several answers: met when any is the one asked for', () => {
    expect(meetsRule([c("f-00000002", "filled")], person({ "f-00000002": "" }), fields)).toBe(false);
    const answers = person({ "f-00000005": JSON.stringify(["Red", "Blue"]) });
    expect(meetsRule([c("f-00000005", "equals", "blue")], answers, fields)).toBe(true);
  });
  it('B6 "is in this group": met only by people in it', () => {
    const rule = [{ kind: "group", groupId: "g1" } as unknown as Condition];
    expect(meetsRule(rule, person({}, ["g1"]), fields)).toBe(true);
    expect(meetsRule(rule, person({}, ["g2"]), fields)).toBe(false);
  });
});

describe("B12 a learner's page never carries the content or files of an item not open to them yet", () => {
  const page = {
    ...newItem("page", "Page"),
    id: "p1",
    blocks: [{ id: "b1", type: "text", text: "Secret words" }],
  } as Item;
  const video = {
    ...newItem("video", "Video"),
    id: "v1",
    fileKey: "videos/abc.mp4",
    fileName: "a.mp4",
    transcript: "said",
  } as Item;
  const doc = {
    ...newItem("document", "Doc"),
    id: "d1",
    fileKey: "documents/abc.pdf",
    fileName: "a.pdf",
    description: "about",
  } as Item;
  const base = blankCourse("B12 course");
  const course = {
    ...base,
    modules: [{ ...(base.modules[0] as Course["modules"][number]), items: [page, video, doc] }],
  } as Course;
  const locked = { p1: { state: "locked" }, v1: { state: "locked" }, d1: { state: "locked" } } as never;
  const items = (doc: unknown) =>
    (doc as { modules: { items: Record<string, unknown>[] }[] }).modules[0]?.items ?? [];
  it("B12 a page not open to the learner yet: it reaches them with no content", () => {
    expect(items(learnerDoc(course, locked))[0]?.blocks).toEqual([]);
  });
  it("B12 a video or document not open yet: it reaches them without its file", () => {
    const [, video, doc] = items(learnerDoc(course, locked));
    expect(video?.fileKey).toBe(HELD_BACK);
    expect(video?.fileName).toBe("");
    expect(doc?.fileKey).toBe(HELD_BACK);
  });
  it("B12 a page that is open: its content is there", () => {
    const open = { p1: { state: "open" } } as never;
    expect(JSON.stringify(items(learnerDoc(course, open))[0]?.blocks)).toContain("Secret words");
  });
  it("B12 on the visitor demo, where a part finished on screen opens the next: the content stays", () => {
    expect(JSON.stringify(items(learnerDoc(course, locked, { keepLocked: true }))[0]?.blocks)).toContain(
      "Secret words",
    );
  });
});

describe("B13 a request that would change something is refused when the browser says it comes from another website", () => {
  const base = "https://academy.example";
  const post = (path: string, headers: Record<string, string> = {}, method = "POST") =>
    new Request(base + path, { method, headers });
  it("B13 a change sent from a page of another website: refused", () => {
    expect(crossSiteRefusal(post("/account", { origin: "https://evil.example" }), base)?.status).toBe(403);
  });
  it("B13 the same change sent from the site's own page: allowed", () => {
    expect(
      crossSiteRefusal(post("/account", { origin: base, "sec-fetch-site": "same-origin" }), base),
    ).toBeNull();
  });
  it("B13 a change sent by a program that names no website: allowed", () => {
    expect(crossSiteRefusal(post("/account"), base)).toBeNull();
  });
  it("B13 a change sent from the site's own content address: refused", () => {
    expect(
      crossSiteRefusal(
        post("/account", { origin: "https://content.academy.example", "sec-fetch-site": "same-site" }),
        base,
      )?.status,
    ).toBe(403);
  });
  it("B13 a page only being read, from anywhere: allowed; the record store, Claude's connection and a login service's return: allowed", () => {
    expect(crossSiteRefusal(post("/account", { origin: "https://evil.example" }, "GET"), base)).toBeNull();
    for (const path of ["/xapi/statements", "/mcp", "/api/auth/oauth2/token", "/sign-in/sso/acme/saml"])
      expect(crossSiteRefusal(post(path, { origin: "https://elsewhere.example" }), base)).toBeNull();
  });
});

describe("B14 a request of the wrong kind or type for an address is refused before the page runs", () => {
  const req = (method: string, headers: Record<string, string> = {}, body?: string) =>
    new Request("https://academy.example/learn/c1/check", { method, headers, body });
  it("B14 a kind of request the address does not take (PROPFIND): refused", () => {
    expect(methodRefusal("PROPFIND", "/account")?.status).toBe(405);
  });
  it("B14 a form sent with no type named: refused", () => {
    expect(
      requestRefusal(
        new Request("https://academy.example/account", { method: "POST", body: new Uint8Array([1]) }),
      )?.status,
    ).toBe(415);
  });
  it("B14 a form sent in a type the address does not take: refused", () => {
    expect(requestRefusal(req("POST", { "content-type": "text/plain" }, "x"))?.status).toBe(415);
  });
  it("B14 a page read, or a change sent with nothing in it: allowed", () => {
    expect(requestRefusal(new Request("https://academy.example/account"))).toBeNull();
    expect(
      requestRefusal(
        new Request("https://academy.example/account", {
          method: "POST",
          headers: { "content-length": "0" },
        }),
      ),
    ).toBeNull();
  });
});

describe("B16 Claude is offered only the tools its person's permissions allow", () => {
  const staffTools = (tools: string[]) =>
    tools.filter((t) => !["my_prepared_changes", "get_briefing"].includes(t));
  it("B16 a learner's permissions: none of the staff tools are offered", () => {
    expect(staffTools(toolsFor([]))).toEqual([]);
  });
  it("B16 a course builder's: the course tools, and not the tools for people", () => {
    const tools = toolsFor(["courses.manage", "courses.review"]);
    expect(tools).toContain("read_course");
    expect(tools).not.toContain("find_people");
    expect(tools).not.toContain("prepare_people_change");
  });
  it("B16 a change to a section the person may change: may be prepared", () => {
    expect(claudeMayPrepare("branding", ["settings.manage"])).toMatchObject({ ok: true });
  });
  it("B16 a change to a section kept on the site's own pages (Sign-in and sessions): refused, saying why", () => {
    const r = claudeMayPrepare("sessions", ["settings.manage"]);
    expect(r.ok).toBe(false);
    expect((r as { text: string }).text).toMatch(/second sign-in check/);
  });
  it("B16 a change that alters the logo's field: refused, naming the field; the skin section only while add-ons are on", () => {
    expect(fixedFieldChanged("branding", { logoKey: "a" }, { logoKey: "b" })).toMatch(/can't change it/);
    expect(claudeMayPrepare("skin", ["settings.manage"]).ok).toBe(false);
    expect(claudeMayPrepare("skin", ["settings.manage"], { addons: true }).ok).toBe(true);
  });
});

describe("B18 on a demonstration site, a demo administrator's and a visitor's changes are refused or not kept", () => {
  it("B18 a demo administrator reads any administration page: allowed", () => {
    expect(demoRefusal("GET", "/admin/settings")).toBeNull();
  });
  it("B18 they change a setting: refused; they change a course, a group or a learner: allowed", () => {
    expect(demoRefusal("POST", "/admin/settings")).not.toBeNull();
    expect(demoRefusal("POST", "/admin/courses/c1")).toBeNull();
    expect(demoRefusal("POST", "/admin/groups/g1")).toBeNull();
    expect(demoRefusal("POST", "/admin/people/p1", "save")).toBeNull();
  });
  it("B18 they download a file of people's details, or use Claude: refused", () => {
    expect(demoRefusal("GET", "/admin/people/export")).not.toBeNull();
    expect(demoRefusal("POST", "/admin/claude")).not.toBeNull();
  });
  it("B18 a visitor reads a page: open, apart from the listed locked ones", () => {
    expect(visitorVerdict("GET", "/home")).toEqual({ kind: "open" });
    expect(visitorVerdict("GET", "/mcp").kind).toBe("locked");
  });
  it("B18 a visitor reads the integration pages: open; another system's API or an organisation's sign-in: locked", () => {
    for (const page of [
      "/admin/integrations",
      "/admin/integrations/payments",
      "/admin/integrations/connections",
    ])
      expect(visitorVerdict("GET", page)).toEqual({ kind: "open" });
    for (const page of [
      "/admin/integrations/sso",
      "/admin/integrations/webhooks",
      "/admin/integrations/hosting",
    ])
      expect(visitorVerdict("GET", page)).toEqual({ kind: "open" });
    for (const outside of ["/api/v1/courses", "/sso/acme/start", "/sign-in/sso/acme/return"])
      expect(visitorVerdict("GET", outside).kind).toBe("locked");
  });
  it("B18 a visitor changes anything on an integration page: locked, saying what it would do on a real site", () => {
    const said = (path: string) => (visitorVerdict("POST", path) as { message?: string }).message ?? "";
    expect(said("/admin/integrations/payments")).toMatch(/Stripe/);
    expect(said("/buy/c1")).toMatch(/payment/);
    expect(said("/api/v1/token")).toMatch(/another system enrol people/);
    expect(said("/admin/integrations/connections")).toMatch(/another system enrol people/);
    expect(said("/admin/integrations/sso/new")).toMatch(/organisation's own login/);
    expect(said("/admin/integrations/webhooks/new")).toMatch(/tells another system/);
    expect(said("/admin/integrations/hosting")).toMatch(/hosting costs/);
  });
  it("B18 a demo administrator downloads the list of purchases: refused", () => {
    expect(demoRefusal("GET", "/admin/purchases/file")).not.toBeNull();
  });
  it('B18 a visitor makes a change on the "try it" list: shown and not kept; any other change: locked, with its message', () => {
    expect(visitorVerdict("POST", "/learn/c1/time")).toEqual({ kind: "try" });
    const other = visitorVerdict("POST", "/account");
    expect(other.kind).toBe("locked");
    expect((other as { message: string }).message.length).toBeGreaterThan(0);
  });
});

describe("B20 each refused sign-in, refused page, rejected form and reached limit is recorded as the right kind", () => {
  it("B20 a sign-in link that signs nobody in: recorded as a refused sign-in", () => {
    const e = securityEventFor({
      method: "GET",
      pathname: "/api/auth/magic-link/verify",
      status: 302,
      location: "/?error=INVALID_TOKEN",
    });
    expect(e?.kind).toBe("sign-in.refused");
  });
  it("B20 a page refused for want of permission: recorded as refused access", () => {
    expect(securityEventFor({ method: "GET", pathname: "/admin/settings", status: 403 })?.kind).toBe(
      "access.refused",
    );
  });
  it("B20 a form refused as not acceptable: recorded as rejected input", () => {
    expect(securityEventFor({ method: "POST", pathname: "/account", status: 422 })?.kind).toBe(
      "input.rejected",
    );
  });
  it("B20 a request refused by the sign-in library's own limit: recorded as a limit reached", () => {
    expect(
      securityEventFor({ method: "POST", pathname: "/api/auth/sign-in/magic-link", status: 429 })?.kind,
    ).toBe("limit.reached");
  });
  it("B20 a page that opens normally: nothing is recorded", () => {
    expect(securityEventFor({ method: "GET", pathname: "/home", status: 200 })).toBeNull();
  });
});

describe("B22 a group manager's reports are fixed to their own group, whatever the address asks for", () => {
  it("B22 the address asks for another group's report: the manager's own group is used", () => {
    expect(groupFilters(new URLSearchParams({ group: "other-group" }), "own-group").groupId).toBe(
      "own-group",
    );
  });
  it("B22 the address names no group: the manager's own group is used", () => {
    expect(groupFilters(new URLSearchParams(), "own-group").groupId).toBe("own-group");
  });
});

describe("B26 review notes exist only for the built-in Administrator, with their switch on, never on the visitor demo", () => {
  it("B26 the built-in Administrator, with the switch on: has review notes", () => {
    expect(reviewNotesFor({ reviewNotes: true }, "admin")).toBe(true);
  });
  it("B26 a content manager, or one of the organisation's own types: has not", () => {
    expect(reviewNotesFor({ reviewNotes: true }, "content-manager")).toBe(false);
    expect(reviewNotesFor({ reviewNotes: true }, "trainer")).toBe(false);
  });
  it("B26 the switch off: nobody has; the visitor demo: nobody has", () => {
    expect(reviewNotesFor({ reviewNotes: false }, "admin")).toBe(false);
    expect(reviewNotesFor({ reviewNotes: true, demoVisitors: true }, "admin")).toBe(false);
  });
});

describe('B27 every page of add-ons, skins and integrations answers "not found" while its switch is off', () => {
  const status = (fn: () => void) => {
    try {
      fn();
      return 200;
    } catch (e) {
      return (e as { init?: { status?: number } }).init?.status ?? 500;
    }
  };
  it("B27 an add-on or skin page with their switch off: not found", () => {
    expect(status(() => requireAddons({ addons: false }))).toBe(404);
  });
  it("B27 an integrations page with its switch off: not found", () => {
    expect(status(() => requireIntegrations({ integrations: false } as never))).toBe(404);
  });
  it("B27 either, with its switch on: goes ahead", () => {
    expect(status(() => requireAddons({ addons: true }))).toBe(200);
    expect(status(() => requireIntegrations({ integrations: true } as never))).toBe(200);
  });
});

describe("B42 the visitor demo is switched on only by the hosting, never by a setting", () => {
  it("B42 the hosting's setting left out, or empty: no demo", () => {
    expect(parseDemoMode(undefined)).toBe("off");
    expect(parseDemoMode("")).toBe("off");
  });
  it('B42 set to "visitors": the visitor demo', () => {
    expect(parseDemoMode("visitors")).toBe("visitors");
  });
  it("B42 set to anything else: treated as a mistake, and no demo", () => {
    expect(parseDemoMode("on")).toBeNull();
  });
});

describe("B47 the menu shows a person only the pages their user type lets them open", () => {
  // Each built-in user type's own permissions, as the site gives them.
  const permissionsOf = (role: string) => userTypeOf(role).permissions;
  it("B47 a reviewer: no Question banks and no Recycle bin; Templates is there", () => {
    const views = coursesViews(permissionsOf("reviewer"));
    expect(views).not.toContain("banks");
    expect(views).not.toContain("bin");
    expect(views).toContain("templates");
  });
  it("B47 an administrator: Question banks, Recycle bin and Templates are all there", () => {
    expect(coursesViews(permissionsOf("admin"))).toEqual(["courses", "templates", "banks", "bin"]);
  });
});

describe("B48 on a phone, staff have Home, their main administration pages and More; a learner's bar is unchanged", () => {
  const barOf = (role: string) => {
    const held = userTypeOf(role).permissions;
    const { bar, more } = phoneBarFor(learnerMenuFor(held.length > 0), adminMenuFor(held));
    return { bar: bar.map((p) => p.label), more: more.map((p) => p.label) };
  };
  it("B48 an administrator: Home, Dashboard, People, Courses, More; More lists Learning, Record, Catalogue, Reports, Settings and Help", () => {
    const { bar, more } = barOf("admin");
    expect(bar).toEqual(["Home", "Dashboard", "People", "Courses"]);
    for (const place of ["Learning", "Record", "Catalogue", "Reports", "Settings", "Help"])
      expect(more).toContain(place);
    expect(more.at(-1)).toBe("Help");
  });
  it("B48 a reviewer: only places a reviewer can open, five in all", () => {
    const { bar, more } = barOf("reviewer");
    expect(bar.length + (more.length ? 1 : 0)).toBe(5);
    expect(bar).not.toContain("People");
    expect([...bar, ...more]).not.toContain("Settings");
  });
  it("B48 a learner: Home, Learning, Record, Catalogue, Help, as before", () => {
    expect(barOf("learner")).toEqual({ bar: ["Home", "Learning", "Record", "Catalogue", "Help"], more: [] });
  });
});

describe("B49 a person's own Claude is briefed on how the site works and on each role they have, and no other", () => {
  it("B49 someone who builds courses: how it works and the course designer's briefing, and nothing else", () => {
    expect(rolesFor(["courses.manage"])).toEqual(["how-it-works", "designer"]);
  });
  it("B49 someone who reviews courses: how it works, the reviewer's and the final approver's briefings", () => {
    expect(rolesFor(["courses.review"])).toEqual(["how-it-works", "reviewer", "final-approver"]);
  });
  it("B49 someone who runs the site: how it works, installing and updating, and the administrator's briefing", () => {
    expect(rolesFor(["settings.manage"])).toEqual(["how-it-works", "installing", "administrator"]);
  });
  it("B49 someone who runs the site, builds and reviews courses: every briefing, each once", () => {
    const all = rolesFor(["settings.manage", "courses.manage", "courses.review", "people.manage"]);
    expect(all).toEqual([
      "how-it-works",
      "installing",
      "administrator",
      "designer",
      "reviewer",
      "final-approver",
    ]);
    const text = getBriefingTool(all, "", "Northfield").text;
    expect(text.match(/^## What the site is$/gm)).toHaveLength(1);
  });
  it("B49 someone with none of these permissions: no briefing at all", () => {
    expect(rolesFor(["people.manage", "reports.view"])).toEqual([]);
    expect(getBriefingTool([], "", "Northfield").ok).toBe(false);
  });
});

describe("B50 every role's briefing says what Claude does, prepares and never does, in a section of its own", () => {
  const roles = (Object.keys(BRIEFINGS) as (keyof typeof BRIEFINGS)[]).filter((r) => BRIEFINGS[r].as);
  it("B50 each role's briefing has a section on acting for the person, with what Claude does, prepares and never does", () => {
    expect(roles).toEqual(["administrator", "designer", "reviewer", "final-approver"]);
    for (const role of roles) {
      const acting = briefingFor(role, "", "Northfield").sections.find((s) =>
        s.title.startsWith("Acting for"),
      );
      expect(acting, role).toBeDefined();
      expect(acting?.text).toContain("What you do:");
      expect(acting?.text).toContain("What you prepare for them to check and save:");
      expect(acting?.text).toContain("What you never do:");
    }
  });
  it("B50 each role's section has its own heading, so reading two roles' briefings together keeps both", () => {
    const ids = roles.map(
      (r) => briefingFor(r, "", "Northfield").sections.find((s) => s.title.startsWith("Acting for"))?.id,
    );
    expect(new Set(ids).size).toBe(roles.length);
    const both = getBriefingTool(["designer", "reviewer"], "", "Northfield").text;
    expect(both).toContain("## Acting for a course designer");
    expect(both).toContain("## Acting for a reviewer");
  });
});

describe("B51 a tour is offered and started only on its own screen, to someone who can use that screen", () => {
  const as = (permissions: string[], more: Partial<TourPerson> = {}): TourPerson => ({
    permissions,
    groupManager: false,
    ...more,
  });
  const learner = as([]);
  it("B51 Settings: for someone who looks after settings; not for a learner or someone who only sees reports", () => {
    expect(mayTakeTour(SETTINGS_TOUR, as(["settings.manage"]))).toBe(true);
    expect(mayTakeTour(SETTINGS_TOUR, learner)).toBe(false);
    expect(mayTakeTour(SETTINGS_TOUR, as(["reports.view"]))).toBe(false);
  });
  it("B51 Reports: for someone who can see reports; not for a learner", () => {
    expect(mayTakeTour(REPORTS_TOUR, as(["reports.view"]))).toBe(true);
    expect(mayTakeTour(REPORTS_TOUR, learner)).toBe(false);
  });
  it("B51 Your group: for a group's manager; not for someone who manages no group", () => {
    expect(mayTakeTour(TEAM_TOUR, as([], { groupManager: true }))).toBe(true);
    expect(mayTakeTour(TEAM_TOUR, as(["people.manage"]))).toBe(false);
  });
  it("B51 the designers' tours: for someone who builds courses; Reviewing a course: only for a reviewer of that course", () => {
    expect(mayTakeTour(DESIGN_TOUR, as(["courses.manage"]))).toBe(true);
    expect(mayTakeTour(PAGE_TOUR, as(["courses.manage"]))).toBe(true);
    expect(mayTakeTour(DESIGN_TOUR, as(["courses.review"]))).toBe(false);
    expect(mayTakeTour(REVIEW_TOUR, as(["courses.review"], { reviewer: true }))).toBe(true);
    expect(mayTakeTour(REVIEW_TOUR, as(["courses.manage", "courses.review"], { reviewer: false }))).toBe(
      false,
    );
  });
  it("B51 Your Home and Taking a course: for everyone signed in; the Dashboard only for someone with administration rights", () => {
    expect(mayTakeTour(HOME_TOUR, learner)).toBe(true);
    expect(mayTakeTour(COURSE_TOUR, learner)).toBe(true);
    expect(mayTakeTour(DASHBOARD_TOUR, learner)).toBe(false);
    expect(mayTakeTour(DASHBOARD_TOUR, as(["reports.view"]))).toBe(true);
    expect(mayTakeTour(PEOPLE_TOUR, as(["people.manage"]))).toBe(true);
    expect(mayTakeTour(ENROL_TOUR, as(["courses.manage"]))).toBe(true);
    expect(mayTakeTour(ENROL_TOUR, as(["reports.view"]))).toBe(false);
  });
  it("B51 each screen gives its own tour, and a screen without one gives none", () => {
    expect(tourForScreen("/home")?.id).toBe("home");
    expect(tourForScreen("/learn/c1")?.id).toBe("course");
    expect(tourForScreen("/admin")?.id).toBe("dashboard");
    expect(tourForScreen("/admin/people")?.id).toBe("people");
    expect(tourForScreen("/admin/courses/c1/learners")?.id).toBe("enrol");
    expect(tourForScreen("/admin/reports")?.id).toBe("reports");
    expect(tourForScreen("/admin/settings")?.id).toBe("settings");
    expect(tourForScreen("/manage/g1")?.id).toBe("team");
    expect(tourForScreen("/admin/people/u1")).toBeNull();
    expect(tourForScreen("/learn/c1/about")).toBeNull();
    expect(tourForScreen("/account")).toBeNull();
  });
});

describe("B52 a tour is offered unprompted at most once to each person", () => {
  const person: TourPerson = { permissions: [], groupManager: false };
  const site = { tourOn: true, visitorDemo: false };
  it("B52 never seen: offered", () => {
    expect(offerTour(HOME_TOUR, person, { ...site, seen: [] })).toBe(true);
  });
  it("B52 finished, skipped or declined: not offered again; Help still starts it", () => {
    const seen = withTourSeen([], "home");
    expect(offerTour(HOME_TOUR, person, { ...site, seen })).toBe(false);
    expect(mayTakeTour(HOME_TOUR, person)).toBe(true);
    expect(withTourSeen(seen, "home")).toEqual(["home"]);
  });
});
