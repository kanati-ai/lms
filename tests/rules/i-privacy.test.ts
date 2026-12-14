import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GuideVideo } from "~/components/guide-video";
import { arrivalBytes, checkArrival } from "~/config/ai-privacy";
import { captionsAddress, VIDEO_ORIGIN, videoAddress } from "~/config/help-videos";
import { band, isPlainName, statisticsOffByHosting } from "~/config/statistics";
import { loggedPath } from "~/integrations/connections/api.server";
import { looksLikeToken, safeAddress } from "~/lib/review-notes";
import { forgetAll } from "~/lib/trail";
import { readNote, sealNote } from "~/server/adjustment-notes.server";
import {
  encryptText,
  isSealedPersonal,
  openPersonal,
  openSearch,
  readStored,
  reencrypt,
  rememberPreviousSecret,
  sealPersonal,
  sealPersonalJson,
  sealSearch,
  searchHash,
  setSiteSecret,
} from "~/server/crypto.server";
import { openResult, sealLeaves } from "~/server/db";
import { pagePath } from "~/server/feedback.server";
import { safePath, scrub } from "~/server/log";
import { indexTexts } from "~/server/person-index";
import { deletedLabel, scrubber, withoutAnswerKeys } from "~/server/personal-data.server";
import { securityHeaders, VIDEO_STORE_ORIGIN } from "~/server/security";
import { statisticsWaiting } from "~/server/statistics.server";
import { actorFor } from "~/server/xapi/launch.server";

/** Area I, personal data, privacy and keeping records: the rules that need no database (docs/testing/rules.json). */

const SECRET = "i-rules-secret-0123456789abcdefghijklmnopqrstuvwxyz"; // gitleaks:allow
const OTHER = "i-rules-other-secret-0123456789abcdefghijklmnopqrstu"; // gitleaks:allow

describe("I1 a personal value is stored encrypted and read back exactly as given", () => {
  it("I1 a name stored and read back: the same name", async () => {
    expect(await openPersonal(SECRET, await sealPersonal(SECRET, "Sam O'Neill"))).toBe("Sam O'Neill");
  });
  it("I1 the stored form of a name: marked as encrypted, and the name cannot be found in it", async () => {
    const stored = await sealPersonal(SECRET, "Sam O'Neill");
    expect(isSealedPersonal(stored)).toBe(true);
    expect(stored).not.toContain("Sam");
    expect(stored).not.toContain("Neill");
  });
  it("I1 a number or a yes-or-no value stored and read back: the same value, of the same kind", async () => {
    expect(await openPersonal(SECRET, await sealPersonalJson(SECRET, 87.5))).toBe(87.5);
    expect(await openPersonal(SECRET, await sealPersonalJson(SECRET, true))).toBe(true);
  });
  it("I1 a value that was never encrypted: read back as it is", async () => {
    expect(await openPersonal(SECRET, "plain words")).toBe("plain words");
    expect(await openPersonal(SECRET, 42)).toBe(42);
  });
  it("I1 a value encrypted under another secret: not read, and left as stored", async () => {
    const stored = await sealPersonal(OTHER, "Sam O'Neill");
    expect(await openPersonal(SECRET, stored)).toBeUndefined();
    expect(isSealedPersonal(stored)).toBe(true);
  });
  it("I1 a record stored piece by piece: text encrypted, numbers and look-up names not, nothing encrypted twice", async () => {
    const already = await sealPersonal(SECRET, "Already sealed");
    const out = (await sealLeaves(SECRET, {
      name: "Sam O'Neill",
      score: 87,
      userId: "user-123",
      status: "completed",
      note: already,
    })) as Record<string, unknown>;
    expect(isSealedPersonal(out.name)).toBe(true);
    expect(out.score).toBe(87);
    expect(out.userId).toBe("user-123");
    expect(out.status).toBe("completed");
    expect(out.note).toBe(already);
  });
  it("I1 a query result naming the same person in many rows: each row reads the name; unreadable values stay as stored", async () => {
    setSiteSecret(SECRET);
    const name = await sealPersonal(SECRET, "Sam O'Neill");
    const score = await sealPersonalJson(SECRET, { percent: 87 });
    const foreign = await sealPersonal(OTHER, "Not ours");
    const result = {
      rows: [{ name, score, other: foreign }, { name, score, other: null }, [name, 3]],
    };
    await openResult(result);
    const [a, b, c] = result.rows as [Record<string, unknown>, Record<string, unknown>, unknown[]];
    expect([a.name, b.name, c[0]]).toEqual(["Sam O'Neill", "Sam O'Neill", "Sam O'Neill"]);
    expect(a.score).toEqual({ percent: 87 });
    expect(b.score).toEqual({ percent: 87 });
    expect(a.score).not.toBe(b.score);
    expect(a.other).toBe(foreign);
  });
});

