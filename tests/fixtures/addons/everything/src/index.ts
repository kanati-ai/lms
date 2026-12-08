import { type AddonSite, defineAddon } from "kanati-lms/add-on";

/**
 * The example add-on's server code (tests only). It adds something to every place and uses every kind of access,
 * each through the one object it is handed, and has more than one of several places, each by its key.
 */

/** Counts each event it is told about, in its own records, with the last one's details. */
const count = (name: string) => async (site: AddonSite, details: object) => {
  const key = `events:${name}`;
  const seen = ((await site.storage.get(key)) as { n: number } | undefined)?.n ?? 0;
  await site.storage.set(key, { n: seen + 1, last: details });
};

/** What both pages and the panel show: figures read through each kind of read access. */
async function figures(site: AddonSite) {
  const [people, contacts, groups, courses, enrolments, completions, results, certificates, keys] =
    await Promise.all([
      site.people.names(),
      site.people.contact(),
      site.groups.list(),
      site.courses.list(),
      site.enrolments.list(),
      site.completions.list(),
      site.results.list(),
      site.certificates.list(),
      site.storage.keys("events:"),
    ]);
  const events: Record<string, number> = {};
  for (const key of keys)
    events[key.slice("events:".length)] = ((await site.storage.get(key)) as { n: number }).n;
  // A published course's whole content, and its own files.
  let words = 0;
  for (const c of courses) {
    const content = await site.courses.content(c.id);
    for (const part of content?.parts ?? [])
      for (const item of part.items)
        if (item.kind === "page")
          for (const b of item.blocks) if ("text" in b) words += b.text.split(/\s+/).filter(Boolean).length;
  }
  const files = await site.files.list();
  const note = await site.files.get("note.txt");
  return {
    greeting: String(site.settings.greeting),
    tone: String(site.settings.tone),
    showTotals: site.settings.showTotals === true,
    people: people.length,
    contacts: contacts.length,
    groups: groups.length,
    courses: courses.slice(0, Number(site.settings.limit)).map((c) => ({ id: c.id, title: c.title })),
    enrolments: enrolments.length,
    completions: completions.length,
    results: results.length,
    certificates: certificates.length,
    events,
    words,
    files: files.map((f) => ({ name: f.name, size: f.size })),
    note: note ? new TextDecoder().decode(note.bytes) : "",
  };
}

