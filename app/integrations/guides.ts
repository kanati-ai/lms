import { type Guide, type GuideInput, guideSchema } from "~/config/guides";

/**
 * The Integrations package's guides for administrators (decision 42). They are kept apart from the core guides
 * (app/guides) so that nothing of the package shows while it is switched off: the site lists them, opens them and
 * offers them in Help only while the hosting's switch is on (app/server/guides.server.ts), the getting-started
 * courses never include them, the documentation map files them in the package's features, and the public help site
 * holds them only when it is built with --include-integrations. They have no pictures yet, since every site serves
 * the guide pictures.
 */
const input: GuideInput[] = [
  {
    id: "ADM-INT-HT-01",
    title: "Connect Stripe and switch selling on",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "Let learners buy courses, paid straight into your organisation's own Stripe account. Selling stays off until Stripe is connected.",
    paragraphs: [
      "You need someone who can make keys and webhooks in your Stripe account. Learners pay on Stripe's own payment page, so the site never sees a card number.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Sell courses** on the **Integrations** page. Open **How to connect a Stripe account, or change to another** and follow the steps: in your Stripe account, make a restricted key for this site with only the permissions listed, then add a webhook sending to the address shown (**Copy the webhook address** copies it) with the seven events listed.",
        do: [{ go: "/admin/integrations/payments" }],
        see: { role: "heading", name: "Your Stripe account" },
      },
      {
        say: "Paste the restricted key into **Stripe key for this site** (it starts rk_test_ or rk_live_) and the webhook's signing secret into **Signing secret for Stripe's messages** (it starts whsec_). A full secret key is refused. Switch on **Learners can buy courses, paid through Stripe**, then select **Review and save**.",
        do: [
          { fill: { label: "Stripe key for this site", value: "rk_test_MadeUpForTheSampleOnly0000" } }, // gitleaks:allow
          {
            fill: {
              label: "Signing secret for Stripe's messages",
              value: "whsec_madeupforthesampleonly0000",
            },
          }, // gitleaks:allow
          { check: { label: "Learners can buy courses, paid through Stripe" } },
          { click: { role: "button", name: "Review and save" } },
        ],
        see: { text: "Nothing changes for anyone until you save" },
        shot: "The Stripe key, signing secret and selling switch, with the changes to check before they are saved",
      },
      {
        say: "Check the three changes listed under **Changes**, including whether the key is in test mode or live, and select **Save 3 changes**. The key and secret are kept encrypted and shown from then on only by their last four characters. Selling is listed in Change history with **Undo**; entering the key and secret is recorded in the audit log, not Change history, and can't be undone.",
        do: [{ click: { role: "button", name: "Save 3 changes" } }],
        see: { text: "The Stripe key is saved." },
        shot: "The Stripe account connected, its key shown only by its last four characters",
      },
      {
        say: "Select **Check the Stripe connection** to see the Stripe account's name and country, whether the key is in test mode or live, and whether Stripe Tax is set up. Then put a price on each course you want to sell.",
        see: { role: "button", name: "Check the Stripe connection" },
      },
    ],
  },
  {
    id: "ADM-INT-HT-02",
    title: "Put a price on a course",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "A course is free unless it has a price. Set it in the course builder, with the course's other settings.",
    paragraphs: [
      "A course can be sold only if learners may enrol themselves on it: switch on **Enrolling themselves** under **Who gets it** and publish. Buying is then the only way a learner enrols themselves. Administrators and group managers still enrol people without a payment.",
      "**Public course page** lets people who aren't signed in see the course home and buy it. It is only for courses everyone can see. While selling is off on **Sell courses**, a price is kept but nobody can buy.",
    ],
    as: "admin",
    steps: [
      {
        say: "Open the course from **Courses**. On its **Design** screen, the **Settings** panel has **Price**: switch on **Learners buy it**, then enter the **Price** and choose the **Currency**. A price can't be below Stripe's smallest amount, such as 30p.",
        within: { role: "region", name: "Price" },
        do: [
          { go: "/admin/courses/{course:Manual Handling at Work}?stage=design" },
          { check: { label: "Learners buy it" } },
          { fill: { label: "Price", value: "45" } },
        ],
        see: { role: "button", name: "Save the price" },
      },
      {
        say: "Select **Save the price**. On a course already published you are asked first: select **Change the price**. It applies to new buyers straight away and needs no review or new version, and it is listed in Change history with **Undo**. The course's **Buy link**, and a button to paste into your own website, each with a copy button, are then on its **Publish** stage. People who have paid keep their place.",
        within: { role: "region", name: "Price" },
        do: [
          { click: { role: "button", name: "Save the price" } },
          { click: { role: "button", name: "Change the price" } },
        ],
        see: { text: "Price saved" },
        shot: "The course's price saved, in the Settings panel of its Design screen",
      },
    ],
  },
  {
    id: "ADM-INT-RF-01",
    title: "The Sell courses page",
    reader: "admin",
    area: "settings",
    kind: "reference",
    summary:
      "Every setting on Sell courses, under Settings, Integrations. Each change is listed in words under **Changes** before it is saved, and saved changes are listed in Change history with undo, apart from the key and secret.",
    paragraphs: [
      "**Selling courses**: **Learners can buy courses, paid through Stripe** is off at first and can be switched on only once Stripe is connected. While a test key is connected, the page says **Test mode: no real money is taken**.",
      "**Your Stripe account** shows the mode, the last four characters of the **Saved Stripe key** and **Saved signing secret** with the day each was entered, and the date and time of the **Last message from Stripe**. **Check the Stripe connection** asks Stripe which account the key belongs to. **Disconnect Stripe** switches selling off and removes the key and signing secret from the site.",
      "**Go live: take real payments** appears while a test key is connected, and **Go live with Sell courses** on the **Integrations** page leads straight to it. It lists the steps to take real payments (a live restricted key and the live webhook's signing secret from Stripe) and holds the two boxes to paste them into.",
      "**How to connect a Stripe account, or change to another** lists the permissions the restricted key needs (Checkout Sessions: Write, Charges: Read, Disputes: Read, and Tax Settings: Read only if you use Stripe Tax), the webhook address to give Stripe and the seven events to choose. Leave a box empty to keep the key or secret you have. The list of changes says whether a new key is a test key or a live one.",
      "**Prices**: the **Currency** used for every price unless a course chooses another (pounds sterling, euros or US dollars); **VAT**, which is your organisation's decision (prices include VAT, prices are plus VAT, which needs Stripe Tax, or no VAT); and **Let Stripe work out the tax for each buyer (Stripe Tax)**, for which Stripe charges a fee on each payment and which must be set up in Stripe first.",
      "**Before buyers pay**: **Ask buyers to agree that access starts straight away**, on at first, puts a tick box above Buy, and Buy stays unavailable until it is ticked. **Text shown above Buy (optional)** holds up to 500 characters, such as your refund terms. Check what your terms and the law where you sell require, and say in your privacy notice, on **Terms and privacy**, that payments are made through Stripe.",
    ],
  },
  {
    id: "ADM-INT-EX-01",
    title: "Purchases and refunds",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "Purchases, under Reports, lists every course bought on the site. Refunds are made in Stripe, and the list follows what Stripe tells the site.",
    paragraphs: [
      "Each row shows when it was bought, the person, the course, the amount, its state and **View in Stripe**. The filters choose a person, a course, a state and dates, and the line at the top gives the number of purchases and the totals paid and refunded for the filter. **Download as a spreadsheet** downloads the filtered list, and each download is recorded in the audit log. Only people with the **See purchases** permission see the page.",
      "A purchase can be **Started, not paid yet**, **Waiting for the payment** (a way to pay that takes time to clear), **Paid**, **Part refunded**, **Refunded**, **Disputed**, **Dispute lost**, **Not completed** or **Payment failed**. The site enrols someone only once Stripe itself confirms the payment.",
      "A full refund in Stripe ends the buyer's access to the course, and they are emailed to say so; their record is kept, so it comes back if they buy again. A part refund keeps their access. A dispute is shown in Actions on the dashboard, and access goes on while it is open; a dispute you lose ends access as a full refund does.",
      "Purchase records are kept for 6 years unless you change it under **Data retention**. Deleting a person removes their name and email address from their purchases and keeps the amounts and dates.",
    ],
  },
  {
    id: "ADM-INT-HT-03",
    title: "Let another system enrol people",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "Make a connection so another system, such as your online shop or HR system, can enrol people on courses and, if you allow it, read their results, with a key of its own.",
    paragraphs: [
      "People who have no account get one, and each new enrolment emails the person a sign-in link. Every change to a connection is recorded in the audit log.",
      "**Replace the key** gives a connection a new key and the old one stops working straight away, so the other system needs the new one. **Revoke** stops a connection's key for good; people it enrolled stay enrolled. **Change** and the connection's name lets you change its name, what it may do, its courses and its expiry. **Recent calls** lists its latest requests and what happened.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Let other systems in** on the **Integrations** page. Under **Make a connection**, enter a **Name**, such as the system it's for.",
        within: { role: "region", name: "Make a connection" },
        do: [
          { go: "/admin/integrations/connections" },
          { fill: { label: "Name", value: "Northfield shop" } },
        ],
        see: { role: "button", name: "Make the connection" },
      },
      {
        say: "Choose what it may do: **Enrol people on courses** is ticked to start with, and **Read results** lets it read progress, exam results, completions, certificates and CPD hours on its courses. Choose **Every published course** or **Only the courses I choose**, and a **Key expires** date if you want one. Then select **Make the connection**.",
        within: { role: "region", name: "Make a connection" },
        do: [{ click: { role: "button", name: "Make the connection" } }],
        see: { text: "Copy the key now" },
      },
      {
        say: "Copy the key with **Copy the key** and give it, with the **API address** shown, to whoever runs the other system. It is shown only this once: the site keeps only enough to recognise it.",
        see: { role: "button", name: "Copy the key" },
        shot: "The new connection's key, shown this once with Copy the key",
      },
    ],
  },
  {
    id: "ADM-INT-HT-04",
    title: "Add an organisation sign-in",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "Let people sign in with the login they already use at work, such as Microsoft 365, Google Workspace or Okta, instead of an emailed link.",
    paragraphs: [
      "The steps show Microsoft 365. For **Google Workspace**, the page asks for **Client ID** and **Client secret** from an OAuth client ID for a web application made in the Google Cloud console; the issuer is the same for every Google Workspace organisation. For **Okta**, it asks for your **Okta domain**, such as your-company.okta.com, with the **Client ID** and **Client secret** of an app integration that signs in with OIDC - OpenID Connect. Each page lists what to do in that service, with the redirect address to give it.",
      "**A membership portal** and **Another login service** get the whole form instead, where you choose OpenID Connect or SAML. A membership portal starts as not tied to email domains, and people then press **Sign in with** and its name on the sign-in page.",
      "Keep at least one administrator who can still sign in another way, such as with an address outside the connection's domains, in case the login service stops working.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Organisation sign-in** on the **Integrations** page, then **Add an organisation sign-in**. Under **Which login do your people use?**, choose **Microsoft 365**, **Google Workspace**, **Okta**, **A membership portal** or **Another login service**.",
        do: [{ go: "/admin/integrations/sso/new" }],
        see: { role: "heading", name: "Which login do your people use?" },
        shot: "The logins to choose from when adding an organisation sign-in",
      },
      {
        say: "For **Microsoft 365**, **In Microsoft** lists what to do in the Microsoft Entra admin centre. Enter **What people see**, the name shown on the sign-in page; the **Redirect address** to give Microsoft then appears, with **Copy**.",
        do: [
          { click: { role: "link", name: "Microsoft 365" } },
          { fill: { label: "What people see", value: "Northfield staff" } },
        ],
        see: { role: "button", name: "Copy the redirect address" },
      },
      {
        say: "From the app's **Overview** page in Microsoft, copy the **Directory (tenant) ID** and **Application (client) ID**, and the **Client secret value** you made, into their boxes. Then select **Next: who it covers**.",
        do: [
          { fill: { label: "Directory (tenant) ID", value: "11111111-2222-3333-4444-555555555555" } },
          { fill: { label: "Application (client) ID", value: "66666666-7777-8888-9999-000000000000" } },
          { fill: { label: "Client secret value", value: "made-up-secret-for-the-sample" } }, // gitleaks:allow
          { click: { role: "button", name: "Next: who it covers" } },
        ],
        see: { role: "radio", name: "People with email addresses in these domains" },
      },
      {
        say: "Under **Who it covers**, keep **People with email addresses in these domains** and enter the **Email domains**, the part after the @, separated by commas. Choose **Who can sign in this way** and the **Checks**, then select **Preview the change**.",
        do: [
          { fill: { label: "Email domains", value: "northfield.example" } },
          { click: { role: "button", name: "Preview the change" } },
        ],
        see: { text: "Check this change before saving it:" },
      },
      {
        say: "Check the change and select **Save**. The connection is saved switched off, and **Organisation sign-in** opens with it chosen. In the panel beside the list, prove each email domain, select **Test the connection** to sign in once with your own work account, then switch it on with **People can sign in this way**.",
        do: [{ click: { role: "button", name: "Save" } }],
        see: { text: "To finish, use the panel beside the list" },
        shot: "The new organisation sign-in in the list, saved switched off, with its panel beside it",
      },
    ],
  },
  {
    id: "ADM-INT-HT-05",
    title: "Prove an email domain",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "A connection tied to email domains can be switched on only once each domain is proved, so nobody can set up a connection for a domain they don't control.",
    as: "admin",
    steps: [
      {
        say: "On **Organisation sign-in**, choose the connection in the list. In the panel beside the list, beside a domain marked **Not proved yet**, select **Prove the domain**.",
        do: [
          { go: "/admin/integrations/sso" },
          { click: { role: "link", name: "Northfield staff" } },
          { click: { role: "link", name: "Prove the domain northfield.example" } },
        ],
        see: { role: "heading", name: "Add this TXT record to the domain" },
        shot: "The TXT record to add to the domain, with its name and value to copy",
      },
      {
        say: "Give the record's **Name** and **Value**, each with **Copy**, to whoever looks after the domain's DNS settings, to add as a TXT record. Once it is added, select **Check now**. A new record can take from a few minutes to a day to show; the site also checks every hour for 7 days.",
        do: [{ click: { role: "button", name: "Check now" } }],
        see: { text: "Checked just now" },
      },
      {
        say: "When the domain shows **Domain proved**, select **Close** and switch the connection on with **People can sign in this way** in the panel beside the list. Leave the record in place: the site checks it once a day, and if it is missing on two checks in a row the domain is no longer proved and the connection is switched off.",
        do: [{ click: { role: "button", name: "Close" } }],
        see: { text: "People can sign in this way" },
      },
    ],
  },
  {
    id: "ADM-INT-EX-02",
    title: "How organisation sign-in works",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "Each connection links one login service to the email domains it covers, or, for a login service such as a membership portal, to anyone it vouches for. Emailed links still work for everyone else.",
    paragraphs: [
      "When someone types an email address on the sign-in page and its domain belongs to a connection that is on, the page says the organisation uses its own sign-in and offers **Continue to** its sign-in. An emailed link is offered too only if the connection allows it. After the organisation's login, the person comes straight back, signed in.",
      "A connection signs in an existing person whose email address matches, and keeps their name here. It makes a new account only if **Who can sign in this way** allows it, as the user type chosen there, which can never be an administrator. Deactivated people are never signed in this way.",
      "A connection not tied to email domains adds **Sign in with** and its name to the sign-in page. Its login service is trusted for any address it gives, including addresses of people who already have accounts here, so switching it on asks you to confirm that in the preview.",
      "Each connection's card on **Organisation sign-in** shows its domains and whether each is proved, who it lets in, whether administrators still enter this site's authenticator code, whether emailed links are still available, how many people have signed in this way, its last test and its **Start address**. Link to the start address from your portal: people already signed in there go straight in.",
      "Switching a connection on or off, and **Remove** on the card of a connection that is off, go through **Preview the change** and are listed in Change history with undo. Removing a connection removes its client secret and domain proofs with it.",
    ],
  },
  {
    id: "ADM-INT-RF-02",
    title: "An organisation sign-in's settings",
    reader: "admin",
    area: "settings",
    kind: "reference",
    summary:
      "What each part of Change an organisation sign-in does. Changes go through Preview the change and are listed in Change history with undo.",
    paragraphs: [
      "**Kind of connection** is OpenID Connect or SAML, fixed once saved because the login service has been given that kind's addresses.",
      "**1. Give the login service this site's details** shows the **Sign-in return address** to give the login service (for SAML, the **Entity ID**, the **SAML return address (assertion consumer service)** and the **Metadata address**), and the **Start address** to link to from a portal. The last part of each comes from the name first saved and never changes.",
      "**2. Enter the login service's details**: the **Name** people see on the sign-in page, the **Login service**, its address (issuer), the **Client ID** and the **Client secret**, which is kept encrypted, never shown again and kept as it is if you leave the box empty. A SAML connection reads its details from a metadata address or pasted metadata, or takes them by hand, and has no client secret.",
      "**Who it covers**: people with email addresses in the listed domains, each of which must be proved, or not tied to email domains. **Who can sign in this way**: only people who already have an account here, or also new people, who get an account as the user type chosen.",
      "**Checks**: **Trust the organisation's own two-step check for administrators** is off at first, so administrators still enter this site's authenticator code after signing in; switch it on only if the login service always asks for a second step. **People in these domains can still ask for an emailed link** is off at first, so leaving the organisation ends their access here too.",
      "**Test it**: **Test the connection** signs you in through the connection once, with your own work account, and says what it found. Nothing changes for anyone else.",
    ],
  },
  {
    id: "ADM-INT-HT-06",
    title: "Tell another system when something happens",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "Send a short, signed message to another of your systems, such as your HR system or customer records system (CRM), each time something happens here, such as a course completed.",
    paragraphs: [
      "Each message names the person, by their id and email address, and the course, and nothing else about them. If the other system doesn't answer, the message is tried again over about 31 hours.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Tell other systems** on the **Integrations** page, then **Add a system to tell**.",
        do: [{ go: "/admin/integrations/webhooks/new" }],
        see: { role: "dialog", name: "Add a system to tell" },
      },
      {
        say: "Under **Where it goes**, enter a **Name** and the **Receiving address** the other system gives you, starting https:// and on the public internet. Under **Events it gets**, tick the events to send: **Someone completes a course** is ticked to start with. Select **Preview the change**.",
        do: [
          { fill: { label: "Name", value: "HR system" } },
          { fill: { label: "Receiving address", value: "https://hooks.example.test/kanati" } },
          { click: { role: "button", name: "Preview the change" } },
        ],
        see: { text: "Check this change before saving it:" },
      },
      {
        say: "Check the change and select **Save**. It is saved switched off, and the site makes its signing secret and shows it once: copy it and give it to the other system, which uses it to check each message came from this site.",
        do: [{ click: { role: "button", name: "Save" } }],
        see: { text: "Copy its signing secret now" },
        shot: "The signing secret for the new system to tell, shown once",
      },
      {
        say: "Select **Go on to** the system's name **in Tell other systems**. It is chosen there, and the panel beside the list has **Send a test event**: the page says whether the other system received it.",
        do: [
          { click: { role: "link", name: "Go on to HR system in Tell other systems" } },
          { click: { role: "button", name: "Send a test event to HR system" } },
        ],
        see: { role: "switch", name: "Send these events" },
        shot: "The system to tell chosen in the list, with Send a test event in the panel beside it",
      },
      {
        say: "Once the test is delivered, switch it on with **Send these events** in the panel, and check the change shown there before saving it. Every send is listed in its **Delivery log**, under **Change and delivery log**.",
        see: { text: "Change and delivery log" },
      },
    ],
  },
  {
    id: "ADM-INT-EX-03",
    title: "How Tell other systems works",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "Tell other systems lists the systems this site sends messages to, each on its own card with its address, its events and how its sends are going.",
    paragraphs: [
      "The events are: someone is enrolled on a course, completes a course, passes a course's final exam or fails an attempt at it; a certificate is issued or is about to expire; someone pays for a course or a payment is refunded, when the site sells courses; and a person's account is made or deleted. A message about a deleted person carries only their id.",
      "A message that isn't received is tried again over about 31 hours. While sends are failing, the card says so; after 3 days of failures with no success the webhook switches itself off, and its card says why. Fix the receiver, send a test event, then switch it back on.",
      "Each card shows the **Last send** and how many messages are **Waiting**, with **Send these events** to switch it on or off, **Change and delivery log**, **Send a test event** and, while it is off, **Remove**. Switching on and off and removing go through **Preview the change** and are listed in Change history with undo. A webhook can be switched on only once it has a signing secret.",
    ],
  },
  {
    id: "ADM-INT-RF-03",
    title: "A system to tell: its settings and delivery log",
    reader: "admin",
    area: "settings",
    kind: "reference",
    summary:
      "What each part of Change a system to tell does: where messages go, which events, the signing secret and the log of sends.",
    paragraphs: [
      "**Where it goes**: a **Name**, shown to you, and the **Receiving address**, starting https:// and on the public internet. The site doesn't follow redirects, so give the final address. **Events it gets**: tick each event the other system should hear about. Changes go through **Preview the change** and are listed in Change history with undo.",
      "**Signing secret** shows the end of the current secret and when it was made. The other system uses it to check each message came from this site. **Replace the secret** makes a new one, shown once; for the next 24 hours every message is signed with both the old and the new secret, so the other system can change over without refusing any. **Send a test event** sends a test message now.",
      "**Delivery log** lists each send in the last 30 days, newest first, with its time, event, result and the other system's response code. **Send again** sends one of those messages again, with the same id, so the other system can tell it is a repeat. Test events can't be sent again.",
    ],
  },
  {
    id: "ADM-INT-EX-04",
    title: "How Hosting costs works",
    reader: "admin",
    area: "settings",
    kind: "explainer",
    summary:
      "See on the dashboard which plans the site runs on, how much of what they include is used this month, and what it is costing, read from your own Cloudflare and PlanetScale accounts.",
    paragraphs: [
      "On **Hosting costs** in **Integrations**, enter your Cloudflare **Account ID** and a **Read-only API token** with Account Analytics: Read and Billing: Read, and your PlanetScale **Organisation**, **Database**, **Branch**, **Service token ID** and a **Service token** with read_invoices for the organisation and read_branch for the database. The how-to **Make the keys for Hosting costs** (**How to make the keys** on the page) shows where to make each one. **Check keys** tries them and says in words what each one lacks. A token that passes is kept, encrypted, for 30 minutes, so **Save** keeps it without your pasting it again; **Save** checks the keys again, keeps them encrypted and reads both accounts straight away. Tokens are never shown again: the page shows only their last four characters.",
      "The site reads the accounts once a day, after 06:00, and keeps each day's figures. The dashboard's **Hosting this month** panel has a side for each provider: its plan, a bar for each amount the plan includes, the cost so far, and **Open Cloudflare** or **Open PlanetScale**, which opens that provider's own dashboard in a new tab. Select the panel anywhere else to see the detail on the right: a dial for each included amount, the cost split into the plan's price and extra use, the month's forecast, and past months, for **Month**, **3 months** or **Year**.",
      "Every amount says where it came from: **Invoiced** is on a bill the provider has issued; **Cloudflare's figure** or **PlanetScale's figure** is counted by the provider but not yet billed; **Our estimate** is worked out by this site from the provider's published prices, and the bill may differ. Amounts are in US dollars, as both providers bill.",
      "PlanetScale's invoices are its bill for the whole organisation, all its databases, not only this site's. So PlanetScale's figure for the site is always **Our estimate for this database** (or this database's lines on the bill), and the organisation's bill is shown apart, marked **Apart, not added in**, and never added to the site's total.",
      "The panel shows to people who see the dashboard's figures; only people who can change settings open Hosting costs, from the detail's **Hosting costs settings** link. **Remove the keys** stops a provider being read.",
    ],
  },
  {
    id: "ADM-INT-HT-07",
    title: "Make the keys for Hosting costs",
    reader: "admin",
    area: "settings",
    kind: "howto",
    summary:
      "Make a read-only token in Cloudflare and a service token in PlanetScale, then enter them on **Hosting costs**, so the dashboard shows the site's hosting plans, use and cost.",
    paragraphs: [
      "**In Cloudflare.** Open dash.cloudflare.com and sign in. Your **Account ID** is the 32 letters and numbers in the address, after dash.cloudflare.com/. Open **My Profile**, then **API tokens**, and press **Create token**. Give it a name, such as LMS hosting costs (read only). Under **Policies** choose **Start from scratch**, then **Start with an Account policy**. Leave **Include**, and choose your account instead of **All accounts**.",
      "In the permission search, type Account Analytics and tick **Read**; then search for Billing and tick **Read** beside Billing. Leave **Token expiration** as it is, or choose one. Press **Continue to summary**, check it lists Account Analytics: Read and Billing: Read for your account, and press **Create Token**. Copy the token: Cloudflare shows it only once.",
      "**In PlanetScale.** Open app.planetscale.com, then your organisation's **Settings**, then **Service tokens**, and press **New service token**. Give it a name and press **Create service token**. Copy the token: it is shown only once. Then close that box.",
      "Open the token from the list: its page shows its **ID**. Under **Organization access** press **Add organization permissions**, tick **read_invoices** and press **Save permissions**. Under **Database access** press **Add a database**, choose the site's database, tick **read_branch** and press **Save permissions**.",
      "Then enter them on this site, as the steps below show. The names in the steps are made up: use your own.",
    ],
    as: "admin",
    steps: [
      {
        say: "Select **Hosting costs** on the **Integrations** page. Under **Cloudflare**, enter the **Account ID** and paste the Cloudflare token into **Read-only API token**.",
        do: [
          { go: "/admin/integrations/hosting" },
          { fill: { label: "Account ID", value: "0000000000000000000000000000abcd" } },
          { fill: { label: "Read-only API token", value: "made-up-token-for-the-sample-only-0000" } }, // gitleaks:allow
        ],
        see: { role: "button", name: "Check keys" },
      },
      {
        say: "Under **PlanetScale**, enter the **Organisation** (its name as it shows in PlanetScale's addresses), the **Database**, the **Branch** (usually main) and the **Service token ID** from the token's page, and paste the service token into **Service token**.",
        do: [
          { fill: { label: "Organisation", value: "my-academy" } },
          { fill: { label: "Database", value: "academy-lms" } },
          { fill: { label: "Service token ID", value: "abc123def456" } },
          { fill: { label: "Service token", value: "made-up-service-token-for-the-sample-0000" } }, // gitleaks:allow
        ],
        see: { role: "button", name: "Save" },
      },
      {
        say: "Select **Check keys**: each provider says in words whether its token works and what it lacks. Then select **Save** with the token boxes left empty: each box says it holds the token you checked, which is kept, encrypted, and the dashboard's **Hosting this month** panel fills in.",
        see: { role: "button", name: "Save" },
        shot: "Hosting costs with the Cloudflare and PlanetScale keys checked",
      },
    ],
  },
];

export const integrationGuides: Guide[] = input.map((g) => guideSchema.parse(g));
