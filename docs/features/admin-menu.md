# Administration menu

What it holds, below, has not changed.



## What it does

The administration part of the left menu is grouped under seven headings. A heading opens to show its pages. The heading holding the page you are on is open; the others are closed until opened. Every admin feature on the roadmap already has its place, so the menu does not need to change shape as features arrive.

| Heading | Pages (in order) |
| --- | --- |
| Dashboard | Dashboard (the page administration opens on) |
| People | People, Groups, Profile fields, Progress resets, End dates (later), Merge duplicates (later) |
| Courses | Courses, Categories and tags, Reviews, Enrolment codes (later), File library (later) |
| Reports | Reports |
| Messages | Notifications and email log, Send feedback to Kanati (every member of staff), Announcements (later) |
| Settings | In three small groups. Your site: Site and branding, Labels, Help and support, Add-ons and skins (with Skins as one of its tabs; only while the hosting has add-ons and skins on, `KANATI_ADDONS=on`). Access and privacy: Sign-in and sessions, Terms and privacy, Data retention, Install statistics. Connected services: Integrations |
| Records | Change history, Audit log |

## Rules

- Each person sees only the pages their user type allows, and only the headings with at least one such page. Every staff member sees the Dashboard.
- A heading with a single page shows as a plain link named after that page (a reviewer sees "Reviews", not a "Courses" heading).
- Items marked "later" are on the roadmap for phase 2. They show greyed out with a "Later" label. They are not links, cannot be focused and have no page.
- New pages that are not built yet (Progress resets, Categories and tags, Labels) open a placeholder saying "Not built yet" with what the page will do. Each refuses anyone without its permission.
- Terms and privacy will apply to every user type: learners and all staff accept the current terms and privacy notice.
- With the menu collapsed to icons, each heading shows as its icon, with its name on hover and for screen readers. A heading with one page goes straight to it; a heading with several opens them in a panel beside the menu (pointing, tapping or the keyboard), and without scripts goes to its first page. See `menu-and-page-frame.md`.
- The headings work without JavaScript (they are native disclosure controls) and by keyboard.
- People and Groups keep their list and settings tabs.
- Reports, Purchases exists only while the hosting has the Integrations package on (`KANATI_INTEGRATIONS=on`; `course-purchases.md`). Settings, Integrations is always there: it is the home of everything the site connects to. From it are reached Learning records (the learning record connections page), AI and Connect Claude, which are not in the menu themselves, and, with the package on, Organisation sign-in (`single-sign-on.md`), Sell courses (`course-purchases.md`), Tell other systems (`webhooks.md`) and Let other systems in (`integrations-connections.md`). While one of those pages is open, the menu marks Integrations as the current page, and its trail is Settings › Integrations › the page.
- Settings's small headings (Your site, Access and privacy, Connected services) are plain words, not links and not focusable. Each names a list of its pages, so a screen reader announces "Your site, list, 4 items". They show in the open menu, in the side panel of the closed rail and in the phone's account panel.
- Every Settings page also has Settings' own list of pages beside it, in the same groups and for the same person, drawn from this menu (`next-gen-look.md`, "A settings form"). The menu's entries stay: the list is a second way to the same pages.
- A menu item may be named at more length than its page: Help and support opens Help, and Add-ons and skins opens Add-ons. The trail uses the page's own name.
- A page that an add-on adds (`add-ons.md`, the `page.admin` place) goes under the heading the add-on names, after that heading's own built pages and before any marked "later", for people who may open that heading's pages.  Under Settings it goes under one more small heading, From add-ons.

## Permissions

| Page | Permission |
| --- | --- |
| Dashboard | any staff user type |
| People, Profile fields, Progress resets, and the later People items | Manage people |
| Groups | Manage groups |
| Courses, Categories and tags, Enrolment codes, File library | Build and edit courses |
| Reviews | Review draft courses |
| Reports | See reports |
| Notifications and email log, Announcements, all Settings pages but Integrations; AI, Learning record connections and the Integrations package's pages | Change settings |
| Settings, Integrations (each person sees only the tiles they may open) and Connect Claude | Change settings or Build and edit courses |
| Change history | Change settings, Manage people or Manage groups |
| Audit log | See the audit log |
| Purchases (Integrations package only) | See purchases |

## Who can and cannot

- Every member of staff can open the Dashboard and sees only the headings and pages their user type allows; a learner or a group manager gets no administration menu and cannot open any administration page. Tests: D1, T4, Z9.
- A reviewer, content manager, reporter or custom user type can open the pages their permissions name; they cannot open any other page, even by typing its address. Tests: D3, T4, O8.
- Someone who can change settings sees every Settings page in Settings' own list; a content manager's list holds only Integrations, and they cannot reach the other Settings pages from it. Tests: CX2, DX27.
- Someone with **See purchases** can open Purchases while the hosting has the Integrations package on; a user type without that permission cannot open it, and without the package nobody can see it. Tests: CJ37, CJ1.
