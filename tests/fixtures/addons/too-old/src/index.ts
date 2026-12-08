import { defineAddon } from "kanati-lms/add-on";

/** An add-on for a version long gone (tests only). Were it ever run, it would leave a record saying so. */
export default defineAddon({
  events: {
    "person.added": async (site) => {
      await site.storage.set("ran", true);
    },
  },
});
