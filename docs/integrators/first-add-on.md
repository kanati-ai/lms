# Making your first add-on

A walk through making a small add-on for Kanati LMS, from an empty folder to a page in administration that lists the site's published courses, switched on and working.

## What you are making

An add-on is a folder with one description file, `addon.json`, and its code. It plugs into the places the product offers, such as a page in administration, a dashboard panel or a report, and reaches the site's data only through the one object the product hands it, with the access it asked for and nothing else.

The add-on on this page, Course count, adds one page under the Courses heading of the administration menu. The page lists the site's published courses under a heading that an administrator can change.

The full rules come with Kanati LMS's source code, in three documents: The add-on description file, for every field of the description file; What an add-on's code is handed; and Add-ons, for how add-ons work on a site.

## 1. Make its folder

A site's add-ons live in the `addons` folder beside the product, one folder each. The hosting setting `KANATI_ADDONS_DIR` names another folder instead.

```text
addons/
  course-count/
    addon.json
    src/index.ts
    src/screens.tsx
```

## 2. Write the description file

`addon.json` says what the add-on is, where it adds something, what access it needs and which files hold its code. People read exactly this before they switch it on.

```json
{
  "id": "example/course-count",
  "name": "Course count",
  "version": "0.1.0",
  "kind": "add-on",
  "summary": "A page for administrators that lists the site's published courses.",
  "author": { "name": "Example Ltd", "url": "https://example.com" },
  "licence": "MIT",
  "worksWith": ">=1.0.0 <2.0.0",
  "adds": [{ "place": "page.admin", "label": "Course count", "section": "Courses" }],
  "needs": ["courses.read"],
  "settings": [{ "key": "heading", "label": "Heading", "type": "text", "default": "Published courses" }],
  "entry": "src/index.ts",
  "screens": "src/screens.tsx"
}
```

- `id` is your name and the add-on's name joined by `/`, in lower case letters, digits and hyphens. It never changes once published.
- `licence` is one of MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause or ISC.
- `worksWith` is the range of product versions it works with. The site compares it with the three numbers of its own version, leaving out anything after them, so a site on `1.0.0-beta.2` counts as `1.0.0`. An add-on outside the range cannot be switched on.
- `adds` lists each place, with the label people see. A `page.admin` names the menu heading it goes under with `section`: People, Courses, Reports, Messages, Settings or Records, and Settings if left out.
- `needs` asks only for `courses.read`, the access the page uses.
- `settings` gives it one setting of its own, a text field with a default.
- `screens` is needed because the add-on draws a page. It must be a different file from `entry`.

A field the format does not have is refused, so a mistyped name is caught.

## 3. Write its server code

The entry file exports one object, made with `defineAddon`, with one named part for each place. It runs only on the server. `load` is called when the page opens and is handed `site`, the add-on's way into the site.

```ts
import { defineAddon } from "kanati-lms/add-on";

export default defineAddon({
  adminPage: {
    async load(site) {
      const courses = await site.courses.list();
      return {
        heading: String(site.settings.heading),
        titles: courses.filter((c) => c.published && !c.archived).map((c) => c.title),
      };
    },
  },
});
```

`site.courses.list()` needs `courses.read`. Using a part of `site` the add-on did not ask for throws an error and is written to the site's audit log. `site.settings` holds each setting as saved on the add-on's page, or its default. What `load` returns is sent to the browser as JSON, so keep it to plain data.

## 4. Write its screen

The screens file exports one object, made with `defineScreens`, with a React component for each thing the add-on draws. The product draws the frame around the page (the menu, the top bar and the trail); the component draws what is inside, and is given what `load` returned as `data`.

```tsx
import { defineScreens } from "kanati-lms/add-on";

function AdminPage({ data }: { data: unknown }) {
  const d = data as { heading: string; titles: string[] };
  return (
    <section className="k-card p-5" aria-labelledby="course-count-h">
      <h2 id="course-count-h" className="k-ct">
        {d.heading}: {d.titles.length}
      </h2>
      <ul className="mt-3 list-disc pl-5">
        {d.titles.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}

export default defineScreens({ AdminPage });
```

The product's class names, such as `k-card`, `k-ct` and `k-btn`, can be used as they are. Every screen must meet WCAG 2.2 AA in light and dark, at phone, tablet and desktop widths.

An add-on may import its own files, packages such as `react` and `react-router`, `kanati-lms/add-on` and `kanati-lms/screens` (the product's shared screen parts). An import of any other of the product's files, of the database's packages or of the host's own modules stops the build.

## 5. Build it into the site

Add-ons are built in when the site is built, for Node.js and Cloudflare alike; a running site never fetches code. Build the site as usual (`npm run build`), or start the development server (`npm run dev`) again after adding the folder.

Every description file is checked as the site is built. A fault stops the build with a message naming the add-on's folder and the field, such as:

```text
The add-on in course-count cannot be built in. addon.json, licence: Use one of the accepted licences: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause or ISC.
```

A missing entry or screens file, a file outside the add-on's own folder and two add-ons with the same id stop the build too.

## 6. Switch it on

Every add-on is off until an administrator switches it on.

1. Open Settings, **Add-ons**. Course count is listed under **On this site**, with what it adds and its switch.
2. Press its name to open its page. It shows what it adds, the access it needs in plain words, anything it sends off the site, and **Its settings**.
3. Press **Switch on**. **Check before switching on** lists the access it will get and what it adds.
4. Press **Switch on Course count**.

The menu now has **Course count** under Courses, at `/admin/more/example/course-count`. Change **Heading** under **Its settings** and press **Save settings**, and the page shows the new heading. Every change is in the change history, with undo.

## Where to go next

- More places: a learner page, a dashboard panel, a button on a learner's Record, a report, a course block, a part of the Look stage, an email and something done when an event happens. Each is set out in What an add-on's code is handed, which comes with the source code.
- More than one of a place: give each part a `key`, and find its code under the plural name, such as `adminPages[key]`.
- Forms: a form with `method="post"` and no address on the page is sent to the add-on's own `act`, which returns a result with `ok`, a `message` and optionally a `link`.
- Sending data off the site: list every address in `sends`, which people see, flagged, before they switch the add-on on. `site.fetch` reaches only those addresses.
- Sharing it with other sites: Making an add-on or skin for the catalogue, which comes with the source code, sets out the rules and how to send an add-on in to the catalogue.
