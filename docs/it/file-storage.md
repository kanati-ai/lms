# File storage

Where Kanati LMS keeps uploaded files such as logos, course files and course packages, the three kinds of storage it can use, and how it names, serves and protects what it keeps.

## The three choices

Every site keeps its files through one small adapter with three back ends. They behave the same, so the choice depends only on the hosting.

- Cloudflare R2, for a site on Cloudflare Workers. The site uses the bucket bound as `FILES` in its settings file (`r2_buckets`). The recommended install creates it with `wrangler r2 bucket create` and no location, so Cloudflare decides where it is kept.
- Amazon S3 or any service that speaks the S3 protocol, for a Node.js server or container: `STORAGE_PROVIDER=s3` with `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION` (default `auto`), `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. The site uses path-style addresses (the endpoint, then the bucket, then the file's name). On a live site `S3_ENDPOINT` must start with `https://` unless it is on the same computer, or the site refuses to start. R2's own S3 interface works this way too.
- A folder on the server's disk: `STORAGE_PROVIDER=disk`, with `STORAGE_DIR` (default `./storage`). Use it only for a single server with a permanent disk; in the container, mount that disk at `/app/storage`, the one folder the container lets the site write to.

A live site with no file storage does not open: on a Node.js server it refuses to start, and on Cloudflare it shows a page saying it is being set up. `npm run doctor` says what is missing.

The bucket needs no public access. The site reads every file itself, signing each request to S3 with the keys it is given, and serves the file from its own address with its own checks.

There is no adapter for Azure Blob Storage yet.

## What is kept there

Each file sits in a folder named for what it is. The last column says who can fetch it from the site's file address, `/files/` followed by the file's name.

| Folder | What it holds | Who can fetch it at /files/ |
| --- | --- | --- |
| `logos/` | The logo (PNG, JPEG or WebP, up to 1 MB) | Anyone |
| `backgrounds/` | The sign-in background picture (up to 5 MB) | Anyone |
| `icons/` | The browser tab icon (up to 200 KB) | Anyone |
| `signatures/` | The signature picture on certificates (PNG or JPEG, up to 1 MB) | Anyone |
| `course/` | Files added to courses, and pictures in questions and review comments | Signed-in people only |
| `sources/` | The documents a course is built from | Nobody: they download through the course builder, which checks who is asking |
| `review/` | What reviewers attach to a review: files, pictures, spoken comments and references | Nobody: they are fetched through the review, which checks who is asking |
| `scorm/` | The files of SCORM, xAPI and cmi5 packages, one folder per package | Nobody: packages run only from the content address, by signed link |
| `addons/` | Add-ons' own files | Nobody: only the add-on's own code reads them |

"Anyone" means anyone who has the file's address. Every name is random, so an address cannot be guessed.

Certificates, reports and data downloads are not stored: each is made when it is downloaded or emailed. Everything else the site holds is in its database.

## How files are named and served

- Each upload gets a new random name made by the site, such as `logos/` followed by a random identifier and the file type. A name is never taken from the person uploading, and the site refuses any name that does not have this form, so no request can reach a file outside storage.
- Uploads are checked by their contents, not their names. The logo must really be a PNG, JPEG or WebP image; SVG is refused because it can carry scripts.
- Files are only ever served as pictures, video, PDFs or downloads, never as web pages: each response carries its file type, a rule that it may run nothing, and the site's instruction to browsers not to guess the type.
- A file never changes once stored, so browsers may keep a copy for a year. For course files, only the signed-in person's own browser may keep one.
- Video players on phones fetch files a part at a time, and every back end supports that.

## What the site never deletes

The site does not delete uploaded files from storage, with one exception below. A replaced logo stays, so that undo in Change history can bring it back, and deleting a course or a person leaves the files they uploaded. Add-ons remove their own files. Storage therefore only grows, and files people uploaded to courses stay until someone removes them from the bucket or folder.

The exception is what reviewers attach to a review (`review/`). Removing a comment or a reference deletes its files at once. When the clear-out deletes review comments, and when a person is deleted (their spoken comments, which are recordings of their voice), the files are listed in the database and deleted by the hourly job; the person's page deletes them straight away. A course deleted leaves them, as it leaves its other files.

## Backing up and moving files

Files have the same names in all three back ends: the key in an R2 or S3 bucket is the path under the storage folder on disk. Moving from one back end to another is copying every file to the same name. A site moving from Cloudflare to a Node.js server can also keep its R2 bucket, through R2's S3 interface.

The database refers to files by name, so back up file storage with the database and restore them together. Backups and moving a site are covered in the Hosting reference.
