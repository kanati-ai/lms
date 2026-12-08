import type { Reporter, TestModule, Vitest } from "vitest/node";
import { isDatabaseFile, LEFT_OUT_FLAG } from "./database-setting";

/**
 * Ends every test run with the tests it skipped, by file and name (the test plan, BD15), so a skipped
 * test is seen and not only counted. Nothing is printed when nothing was skipped.
 *
 * Where the database tests were left out on purpose (TEST_DATABASE_URL=none; tests/database-setting.ts), they are
 * given as one line saying how many files that is, not test by test, and the run says so at its end (BD14).
 */
export default class SkippedReporter implements Reporter {
  private vitest: Vitest | undefined;

  onInit(vitest: Vitest) {
    this.vitest = vitest;
  }

  onTestRunEnd(modules: ReadonlyArray<TestModule>) {
    const leftOut = process.env[LEFT_OUT_FLAG] === "1";
    const lines: string[] = [];
    let databaseFiles = 0;
    for (const file of modules) {
      const skipped = [...file.children.allTests("skipped")];
      if (skipped.length === 0) continue;
      if (leftOut && isDatabaseFile(file.moduleId)) {
        databaseFiles += 1;
        continue;
      }
      for (const test of skipped) {
        const result = test.result();
        const why =
          test.options.mode === "todo"
            ? " (to do)"
            : result.state === "skipped" && result.note
              ? `: ${result.note}`
              : "";
        lines.push(`  ${file.relativeModuleId} > ${test.fullName}${why}`);
      }
    }
    const say = (line: string) => (this.vitest ? this.vitest.logger.log(line) : console.log(line));
    if (lines.length > 0) {
      say(`\nSkipped: ${lines.length} ${lines.length === 1 ? "test" : "tests"}`);
      for (const line of lines) say(line);
    }
    if (leftOut)
      say(
        `\nLeft out on purpose (TEST_DATABASE_URL=none): the database tests in ${databaseFiles} ${databaseFiles === 1 ? "file" : "files"}.`,
      );
  }
}
