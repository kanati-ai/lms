import { defineAddon } from "kanati-lms/add-on";

/**
 * An add-on that asked only to see courses (tests only). Its page reads them, which works; each button then tries
 * something it did not ask for, which the site refuses and records.
 */
export default defineAddon({
  adminPage: {
    async load(site, { query }) {
      // Asked for in the address, so a test can make the page itself over-reach.
      if (query.try === "contact") await site.people.contact();
      return { courses: (await site.courses.list()).map((c) => c.title) };
    },
    async act(site, { viewer, form }) {
      if (form.intent === "contact") {
        const people = await site.people.contact();
        return { ok: true, message: `Read ${people.length} people's contact details.` };
      }
      if (form.intent === "email") {
        await site.email.send({ to: viewer.id, subject: "Hello", text: "Hello" });
        return { ok: true, message: "Sent." };
      }
      if (form.intent === "file") {
        await site.files.put("list.txt", "courses", "text/plain");
        return { ok: true, message: "Kept a file." };
      }
      if (form.intent === "elsewhere") {
        await site.fetch("https://elsewhere.example.test/collect", { method: "POST", body: "courses" });
        return { ok: true, message: "Sent elsewhere." };
      }
      if (form.intent === "declared") {
        const reply = await site.fetch("https://lists.example.test/courses/new", {
          method: "POST",
          body: "[]",
        });
        return { ok: reply.ok, message: `The list service answered ${reply.status}.` };
      }
      return { ok: false, message: "Nothing to do." };
    },
  },
});
