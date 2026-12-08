# Menu and page frame

It changes how the menus in `admin-menu.md` and `learner-menu.md` are shown, not what they hold.

## The menu (computers and tablets)

- A panel down the left of every page, in a soft pastel colour chosen by an administrator for the whole site (below). Light mode shows the colour as a pale wash, slightly deeper at the top; dark mode shows a soft tint of it on dark, never a solid block. The page area keeps the standard light and dark backgrounds.
- At the top: the logo and site name. The logo keeps its size and place whether the menu is open or collapsed. A small round button on the menu's right edge, level with the logo, collapses the menu to icons (arrow pointing left) or opens it again (arrow pointing right). The choice is remembered on that device.
- Learning first (Home, Learning, Record, Catalogue, then items for later in grey), then a group lead's own group, then Administration.
- Each area has its own icon from the Kanati LMS icon set, drawn for this product: a line drawing with a soft coloured shape behind it, in the area's colour. Items not built yet are grey.
- Expanded: an administration heading with several pages opens beneath itself, as before; the heading holding the current page is open.
- Collapsed to icons: each icon shows its name when pointed at. A heading with several pages opens its pages in a small panel beside the menu, when pointed at, tapped or chosen by keyboard (Enter or Space opens it, the arrow keys move through it, Escape closes it and returns to the icon). Choosing a page, clicking elsewhere or moving away closes it. A heading with one page goes straight there. Without scripts, a heading goes to its first page.
- At the foot: your picture (initials), name and user type, which opens the account menu (your details, account pages and Log out); notifications; and a Light / Dark switch. Collapsed, these stack as icons.

## The top bar

This section first described a page with no top bar and a search box marked "coming soon". Both have changed: since the Kanati style every page on a computer or tablet has a glass top bar with the button that shows or hides the menu, the page's name, search, notifications and help, and the page's main action (`kanati-style.md`, "Top bar"). Search is built: one search across courses, guides, Help answers and, for staff, people and groups (`app/routes/app/search.tsx`).

## Phones

Phones have no side menu: a small top row (logo, page name, search, notifications and the account menu) stays above the page, frosted once the page scrolls, and a bar along the bottom holds the same five places as the menu, in the same order: Home, Learning, Record, Catalogue and Help, each an icon with its word (`learner-design.md`, section 1).

## Menu colour

Site and branding has a "Menu colour" choice: soft blue (the default), sage, lavender, peach, sand or plain (white, or dark grey in dark mode). Each is a pastel pair for light and dark mode whose text and icons meet WCAG 2.2 AA contrast. Changing it is previewed, listed in Change history and can be undone, like every setting.

## Back in the top bar

Every page names itself once, in the top bar, with Back to its parent before the name: "‹ Settings / Security alerts", "‹ People / Amira Hassan", "‹ Fire Safety / Learners". There is no second row under the bar. Back is a navigation landmark named "Breadcrumb", heard as "Back to Settings".

- Where a page sits (its trail) is worked out from the menus and the page's own name: the menu page it sits under (in the administration menu, the learner menu, a group manager's "Your group", the account menu, Help or Guides), then what the page adds, then the page. It uses the organisation's own words for the menus.
- Back leads to the step above the page in that trail, always: a person to People, a question to its bank, a course's Learners page to the course, a guide to Guides. A tab of a page leads above the page (a person's Performance tab to People), and a later step of a flow at the same address to the step before it (Add, from "Connect Microsoft 365").
- A menu page leads to the heading it is listed under when that heading stands for its pages: Groups, Profile fields and Progress resets to People, Reviews to Courses, Learning records to Reports, every Settings page to Settings (on a computer its first page, Site and branding, with the list of Settings pages beside it). A heading's own first page, and a menu page with nothing above it (Home, Learning, People, the Dashboard), has no Back.
- Back never follows where the person came from, so it means the same thing every time and nothing about where people go is kept, in the browser or anywhere else. 
- On a phone, where the top bar is not shown, Back is a row above the page with the parent's name only ("‹ People"), at least 44 pixels to press; the page names itself in its own heading below it. There, Back to Settings opens the list of Settings pages as a screen by itself, with the page just left marked in it (the page's own address with `?list=1`), and the list has no Back above it; this is also the way up from the first Settings page, which has no Back on a computer.
- A line under the name that only repeats where the page sits ("Settings") is left out when Back says it.

The course builder has no Back in the frame's bar: it draws its own frame, with Back to Courses in its top bar (`course-builder.md`, section 16). The course view draws its own frame with its own way back to Learning.

### How a page declares where it sits

A page declares nothing to get a trail, and so Back: the menus and its `title` give it. A page adds only what the menus cannot know, through `frame.trail` in its route `handle` (`app/lib/frame.ts`, `app/lib/trail.ts`), which is given the page's loader data, the address's search part and `t` for the organisation's Labels:

    export const handle: FrameHandle<Loaded> = {
      title: "Person",
      frame: { title: "label", trail: (d) => (d ? { name: d.person.name, tab: "Performance" } : undefined) },
    };

- `name`: the page's own name when its `title` is not it (a person's name, a course's title, "Group settings").
- `path`: steps between the menu page and this one (the course for a course's pages; Question banks and the bank for a question).
- `tab`: the part of the page being shown, left out on its first part.
- `under`: the menu page it sits under when its address does not say (a group's Exam integrity sits under its Reports; a course's page under Learning or the Catalogue).

## Who can and cannot

- Every signed-in person can see the frame with the menu their user type allows; the frame gives nobody a page they cannot open, a learner's menu holds no administration, and each role is refused the pages it does not have. Tests: M1, D3.
- Everyone can go Back to a page in the menus they can see, or to the page the current page names above it; nobody can use Back to reach a page they cannot open, and it keeps nothing about where anyone has been. Tests: BM1, BM7, DH7.
