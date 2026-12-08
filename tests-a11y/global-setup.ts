import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { a11yURL } from "../playwright.a11y.config";
import { screensOutbox } from "../playwright.screens.config";
import { signedIn } from "../tests-screens/helpers";
import { ADMIN, LEAD, LEARNER, person, REVIEWER, seedNorthfield } from "../tests-screens/seed";

/** The accessibility check's people: the screenshots' made-up sample, with a course designer added. */
export const DESIGNER = { name: "Dee Fielding", email: "dee.fielding@northfield.example" };
export const PEOPLE = [
  { who: "learner", email: LEARNER.email },
  { who: "course designer", email: DESIGNER.email },
  { who: "reviewer", email: REVIEWER.email },
  { who: "group manager", email: LEAD.email },
  { who: "administrator", email: ADMIN.email },
] as const;
/** Where each person's signed-in browser state is kept for the run. */
export const stateFile = (who: string) => `test-results/a11y-state-${who.replace(/\s+/g, "-")}.json`;

export default async function globalSetup() {
  writeFileSync(screensOutbox, "");
  rmSync("/tmp/os-lms-a11y-storage", { recursive: true, force: true });
  await seedNorthfield();
  await person(DESIGNER.name, DESIGNER.email, "content-manager");
  // Each person signs in once, one after another, so no two sign-ins share an emailed link; every view then starts
  // from that signed-in state.
  mkdirSync("test-results", { recursive: true });
  const browser = await chromium.launch();
  for (const p of PEOPLE) {
    const { context } = await signedIn(browser, p.email, { baseURL: a11yURL });
    await context.storageState({ path: stateFile(p.who) });
    await context.close();
  }
  await browser.close();
}
