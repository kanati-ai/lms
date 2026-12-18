# Course purchases

The tests against Stripe itself (test mode, then one small live payment) wait for a Stripe account in test mode.

Learners buy a course and are enrolled on it once the payment is confirmed. Each site connects its own Stripe account, so the money goes straight to the organisation that runs the site; Kanati never holds it and takes no share. Buyers pay on Stripe's own hosted payment page, so the site never sees a card number. Buyers are individuals; organisations buying places for their staff come later.

Purchases are the first part of the Integrations package. How that package is delivered (part of the core, an add-on or a separately licensed package) is an open question, to be settled after the public beta. The code is kept self-contained so that any of the three is possible.

## The Integrations area

Settings, Integrations lists the site's connections to outside services. It is a small registry (`app/integrations/registry.server.ts`): each integration is a self-contained module under `app/integrations/<id>/` that registers itself with a name, a line about what it does, its own settings tab, a status line ("Not connected", "Selling courses, test mode", "Needs attention: Stripe can't be reached"), its own switch, its own encrypted credentials and its own audit entries. The Integrations page lists whatever is registered, with each one's status and a way to its tab. Payments is the first; Connections (`integrations-connections.md`) Single sign-on (`single-sign-on.md`) and Webhooks (`webhooks.md`) sit beside it.

Through the registry an integration can also add rows to Actions, run an hourly job, add what it holds about a person to their data download, remove a deleted person's name and email address from its records, and clear out its own records by Data retention. Each of these does nothing while the release switch is off, except the three about people's data, which always run because the data is still stored.

Two shared steps serve every integration that brings people in from outside: finding a person by their email address or making a learner account for them (`findOrCreateLearner`), and emailing them a one-time sign-in link, inside another email when given one (`emailSignInLink`), both in `app/server/accounts.server.ts`.

