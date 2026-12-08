# Feature definition: a site's own web address

## Purpose

Serve a site at an address of the organisation's own choosing rather than the address the hosting gives it first (on Cloudflare, a workers.dev address), and prove that the LMS works fully on a custom domain.

## What it must do

1. Serve the site at its own address over HTTPS with a valid certificate (on Cloudflare, issued and renewed automatically for a custom domain).
2. Send people who use the earlier address to the same page at the new one (a permanent redirect).
3. Use the site's own address in everything the site generates: sign-in links in emails and the security settings.
4. Keep every protection that applies on the earlier address (security headers, cookies marked Secure, safety checks).

## Consequences

- The hosting adds one DNS record for the new address to the organisation's domain. Nothing else on the domain changes.

## Who can and cannot

- Anyone using the earlier address can be sent to the same page at the new one; the redirect cannot be steered to another site, and the move gives nobody new access, as sign-in links still cannot be asked for straight from the sign-in API. Tests: K3, B9.
