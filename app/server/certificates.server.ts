import { certificateColours } from "~/config/accent";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "~/lib/outside/pdf";
import { qrcode } from "~/lib/outside/qr";

export { certificateColours };

import { contrastRatio } from "~/config/contrast";
import type { Settings } from "~/config/model";
import type { certificates } from "~/db/schema";
import type { Storage } from "~/server/storage/types";

/**
 * A completion certificate as an A4 landscape PDF: the site's logo, name and colours; the learner, course,
 * date, CPD hours, organisation and unique number, fixed when the certificate was issued.
 */

type Certificate = typeof certificates.$inferSelect;

/** The public page where anyone can check a certificate is genuine. */
export const checkUrlFor = (baseURL: string, number: string) =>
  `${baseURL.replace(/\/$/, "")}/check/${encodeURIComponent(number)}`;

/** The public page where a certificate's number can be typed in and checked. */
export const checkPageUrl = (baseURL: string) => `${baseURL.replace(/\/$/, "")}/check`;

/**
 * The code a phone scans to open an address, as the outline of its dark squares on a grid `size` squares wide and
 * tall: drawn by the page as one shape, so the code is never an image fetched from anywhere.
 */
export function scanCode(address: string): { size: number; path: string } {
  const qr = qrcode(0, "M");
  qr.addData(address);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      if (!qr.isDark(r, c)) continue;
      // Squares side by side in a row are joined into one bar.
      let run = 1;
      while (c + run < size && qr.isDark(r, c + run)) run++;
      path += `M${c} ${r}h${run}v1h-${run}z`;
      c += run - 1;
    }
  return { size, path };
}

/** The brand colour to print on a white page: the one with the higher contrast against white. */
export function certificateInk(main: string, onMain: string): string {
  return contrastRatio(main, "#FFFFFF") >= contrastRatio(onMain, "#FFFFFF") ? main : onMain;
}

