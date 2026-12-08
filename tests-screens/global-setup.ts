import { rmSync, writeFileSync } from "node:fs";
import { screensOutbox } from "../playwright.screens.config";
import { seedNorthfield } from "./seed";
import { seedWebsite } from "./website-data";

export default async function globalSetup() {
  writeFileSync(screensOutbox, "");
  rmSync("/tmp/os-lms-screens-storage", { recursive: true, force: true });
  // SCREENS_DATA=demo: the website's pictures (03-website.spec.ts), on the live demo site's data. Otherwise the
  // pictures for the guides and the earlier set, on the smaller Northfield sample.
  if (process.env.SCREENS_DATA === "demo") await seedWebsite();
  else await seedNorthfield();
}