The next integration planned is a connection by which another system (a certification body's, say) refers people to the site and receives their results: an inbound address with its own keys, and an outgoing results feed. It slots in as another registered module, using the same shared steps and the standards below.

## The release switch

A hosting setting decides whether the Integrations package exists on a site at all:

| Setting | Effect |
| --- | --- |
| `KANATI_INTEGRATIONS=on` | The package is available: the Integrations home gains Sell courses, and an administrator can then switch payments on |
| Not set, or any other value | The package is absent: no Integrations page or menu item, no prices or Buy buttons anywhere, no public course pages, and every purchase and Stripe address answers "Not found" |

It is read from the site's environment in the same way on Cloudflare and on Node.js, like the site's other hosting settings (`KANATI_FEEDBACK`, `KANATI_STATISTICS`). Only the word `on` switches it on; `true`, `yes` and `1` do not. Nothing on the site can change it. The package's pages and addresses are listed once, in the site's route table, and each answers "Page not found" while the switch is off. From 1.0.0-beta.4 the Kanati installer sets it on for every site it builds, and for every site it updates; Kanati's test site, live site and visitor demo have it on. A site installed another way switches it on in its hosting. On the visitor demo every change on the package's pages is refused (`demo-site.md`).

With the switch on, the site's security policy also lets its forms send a browser to Stripe's payment page (`https://checkout.stripe.com`), as Buy does; with it off, forms may go to the site alone. A Stripe account that gives its payment page its own address (a Stripe custom domain) is not supported yet.

Turning it off on a site that has used it hides everything again and keeps what is stored. Anyone already enrolled through a purchase stays enrolled, since an enrolment is an ordinary enrolment. Stripe's messages to the site are refused while it is off; Stripe retries them for up to three days, so turning it back on within that time loses nothing.

## Switching it on and connecting Stripe

With the package available, Settings, Integrations has Sell courses (decision 47: its tile on the Integrations home shows the technical term, Payments through Stripe). It needs the "Change settings" permission. Selling courses is off until an administrator switches it on, and can be switched on only once Stripe is connected.

A site connects its own Stripe account by entering two values from that account:

1. A restricted key, made in Stripe for this site with only the permissions the site needs: Checkout Sessions (write), Charges (read) and Disputes (read), plus Tax Settings (read) only for a site that uses Stripe Tax, and nothing else. The page lists them, in Stripe's words, with a link to Stripe's page for making the key. The site refuses an unrestricted secret key (one starting `sk_`), so that a leak of the site's database or settings could never give someone full control of the Stripe account. Payment Intents are not needed: the site reads a payment's refunds and disputes through Charges and Disputes.
2. The signing secret of a webhook (the address Stripe sends payment messages to). The page shows the site's own address to give Stripe (`<site>/api/v1/integrations/stripe/webhook`), with a Copy button, and the seven kinds of message to choose (listed under "Messages from Stripe" below).

Why this way: a self-hosted site has no Kanati service in between, and Stripe's account-connection flow (Stripe Connect) needs a central platform account that every site connects through. That would put Kanati in the path of every organisation's payments, make Kanati responsible for them under Stripe's terms, and stop a site working if Kanati's service did. A restricted key and a webhook secret need nothing but the organisation's own Stripe account.

Both values are stored encrypted with the site's secret, under a purpose of their own, and are never shown again: the page shows only the last four characters and when each was entered. The key and secret are rows of the page's settings form (`next-gen-look.md`, "A settings form"): typed, each is listed under Changes only as "Entered, ending" its last four characters, with whether a key is a test or a live one, and they are checked and put in place when the settings are saved. Sent before the page's scripts load, what was typed is held on the server, encrypted the same way, while the changes are checked, and is never sent back to the page; Save puts it in place. They can be replaced, or removed with Disconnect Stripe, which also switches selling off and asks first in the site's own pop-up. "Check the Stripe connection" asks Stripe who the account is, and shows the account's name, its country and whether the key is a test or a live key, so the administrator can see it is the right account. Stripe's list of permissions does not say which one lets a restricted key read the account's own name, so if Stripe refuses that the check says the key works but the name could not be read; payments are not affected. The check also says whether Stripe Tax is set up.

Test or live mode comes from the key itself. While a test key is connected, the Sell courses page, the purchases list and every Buy button that staff see carry a "Test mode: no real money is taken" mark, and the public course page says "Test mode" beside the price. Changing from a test key to a live key is said in the list of changes before saving. While a test key is connected, Sell courses has a "Go live: take real payments" section, which the Integrations page's "Go live with Sell courses" button opens and rings: it lists the steps (leave test mode in Stripe, make a live restricted key, add the webhook again in live mode and copy its signing secret) and holds the two boxes to paste them into. The page's labels name the two values for what they are ("Stripe key for this site", "Signing secret for Stripe's messages"), with Stripe's own terms explained in each row's help.

Every change is listed in words in the Changes panel before it is saved and goes through the configuration model, Change history and undo, except the two secret values: entering or removing them is recorded in the audit log ("Saved the Stripe key", "Disconnected Stripe", with the key's last four characters, never its value), not in Change history, and cannot be brought back by undo.

## Ways to pay

Buyers pay on Stripe's own payment page, which offers whichever ways to pay the organisation has switched on in its Stripe account (Settings, Payments, Payment methods): cards, and wallets such as Apple Pay and Google Pay, which Stripe shows only on devices and browsers that support them. The site sets no list of its own, so switching a way to pay on or off in Stripe needs no change on the site. Apple Pay and Google Pay need no extra set-up on Stripe's own page.

## Prices and currency

A course's price is set in the course builder, on the Design screen's Settings panel, under Price, with the course's other settings (since the builder became one Design screen on 2 December 2026); who can enrol is still chosen in Publish, under Who gets it. It needs the "Build and edit courses" permission, as the rest of the course builder does. It is kept outside the course's versions: changing a price takes effect at once for new buyers, needs no review and no new version, and is recorded in Change history with undo. Someone who has already paid keeps what they paid for.

- A course is free unless it has a price. A free course behaves as it does today.
- The price is in the site's currency (chosen on the Sell courses page, pounds sterling at first) unless a different currency is chosen for that course. Stripe's minimum amount for the currency applies (30p for pounds).
- A price can be set while the course is designed, before learners may enrol themselves on it (it was refused before). It is kept, and it is offered only once a published version lets learners enrol themselves: until then nobody is offered Buy. Buying is then the only way a learner enrols themselves. Administrators, group managers and group rules still enrol people without payment, as now.
- A course with a price is never enrolled on free: while selling is switched off, or the whole package is, it shows neither Start nor Buy, as a course only an administrator can enrol people on.
- A course with a price and "Who can see it: Everyone" can also have a public course page for people who are not signed in (below). A course for chosen groups, or for people who meet a rule, is sold only to those people, from the catalogue.
- Archiving a course, or taking its price away, stops new purchases at once. Payments already under way are still honoured.

## VAT

Whether and how VAT applies is each organisation's own decision. The Sell courses page asks two things:

- How prices are shown: including VAT, plus VAT, or no VAT (for an organisation not registered for VAT).
- Whether Stripe works out the tax for each buyer (Stripe Tax). It is off by default. Stripe charges a fee for it on each payment, and it must first be set up in the Stripe account; "Check the Stripe connection" says whether it is. With it on, Stripe adds or includes the right tax for where the buyer is and shows it on the receipt.

"Plus VAT" needs Stripe Tax, since the site does not keep VAT rates itself. Without Stripe Tax the price entered is the price charged, and the words beside it ("including VAT", or nothing) are the organisation's statement.

## Buying, signed out

From a course's public course page, at `/courses/<course>`. It holds only what the course home already shows to someone allowed to see it (the cover, title, summary, what they will be able to do, the parts by name, the time, the pass mark, CPD hours) plus the price, and never any of the course's content. It shows no progress (no ring round the course's icon, no "Not started"), since someone signed out has none. Someone signed in who opens it is taken to the course's own course page.

1. The person chooses Buy. If the site asks buyers to agree that access starts straight away (below), they tick that first.
2. The site makes a payment session with Stripe and sends them to Stripe's payment page. Stripe asks for their email address and card.
3. If they pay, Stripe sends them back to the site's "Payment received" page, and sends the site a signed message saying the payment is complete.
4. The site matches the email address to its people. Someone who already has an account is given the course, and keeps their own name; nobody is created twice. Otherwise a learner account is made with that address and the name they gave on Stripe's page (or, if Stripe has none, a name made from the address). The person is enrolled.
5. The "Payment received" page, under the site's name as Site and branding gives it, says the course is theirs and to check their email to sign in. It never signs them in itself: anyone could open that page's address, and only the person who owns the email address may get in. "Send the sign-in link again" sends a new link to the account's own address (never to one typed on the page), at most three times in 15 minutes.
6. The confirmation email ("Course bought") holds a sign-in link, so one email does both jobs. After the link has expired they sign in from the sign-in page with the same address, as everyone does.
7. At their first sign-in, a new buyer confirms their name (filled in with the one they gave Stripe) and accepts the terms, as anyone who signs themselves up does, and lands on the course.

A purchase makes an account even when self sign-up is off, or the buyer's email domain is not one the site lists: paying for a course is the permission. Removing or suspending that account afterwards works as for anyone else.

## Buying, signed in

From the catalogue, or from the course home, for someone already signed in.

1. A course they may buy shows its price and Buy where Start would be ("Buy · £45").
2. Buy (after the tick, if the site asks for one) sends them to Stripe's payment page, with their email address filled in.
3. When they have paid, Stripe sends them back to Learning, which says "Payment received" with the course first among their courses, ready to start.
4. The "Course bought" email confirms it.

The purchase belongs to the signed-in person whatever email address they type on Stripe's page.

## Courses for sale

`/courses` is a simple storefront for people who are not signed in: the site's own branding, a heading "Courses for sale", and one card per priced course that everyone can see and that has a public page, each with its price and a Buy that opens the course's public page. It exists only while the package and selling are on and there is at least one such course; otherwise it answers "Page not found". Someone signed in who opens it goes to the Catalogue, which shows the same courses with their prices. It is a page anyone can find; it adds nothing a public course page does not already show.

## Buy links

Each priced course shows, in its Publish step under Buy link, its buy link (`<site>/buy/<course>`) and a ready-to-paste button for the organisation's own website: plain HTML, a link styled as a button, with no scripts, naming the course and its price. Each has a Copy button. Opening the link takes someone signed in to the course's page at Buy; someone signed out to the course's public page at Buy, or, for a course without a public page, to the sign-in page and then the course home. A plain link carries nothing about the person, so it is safe to put anywhere.

## Starting straight away

Under UK consumer law, a buyer of digital content can cancel within 14 days unless they agreed that access starts at once and that they lose that right when it does. The Sell courses page has a setting, on by default, that puts a tick box above Buy: "Start straight away. I understand I lose my 14-day right to cancel once I start." Buy stays unavailable until it is ticked. It also has an optional line of text shown above Buy, for the organisation's refund terms. Each organisation should check what its own terms and the law where it sells require.

## What happens after payment

- The site enrols the person only when Stripe itself confirms the payment: by a signed message from Stripe, or by asking Stripe directly about that payment session when the buyer comes back to the site, and again in the hourly check of any purchase still waiting. What the buyer's browser says is never enough. All three go through one step that does the enrolment once, however many times it is reached.
- The enrolment is an ordinary one, on the course's published version, with the course's due date and access end applied from the day of payment.
- Stripe sends the receipt, if the organisation has switched on receipts in its Stripe account (Stripe sends none in test mode). The site does not make receipts or invoices.
- The site sends "Course bought": the course, the amount, a link to the course, and for someone who bought while signed out a sign-in link (the link to the course signs them in). It is one of the site's emails in Notifications, with its wording editable and always on. When the hourly check is what confirms a signed-out buyer's payment, the email links to the site instead, and they sign in from the sign-in page with the same address. A buyer is not also sent "New course for you" for the course they bought.
- A purchase's emails go as soon as the site hears of the change from Stripe, not at the next scheduled run of the email queue. If the site's email service can't send one just then, it stays in the queue and the scheduled run sends it.
- If the person already had the course when the payment came in (two payments for the same course, say), they keep it and the purchase is shown in Actions to be refunded in Stripe.

## Failed and abandoned payments

- A card refused or not authenticated is dealt with on Stripe's page; the buyer can try again there, and the site records nothing.
- Leaving Stripe's page with Back returns the buyer to the course home with "You haven't been charged."
- A payment session not completed is closed by Stripe after 24 hours, and the site marks its purchase "Not completed". Not completed purchases are deleted after 30 days.
- A payment method that takes time to clear is shown as "Waiting for the payment"; the person is enrolled when it clears, or told it failed ("Payment didn't go through"). Their account is made, if they had none, when Stripe reports the payment waiting, so they can be told either way.
- If Stripe can't be reached when someone chooses Buy, they see "Payments aren't working at the moment. You haven't been charged. Please try again later." and the site's administrators see it in Actions.

## Refunds and disputes

Refunds are made in Stripe, by the organisation. The site follows what Stripe tells it.

- A full refund ends the buyer's access: they are taken off the course, as when someone leaves a course, and their record is kept, so it comes back if they buy again. They are emailed to say so ("Access ended after a refund"). The audit log records it as done by the site after Stripe's refund.
- A part refund keeps their access and is shown in the purchases list.
- A dispute (the buyer asks their bank to take the payment back) is shown in Actions. Access continues while it is open. A dispute the organisation loses ends access as a full refund does, and the buyer is emailed "Access ended after a lost dispute", which says their payment was reversed by their bank or card provider; one it wins changes nothing.
- In the purchases list, a full refund or a lost dispute that ended access says "Access ended on" with the date.

## Messages from Stripe

The site listens for seven kinds of message: a payment session completed, a delayed payment succeeded, a delayed payment failed, a payment session expired, a payment refunded, a dispute opened and a dispute closed.

- Each message must carry a valid Stripe signature made with the site's webhook secret, and be no more than five minutes old; otherwise it is refused and nothing changes. A message for the other mode (a test message to a live site, or the reverse) is refused too.
- Stripe can send the same message more than once. The site keeps the identifier of each message it has dealt with for 30 days and ignores a repeat.
- Stripe does not promise to send messages in order. The site treats each message as a prompt, asks Stripe for the payment's current state, and acts on that. A refund that arrives before the completed payment therefore ends with no enrolment, not an enrolment that is never taken away.
- The amount, currency and course come from the site's own record of the payment session it made, and must match what Stripe reports; a mismatch is not enrolled and is shown in Actions.

## What is stored

As little as possible, in the purchases' own tables:

- For each purchase: the person, the course, the amount, the currency, the VAT treatment and any tax Stripe added, its state (waiting, paid, not completed, refunded, part refunded, disputed), when it was made, paid and refunded, the email address given at payment (stored encrypted, with a keyed hash of it to find purchases by), and Stripe's identifiers for the payment session and the payment.
- The identifiers of Stripe messages already dealt with, for 30 days.
- The Payments settings, with the two secret values encrypted.

No card numbers, card details, billing addresses or bank details: those stay with Stripe. Purchases are kept for six years by default (a common period for financial records), adjustable in Data retention. Deleting a person removes their name and email address from their purchases and keeps the amounts and dates, which the organisation needs for its accounts.

## What the administrator sees

- Purchases, under Reports in the administration menu, for people with the new "See purchases" permission (given to administrators): each purchase with its date, person, course, amount and state, newest first and sortable by date, person, course and state; search by person, with course, state and dates behind Filters; totals for the filter; and a spreadsheet download, recorded in the audit log. It is a list on the list pattern (`next-gen-look.md`, "The list pages"): choosing a purchase shows it in full in the panel beside the list, with View in Stripe and the buyer's page. People without the permission do not see it in the menu, and opening it is refused as every administration page is without its permission. The person's page lists their purchases too.
- Actions on the dashboard, when: Stripe can't be reached; Stripe's messages have stopped arriving (a payment completed that the site learned about only by asking Stripe); a payment is disputed; a payment needs a refund (paid twice, or did not match); or an account a purchase was for is suspended. Each row opens the purchase or the Sell courses page.

## The audit log

Recorded with who did it and when: switching selling on or off (as a settings change); entering, replacing or removing the Stripe key or the webhook secret (never their values); changing between test and live keys; changing the currency, the VAT choices, the tick box or the text above Buy; setting, changing or removing a course's price; and, as done by the site, each enrolment from a purchase, each account made by a purchase, and each access ended after a refund or a lost dispute.

## Data protection

- The organisation remains the controller of its learners' data; Stripe handles the payment details under the organisation's own agreement with Stripe. The Sell courses page reminds the administrator to say in the privacy notice that payments are made through Stripe, with a link to Terms and privacy.
- The site sends Stripe only what a payment needs: the course's title, the amount and currency, the buyer's email address when they are signed in, and the site's own reference for the purchase. No learning records go to Stripe. Of what the buyer types on Stripe's page, the site reads back only their email address and name, to find or make their account.
- Purchases appear in the person's own data download (Account, Privacy and my data).

## Standards

- Every address another system calls is versioned (`/api/v1/...`), speaks JSON, gives times in ISO 8601 and answers errors as problem details (RFC 9457, `application/problem+json`). They are described in OpenAPI 3.1 in `docs/api/openapi.yaml`.
- Messages the site receives from Stripe follow Stripe's own scheme (the Stripe-Signature header). Messages the site sends to other systems, when an integration does, will follow the Standard Webhooks specification (webhook-id, webhook-timestamp and webhook-signature headers, HMAC-SHA256).
- Anything that creates something at another service carries an idempotency key: each payment session is made with the purchase's own reference as Stripe's Idempotency-Key, so a repeated request never makes two.
- Limits answer 429 with Retry-After.

## Security

- Built to the same standard as the rest of the site (OWASP ASVS level 2).
- The webhook address accepts only POST, reads at most 64 KB, checks the signature against the exact body received, and takes no action that the signature has not covered.
- Buy is a form protected like the site's other forms. Starting a payment is limited to 10 an hour from one address for people not signed in, so nobody can flood Stripe with sessions in the organisation's name.
- Buy carries a signed stamp of when its page was drawn. One sent with no stamp, or sooner than a person could read the offer (1.5 seconds), starts no payment: the buyer goes back to the course home, told to reload it or to wait a moment (LC26).
- The return page from Stripe checks the payment with Stripe before saying anything, and shows the email address only in part (`a•••@northfield.example`).
- Claude's connection can't read or change the Payments settings or prices in this version, and can't see purchases.

Each new address against the OWASP API Security Top 10 (2023) and OWASP ASVS 5.0.0 (level 2 and below), with the tests that prove it:

| Address | OWASP API Top 10 (2023) | ASVS 5.0.0 | How | Negative tests |
| --- | --- | --- | --- | --- |
| `POST /api/v1/integrations/stripe/webhook` | API2 Broken Authentication; API4 Unrestricted Resource Consumption; API8 Security Misconfiguration; API10 Unsafe Consumption of APIs | V4.1.1 content types; V11.4.3 hashes for MACs; V12.3.1 TLS out; V16.2.5 nothing sensitive logged; V2.3.1 steps in order; V2.3.4 locking | Stripe-Signature checked over the exact bytes, constant time, five minutes; 64 KB; other mode refused; repeats ignored; acts only on Stripe's current word, asked over TLS | No, wrong, other secret's and old signatures; changed body; 65 KB; GET and PUT; repeated and concurrent; other mode (CJ24, CJ25, CJ27) |
| `POST /buy/<course>` | API1 Broken Object Level Authorization; API4; API6 Unrestricted Access to Sensitive Business Flows | V2.4.1 anti-automation; V3.5.1 cross-site requests; V8.2.2 data-specific access | The course must be one the person may see and buy; the tick is checked on the server; the page's stamp, at a person's speed; 10 an hour from one address signed out, 30 for each person; the site's cross-site check | Not ticked; no stamp or too soon; a course without a public page signed out; the eleventh start; Stripe unreachable (CJ20, LC26, CJ35, CJ34) |
| `GET, POST /buy/<course>/done` | API1; API3 Broken Object Property Level Authorization; API6 | V8.2.2; V14 data protection; V2.4.1 | Says only what Stripe confirms; the address in part; signs nobody in; the link is sent again only to the account's own address, three times in 15 minutes | Another browser; a session the site never made (CJ17) |
| `GET /courses`, `GET /courses/<course>` | API3; API9 Improper Inventory Management | V8.2.2; V13 configuration | Only priced courses everyone can see with a public page; only what the course home shows, never content; 404 otherwise and while off | Free, draft and group courses; selling off; switch off (CJ14, CJ48, CJ1) |
| `/admin/integrations`, `/admin/integrations/payments`, `/admin/integrations/payments/prices`, `/admin/purchases`, `/admin/purchases/file` | API5 Broken Function Level Authorization; API3 | V8.2.1 function-level access; V8.3.1 at the server; V13.3.1 and V13.3.2 secrets kept apart, least privilege; V16.2.5 | The permission each needs (Change settings; Build and edit courses; See purchases) checked on the server; secrets encrypted, never sent back, never logged; downloads audited | Without the permission (CJ37); secret key refused (CJ6); values never shown (CJ7); switch off (CJ1) |

The restricted key is the least the site needs (V13.3.2): it can start payment sessions and read charges and disputes, and cannot move money.

## Accessibility

To WCAG 2.2 AA, like every learner and administration page. The price is part of the Buy button's name for screen readers ("Buy Leading Safe Teams for £45" on the course home; "Buy £45, Leading Safe Teams" on a course card, so the name starts with the words "Buy · £45" the card shows); the tick box is a real checkbox with its label, and the reason Buy is unavailable is read with it; the "Payment received" and "You haven't been charged" messages are announced; test mode is said in words, not only in colour; everything works at 375 pixels wide and with the keyboard. Stripe's payment page is Stripe's own and outside the site's control.

## Out of scope for now

Bundles of courses; discount codes; organisations buying places for staff; subscriptions; other payment providers (the adapter allows them); invoices made by the site; selling courses shown to chosen groups or by a rule from a public page; and Claude working with payments.

Planned as a later step: a connection so an organisation's own shop can enrol people it has sold to, through a versioned enrolment address with its own keys, as another registered integration.

## Who can and cannot

- The hosting can switch the Integrations package on with the word `on`; without it Sell courses, Purchases, prices, Buy, the public course pages and Stripe's address cannot be reached and answer "Page not found", and nothing on the site or Claude's connection can change the switch. Tests: CJ1, CJ3.
- Someone who can change settings can connect Stripe and switch selling on; selling cannot be switched on before Stripe is connected, an unrestricted secret key is refused, and nobody can read the key or secret back. Tests: CJ8, CJ6, CJ7.
- Someone with **See purchases** can open Purchases and download it; a user type without that permission cannot open it or see it in the menu. Tests: CJ37.
- A signed-out visitor can see the public page and Buy only for a priced course everyone can see, and never its content; a free, draft, archived or group course cannot be reached that way, and the return page from Stripe signs nobody in. Tests: CJ14, CJ13, CJ17.
- Stripe can tell the site about payments with a signed message; a forged, altered, oversized or wrong-mode message is refused and changes nothing, and Claude's connection cannot see or change payments, prices or purchases. Tests: CJ24, CJ27, CJ41.
