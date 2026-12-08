# Data protection levels

Every kind of data a Kanati LMS site holds is given one of five protection levels, and each level has its own rules for encryption, retention and privacy (OWASP ASVS 4.0.3, requirements 1.8.1 and 1.8.2). In the Level 2 work, test LF7 read every table in the database and failed until each was given exactly one level below.

A table takes the highest level of anything it holds. A record whose only link to a person is the staff member who made or changed it (a course's author, a question's editor) is held at the level of what was made, as its subject is the content; the person's id in it is still replaced when they are deleted, where the deletion rules say so (`docs/it/personal-data.md`).

## The levels and their rules

### Public

Data the site shows to anyone, signed in or not.

Encryption: in transit only (https, with HSTS); nothing at rest beyond the hosting's own disk encryption.

Retention: kept until an administrator replaces it; earlier versions are kept so the version each person accepted can be shown.

Privacy: holds nothing about a person. Changing it is an administrative action, recorded in Change history or the audit log.

### Internal

The site's own content and workings: settings, courses, questions, packages, counters and the state of jobs.

Encryption: in transit (https to the browser; an encrypted connection to a database on another machine; https to S3); at rest by the hosting's disk encryption. No field-level encryption.

Retention: kept until someone deletes it; counters and job state are cleared by the site when they expire (sign-in limits after a day, sessions and links that can no longer be used every hour).

Privacy: shown only to staff whose user type allows it, checked on the server for every request; settings change only through the configuration model, with preview, undo, Change history and the audit log.

### Personal

Data about an identifiable person: their account, learning, messages, sign-ins and what others record about them.

Encryption: in transit as for Internal; at rest by the hosting's disk encryption. Not yet encrypted field by field by the site.

Retention: each kind has the period set on **Data retention** (`docs/it/data-retention.md`): learning records and certificates 6 years after the last activity, exam answers 6 years, the email log 1 year, sign-ins and learning time 730 days, the audit log 7 years, unused deactivated accounts 2 years, to start with. Records without a period stay until the person or an administrator deletes them, or the person is deleted.

Privacy: a person sees their own; a group manager sees only the people in their own groups; staff see what their user type allows; Claude sees what the person who connected it may see. A person can download everything held about them, and deleting them replaces their name and email address everywhere and deletes the rest (`app/server/personal-data.server.ts`). Each download of a person's data and each deletion is recorded in the audit log. Sent outside the site only as `docs/security/data-handling.md` lists.

### Sensitive personal

Personal data whose disclosure could harm the person more: health or disability details that may be written in exam arrangements, concerns about an exam's integrity, notes staff write about a person, and profile fields an organisation marks personal.

Encryption: as for Personal, and profile fields marked personal are encrypted by the site (AES-256-GCM, purpose `v2/profile-field`, `docs/security/key-management.md`). Exam arrangement notes, integrity concerns and staff notes are not yet encrypted by the site.

Retention: as for Personal; exam arrangements and integrity concerns go with the learning records they belong to; notes stay until deleted or the person is deleted.

Privacy: as for Personal, and narrower: personal profile fields are never sent to an AI provider or to Claude, and are not shown to group managers; exam arrangements and integrity concerns are shown only to staff whose user type allows it, and never to other learners.

### Secret

Keys, tokens, hashes of them, and credentials of the services the site connects to.

Encryption: never stored in the clear. Values the site must use again are encrypted under their own purpose (`docs/security/key-management.md`); values it only checks are kept as one-way hashes; the site's own secret and the hosting's service credentials are never in the database at all.

Retention: each for its cryptoperiod or lifetime in the key management policy; expired sessions, links and codes are cleared every hour; a revoked key is refused at once.

Privacy: never shown after it is made, apart from the last four characters of a key; never in settings, Change history, undo, exports, data downloads or logs.

## Every table and its level

