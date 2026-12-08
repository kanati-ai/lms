import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { quotaProblem } from "~/server/upload-quota";
import { hasDatabase } from "./support/database";
import { type OwnSite, ownSite } from "./support/site";

/** Area H, files and uploads: the rules that need a database (docs/testing/rules.json). */

let site: OwnSite;
beforeAll(async () => {
  if (hasDatabase) site = await ownSite("h_files");
}, 60_000);
afterAll(async () => {
  await site?.close();
});

/** Small limits, so a test reaches them with a few rows: each person 1,000 bytes and 3 files, the site 5,000 bytes. */
const LIMITS = { personBytes: 1_000, personFiles: 3, siteBytes: 5_000, siteFiles: 100 };

describe.skipIf(!hasDatabase)(
  "H3 an upload is refused when it would take the person or the site past the storage allowed",
  () => {
    const holds = async (by: string | null, size: number, count = 1) => {
      for (let i = 0; i < count; i++)
        await site.q(
          `insert into course_files (key, kind, name, size, content_type, uploaded_by) values ($1, 'picture', 'f.png', $2, 'image/png', $3)`,
          [`course/${crypto.randomUUID()}.png`, size, by],
        );
    };
    const clear = () => site.q(`delete from course_files`);
    it("H3 an upload that fits: kept", async () => {
      await clear();
      const p = await site.person("h-h3-fits@rules.test");
      await holds(p.id, 400);
      expect(await quotaProblem(site.db, p.id, { bytes: 500, files: 1 }, LIMITS)).toBeNull();
    });
    it("H3 one that takes the person past their storage, or past their number of files: refused", async () => {
      await clear();
      const p = await site.person("h-h3-past@rules.test");
      await holds(p.id, 100, 3);
      expect(await quotaProblem(site.db, p.id, { bytes: 800, files: 0 }, LIMITS)).not.toBeNull();
      expect(await quotaProblem(site.db, p.id, { bytes: 10, files: 1 }, LIMITS)).not.toBeNull();
    });
    it("H3 one that takes the site past its storage: refused", async () => {
      await clear();
      const p = await site.person("h-h3-site@rules.test");
      await holds(null, 4_900);
      expect(await quotaProblem(site.db, p.id, { bytes: 200, files: 1 }, LIMITS)).not.toBeNull();
    });
    it("H3 a file the site stores for itself: counted against the site only", async () => {
      await clear();
      const p = await site.person("h-h3-own@rules.test");
      await holds(p.id, 1_000, 3);
      expect(await quotaProblem(site.db, null, { bytes: 500, files: 1 }, LIMITS)).toBeNull();
      expect(await quotaProblem(site.db, p.id, { bytes: 500, files: 1 }, LIMITS)).not.toBeNull();
    });
  },
);
