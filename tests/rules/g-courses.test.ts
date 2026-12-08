import { describe, expect, it } from "vitest";
import { basisOf, checkOutline, checkPage } from "~/config/course-claude";
import { compareCourse, putBack } from "~/config/course-compare";
import { type Course, courseSchema, newItem, readiness, withNewIds } from "~/config/course-model";
import { stageChecks } from "~/config/course-stages";
import { replaceInCourse } from "~/config/find-replace";
import { hasStarted, placesLeft, sessionCalendar, sessionStart } from "~/config/live";
import { cleanMarkup, type Inline, parseInline } from "~/config/markup";
import { daysLeft, goneOn } from "~/config/recycle-bin";
import { applySuggestion, cleanLink } from "~/config/review-model";
import { publishGate } from "~/config/review-rule";
import { type Scenario, scenarioGap } from "~/config/scenario";
import { deleteUndoable } from "~/server/course-files-clear.server";
import { flashes, skippedHeadings } from "~/server/package-checks/package-check";
import { readyDoc } from "./support/data";

/** Area G, building, reviewing and publishing courses: the rules that need no database (docs/testing/rules.json). */

const id = () => crypto.randomUUID();
type Page = Extract<Course["modules"][number]["items"][number], { kind: "page" }>;
const page = (title: string, ...texts: string[]): Page =>
  ({
    ...newItem("page", title),
    blocks: texts.map((text) => ({ id: id(), type: "text", text })),
  }) as Page;
const docWith = (...items: Page[]) => readyDoc({ items: items as never });
const firstPage = (c: Course) => c.modules[0]?.items[0] as Page;
const firstText = (c: Course) => (firstPage(c).blocks[0] as { text: string }).text;

describe("G1 a course is kept only when it fits the course model, and its text is cleaned", () => {
  it("G1 a course that fits the model: kept", () => {
    expect(courseSchema.safeParse(docWith(page("One", "Words."))).success).toBe(true);
  });
  it("G1 a module or an item with an id in the wrong form: refused", () => {
    const badModule = docWith(page("One", "Words."));
    (badModule.modules[0] as { id: string }).id = "not an id";
    expect(courseSchema.safeParse(badModule).success).toBe(false);
    const badItem = docWith({ ...page("One", "Words."), id: "not an id" });
    expect(courseSchema.safeParse(badItem).success).toBe(false);
  });
  it("G1 text holding characters that are not text, or hidden direction marks: they are taken out", () => {
    const parsed = courseSchema.parse(docWith(page("One", "Safe\u0000 wo‮rds​ here.")));
    expect(firstText(parsed)).toBe("Safe words here.");
  });
  it("G1 a colour that is not one of the site's or a picked colour: its marks go and its words stay", () => {
    expect(cleanMarkup("A {glitter}shiny{/} word.")).toBe("A shiny word.");
    expect(cleanMarkup("A {red}warning{/} word.")).toBe("A {red}warning{/} word.");
  });
  it("G1 a link that is not an https or email address: not made a link", () => {
    const links = (line: string) => parseInline(line).filter((n: Inline) => n.kind === "a");
    expect(links("[site](http://example.org)")).toHaveLength(0);
    expect(links("[run](javascript:alert)")).toHaveLength(0);
    expect(links("[site](https://example.org)")).toHaveLength(1);
    expect(links("[mail](mailto:sam@example.org)")).toHaveLength(1);
  });
});

describe("G2 a course can go for review only when nothing on its readiness list is left", () => {
  const left = (c: Course, addonBlock?: (a: string, k: string) => boolean) =>
    readiness(c, addonBlock).filter((r) => !r.ok);
  it("G2 a course with no title, no outcomes or an empty page: each is listed, with where to fix it", () => {
    const c = docWith(page("Empty"));
    c.details.title = "";
    c.details.outcomes = [];
    const missing = left(c);
    expect(missing.some((r) => /title/i.test(r.text) && r.target === "details")).toBe(true);
    expect(missing.some((r) => /outcome/i.test(r.text) && r.target === "details")).toBe(true);
    expect(missing.some((r) => r.target === firstPage(c).id)).toBe(true);
    for (const check of stageChecks(c, {
      banks: [],
      addonBlock: () => false,
      packageHolds: {},
    } as never).filter((s) => !s.ok))
      expect(check.fix.stage).toBeTruthy();
  });
  it("G2 a course with everything in place: nothing is listed", () => {
    expect(left(docWith(page("One", "Words.")))).toEqual([]);
  });
  it("G2 a block from an add-on that is not available: listed", () => {
    const p = page("One", "Words.");
    p.blocks.push({
      id: id(),
      type: "addon",
      addon: "rules-test",
      key: "widget",
      label: "Widget",
      name: "Rules test",
      data: {},
    } as never);
    expect(left(docWith(p), () => false).some((r) => /not available/.test(r.text))).toBe(true);
    expect(left(docWith(p), () => true)).toEqual([]);
  });
});