describe("I2 people are found by a keyed hash of each word of their name, their address and its domain", () => {
  it("I2 the same word under the same secret: the same hash every time", async () => {
    expect(await searchHash(SECRET, "n:sam")).toBe(await searchHash(SECRET, "n:sam"));
  });
  it("I2 the same word under another secret: a different hash", async () => {
    expect(await searchHash(SECRET, "n:sam")).not.toBe(await searchHash(OTHER, "n:sam"));
  });
  it(`I2 "Mary O'Brien-Smith": indexed by each word, and by each part of the joined ones`, () => {
    const texts = indexTexts("Mary O'Brien-Smith", "");
    for (const w of ["n:mary", "n:o'brien-smith", "n:o", "n:brien", "n:smith"]) expect(texts).toContain(w);
  });
  it("I2 an address: indexed whole and by its domain, in small letters", () => {
    const texts = indexTexts("", " Sam@Example.ORG ");
    expect(texts).toContain("e:sam@example.org");
    expect(texts).toContain("d:example.org");
  });
});

describe("I3 while the site's secret is being changed, values written under the previous one are still read", () => {
  it("I3 a value written under the previous secret, while that secret is remembered: read", async () => {
    const stored = await encryptText(OTHER, "Old value", "personal-data");
    rememberPreviousSecret(SECRET, OTHER);
    try {
      expect(await readStored(SECRET, stored, "personal-data")).toMatchObject({
        ok: true,
        value: "Old value",
      });
    } finally {
      rememberPreviousSecret(SECRET, undefined);
    }
  });
  it("I3 the same value once the previous secret is forgotten: not read", async () => {
    const stored = await encryptText(OTHER, "Old value", "personal-data");
    rememberPreviousSecret(SECRET, undefined);
    expect((await readStored(SECRET, stored, "personal-data")).ok).toBe(false);
  });
  it("I3 asked to write it again: old rewritten, current left, unreadable reported", async () => {
    const old = await encryptText(OTHER, "Old value", "personal-data");
    const current = await encryptText(SECRET, "New value", "personal-data");
    rememberPreviousSecret(SECRET, OTHER);
    try {
      const rewritten = await reencrypt(SECRET, old, "personal-data");
      expect(rewritten.status).toBe("rewritten");
      expect(await reencrypt(SECRET, current, "personal-data")).toEqual({ status: "current" });
      expect(await reencrypt(SECRET, "v2:nobody:broken", "personal-data")).toEqual({ status: "unreadable" });
    } finally {
      rememberPreviousSecret(SECRET, undefined);
    }
  });
});

