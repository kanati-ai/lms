# Feature definition: fuller branding

Builds on `file-storage-and-logo.md` (the logo) and `kanati-style.md` (the accent).

An organisation sets one main colour, its logo and a few words, and the whole site, its emails and its certificates take them. Nothing has to be designed twice: every shade is worked out from the one colour and checked for readability before it is used.

Built in five slices, each tested and put on the development site before the next.

So of sections 1 and 1b below, what still holds is the accent, the progress ring, the Continue button and the colours of courses with none of their own. Site and branding is a settings form of the look (section 5). Without a picture the sign-in page (section 2) is a card on the neutral window colour. Branding is colours and logos only; how the site looks otherwise is a skin's.

## 1. The colour tints the frame

- The soft wash behind the glass side menu and top bar takes the main colour's hue and two neighbours (22 degrees either side), each as bright as the Kanati colour it replaces. In light mode each patch is then lightened, in dark mode deepened, until the palest words on the thinnest glass over it pass 4.5 to 1. A near-grey main colour gives a grey wash.
- The accent's marks and words are checked over that tinted glass as well as on the page's own grounds.
- In dark mode a very dark main colour is lifted as a button fill until it stands out on the dark glass, as long as its words still pass.
- The progress ring on course icons takes the accent's two ring shades.
- On Home, the carry-on banner's Continue button takes the organisation's word shade (it used to stay Kanati blue), and the glass panel behind its words takes a deep shade of the main colour, dark enough that its white words pass 4.5 to 1 even over a white part of the cover.
- Courses with no colour of their own (an automatic icon) take the main colour and two neighbours, chosen by the course's id so a course always gets the same one; the picture is unchanged. Courses given their own colour keep it. This covers every place a course icon or cover is drawn: Home, Learning, Record, the Catalogue, the course home, and the course list and builder in administration.
- Tint the menu and top bar was a setting (Site and branding, on by default). Off kept the Kanati wash and changed only the accent.
- With the standard main colour nothing changes.

The accent, the ring, the banner and the courses' colours are worked out in `app/config/accent.ts` (`brandFrame`, `courseFamily`), on the neutral base's grounds and a skin's own, and passed to the page as tokens by `app/root.tsx`.

## 1b. The richer light mode

Light mode only; dark mode is unchanged:

