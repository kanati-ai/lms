# Single sign-on: people sign in with their organisation's own login

An organisation can let its people sign in with the login they already use at work, such as a Microsoft Entra ID, Google Workspace or Okta account, instead of an emailed link. A membership body whose members sign in to its own portal can link from the portal straight into the site. The site is the side being signed in to; it does not sign people in to other sites.

Single sign-on is the third part of the Integrations package, after course purchases and connections for other systems. It exists only on a site whose hosting sets `KANATI_INTEGRATIONS=on`. Without it there is no Organisation sign-in page, the sign-in page is as it always was, and every address below answers "Page not found".

A connection uses OpenID Connect, the usual way for Microsoft and Google work accounts, or SAML, an older way that many organisations' login services still offer (see "SAML connections"). Everything else on this page is the same for both.

In the next-gen look (`next-gen-look.md`, "Which pages use it") this page is a list of records, not a settings form: the connections are a list on the list pattern, with each one's switch, details and actions in the panel beside the list (`next-gen-look.md`, "The list pages"). The guided set-up and the page that changes a connection keep their layout and behaviour, drawn in the look's quiet tiles.

## Adding a connection

Settings, Integrations, Organisation sign-in, Add an organisation sign-in, for people who can change settings. The page is named in plain words; its tile on the Integrations home and its "For your IT team" fold give the technical terms, single sign-on, OpenID Connect and SAML.

Adding is guided, in four steps shown along the top: Choose, Connect, Who it covers, and Test and switch on.

- Choose the login the organisation's people use: Microsoft 365, Google Workspace, Okta, A membership portal or Another login service. The choice is kept in the page's address (`?service=`).
- Microsoft 365 asks for what people see (the connection's name), the directory (tenant) ID, the application (client) ID and the client secret value, beside numbered steps for the Microsoft Entra admin centre and the redirect address to copy. The issuer is worked out from the directory ID: `https://login.microsoftonline.com/{tenant}/v2.0`. A directory ID is a GUID, or the directory's domain name.
- Google Workspace asks for the name, client ID and client secret; its issuer is always `https://accounts.google.com`.
- Okta asks for the name, the Okta domain (`your-company.okta.com`, typed or pasted with or without `https://`), client ID and client secret; its issuer is `https://{domain}`.
- For these three, the issuer is shown under Advanced, filled in and still editable; they use OpenID Connect, and a link there leads to Another login service for SAML. Next: who it covers then shows the same Who it covers and Checks cards as the whole form below, with Back to return. Before the page's scripts have run, both steps show one under the other.
- A membership portal and Another login service get the whole form below, with the choice of OpenID Connect or SAML. A membership portal starts as not tied to email domains.
- Preview the change and Save as below. A new connection, once saved, is chosen on Organisation sign-in, where step 4 is done in the panel beside the list: prove its domains, test it and switch it on. Back from there leads where the person was before adding, never to the add form, so the same connection is not added twice. A detail refused at preview is named in the notice ("Enter at least one email domain."), the step where it is put right opens, and the client secret typed is kept in the page. Email domains are separated by commas, so an entry with a space in it is quoted whole if it isn't a domain. An administrator's Test the connection that can't start (the login service can't be reached, say) comes back to the connection's own page saying what to check.

Changing a connection keeps the whole form, as "Change an organisation sign-in".

The whole form:

1. Give the login service this site's details. The page shows the connection's sign-in return address, `https://<site>/sign-in/sso/<connection>/return`, with Copy. In the login service (for Microsoft, the Entra admin centre), register the site as an app and give it this address. The last part comes from the connection's name as it is typed and never changes once saved, because the login service has been given it.
2. Enter the login service's details: the connection's name (shown to people on the sign-in page), which login service it is, its address (the issuer), and the client ID and client secret from the registered app. The secret is kept encrypted and never shown again; the page says "Saved, ending abcd".
3. Choose who it covers:
   - People with email addresses in these domains (the part after the @, several separated by commas). Each domain must be proved before the connection can be switched on.
   - Not tied to email domains, for a login service whose people use their own personal or company addresses, such as a membership portal. See "Connections not tied to email domains".
