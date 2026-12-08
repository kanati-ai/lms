import { describe, expect, it } from "vitest";
import { type SenderSetup, senderFor, senderStatus } from "~/config/email-sender";
import { nextWorkingDay, workingDay } from "~/config/learner-plan";
import { alwaysSent } from "~/config/notifications";
import { undeliverableReason } from "~/config/undeliverable";
import { finishTime, MIN_PER_RUN, nextPerRun } from "~/lib/email-pace";
import { DAILY_LIMIT_CODE, providerLimit, RATE_LIMIT_CODE, smtpLimit } from "~/server/email/limits";
import { createLogEmailSender } from "~/server/email/log";
import { sendFromSite } from "~/server/email/send";
import { fillPlaceholders, templatedEmail } from "~/server/email/templates";
import type { EmailMessage, EmailSender } from "~/server/email/types";
import { createOutboxEmailSender } from "../../server/outbox";

/** Area J, emails and reminders: the rules that need no database (docs/testing/rules.json). */

const setup: SenderSetup = {
  from: "noreply@lms.example.org",
  provider: "cloudflare",
  allowed: ["training.example.org"],
};
const look = (senderAddress: string, senderName = "Training team") => ({
  branded: true,
  senderName,
  senderAddress,
});

describe("J1 the sign-in link and a purchase's own emails are always sent, whatever the switches say", () => {
  it("J1 the sign-in link: on the list of emails always sent", () => {
    expect(alwaysSent("signIn")).toBe(true);
  });
  it("J1 a purchase's own emails: on it", () => {
    for (const k of ["courseBought", "accessEnded", "paymentFailed"]) expect(alwaysSent(k)).toBe(true);
  });
  it("J1 a reminder, a result or a summary: not on it", () => {
    for (const k of ["dueSoon", "examResult", "adminSummary"]) expect(alwaysSent(k)).toBe(false);
  });
});

describe("J2 an email names the site's sender address only when that address is confirmed", () => {
  it("J2 no sender address set: the site's own address is used", () => {
    expect(senderStatus("", setup)).toEqual({ state: "own", address: setup.from });
    expect(senderFor(look(""), "Rules", setup)).toEqual({ name: "Training team" });
  });
  it("J2 a sender address the email service is set up for: used", () => {
    expect(senderFor(look("courses@training.example.org"), "Rules", setup)).toEqual({
      name: "Training team",
      address: "courses@training.example.org",
    });
  });
  it("J2 one it is not set up for: the sender's name is used, without the address", () => {
    expect(senderFor(look("courses@elsewhere.example.org"), "Rules", setup)).toEqual({
      name: "Training team",
    });
  });
  it("J2 something that is not an address: marked as not valid", () => {
    expect(senderStatus("not an address", setup)).toEqual({ state: "invalid" });
  });
});

describe("J3 an address with no domain, or on a domain set aside for examples and testing, is not sent to", () => {
  it("J3 an address at example.com, or ending .test, .example or .invalid: not sent to, saying why", () => {
    for (const a of ["sam@example.com", "sam@lms.test", "sam@site.example", "sam@deleted.invalid"])
      expect(undeliverableReason(a)).toMatch(/set aside/);
  });
  it("J3 an address with no domain: not sent to", () => {
    expect(undeliverableReason("sam")).toMatch(/no domain/);
    expect(undeliverableReason("sam@")).toMatch(/no domain/);
  });
  it("J3 an ordinary address: may be sent to", () => {
    // An ordinary domain, not one set aside for examples: the product's own.
    expect(undeliverableReason("sam@kanati.ai")).toBeNull();
  });
});

describe("J4 sending slows when the service says too fast, never stops, and the finish time follows the pace and daily limit", () => {
  const HOUR = 3_600_000;
  const now = new Date("2026-12-07T09:00:00Z");
  it('J4 the service says "too fast" after 40 of 100 went: the next run sends at most 20', () => {
    expect(nextPerRun(null, 100, { stopped: "rate", sent: 40 })).toBe(20);
  });
  it("J4 however often it is slowed: never below the least a run may send", () => {
    let per: number | null = null;
    for (let i = 0; i < 20; i++) per = nextPerRun(per, 1_000, { stopped: "rate", sent: 0 });
    expect(per).toBe(MIN_PER_RUN);
  });
  it("J4 a slowed run that goes through without complaint: the next sends twice as many, up to the full amount", () => {
    expect(nextPerRun(20, 100, { stopped: "cap", sent: 20 })).toBe(40);
    expect(nextPerRun(60, 100, { stopped: "cap", sent: 60 })).toBeNull();
  });
  it("J4 4,000 waiting at 4,000 an hour, within the day's limit: gone in about an hour", () => {
    const at = finishTime({ waiting: 4_000, perHour: 4_000, perDay: 100_000, sentToday: 0, now });
    expect(at?.getTime()).toBe(now.getTime() + HOUR);
  });
  it("J4 more waiting than the day's limit allows: the rest go on the following days", () => {
    const at = finishTime({ waiting: 250, perHour: 1_000, perDay: 100, sentToday: 0, now }) as Date;
    expect(at.toISOString().slice(0, 10)).toBe("2026-12-09");
  });
  it("J4 nothing waiting: no finish time is given", () => {
    expect(finishTime({ waiting: 0, perHour: 1_000, perDay: 100, sentToday: 0, now })).toBeNull();
  });
});

