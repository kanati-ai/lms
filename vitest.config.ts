import { defineConfig } from "vitest/config";
import { kanatiAddons } from "./scripts/addons-plugin.ts";
import { kanatiHints } from "./scripts/hints-plugin.ts";

export default defineConfig({
  // The tests' own example add-on (tests/fixtures/addons) is built in for the tests, as a site's are for a site.
  plugins: [kanatiAddons({ dir: "tests/fixtures/addons" }), kanatiHints()],
  resolve: { tsconfigPaths: true },
  // Database tests share one disposable database, so files run one at a time.
  test: {
    // KANATI_RUN_RULES_FILES=1 tries the rules below on a few small files of their own, with these very settings.
    include:
      process.env.KANATI_RUN_RULES_FILES === "1"
        ? ["tests/fixtures/run-rules/*.case.ts"]
        : ["tests/**/*.test.ts"],
    fileParallelism: false,
    // A run with no database named fails, saying why; TEST_DATABASE_URL=none leaves the database tests out on
    // purpose (test plan BD14).
    globalSetup: ["tests/database-setting.ts"],
    setupFiles: ["scripts/network.ts", "tests/site-secret.ts", "tests/database-setting.setup.ts"],
    // Every run ends with the tests it skipped, by name (BD15). GitHub's own notes on a run are kept there.
    reporters: [
      ...(process.env.GITHUB_ACTIONS ? ["default", "github-actions"] : ["default"]),
      "./tests/skipped-reporter.ts",
    ],
    testTimeout: 20_000,
  },
});