describe("G3 a course may be published only as the site's review rule allows; a template never", () => {
  const c = (o: Partial<{ isTemplate: boolean; state: string; signedOff: boolean; approver: boolean }>) => ({
    isTemplate: false,
    state: "draft",
    signedOff: false,
    approver: false,
    ...o,
  });
  it("G3 reviewers must approve, and the course is a draft: Publish is closed, saying why", () => {
    const g = publishGate("review", c({}));
    expect(g.open).toBe(false);
    expect(g.why.length).toBeGreaterThan(0);
  });
  it("G3 the same, and the course is approved: Publish is open", () => {
    expect(publishGate("review", c({ state: "approved" })).open).toBe(true);
  });
  it("G3 no review needed, and the course is a draft: open. In review: closed", () => {
    expect(publishGate("none", c({})).open).toBe(true);
    expect(publishGate("none", c({ state: "in_review" })).open).toBe(false);
  });
  it("G3 where the site needs a final sign-off and it has not been given: closed", () => {
    expect(publishGate("signoff", c({ state: "approved", approver: true })).open).toBe(false);
    expect(publishGate("signoff", c({ state: "approved", approver: true, signedOff: true })).open).toBe(true);
  });
  it("G3 a template: never published", () => {
    for (const rule of ["none", "review", "signoff"] as const)
      expect(publishGate(rule, c({ isTemplate: true, state: "approved", signedOff: true })).open).toBe(false);
  });
});

describe("G4 a branching scenario is ready only when every choice leads somewhere, endings have words and a good one is reachable", () => {
  const choice = (next: string, best = false) => ({ id: id(), text: "Choose", best, result: "Then.", next });
  const scenario = (steps: { id: string; choices: ReturnType<typeof choice>[] }[], endings: unknown[]) =>
    ({
      ...newItem("scenario", "Scenario"),
      situation: "A situation.",
      steps: steps.map((s) => ({ ...s, prompt: "What now?" })),
      end: "",
      endings,
    }) as unknown as Scenario;
  const good = { id: id(), title: "Safe", text: "All went well.", good: true };
  const bad = { id: id(), title: "Hurt", text: "Someone was hurt.", good: false };
  it("G4 a choice that leads to a decision that is not there: named", () => {
    const s = scenario([{ id: id(), choices: [choice(id()), choice(good.id)] }], [good]);
    expect(scenarioGap(s)).toMatch(/not there/);
  });
  it("G4 an ending with no words: named", () => {
    const s = scenario([{ id: id(), choices: [choice(good.id)] }], [{ ...good, text: " " }]);
    expect(scenarioGap(s)).toMatch(/words/);
  });
  it("G4 endings, but none of them a good one: named", () => {
    const s = scenario([{ id: id(), choices: [choice(bad.id)] }], [bad]);
    expect(scenarioGap(s)).toMatch(/good/);
  });
  it("G4 a good ending that cannot be reached from the first decision: named", () => {
    const second = id();
    const s = scenario(
      [
        { id: id(), choices: [choice(bad.id)] },
        { id: second, choices: [choice(good.id)] },
      ],
      [good, bad],
    );
    expect(scenarioGap(s)).toMatch(/no path/);
  });
  it("G4 a sound scenario: nothing is missing", () => {
    const s = scenario([{ id: id(), choices: [choice(good.id, true), choice(bad.id)] }], [good, bad]);
    expect(scenarioGap(s)).toBe("");
  });
});

