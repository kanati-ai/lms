# Review notes on a test site

Review notes let someone stepping through the real product on a test site leave a note on any part of any page as they go: creating a course, sending it for review, reviewing it, publishing it. The developer reads the notes, replies and marks them done, and the replies show on the notes on the site. 

## Switching it on

Review notes exist only where the hosting sets `KANATI_REVIEW_NOTES=on` (`docs/it/hosting-reference.md`). Only the exact word `on` switches them on. Set it on a test site only, never a live one. On Cloudflare it is a variable of the Worker; on a Node.js server, a variable in the server's environment. With it unset, or any other value, nothing of Review notes is on any page and `/review-notes` answers Page not found. Switching it off deletes nothing: the notes stay in the database until deleted.

## Who can and cannot

- With the hosting's switch on, an administrator (the built-in Administrator user type) can use Review notes on every signed-in page; any other member of staff, including a user type of the organisation's own, a learner, someone viewing the site as another person and anyone on the visitor demo cannot, and for them the address answers Page not found. Tests: DQ2, DQ15.
- With the switch off, an administrator can use the site as usual but cannot leave notes: no button or marker is drawn, none of its code is loaded and the address answers Page not found. Tests: DQ1, DQ3, DQ17.
- An administrator can change or delete their own note while it is open; they cannot change or delete another person's note, or any note once it is done. Tests: DQ8, DQ9.
- An administrator can see every note and every reply; the site cannot be used to reply or mark a note done, which only the developer's script can, with access to the database. Tests: DQ9, DQ14.

## Leaving a note

1. Press **Review notes** in the bottom corner of the page (above the menu bar on a phone). A banner says "Click anything to add a note. Esc to stop."
2. Point at the part of the page the note is about: it is outlined. Click it. From the keyboard, Tab to the part and press N.
3. A small box opens beside it, headed "Note on" and the page's title. Write the note (up to 4,000 characters) and press **Save**, or **Cancel**. Escape closes the box; Escape again, or **Stop**, leaves note mode.

Clicks in note mode choose a part to note: they do not follow links or press buttons.

So the buttons never cover a control of the page, the page ends 56 pixels above the foot of the window on a tablet or computer, and in a course, while Review notes are on; the buttons sit in that strip. On a phone they sit above the menu bar, and the page has room at its foot to scroll anything clear of them.

Each note keeps the page's address (with any sign-in code, token or email address in it replaced by `[hidden]`), the page's title, a short selector for the part, the first 120 characters of its visible words (for a field, its label, never what is typed in it), the window's width, light or dark, the time and the person's id.

## Seeing notes and replies

Notes on the page show as small numbered markers on their parts: blue while open, green once done. Pressing a marker shows the note, Open or Done, any reply, and **Edit** and **Delete** for the person's own open note. A note whose part is no longer on the page is listed above the buttons instead.

**Notes** beside Review notes lists every note on every page, newest first, with **Open**, **Done** and **All**; each links to its page.

## Answering notes (the developer)

`scripts/review-notes.ts` works on the test site's database through `DATABASE_URL`, which it never prints:

```
node --env-file-if-exists=.env.local node_modules/tsx/dist/cli.mjs scripts/review-notes.ts list [open|done|all]
node --env-file-if-exists=.env.local node_modules/tsx/dist/cli.mjs scripts/review-notes.ts reply <number> "<text>" [--done]
node --env-file-if-exists=.env.local node_modules/tsx/dist/cli.mjs scripts/review-notes.ts done <number>
```

`list` shows the open notes, oldest first: the number, the page, the part's words, the window's width and theme, the note and when it was left. `reply` adds a reply (replacing any earlier one) and leaves the note open unless `--done` is given; `done` marks it done. A done note can no longer be changed or deleted on the site.

## Where it is built

- The switch: `app/server/review-notes/switch.ts`, read by `server/app.ts` and `workers/app.ts`.
- The address: `app/routes/review-notes.ts` (GET lists notes as JSON; POST adds, changes or deletes one, as JSON of the shape in `app/config/request-shapes.ts`).
- On the page: `app/components/review-notes.tsx`, loaded by `app/routes/app/layout.tsx` only when on for the person; the address cleaning and selector in `app/lib/review-notes.ts`.
- Storage: the `review_notes` table (`app/db/schema.ts`, migration `drizzle/0048_review_notes.sql`); `app/server/review-notes/notes.server.ts` for the site, `app/server/review-notes/answers.ts` for the script.

## Tests

Section DQ of the test plan describes what Review notes should do, with the switch on and off.