describe("I4 a deleted person's names and addresses are replaced everywhere in text, and their label gives none of either", () => {
  const id = "3f6a2b1c-0000-4000-8000-000000000001";
  const s = scrubber(["Sam Jones", "Sam", "Al"], ["sam.jones@example.org"], deletedLabel(id));
  it('I4 "Sam Jones" in a sentence, and inside a nested record: replaced by the label in both', () => {
    expect(s.text("Marked by Sam Jones today.")).toBe(`Marked by ${deletedLabel(id)} today.`);
    expect(JSON.stringify(s.json({ a: { b: ["Note from Sam Jones"] } }))).not.toContain("Sam Jones");
  });
  it('I4 "Samantha", for a person called Sam: left alone', () => {
    expect(s.text("Samantha passed.")).toBe("Samantha passed.");
  });
  it("I4 a name of two letters: not searched for", () => {
    expect(s.text("Al went home.")).toBe("Al went home.");
    expect(s.searched).not.toContain("Al");
  });
  it("I4 their email address in any mix of capitals: replaced", () => {
    expect(s.text("Sent to SAM.Jones@Example.org")).not.toMatch(/sam\.jones/i);
  });
  it("I4 the label itself: holds no part of their name or address", () => {
    expect(deletedLabel(id)).not.toMatch(/sam|jones|example/i);
  });
});

describe("I5 a person's export of their data leaves out the right answers a course's records may carry", () => {
  const record = {
    interactions: [
      { id: "q1", learner_response: "b", correct_responses: [{ pattern: "a" }] },
      { deeper: { correctResponsesPattern: ["a"], response: "c" } },
    ],
  };
  it("I5 a course record holding the right answers beside the learner's own: the right answers are gone, at any depth", () => {
    expect(JSON.stringify(withoutAnswerKeys(record))).not.toMatch(
      /correct_responses|correctResponsesPattern/,
    );
  });
  it("I5 the learner's own answers: still there", () => {
    const out = JSON.stringify(withoutAnswerKeys(record));
    expect(out).toContain('"learner_response":"b"');
    expect(out).toContain('"response":"c"');
  });
});

describe("I6 the site's logs never keep an email address, a credential or what followed a question mark", () => {
  it("I6 a message holding an email address: the address is hidden", () => {
    expect(scrub("Could not send to sam@example.org")).not.toContain("sam@example.org");
  });
  it("I6 an address with a code after its question mark: the code is hidden", () => {
    expect(scrub("GET /api/auth/magic-link/verify?token=abc123secret failed")).not.toContain("abc123secret");
  });
  it("I6 a message holding a sign-in credential, or a database address with its password: hidden", () => {
    expect(scrub("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig")).not.toContain("eyJhbGci");
    expect(scrub("connect postgres://lms:hunter2pass@db.example.org/lms failed")).not.toContain(
      "hunter2pass",
    );
  });
  it("I6 a very long message: cut short", () => {
    expect(scrub("x".repeat(10_000)).length).toBeLessThan(10_000);
  });
  it("I6 a page address kept for a record: its path only, with any email or long code in the path hidden", () => {
    expect(safePath("/people/sam@example.org/edit?tab=1")).toBe("/people/[email]/edit");
    expect(safePath(`/files/${"a1".repeat(30)}`)).toBe("/files/[hidden]");
  });
  it("I6 a message holding none of these: left as it is", () => {
    expect(scrub("The course was published.")).toBe("The course was published.");
  });
});

describe("I7 words searched for are sealed before they go in an address, and open only for the sign-in that made them", () => {
  it("I7 words sealed and opened by the same sign-in: the words", async () => {
    expect(await openSearch(SECRET, "session-1", await sealSearch(SECRET, "session-1", "sam jones"))).toBe(
      "sam jones",
    );
  });
  it("I7 opened by another sign-in: nothing", async () => {
    expect(await openSearch(SECRET, "session-2", await sealSearch(SECRET, "session-1", "sam jones"))).toBe(
      "",
    );
  });
  it("I7 a sealed value that has been altered: nothing", async () => {
    const sealed = await sealSearch(SECRET, "session-1", "sam jones");
    const altered = `${sealed.slice(0, -2)}${sealed.endsWith("AA") ? "BB" : "AA"}`;
    expect(await openSearch(SECRET, "session-1", altered)).toBe("");
  });
  it("I7 words that were never sealed: nothing", async () => {
    expect(await openSearch(SECRET, "session-1", "sam jones")).toBe("");
  });
});