describe("G5 a suggested wording goes in only where the quoted words appear exactly once", () => {
  const c = docWith(page("One", "Check the ladder before the ladder is climbed. Wear gloves."));
  const anchor = (quote: string, blockId = (firstPage(c).blocks[0] as { id: string }).id) =>
    ({ kind: "item", itemId: firstPage(c).id, blockId, quote }) as never;
  it("G5 the quoted words appear once in the block: replaced", () => {
    const r = applySuggestion(c, anchor("Wear gloves."), "Wear gloves and goggles.");
    if (!r.ok) throw new Error(r.message);
    expect(firstText(r.course)).toBe(
      "Check the ladder before the ladder is climbed. Wear gloves and goggles.",
    );
  });
  it("G5 they appear twice, or not at all: refused", () => {
    expect(applySuggestion(c, anchor("ladder"), "steps").ok).toBe(false);
    expect(applySuggestion(c, anchor("scaffold"), "steps").ok).toBe(false);
  });
  it("G5 nothing quoted, on a block of text: the whole block's words are replaced", () => {
    const r = applySuggestion(c, anchor(""), "All new words.");
    if (!r.ok) throw new Error(r.message);
    expect(firstText(r.course)).toBe("All new words.");
  });
  it("G5 the block is no longer in the course: refused", () => {
    expect(applySuggestion(c, anchor("Wear gloves.", id()), "Anything.").ok).toBe(false);
  });
});

describe("G6 a reviewer's link is kept only as an ordinary web address", () => {
  it('G6 "example.org/page": kept as an https address', () => {
    expect(cleanLink("example.org/page")?.url).toBe("https://example.org/page");
  });
  it("G6 an address that is not a web one (javascript, ftp): refused", () => {
    expect(cleanLink("javascript:alert(1)")).toBeNull();
    expect(cleanLink("ftp://example.org/file")).toBeNull();
  });
  it("G6 an address with a space in it, or over 2,000 characters: refused", () => {
    expect(cleanLink("https://example.org/a page")).toBeNull();
    expect(cleanLink(`https://example.org/${"a".repeat(2_000)}`)).toBeNull();
  });
  it("G6 a host with no dot in it: refused", () => {
    expect(cleanLink("https://intranet/page")).toBeNull();
  });
});

describe("G7 comparing the draft with the live version lists every change, and putting one back restores exactly that", () => {
  const live = docWith(page("One", "Words."));
  it("G7 a title changed in the draft: one change is listed", () => {
    const draft = structuredClone(live);
    draft.details.title = "A new title";
    expect(compareCourse(live, draft)).toHaveLength(1);
  });
  it("G7 a page added in the draft: listed as new", () => {
    const draft = structuredClone(live);
    const added = page("Two", "More words.");
    draft.modules[0]?.items.push(added as never);
    const changes = compareCourse(live, draft);
    expect(changes.some((ch) => ch.itemId === added.id && ch.back === "take")).toBe(true);
  });
  it("G7 a draft the same as the live version: nothing is listed", () => {
    expect(compareCourse(live, structuredClone(live))).toEqual([]);
  });
  it("G7 a changed title put back: the draft's title is the live one again, and nothing else moves", () => {
    const draft = structuredClone(live);
    draft.details.title = "A new title";
    draft.details.shortDescription = "Kept as the draft has it.";
    const change = compareCourse(live, draft).find((ch) => /title/i.test(ch.id)) as { id: string };
    const back = putBack(draft, live, change.id);
    expect(back.details.title).toBe(live.details.title);
    expect({ ...back, details: { ...back.details, title: "" } }).toEqual({
      ...draft,
      details: { ...draft.details, title: "" },
    });
  });
  it("G7 a change that does not exist, put back: the draft is left as it is", () => {
    const draft = structuredClone(live);
    draft.details.title = "A new title";
    expect(putBack(draft, live, `item:${id()}`)).toEqual(draft);
  });
});