const hex = (h: string) => {
  const n = Number.parseInt(h.replace("#", ""), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

/** The standard PDF fonts cover Western European characters; anything else is shown as a close letter or "?". */
export function printable(text: string, font: PDFFont): string {
  const simple = text.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  return [...simple]
    .map((ch) => {
      try {
        font.encodeText(ch);
        return ch;
      } catch {
        return "?";
      }
    })
    .join("");
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** What a certificate shows of the site: its name, colours and logo, and who signs (Site and branding). */
export type CertificateSite = {
  name: string;
  primaryColour: string;
  primaryTextColour: string;
  logoKey: string;
  signer?: { name: string; role: string; signatureKey: string };
};

/** The certificate's view of the site's settings. */
export function certificateSiteFor(
  settings: Pick<Settings, "site" | "branding" | "certificateLook">,
): CertificateSite {
  const c = settings.certificateLook;
  return {
    name: settings.site.name,
    primaryColour: settings.branding.primaryColour,
    primaryTextColour: settings.branding.primaryTextColour,
    logoKey: settings.branding.logoKey,
    ...(c.signerName
      ? { signer: { name: c.signerName, role: c.signerRole, signatureKey: c.signatureKey } }
      : {}),
  };
}

/** A date written out in full, as everywhere else on the site: 11 November 2026. */
export const longDate = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

async function embedStored(pdf: PDFDocument, storage: Storage, key: string) {
  if (!key || !/\.(png|jpg)$/.test(key)) return null;
  try {
    const file = await storage.get(key);
    if (!file) return null;
    const bytes = await readAll(file.body);
    return key.endsWith(".png") ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    return null;
  }
}

/**
 * A completion certificate as an A4 landscape PDF (docs/features/branding.md, slice 4): a band of the main colour
 * down the left and faint rings of it in the top corner; the logo, the site's name and the certificate's number;
 * the course's own logo where it had one;
 * the learner and the course; the date, CPD hours, organisation and how long it is valid, every date written in
 * full; who signs it, with their signature if one was added; and a code to scan with the address of the public
 * check page. Everything shown is fixed when the certificate was issued, apart from the site's look.
 */
export async function certificatePdf(
  cert: Certificate,
  site: CertificateSite,
  storage: Storage,
  /** The site's public check page for this certificate, printed as a QR code and as text. */
  checkUrl?: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificate ${cert.number}`);
  pdf.setAuthor(site.name);
  pdf.setSubject(`${cert.courseTitle}, completed by ${cert.learnerName}`);
  pdf.setLanguage("en-GB");
  const W = 841.89;
  const H = 595.28;
  const page = pdf.addPage([W, H]);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = hex("#1d1d1f");
  const muted = hex("#5e5e64");
  const colours = certificateColours(site);
  const band = hex(colours.band);
  const words = hex(colours.words);
  /** Positions are measured from the top of the page, as the design is. */
  const top = (y: number) => H - y;
  const left = 82;
  const right = W - 56;

  // Faint rings of the main colour in the top right corner, behind everything.
  for (let r = 35; r <= 210; r += 35.5)
    page.drawCircle({
      x: W - 30,
      y: top(30),
      size: r,
      borderColor: band,
      borderWidth: 1.5,
      borderOpacity: 0.16,
    });
  page.drawRectangle({ x: 0, y: 0, width: 10, height: H, color: band });

  // The logo, the site's name, and the number at the right.
  let x = left;
  const logo = await embedStored(pdf, storage, site.logoKey);
  if (logo) {
    const scaled = logo.scaleToFit(160, 46);
    page.drawImage(logo, {
      x,
      y: top(44 + 23 + scaled.height / 2),
      width: scaled.width,
      height: scaled.height,
    });
    x += scaled.width + 14;
  }
  page.drawText(printable(site.name, sansBold), {
    x,
    y: top(44 + 23 + 8),
    size: 22,
    font: sansBold,
    color: words,
  });
  const no = `No. ${cert.number}`;
  page.drawText(no, {
    x: right - 150 - sans.widthOfTextAtSize(no, 12),
    y: top(44 + 23 + 4),
    size: 12,
    font: sans,
    color: muted,
  });

  // The course's logo as it was when the certificate was issued (decision 0089), at the right, above the names.
  const courseLogo = await embedStored(pdf, storage, cert.courseLogoKey ?? "");
  if (courseLogo) {
    const scaled = courseLogo.scaleToFit(170, 64);
    page.drawImage(courseLogo, {
      x: right - scaled.width,
      y: top(132 + 32 + scaled.height / 2),
      width: scaled.width,
      height: scaled.height,
    });
  }

  page.drawText("CERTIFICATE OF COMPLETION", { x: left, y: top(150), size: 12, font: sans, color: muted });
  page.drawText("This certifies that", { x: left, y: top(186), size: 17, font: serif, color: muted });
  const room = right - left;
  const sizeFor = (text: string, font: PDFFont, most: number) =>
    Math.min(most, room / Math.max(1, font.widthOfTextAtSize(text, 1)));
  const learner = printable(cert.learnerName, serif);
  page.drawText(learner, {
    x: left,
    y: top(238),
    size: sizeFor(learner, serif, 46),
    font: serif,
    color: ink,
  });
  page.drawText("has completed", { x: left, y: top(272), size: 17, font: serif, color: muted });
  const course = printable(cert.courseTitle, serif);
  page.drawText(course, {
    x: left,
    y: top(310),
    size: sizeFor(course, serif, 30),
    font: serif,
    color: words,
  });

  const facts: [string, string][] = [
    ["DATE", longDate(cert.completedAt)],
    ...(cert.cpdHours
      ? ([["CPD", `${cert.cpdHours} hour${cert.cpdHours === 1 ? "" : "s"}`]] as [string, string][])
      : []),
    ...(cert.organisation ? ([["ORGANISATION", cert.organisation]] as [string, string][]) : []),
    ["VALID UNTIL", cert.expiresAt ? longDate(cert.expiresAt) : "Does not expire"],
  ];
  x = left;
  for (const [label, value] of facts) {
    const v = printable(value, sans);
    page.drawText(label, { x, y: top(350), size: 11, font: sans, color: muted });
    page.drawText(v, { x, y: top(370), size: 15, font: sans, color: ink });
    x += Math.max(sans.widthOfTextAtSize(v, 15), sans.widthOfTextAtSize(label, 11)) + 40;
  }

  // Who signs it, above the line; otherwise who issued it.
  const issued = checkUrl
    ? `Issued by ${site.name}. Check this certificate at ${checkUrl}`
    : `Issued by ${site.name}. The certificate number can be checked with the issuer.`;
  if (site.signer?.name) {
    const signature = await embedStored(pdf, storage, site.signer.signatureKey);
    if (signature) {
      const s = signature.scaleToFit(150, 60);
      page.drawImage(signature, { x: left + 6, y: 96, width: s.width, height: s.height });
    }
    page.drawRectangle({ x: left, y: 90, width: 230, height: 0.8, color: ink });
    page.drawText(printable(site.signer.name, sansBold), {
      x: left,
      y: 74,
      size: 14,
      font: sansBold,
      color: ink,
    });
    const role = [site.signer.role, site.name].filter(Boolean).join(", ");
    page.drawText(printable(role, sans), { x: left, y: 58, size: 12, font: sans, color: muted });
    page.drawText(printable(issued, sans), { x: left, y: 26, size: 8.5, font: sans, color: muted });
  } else {
    page.drawText(printable(issued, sans), { x: left, y: 40, size: 12 * 0.8, font: sans, color: muted });
  }

  if (checkUrl) {
    // A QR code that opens the site's public check page.
    const qr = qrcode(0, "M");
    qr.addData(checkUrl);
    qr.make();
    const n = qr.getModuleCount();
    const size = 76;
    const cell = size / n;
    const qx = right - size;
    const qy = 52;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c))
          page.drawRectangle({
            x: qx + c * cell,
            y: qy + size - (r + 1) * cell,
            width: cell,
            height: cell,
            color: ink,
          });
    const scan = "Scan to check";
    page.drawText(scan, {
      x: qx + (size - sans.widthOfTextAtSize(scan, 11)) / 2,
      y: qy - 15,
      size: 11,
      font: sans,
      color: muted,
    });
  }
  return pdf.save();
}
