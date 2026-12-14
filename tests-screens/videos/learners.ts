import type { Locator, Page } from "@playwright/test";
import { sql } from "../db";
import { lastEmail } from "../helpers";
import { LEARNER } from "../seed";
import { cursorScript, type Video } from "../video.spec";

/**
 * The learners' videos, in the order a new learner meets them. Each is signed in as Amira Hassan on the Northfield
 * sample (except signing in itself), and changes nothing later videos or the guides rely on.
 */

const courseId = async (title: string) => {
  const [c] = await sql<{ id: string }>("select id from courses where title = $1", [title]);
  if (!c) throw new Error(`No sample course called "${title}"`);
  return c.id;
};
const main = (page: Page) => page.getByRole("navigation", { name: "Main" });
const account = (page: Page) =>
  page.locator("summary", { hasText: `Account menu for ${LEARNER.name}` }).first();
const section = (heading: Locator) => heading.locator("xpath=ancestor::section[1]");

const signIn: Video = {
  id: "LRN-STA-HT-01",
  as: null,
  start: "/",
  async play(d, page, line) {
    await sql("delete from request_limits; delete from rate_limit");
    await d.say(line("01-opening"), async () => {
      await d.show(page.getByRole("heading", { name: "Sign in" }).first(), "sign in");
    });
    await d.say(line("02-enter"), async () => {
      await d.type(page.getByLabel("Email address", { exact: true }), LEARNER.email, "Enter");
      await d.click(page.getByRole("button", { name: "Email me a sign-in link" }), "select");
      await page.getByRole("heading", { name: "Check your email" }).waitFor();
    });
    await d.say(line("03-check"), async () => {
      await d.show(page.getByRole("heading", { name: "Check your email" }), "looks the same");
    });
    await d.say(line("04-wait"), async () => {
      await d.show(page.getByRole("button", { name: /^Send it again/ }), "Send it again");
      await d.show(page.getByRole("link", { name: "Use a different email" }), "Use a different");
    });
    const email = lastEmail(LEARNER.email);
    if (!email) throw new Error("No sign-in email in the outbox");
    const link = email.text.match(/https?:\/\/\S+\/api\/auth\/magic-link\/verify\S+/)?.[0];
    if (!link) throw new Error("No sign-in link in the email");
    await d.say(line("05-email"), async () => {
      // The email as it arrives, in a plain mail window.
      await page.setContent(
        `<body style="margin:0;background:#eef1f6;font-family:-apple-system,'Helvetica Neue',Arial,sans-serif">
<div style="max-width:760px;margin:40px auto;background:#fff;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.08);overflow:hidden">
<div style="padding:22px 28px;border-bottom:1px solid #e5e8ee"><div style="font-size:22px;font-weight:600">${email.subject}</div>
<div style="color:#5b6472;margin-top:6px">To: ${LEARNER.email}</div></div><div id="mail" style="padding:8px 12px">${email.html}</div></div></body>`,
      );
      // A page written in place has none of the recorder's drawing: put the cursor back.
      await page.evaluate(cursorScript);
      await page.waitForTimeout(300);
      const button = page.locator("#mail a").first();
      await d.click(button, "select the link", async () => {
        await page.goto(link, { waitUntil: "networkidle" });
      });
    });
    await d.say(line("06-in"), async () => {
      await d.show(page.getByRole("heading", { level: 1 }).first(), "signed in");
    });
    await d.say(line("07-trouble"));
  },
};

