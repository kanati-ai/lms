# Sending email

How a Kanati LMS site sends its email, how to send it from the organisation's own address, and what to check when emails do not arrive.

## How the site sends email

A site sends through one email service: Cloudflare Email Sending for a site on Cloudflare, or any SMTP service for a Node.js server (Amazon SES and Microsoft 365 both offer SMTP). The settings are in the Hosting reference.

- Sign-in links go straight away, the moment someone asks for one. Each is recorded in the email log with the link taken out.
- Every other email waits in one queue. A Node.js server sends what is due every 20 seconds. On Cloudflare the queue is sent on each run of the site's schedule; `npm run install:site` sets the schedule to every 15 minutes. Each run sends as many as it can within a minute (15 seconds on Node.js), up to 1,000, and slows down when the email service says it is sending too fast or stops for the day when its daily quota is used (`docs/features/notifications-and-email-log.md`, "How fast emails go").
- Automatic emails (reminders, certificates, weekly summaries and the rest) are added to the queue when they fall due: every 5 minutes on a Node.js server unless `EMAIL_SCHEDULE_MINUTES` says otherwise, and on Cloudflare on the scheduled runs.
- An email the service does not accept is tried again after 1 minute, 5 minutes, 30 minutes and 2 hours, then every 6 hours, up to 10 tries. After the tenth it is marked Failed.
- A daily limit stops a fault or a mistake running up the email service's bill: **Most automatic emails sent in a day**, in the **Daily limit** panel on **Notifications and email log** (tab **Emails the site sends**), 1,000 to start with. Past it, emails wait in the queue and go the next day. Sign-in links are never held back.
- Replies go to the **Support email** set on **Site and branding**. With none set, they go to the sending address, which nobody reads.

## Sending from the organisation's own address

Every email comes from the site's own sending address, `EMAIL_FROM`, unless another one is set up. Sites made with `npm run install:site` send from `noreply@` followed by the site's address.

On **Site and branding**, under **Emails**:

- **Sender name** is the name people see the email come from. Left empty, it is the site's name. It is always used.
- **Sender address** is used only once it is confirmed. The site cannot ask the email service which addresses it may send from, so an address counts as confirmed only when it is the site's own sending address, or when whoever runs the hosting has listed it, or its whole domain, in `EMAIL_SENDER_ADDRESSES`. Until then the page says "Not confirmed yet" and mail keeps coming from the site's own address.

To confirm an address on Cloudflare:

1. Set up its domain for Email Sending in the same Cloudflare account: `npx wrangler email sending enable <domain>`.
2. Add the address to `allowed_sender_addresses` in the `EMAIL` binding of the site's settings file.
3. List the address or its domain in `EMAIL_SENDER_ADDRESSES`, and deploy the site.

With SMTP:

1. Give the SMTP account the right to send as the address: a verified identity in Amazon SES, or "send as" rights in Microsoft 365, for example.
2. List the address or its domain in `EMAIL_SENDER_ADDRESSES`, and restart the site.

If the email service refuses the sender name or address anyway, the site sends the same email again from its own address under the site's name, so a mistake in the set-up never stops mail. The server's log notes each time it does this.

## When emails do not arrive

Start with the **Email log** tab on **Notifications and email log**. Every email is there with its state, and opening one shows **What happened** and, when something went wrong, **Likely cause**.

- Sent: the email service accepted it. Look in the person's junk or spam folder and at their organisation's mail filtering, and check that the sending domain carries the records the email service asked for. Cloudflare adds its own when Email Sending is switched on for a domain.
- Waiting: it is due to be tried again, or the daily limit has been reached. The **Daily limit** panel says which.
- Failed: it was tried 10 times, or it was a sign-in email the service refused. The reason the service gave is shown. A mistyped address, a mailbox that no longer exists, the service's own sending limit and a sending address the service does not accept each have their own likely cause.
- Not sent: the email was switched off before it went, or the site is a demonstration site.

To send again, tick the emails and press **Send the ticked ones again**, or press **Send again** on one. A sign-in email cannot be sent again: the person asks for a new link.

If someone gets no sign-in email:

- Check they have an account and it is active. The sign-in page gives the same answer whether or not an address has an account, so a mistyped, unknown or deactivated address gets no email and no warning.
- Each address can ask for 5 links in 15 minutes and 20 in a day, and each network for 30 in 15 minutes. Past that, the page asks them to wait.
- A failure to send a sign-in email is written to the server's log as "Sign-in email failed" and recorded in the email log.

If no email goes at all:

- A live Node.js site with no email service refuses to start; `npm run doctor` says what is missing.
- On Cloudflare, without the `EMAIL` binding and `EMAIL_FROM` every send fails with "Email is not configured".
- On a Node.js server, `EMAIL_SCHEDULE_MINUTES=0` turns automatic emails off, and each automatic email also has its own switch on **Notifications and email log**, tab **Emails the site sends**.
