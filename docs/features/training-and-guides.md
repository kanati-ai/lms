# Training and guides

General to every site; an organisation's own guides use the same format in its own repository.

## 1. One set of content, filed three ways

- **Reader:** learner, group lead, course author, expert reviewer, reporter, administrator. People see the guides for what they can do, by the same permissions as the menu (everyone sees the learner guides). A reporter is someone who may see reports and does not administer the site (`REP-` guides); an administrator reads the reports guides among the administrators'.
- **Kind:** quick answer (two or three sentences), how-to (one task, numbered steps, one result), explainer (how something works and why), reference (a page or setting described). Getting-started courses are made from the how-tos (section 5). Demo videos and What's new come later.
- **Area:** the menu's areas: getting started, learning, courses and content, exams and integrity, reviews, people and groups, reports and records, messages and notifications, help and support, settings and branding, security and privacy, installing and hosting, AI.

## 2. The guide format

- Each guide is one file in `app/guides/` (Markdown with a short header), held with the product's code and published with it. The Integrations package's guides are in `app/integrations/guides.ts` and are shown only while the package is switched on (`documentation.md`, section 9).
- The header names: a reference (reader, area, kind and number, for example `ADM-PEO-HT-03`), a title, the reader, the area, the kind, and the Help places it belongs to (courses, exams, SCORM, certificates, account), if any.
- A how-to's steps are a list in the header, with the sample account they are carried out as: a learner, an administrator (who also does a course author's work), a group lead who manages their group, or an expert reviewer. Each step has the words the reader sees, and, written as a short instruction, what a person does on the page (go to a page, click a named button or link, fill in a named field) and what they should then see. One step can ask for a picture.
- The same headings and wording rules for every guide of a kind: British English, plain and short, button and page names exactly as on screen in bold.

## 3. How guides stay matched to the product

- **Every how-to is run as a test.** At every change, each how-to's steps are carried out in a browser on the sample academy (`tests-screens/`). If a step's button, link, field or page has gone or been renamed, the check fails and names the guide and the step. A change is not finished until its guides pass, as with code tests.
- **Pictures are never taken by hand.** The same run takes each step's picture and saves it with the guide, so pictures always show the current screens.
- **Pictures are retaken before each release** with `npm run screens`, so they show the screens being released.
- **Each guide shows the version it was checked against:** the version of the product it ships in, since a version is released only when every guide passes.
- **The organisation's own words:** its Labels are applied to guide text, as to the rest of the site.

## 4. Where people find them

- **Guides** in the menu under Support, and in Help: the guides for the person's roles, grouped by area, searchable; the site search includes them.
- A guide page: title, who it is for, the steps with their pictures (each with a description), and "Checked against version …".
- A quick answer opens in the shared pop-up over the guides list instead (`kanati-style.md`, "Small pages over their page"): the question as its heading, the answer, and Close, which returns focus to the row that opened it. Its address (`/guides/{id}`) still works, from search, a link or a bookmark, showing the list with the answer open. How-tos, explainers and references stay pages of their own at the same kind of address. Help's own Common questions are the site's questions, opened in place, so they link to no guide. Tests: DO7 to DO9.
- The Help panel beside a page lists the guides for that place. On an administration screen whose page names its guides, Help in the top bar opens the panel on them first (`documentation.md`, section 6).
- A help hint's "Read the guide" opens its guide in full at the top of the Help panel (`context-help.md`).

A how-to guide that has a video shows it above its steps (decision 0103): a button with the video's title and length, drawn by the site. Nothing is fetched until the person presses play; the browser's own player then plays the video from Kanati's video store, with its captions and no adverts. The release lists which video goes with which guide (`app/guides/videos.json`), so each site shows the videos made for its own screens. The same video plays inside Help beside any screen when its guide is opened there. The Guides page has a Videos tab: the video of every guide the person may see, under the same headings as the guides, searchable by title, each opening its guide (rule L17). An organisation can switch Kanati's videos off in Help and support settings (on unless switched off); the Videos tab is then not shown.

## 5. Getting-started courses

- Two courses, made from the guides: **Getting started** (for learners) and **Getting started: administrators**. Each has a few short pages from the how-tos, with their pictures, and a short knowledge check.
- On by default on every new site; administrators switch them off on the Help page under Settings (previewed, in Change history, undoable). Off hides them; it does not delete anyone's progress.
- The learner course is in the catalogue for everyone and is offered on Home to someone with nothing assigned. The administrators' course is assigned to people who can manage settings and is not in the catalogue.
- They are created once, marked as provided by Kanati LMS, and updated to the new content at each release. Administrators cannot edit them (they can copy one to make their own).

## 6. The first set

- Learners: Getting started course; quick answers on signing in, finding certificates, stopping and coming back, failing an exam, email choices, asking for help; how-tos to find and start a course, take an exam, download a certificate or your record, and ask for help from a page.
- Administrators: Getting started course; how-tos to add people (one and from a spreadsheet), make groups, enrol people on a course, brand the site, publish the terms of use and privacy notice, run and export a report, set the support options, answer help requests.

## Who can and cannot

- Everyone signed in can read the learner guides, and staff also the guides for what their user type allows; a learner cannot see or open an administrator's guide, even by its address. Tests: AN4.
- The getting-started courses can be taken like any course, the administrators' one assigned to administrators; they cannot be returned to draft for editing. Tests: AN7.