const catalogue: Video = {
  id: "LRN-LRN-HT-01",
  as: LEARNER,
  start: "/home",
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-where"), async () => {
      const link = main(page).getByRole("link", { name: "Catalogue", exact: true });
      await d.show(link, "“Catalogue”, in");
      await d.click(link, "Select");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-search"), async () => {
      await d.show(page.getByLabel("Search the catalogue"), "Search");
    });
    await d.say(line("04-cards"), async () => {
      await d.show(page.getByRole("button", { name: "Start: Data Protection Basics" }), "“Start”");
      await d.show(page.getByRole("link", { name: "Continue: Manual Handling at Work" }), "“Continue”");
      await d.show(page.getByRole("link", { name: "Open: Fire Safety Essentials" }), "“Open”");
    });
    await d.say(line("05-read"), async () => {
      await d.point(
        page.getByRole("link", { name: "Data Protection Basics", exact: true }).first(),
        "its title",
      );
      await d.show(page.getByRole("button", { name: "Start: Data Protection Basics" }), "“Start”");
    });
    await d.say(line("06-start"), async () => {
      await d.click(page.getByRole("button", { name: "Start: Data Protection Basics" }), "select “Start”");
      await page.waitForLoadState("networkidle");
      await d.show(
        page.getByRole("heading", { name: "Most incidents are preventable" }).first(),
        "course opens",
      );
    });
    await d.say(line("07-later"), async () => {
      await d.click(page.getByRole("link", { name: "Back to the course home" }).first(), "stop at any time");
      await page.waitForLoadState("networkidle");
      await d.show(
        page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Learning", exact: true }),
        "“Learning”",
      );
    });
  },
};

const moveRound: Video = {
  id: "LRN-LRN-HT-02",
  as: LEARNER,
  start: "/home",
  async play(d, page, line) {
    const id = await courseId("Manual Handling at Work");
    await d.say(line("01-opening"));
    await d.say(line("02-where"), async () => {
      const link = main(page).getByRole("link", { name: "Learning", exact: true });
      await d.click(link, "“Learning”");
      await page.waitForLoadState("networkidle");
      const course = page.getByText("Manual Handling at Work").first();
      // Opened as a person opens it: by choosing it.
      await d.click(course, "Open a course");
      // The course's panel opens; Continue carries on where the learner left off.
      await d.click(
        page.getByRole("dialog", { name: "Manual Handling at Work" }).getByRole("link", { name: "Continue" }),
        "where you left off",
      );
      await page.waitForURL(`**/learn/${id}**`);
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-bar"), async () => {
      await d.show(page.getByRole("img", { name: /^Your progress/ }).first(), "your progress");
      await d.show(page.getByText(/Module 1 of 2 · page/).first(), "which module");
    });
    await d.say(line("04-contents"), async () => {
      const box = page.getByRole("navigation", { name: "Contents", exact: true });
      await d.show(box, "“Contents”");
      await d.show(box.getByRole("link", { name: /^Done: / }).first(), "ticked");
      await d.show(box.getByRole("link", { name: /^You are here: / }).first(), "choose any page");
    });
    await d.say(line("05-saved"), async () => {
      // The page you are on is marked in Contents: that is the place kept for next time.
      await d.show(
        page
          .getByRole("navigation", { name: "Contents", exact: true })
          .getByRole("link", { name: /^You are here: / })
          .first(),
        "saved",
      );
    });
    await d.say(line("06-done"), async () => {
      await d.click(page.getByRole("button", { name: "Mark as done" }), "“Mark as done”");
      // On a module's last page, the way on is Finish.
      await d.show(page.getByRole("link", { name: /^(Next|Finish)/ }).first(), "“Next”");
      await d.show(page.getByRole("link", { name: /^Back: / }).first(), "“Back”");
    });
    await d.say(line("07-part"), async () => {
      await d.click(page.getByRole("link", { name: "Finish Module 1" }), "“Finish Module 1”");
      await page.waitForLoadState("networkidle");
      await d.show(page.getByRole("heading", { name: "You have finished Module 1" }), "what you've covered");
      await d.show(page.getByRole("link", { name: /^Next/ }).first(), "carry on");
      await d.show(page.getByRole("link", { name: "Done for today" }), "stop for now");
    });
    await d.say(line("08-leave"), async () => {
      await d.point(page.getByRole("link", { name: "Back to the course home" }).first(), "the arrow");
    });
  },
};

