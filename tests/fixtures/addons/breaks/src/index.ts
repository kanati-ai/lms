import { defineAddon } from "kanati-lms/add-on";

/**
 * An add-on whose every part fails (tests only): one report throws, the other gives back something that is not a
 * report, and its email has no wording. The site must carry on around each.
 */
export default defineAddon({
  reports: {
    broken: {
      columns: [{ key: "x", label: "X" }],
      async rows() {
        throw new Error("The broken report broke on purpose.");
      },
    },
    odd: {
      columns: [{ key: "x", label: "X" }],
      async rows() {
        return "not rows" as never;
      },
    },
  },
});
