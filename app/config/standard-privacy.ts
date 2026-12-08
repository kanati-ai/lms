/**
 * The standard privacy notice an organisation can adopt in one step on Terms and privacy (ASVS 8.3.3), then edit as
 * a new version. It describes what the site itself holds and does, in general terms that suit most organisations;
 * the organisation stays responsible for it, and for adding what only it knows (who it is, how to contact it, any
 * other use it makes of the data). Written in the site's own text format (app/components/course-text.tsx).
 */
export function standardPrivacyNotice(siteName: string): string {
  const site = siteName.trim() || "this learning site";
  return `**Privacy notice for ${site}**

This notice explains what personal data ${site} holds about you, why, who can see it, how long it is kept and what you can do about it. The organisation that runs ${site} is responsible for your data (the data controller). Its contact details are at the end of this notice.

**What we hold**

- Your account: your name, email address, the type of account you have and the groups you are in.
- Any further details we ask you or your organisation for in your profile.
- Your learning: the courses you are enrolled on, your progress, time spent learning, your answers to questions and exams, results and certificates.
- Arrangements made for you, such as extra time in an exam, and the reason noted for them. These can be about your health, so they are kept encrypted.
- Messages: emails the site sends you, notifications, requests for help and their replies.
- Records of signing in: when, and the device and browser you used.
- A record of who opened or downloaded your records, and of changes made to them.

**Why we hold it**

- To give you access to your courses and keep your progress, results and certificates.
- To let the people responsible for your training see your progress and support you.
- To keep the site secure and show who did what.
- To meet our legal and contractual duties, such as keeping training records.

We rely on our legitimate interest in providing and recording training, on a contract with you or your employer where there is one, and on legal obligations where training records must be kept. Where we rely on your consent, we ask for it and you can withdraw it at any time.

**Who can see it**

- You.
- Administrators of ${site}, and managers of the groups you are in, for the people in their groups.
- The companies that host the site, store its files and send its emails, under contracts that require them to keep it safe and use it only to provide their service.

We do not sell your data or use it for advertising.

**How long we keep it**

We keep your data for as long as you have an account and for the periods set on the site for each kind of record, then delete it. Records we must keep for longer by law are kept for that time only.

**Your rights**

You can ask for a copy of your data (you can download most of it yourself from Privacy and my data), ask us to correct it, ask us to delete your account, object to how we use it or ask us to limit it. You can also complain to the data protection authority where you live.

**Contact**

Contact the organisation that runs ${site} about this notice or your data. Replace this paragraph with its name, address and email, and the name of its data protection officer if it has one.`;
}
