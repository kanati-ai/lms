import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkDescription, settingValues } from "~/config/addons";
import { newItem } from "~/config/course-model";
import { PLAYLISTS, RELEASE_VIDEOS, videoFor, videoListSchema, videosFor } from "~/config/help-videos";
import { updateNowFor } from "~/config/kanati-update";
import { checkSkinFile } from "~/config/skins";
import { satisfies } from "~/config/versions";
import { guides } from "~/guides";
import { integrationGuides } from "~/integrations/guides";
import {
  type AddonList,
  emptyAddonList,
  encodePackage,
  entryProblem,
  openPackage,
  type PublishedAddon,
  sealPackage,
  signAddonList,
  verifyAddonList,
} from "~/server/addon-list";
import { courseContent, mayContact } from "~/server/addons/site.server";
import { compareVersions, signReleaseList, verifyReleaseList } from "~/server/release-list";
import { newerThan } from "~/server/updates.server";
import { readyDoc } from "./support/data";

/** Area L, add-ons, skins and updates: the rules that need no database (docs/testing/rules.json). */

function keys() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    priv: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    pub: Buffer.from(publicKey.export({ format: "jwk" }).x as string, "base64url").toString("base64"),
  };
}
const maker = keys();
const stranger = keys();
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const site = { primaryColour: "#B5D4F4", primaryTextColour: "#0C447C" };

const entry = (over: Partial<PublishedAddon> = {}): PublishedAddon => ({
  id: "rules/thing",
  kind: "add-on",
  name: "Thing",
  version: "1.0.0",
  summary: "A thing for the rules.",
  author: { name: "Rules" },
  licence: "MIT",
  worksWith: ">=0.6.0",
  adds: [{ place: "report", label: "A report", key: "r" }],
  needs: ["courses.read"],
  sends: [],
  published: "2026-11-13",
  updated: "2026-11-13",
  versions: [{ version: "1.0.0", date: "2026-11-13", notes: ["First version."] }],
  package: { file: "rules_thing_1.0.0.json", sha256: "0".repeat(64), size: 10, seal: "x" },
  tested: null,
  flagged: null,
  ...over,
});
const listOf = (addons: PublishedAddon[]): AddonList => ({
  ...emptyAddonList(new Date("2026-11-13T10:00:00Z")),
  addons,
});

describe("L1 an add-on's or skin's description file is taken only when it passes every check", () => {
  it("L1 a sound description file: accepted", () => {
    expect(checkDescription(json("tests/fixtures/addons/asks-little/addon.json")).ok).toBe(true);
    expect(checkSkinFile(readFileSync("tests/fixtures/skins/paper/addon.json", "utf8"), site).ok).toBe(true);
  });
  it("L1 an add-on that adds an email without asking for the access to send: refused, naming the field", () => {
    const d = json("tests/fixtures/addons/asks-little/addon.json");
    d.adds.push({ place: "email", label: "A note", key: "note" });
    const r = checkDescription(d);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.field)).toContain("needs");
  });
  it("L1 a skin file that is not readable, or that describes an add-on: refused", () => {
    expect(checkSkinFile("{ not json", site).ok).toBe(false);
    expect(checkSkinFile(readFileSync("tests/fixtures/addons/asks-little/addon.json", "utf8"), site).ok).toBe(
      false,
    );
  });
  it("L1 a skin file holding something the format does not know: refused", () => {
    const skin = json("tests/fixtures/skins/paper/addon.json");
    skin.skin.sparkles = true;
    const r = checkSkinFile(JSON.stringify(skin), site);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain("sparkles");
  });
});

describe("L2 the list of published add-ons, and the list of releases, are trusted only with the maker's signature", () => {
  const releases = {
    product: "Kanati LMS",
    releases: [
      { version: "1.0.0", date: "2026-12-01", urgent: false, updatesFrom: "0.6.0", notes: ["First."] },
    ],
  };
  it("L2 a list signed with the maker's key: used", async () => {
    const list = listOf([entry()]);
    expect(
      await verifyAddonList(JSON.parse(JSON.stringify(await signAddonList(list, maker.priv))), maker.pub),
    ).toEqual(list);
  });
  it("L2 the same list with one character changed: not used", async () => {
    const signed = JSON.parse(JSON.stringify(await signAddonList(listOf([entry()]), maker.priv)));
    signed.list.addons[0].summary = "A thing for the rules!";
    expect(await verifyAddonList(signed, maker.pub)).toBeNull();
  });
  it("L2 a list signed with another key, or in the wrong shape: not used", async () => {
    expect(
      await verifyAddonList(await signAddonList(listOf([entry()]), stranger.priv), maker.pub),
    ).toBeNull();
    const odd = await signAddonList(
      { ...listOf([]), addons: [{ id: "nope" }] } as unknown as AddonList,
      maker.priv,
    );
    expect(await verifyAddonList(odd, maker.pub)).toBeNull();
  });
  it("L2 the same three for the list of releases", async () => {
    const signed = JSON.parse(JSON.stringify(await signReleaseList(releases, maker.priv)));
    expect(await verifyReleaseList(signed, maker.pub)).toEqual(releases);
    const changed = structuredClone(signed);
    changed.list.releases[0].urgent = true;
    expect(await verifyReleaseList(changed, maker.pub)).toBeNull();
    expect(await verifyReleaseList(await signReleaseList(releases, stranger.priv), maker.pub)).toBeNull();
    const odd = await signReleaseList(
      { product: "Kanati LMS", releases: [{ version: "not a version" }] } as never,
      maker.priv,
    );
    expect(await verifyReleaseList(odd, maker.pub)).toBeNull();
  });
});

