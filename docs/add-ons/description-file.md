# The add-on description file

Every add-on and every skin has one description file, `addon.json`, at the top of its folder. The site, the catalogue's checks and the person adding it all read this file, so it says plainly what the add-on is, what it adds, what it needs and where its data goes. 

What an add-on's code is handed: `interface.md`.

## An example

```json
{
  "id": "kanati/shareable-badges",
  "name": "Shareable badges",
  "version": "1.3.0",
  "kind": "add-on",
  "summary": "A badge beside each certificate that learners can add to their professional profiles.",
  "author": { "name": "Kanati", "url": "https://kanati.ai" },
  "licence": "MIT",
  "source": "https://github.com/example/shareable-badges",
  "worksWith": ">=0.6.0 <0.8.0",
  "adds": [
    { "place": "record.action", "label": "Share" },
    { "place": "course.look", "key": "badge", "label": "Badge design" },
    { "place": "report", "key": "shared", "label": "Badges shared" }
  ],
  "needs": ["courses.read", "completions.read", "certificates.read"],
  "sends": [
    {
      "to": "the badge service",
      "address": "https://badges.example.org",
      "what": "the learner's name, the course name and the date",
      "when": "only when that learner presses Share"
    }
  ],
  "entry": "src/index.ts",
  "screens": "src/screens.tsx"
}
```

## Fields