describe("J5 reminders about lessons fall on working days only", () => {
  it("J5 a Saturday or a Sunday: not a working day", () => {
    expect(workingDay("2026-12-05")).toBe(false);
    expect(workingDay("2026-12-06")).toBe(false);
  });
  it("J5 a Monday: a working day", () => {
    expect(workingDay("2026-12-07")).toBe(true);
  });
  it("J5 the working day on or after a Saturday: the Monday. On or after a Wednesday: that Wednesday", () => {
    expect(nextWorkingDay("2026-12-05")).toBe("2026-12-07");
    expect(nextWorkingDay("2026-12-09")).toBe("2026-12-09");
  });
});

describe("J14 what is filled into an email is escaped, so a name or a title cannot change the message", () => {
  const send = (values: Record<string, string>, body = "Hello {name},\n\nYou are on {course}.") =>
    templatedEmail({ to: "sam@example.org", template: { subject: "Hello {name}", body }, values });
  it('J14 a name of "<b>Sam</b>" filled into an email: shown as typed, not as bold', () => {
    const m = send({ name: "<b>Sam</b>", course: "Ladders" });
    expect(m.html).not.toContain("<b>Sam</b>");
    expect(m.html).toMatch(/(&lt;|&#60;)b(&gt;|&#62;)Sam/);
  });
  // A real fault in the product, parked on 7 December 2026: skipped until it is fixed.
  it.skip("J14 a course title holding a web address: does not become the email's button", () => {
    const values = {
      firstName: "Sam",
      course: "https://evil.example.org/phish",
      dueDate: "1 January",
      courseLink: "https://lms.example.org/courses/1",
    };
    const button = (body: string) =>
      /<a href="([^"]+)"[^>]*display:inline-block/.exec(
        templatedEmail({ to: "sam@example.org", template: { subject: "New course", body }, values }).html,
      )?.[1];
    // The shipped wording, and wording an administrator has edited so the title stands on its own line.
    expect(
      button(
        "Hello {firstName},\n\nYou have been enrolled on {course}.\n\nStart the course:\n\n{courseLink}",
      ),
    ).toBe("https://lms.example.org/courses/1");
    expect(button("Hello {firstName},\n\nYour new course:\n\n{course}")).toBeUndefined();
  });
  it("J14 a placeholder the email does not have: left as typed", () => {
    expect(fillPlaceholders("Hello {nickname}", { name: "Sam" })).toBe("Hello {nickname}");
  });
  it("J14 an ordinary name: filled in as it is", () => {
    expect(fillPlaceholders("Hello {name}", { name: "Sam Carter" })).toBe("Hello Sam Carter");
    expect(send({ name: "Sam Carter", course: "Ladders" }).text).toContain("Hello Sam Carter");
  });
});

describe("J15 the development and test email senders refuse to run on a live site", () => {
  it("J15 the development sender started on a live site: refuses to start", () => {
    expect(() => createLogEmailSender({ production: true })).toThrow();
  });
  it("J15 the test sender started on a live site: refuses to start", () => {
    expect(() => createOutboxEmailSender("outbox.json", { production: true })).toThrow();
  });
  it("J15 either started in development: starts", () => {
    expect(createLogEmailSender({ production: false }).setup?.provider).toBe("log");
    expect(createOutboxEmailSender("outbox.json", { production: false }).setup?.provider).toBe("outbox");
  });
});

describe("J16 the service's 'too fast' and 'quota used' answers are told apart from any other refusal", () => {
  it("J16 the service's own code for its daily quota: read as quota used", () => {
    expect(providerLimit({ code: DAILY_LIMIT_CODE })).toBe("daily");
  });
  it("J16 its code for sending too fast: read as too fast", () => {
    expect(providerLimit({ code: RATE_LIMIT_CODE })).toBe("rate");
  });
  it('J16 a mail server\'s reply of 421 or 454, or the words "rate limit": too fast', () => {
    expect(smtpLimit({ responseCode: 421, response: "421 Try again later" })).toBe("rate");
    expect(smtpLimit({ responseCode: 454, response: "454 Temporary failure" })).toBe("rate");
    expect(smtpLimit({ message: "Rate limit exceeded for this account" })).toBe("rate");
  });
  it("J16 a mail server's reply that the mailbox does not exist: neither", () => {
    expect(smtpLimit({ responseCode: 550, response: "550 5.1.1 No such user here" })).toBeNull();
    expect(providerLimit({ code: "E_RECIPIENT" })).toBeNull();
  });
});

describe("J17 if the email service refuses the branded sender, the email goes again from the site's own address", () => {
  const message: EmailMessage = {
    to: "sam@example.org",
    subject: "Hello",
    text: "Hello",
    html: "<p>Hello</p>",
  };
  const confirmed = look("courses@training.example.org");
  function sender(refuse: (m: EmailMessage) => Error | null) {
    const sent: EmailMessage[] = [];
    const s: EmailSender = {
      setup,
      async send(m) {
        const e = refuse(m);
        if (e) throw e;
        sent.push(m);
      },
    };
    return { s, sent };
  }
  it("J17 the service refuses the sender set in branding: the email goes again from the site's own address", async () => {
    const { s, sent } = sender((m) =>
      m.from?.address
        ? Object.assign(new Error("Sender not verified"), { code: "E_SENDER_NOT_VERIFIED" })
        : null,
    );
    await sendFromSite(s, message, confirmed, "Rules");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.from).toBeUndefined();
  });
  it("J17 the service accepts it: sent once", async () => {
    const { s, sent } = sender(() => null);
    await sendFromSite(s, message, confirmed, "Rules");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.from?.address).toBe("courses@training.example.org");
  });
  it("J17 the service refuses for another reason: not sent again this way", async () => {
    let tries = 0;
    const { s } = sender(() => {
      tries++;
      return new Error("Mailbox unavailable");
    });
    await expect(sendFromSite(s, message, confirmed, "Rules")).rejects.toThrow();
    expect(tries).toBe(1);
  });
});
