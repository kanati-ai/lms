# What an add-on's code is handed

An add-on reaches a site only through what the product hands it. This page sets out the two files an add-on gives, the one object its server code is handed, and what each part must give back. The description file is in `description-file.md`; how add-ons work on a site is in `docs/features/add-ons.md`.

While the product's version is below 1.0 a minor version may change this interface; the release notes say so.

## What an add-on may import

- Its own files.
- Packages, such as `react` and `react-router`.
- `kanati-lms/add-on`: the types on this page, and the helpers `defineAddon` and `defineScreens`.
- `kanati-lms/screens`: the product's shared screen parts (tags, avatars, setting rows, card heads). The product's class names (`k-card`, `k-btn`, `k-field` and the rest) can be used as they are.

Nothing else of the product's: the build stops at an import of any other of its files, of the database's packages or of the host's own modules.

## The entry file: server code

The file named by `entry` exports one object by default, with one named part for each place the add-on adds to. It never runs in a browser.

```ts
import { defineAddon } from "kanati-lms/add-on";

export default defineAddon({
  // page.admin and page.learner
  adminPage: {
    async load(site, { viewer, query }) {
      return { courses: await site.courses.list() };
    },
    async act(site, { viewer, form }) {
      await site.storage.set("note", form.text);
      return { ok: true, message: "Note kept." };
    },
  },
  // dashboard.panel
  dashboardPanel: {
    async load(site, { viewer }) {
      return { finished: (await site.completions.list()).length };
    },
  },
  // record.action
  recordAction: {
    async run(site, { viewer, courseId }) {
      return { ok: true, message: "Shared.", link: { label: "See the badge", href: "/record" } };
    },
  },
  // event
  events: {
    "course.completed": async (site, { userId, courseId }) => {
      await site.storage.set(`done:${userId}:${courseId}`, true);
    },
  },
  // report, by its key
  reports: {
    finished: {
      purpose: "Who has finished which course, and when.",
      columns: [
        { key: "learner", label: "Learner" },
        { key: "finished", label: "Finished", unit: "date" },
      ],
      filters: ["course", "group", "dates", "search"],
      async rows(site) {
        const names = await site.people.names();
        return (await site.completions.list()).map((c) => ({
          learner: names.find((p) => p.id === c.userId)?.name ?? "",
          finished: c.completedAt,
          courseId: c.courseId,
          userId: c.userId,
          date: c.completedAt,
        }));
      },
    },
  },
  // email, by its key
  emails: {
    nudge: {
      about: "A short note about a course",
      when: "When an administrator asks for it",
      subject: "A note about {course}",
      text: "Hello {firstName},\n\nA note about {course}.\n\n{site}",
      placeholders: { course: "a course's title" },
    },
  },
});
```

| Part | Place | Called | Gives back |
| --- | --- | --- | --- |
| `adminPage.load`, `learnerPage.load` | `page.admin`, `page.learner` | When the page opens | The page's data: plain data, as it is sent to the browser as JSON |
| `adminPage.act`, `learnerPage.act` | The same | When a form on the page is sent, with its fields as text | A result: `ok`, a `message`, and optionally a `link` |
| `dashboardPanel.load` | `dashboard.panel` | When the dashboard opens | The panel's data |
| `recordAction.run` | `record.action` | When a learner presses the button on a course they have finished | A result |
| `events[name]` | `event` | When the event happens | Nothing |
| `reports[key]` | `report` | `rows` when the report is opened, downloaded or exported, with `viewer` and the `filters` it offers | Its rows: a cell for each column by the column's key, and optionally `courseId`, `userId` and `date`, which the course, group and date filters go by |
| `emails[key]` | `email` | Never: it is the email's standard wording, read by Notifications and when the add-on sends it | |

A part with a key is found under the plural name by that key: `adminPages[key]`, `learnerPages[key]`, `dashboardPanels[key]` and `recordActions[key]`, each the same shape as the part without a key. The part without a key keeps its name (`adminPage` and the rest).