| Field | Required | What it holds |
| --- | --- | --- |
| `id` | Yes | The author's catalogue name and the add-on's name, joined by `/`, in lower case letters, digits and hyphens. Never changes once published. |
| `name` | Yes | The name people see, up to 40 characters. |
| `version` | Yes | The add-on's own version, as three numbers (`1.3.0`). The first rises when something it did stops working the old way, the second when it gains something, the third for fixes. |
| `kind` | Yes | `add-on` (has code) or `skin` (no code). |
| `summary` | Yes | One sentence, up to 160 characters, saying what it does for the people who use it. |
| `author` | Yes | `name`, and optionally `url`. |
| `licence` | Yes | The add-on's licence, as its standard short name. The contributor guide lists the licences the catalogue accepts. |
| `source` | Catalogue only | Where its source can be read. |
| `worksWith` | Yes | The product versions it works with, as a range (`>=0.6.0 <0.8.0`). A site refuses to add it, or to update to a version outside the range, until a newer version of the add-on covers it. |
| `adds` | Add-ons | Each place it adds something, with the label people will see. Listed under "What it adds" before anyone adds it. An `event` names which with `event`; a `page.admin` may name the menu heading it goes under with `section` (People, Courses, Reports, Messages, Settings or Records; Settings if left out). A `key` (lower case letters, digits and hyphens, starting with a letter, up to 40) names which of its parts this is: required for a `report`, `course.block`, `course.look` and `email`, and for every `page.admin`, `page.learner`, `dashboard.panel` and `record.action` but one when it adds more than one of them. |
| `needs` | Add-ons | The access it asks for, from the list below. It is handed nothing else. |
| `sends` | If any | Every kind of data that leaves the site: who it goes to (`to`), the web address contacted (`address`, starting https://), what, and when. Shown, flagged, before anyone adds it, and named in the site's privacy notice once it is switched on. An add-on may contact only the places named here. |
| `settings` | No | The add-on's own settings: for each, a key, a label, a type (`text`, `number`, `on-off`, `choice`, `web-address`), a default and, for `choice`, the options. Each default must fit its type, a web address starts `https://` or is empty, and no two share a key. Shown on its card in Add-ons and stored through the configuration model. |
| `entry` | Add-ons | The file the site loads when it builds the add-on in: its server code, which never runs in a browser. |
| `screens` | If it draws any | The file holding the screens it draws, which also runs in the browser. Needed by an add-on that adds a page, a dashboard panel, a course block or something in the Look stage, and never the same file as `entry`. |
| `skin` | Skins | The skin itself; see below. |

Unknown fields are refused, so a mistyped field name is caught rather than ignored.

## Places

An add-on can add to these places. Each is something the product provides and keeps working across versions; a place an add-on needs that is not listed here is added to the product for every add-on, never made for one.

| Place | What it adds |
| --- | --- |
| `page.admin` | A page in administration, with its own menu item under the section it names |
| `page.learner` | A page for learners, with its own menu item |
| `dashboard.panel` | A panel on the administrator's dashboard |
| `report` | A report in Reports, with the usual filters and spreadsheet download |
| `course.block` | A new kind of block in the course builder and the course view |
| `course.look` | Something in the course builder's Look stage, such as a badge design |
| `record.action` | A button on each finished course in a learner's Record |
| `email` | An email it can send through the site's email queue, listed in Notifications with its own on/off switch and wording |
| `event` | Something it does when a named event happens: a course finished, a certificate issued, someone enrolled, a person added, an exam handed in |
| `settings` | Its own settings card on the Add-ons page (added automatically when `settings` is given) |

An add-on may add more than one `page.admin`, `page.learner`, `dashboard.panel` and `record.action`: one of each without a key, and each other with a key of its own. It may add any number of reports, course blocks, Look parts and emails, each with its own key. No two parts of one place share a key. It lists each event once, and each address in `sends` once.

## Access

| Access | Lets it |
| --- | --- |
| `people.names` | See people's names and user types |
| `people.contact` | See people's email addresses and profile fields |
| `groups.read` | See groups and who is in them |
| `courses.read` | See courses and their content (never a test's questions or answers) |
| `enrolments.read` | See who is enrolled on what, with due dates and progress |
| `enrolments.write` | Enrol people and change due dates |
| `completions.read` | See who has finished what, and when |
| `results.read` | See test results and results by topic |
| `certificates.read` | See certificates |
| `email.send` | Send its own emails through the email queue |
| `storage.own` | Keep its own records and files, which no other add-on can reach |

Access to exam answers, the audit log, sign-in, other people's notes and the site's settings is never given to an add-on.

## Skins

A skin's description file has `"kind": "skin"`, no `adds`, `needs`, `sends` or `entry`, and a `skin` section:

```json
"skin": {
  "light": { "ground": "#f3efe6", "card": "#fffdf8", "ink": "#2b2a27", "muted": "#676056", "line": "#e2dccf" },
  "dark":  { "ground": "#1b1916", "card": "#25221d", "ink": "#efe9de", "muted": "#b4ab9b", "line": "#3a352d" },
  "panels": "solid",
  "corners": "soft",
  "shadows": "flat",
  "headings": "serif",
  "text": "system"
}
```

| Field | Values |
| --- | --- |
| `light`, `dark` | `ground` (behind the cards), `card`, `ink` (main words), `muted` (secondary words) and `line` (edges), each a colour code. Both are required. |
| `panels` | `glass` (see-through menu and top bar) or `solid` |
| `corners` | `round`, `soft` or `square` |
| `shadows` | `soft` or `flat` |
| `headings`, `text` | `system`, `serif` or `rounded`, or the name of a font file in the skin's folder (`.woff2`, its licence allowing use on websites) |

The site's own main colour is never part of a skin. Before a skin can be chosen, the site checks, in light and dark and with the site's own colour: words on cards and on the page at 4.5 to 1 or more, muted words at 4.5 to 1 or more, and edges of fields and buttons at 3 to 1 or more. The catalogue runs the same checks with each of the ready-made colours.

A skin's `line` colour may be soft: where it does not stand out from the card and the page by 3 to 1, the site draws the edges of fields in the first shade from it towards `ink` that does. The light colours must give dark words on a light page, and the dark colours light words on a dark page. Font files are not supported yet: a skin naming one is refused, so use `system`, `serif` or `rounded` for now. How a site uses skins: `docs/features/skins.md`.
