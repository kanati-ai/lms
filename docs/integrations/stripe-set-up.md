# Connecting Stripe to sell courses

How to connect an organisation's own Stripe account to a Kanati LMS site so learners can buy courses: the restricted key to make, with its permissions, and the webhook to point at the site.

## What the site needs

The site sells courses through the organisation's own Stripe account. Buyers pay on Stripe's own payment page, so the site never sees card details, and the money goes straight to the organisation. The site needs two values from that Stripe account:

- a restricted key, which lets it start payments and read their refunds and disputes;
- the signing secret of a webhook, so it can check the messages Stripe sends about payments.

Both are entered in Settings, Integrations, **Sell courses** (Payments through Stripe), under **Your Stripe account**, by someone who can change settings. The steps on that page, under **How to connect a Stripe account, or change to another**, are the same as below.

## The restricted key

In the Stripe account, make a restricted key for this site (the page's link, **make a restricted key**, opens the API keys page of Stripe's dashboard). Give it these permissions, and no others:

| Permission, in Stripe's words | Level | Why |
| --- | --- | --- |
| Checkout Sessions | Write | To start a payment and read how it went. |
| Charges | Read | To see refunds. |
| Disputes | Read | To see disputes. |
| Tax Settings | Read | Only if you use Stripe Tax, so the check can say it is set up. |
| Everything else | None | |

Paste it into **Stripe key for this site**. A restricted key starts `rk_test_` or `rk_live_`. The site refuses a full secret key (one starting `sk_`), which could do anything in the Stripe account, and a publishable key (`pk_`).

The key decides the mode. A test key (`rk_test_`) means test mode, in which no real money is taken, and the site's pages for staff say so. Changing from a test key to a live key is shown as its own line in the preview before it is saved.

## The webhook

In Stripe, add a webhook (an event destination for the account) that sends to the site's own address, shown on the page with **Copy the webhook address**:

```text
https://lms.example.com/api/v1/integrations/stripe/webhook
```

Choose these seven events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`
- `charge.refunded`
- `charge.dispute.created`
- `charge.dispute.closed`

Then copy the webhook's signing secret, which starts `whsec_`, into **Signing secret for Stripe's messages**.

Make the webhook in the same mode as the key. A test-mode message sent to a site with a live key, or a live message sent to a site with a test key, is refused.

## Saving and checking

Press **Review and save**, check the list of changes, then save them. The key and the secret are kept encrypted and never shown again: the preview, the card and the audit log show only their last four characters. A saved key or secret can be replaced, but undo cannot bring back an old one. To keep a saved value when changing something else, leave its box empty.

**Check the Stripe connection** asks Stripe about the account and shows its name, its country, the mode and whether Stripe Tax is set up. If Stripe accepts the key but it cannot read the account's name, the check says so; payments still work.

Once both values are saved, switch on **Learners can buy courses, paid through Stripe** under **Selling courses**. A course is sold once it has a price, set in the course builder, in Publish, under Price.

**Disconnect Stripe** removes the key and the webhook secret from the site and switches selling off.

## Going live

While a test key is connected, the Integrations page says Sell courses is still in test mode, with **Go live with Sell courses**. That button opens Sell courses at its **Go live: take real payments** section, ringed so it is easy to find. The section lists the steps and holds the two boxes to paste into:

1. In Stripe, leave test mode. Stripe may first ask the organisation to finish setting up its account.
2. Make a live restricted key with the same permissions as the test key. It starts `rk_live_`.
3. In live mode, add the webhook again, to the same address with the same seven events, and copy its signing secret: live mode has a signing secret of its own.
4. Paste both into **Stripe key for this site** and **Signing secret for Stripe's messages** in that section, then **Review and save**. The list of changes says the mode changes from test to live before anything is saved.

From then on buyers pay real money, and the test mode marks go from the staff pages.

## How the site treats Stripe's messages

The webhook address takes only `POST`, and is described as `receiveStripeMessage` in the API reference.

- Each message must carry a `Stripe-Signature` that matches the exact body received, made with the webhook's signing secret, and be no more than five minutes old. Otherwise it is refused with `400` and nothing changes.
- A message may be at most 64 KB; a larger one is refused with `413`.
- A message the site has already dealt with is accepted and ignored, so Stripe sending one twice changes nothing.
- A message only prompts the site to ask Stripe for the payment's current state, and the site acts on what Stripe answers. Messages that arrive out of order therefore do no harm.
- Other kinds of event are accepted and ignored, so a webhook that sends more than the seven does no harm.
- If the site cannot reach Stripe just then, it answers `503` with `Retry-After`, and Stripe sends the message again later.

The page's **Last message from Stripe** shows the date and time the site last received one, which confirms the webhook is reaching it.

When someone pays, the site can tell other systems as well, with the `purchase.paid` and `purchase.refunded` events in the API reference.