- A report's `columns` each have a `key`, a `label`, an optional `description` and an optional `unit` (number, percent, date, hours, people, minutes or attempts). Its `filters` are any of `course`, `group`, `dates` and `search`. The product applies them to the rows itself and shows only those it offers; `filters` is handed to `rows` as `{ courseId, groupId, from, to, q }`, each empty when it is not set, so it can read less. Up to 30 columns and 10,000 rows; a cell is text or a number.
- An email's `subject` is up to 150 characters and its `text` up to 5,000. They can use `{name}`, `{firstName}`, `{site}` and `{signInLink}`, and each of its own `placeholders`, which it fills in when it sends. Only a placeholder named `link` or ending in `Link` (such as `{reportLink}`) that holds a web address is shown as a link, or as a button when it stands alone in its paragraph; any other value is shown as text, so a name or a title can never become the email's button. An administrator can switch it off and change its wording in Notifications.

- `viewer` is `{ id }`: who is looking at the page or pressing the button.
- `query` is what follows the question mark in the page's address.
- A result's `link` is shown only when it is a page of the site (starting `/`) or an https address.
- Each part is given eight seconds. One that throws or runs out of time does not break the product's own page or action; the failure is recorded and the place says so.

### Events

| Event | Details |
| --- | --- |
| `course.completed` | `userId`, `courseId` |
| `certificate.issued` | `userId`, `courseId`, `certificateId` |
| `enrolment.created` | `userId`, `courseId` |
| `person.added` | `userId` |
| `exam.submitted` | `userId`, `courseId`, `itemId`, `attemptId` |

An event carries ids only. What they refer to is read through the access the add-on has.

## The screens file: what it draws

The file named by `screens` exports one object by default: a React component for each thing the add-on draws. It runs on the server for the first drawing and in the browser after.

```tsx
import { type ActionResult, defineScreens } from "kanati-lms/add-on";
import { Form } from "react-router";

function AdminPage({ data, result }: { data: unknown; result?: ActionResult }) {
  const d = data as { courses: { id: string; title: string }[] };
  return (
    <section className="k-card p-5">
      {result && <p role="status">{result.message}</p>}
      <ul>
        {d.courses.map((c) => (
          <li key={c.id}>{c.title}</li>
        ))}
      </ul>
      <Form method="post">
        <label htmlFor="note">A note</label>
        <input id="note" name="text" className="k-field" />
        <button type="submit" className="k-btn k-btn-pri">Keep</button>
      </Form>
    </section>
  );
}

export default defineScreens({ AdminPage });
```

| Component | Given |
| --- | --- |
| `AdminPage`, `LearnerPage` | `data` (what `load` returned) and `result` (what `act` returned for the form just sent) |
| `DashboardPanel` | `data` |
| `AdminPages[key]`, `LearnerPages[key]`, `DashboardPanels[key]` | The same, for a part with a key |
| `Blocks[key]` | A course block: `Edit`, its form in the course builder; `View`, how learners see it, given `data`; and optionally `blank`, the data a new block starts with |
| `Looks[key]` | Something in the Look stage: `Edit`, its form |

