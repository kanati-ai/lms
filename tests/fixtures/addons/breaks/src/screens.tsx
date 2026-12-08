import { defineScreens } from "kanati-lms/add-on";

/** Screens that fail as they are drawn (tests only): a block and a part of the Look stage. */
function Broken(): never {
  throw new Error("This screen broke on purpose.");
}

export default defineScreens({
  Blocks: { broken: { Edit: Broken, View: Broken } },
  Looks: { broken: { Edit: Broken } },
});