describe("L3 a downloaded add-on is used only when its size, fingerprint and seal match its entry", () => {
  async function packed(id = "rules/thing", version = "1.0.0", key = maker.priv) {
    const bytes = encodePackage({
      id,
      version,
      files: [{ path: "addon.json", bytes: new TextEncoder().encode("{}") }],
    });
    return { bytes, sealed: await sealPackage(bytes, key) };
  }
  it("L3 a package whose size, fingerprint and seal match its entry: opened", async () => {
    const { bytes, sealed } = await packed();
    const pkg = await openPackage(
      bytes,
      entry({ package: { file: "rules_thing_1.0.0.json", ...sealed } }),
      maker.pub,
    );
    expect(pkg?.id).toBe("rules/thing");
  });
  it("L3 one a single byte different: refused", async () => {
    const { bytes, sealed } = await packed();
    const changed = bytes.slice();
    changed[changed.length - 2] = (changed[changed.length - 2] ?? 0) ^ 1;
    expect(
      await openPackage(
        changed,
        entry({ package: { file: "rules_thing_1.0.0.json", ...sealed } }),
        maker.pub,
      ),
    ).toBeNull();
  });
  it("L3 one sealed with another key: refused", async () => {
    const { bytes, sealed } = await packed("rules/thing", "1.0.0", stranger.priv);
    expect(
      await openPackage(bytes, entry({ package: { file: "rules_thing_1.0.0.json", ...sealed } }), maker.pub),
    ).toBeNull();
  });
  it("L3 one that names a different add-on or version from its entry: refused", async () => {
    const other = await packed("rules/other", "1.0.0");
    expect(
      await openPackage(
        other.bytes,
        entry({ package: { file: "rules_thing_1.0.0.json", ...other.sealed } }),
        maker.pub,
      ),
    ).toBeNull();
    const older = await packed("rules/thing", "0.9.0");
    expect(
      await openPackage(
        older.bytes,
        entry({ package: { file: "rules_thing_1.0.0.json", ...older.sealed } }),
        maker.pub,
      ),
    ).toBeNull();
  });
});

describe("L4 an add-on is offered only on the versions it works with, and not once a re-test has flagged it", () => {
  const ranged = { worksWith: ">=0.6.0 <0.8.0", flagged: null };
  it("L4 an add-on for versions from 0.6.0 up to 0.8.0, on a site running 0.7.1: offered", () => {
    expect(entryProblem(ranged, "0.7.1")).toBeNull();
  });
  it("L4 the same on a site running 0.8.0: not offered, saying what it works with", () => {
    expect(entryProblem(ranged, "0.8.0")).toMatch(/works with/);
  });
  it("L4 an add-on flagged at 0.7.0, on a site running 0.7.1: not offered, with the reason. On 0.6.5: offered", () => {
    const flagged = {
      worksWith: ">=0.6.0",
      flagged: { product: "0.7.0", date: "2026-11-20", reason: "Its report page fails to load." },
    };
    expect(entryProblem(flagged, "0.7.1")).toContain("Its report page fails to load.");
    expect(entryProblem(flagged, "0.6.5")).toBeNull();
  });
  it("L4 a range written wrongly: never met", () => {
    for (const v of ["0.6.0", "0.7.1", "1.0.0"]) expect(satisfies(v, "from 0.6 onwards")).toBe(false);
  });
});