describe("I8 a review note keeps a page's address without any secret or token in it", () => {
  it("I8 a part of the address named token, key or secret: its value is hidden", () => {
    expect(safeAddress("/check", "?token=abc&key=def&secret=ghi")).toBe(
      "/check?token=[hidden]&key=[hidden]&secret=[hidden]",
    );
  });
  it("I8 a value that looks like a token, or an email address: hidden, in the query or in the path", () => {
    const token = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9"; // gitleaks:allow
    expect(looksLikeToken(token)).toBe(true);
    expect(safeAddress(`/link/${token}`, "?who=sam@example.org")).toBe("/link/[hidden]?who=[hidden]");
  });
  it("I8 an ordinary id or ordinary words: kept", () => {
    const id = "3f6a2b1c-1d2e-4f50-8a6b-7c8d9e0f1a2b";
    expect(safeAddress(`/courses/${id}`, "?q=ladder-safety-basics")).toBe(
      `/courses/${id}?q=ladder-safety-basics`,
    );
  });
  it("I8 what follows a # in the address: dropped", () => {
    const u = new URL("https://lms.example.org/courses/abc?tab=one#access_token=xyz");
    expect(safeAddress(u.pathname, u.search)).toBe("/courses/abc?tab=one");
  });
});

describe("I9 what an AI sends is refused when it carries an unknown field or the person's conversation", () => {
  it("I9 work sent in the fields the site has: accepted", () => {
    expect(
      checkArrival({ page: { title: "Ladders", blocks: [{ type: "text", text: "Face the ladder." }] } }),
    ).toEqual({ ok: true });
  });
  it("I9 a field the site has no place for: refused, naming the field and nothing it held", () => {
    const r = checkArrival({ title: "Ladders", transcript: "Secret words the person typed" });
    expect(r).toMatchObject({ ok: false, problem: "field" });
    expect(JSON.stringify(r)).toContain("transcript");
    expect(JSON.stringify(r)).not.toContain("Secret words");
  });
  it("I9 text that reads as the person's conversation: refused", () => {
    expect(checkArrival({ text: "As you asked, here is the page about ladders." })).toMatchObject({
      ok: false,
      problem: "conversation",
    });
    expect(checkArrival({ text: "User: write a page\nAssistant: here it is" })).toMatchObject({ ok: false });
  });
  it("I9 the size recorded for what arrived: its length as sent", () => {
    const input = { text: "Face the ladder." };
    expect(arrivalBytes(input)).toBe(new TextEncoder().encode(JSON.stringify(input)).length);
  });
});

describe("I10 install statistics give sizes as bands, never exact counts, and only plain names", () => {
  it('I10 0 people: "0". 99: "1-99". 100: "100-999". 1,000: "1000-9999". 10,000: "10000+"', () => {
    expect([0, 99, 100, 1_000, 10_000].map(band)).toEqual(["0", "1-99", "100-999", "1000-9999", "10000+"]);
  });
  it("I10 a name of letters, digits and . _ + -: plain", () => {
    expect(isPlainName("site_name-2.0+beta")).toBe(true);
  });
  it("I10 a name with a space or a slash, or over 60 characters: not plain", () => {
    expect(isPlainName("site name")).toBe(false);
    expect(isPlainName("site/name")).toBe(false);
    expect(isPlainName("a".repeat(61))).toBe(false);
  });
});