describe("G8 find and replace changes every match and nothing else", () => {
  const c = () =>
    docWith(
      page("One", "Fire doors stay shut. Report a fire.", "A fire marshal checks fire exits."),
      page("Two", "Fireman's lift."),
    );
  it("G8 a word that appears four times: all four are replaced, and the count is four", () => {
    const r = replaceInCourse(c(), "fire", "flame", { wholeWords: true });
    expect(r.count).toBe(4);
    expect(JSON.stringify(r.doc)).not.toMatch(/\b[Ff]ire\b/);
  });
  it("G8 a word that appears nowhere: nothing changes, and the count is nought", () => {
    const before = c();
    const r = replaceInCourse(before, "scaffold", "tower");
    expect(r.count).toBe(0);
    expect(r.doc).toEqual(before);
  });
  it("G8 limited to one item: only that item's matches change", () => {
    const before = c();
    const two = before.modules[0]?.items[1] as Page;
    const r = replaceInCourse(before, "fire", "flame", { onlyItem: two.id });
    expect(r.count).toBe(1);
    const one = (c: Course) => c.modules[0]?.items[0] as Page;
    expect(one(r.doc).blocks).toEqual(one(before).blocks);
  });
  it("G8 words that merely contain the one searched for are treated as the search options say", () => {
    expect(replaceInCourse(c(), "fire", "flame", { wholeWords: true }).count).toBe(4);
    expect(replaceInCourse(c(), "fire", "flame", { wholeWords: false }).count).toBe(5);
    expect(replaceInCourse(c(), "fire", "flame", { matchCase: true }).count).toBe(3);
  });
});

describe("G9 a draft from Claude is kept only when it fits and its part has not changed; an outline names every item", () => {
  const doc = docWith(page("One", "Words."), page("Two", "More."));
  const items = () => (doc.modules[0]?.items ?? []).map((i) => ({ id: i.id }));
  it("G9 an outline that leaves out an item already in the course: refused", () => {
    const r = checkOutline({ modules: [{ title: "Part", items: items().slice(0, 1) }] }, doc);
    expect(r.ok).toBe(false);
  });
  it("G9 an outline that adds an item: taken, with a new id for it", () => {
    const r = checkOutline(
      { modules: [{ title: "Part", items: [...items(), { kind: "page", title: "Three" }] }] },
      doc,
    );
    if (!r.ok) throw new Error(r.problems.join(" "));
    const added = r.payload.modules[0]?.items.find((i) => i.isNew);
    expect(added?.id).toBeTruthy();
    expect(items().map((i) => i.id)).not.toContain(added?.id);
  });
  it("G9 a page with no blocks, or with more than 200: refused", () => {
    expect(checkPage({ blocks: [] }, [], "One").ok).toBe(false);
    const many = Array.from({ length: 201 }, () => ({ type: "text", text: "Words." }));
    expect(checkPage({ blocks: many }, [], "One").ok).toBe(false);
  });
  it("G9 a draft made before the part it replaces was changed: marked as out of date", () => {
    const target = { itemId: firstPage(doc).id };
    const madeOn = basisOf("page", doc, target);
    const changed = structuredClone(doc);
    (firstPage(changed).blocks[0] as { text: string }).text = "Changed since.";
    expect(basisOf("page", changed, target)).not.toBe(madeOn);
    expect(basisOf("page", structuredClone(doc), target)).toBe(madeOn);
  });
  it("G9 a page of sound blocks, for a part that has not changed: taken", () => {
    const r = checkPage({ blocks: [{ type: "text", text: "Sound words." }] }, [], "One");
    expect(r.ok).toBe(true);
  });
});

describe("G10 a copied course or a course made from a template gets new ids throughout", () => {
  const original = docWith(page("One", "Words.", "More."), page("Two", "Yet more."));
  it("G10 a copied course: every module, item and block has a new id", () => {
    const ids = (c: Course) =>
      c.modules.flatMap((m) => [
        m.id,
        ...m.items.flatMap((i) => [i.id, ...((i as Page).blocks ?? []).map((b) => b.id)]),
      ]);
    const copy = withNewIds(original);
    expect(ids(copy)).toHaveLength(ids(original).length);
    for (const x of ids(copy)) expect(ids(original)).not.toContain(x);
  });
  it("G10 a background set for certain modules: it follows them to their new ids", () => {
    const withBg = structuredClone(original);
    withBg.theme = {
      ...(withBg.theme ?? {}),
      background: {
        kind: "colour",
        imageKey: "",
        on: "some",
        moduleIds: [withBg.modules[0]?.id as string],
        itemIds: [],
      },
    } as never;
    const copy = withNewIds(withBg);
    expect(copy.theme?.background?.moduleIds).toEqual([copy.modules[0]?.id]);
  });
});

