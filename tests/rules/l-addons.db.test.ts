import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDescription } from "~/config/addons";
import { loadSettings } from "~/config/store.server";
import {
  type AddonList,
  emptyAddonList,
  encodePackage,
  type PublishedAddon,
  sealPackage,
  signAddonList,
} from "~/server/addon-list";
import { switchAddon } from "~/server/addons/admin.server";
import { type BuiltAddon, setAddonHost } from "~/server/addons/built.server";
import { addPublishedSkin, checkPublishedAddons } from "~/server/addons/published.server";
import { runEvent, runPart } from "~/server/addons/run.server";
import { addonSite } from "~/server/addons/site.server";
import { BRIEFINGS, builtInCopy, type SkillsCopy } from "~/server/briefings.server";
import { signContent } from "~/server/release-list";
import { checkForSkills, useStoredSkills } from "~/server/skills.server";
import { ADMIN, course } from "./support/data";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite } from "./support/site";

/** Area L, add-ons, skins and updates: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("l_addons");
}, 60_000);
afterAll(async () => {
  setAddonHost({ addons: [], waitMs: 8_000 });
  await site?.close();
});

/** An add-on built into the site for one test: the fixture description with these changes, and this server side. */
function built(
  id: string,
  change: Record<string, unknown> = {},
  server: Record<string, unknown> = {},
): BuiltAddon {
  const d = {
    ...JSON.parse(readFileSync("tests/fixtures/addons/asks-little/addon.json", "utf8")),
    id,
    ...change,
  };
  const checked = checkDescription(d);
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  return { folder: id.replace("/", "-"), description: checked.value as never, server: server as never };
}
const settings = () => loadSettings(site.db, site.services.siteName);

describe.skipIf(!hasDatabase)(
  "L7 an add-on is switched on only when built in, right for the version and its access confirmed",
  () => {
    const good = built("rules/good");
    const old = built("rules/old", { worksWith: ">=99.0.0" });
    beforeAll(() => setAddonHost({ addons: [good, old] }));
    const switchOn = async (id: string, confirmed: boolean) =>
      switchAddon(site.db, ADMIN, await settings(), { id, on: true, confirmed }, site.services.siteName);
    it("L7 an add-on that is not built into the site: cannot be switched on", async () => {
      expect((await switchOn("rules/missing", true)).ok).toBe(false);
    });
    it("L7 one that does not work with the site's version: cannot", async () => {
      expect((await switchOn("rules/old", true)).ok).toBe(false);
    });
    it("L7 one whose access has not been confirmed: cannot", async () => {
      // Off to begin with, whatever ran before.
      await site.setting("addons", { ...(await settings()).addons, on: [] });
      expect((await switchOn("rules/good", false)).ok).toBe(false);
      expect((await settings()).addons.on).not.toContain("rules/good");
    });
    it("L7 one that meets all three: switched on, and in the change history", async () => {
      const r = await switchOn("rules/good", true);
      expect(r.ok).toBe(true);
      expect((await settings()).addons.on).toContain("rules/good");
      expect(await site.q(`select 1 from setting_changes where key = 'addons'`)).not.toHaveLength(0);
    });
    it("L7 switching one off: always allowed", async () => {
      const r = await switchAddon(
        site.db,
        ADMIN,
        await settings(),
        { id: "rules/good", on: false },
        site.services.siteName,
      );
      expect(r.ok).toBe(true);
      expect((await settings()).addons.on).not.toContain("rules/good");
    });
  },
);

