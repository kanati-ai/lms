# How Kanati LMS uses AI

Each Kanati LMS site shows this policy at /ai, with words in square brackets filled in from its settings (the site's name and its Help contact address).

## In short

- AI is optional and switched off unless [organisation] turns it on. The site works fully without it.
- The site uses Claude, made by Anthropic, in two ways, each switched on separately: staff connect their own Claude app to the site (Connect Claude), and [organisation] can add its own Anthropic account's key for AI built into the site, which no feature uses yet.
- AI never changes anything by itself. It suggests changes, a person checks them in a preview and saves them, and every change can be undone. The one exception: asked for a course icon, Claude saves it straight onto a course that is still a draft, where it can be undone, and learners see it only once the course is reviewed and published.
- AI never decides anything about a learner: not results, certificates, completion or exam integrity.
- Anthropic does not use what the site sends it to train its models.

## What AI does on this site

Administrators can ask for things in plain English, such as "put these twelve people in the Stone Group" or "enrol the new starters on Fire Safety, due by the end of March". Claude works out the changes and the site shows them in the same "Check before saving" preview as a change made by hand. Nothing changes until the administrator saves. Each change appears in Change history, marked as prepared by Claude, where it can be undone. The audit log records it as the change of the administrator who saved it.

AI can only do what the person using it is allowed to do. Someone who cannot change settings cannot ask AI to change them.

AI is not used to mark exams, issue certificates, judge whether someone has completed a course, or check exam integrity. Those are worked out by fixed rules that anyone can read in the site's documentation.

## What is sent to Anthropic

Only what a request needs: the request itself, and the parts of the site's content and settings that answer it, limited to what the person asking may see. Personal or sensitive profile fields are never sent. Passwords do not exist on the site, and the site's keys and secrets are never sent.

## What Anthropic does with it

These points come from Anthropic's own published terms (checked 8 November 2026). [Organisation] should check them against its own contract with Anthropic.

- Training: Anthropic's Commercial Terms say Anthropic "may not train models on Customer Content from Services" (section B). What the site sends and receives counts as Customer Content.
- Keeping: Anthropic deletes API inputs and outputs within 30 days by default. Content flagged under its Usage Policy may be kept for up to 2 years. [Organisation] can ask Anthropic for zero data retention, under which prompts and responses are not stored after each reply.
- Where: requests are processed in the United States or wherever Anthropic runs its service. Anthropic does not currently offer storage in the UK or the EU. Transfers are covered by Anthropic's Data Processing Addendum. Customers in the UK and the European Economic Area contract with Anthropic Ireland, Limited.

## Turning AI off

An administrator with permission to change settings can turn AI off on the AI page under Settings, and switch off connections from people's own Claude apps on the Connect Claude page. The site carries on working exactly as before, and the key can be removed from the AI page.

## Questions

Contact [organisation's contact email].

Sources: Anthropic Commercial Terms (effective 17 June 2025), https://www.anthropic.com/legal/commercial-terms; "How long do you store my organization's data?" (1 July 2026), https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data; API and data retention, https://platform.claude.com/docs/en/manage-claude/api-and-data-retention; Data residency, https://platform.claude.com/docs/en/manage-claude/data-residency.