const exam: Video = {
  id: "LRN-EXM-HT-01",
  as: LEARNER,
  start: "/home",
  // The video starts in the course, where its first line is said, rather than jumping there as it begins.
  async setup() {
    this.start = `/learn/${await courseId("First Aid Awareness")}`;
  },
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-where"), async () => {
      const box = page.getByRole("navigation", { name: "Contents", exact: true });
      await d.point(box.getByRole("link", { name: /exam/i }).first(), "choose the exam");
      await d.show(box, "“Contents”");
      await d.click(box.getByRole("link", { name: /exam/i }).first(), "on the left");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-rules"), async () => {
      await d.show(page.getByText(/questions, \d+ minutes/).first(), "how many questions");
    });
    await d.say(line("04-start"), async () => {
      await d.click(page.getByRole("button", { name: "Start the exam" }), "“Start the exam”");
      await d.click(page.getByRole("radio").first(), "Choose an answer");
      await d.click(page.getByRole("button", { name: "Next question" }), "“Next question”");
    });
    await d.say(line("05-time"), async () => {
      await d.show(
        page
          .getByText(/Time left/)
          .first()
          .locator(".."),
        "time left",
      );
      // The rest of the questions, answered briskly.
      while (await page.getByRole("button", { name: "Next question" }).isVisible()) {
        await page.getByRole("radio").first().check();
        await page.waitForTimeout(250);
        await page.getByRole("button", { name: "Next question" }).click();
        await page.waitForTimeout(350);
      }
      await page.getByRole("radio").first().check();
    });
    await d.say(line("06-hand-in"), async () => {
      await d.click(page.getByRole("button", { name: "Hand in" }), "select “Hand in”");
      // It asks first: the confirmation's own button.
      await d.click(page.getByRole("button", { name: "Hand in now" }), "asks before");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("07-result"), async () => {
      await d.show(page.getByText(/You passed|Not passed this time/).first(), "result");
      await d.show(page.getByText("Your results by topic").first().locator(".."), "each topic");
    });
    await d.say(line("08-again"));
  },
};

const record: Video = {
  id: "LRN-REC-HT-01",
  as: LEARNER,
  start: "/home",
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-where"), async () => {
      const link = main(page).getByRole("link", { name: "Record", exact: true });
      await d.show(link, "“Record” in");
      await d.click(link, "Select");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-summary"), async () => {
      await d.show(page.getByText(/completed ·/).first(), "how many courses");
    });
    const cert = page.getByRole("link", { name: "Certificate for Fire Safety Essentials (PDF)" });
    await d.say(line("04-certificate"), async () => {
      await d.show(page.getByRole("list", { name: "Completed courses" }), "Each completed");
      await d.point(cert, "Select “Certificate”");
    });
    await d.say(line("05-genuine"), async () => {
      await d.click(page.getByRole("button", { name: "Help: Completed courses" }), "own number");
    });
    await d.say(line("06-everything"), async () => {
      await page.keyboard.press("Escape");
      await d.show(section(page.getByRole("heading", { name: "Take it with you" })), "“Take it with you”");
      await d.point(page.getByRole("link", { name: "Download PDF" }), "P-D-F");
      await d.point(page.getByRole("link", { name: "Download spreadsheet" }), "spreadsheet");
    });
    await d.say(line("07-safe"));
    await d.say(line("08-name"), async () => {
      await d.show(cert, "certificate keeps");
    });
  },
};

const help: Video = {
  id: "LRN-HLP-HT-01",
  as: LEARNER,
  start: "/home",
  // The video starts in the course, where its first line is said, rather than jumping there as it begins.
  async setup() {
    this.start = `/learn/${await courseId("Manual Handling at Work")}`;
  },
  async play(d, page, line) {
    await d.say(line("01-opening"));
    const button = page.getByRole("button", { name: "Help for this page", exact: true }).first();
    await d.say(line("02-where"), async () => {
      await d.show(button, "question mark");
    });
    const panel = page.getByRole("dialog", { name: "Help" });
    await d.say(line("03-open"), async () => {
      await d.click(button, "Select the question mark");
      await panel.waitFor();
    });
    await d.say(line("04-first"), async () => {
      await d.show(panel.getByText("Guides for this page").first().locator(".."), "guides");
      await d.show(panel.getByText("Common questions").first().locator(".."), "common questions");
    });
    await d.say(line("05-ask"), async () => {
      await d.type(
        panel.getByLabel("Ask for help"),
        "The video on lifting won't play on my laptop.",
        "write what you need",
      );
      await d.click(panel.getByRole("button", { name: "Send", exact: true }), "select “Send”");
      await d.show(panel.getByText(/^Sent\./).first(), "The page you're on");
    });
    await d.say(line("06-who"), async () => {
      await d.show(panel.getByText(/^Sent\./).first(), "reply by email");
    });
    await d.say(line("07-back"), async () => {
      await d.show(panel.getByText("Other ways to reach us").first().locator(".."), "Other ways");
      await d.click(panel.getByRole("button", { name: "Back to the course" }), "select “Back");
    });
  },
};