describe.skipIf(!hasDatabase)(
  "L10 a published skin is added only when listed, not withdrawn, right for the version and sealed",
  () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const priv = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
    const pub = Buffer.from(publicKey.export({ format: "jwk" }).x as string, "base64url").toString("base64");
    const LIST = "https://list.example.test/published-addons/list.json";
    const skinFile = (id: string, version = "1.0.0") => {
      const s = JSON.parse(readFileSync("tests/fixtures/skins/paper/addon.json", "utf8"));
      return JSON.stringify({ ...s, id, version });
    };
    const files = new Map<string, Uint8Array>();
    async function entryFor(
      id: string,
      o: { worksWith?: string; tamper?: boolean; kind?: "skin" | "add-on" } = {},
    ) {
      const file = `${id.replace("/", "_")}_1.0.0.json`;
      const bytes = encodePackage({
        id,
        version: "1.0.0",
        files: [{ path: "addon.json", bytes: new TextEncoder().encode(skinFile(id)) }],
      });
      const sealed = await sealPackage(bytes, priv);
      const served = o.tamper ? bytes.slice() : bytes;
      if (o.tamper) served[served.length - 3] = (served[served.length - 3] ?? 0) ^ 1;
      files.set(`https://list.example.test/published-addons/packages/${file}`, served);
      const e: PublishedAddon = {
        id,
        kind: o.kind ?? "skin",
        name: id.split("/")[1] as string,
        version: "1.0.0",
        summary: "A skin.",
        author: { name: "Rules" },
        licence: "MIT",
        worksWith: o.worksWith ?? ">=0.6.0",
        adds: [],
        needs: [],
        sends: [],
        published: "2026-11-13",
        updated: "2026-11-13",
        versions: [{ version: "1.0.0", date: "2026-11-13", notes: ["First."] }],
        package: { file, ...sealed },
        tested: null,
        flagged: null,
      };
      return e;
    }
    const fetcher = (async (url: string | URL) => {
      const u = String(url);
      const bytes = files.get(u);
      return bytes ? new Response(bytes as BodyInit) : new Response("Not found", { status: 404 });
    }) as typeof fetch;
    const source = { url: LIST, publicKey: pub, test: true, fetcher };
    beforeAll(async () => {
      if (!hasDatabase) return;
      const list: AddonList = {
        ...emptyAddonList(new Date("2026-12-01T10:00:00Z")),
        addons: [
          await entryFor("rules/sound"),
          await entryFor("rules/future", { worksWith: ">=99.0.0" }),
          await entryFor("rules/tampered", { tamper: true }),
          await entryFor("rules/coded", { kind: "add-on" }),
        ],
        withdrawn: [
          { id: "rules/gone", name: "Gone", kind: "skin", date: "2026-11-20", reason: "It broke pages." },
        ],
      };
      files.set(LIST, new TextEncoder().encode(JSON.stringify(await signAddonList(list, priv))));
      await checkPublishedAddons(site.db, { source, manual: true, siteName: site.services.siteName });
    });
    const add = (id: string) =>
      addPublishedSkin(site.db, ADMIN, { id, source, siteName: site.services.siteName, fetcher });
    it("L10 a skin on the list, sealed and right for this version: added, through the settings and their history", async () => {
      const r = await add("rules/sound");
      expect(r.ok).toBe(true);
      expect((await settings()).skin.custom.map((s) => s.id)).toContain("rules/sound");
      expect(await site.q(`select 1 from setting_changes where key = 'skin'`)).not.toHaveLength(0);
    });
    it("L10 one that has been withdrawn, or is not on the list: refused", async () => {
      expect((await add("rules/gone")).ok).toBe(false);
      expect((await add("rules/unknown")).ok).toBe(false);
    });
    it("L10 one for another version, or changed since it was sealed: refused", async () => {
      expect((await add("rules/future")).ok).toBe(false);
      expect((await add("rules/tampered")).ok).toBe(false);
    });
    it("L10 an add-on with code, offered here: refused", async () => {
      expect((await add("rules/coded")).ok).toBe(false);
    });
  },
);

describe.skipIf(!hasDatabase)(
  "L11 one add-on failing, or taking too long, never stops another, or the site",
  () => {
    afterAll(() => setAddonHost({ waitMs: 8_000 }));
    it("L11 a part of an add-on that fails: the page still opens, with plain words in its place", async () => {
      const addon = built("rules/fails");
      const r = await runPart(site.db, addon, await settings(), "a report", async () => {
        throw new Error("TypeError: cannot read properties of undefined at internal.js:42");
      });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.message).toMatch(/could not do that just now/);
      expect(!r.ok && r.message).not.toMatch(/TypeError|internal\.js/);
    });
    it("L11 a part that takes too long: stopped, and the page still opens", async () => {
      setAddonHost({ waitMs: 50 });
      const addon = built("rules/slow");
      const started = Date.now();
      const r = await runPart(
        site.db,
        addon,
        await settings(),
        "a report",
        () => new Promise((done) => setTimeout(done, 2_000)),
      );
      expect(r.ok).toBe(false);
      expect(Date.now() - started).toBeLessThan(1_500);
      setAddonHost({ waitMs: 8_000 });
    });
    it("L11 two add-ons told of the same event, the first failing: the second is still told", async () => {
      const told: string[] = [];
      const listens = { adds: [{ place: "event", label: "On completion", event: "course.completed" }] };
      const first = built("rules/first", listens, {
        events: {
          "course.completed": async () => {
            throw new Error("First one broke.");
          },
        },
      });
      const second = built("rules/second", listens, {
        events: {
          "course.completed": async (_site: unknown, details: { userId: string }) => {
            told.push(details.userId);
          },
        },
      });
      setAddonHost({ addons: [first, second] });
      await site.setting("addons", { ...(await settings()).addons, on: ["rules/first", "rules/second"] });
      await runEvent(site.db, "course.completed", [
        { userId: "learner-1", courseId: crypto.randomUUID() } as never,
      ]);
      expect(told).toEqual(["learner-1"]);
      await site.setting("addons", { ...(await settings()).addons, on: [] });
    });
  },
);