4. Choose who can sign in this way: only people who already have an account here (the default), or also new people, who get an account as a chosen user type the first time they sign in. New people can't be made administrators, or given any user type that can change settings or manage people.
5. Checks:
   - Trust the organisation's own two-step check for administrators (off by default). Off, people whose user type asks for the site's authenticator code (Settings, Sign-in and sessions) still enter it after the organisation's login. Switch it on only if the login service always asks for a second step.
   - People in these domains can still ask for an emailed link (off by default). Off, they can only sign in through the login service, so leaving the organisation ends their access here too.
6. Preview the change, then Save. It is recorded in the change history with undo. The client secret is recorded as entered, never shown, and can't be undone. A new connection starts off.

The login service must give the person's email address (the `email` claim) in its ID token or its user details.

## SAML connections

Add an organisation sign-in, choose Another login service, then choose SAML under Kind of connection. The kind is fixed once saved, because the login service has been given that kind's addresses.

1. Give the login service this site's details, each with Copy, which appear once a name is typed:
   - Entity ID, `https://<site>/sso/<connection>/metadata`: the name this site goes by at the login service.
   - SAML return address (assertion consumer service), `https://<site>/sign-in/sso/<connection>/saml`: where the login service sends people back to, signed in.
   - Metadata address, the same as the entity ID: both of the above in one file, for a login service that reads or uploads an app's details. Download it, on the connection's page and its panel in the list, saves it as a file. It can be read once the connection is saved, and only while the Integrations package is on.
2. Give the login service's details, one of three ways under Its details:
   - Read them from its metadata address (the default): the address of its details for this app (for Microsoft, the App Federation Metadata Url). The site reads it each time the change is previewed, so a new certificate is picked up by previewing again.
   - Paste its metadata: the file's XML, read once into the fields.
   - Enter them by hand: Its entity ID (for Microsoft, the Microsoft Entra Identifier), Its sign-in address (for Microsoft, the Login URL) and Its signing certificate (for Microsoft, Certificate (Base64), opened as text).
   The preview names the entity ID, the sign-in address and each signing certificate by the end of its thumbprint and its last day, as login services show them. A connection keeps up to three certificates, for when the login service changes its certificate.