const profile: Video = {
  id: "LRN-STA-HT-02",
  as: LEARNER,
  start: "/home",
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-where"), async () => {
      await d.show(account(page), "account menu");
      await d.click(account(page), "Open it");
      await d.click(page.getByRole("link", { name: "My profile" }), "“My profile”");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-name"), async () => {
      const name = page.getByLabel("Your name", { exact: true });
      await d.click(name, "Change");
      await name.selectText();
      // The name is typed back as it was: later videos and the guides find Amira by it.
      await page.keyboard.type(LEARNER.name, { delay: 45 });
      await d.click(page.getByRole("button", { name: "Save", exact: true }), "select “Save”");
      await d.show(page.getByText("Saved.").first(), "Certificates");
    });
    await d.say(line("04-email"), async () => {
      await d.show(page.getByText(LEARNER.email).locator("visible=true").first(), "email address");
    });
    await d.say(line("05-appearance"), async () => {
      await d.click(
        page
          .getByRole("navigation", { name: "Your account" })
          .getByRole("link", { name: "Accessibility settings" }),
        "choose “Accessibility",
      );
      await page.waitForLoadState("networkidle");
      const look = page.getByRole("group", { name: "Appearance" });
      await d.show(look, "Under “Appearance”");
      await d.click(look.getByRole("radio", { name: "Dark" }), "dark");
      await d.click(look.getByRole("radio", { name: "Match this device" }), "match your device");
    });
    await d.say(line("06-size"), async () => {
      const size = page.getByRole("group", { name: "Text size" });
      await d.click(size.getByRole("radio", { name: "Large", exact: true }), "make the text larger");
      await d.click(page.getByRole("checkbox", { name: "Reduce motion and animation" }), "tick");
    });
    await d.say(line("07-device"), async () => {
      await page.getByRole("group", { name: "Text size" }).getByRole("radio", { name: "Standard" }).check();
    });
  },
};

const privacy: Video = {
  id: "LRN-SEC-HT-01",
  as: LEARNER,
  start: "/home",
  async play(d, page, line) {
    await d.say(line("01-opening"));
    await d.say(line("02-where"), async () => {
      await d.click(account(page), "Open it");
      await d.click(page.getByRole("link", { name: "Privacy and my data" }), "“Privacy and my data”");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-agreed"), async () => {
      await d.show(
        section(page.getByRole("heading", { name: "What you have agreed to" })),
        "shows the terms",
      );
    });
    await d.say(line("04-download"), async () => {
      await d.show(section(page.getByRole("heading", { name: "Your data" })), "Under “Your data”");
      await d.point(page.getByRole("link", { name: "Download my data" }), "select “Download");
    });
    // The request is never sent: it would change the sample for the administrators' pictures.
    await d.say(line("05-delete"), async () => {
      await d.point(page.getByRole("button", { name: "Ask for my account to be deleted" }), "select “Ask");
    });
    await d.say(line("06-warning"), async () => {
      await d.show(section(page.getByRole("heading", { name: "Delete my account" })), "can't be undone");
      await d.show(
        page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Record", exact: true }),
        "“Record”",
      );
    });
  },
};

export const learnerVideos: Video[] = [signIn, catalogue, moveRound, exam, record, help, profile, privacy];