describe("I11 signing out clears what the session left in the browser tab, keeping display choices only", () => {
  class Store {
    m = new Map<string, string>();
    get length() {
      return this.m.size;
    }
    key(i: number) {
      return [...this.m.keys()][i] ?? null;
    }
    getItem(k: string) {
      return this.m.get(k) ?? null;
    }
    setItem(k: string, v: string) {
      this.m.set(k, v);
    }
    removeItem(k: string) {
      this.m.delete(k);
    }
    clear() {
      this.m.clear();
    }
  }
  const browser = () => {
    const win = { sessionStorage: new Store(), localStorage: new Store() };
    win.sessionStorage.setItem("oslms.trail", "Courses > Ladders");
    win.localStorage.setItem("oslms.theme", "dark");
    win.localStorage.setItem("oslms.textSize", "large");
    win.localStorage.setItem("oslms.draft.comment", "Half a comment");
    return win;
  };
  it("I11 after signing out: what the visit kept in the tab is gone", () => {
    const win = browser();
    forgetAll(win as never);
    expect(win.sessionStorage.length).toBe(0);
  });
  it("I11 the choice of light or dark and the text size: kept", () => {
    const win = browser();
    forgetAll(win as never);
    expect(win.localStorage.getItem("oslms.theme")).toBe("dark");
    expect(win.localStorage.getItem("oslms.textSize")).toBe("large");
  });
  it("I11 anything else kept on the device: removed", () => {
    const win = browser();
    forgetAll(win as never);
    expect(win.localStorage.getItem("oslms.draft.comment")).toBeNull();
  });
  it("I11 a browser that will not let storage be read: no error", () => {
    const locked = {
      get sessionStorage(): Storage {
        throw new Error("Blocked");
      },
      get localStorage(): Storage {
        throw new Error("Blocked");
      },
    };
    expect(() => forgetAll(locked)).not.toThrow();
    expect(() => forgetAll(undefined)).not.toThrow();
  });
  it("I11 every Sign out button loads a fresh page, so the page signed out from, with the person's name and email address in the data it was first given, is gone", () => {
    // Each form that signs out, wherever it is, asks for a whole new page rather than a change within the page.
    const files = readdirSync("app", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => join("app", f));
    const forms = files.flatMap((f) =>
      [
        ...readFileSync(f, "utf8").matchAll(
          /<Form\b[^<]*?>\s*<input type="hidden" name="intent" value="sign-out" \/>/g,
        ),
      ].map((m) => ({ f, form: m[0] })),
    );
    expect(forms.length).toBeGreaterThanOrEqual(6);
    for (const { f, form } of forms) expect(form, f).toMatch(/\breloadDocument\b/);
  });
});

describe("I12 an adjustment note is stored encrypted", () => {
  it("I12 a note stored and read back: the same note, and the stored form does not hold its words", async () => {
    const stored = await sealNote(SECRET, "Dyslexia support plan");
    expect(stored).not.toContain("Dyslexia");
    expect(await readNote(SECRET, stored)).toBe("Dyslexia support plan");
  });
  it("I12 no note: stored as nothing", async () => {
    expect(await sealNote(SECRET, "")).toBe("");
  });
  it("I12 a note that can no longer be read: shown as one that could not be read", async () => {
    expect(await readNote(SECRET, await sealNote(OTHER, "Dyslexia support plan"))).toMatch(
      /could not be read/,
    );
  });
});

describe("I17 no install statistics are sent before the choices are confirmed, or with the switches off", () => {
  const s = (o: Partial<{ on: boolean; confirmed: boolean }>) => ({
    on: true,
    more: false,
    install: "",
    confirmed: true,
    ...o,
  });
  it("I17 the hosting has switched statistics off: nothing is sent, saying why", () => {
    expect(statisticsWaiting({ off: true }, s({}))).toMatch(/hosting/);
  });
  it("I17 the site's switch is off: nothing is sent", () => {
    expect(statisticsWaiting({ off: false }, s({ on: false }))).not.toBeNull();
  });
  it("I17 on, but the choices not yet confirmed: nothing is sent", () => {
    expect(statisticsWaiting({ off: false }, s({ confirmed: false }))).not.toBeNull();
  });
  it("I17 on and confirmed: the report goes", () => {
    expect(statisticsWaiting({ off: false }, s({}))).toBeNull();
  });
  it('I17 the hosting\'s setting of "off", "false", "no" or "0": off', () => {
    for (const v of ["off", "false", "no", "0", " OFF "]) expect(statisticsOffByHosting(v)).toBe(true);
    for (const v of ["on", "", undefined]) expect(statisticsOffByHosting(v)).toBe(false);
  });
});

