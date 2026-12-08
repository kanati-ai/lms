# The content address for course packages

Why SCORM packages run from a second web address beside the site's own, what that address serves, and how to set it up on Cloudflare or a Node.js server.

## Why packages need their own address

A SCORM package is a small website made by an authoring tool, with its own scripts, and the site runs it inside the course home. If it ran from the site's own address, its scripts could read the learner's pages and act as the learner, or as an administrator previewing it. Browsers keep pages from different addresses apart, so a package run from a second address cannot reach the site's pages, its sign-in or its data, even if it was written to try.

That second address is the content address, `CONTENT_URL`. xAPI and cmi5 packages uploaded to the site run from it too.

The reasoning is recorded in decision 8.

## What the content address serves

Package files, and one small holding page for each package. Nothing else: no sign-in, no cookies, no database and none of the site's pages. Anything else asked of it is answered "Not found", and it takes no request that would change something.

- Each package is reached through a link signed with the site's secret, which names the package and runs out after 24 hours. After that the package says the link has expired, and reloading the course home gives a new one.
- The holding page offers the SCORM 1.2 and 2004 interface to the package and passes each thing the package saves to the course home, checking the sender's address both ways. The course home saves it on the site's own address, where the learner is signed in.
- The holding page and the package can be shown only inside the site's own pages, and the site's pages allow frames only from themselves and the content address.
- The site's own file address never serves package files.

## The rules for the address

- It must be a different address from `BASE_URL`, on https on a live site.
- It must not be a parent of the site's address. Pages on a parent address can set cookies that reach the addresses under it, so `example.org` is refused beside `learn.example.org`.
- A sibling address works: `learn-content.example.org` beside `learn.example.org`, which is the form `npm run install:site` uses, or an address on another domain altogether.

A live site whose content address breaks these rules does not open, and `npm run doctor` says why.

## Setting it up

On Cloudflare, the content address is a second custom domain on the same Worker: a second entry in `routes` in the site's settings file, and `CONTENT_URL` in its `vars`. Sites made with `npm run install:site` have both.

On a Node.js server or container:

1. Point the second address at the same server, and cover it with the load balancer's https certificate.
2. Pass the `Host` header through unchanged. The server tells content requests from the site's by the address they were made to.
3. Set `CONTENT_URL` to the second address, such as `https://learn-content.example.org`, and restart.

In local development the content address defaults to the same server under `127.0.0.1`, which the browser treats as a different site.

## Without a content address

A site without `CONTENT_URL` runs normally, but refuses SCORM uploads, saying the site's separate content address needs to be set up, and xAPI and cmi5 packages stored on the site cannot be launched. `npm run doctor` notes it.

## Limits

- A package is checked in the browser before anything is sent, and again on the server. The server accepts it only when every file it was told about has arrived, and refuses any file it was not told about or whose path would leave the package.
- A package may be up to 500 MB once unpacked, and no single file inside it over 50 MB.
- Files are sent in batches of up to 8 MB, inside the site's limit of 100 MB in one request.
- Package files are kept in file storage under `scorm/`, one folder per package (see File storage).