describe("L5 versions are put in order by their numbers, a pre-release before its release, and a site is told of newer ones only", () => {
  const rel = (version: string, urgent = false) => ({
    version,
    date: "2026-12-01",
    urgent,
    updatesFrom: "0.6.0",
    notes: [],
  });
  it("L5 1.0.0-beta comes before 1.0.0; beta.2 before beta.10; 1.2.0 before 1.10.0", () => {
    expect(compareVersions("1.0.0-beta", "1.0.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0-beta.2", "1.0.0-beta.10")).toBeLessThan(0);
    expect(compareVersions("1.2.0", "1.10.0")).toBeLessThan(0);
  });
  it("L5 a site running 1.0.0-beta.6: told of 1.0.0, and not of beta.5", () => {
    const { versions } = newerThan("1.0.0-beta.6", [rel("1.0.0"), rel("1.0.0-beta.5")]);
    expect(versions.map((v) => v.version)).toEqual(["1.0.0"]);
  });
  it("L5 any newer version marked urgent: the site is told it is urgent", () => {
    expect(newerThan("1.0.0-beta.6", [rel("1.0.1"), rel("1.0.0", true)]).urgent).toBe(true);
    expect(newerThan("1.0.0-beta.6", [rel("1.0.0"), rel("1.0.0-beta.4", true)]).urgent).toBe(false);
  });
  it("L5 a development build of 0.5.1: counts as 0.5.1", () => {
    const { versions } = newerThan("0.5.1-dev+3f2a1b9", [rel("0.5.1"), rel("0.5.2")]);
    expect(versions.map((v) => v.version)).toEqual(["0.5.2"]);
  });
});

describe("L6 an add-on is handed only the stored settings that still fit; the rest take their defaults", () => {
  const description = {
    settings: [
      { key: "limit", label: "Limit", type: "number" as const, default: 10 },
      {
        key: "colour",
        label: "Colour",
        type: "choice" as const,
        default: "blue",
        options: ["blue", "green"],
      },
    ],
  };
  it("L6 a stored setting that fits: handed to the add-on", () => {
    expect(settingValues(description, { limit: 25, colour: "green" })).toEqual({
      limit: 25,
      colour: "green",
    });
  });
  it("L6 one that no longer fits, or is missing: the add-on gets its default", () => {
    expect(settingValues(description, { colour: "purple" })).toEqual({ limit: 10, colour: "blue" });
    expect(settingValues(description, undefined)).toEqual({ limit: 10, colour: "blue" });
  });
});

describe("L8 an add-on may contact only the address it declared: https, the same host, at or under its path", () => {
  const declared = ["https://lists.example.test/v1"];
  it("L8 an address under the one declared: allowed", () => {
    expect(mayContact("https://lists.example.test/v1/courses", declared)).toBe(true);
    expect(mayContact("https://lists.example.test/v1", declared)).toBe(true);
  });
  it("L8 another host, plain http, or a path beside the declared one: refused", () => {
    expect(mayContact("https://other.example.test/v1/courses", declared)).toBe(false);
    expect(mayContact("http://lists.example.test/v1/courses", declared)).toBe(false);
    expect(mayContact("https://lists.example.test/v2/courses", declared)).toBe(false);
  });
  it("L8 an address carrying a name and password, or not an address at all: refused", () => {
    expect(mayContact("https://user:pw@lists.example.test/v1/courses", declared)).toBe(false);
    expect(mayContact("lists.example.test/v1", declared)).toBe(false);
  });
  it("L8 an address that only begins like the declared one (/v1evil for /v1): refused", () => {
    expect(mayContact("https://lists.example.test/v1evil", declared)).toBe(false);
  });
});

describe("L9 an add-on reads a course's words, never a test's questions or answers", () => {
  const id = () => crypto.randomUUID();
  const doc = () => {
    const page = {
      ...newItem("page", "Ladders"),
      blocks: [
        { id: id(), type: "text", text: "Face the ladder." },
        {
          id: id(),
          type: "question",
          text: "Which way do you face?",
          options: [
            { id: id(), text: "Towards it", correct: true, feedback: "Right." },
            { id: id(), text: "Away", correct: false, feedback: "No." },
          ],
        },
        {
          id: id(),
          type: "addon",
          addon: "other/widget",
          key: "w",
          label: "Widget",
          name: "Other",
          data: { secret: "theirs" },
        },
      ],
    };
    const exam = { ...newItem("exam", "Final test"), plan: [{ id: "p", bankId: id(), topic: "", count: 2 }] };
    return readyDoc({ items: [page, exam] as never });
  };
  const content = () => JSON.stringify(courseContent("course-1", doc(), "rules/thing"));
  it("L9 a page of a course: its words are given", () => {
    expect(content()).toContain("Face the ladder.");
  });
  it("L9 an exam or a knowledge check: its title only, with no questions", () => {
    const c = courseContent("course-1", doc(), "rules/thing");
    const exam = JSON.stringify(c).match(/\{[^{}]*"Final test"[^{}]*\}/)?.[0] ?? "";
    expect(exam).toContain("Final test");
    expect(content()).not.toMatch(/"plan"|bankId|"questions"/);
  });
  it("L9 a quick question inside a page: given without which answer is right", () => {
    expect(content()).toContain("Which way do you face?");
    expect(content()).not.toMatch(/"correct"|feedback/);
  });
  it("L9 another add-on's block: given without its data", () => {
    expect(content()).toContain("other/widget");
    expect(content()).not.toContain("theirs");
  });
});

