# Security overview

For IT and security teams: the standard Kanati LMS is built to, how people sign in, what is encrypted, how pages and files are protected, and what is recorded, in one page.

## The standard

Kanati LMS is built to OWASP ASVS level 2. Its security does not depend on the host: the same code runs on Cloudflare Workers and on a Node.js server or container, and the Node.js server adds for itself what Cloudflare provides to a Worker (a limit on request size, the visitor's address taken only from a trusted source, the move from http to https, and time limits on the database).

## A site that refuses to run unsafely

Before it serves anyone, a live site checks its own settings. On a Node.js server any problem stops it starting; on Cloudflare it shows a page saying the site is being set up. It refuses:

- a site address that is not https;
- a secret shorter than 32 characters, or one that is an example or test value or plainly not random;
- no way to send email, or no file storage;
- a database on another machine reached without an encrypted connection, or file storage reached over plain http;
- a content address for course packages that is the site's own address, or a parent of it.

There are no default accounts or passwords. The first administrator is made from an email address given when installing. `npm run doctor` lists any problem and how to fix it.

## Signing in

- There are no passwords. People sign in with a link emailed to them, which works once and for 10 minutes unless an administrator chooses 5. Links are stored only as hashes.
- Each email address can ask for 5 links in 15 minutes and 20 a day, and each network for 30 in 15 minutes. The page gives the same answer, in the same time, whether or not an address has an account, so it reveals nothing about who has one.
- The second sign-in check (multi-factor authentication): after the link, people of chosen user types type a six-digit code from an authenticator app. Administrators are asked by default, and an administrator switches the check on or off for each user type on **Sign-in and sessions**. Ten backup codes are given at set-up, each usable once. Five wrong codes end that sign-in. Until the check is passed, the session reaches nothing but the check page and signing out. Losing the app and the codes is covered in Resetting a second sign-in check.
- Staying signed in: learners for 30 days and staff for 7 days to start with, and staff are signed out after 120 minutes without activity. Administrators set all four on **Sign-in and sessions**. Cookies are marked secure on https.
- Signing out: a person or an administrator can sign out one device or all of them, and an administrator can sign everyone out. Signing out everywhere also ends the person's Claude connections.
- View as learner shows an administrator the site as one learner sees it for up to 30 minutes, without being able to change anything: the server refuses every change while it lasts. Only learners can be viewed, and each start and end is recorded in the audit log.

## Permissions

What each person may do comes from their user type, in one permissions matrix, and the server checks it for each page and action, not only the menu. Claude, connected by a member of staff, acts as that person with exactly their permissions, and every change it prepares waits for the person to check and save it (see How Claude connects). AI never writes to the database directly.

## Encryption

In transit:

- Every page is sent with Strict-Transport-Security for two years, including subdomains.
- The database connection must be encrypted unless it stays on a private network the site alone uses, and S3 file storage must be reached over https.

At rest, encrypted by the site itself with AES-GCM and 256-bit keys derived from the site's secret, a separate key for each purpose:

- profile fields marked personal;
- the AI provider's key;
- the secret used to forward learning records to the organisation's own record store;
- each person's authenticator app key;
- the check codes for feedback sent to Kanati.

Secrets are never kept in the settings, so they never appear in Change history, undo, exports or the audit log. Of the AI provider's key only the last four characters are kept readable, to show which key is saved. Backup codes, sign-in links and the counts behind sign-in limits are kept only as one-way hashes.

The site's secret can be changed without losing data: Installing Kanati LMS, "Changing the site's secret". Encryption of the database and file storage as a whole is the hosting provider's.

## Pages and files

- Every live page carries a Content-Security-Policy that allows scripts, styles, fonts and connections only from the site itself, no embedded objects, and frames only from the site and its content address. Inline scripts are still allowed, for now.
- No page can be framed by another site. The site also sends `X-Content-Type-Options: nosniff`, a strict referrer policy and `Cross-Origin-Opener-Policy: same-origin`, and switches off the camera, microphone and location for every page, except that the review page may use the microphone, from the site itself only, to record spoken comments.
- A request that would change something is refused when the browser says it comes from another website, the site's own content address included.
- Course packages, which are other people's code, run only from a separate content address with no sign-in or cookies (see The content address for course packages).
- Uploaded files get random names, are checked by their contents, never by their names, and are served only as files, never as web pages (see File storage).
- The site accepts at most 100 MB in one request, counted as it arrives.

## Records

The audit log records administrative actions: settings changes, changes to people and their access, sign-outs, data downloads, second sign-in check events, Claude connections, version moves and data retention clear-outs, among others. Change history keeps every settings change with its values before and after, and undo. What the audit log holds, who can read it and how long it is kept: The audit log.

## Checks on every change

Every change to the code runs GitHub's checks before it can be released, among them:

- a scan of the code and every commit for passwords, keys and tokens;
- the dependency check (`npm run audit:site`), which fails on any high or critical vulnerability in the packages a site installs;
- the tests, including browser tests of sign-in and administration;
- a check of every third-party licence.

The production container installs only the packages the site runs, from a pinned base image, and runs as an ordinary user rather than root.
