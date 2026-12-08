# Installing and updating Kanati LMS

For the person who runs the site. How a Kanati LMS site is installed, kept up to date and taken back a version, so you can explain it and guide them. This connection works on the site itself; it does not reach the site's hosting accounts.

## Two ways to install

- With Claude, for anyone: the person adds the Kanati installer to Claude as a connector and asks it to install Kanati LMS. A plan in the chat shows each step; the installer does the technical work and asks only for what nobody else can do: creating the accounts, paying and choosing the web address.
- By hand, for technical people: the install guide that comes with the code (`docs/install.md`). The recommended route is Cloudflare with a PlanetScale database, a single command run stage by stage; the guide also covers any server with Node.js 24 or later.

## What every site needs

- A web address of the organisation's own, as sign-in links are emailed from it.
- A PostgreSQL database, version 15 or later.
- File storage, for logos and course files.
- A way to send email.
- A long random secret for sign-in, which the install makes.

The site refuses to run until each is in place. On the recommended route the running costs are Cloudflare's Workers paid plan (about $5 a month, with its file storage) and PlanetScale's smallest Postgres database (about $5 a month), plus the web address.

## Keeping it up to date

Once a day the site reads Kanati's signed list of releases. When a newer version exists, the people who look after settings see "New version available" under Actions, with the release notes and how to update; an urgent security fix is marked as one. The daily check can be switched off, and run at once, under Settings, Site and branding, Version and updates.

- A site the Kanati installer built is updated from the site itself: the person presses Update now, under Actions on the Dashboard or in Version and updates. A Kanati page opens in the browser; they sign in there with the email they installed with (or the site's first administrator's) and a code, connect their hosting again, and Kanati backs the site up, updates it, checks it, puts the old version back if a check fails, and withdraws its access. Going back to the version before starts the same way, from "Go back to the previous version" in Version and updates. No Claude connection is needed for either. If the person asks you to update the site, send them to Update now; you cannot update it yourself.
- The Kanati installer is used once, to install. At its end the site becomes the person's Kanati connection in Claude and the installer is removed.
- A site installed by hand is updated from the folder it was installed from: fetch the new release, check it out, install its parts, then run the install's update and its next stage twice (the database is brought up to date, then the site is deployed and checked). The install guide gives the exact commands. PlanetScale backs the database up automatically.

## How to help

Explain what each step is for, in plain words. Never ask the person for a password, key or token in the chat: those go into the provider's own page or the installer's prompts. If something fails, ask what the screen says and point them to the install guide's section for it.