describe("L13 Update now is shown only to people who look after settings, on a site the installer built, and carries only the site's address", () => {
  const site = "https://learn.example.org";
  it("L13 someone who looks after settings, on a site the installer built: Kanati's update page for the site's address", () => {
    expect(updateNowFor({ looksAfterSettings: true, hosted: true, baseURL: site })).toBe(
      "https://install.kanati.ai/update?site=learn.example.org",
    );
  });
  it("L13 someone who does not look after settings: no Update now", () => {
    expect(updateNowFor({ looksAfterSettings: false, hosted: true, baseURL: site })).toBeUndefined();
  });
  it("L13 a site installed by hand: no Update now", () => {
    expect(updateNowFor({ looksAfterSettings: true, hosted: false, baseURL: site })).toBeUndefined();
  });
  it("L13 the link carries the site's address alone, whatever else is in the site's address", () => {
    const link = updateNowFor({
      looksAfterSettings: true,
      hosted: true,
      baseURL: "https://Learn.Example.org:8443/home?x=1#y",
    });
    const u = new URL(link ?? "");
    expect([...u.searchParams.keys()]).toEqual(["site"]);
    expect(u.searchParams.get("site")).toBe("learn.example.org:8443");
  });
  it("L13 going back a version: the same page, for the same address, marked as going back", () => {
    expect(updateNowFor({ looksAfterSettings: true, hosted: true, baseURL: site }, true)).toBe(
      "https://install.kanati.ai/update?site=learn.example.org&back=1",
    );
  });
});

describe("L16 a guide shows only the video its own release lists for it", () => {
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
  it("L16 a guide in the list: its own video", () => {
    expect(videoFor("ADM-PEO-HT-01", true, list)).toEqual(list.videos["ADM-PEO-HT-01"]);
  });
  it("L16 a guide not in the list: none", () => {
    expect(videoFor("ADM-PEO-HT-02", true, list)).toBeNull();
    expect(videoFor("toString", true, list)).toBeNull();
  });
  it("L16 every guide the release lists exists, and each entry is a file named for its guide and version, a title, a length and one of the six playlists", () => {
    // The Integrations package's how-tos have their videos in the same list, shown while the package is on.
    const ids = new Set([...guides, ...integrationGuides].map((g) => g.id));
    for (const [id, v] of Object.entries(RELEASE_VIDEOS.videos)) {
      expect(ids.has(id), id).toBe(true);
      expect(v.file.startsWith(`${id}-v`), id).toBe(true);
    }
    expect(PLAYLISTS).toHaveLength(6);
    expect(() =>
      videoListSchema.parse({
        about: "",
        videos: { x: { file: "a-youtube-id", title: "t", seconds: 5, playlist: "Learners" } },
      }),
    ).toThrow();
  });
});

describe("L17 the Videos tab lists the video of each guide the person may see, and no other", () => {
  const video = (n: string) => ({
    file: `LRN-LRN-HT-0${n}-v1`,
    title: `Video ${n}`,
    seconds: 60,
    playlist: "Learners" as const,
  });
  const list = {
    about: "",
    videos: { "LRN-LRN-HT-01": video("1"), "LRN-LRN-HT-02": video("2"), "ADM-PEO-HT-01": video("3") },
  };
  it("L17 lists the video of each guide given, in the guides' order, and nothing for a guide without one", () => {
    const shown = videosFor(
      [{ id: "LRN-LRN-HT-02" }, { id: "LRN-STA-HT-01" }, { id: "LRN-LRN-HT-01" }],
      true,
      list,
    );
    expect(shown?.map((v) => [v.guide.id, v.video.title])).toEqual([
      ["LRN-LRN-HT-02", "Video 2"],
      ["LRN-LRN-HT-01", "Video 1"],
    ]);
  });
  it("L17 a guide the person may not see is never listed, even though it has a video", () => {
    const learnerGuides = guides.filter((g) => g.reader === "learner");
    const shown = videosFor(learnerGuides, true, list) ?? [];
    expect(shown.map((v) => v.guide.id)).not.toContain("ADM-PEO-HT-01");
    expect(shown.every((v) => v.guide.reader === "learner")).toBe(true);
  });
  it("L17 videos switched off: nothing, so the tab is not shown", () => {
    expect(videosFor(guides, false, list)).toBeNull();
  });
});
