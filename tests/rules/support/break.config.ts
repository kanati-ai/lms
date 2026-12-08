import { defineConfig, mergeConfig } from "vitest/config";
import base from "../../../vitest.config";

/** The test settings with one rule's code broken on purpose (`break.setup.ts`), for the proof of the Unit Tests. */
export default mergeConfig(
  base,
  defineConfig({
    test: { setupFiles: ["tests/rules/support/break.setup.ts"], include: ["tests/rules/**/*.test.ts"] },
  }),
);
