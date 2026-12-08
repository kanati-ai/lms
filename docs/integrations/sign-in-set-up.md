# Organisation sign-in for IT teams

What an IT team sets up in its login service so people can sign in to a Kanati LMS site with their work login (single sign-on), by OpenID Connect or SAML, and how to test it.

## How it works

The site is the side being signed in to. An administrator adds an organisation sign-in in Settings, Integrations, **Organisation sign-in**, with **Add an organisation sign-in**. The IT team registers the site as an app in the login service and gives the administrator the details the site asks for.

Each organisation sign-in is a connection with a name, such as "Northfield staff". The last part of the site's addresses for it comes from that name as it is first typed, in lower case with hyphens ("northfield-staff"), and never changes once saved. The page shows the addresses to give the login service, each with a **Copy** button, as soon as a name is typed. In the addresses below, `lms.example.com` stands for the site's own address and `<connection>` for that last part.

The guided choices, **Microsoft 365**, **Google Workspace** and **Okta**, use OpenID Connect and show the steps for that service beside the boxes to fill in. **A membership portal** and **Another login service** offer the whole form, with a choice of **OpenID Connect** or **SAML** under **Kind of connection**. The kind is fixed once saved. If the login service offers both, choose OpenID Connect.

## OpenID Connect

Register the site in the login service as a web application that signs in with OpenID Connect, and give it one address, the **Redirect address** (on the whole form, **Sign-in return address**):

```text
https://lms.example.com/sign-in/sso/<connection>/return
```

Then give the administrator:

- the login service's address (the issuer);
- the app's client ID;
- the app's client secret.

The site asks for the scopes `openid email profile` and nothing more. It uses the authorisation code flow with PKCE, and asks for no refresh tokens. It reads the login service's details from `<issuer>/.well-known/openid-configuration`, so the issuer must publish them there. The login service must give the person's email address as the `email` claim, in the ID token or its user details.

For the guided services the issuer is filled in, under **Advanced** as **Issuer address**:

- **Microsoft 365**: `https://login.microsoftonline.com/<directory ID>/v2.0`, from the **Directory (tenant) ID**. In the Microsoft Entra admin centre, open **App registrations**, then **New registration**, choose **Web** and paste the redirect address. Under **Certificates & secrets**, make a new client secret and copy its **Value**. The two IDs are on the app's **Overview** page.
- **Google Workspace**: always `https://accounts.google.com`. In the Google Cloud console, make an OAuth client ID for a **Web application** and add the redirect address as an authorised redirect URI.
- **Okta**: `https://<your Okta domain>`. In the Admin Console, under **Applications**, create an app integration that signs in with **OIDC - OpenID Connect**, as a **Web Application**, with the redirect address as its sign-in redirect URI.

The client secret is kept encrypted and never shown again; the page shows only its last four characters. If the login service starts refusing the site's details, for example because the client secret has run out, nobody can sign in this way until it is fixed, and the dashboard's **Needs you** says so.

## SAML

Choose **Another login service** (or **A membership portal**), then **SAML** under **Kind of connection**. Under **1. Give the login service this site's details**, the page shows three addresses:

| On the page | Address | What it is |
| --- | --- | --- |
| **Entity ID** | `https://lms.example.com/sso/<connection>/metadata` | The name this site goes by at the login service (its audience). |
| **SAML return address (assertion consumer service)** | `https://lms.example.com/sign-in/sso/<connection>/saml` | Where the login service posts its answer, with the HTTP-POST binding. |
| **Metadata address** | The same as the entity ID | Both of the above in one file, for a login service that reads or uploads an app's details. It can be read once the connection is saved; **Download it** saves it as a file. |

The site asks for the email address name ID format (`urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress`).

Then give the site the login service's details, one of three ways under **Its details**:

- **Read them from its metadata address**: the address of the login service's metadata for this app (for Microsoft, the App Federation Metadata Url). The site reads it again each time the change is previewed, so a new certificate is picked up by previewing again.
- **Paste its metadata**: the XML, read once into the fields.
- **Enter them by hand**: **Its entity ID** (for Microsoft, the Microsoft Entra Identifier), **Its sign-in address** (for Microsoft, the Login URL) and **Its signing certificate** (for Microsoft, Certificate (Base64), opened as text).

