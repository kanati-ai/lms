/**
 * Whether a test run has a database to test against (the test plan, BD14). It runs once, before any
 * test file, in every run that uses vitest.config.ts.
 *
 * The database tests each skip themselves when TEST_DATABASE_URL is not set. Left like that, a run that forgot the
 * setting skipped 121 of the test files and still said "passed". So a run with the setting left out now fails here,
 * saying why. Leaving the database tests out is still allowed, when it is said on purpose: TEST_DATABASE_URL=none
 * runs the rest, and the run says at its top and its end that they were left out (tests/skipped-reporter.ts).
 */

/** The word that leaves the database tests out on purpose. */
export const NO_DATABASE = "none";

/** Set for the rest of the run when the database tests were left out on purpose, for the list at its end. */
export const LEFT_OUT_FLAG = "KANATI_TESTS_DATABASE_LEFT_OUT";

export const MISSING =
  "The database tests cannot run: TEST_DATABASE_URL is not set. Name a disposable database for the run " +
  "(TEST_DATABASE_URL=postgres://… npm test), or leave the database tests out on purpose with " +
  "TEST_DATABASE_URL=none.";

export const LEFT_OUT_TOP = "TEST_DATABASE_URL=none: the database tests are left out of this run on purpose.";

export type DatabaseSetting = "missing" | "left-out" | "named";

export function databaseSetting(value: string | undefined): DatabaseSetting {
  const given = (value ?? "").trim();
  if (given === "") return "missing";
  return given.toLowerCase() === NO_DATABASE ? "left-out" : "named";
}

/** A database test file, by its name: `….db.test.ts`. */
export const isDatabaseFile = (path: string) => /\.db\.[a-z]+\.ts$/.test(path);

export function setup() {
  const setting = databaseSetting(process.env.TEST_DATABASE_URL);
  if (setting === "missing") throw new Error(MISSING);
  if (setting === "left-out") {
    // The test files read the setting themselves and skip when it is not there: the word is taken away before any
    // of them starts, so none tries to connect to a database called "none".
    process.env[LEFT_OUT_FLAG] = "1";
    delete process.env.TEST_DATABASE_URL;
    console.log(`\n${LEFT_OUT_TOP}\n`);
  }
}
