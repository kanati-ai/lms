# Hosting costs: the site's hosting plans, use and cost on the dashboard

A site runs on its organisation's own hosting accounts: Cloudflare for the site, its files and its email, and PlanetScale for its database. Hosting costs reads both accounts once a day with read-only keys and shows on the administrator dashboard which plans the site is on, how much of what they include has been used this month, and what the site is costing.

Hosting costs is the fifth part of the Integrations package, after course purchases (`course-purchases.md`), connections (`integrations-connections.md`), single sign-on (`single-sign-on.md`) and webhooks (`webhooks.md`). It exists only on a site whose hosting sets `KANATI_INTEGRATIONS=on`. Without it there is no Hosting costs page (its address answers "Page not found"), no panel on the dashboard and nothing is read.

## Setting it up

Settings, Integrations, Hosting costs (its tile shows the technical term, Usage and billing), for people who can change settings.

- Cloudflare: the **Account ID** (32 letters and numbers, in the address of the Cloudflare dashboard) and a **Read-only API token** with Account Analytics: Read, and Billing: Read for Cloudflare's own charges.
- PlanetScale: the **Organisation**, **Database** and **Branch** (main unless chosen otherwise), the **Service token ID** (shown on the token's page in PlanetScale, beside ID) and the **Service token**, with read_invoices for the organisation and read_branch for the database. The ID and token are sent together, as `ID:token`. An empty ID is still accepted for a token that is a single value; if PlanetScale refuses a token sent without its ID, Check keys says to enter the token's ID.

The how-to guide **Make the keys for Hosting costs** (ADM-INT-HT-07, **How to make the keys** on the page) walks through making both tokens on the providers' own sites, as their pages were.

**Check keys** tries what is typed (or, with nothing typed, what is saved) and says for each provider, in words, whether it works and what it lacks: "Working: reads usage and charges.", or "Works, but this token can't read billing, so Cloudflare's charges will show as Our estimate". **Save** checks the keys the same way, refuses one that can't read anything or, where Cloudflare lets a token read its own permissions, one that can change things; then it keeps them encrypted and reads that account at once, so the dashboard fills in straight away. A token that passes Check keys is kept as pending, encrypted the same way as saved keys and for the person who checked it only, so it is never sent back to the page; its box then says "Checked, ending" and its last four characters, ": press Save to keep it", and Save with the box left empty keeps it. A pending token lasts 30 minutes and goes when it is saved, when another token is typed for that provider (whether or not it passes) or when that provider's keys are removed. With no token typed or pending, an empty box keeps the saved one. **Remove the keys to** a provider stops it being read.

## On the dashboard

The panel **Hosting this month** shows once keys are saved, to everyone who sees the dashboard's figures (the See reports permission). It has a side for each provider: its name, what it does for the site, its plan (Workers Paid, PS-5), a bar for each amount the plan includes with the share used this month, and the cost so far with its source word. PlanetScale's cost is this database's own, marked **for this database**; when PlanetScale has issued a bill for the month, the bill shows on a line of its own, "Invoiced: PlanetScale's bill for the whole organisation, all its databases". Under it, the key explains the three source words.

- Cloudflare: Pages (requests to the site, of 10 million), Processing (CPU time, of 30 million milliseconds), Emails (of 3,000) and Files (storage, of 10 GB).
- PlanetScale: Storage (of 10 GB for PS-5) and Data sent out (of 10 GB for PS-5 single node).

Each side ends with a quiet **Open Cloudflare** or **Open PlanetScale**, which opens that provider's own dashboard (dash.cloudflare.com, app.planetscale.com) in a new tab, to sign in there. The address is part of the panel's data, given by the integration (`providerLink` on each side), so the core's dashboard names no provider; only an https address is shown.

Pressing the panel anywhere else, on its heading, a bar or a figure, opens the detail in the right panel: a dial for each included amount, the month's cost split into the plan's price and extra use, a forecast for the month at its pace so far, and past months as a list, each with its source words. **Month**, **3 months** and **Year** change the total and the months listed. Its buttons are **Open Cloudflare** and **Open PlanetScale**, each in a new tab. People who can change settings also get a quiet link, **Hosting costs settings**, to the page where the keys are entered.

## Where each amount comes from

Every amount is in US dollars, as both providers bill, and carries one of three words:

- **Invoiced**: on a bill the provider has issued (PlanetScale's invoices). A PlanetScale invoice is the bill for the whole organisation, all its databases, not only this site's: wherever it is shown it says so, and it is never added to this site's own figures. The detail shows it apart ("Apart, not added in"), in the month's cost, in the range's total and in each past month. Where the invoice's lines name this database, its share (the lines for this database) is shown as Invoiced **for this database** and counted with the site's figures; where they don't, this database's figure is Our estimate **for this database**.
- **Cloudflare's figure** or **PlanetScale's figure**: counted by the provider, not yet on a bill (Cloudflare's billable usage for the billing period so far, which charges use beyond the plan; the plan's own price is added from the published price).
- **Our estimate**: worked out by this site from the provider's published prices; the bill may differ. A forecast is always Our estimate, as is Cloudflare's cost when the token can't read billing or Cloudflare's billable-usage answer fails, and PlanetScale's current month, for which it gives no figure; that one is labelled **Our estimate for this database**.

The included amounts and prices are kept in one file, `app/integrations/hosting/prices.ts`, with the date they were checked against the providers' published ones; the detail says "Included amounts as published on" that date. They must be checked again with each release.

## How reading works

From the hourly jobs, at the first run after 06:00 UK time, each provider with keys and no row for today is read once and its figures kept as that day's row (one row per provider per day). Saving keys reads that provider at once. A read that fails keeps the last good figures, copied into the day's row with the reason, and is tried again the next day; the panel says so ("Couldn't read Cloudflare on 30 November: ... These are the figures from 29 November."). One part that fails (a dataset Cloudflare doesn't have, a permission the token lacks) leaves the others read, and its reason shows under that side in the detail.

Cloudflare's analytics keep about three months; the site's own rows are what let the Year view grow beyond that. PlanetScale's invoices reach back to the start.

What is read:

- Cloudflare's GraphQL Analytics API, for the account and the month so far: `workersInvocationsAdaptive` (requests; CPU time worked out from `cpuTimeP50` and the requests, and marked Our estimate, as the documentation shows no summed CPU time), `r2StorageAdaptiveGroups` (the largest stored size of each bucket), `r2OperationsAdaptiveGroups` (operations by Class A and Class B, as R2's pricing lists them) and `emailSendingAdaptiveGroups` (emails counted; if the account doesn't have it, emails are left unread and the detail says so). The account's subscriptions give the Workers plan's name ("Workers plan" when none is named); `billable-usage` gives Cloudflare's own charges (`BilledCost`, `BillingCurrency`).
- PlanetScale's API: the branch (`cluster_name` gives the size), its metrics (`planetscale_storage_usage_bytes`, the latest value; `egress_bytes`, added up for the month) and the organisation's invoices (`total`, `billing_period_start`), with the latest invoice's lines for this database split into the plan and extra use (storage, data sent out, backups). Lines that name no database leave this database's share unread, as the invoice itself covers every database in the organisation.

To be confirmed with real keys, as the providers' documentation doesn't settle them: whether `workersInvocationsAdaptive` has a summed CPU time; the account-level shape of `emailSendingAdaptiveGroups`; whether Cloudflare's `billable-usage` includes the plan's own price (taken as not, since its charges are all of the category Usage); which PlanetScale storage series is the database's own; whether `egress_bytes` is a count for each interval or a rate; and whether an invoice's `total` is in dollars. PlanetScale's rates for storage and data sent out beyond what a size includes vary by region; the ones used ($0.50 a GB a month and $0.06 a GB) are those on its plans page. Each reader reads defensively: a missing or odd field leaves that figure unread with a plain reason, never a crash.

## What is stored

- `hosting_days`, made by its own database change: for each provider and day, the plan's name, the month's use so far with which figures are estimates, the provider's charges with their source, its past bills, what could not be read and why the day's read failed. Nothing about a person. Kept for 25 months, then cleared out by the hourly clear-out.
- Pending tokens, in the site's secrets beside the keys: a token that passed Check keys, encrypted the same way, with its last four characters and who checked it, for at most 30 minutes. Nothing about it is audited, since nothing is saved until Save.
- The keys, in the site's secrets: each provider's details and token together, encrypted with the site's secret under their own purpose (v2/hosting). The token is never shown again (only its last four characters and the date it was entered) and never logged; the account ID is shown shortened. Saving and removing keys is recorded in the audit log by the token's last four characters, never its value.

## Security

Nothing is sent anywhere: the site only reads from the two providers, over https, with keys that the page asks to be read-only. The tests' stand-in address (`HOSTING_TEST_BASE_URL`) is honoured only when it is on this computer.

| Part | OWASP API Top 10 (2023) | ASVS 4.0.3 | How it is met | Tests |
| --- | --- | --- | --- | --- |
| The keys | (secrets) | 2.10.4, 6.4.1, 8.3.4 | Encrypted under their own purpose (v2/hosting); never returned to a page or logged; shown by their last four characters; saving and removing them audited without the value; a token that passed Check keys waits encrypted the same way, for its checker only, for 30 minutes | DK3, DK4 |
| A token that can change things | API8 Security Misconfiguration | 1.4.3 | Only read permissions asked for; a Cloudflare token whose own permissions include Write or Edit is refused | DK4 |
| The page | API5 Broken Function Level Authorization | 4.1.1, 4.1.3 | Only people who can change settings; absent while the release switch is off | DK1, DK10 |
| The panel | API3 Broken Object Property Level Authorization | 4.1.3 | Only for people who see the dashboard's figures; the way to the page only for those who can change settings | DK10 |
| The providers' links | (links out) | 5.1.5 | Fixed addresses from the integration, shown only when https; opened in a new tab with rel noopener noreferrer, so the provider's page cannot reach back to this one | DK12 |
| The providers' answers | API10 Unsafe Consumption of APIs | 5.1.3, 13.1.3 | Read as JSON, field by field; numbers only taken when they are numbers; no redirects followed; 15 seconds a request; a fault leaves the figure unread with a reason | DK2, DK5 |
| The figures | (accuracy) | 1.1.2 | Every amount marked Invoiced, the provider's figure or Our estimate, with the key beside it; PlanetScale's invoice said to be the whole organisation's bill and never added to this site's figures | DK7, DK8, DK9 |

## Who can and cannot

- With the Integrations package switched on, someone who can change settings can open Hosting costs, check, save and remove keys; a user type without that permission cannot open the page, and without the hosting's switch the page answers "Page not found" and the dashboard has no panel. Tests: DK1, DK10.
- Someone who sees the dashboard's figures can see the Hosting panel and its detail once keys are saved; someone who doesn't (a learner, a reviewer) cannot. Tests: DK7, DK10.
- An administrator can see which key is saved by its last four characters and the date, but cannot read a saved token back, from the page, the log or the audit log. Tests: DK3.
- The site can read the organisation's hosting figures; it cannot change anything in either account, and a Cloudflare token that could is refused. Tests: DK4.