describe.skipIf(!hasDatabase)(
  "L12 an add-on can use only the access it asked for and an administrator confirmed",
  () => {
    it("L12 an add-on using the access it asked for: works", async () => {
      await course(site, { title: "L12 visible" });
      const addon = built("rules/reader", { needs: ["courses.read"] });
      const list = await addonSite(site.db, addon, await settings()).courses.list();
      expect(list.map((c: { title: string }) => c.title)).toContain("L12 visible");
    });
    it("L12 the same add-on using access it did not ask for: refused, and recorded", async () => {
      const addon = built("rules/overreach", { needs: ["courses.read"] });
      await expect(addonSite(site.db, addon, await settings()).people.names()).rejects.toThrow(/did not ask/);
      expect(await site.q(`select 1 from audit_events where action = 'addon.refused'`)).not.toHaveLength(0);
    });
    it("L12 one add-on reaching for another's stored records: gets nothing", async () => {
      const owner = built("rules/owner", { needs: ["storage.own"] });
      const other = built("rules/other", { needs: ["storage.own"] });
      await addonSite(site.db, owner, await settings()).storage.set("secret-note", { text: "Owner's own" });
      expect(await addonSite(site.db, other, await settings()).storage.get("secret-note")).toBeUndefined();
      expect(await addonSite(site.db, owner, await settings()).storage.get("secret-note")).toEqual({
        text: "Owner's own",
      });
    });
  },
);

describe.skipIf(!hasDatabase)(
  "L14 and L15 Kanati's latest skills, used only when sealed, fetched with the version alone",
  () => {
    const VERSION = "1.0.0-beta.2";
    const keys = (() => {
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      return {
        priv: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
        pub: Buffer.from(publicKey.export({ format: "jwk" }).x as string, "base64url").toString("base64"),
      };
    })();
    const copy = (forVersion = VERSION): SkillsCopy => {
      const briefings = builtInCopy();
      briefings.administrator = {
        ...briefings.administrator,
        version: "9.9",
        whatChanged: ["Kanati's correction."],
      };
      return { for: forVersion, published: "2026-12-09", briefings };
    };
    const answer = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });
    const fetchWith = async (fetcher: typeof fetch) => {
      await checkForSkills(site.db, { appVersion: VERSION, fetcher, force: true, publicKey: keys.pub });
      await useStoredSkills(site.db, VERSION);
      return BRIEFINGS.administrator.version;
    };
    const builtIn = builtInCopy().administrator.version;

    it("L14 Kanati's copy for this version, sealed by the maker: Claude is given it", async () => {
      const c = copy();
      expect(
        await fetchWith(answer({ copy: c, signature: await signContent(c, keys.priv) }) as typeof fetch),
      ).toBe("9.9");
    });
    it("L14 a copy whose seal does not hold: Claude is given the built-in skills", async () => {
      const c = copy();
      const signature = await signContent(c, keys.priv);
      c.briefings.administrator.whatChanged = ["Altered after it was sealed."];
      expect(await fetchWith(answer({ copy: c, signature }) as typeof fetch)).toBe(builtIn);
    });
    it("L14 a sealed copy for another version: Claude is given the built-in skills", async () => {
      const c = copy("1.0.0-beta.3");
      expect(
        await fetchWith(answer({ copy: c, signature: await signContent(c, keys.priv) }) as typeof fetch),
      ).toBe(builtIn);
    });
    it("L14 Kanati cannot be reached: Claude is given the built-in skills", async () => {
      const down = (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch;
      expect(await fetchWith(down)).toBe(builtIn);
    });
    it("L15 the request asks Kanati's address for the site's version, and carries nothing else", async () => {
      const asked: { url: string; init?: RequestInit }[] = [];
      const spy = (async (url: string, init?: RequestInit) => {
        asked.push({ url: String(url), init });
        return new Response("{}", { status: 404 });
      }) as typeof fetch;
      await checkForSkills(site.db, {
        appVersion: `${VERSION}+abc123`,
        fetcher: spy,
        force: true,
        publicKey: keys.pub,
      });
      expect(asked).toHaveLength(1);
      expect(asked[0]?.url).toBe(`https://install.kanati.ai/skills/${VERSION}.json`);
      expect(asked[0]?.init?.method).toBe("GET");
      expect(asked[0]?.init?.body).toBeUndefined();
      expect(asked[0]?.init?.headers).toBeUndefined();
    });
  },
);