describe("I20 a learner is named to a course package by an account on the site, never by name or email", () => {
  it("I20 a learner named to a course package: by the site's address and their id on it", () => {
    expect(actorFor("https://lms.example.org", "user-123")).toEqual({
      objectType: "Agent",
      account: { homePage: "https://lms.example.org", name: "user-123" },
    });
  });
  it("I20 their name and email address: not in what the package is given", () => {
    const actor = JSON.stringify(actorFor("https://lms.example.org", "user-123"));
    expect(actor).not.toMatch(/mbox|@|"name":"Sam/);
  });
});

describe("I22 the log of another system's calls keeps the form of an address, never what the request carried", () => {
  it("I22 a call to check a certificate: logged as the address's form, without the number", () => {
    expect(loggedPath("/api/v1/certificates/AB12-CD34-EF56")).toBe("/api/v1/certificates/{number}");
  });
  it("I22 a call for one person's results: logged without their id", () => {
    expect(loggedPath("/api/v1/people/user-123/results")).toBe("/api/v1/people/{personId}/results");
  });
  it("I22 what followed the address's question mark: not kept", () => {
    const u = new URL("https://lms.example.org/api/v1/courses?email=sam@example.org");
    expect(loggedPath(u.pathname)).toBe("/api/v1/courses");
  });
});

describe("I23 feedback to Kanati carries the page's address on this site without anything after its question mark", () => {
  const origin = "https://lms.example.org";
  it("I23 a page address with something after its question mark: only the path is sent", () => {
    expect(pagePath(`${origin}/courses/abc?token=secret`, origin)).toBe("/courses/abc");
  });
  it("I23 an address on another site: not sent", () => {
    expect(pagePath("https://elsewhere.example.com/page", origin)).toBe("");
  });
  it("I23 an address on this site with nothing after it: sent as it is", () => {
    expect(pagePath(`${origin}/courses/abc`, origin)).toBe("/courses/abc");
  });
});

describe("I24 Help fetches nothing from Kanati's video store until the person presses play, and nothing from YouTube", () => {
  const video = {
    file: "ADM-PEO-HT-08-v3",
    title: "Add people from a spreadsheet",
    seconds: 95,
    playlist: "Administrators" as const,
  };
  it("I24 a guide with a video, before Play: nothing on the page comes from the video store or YouTube, and no picture of the video is shown", () => {
    const html = renderToStaticMarkup(createElement(GuideVideo, { video }));
    expect(html).toContain("Play the video");
    expect(html).toContain("1 min 35 s");
    expect(html).not.toMatch(/videos\.kanati\.ai|youtube|ytimg|<iframe|<img|<video|src=/i);
  });
  it("I24 after Play: the site's own player plays the video's file from Kanati's video store, with its captions file offered", () => {
    expect(videoAddress(video)).toBe("https://videos.kanati.ai/ADM-PEO-HT-08-v3.mp4");
    expect(captionsAddress(video)).toBe("https://videos.kanati.ai/ADM-PEO-HT-08-v3.vtt");
    expect(VIDEO_ORIGIN).toBe(VIDEO_STORE_ORIGIN);
  });
  it("I24 the site's content rules let the video store play media and nothing else, and allow nothing from YouTube", () => {
    const csp = securityHeaders({ production: true })["Content-Security-Policy"] ?? "";
    const part = (name: string) => csp.split("; ").find((p) => p.startsWith(`${name} `)) ?? "";
    expect(part("media-src")).toContain("https://videos.kanati.ai");
    for (const name of ["frame-src", "img-src", "script-src", "connect-src", "style-src", "font-src"])
      expect(part(name)).not.toMatch(/videos\.kanati\.ai|youtube|ytimg/);
    expect(csp).not.toMatch(/youtube/);
  });
});