export default defineAddon({
  adminPage: {
    load: (site) => figures(site),
    async act(site, { viewer, form }) {
      if (form.intent === "note") {
        await site.storage.set("note", { text: String(form.text ?? "").slice(0, 200), by: viewer.id });
        return { ok: true, message: "Note kept." };
      }
      if (form.intent === "email") {
        const r = await site.email.send({
          to: viewer.id,
          subject: "From the example add-on",
          text: `${site.settings.greeting} {firstName},\n\nThis came from the example add-on on {site}.`,
        });
        return { ok: r.ok, message: r.ok ? "An email to you is in the queue." : r.message };
      }
      if (form.intent === "enrol") return site.enrolments.enrol(String(form.courseId), String(form.userId));
      if (form.intent === "due")
        return site.enrolments.setDue(String(form.courseId), String(form.userId), form.day || null);
      if (form.intent === "nudge") {
        const [first] = await site.courses.list();
        const r = await site.email.send({
          to: viewer.id,
          email: "nudge",
          values: { course: first?.title ?? "a course", greeting: String(site.settings.greeting) },
        });
        return { ok: r.ok, message: r.ok ? "The example nudge to you is in the queue." : r.message };
      }
      if (form.intent === "file") {
        await site.files.put("note.txt", String(form.text ?? "").slice(0, 200), "text/plain");
        return { ok: true, message: "File kept." };
      }
      if (form.intent === "break") throw new Error("The example add-on broke on purpose.");
      return { ok: false, message: "Nothing to do." };
    },
  },

  adminPages: {
    notes: {
      async load(site) {
        return { notes: (await site.storage.keys("note")).length };
      },
    },
  },

  learnerPages: {
    more: {
      async load(site, { viewer }) {
        // What was set for the badge in the Look stage of each course this learner has finished.
        const done = await site.completions.list({ userId: viewer.id });
        const badges = [];
        for (const c of done) {
          const look = await site.courses.look(c.courseId, "badge");
          if (look)
            badges.push({
              courseId: c.courseId,
              words: String(look.words ?? ""),
              colour: String(look.colour ?? ""),
            });
        }
        return { badges };
      },
    },
  },

  dashboardPanels: {
    second: {
      async load(site) {
        return { courses: (await site.courses.list()).length };
      },
    },
  },

  recordActions: {
    thanks: {
      async run(site, { courseId }) {
        const look = await site.courses.look(courseId, "badge");
        return {
          ok: true,
          message: look ? `Thanks. Your badge says: ${String(look.words ?? "")}.` : "Thanks.",
        };
      },
    },
  },

  reports: {
    finished: {
      purpose: "Who has finished which course, and when: an example report from an add-on.",
      columns: [
        { key: "learner", label: "Learner", description: "The person's name." },
        { key: "course", label: "Course", description: "The course's title." },
        { key: "finished", label: "Finished", description: "The day they finished it.", unit: "date" },
      ],
      filters: ["course", "group", "dates", "search"],
      async rows(site) {
        const [done, people, courses] = await Promise.all([
          site.completions.list(),
          site.people.names(),
          site.courses.list(),
        ]);
        return done.map((d) => ({
          learner: people.find((p) => p.id === d.userId)?.name ?? "",
          course: courses.find((c) => c.id === d.courseId)?.title ?? "",
          finished: d.completedAt,
          courseId: d.courseId,
          userId: d.userId,
          date: d.completedAt,
        }));
      },
    },
    people: {
      columns: [
        { key: "name", label: "Name" },
        { key: "type", label: "User type" },
        { key: "active", label: "Active" },
      ],
      filters: ["search"],
      async rows(site) {
        return (await site.people.names()).map((p) => ({
          name: p.name,
          type: p.userType,
          active: p.active ? "yes" : "no",
          userId: p.id,
        }));
      },
    },
  },

  emails: {
    nudge: {
      about: "A short note from the example add-on",
      when: "When an administrator presses Send me the nudge on its page",
      subject: "A note about {course}",
      text: "{greeting} {firstName},\n\nThis note about {course} comes from the example add-on on {site}.\n\n{site}",
      placeholders: { course: "a course's title", greeting: "the greeting in its settings" },
    },
  },

  learnerPage: {
    async load(site, { viewer }) {
      const mine = await site.completions.list({ userId: viewer.id });
      const me = (await site.people.names()).find((p) => p.id === viewer.id);
      return {
        greeting: `${site.settings.greeting}${me ? `, ${me.name}` : ""}`,
        finished: mine.length,
        visits: ((await site.storage.get(`visits:${viewer.id}`)) as number | undefined) ?? 0,
      };
    },
    async act(site, { viewer }) {
      const key = `visits:${viewer.id}`;
      const visits = (((await site.storage.get(key)) as number | undefined) ?? 0) + 1;
      await site.storage.set(key, visits);
      return { ok: true, message: `Counted: ${visits}.` };
    },
  },

  dashboardPanel: {
    async load(site) {
      const f = await figures(site);
      return { people: f.people, completions: f.completions, events: f.events, showTotals: f.showTotals };
    },
  },

  recordAction: {
    async run(site, { viewer, courseId }) {
      const [done] = await site.completions.list({ userId: viewer.id, courseId });
      if (!done) return { ok: false, message: "Finish the course first." };
      const title = (await site.courses.outline(courseId))?.title ?? "the course";
      const name = (await site.people.names()).find((p) => p.id === viewer.id)?.name ?? "";
      await site.storage.set(`shared:${viewer.id}:${courseId}`, { at: done.completedAt });
      if (site.settings.contactService === true)
        await site.fetch("https://badges.example.test/share/new", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, course: title, date: done.completedAt.slice(0, 10) }),
        });
      return { ok: true, message: `Shared ${title}.`, link: { label: "See the badge", href: "/record" } };
    },
  },

  events: {
    "course.completed": count("course.completed"),
    "certificate.issued": count("certificate.issued"),
    "enrolment.created": count("enrolment.created"),
    "person.added": count("person.added"),
    "exam.submitted": count("exam.submitted"),
  },
});
