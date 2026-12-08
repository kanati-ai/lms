# Feature definition: file storage and logo upload

## Purpose

Administrators can upload their organisation's logo, which then appears on every page. Underneath, the LMS gains file storage that works on any host, which courses (images, video, documents) and certificates will use next.

## What it must do

1. Store files through one small interface (save, read, delete) with three interchangeable back ends:
   - Cloudflare R2, for the development site.
   - Any S3-compatible service (Amazon S3, MinIO, R2's S3 interface), for Node.js hosts such as AWS.
   - A folder on the server's disk, for local development and single-server installs.
   Microsoft Azure Blob Storage gets its own back end when an installation needs Azure; it is not part of this piece.
2. Let an administrator upload a logo in Settings, Branding:
   - PNG, JPEG or WebP only, checked by the file's actual contents, not its name. SVG is refused, because SVG files can carry scripts.
   - At most 1 MB.
   - A text description of the logo for screen readers is required (it defaults to the site name).
   - The upload shows in the preview before anything is saved; saving and undo work as for every other setting, and are audited.
3. Show the logo with the site name in a header on every page, linking to the home page, sized to fit phones.
4. Serve stored files from the site's own address with safe settings: the correct file type, no content sniffing, cached for a long time (each upload gets a new name, so a changed logo is never stale).
5. Keep replaced logos, so undo can restore them. Clearing out files nothing refers to comes later, with course media.
6. Only people with the settings permission can upload.

## Out of scope for this piece

Course media, certificates, logos in emails (they need an image address that email programs can reach, which comes with the site's own web address), cropping or resizing images, virus scanning (on the roadmap for phase 2).

## Decisions

- Uploaded files get random names, so nobody can guess or overwrite another file, and a name can never point outside storage.
- Files are only ever served as images or downloads, never as web pages.
- On Cloudflare this needs R2 switched on for the account. Its free allowance is 10 GB of storage; I'll confirm before switching it on that no charge applies at this size.
- The S3 back end is tested against MinIO, a free S3-compatible server, run on this Mac and in the GitHub checks.

## Other pictures

- The same storage (`branding.md`), checks and serving hold the sign-in background picture (folder `backgrounds/`), the browser tab icon (`icons/`) and, for certificates, a signature picture (`signatures/`). Each has its own checks in `app/server/images.ts`, including its size in pixels read from the file's header; all are stored by `app/server/branding-files.server.ts`.

## Who can and cannot

- Someone who can change settings can upload the logo, see it in the preview, save and undo it; a learner or a reviewer cannot upload one, and nothing is stored. Tests: J10.
- Anyone, signed in or not, can load the stored logo from the site's own address; files inside course packages or course sources cannot be fetched there by anyone, and a file name that could reach outside storage is refused. Tests: BE7, J4, J9.