3. Optionally, Attribute holding the email address. Left empty, the address is read from the usual attributes (`email`, `mail`, Microsoft's `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress`, or `urn:oid:0.9.2342.19200300.100.1.3`), then from the name ID when its format is the email address. A new person's name comes from the display name attribute, or the given name and surname.

There is no client secret. Who it covers, who can sign in, the checks, domain proof, switching on, Test the connection, the sign-in page and the start address are as for OpenID Connect.

SAML doesn't say whether the login service checked an email address. So a SAML connection tied to domains accepts addresses in its proved domains only, and one not tied to domains can be switched on only once The login service checks every email address is ticked (and confirmed, as every untied connection is).

What the login service must do: sign its answer or its assertion (or both) with SHA-256 or stronger, not encrypt the assertion, send the person back to the SAML return address with the HTTP-POST binding, and answer the site's own requests only. A sign-in started at the login service (from its own app list, say) is refused: link to the connection's start address instead. A connection can't be switched on while every certificate has run out.

Test the connection works for SAML too, and says what went wrong in the terms the login service uses: the audience isn't this site's entity ID, the answer went to another address, the signature didn't match the certificate, the answer was encrypted or signed with SHA-1.

## Proving a domain

A connection for email domains can't be switched on until each domain is proved, so nobody can set up a connection for a domain they don't control (a public email domain, say) and sign in as its people.

Prove the domain, in the panel beside the list when the connection is chosen, opens a pop-up over Organisation sign-in headed "Prove you own <domain>" (`kanati-style.md`, "Small pages over their page"). It keeps its address (`/admin/integrations/sso/<connection>/domains/<domain>`, which the Actions item links to), and closing it leaves the connection chosen. It shows a DNS record to add, each part with Copy, what the last check found, Check now and Close:

- Type: TXT
- Name: `_kanati-lms.<domain>`
- Value: `kanati-lms-proof=<24 random characters>`, the connection's own

Whoever looks after the domain's website or email adds it in the domain's DNS settings. Check now looks it up straight away; the site also looks every hour for seven days. A new record can take from a few minutes to a day to show. Leave the record in place: the site checks a proved domain once a day, and if the record is missing on two checks in a row the domain is no longer proved, the connection is switched off (recorded in the audit log) and Actions says so. Proving it again and switching the connection on puts it back.

The site looks records up over DNS-over-HTTPS (Cloudflare's public service), the same on every host.

## Switching a connection on and off

Organisation sign-in lists the connections on the list pattern (`next-gen-look.md`, "The list pages"): each is a row with its name, its login service, what it covers, how many people have signed in this way and whether it is on, off or having its sign-ins refused (in red, with the words), sorted by name, people or state. Choosing one shows what its card used to show, in the panel beside the list. That panel (called its card below) has a switch, People can sign in this way. It goes through Preview the change, with the change history and undo. A connection for email domains can be switched on once its client secret is entered and every domain is proved; the card says what is missing.

The card also shows its email domains and whether each is proved, who it lets in, whether administrators still enter the site's code, whether emailed links are still available, how many people have signed in this way and when last, its client secret's last four characters, its last test, and its start address (see "Linking from a portal").

## Removing a connection

A connection that is off has a Remove button on its card in the list. The preview says what goes with it: the connection and, where it has them, its client secret and domain proofs, all removed at once when it is saved, so no secret is left behind. It is in the change history; undo brings back its settings, but its client secret has to be entered again and its domains proved again. A connection that is on is switched off first, so nobody loses their way in by surprise.

## Test the connection

Test the connection takes the administrator through the login service with their own account and back, and says in plain words what it found: who the login service signed in and who that is here ("The connection works. Northfield staff signed in ada@northfield.example, who signs in here as Ada Lovelace (Learner)"), or what went wrong (the login service refused the site's details; the address isn't in a proved domain; there is no account for it; the answer failed the site's checks). It signs nobody in and changes nothing for anyone else. It works before the connection is switched on, and only for the administrator who started it, within ten minutes.

## Signing in

The person types their email address on the sign-in page as now. If its domain belongs to a connection that is on, they see "<Name> uses its own sign-in. You'll sign in with your <Name> account, then come straight back here." and Continue to <Name>'s sign-in, with Use a different email. An emailed link is offered too ("Email me a sign-in link instead") only if the connection allows it. The answer depends only on the domain, the same for every address in it, so it says nothing about whether an address has an account; asking for an emailed link is otherwise exactly as before (sections B and BK).

After the organisation's login, the person is back on the site, signed in, on the page they were going to or their home page. If their user type asks for the site's authenticator code and the connection doesn't trust the organisation's own check, they enter it next.

Who is signed in:

- An existing person whose email address matches, without regard to case. Their name here is kept.
- For a connection tied to domains, only an address in one of its proved domains.
- A new account only if the connection allows it, as its chosen user type, named as the login service gives.
- Never a deactivated or deleted person.

If something goes wrong the person sees "Sign-in didn't work" with the reason in plain words, and Back to sign-in.

A person in a domain whose connection doesn't allow emailed links can't be signed in by an emailed link at all, whoever sent it (a welcome email, say); the sign-in page tells them to sign in through their organisation instead.

Every sign-in this way is in the person's sign-in history: "Signed in through the organisation's own sign-in".

## Connections not tied to email domains

For a login service whose people use their own addresses, such as a membership body's portal, where members sign in with personal or company addresses that share no domain.

- No domain proof. Instead the sign-in page shows Sign in with <Name> above the email box, one button for each such connection that is on.
- The login service is trusted for any address it gives, including addresses of people who already have accounts here. So switching one on (and, while it is on, changing its issuer, client ID or which addresses it accepts) needs a tick in the preview against: "This login service will be trusted to vouch for any email address, including addresses of people who already have accounts here." The tick counts for 30 minutes, so undo can't switch one on later without a new one; switching it off clears it. Each is recorded in the audit log ("trusted for any address"), and its card and the Integrations page say so.
- Only addresses the login service marks as checked (`email_verified`) are accepted, unless The login service checks every email address is ticked (off by default).
- Who can sign in this way, and the administrators' two-step rule, apply as for any connection; deactivated and deleted people are never signed in.

## Linking from a portal

Each connection has a start address, `https://<site>/sso/<connection>/start`, shown on its card with Copy: "Link to this from your portal: people already signed in there go straight in". Opening it goes straight to the login service; someone already signed in there comes straight back signed in, on their home page. A page on this site to go to instead may be added as `?next=/learning` (only pages on this site; anything else is refused). The site always starts the sign-in itself, so a login service can't send someone in unasked.

## Actions

On the dashboard, for people who can change settings:

- "1 login service refused the site's details": "<Name>: sign-ins this way have failed since <time>. People can't sign in until it is fixed; the client secret may have run out." From the first sign-in or test refused that way until one works. Check opens the tab.
- "1 email domain no longer proved": its record has gone and its connection was switched off. Prove opens its page.

## Keeping a way in

A fault at the login service, such as a client secret that has run out, stops everyone in its domains from signing in until it is fixed. Keep at least one administrator who can still sign in another way: one whose address is outside the connection's domains, or allow emailed links for the domain.

## People's data

A person's data download lists each connection they have signed in through, with their first and last sign-in and how many times. Deleting a person removes that record and their link to the login service. The domain proofs and each connection's state hold nothing about a person.

## Security

Built to OWASP ASVS level 2. The sign-in uses the OpenID Connect authorisation code flow through the sign-in library's own single sign-on add-on, made for each sign-in with that one connection. The table maps each protection to the ASVS 5.0.0 chapter on OAuth and OIDC and to the tests that prove it.

| What | ASVS 5.0.0 | How it is met | Tests |
| --- | --- | --- | --- |
| A response only for the browser that started it | 10.1.2 | The state is one use, ten minutes, kept in the database and tied to the browser by a signed cookie; the nonce's random value is in an HttpOnly cookie for the return address only; the PKCE verifier is kept with the state | CL11, CL12 |
| Cross-site request forgery on the token request | 10.2.1 | PKCE with S256 and the state, both checked | CL5, CL11 |
| Mix-up between login services | 10.2.2 | Each connection has its own return address, and the state carries a fingerprint of the connection it was started for; a return for another connection, or after the connection changed, is refused | CL13, CL15 |
| Only the scopes needed | 10.2.3 (level 3) | `openid email profile` only; no refresh tokens asked for | CL5 |
| ID token replay | 10.5.1 | The ID token's nonce must equal the hash of the browser's cookie value | CL12 |
| The issuer | 10.5.3 | The login service's details must name exactly the issuer entered, and so must the ID token | CL7 |
| The audience | 10.5.4 | The ID token's audience must be the client ID, and an authorised party, if any, the client ID too | CL8 |
| Signature and expiry | (V9 self-contained tokens) | The ID token's signature is checked against the login service's published keys, and its expiry | CL9, CL10 |
| Who the person is | 10.5.2 (partly met) | The login account (`sub`) is bound to one person only; but a person is found by email address, as approved, which is why a tied connection's domains must be proved and an untied one needs the confirmation and checked addresses | CL5, CL13, CL20, CL21 |
| Tokens only where needed | 10.1.1 | The login service's tokens stay on the server, encrypted, and are cleared after sign-in | CL5 |
| Taking over an account | (V8 authorisation) | Only addresses in the connection's proved domains; deactivated and deleted people refused; new accounts only when allowed and never as an administrator | CL6, CL13, CL14, CL16 |
| Absent when switched off | (V13 configuration) | Every address answers 404; the add-on is never built; the library's own single sign-on addresses stay closed | CL1, CL28, CL29 |
| Secrets | (V13 configuration, V11 cryptography) | The client secret encrypted with the site's secret under its own purpose, never shown or logged, recorded as entered | CL3 |
| Back-channel logout | 10.5.5 | Not offered: the site accepts no sign-out messages from login services | Not applicable |

Read on 20 November 2026: OWASP ASVS 5.0.0, chapter V10 (https://github.com/OWASP/ASVS, `5.0/en/0x19-V10-OAuth-and-OIDC.md`).

SAML goes through the same add-on's SAML half, made for each request with that one connection, and the site's own checks before it ("SAML"). ASVS 5.0.0 has no chapter of its own on SAML; each protection below is mapped to the requirement it serves and to the tests that prove it.

| What | ASVS 5.0.0 | How it is met | Tests |
| --- | --- | --- | --- |
| Only answers to the site's own requests, from the browser that asked | (as 10.1.2; V3 forgery) | The request's ID is kept by the add-on for one answer within ten minutes, and in the browser's own HttpOnly, Secure cookie; every InResponseTo must be that ID; answers sent unasked are refused | CL46 |
| A signature from the login service | (V9 self-contained tokens) | The answer or the assertion must be signed with a certificate the administrator entered; a certificate inside the answer counts only if it is one of those | CL41, CL42 |
| Signature wrapping | (V9 self-contained tokens) | One answer with one assertion; the person is read only from the part the signature covers, which must be the element signed | CL43 |
| Issuer, audience, recipient, destination | (as 10.5.3 and 10.5.4) | The connection's entity ID; this site's entity ID; this site's SAML return address | CL44 |
| Times | (V9 self-contained tokens) | Within the answer's times, with two minutes' allowance; an assertion without times refused | CL45 |
| Replay | (as 10.5.1) | An assertion ID is accepted once; a request is answered once | CL46 |
| Strong algorithms, safe XML | (V11 cryptography; V1 safe XML parsing) | SHA-1 and MD5 refused; no document type, entities, comments or processing instructions; encrypted assertions refused, as decryption isn't offered | CL47 |
| Who the person is | 10.5.2 (partly met) | As for OpenID Connect; SAML has no checked-address mark, so an untied connection needs the administrator's tick | CL40, CL48, CL36 |
| Absent when switched off | (V13 configuration) | The metadata and SAML return addresses answer 404; the add-on's own SAML addresses stay closed | CL35, CL52, CL28 |
| The cross-site rule | (V3 forgery) | Only a SAML return address takes a post from another site | CL51 |
| Single logout | 10.5.5 | Not offered | Not applicable |

## Where it lives

`app/integrations/sso/`: the settings section (`config.ts`), domain proof (`domains.server.ts`), the client secrets (`secrets.server.ts`), the sign-in itself (`flow.server.ts`), SAML's own parts (`saml.server.ts`) and signing certificates (`certificate.ts`), what the sign-in page asks (`points.server.ts`), its registry entry (`index.server.ts`) and its pages (`routes/`). Its own tables: `sso_domains`, `sso_connection_state` and `sso_people`.

## Who can and cannot

- With the Integrations package switched on, someone who can change settings can add, test, switch and remove organisation sign-ins; a user type without that permission cannot open the page, and without the hosting's switch every page and sign-in address answers "Page not found". Tests: CL1, CL29, CO2.
- A connection tied to email domains can sign in only people whose address is in one of its proved domains; it cannot take over an account outside them, and stops when a domain's proof has gone. An untied connection can be switched on only with a fresh confirmation. Tests: CL13, CL14, CL20, CL48.
- New people can get an account through a connection only when it allows it, as its chosen user type; that type cannot be an administrator's or one that manages people, and a deactivated or deleted person is never signed in. Tests: CL2, CL6, CL16.
- A person whose connection does not allow emailed links can sign in only through their organisation; an emailed link cannot sign them in, whoever sent it. Tests: CL19.
- **Test the connection** can be used by the administrator who started it and signs nobody in; an answer that is forged, altered, replayed, out of time or for another browser's sign-in cannot sign anyone in. Tests: CL23, CL11, CL42, CL46.