describe("G11 what is binned waits its set days, then goes for good; a deleted course can come back until its undo ends", () => {
  const DAY = 86_400_000;
  it("G11 something binned today: it goes for good 30 days on", () => {
    const binned = new Date("2026-12-07T10:00:00Z");
    expect(goneOn(binned).toISOString()).toBe("2027-01-06T10:00:00.000Z");
  });
  it("G11 with a day and a half left: 2 days are shown. Once due: none", () => {
    const binned = new Date("2026-12-07T10:00:00Z");
    expect(daysLeft(binned, new Date(goneOn(binned).getTime() - 1.5 * DAY))).toBe(2);
    expect(daysLeft(binned, goneOn(binned))).toBe(0);
  });
  it("G11 a deleted course within its undo days: can be brought back. After them: cannot", () => {
    const deleted = new Date("2026-12-07T10:00:00Z");
    expect(deleteUndoable(deleted, new Date(deleted.getTime() + 29 * DAY))).toBe(true);
    expect(deleteUndoable(deleted, new Date(deleted.getTime() + 30 * DAY))).toBe(false);
  });
});

describe("G12 a live session's date and time are read on the UK clock, and its calendar file gives the same moment", () => {
  const live = (startsAt: string, minutes = 60) =>
    ({ ...newItem("live", "Session"), startsAt, minutes, place: "Room 1", capacity: 10 }) as never;
  it("G12 a session at 09:30 on 1 February: 09:30 in world time", () => {
    expect(sessionStart("2027-02-01T09:30")?.toISOString()).toBe("2027-02-01T09:30:00.000Z");
  });
  it("G12 a session at 09:30 on 1 July: 08:30 in world time", () => {
    expect(sessionStart("2027-07-01T09:30")?.toISOString()).toBe("2027-07-01T08:30:00.000Z");
  });
  it("G12 a session with no date: has no start, and has not started", () => {
    expect(sessionStart("")).toBeNull();
    expect(hasStarted(live(""), new Date("2999-01-01T00:00:00Z"))).toBe(false);
  });
  it("G12 the calendar file's start and end are the same moments, an hour apart for a 60-minute session", () => {
    const ics = sessionCalendar(live("2027-07-01T09:30"), {
      courseTitle: "Course",
      courseUrl: "https://lms.example.org/course",
      site: "Rules",
      uid: "uid-1",
      now: new Date("2027-06-01T00:00:00Z"),
    }) as string;
    expect(ics).toContain("DTSTART:20270701T083000Z");
    expect(ics).toContain("DTEND:20270701T093000Z");
  });
  it("G12 at its start time a session counts as started", () => {
    const start = sessionStart("2027-07-01T09:30") as Date;
    expect(hasStarted(live("2027-07-01T09:30"), start)).toBe(true);
    expect(hasStarted(live("2027-07-01T09:30"), new Date(start.getTime() - 1))).toBe(false);
  });
});

describe("G13 places left on a session are its limit less those booked", () => {
  const live = (capacity: number | null) => ({ ...newItem("live", "Session"), capacity }) as never;
  it("G13 a limit of 10 with 7 booked: 3 left", () => {
    expect(placesLeft(live(10), 7)).toBe(3);
  });
  it("G13 a limit of 10 with 12 booked: none left", () => {
    expect(placesLeft(live(10), 12)).toBe(0);
  });
  it("G13 no limit: no number is given", () => {
    expect(placesLeft(live(null), 40)).toBeNull();
  });
});

describe("G24 a package is flagged for anything that flashes more than three times a second, and for skipped headings", () => {
  it("G24 a style that repeats for ever every fifth of a second: flagged as flashing", () => {
    expect(flashes(".x { animation: pulse 0.2s infinite; }")).toBe(true);
  });
  it("G24 one that repeats every second: not flagged", () => {
    expect(flashes(".x { animation: pulse 1s infinite; }")).toBe(false);
  });
  it("G24 blinking text: flagged", () => {
    expect(flashes(".x { text-decoration: blink; }")).toBe(true);
  });
  it("G24 a level 2 heading followed by a level 4: named as skipping. Level 2 then 3: nothing", () => {
    expect(skippedHeadings("<h2>A</h2><h4>B</h4>")).toEqual(["level 2 then level 4"]);
    expect(skippedHeadings("<h2>A</h2><h3>B</h3>")).toEqual([]);
  });
});