| Table | Level | What it holds |
| --- | --- | --- |
| `account` | Secret | The sign-in library's sign-in methods for each person, with their tokens. |
| `addon_files` | Internal | Files an add-on stores. |
| `addon_records` | Personal | Records an add-on keeps, which can name people. |
| `audit_events` | Personal | Administrative actions, who did them and to whom; what each was on, and its details' text, stored encrypted, its ids readable. |
| `certificates` | Personal | Certificates issued, with the holder's name, stored encrypted. |
| `claude_arrivals` | Personal | What each person's own Claude has sent: when, which tool, what it was and what became of it, never the content. |
| `claude_proposals` | Personal | Changes Claude prepared for a person. |
| `course_claude_drafts` | Personal | Course drafts prepared through Claude, by person. |
| `course_claude_jobs` | Personal | Course-building jobs a person handed to Claude. |
| `course_files` | Internal | Files uploaded to courses. |
| `course_groups` | Internal | Which groups see which courses. |
| `course_source_texts` | Internal | Text read from a course's source files. |
| `course_source_versions` | Internal | Versions of a course's source files. |
| `course_sources` | Internal | A course's source files. |
| `course_versions` | Internal | Published versions of courses. |
| `courses` | Internal | Courses and their drafts. |
| `deletion_requests` | Personal | Requests to delete an account; notes on them stored encrypted. |
| `email_preferences` | Personal | Emails a person has turned off. |
| `email_sends` | Personal | The email log: each email sent, with its recipient and text, stored encrypted, and a keyed hash of the address. |
| `enrolments` | Personal | Who is enrolled on what, with dates and status. |
| `exam_adjustments` | Sensitive personal | Exam arrangements for a person, with a note that may mention health or disability. |
| `exam_attempt_events` | Personal | What was recorded during an exam attempt. |
| `exam_attempts` | Personal | Exam attempts, answers and results, the answers and results stored encrypted. |
| `exam_integrity_flags` | Sensitive personal | Concerns about an exam attempt's integrity and their review; their reasons and notes stored encrypted. |
| `exam_result_changes` | Personal | Changes staff made to exam results, with the reason; the reason and the results before and after stored encrypted. |
| `feedback_reports` | Personal | Feedback a person sent to Kanati. |
| `group_managers` | Personal | Who manages which group. |
| `group_members` | Personal | Who is in which group. |
| `groups` | Personal | Groups, with the group lead. |
| `help_request_messages` | Personal | Messages in help requests, stored encrypted. |
| `help_requests` | Personal | Help requests a person made; the place asked from stored encrypted. |
| `hosting_days` | Internal | Hosting costs: each day's use and cost read from the organisation's hosting accounts; nothing about a person. |
| `integration_calls` | Internal | The log of calls through API connections. |
| `integration_connections` | Secret | API connections, with the hash of each key. |
| `integration_enrolments` | Personal | Enrolments made through an API connection. |
| `integration_idempotency` | Personal | Requests already handled through an API connection, with their answers, stored encrypted. |
| `integration_people` | Personal | People made or matched through an API connection, with the other system's reference, stored encrypted, and a keyed hash of it. |
| `item_progress` | Personal | Items a person has completed, and whether the needs check showed they knew them already. |
| `follow_ups` | Personal | The follow-up questions drawn for a person after a course, and their results by outcome, stored encrypted. |
| `form_responses` | Personal | A learner's answers to a course's feedback form, stored encrypted; designers see them only counted, without names. |
| `evidence_submissions` | Personal | A learner's evidence for an evidence task: its status, their note and the marker's comment, both stored encrypted, and who marked it. Seen only by the learner and the people who mark evidence. |
| `evidence_files` | Personal | The files a learner adds to their evidence, by their name (stored encrypted), kind and size; the files themselves are in storage under `evidence/`, reached only through the evidence's own address. Deleting a row queues its file for deletion. |
| `live_bookings` | Personal | Places learners book on live sessions, and whether they attended, as the organiser marked it. |
| `jwks` | Secret | The keys that sign Claude's connection tokens. |
| `learner_state` | Personal | A person's own page choices and tours. |
| `learning_time` | Personal | Time a person spent on each course each day. |
| `oauth_access_token` | Secret | Claude's access tokens. |
| `oauth_client` | Secret | Apps registered for a Claude connection, with any client secret. |
| `oauth_client_assertion` | Internal | Client assertions already used, by id and expiry. |
| `oauth_client_resource` | Internal | Which resource each app may reach. |
| `oauth_consent` | Personal | Which apps a person allowed. |
| `oauth_refresh_token` | Secret | Claude's refresh tokens. |
| `oauth_resource` | Internal | The site's protected resource for Claude's connection. |
| `person_activity` | Personal | When a person first and last signed in. |
| `person_fields` | Sensitive personal | Profile field values, those marked personal encrypted. |
| `person_notes` | Sensitive personal | Notes staff write about a person, stored encrypted. |
| `person_search` | Personal | Keyed hashes of the words of each person's name, their email address and its domain, for search; no words. |
| `policy_acceptances` | Personal | Which terms and privacy notice versions a person accepted. |
| `policy_versions` | Public | Published versions of the terms of use, privacy notice and statements. |
| `purchase_messages` | Internal | Ids of Stripe messages already handled. |
| `purchases` | Personal | Course purchases, with the buyer's email address, stored encrypted, and a keyed hash of it. |
| `question_banks` | Internal | Question banks. |
| `question_exposure` | Internal | How often each question has been shown. |
| `question_responses` | Personal | A person's answers to practice and course questions, stored encrypted with their marks. |
| `question_versions` | Internal | Versions of questions, with their answers. |
| `questions` | Internal | Questions, with their answers. |
| `rate_limit` | Internal | The sign-in library's request counts. |
| `request_limits` | Internal | The site's request counts, kept under one-way hashes. |
| `review_attachments` | Personal | Files, pictures, links and recordings attached to review comments; their names stored encrypted. |
| `review_checks` | Personal | Pages a reviewer ticked as checked. |
| `review_comments` | Personal | Review comments and who wrote them; their text and suggestions stored encrypted. |
| `review_drafts` | Personal | Comments a reviewer's own Claude drafted, seen only by that reviewer until kept or discarded; their text stored encrypted. |
| `review_left` | Personal | Reviewers taken off a round (withdrawn or replaced) and when, by their ids. |
| `review_reviewers` | Personal | Reviewers of each round and their decisions; their notes stored encrypted. |
| `review_notes` | Personal | Review notes an administrator left on a test site and the developer's replies, by the person's id only; used only where the hosting switches Review notes on. |
| `review_rounds` | Internal | Review rounds of a course draft; their notes stored encrypted. |
| `scorm_attempts` | Personal | What a SCORM package recorded for a person, stored encrypted with its score. |
| `scorm_package_files` | Internal | The files in each course package. |
| `scorm_packages` | Internal | Course packages and their checks; who accepted a check, stored encrypted. |
| `self_signups` | Personal | Accounts people made themselves. |
| `session` | Secret | Sessions, with their tokens, browser and network address. |
| `known_devices` | Personal | A hash of each browser a person has signed in from, to send a notice when a new one is used. |
| `passkeys` | Personal | Each person's passkeys and security keys: public keys, their counters and names. No private key is ever held. |
| `session_checks` | Personal | Whether a session passed the second sign-in check, and when the person last proved who they are. |
| `setting_changes` | Personal | Change history: each settings change, with who made it and the values before and after, their text stored encrypted, their ids readable. |
| `settings` | Internal | The site's settings, which never hold a secret. |
| `sign_in_checks` | Secret | Each person's authenticator app key, encrypted, and backup code hashes. |
| `sign_in_events` | Personal | Sign-ins and sign-in link requests, with device and browser. |
| `site_secrets` | Secret | Keys administrators enter, each encrypted under its purpose. |
| `site_state` | Internal | The state of the site's jobs. |
| `sso_connection_state` | Internal | The state of each organisation sign-in connection. |
| `sso_domains` | Internal | Email domains and their proof, published in each domain's own records. |
| `sso_people` | Personal | Who signed in through which organisation sign-in connection. |
| `storage_deletions` | Internal | Files waiting to be deleted from file storage. |
| `deleted_course_files` | Internal | A deleted course's stored files, by name, kind and course, held until it can no longer be brought back; nothing about a person. |
| `user` | Personal | Each person's account: name and email address (stored encrypted, with a keyed hash of the address) and user type. |
| `verification` | Secret | Sign-in links, kept as hashes; the address each was sent to stored encrypted. |
| `viewing_as` | Personal | When an administrator viewed the site as a learner. |
| `webhook_attempts` | Internal | The delivery log of webhooks. |
| `webhook_messages` | Personal | Webhook messages, which name a person by id and email address, stored encrypted. |
| `webhook_state` | Internal | The state of each webhook. |
| `xapi_connections` | Secret | xAPI clients, with the hash of each secret. |
| `xapi_documents` | Personal | xAPI state and profile documents, for a person and an activity. |
| `xapi_forwarding` | Secret | The forwarding address and its secret, encrypted. |
| `xapi_sessions` | Secret | xAPI and cmi5 launches, with the hash of each launch token. |
| `xapi_statements` | Personal | xAPI statements about a person, the result in each stored encrypted. |

## Outside the database

- Files in file storage: course files, packages and branding pictures are Internal; review attachments and recordings of spoken review comments are Personal; data downloads are made when asked and not kept by the site.
- The hosting's settings: the site's secret and the service credentials are Secret (`docs/security/key-management.md`).
- The host's logs and the email service's copies: Personal, kept under the hosting's and the email service's own terms.
