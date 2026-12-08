# Sign-in and sessions

Sign-in is by emailed link; where the hosting has the Integrations package on, an organisation can also let its people sign in with their own work login (see "Single sign-on" below).

## Settings

On the Sign-in and sessions page (Change settings), changed through the configuration model, with the changes listed before they are saved, the change history and undo:

- How long people stay signed in: learners (30 days by default, from 1 to 30) and staff (12 hours by default, from 1 to 12). Staff means anyone whose user type has administration rights; group managers count as staff.
- Signing out after a period without activity: learners (never, by default, or 15 minutes to 7 days) and staff (30 minutes by default, from 5 to 30). Someone signed out this way is told so on the sign-in page.
- How long a sign-in link works: 10 minutes by default, or 5. It works once.
- These are the longest times ASVS 4.0.3 level 2 allows (V2.7.2 for links, V3.3.2 for sessions): links 10 minutes; staff 12 hours, or 30 minutes idle. Learners' 30 days is a choice with its reason recorded in `docs/security/level2/a.md`: they see and change only their own learning, and an administrator can also sign learners out after a time without activity. A value saved before these limits is brought within them when the settings are read, so nothing else in the section is lost.
- Who can get a sign-in link: only people with an account (the default), or also people who sign themselves up with an email address on one of the listed domains. The part after the @ must be one of them exactly: a listed example.org does not cover staff.example.org. They become learners, optionally in a chosen group, are asked their name when they first sign in, and accept the terms like everyone else. Self sign-ups never completed within 7 days are removed. Everyone else gets the same "check your email" page and no email, so the page never reveals who has an account.
- Multi-factor authentication (MFA): every user type with administration rights, including group managers and the organisation's own types given any right, always has it (ASVS 4.0.3 V4.3.1); their switches show on and can't be turned off. Any other user type can be switched on or off (see below).
- How long sign-ins and learning time are kept: 2 years by default, from 90 days to 10 years.
- Signed in now: how many people on how many devices, and Sign everyone out (except you), recorded in the audit log.

### The page

The page is the first built as a settings form of the next-gen look (`next-gen-look.md`, "A settings form"; tests in section CX of the test plan), and the model for the other Settings pages. It sits beside Settings' own list of pages. Its groups, each setting's row and its control:

| Group | Setting | Control |
| --- | --- | --- |
| Staying signed in | Learners stay signed in for | A list: 1 day to 30 days |
| | Staff stay signed in for | A list: 1 hour to 12 hours |
| | Sign learners out after no activity | A list: Never, or 15 minutes to 7 days |
| | Sign staff out after no activity | A list: 5 to 30 minutes |
| Sign-in links | A sign-in link works for | A stepper in minutes, 5 or 10; any whole number between can be typed |
| Multi-factor authentication (MFA) | One row for each user type | A switch; on and fixed for user types with administration rights |
| Who can get a sign-in link | People can sign themselves up | A switch. On, it shows the two rows below |
| | Email domains for self sign-up | A text field |
| | They become learners in this group | A list of the groups, or None |
| Records | Keep sign-ins and learning time for | A list: 3 months to 10 years |
| Signed in now | The number of people and devices | A button, Sign everyone out (except you), which asks first in the site's own pop-up (Cancel, or the red Sign everyone out) and is not part of the form |

A list always offers the value that is saved, even when it is not one of the usual choices. The Multi-factor authentication group opens with one line about what it does, with what happens when a user type is switched on behind "When you switch a user type on". Only user types without administration rights are kept as chosen; the others always have it.

In the list of changes each setting reads in words: "Learners stay signed in for: 30 days becomes 14 days", "People can sign themselves up: Off becomes On", "Multi-factor authentication (MFA) for Learner: Off becomes On". Switching self sign-up on with no domain is refused when saved, and the Email domains row and the Changes panel say why.

## Devices

