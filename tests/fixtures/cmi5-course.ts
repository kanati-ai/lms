import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "fflate";

/**
 * A small cmi5 course, "Safe Lifting", as another tool would export it: a course structure, one page and a script
 * that reports through xAPI (launch, initialised, each answer, completed, passed, terminated). Its files are in
 * tests-e2e/fixtures/cmi5-course. It replaces the course the retired course kit built for these tests.
 */
const DIR = join("tests-e2e", "fixtures", "cmi5-course");

export const CMI5_TITLE = "Safe Lifting";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** The course's files, by their path inside the package. */
export function cmi5CourseFiles(): Record<string, Uint8Array> {
  return Object.fromEntries(walk(DIR).map((f) => [relative(DIR, f), new Uint8Array(readFileSync(f))]));
}

/** The course as a .zip, ready to upload. */
export const cmi5CourseZip = () => zipSync(cmi5CourseFiles());
