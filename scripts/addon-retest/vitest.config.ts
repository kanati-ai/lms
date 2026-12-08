/**
 * The test run a release gives each published add-on (docs/features/published-add-ons.md): the add-on, unpacked
 * from its sealed package into KANATI_RETEST_ADDONS, is built into the product as it is now, exactly as a site's
 * add-ons are, with a test that it builds in and any tests of its own. Run by app/server/addon-publish.ts.
 */
import { defineConfig } from "vitest/config";
import { kanatiAddons } from "../addons-plugin.ts";

const dir = process.env.KANATI_RETEST_ADDONS;
if (!dir) throw new Error("KANATI_RETEST_ADDONS names the folder holding the add-on to re-test.");

export default defineConfig({
  plugins: [kanatiAddons({ dir })],
  resolve: { tsconfigPaths: true },
  test: {
    include: [
      "scripts/addon-retest/builds.test.ts",
      // The catalogue's checks of an add-on sent in also draw its screens and check them (decision 29).
      ...(process.env.KANATI_RETEST_SCREENS ? ["scripts/addon-retest/screens.test.tsx"] : []),
      `${dir}/**/*.test.{ts,tsx}`,
    ],
    fileParallelism: false,
    setupFiles: ["scripts/network.ts"],
    testTimeout: 20_000,
  },
});