- A stronger wash behind the glass menu and top bar: for the Kanati default blue, violet and pink (#77A6F8, #CEA8FA, #FA99C9); for an organisation, its hue and two neighbours (held a little quieter than Kanati's own), starting as bright as the Kanati colours and lightened only as far as needed for the palest menu words to pass 4.5 to 1 and the menu's icons 3 to 1, through each part of the glass (the menu's top, middle and bottom, where the account button adds a grey fill), plain or tinted.
- The glass tinted with 7% of the main colour (Kanati: #F0F5FE).
- The page ground a light shade of the main colour's hue (Kanati: #EDF2FA).
- Deeper card shadows in a dark shade of the hue (Kanati: #172845).
- Darker greys where words sit over the wash: #55555B for the palest words on the menu and its panels and for the line under a page's heading, #68686D for grey words on the page.
- The accent's marks and words are checked on the tinted ground as well as on white.
- With Tint the menu and top bar off, the frame kept the Kanati look (in its richer light mode) and only the accent changed.

## 2. Sign-in picture and browser tab icon

- Background picture (Site and branding, Sign-in page): a landscape PNG, JPEG or WebP, at least 1,200 pixels across (2,000 or more looks best), up to 5 MB, checked by its own bytes and its size read from its header. Without one, the sign-in card sits on a plain background.
- Focal point: the part of the picture kept in view on every screen, as per cent across and down. Chosen by clicking or dragging on the picture, or with the arrow keys on the point (two points a step, ten with Shift); it can be chosen as soon as a picture is picked, before it is uploaded. Screen readers hear it as a slider, "72% across, 50% down".
- On the sign-in page the picture fills the page behind the card, at its focal point. No words are placed on the picture: the card is glass over it, so any picture keeps the words readable. The picture is decorative and hidden from screen readers. On a wide screen the card sits to the left; on a phone the picture is a band 270 pixels tall at the top and the card starts below most of it. In dark mode a dimming layer (32% near-black) lies over the picture. Where glass cannot be drawn the card is solid; with more contrast asked for it is more opaque with a clearer edge.
- Browser tab icon: a square PNG from 32 to 1,024 pixels (180 or more looks best on phones), up to 200 KB. When set, every page (signed in or not) links it as the tab icon and the phone home-screen icon. With no icon of its own, Use the logo as the browser tab icon (off by default) uses the logo; otherwise the Kanati K stays. ICO and SVG files are refused (SVG can carry scripts).
- Every picture is stored under a new random name and served from the site's own address with its image type, a year's cache time and no content sniffing (`file-storage-and-logo.md`); a replaced picture is kept, so Undo in the change history brings it back. Each upload is in the audit log.

## 3. Emails

- Every email the site sends (sign-in links, welcomes, reminders, certificates and the rest, through the one queue) carries the site's logo and name at the top (Kanati's logo until the organisation uploads its own, as on the site's pages; a PNG copy on its own white tile, since several mail apps show no SVG images and some darken emails), a band of the main colour, the button in the main colour and the site's name and address at the foot. Logo and colour in emails (Site and branding, Emails) is on by default; off sends plain emails with a coloured button.
- Drawn for mail apps rather than browsers: tables for layout, every style inline, no style sheet, every background set and the message marked as light, so a mail app's dark mode cannot leave dark words on a dark ground. The logo is fetched by its full address on the site, with its description as the text alternative. The plain-text part is unchanged. With no logo the name stands alone (the Kanati mark is an SVG drawing, which many mail apps do not show). A WebP logo does not show in some desktop mail apps; its description shows instead.
- Sender name: shown in people's inboxes; blank uses the site name.
- Sender address: used only when the site's email service is known to be able to send from it. Neither service the product supports lets the site ask. Cloudflare's email service sends only from domains set up for sending in the Cloudflare account, and only from the addresses listed on the site's binding (`allowed_sender_addresses`). SMTP services (Amazon SES, Microsoft 365 and others) decide for themselves which addresses an account may send as. So an address is confirmed only when it is the site's own (`EMAIL_FROM`) or whoever runs the hosting has set it up and listed it, or its domain, in `EMAIL_SENDER_ADDRESSES`. Otherwise Site and branding says so plainly ("Not confirmed yet…") and names the address mail keeps coming from.
- If the service still refuses the sender (a Cloudflare sender error, or a reply naming the sender or from address), the email is sent again exactly as before branding, from the site's own address, so a mistake in the hosting set-up never stops mail. Other failures are left to the queue's retries.

## 4. Certificates

- Every certificate (downloaded, and attached to the certificate email) is drawn in the site's look, so it is recognisably the organisation's: a band of the main colour down the left and faint rings of it in the top corner; the logo and the site's name (in a shade of the main colour that reads on white, at least 4.5 to 1) with the certificate's number at the right; the learner and the course; the facts in a row; and, at the foot, who signs on the left and the code to scan on the right. With the standard colours the Kanati blue is used.
- Every date is written in full: the date of completion and how long it is valid ("Valid until 2 November 2027", or "Does not expire"). The expiry used to be written 02/11/2027.
- Who signs (Site and branding, Certificates): Signed by (a name; blank for no signature), Their role, and a signature picture (a PNG or JPEG at least 200 pixels across, up to 1 MB, a see-through background works best; WebP is refused because certificates cannot carry it). A signature picture needs a name. With a name, the certificate prints the signature (when there is one) above a line, the name, and the role with the site's name.
- The address of the public check page is always printed at the foot ("Issued by … Check this certificate at …"), with the code to scan, so a certificate can be checked without a phone. The check page itself is unchanged.
- Certificates already issued keep what they record (learner, course, dates, number); the look, the logo and who signs are those of the site when the certificate is opened.

## 5. The Site and branding page

A settings form of the next-gen look (`next-gen-look.md`, "A settings form"; tests DC7 and DC8), beside Settings' own list of pages. Seven groups (Name and logo, Colour, Sign-in page, Emails, Certificates, File storage, Version and updates), each a tile of rows with the setting's name and one line of help on the left and its control on the right (under it where the row is narrow), opening with a line about the group. Each of the first five ends with its live preview, across the group under its rows, so every row keeps its name and its control side by side whatever the width. The previews are drawn by the same code the site uses (`app/components/branding-previews.tsx`): the menu head and browser tab; the frame in miniature as it is drawn, neutral, with the colour being chosen as the accent (the button, links and the icon of the place you are), in the page's own light or dark mode; the sign-in page on a computer and a phone, with the picture at its focal point; the sign-in email as a mail app shows it (the real email, drawn in a sandboxed frame, under the sender name and the address it would come from); and a certificate.

- Main colour: four ready-made colours (Kanati blue, Green #1D6B4C, Navy #1E3A6E, Copper #B4561F), each a button with its name, showing which is chosen; a colour picker and the colour code, which still take any colour; and Reset to default, which puts the Kanati blue back. The Kanati blue is the standard colour: chosen or reset, the site is stored with its default colours and keeps the plain Kanati look.
- The words on the main colour are chosen automatically: white when it gives 4.5 to 1, otherwise near-black when that does. There is no setting for them. A colour neither can be read on is refused, both live on the page and on saving.
- Readability: live checks of what the colour draws (words on buttons; links and coloured words, light and dark; icons, light and dark), each with its ratio and whether it passes. The menu words and the grey words on the page are not checked here: they are the neutral base's and do not change with the colour.
- Courses without a colour of their own: the three colours they will take, with a course's own red beside them.
- Pictures (the logo, the browser tab icon, the background picture, the signature): Add or Replace chooses a file, which the previews show at once, and Remove takes the picture away. A file chosen is a change like any other ("Logo: No logo becomes crest.png, a new logo"); it is sent and stored only when the changes are saved, and checked then, so a picture the site refuses is named in the Changes panel and under its row.
- Changes are held on the page until they are saved: a changed row carries a dot, the bar counts the changes, and the Changes panel lists each in words with Put back, then Save. Saving checks every part first and saves nothing if any is refused; then each part that changed is one entry in the change history, and the page offers Undo, which puts back every part that save changed. Sent before scripts load, the form lists the same changes on the next page, with Save and Cancel.
- File storage: how many GB of file storage the hosting plan includes, empty by default, with how much the site's files take now; with Hosting costs set up for Cloudflare, the figure Cloudflare includes, with a button to use it. Course designers see it against their course in the builder's library (`course-builder.md`, "Course storage"; tests EV7, EV12).
- Check now, under Version and updates, sends a form of its own, so it never sends the settings.
- See it as a learner, in the top bar, opens the learner's home.

## Not offered

A second colour, custom fonts, a choice of button text colour, wash strength or picture darkening sliders, text over the sign-in picture, sending email from an unverified domain. Each would let a site become unreadable or would need checks the product cannot make.

## Who can and cannot

- Someone who can change settings can set the colour, logo, pictures, email sender and certificate signer on Site and branding, and undo each change; a learner, reviewer, content manager or reporter cannot open the page or upload a picture. Tests: D3, J10.
- A demo administrator can open the page on a demonstration site; they cannot save any setting. Tests: BG3, BG4.
- Claude can prepare branding changes for someone who can change settings; it cannot change the logo, the signature or an added skin, which are changed only on their page. Tests: CF5, CF4.
