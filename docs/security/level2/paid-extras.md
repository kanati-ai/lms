# Level 2: what costs extra

The product meets ASVS 4.0.3 level 2 on any mainstream host without paid services, except for the points below. Each one needs something an organisation pays for, from its host or another provider. Without it, that point is not met on that site, and its row in the tables says so and why.

| Point | What it needs | Paid for | Price | Without it |
| --- | --- | --- | --- | --- |
| 6.4.1, 6.4.2 | A key vault or hardware security module that holds the site's secret and does the encryption | A key management service from the host or a cloud provider | Not yet checked | Not met. The secret sits in the host's own secret store and every key is derived from it per purpose (d.md). |
| 12.4.2 | Virus scanning of every uploaded file | A scanning service; the product has an adapter for Cloudmersive | Free: 600 files a month, one at a time, up to 3.5 MB each. Basic: $19.99 a month for 10,000 files, up to 1 GB each (Cloudmersive's pricing page, 28 November 2026) | Not met: uploads are not scanned. On the free tier, files over 3.5 MB or past the month's 600 are refused. |
| 9.1.2 | TLS 1.2 limited to strong encryption methods | On Cloudflare, the cipher suites setting, part of Advanced Certificate Manager | $10 a month (Kanati's own sites have it, bought 27 November 2026) | Not met where the host still accepts weak TLS 1.2 methods. Check with `npm run tls:check`. |
| 9.2.4 | OCSP stapling | A certificate from a provider that publishes OCSP answers. On Cloudflare, Advanced Certificate Manager can issue from SSL.com, whose certificates carry one, and Cloudflare staples the answer itself | No extra beyond Advanced Certificate Manager (above); otherwise a bought certificate on the Business plan, $200 a month billed yearly | Not met: browsers check revocation from the certificate's revocation list instead. Kanati's own sites use SSL.com certificates since 28 November 2026. |

Points that are an organisation's own policy choice, not a cost, are not listed here: for example how long learners stay signed in (3.3.2) and whether a second sign-in check is required (2.7.1).