A connection keeps up to three signing certificates, so a login service can change its certificate without a break.

**Attribute holding the email address (optional)** names the attribute to read. Left empty, the site reads the first of `email`, `Email`, `emailAddress`, `emailaddress`, `mail`, `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress` and `urn:oid:0.9.2342.19200300.100.1.3`, and then the name ID when its format is the email address. A new person's name comes from the display name attribute, or the given name and surname.

What the login service must do:

- Sign its answer or its assertion, or both, with SHA-256 or stronger. SHA-1 and MD5 are refused.
- Leave the assertion unencrypted. Encrypted assertions are refused.
- Accept sign-in requests that are not signed. Metadata that asks for signed requests is refused; switch that off in the login service.
- Offer a sign-in address with the HTTP-Redirect binding, which is how the site sends people to it.
- Answer only the site's own requests, within ten minutes. A sign-in started at the login service, such as from its own app list, is refused: link to the start address instead.
- Keep its clock right. An answer is accepted only within its own times, with two minutes' allowance.

SAML does not say whether the login service checked an email address. A SAML connection tied to email domains accepts addresses in its proved domains only.

## Who it covers

Under **Who it covers**, a connection is either for **People with email addresses in these domains** or **Not tied to email domains**.

A domain must be proved before the connection can be switched on. **Prove the domain**, on the connection's card, shows a DNS record for whoever looks after the domain to add:

- Type: `TXT`
- Name: `_kanati-lms.<domain>`
- Value: `kanati-lms-proof=` followed by 24 letters and digits, the connection's own

**Check now** looks it up straight away, and the site also looks every hour for seven days. Leave the record in place: the site checks a proved domain once a day, and if the record is missing on two checks in a row the domain is no longer proved and the connection is switched off.

A connection not tied to email domains, such as a membership portal's, is trusted for any address the login service gives. Switching it on needs the administrator's confirmation in the preview. With OpenID Connect it accepts only addresses the login service marks as checked (`email_verified`), unless **The login service checks every email address** is ticked; a SAML one can be switched on only with that ticked.

Under **Who can sign in this way**, the default is **Only people who already have an account here**. **Also new people, who get an account as** gives new people an account as the chosen user type, which can never be one that can change settings or manage people.

Under **Checks**:

- **Trust the organisation's own two-step check for administrators** is off by default. Off, people whose user type asks for the site's second sign-in check still enter its code after the organisation's login. Switch it on only if the login service always asks for a second step.
- **People in these domains can still ask for an emailed link** is off by default. Off, they can sign in only through the login service, so leaving the organisation ends their access here too.

Keep at least one administrator who can sign in another way, such as one whose address is outside the connection's domains.

## Testing a connection

Once the connection is saved (with its client secret, for OpenID Connect), **Test the connection**, on its card and under **Test it** on its page, takes the administrator through the login service with their own account and back. It works before the connection is switched on, only for the administrator who started it, within ten minutes. It signs nobody in and changes nothing for anyone else.

The page then says in plain words what it found: who the login service signed in and who that is on the site, or what went wrong, such as the login service refusing the site's details, an address outside the proved domains, no account for the address, or an answer that failed the site's checks. For SAML it names the problem as the login service would: the audience is not this site's entity ID, the answer went to another address, the signature did not match the certificate, or the answer was encrypted or signed with SHA-1.

Once the connection has its client secret (for OpenID Connect) and every domain is proved, the switch **People can sign in this way** on its card turns it on, through **Preview the change**. Test it first.

## Linking from a portal

Each saved connection has a **Start address**:

```text
https://lms.example.com/sso/<connection>/start
```

Opening it goes straight to the login service; someone already signed in there comes straight back, signed in, on their home page. Add `?next=` and a page on this site, such as `?next=/learning`, to go there instead. An address on another site is refused.