A block's or a Look part's `Edit` is given `data` (what is set so far, a plain object), `onChange(data)` (hand back the whole of it on each change), `disabled` (true when the course cannot be changed now) and `idPrefix` (a prefix for its fields' ids, unique on the page, so each label finds its field). What it keeps is stored with the course, up to 20,000 characters as JSON.

```tsx
import { type BlockEditProps, defineScreens } from "kanati-lms/add-on";

function FlipEdit({ data, onChange, disabled, idPrefix }: BlockEditProps) {
  return (
    <>
      <label htmlFor={`${idPrefix}-front`} className="k-label">Front of the card</label>
      <input
        id={`${idPrefix}-front`}
        className="k-field"
        value={String(data.front ?? "")}
        disabled={disabled}
        onChange={(e) => onChange({ ...data, front: e.target.value })}
      />
    </>
  );
}

function FlipView({ data }: { data: Record<string, unknown> }) {
  return <p>{String(data.front ?? "")}</p>;
}

export default defineScreens({ Blocks: { flip: { blank: { front: "" }, Edit: FlipEdit, View: FlipView } } });
```

An add-on's screens are drawn in the browser only: on the server their place is left empty, so a screen that fails can never fail the page. A screen that fails in the browser is replaced by one line.

The product draws the frame around a page: the menu, the top bar with the page's name, and the trail. The component draws what is inside. A form with `method="post"` and no address is sent to the add-on's own `act`. The button of `record.action` is drawn by the product, with the label from the description file.

Every screen must meet WCAG 2.2 AA in light and dark at phone, tablet and desktop widths (`contributing.md`).

## The object: `site`

Every server part is handed `site`. Each part of it is there for every add-on; using one the add-on did not ask for in `needs` throws an `AddonAccessError` and is written to the site's audit log.

| Part | Needs | What it does |
| --- | --- | --- |
| `site.addon` | | The add-on's own `id`, `name` and `version` |
| `site.settings` | | Its own settings by key: each value saved on its page in Add-ons, or the default from its description file |
| `site.people.names()` | `people.names` | Each person's `id`, `name`, `userType` and whether they are `active` |
| `site.people.contact()` | `people.contact` | Each person's `id`, `email` and profile `fields` (`key`, `label`, `value`) |
| `site.groups.list()` | `groups.read` | Each group's `id`, `name` and `memberIds` |
| `site.courses.list()` | `courses.read` | Each course's `id`, `title`, whether it is `published` and whether it is `archived` |
| `site.courses.outline(courseId)` | `courses.read` | A published course's `title`, `description`, `cpdHours` and `parts`, each with its items' `id`, `kind` and `title`; `null` when it is not published |
| `site.courses.content(courseId)` | `courses.read` | A published course's whole content: its `outcomes`, and each part's `title`, `intro` and items, with a page's `lead` and `blocks` (the words of each), a video's `transcript` and a document's `description` and `fileName`. A quick question's answers come without which is right or what each says back; a test gives its title only; another add-on's block comes without its `data`. `null` when it is not published |
| `site.courses.look(courseId, key)` | `courses.read` | What was set in this add-on's part of the Look stage for the published course, or `null` |
| `site.enrolments.list(filter)` | `enrolments.read` | Each enrolment's `userId`, `courseId`, `status`, `source` and dates |
| `site.enrolments.progress(courseId, userId)` | `enrolments.read` | How far through the person is, 0 to 100, or `null` when they are not on the course |
| `site.enrolments.enrol(courseId, userId)` | `enrolments.write` | Enrols the person on a published course |
| `site.enrolments.setDue(courseId, userId, day)` | `enrolments.write` | Sets the due date (`2027-02-01`) or clears it (`null`) |
| `site.completions.list(filter)` | `completions.read` | Each completion's `userId`, `courseId` and `completedAt` |
| `site.results.list(filter)` | `results.read` | Each test handed in: `userId`, `courseId`, `itemId`, `attempt`, `percent`, `passed`, `submittedAt` and `topics` (`name`, `right`, `total`) |
| `site.certificates.list(filter)` | `certificates.read` | Each certificate's `id`, `number`, `userId`, `courseId`, `courseTitle`, `learnerName` and dates |
| `site.email.send({ to, subject, text })` | `email.send` | Queues one email to a person on the site (`to` is their id). `{name}`, `{firstName}` and `{site}` are filled in. A subject of up to 150 characters and text of up to 5,000 |
| `site.email.send({ to, email, values })` | `email.send` | Queues one of the emails it lists in Notifications (`email` is its key), in the wording the site keeps for it, with its own details from `values` (text or numbers, only those it lists). Refused while the email is switched off |
| `site.storage.get(key)`, `set(key, value)`, `remove(key)`, `keys(prefix)` | `storage.own` | The add-on's own records. A key of up to 200 letters, digits and `. : - / _`; a value that can be written as JSON, up to 100,000 characters; up to 10,000 records |
| `site.files.put(name, bytes, type)`, `get(name)`, `remove(name)`, `list()` | `storage.own` | The add-on's own files, in the site's file storage. A name of up to 100 letters, digits and `. - _`; bytes (or text) of up to 5 MB; a type such as `image/png`; up to 50 MB and 500 files in all. Putting a name again replaces it. `get` gives `bytes`, `type` and `size`; `list` gives each file's `name`, `type`, `size` and `updatedAt`. The site's file address never serves them |
| `site.fetch(address, init)` | An entry in `sends` | Contacts an https address at or under one in `sends`, on the same host. A reply that points elsewhere is handed back, not followed |

`filter` is `{ courseId, userId }`, either or both, or left out for everything. Dates are text in the ISO form (`2026-11-13T09:30:00.000Z`).

There is nothing in `site` for exam questions or answers, the audit log, sign-in, notes or the site's settings, and no access gives them.

## Its own settings

Each entry of `settings` in the description file becomes a field on the add-on's page in Add-ons: `text` and `web-address` a text field, `number` a number field, `on-off` a switch, `choice` a list of its `options`. A value is kept only when it fits its type, and a web address must start `https://`. The add-on reads them from `site.settings`, where a setting never saved holds its default. Each change is listed in the change history and can be undone there.
