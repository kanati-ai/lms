import { screens } from "virtual:kanati-addons/screens";
import { addons } from "virtual:kanati-addons/server";
import { expect, it } from "vitest";

// The add-on a release re-tests builds into the product as it is now (scripts/addon-retest/vitest.config.ts).
it("builds in with this version", () => {
  expect(addons.map((a) => a.description.id)).toEqual([process.env.KANATI_RETEST_ID]);
  const [addon] = addons;
  expect(addon?.server).toBeTruthy();
  if (addon?.description.screens) expect(screens[addon.description.id]).toBeTruthy();
});
