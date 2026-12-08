import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { certificateExpired, certificateExpiresAt } from "~/config/certificate-expiry";
import { recordSummary } from "~/config/learner-pages";
import { type CertificateSite, certificatePdf } from "~/server/certificates.server";
import { memoryStorage } from "./support/site";

/** Area E, certificates, the learning record and reports: the rules that need no database (docs/testing/rules.json). */

describe("E1 a certificate expires the set number of calendar months after completion", () => {
  it("E1 12 months from 15 March 2026: 15 March 2027", () => {
    const at = certificateExpiresAt(new Date("2026-03-15T10:00:00Z"), 12);
    expect(at?.toISOString().slice(0, 10)).toBe("2027-03-15");
  });
  it("E1 1 month from 31 January: the last day of February", () => {
    expect(certificateExpiresAt(new Date("2026-01-31T10:00:00Z"), 1)?.toISOString().slice(0, 10)).toBe(
      "2026-02-28",
    );
    expect(certificateExpiresAt(new Date("2028-01-31T10:00:00Z"), 1)?.toISOString().slice(0, 10)).toBe(
      "2028-02-29",
    );
  });
  it("E1 no period set: no expiry date, and never expired", () => {
    expect(certificateExpiresAt(new Date("2026-03-15T10:00:00Z"), null)).toBeNull();
    expect(certificateExpiresAt(new Date("2026-03-15T10:00:00Z"), undefined)).toBeNull();
    expect(certificateExpired(null, new Date("2999-01-01T00:00:00Z"))).toBe(false);
  });
  it("E1 the moment before its expiry: not expired. At its expiry: expired", () => {
    const at = certificateExpiresAt(new Date("2026-03-15T10:00:00Z"), 12) as Date;
    expect(certificateExpired(at, new Date(at.getTime() - 1))).toBe(false);
    expect(certificateExpired(at, at)).toBe(true);
  });
});

describe("E2 a person's record adds up completed courses, certificates held and CPD hours from completed courses only", () => {
  it("E2 two completed courses of 1.5 and 2 CPD hours and one unfinished course of 3: 2 completed and 3.5 hours", () => {
    const s = recordSummary([
      { completed: true, cpdHours: 1.5, certificate: null },
      { completed: true, cpdHours: 2, certificate: null },
      { completed: false, cpdHours: 3, certificate: null },
    ]);
    expect(s).toMatchObject({ completed: 2, cpdHours: 3.5 });
  });
  it("E2 a course with no CPD hours: adds nothing", () => {
    const s = recordSummary([
      { completed: true, cpdHours: 2, certificate: null },
      { completed: true, cpdHours: null, certificate: null },
    ]);
    expect(s).toMatchObject({ completed: 2, cpdHours: 2 });
  });
  it("E2 certificates are counted from the courses that gave one", () => {
    const s = recordSummary([
      { completed: true, cpdHours: 1, certificate: { id: "a" } },
      { completed: true, cpdHours: 1, certificate: null },
      { completed: true, cpdHours: 1, certificate: { id: "b" } },
    ]);
    expect(s.certificates).toBe(2);
  });
});

describe("E3 a certificate carries the person's name, the course, the date and its number exactly as recorded", () => {
  const site: CertificateSite = {
    name: "Rules Training",
    primaryColour: "#0a5cff",
    primaryTextColour: "#ffffff",
    logoKey: "",
  };
  const cert = (o: Record<string, unknown> = {}) =>
    ({
      id: crypto.randomUUID(),
      number: "AB12-CD34-EF56",
      enrolmentId: null,
      userId: "u1",
      courseId: null,
      courseVersion: 1,
      learnerName: "Sam Carter",
      courseTitle: "Working at Height",
      organisation: "",
      cpdHours: 2,
      courseLogoKey: null,
      completedAt: new Date("2026-03-15T10:00:00Z"),
      issuedAt: new Date("2026-03-15T10:00:00Z"),
      expiresAt: null,
      withdrawnAt: null,
      withdrawnReason: null,
      ...o,
    }) as never;
  const opened = async (bytes: Uint8Array) => PDFDocument.load(bytes);

  it("E3 the certificate's file names its number, the course and the learner exactly as recorded", async () => {
    const pdf = await opened(await certificatePdf(cert(), site, memoryStorage()));
    expect(pdf.getTitle()).toContain("AB12-CD34-EF56");
    expect(pdf.getSubject()).toContain("Working at Height");
    expect(pdf.getSubject()).toContain("Sam Carter");
  });
  it("E3 a name with letters the standard fonts lack: the file is still made", async () => {
    const bytes = await certificatePdf(cert({ learnerName: "Łukasz 王 Zoë" }), site, memoryStorage());
    expect((await opened(bytes)).getPageCount()).toBe(1);
  });
  it("E3 a certificate with an expiry and one without: each file is made", async () => {
    const lasting = await certificatePdf(
      cert({ expiresAt: new Date("2027-03-15T10:00:00Z") }),
      site,
      memoryStorage(),
    );
    const forever = await certificatePdf(cert(), site, memoryStorage());
    expect((await opened(lasting)).getPageCount()).toBe(1);
    expect((await opened(forever)).getPageCount()).toBe(1);
  });
});