- A person's page (Activity) lists the devices they are signed in on, with when they signed in and were last active, and Sign out for each or everywhere (administrators; recorded in the audit log).
- Each person's Account settings lists where they are signed in, marks this device, and lets them sign out any other device or all of them. It also holds Show help hints (`context-help.md`, section 4).
- A Claude connection counts as somewhere the person is signed in. Signing a person out everywhere, or a person signing out of all their other devices, ends every Claude connection they have; Sign everyone out ends everyone's except the administrator's own. Each ended connection is recorded in the audit log ("Ended a Claude connection"). See `admin-assistant.md` for the other times a connection ends.
- Once an hour the site clears away sessions that can no longer be used: past the sign-in library's own expiry, older than the longer of the two "stay signed in" limits, or (when both idle limits are set) idle longer than the longer of them. Expired sign-in links and codes go at the same time. A session within its limits when it is next used is never removed, and Claude connections are kept.
- When a session is made its end is set to the person's limit (12 hours for staff, the learners' days otherwise), so the sign-in library itself refuses it after that. The idle limit and any shorter setting are checked on every request, including requests to the sign-in library's own addresses (`/api/auth/...`), which end a session past them before the library sees it (ASVS 4.0.3 V3.3.1).
- Signing out other devices from Account settings asks the person to confirm it is them first (see "Confirm it's you" below; ASVS 4.0.3 V3.3.4).
- On an https site every sign-in cookie carries the `__Host-` prefix: sent only over https, only to this exact site and all of it, never set for a wider domain (ASVS 4.0.3 V3.4.4).

## New devices and security notices

Each browser a person signs in on gets a cookie of its own holding a random token, kept on the site only as a hash with the browser's make and when it was first and last used. A sign-in from a browser the person has not used before sends them a security notice naming the device, except the very first sign-in to their account (ASVS 4.0.3 V2.2.3). The person is also told, with fixed wording that can't be switched off (`app/config/notifications.ts`), when their authenticator app is set up or reset, a backup code is used, a code already used is tried again, and a passkey is added or removed (V2.5.5, V2.8.5).

## Passkeys and security keys

ASVS 4.0.3 V2.3.2. Anyone can add up to 10 passkeys or security keys in Account settings, with a name for each, and remove them. The site checks the key's answer itself (`app/server/webauthn.ts`, W3C Web Authentication level 2) with Web Crypto: the one-time challenge (5 minutes, used once), the site's own address and name, that someone was there and the key checked it was them (a PIN, fingerprint or face), the signature, and a counter that shows up a copied key. Only the public key is kept. Keys of the common kinds (ES256, Ed25519, RS256) are accepted; which make of key it is is not asked.

- On the sign-in page, Sign in with a passkey signs in without an emailed link. The key is two factors on its own, so it also passes multi-factor authentication.
- On the MFA page, Use a passkey instead passes the check in place of a code.

## Confirm it's you

ASVS 4.0.3 V3.3.4 and V4.3.3. The riskiest actions ask for fresh proof of who is doing them, from the last 10 minutes: signing out other devices and adding or removing a passkey (Account settings); and in administration, giving or changing someone's user type, changing what user types may do, resetting someone's MFA, deleting a person, signing everyone out and saving Sign-in and sessions. Without it, the action goes to the Confirm it's you page, which asks for the strongest way the person has: a passkey, or a code from their app; someone with neither is emailed a link that works once, for 10 minutes, only in the browser that asked for it. Passing MFA at sign-in counts as proof, and for someone with neither an app nor a passkey so does the emailed sign-in link. They then go back to the page and do it again.

## Multi-factor authentication (MFA)

Called "multi-factor authentication (MFA)" on every screen, as on the roadmap; the code and decision 34 call it the second sign-in check.

After the emailed link, people of user types with administration rights, and of the other user types chosen, also enter a 6-digit code from an authenticator app on their phone (any app that supports standard time-based codes), or use a passkey.

