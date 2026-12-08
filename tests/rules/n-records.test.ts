import { describe, expect, it } from "vitest";
import { originAllowed } from "~/server/xapi/cors";
import { agentKey as agentKeyOf, prepareStatement, VERBS } from "~/server/xapi/statements";
import { documentRefusal, LAUNCH_DATA } from "~/server/xapi/store.server";

/** Area N, learning records from course packages: the rules that need no database (docs/testing/rules.json). */

const authority = { objectType: "Agent", account: { homePage: "https://lms.example.org", name: "lms" } };
const add = { stored: new Date("2026-12-07T12:00:00Z"), authority, version: "1.0.3" };
const statement = (o: Record<string, unknown> = {}) => ({
  actor: { objectType: "Agent", account: { homePage: "https://lms.example.org", name: "user-1" } },
  verb: { id: VERBS.completed, display: { "en-GB": "completed" } },
  object: { objectType: "Activity", id: "https://lms.example.org/activities/ladders" },
  ...o,
});

describe("N1 a learning record sent by a course package is taken only when it is well formed", () => {
  it("N1 a well-formed record: taken, and given its id and time", () => {
    const r = prepareStatement(statement(), add);
    expect(r.ok).toBe(true);
    expect(r.ok && r.statement.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.ok && r.statement.stored).toBe("2026-12-07T12:00:00.000Z");
    expect(r.ok && r.statement.timestamp).toBe("2026-12-07T12:00:00.000Z");
  });
  it("N1 something that is not a record at all, or a record with an empty value in it: refused", () => {
    expect(prepareStatement("completed", add).ok).toBe(false);
    expect(prepareStatement([statement()], add).ok).toBe(false);
    expect(prepareStatement(statement({ result: { response: null } }), add).ok).toBe(false);
  });
  it("N1 a record with a part the standard does not have, or without who, what or which: refused", () => {
    expect(prepareStatement(statement({ mood: "happy" }), add).ok).toBe(false);
    for (const leave of ["actor", "verb", "object"]) {
      const s: Record<string, unknown> = statement();
      delete s[leave];
      expect(prepareStatement(s, add).ok).toBe(false);
    }
  });
});

describe("N4 a course package may read and write saved documents for its own learner only", () => {
  const actor = { objectType: "Agent", account: { homePage: "https://lms.example.org", name: "user-1" } };
  const session = (kind = "cmi5") =>
    ({
      kind: "session",
      canRead: true,
      canWrite: true,
      session: { actor, registration: "reg-1", activityId: "act-1", kind },
    }) as never;
  const key = (o: Record<string, unknown> = {}) => ({
    kind: "state" as const,
    activityId: "act-1",
    agentKey: "",
    registration: "reg-1",
    docId: "bookmark",
    ...o,
  });
  it("N4 a launch reads its own learner's saved state: allowed", () => {
    expect(documentRefusal(session(), key({ agentKey: agentKeyOf(actor) }), false)).toBeNull();
  });
  it("N4 it reads another learner's, or another attempt's: refused", () => {
    expect(
      documentRefusal(session(), key({ agentKey: "account:https://lms.example.org|user-2" }), false)?.status,
    ).toBe(403);
    expect(
      documentRefusal(session(), key({ agentKey: agentKeyOf(actor), registration: "reg-2" }), false)?.status,
    ).toBe(403);
  });
  it("N4 it reads the launch data the site wrote: allowed. It changes it: refused", () => {
    expect(
      documentRefusal(session(), key({ agentKey: agentKeyOf(actor), docId: LAUNCH_DATA }), false),
    ).toBeNull();
    expect(
      documentRefusal(session(), key({ agentKey: agentKeyOf(actor), docId: LAUNCH_DATA }), true)?.status,
    ).toBe(403);
  });
  it("N4 it changes what every learner of the activity shares: refused", () => {
    expect(documentRefusal(session(), key({ kind: "activity-profile" }), true)?.status).toBe(403);
    expect(documentRefusal(session(), key({ kind: "activity-profile" }), false)).toBeNull();
  });
});

describe('N6 a browser may call the record store only from a website on its list, and "null" is never on it', () => {
  const list = ["https://lms.example.org", "https://courses.partner.example"];
  it("N6 a call from the site's own pages: allowed", () => {
    expect(originAllowed("https://lms.example.org", list)).toBe(true);
  });
  it("N6 a call from a website not on the list: not allowed", () => {
    expect(originAllowed("https://evil.example.com", list)).toBe(false);
  });
  it("N6 a call from a page with no address of its own: never allowed", () => {
    expect(originAllowed("null", [...list, "null"])).toBe(false);
    expect(originAllowed(null, list)).toBe(false);
  });
});