- Switching a user type off stops its people being asked for a code; their app stays set up. Switching it on again asks them for a code from the same app, with no new set-up.
- The backup codes stay on screen, with Copy the codes and Download as a text file, until the person presses "I've kept them, continue". The app is set up from the right code, so a person who leaves the backup codes without continuing (closing Claude's sign-in window part-way through connecting, say) is asked for the app's code next time, and the codes they kept work.
- Someone who switches it on for their own user type sets it up straight away: saving takes them to the set-up page, which says the settings were saved, and they carry on once it is done.
- First sign-in after it is switched on for them: the check page shows a QR code and the key in text. A right code from the app confirms it, and ten backup codes are shown once. Each backup code works once, instead of a code from the app.
- Later sign-ins: the check page asks for the code from the app, or a backup code.
- Until the check is passed, the sign-in reaches nothing else: every page and form sends them to the check page, and signing out still works. The page they were going to opens afterwards.
- A code is accepted once only, with one 30-second step of leeway either side for a phone's clock. A code that was right but already used is refused, recorded in the audit log and the person sent a notice (ASVS 4.0.3 V2.8.5). Five wrong codes in one sign-in end it, recorded in the audit log; a new emailed link is needed.
- Each code is taken in one database step, so the same code, backup code or set-up sent twice at once passes only one sign-in (ASVS 4.0.3 V11.1.6).
- The app's key is kept encrypted with the site's secret. Backup codes are 16 characters (about 79 bits), each kept with its own random salt as a PBKDF2-SHA-256 hash of 100,000 rounds (ASVS 4.0.3 V2.6.2, V2.6.3). Codes kept the older way are replaced at the person's next sign-in, and the new ones shown once.
- Lost phone: an administrator who can manage people presses Reset MFA on the person's page (Activity, Signed in now) and confirms it in the site's own pop-up, recorded in the audit log, and the person sets up again at their next sign-in. For a site's only administrator, someone with access to the server runs `npm run check:reset -- name@example.org`.
- The visitor demo never asks for it.

## Single sign-on

Only while the hosting has the Integrations package on (`KANATI_INTEGRATIONS=on`), `single-sign-on.md`, tests in section CL.

- An organisation's own login service (Microsoft Entra ID, Google Workspace, Okta and others, by OpenID Connect or SAML) can sign in its people. On the sign-in page, an address in a domain whose connection is on is offered "<Name> uses its own sign-in" and Continue, instead of an emailed link; the answer is the same for every address in the domain, so the page still reveals nothing about who has an account. A connection not tied to email domains, such as a membership portal, adds a Sign in with button above the email box.
- People in a connection's domains get an emailed link only if the connection allows it. Otherwise no link is sent, and a link sent any other way can't sign them in, so leaving the organisation ends their access here too.
- Multi-factor authentication still applies: people whose user type asks for the site's authenticator code enter it after the organisation's login, unless the connection is set to trust the organisation's own two-step check.
- Deactivated and deleted people are never signed in this way, and new accounts are made only when the connection allows it, never as an administrator.
- Each sign-in this way is in the person's sign-in history, with its device, as "Signed in through the organisation's own sign-in". The session limits above apply to it as to any other.

## Who can and cannot

- Someone who can change settings can change Sign-in and sessions and sign everyone out; a member of staff without that permission cannot open the page. Tests: AD7.
- Anyone with an account can ask for a sign-in link, which works once and only until it expires; an unknown address gets no email, a used or expired link cannot sign anyone in, and links cannot be asked for straight from the sign-in API. Tests: B2, B4, B6, B9.
- Where self sign-up is on, people with an address on a listed domain can get an account; anyone else cannot. Tests: AD5.
- A person can sign out their own other devices; they cannot sign out someone else's, and someone who manages people cannot sign out a person whose user type holds rights they lack. Tests: AD7, BE5.
- People of the user types chosen for multi-factor authentication can reach the site only after entering their code; until then no page or form can be used and the check cannot be got round, and someone who can manage people can reset a person's set-up from their page. Tests: BV4.
