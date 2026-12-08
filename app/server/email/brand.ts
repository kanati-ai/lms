import { brandFrame } from "~/config/accent";
import { isStandardColour, type Settings } from "~/config/model";

/**
 * How the site's emails look and who they come from (docs/features/branding.md, slice 3). Emails are drawn for
 * mail apps, not browsers: every style is inline, the layout is tables, every colour (background included) is set
 * so a mail app's dark mode cannot leave dark words on a dark ground, and the logo has a text alternative.
 */

export type EmailBrand = {
  siteName: string;
  /** The logo's full address, which mail apps fetch: the organisation's, or Kanati's until one is uploaded. */
  logoUrl: string | null;
  logoAlt: string;
  /** The main colour, the words on it, and a shade of it that reads on white (for the site's name). */
  colour: string;
  onColour: string;
  wordColour: string;
  /** The site's own address without https://, for the footer. */
  host: string;
  /** False sends plain emails with a coloured button: the setting "Logo and colour in emails". */
  branded: boolean;
};

/** Why an email came, at its foot, with a link such as the person's notification preferences. */
export type EmailFooter = { reason: string; link?: { href: string; words: string } };

const esc = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Kanati's own logo for emails, until the organisation uploads one (served from the site's public files). */
export const DEFAULT_EMAIL_LOGO = "/brand/kanati-mark-email.png";

/** The email look for a site's settings and its public address. */
export function emailBrandFor(
  settings: Pick<Settings, "site" | "branding" | "emailLook">,
  baseURL: string,
): EmailBrand {
  const b = settings.branding;
  const standard = isStandardColour(b.primaryColour);
  // With the standard colours the Kanati blue is used, as on the site; otherwise the organisation's own.
  const colour = standard ? "#0a66e8" : b.primaryColour;
  const onColour = standard ? "#ffffff" : b.primaryTextColour;
  const wordColour = standard
    ? "#0a5bd0"
    : brandFrame(b.primaryColour, b.primaryTextColour).tokens["--k-acct-l"];
  const base = baseURL.replace(/\/$/, "");
  return {
    siteName: settings.site.name,
    // The organisation's logo, or Kanati's own until one is uploaded, as on the site's pages. Kanati's is a PNG
    // copy (several mail apps show no SVG images) on its own white tile, so it reads when a mail app darkens the email.
    logoUrl: b.logoKey ? `${base}/files/${b.logoKey}` : `${base}${DEFAULT_EMAIL_LOGO}`,
    logoAlt: b.logoKey ? b.logoAlt : "Kanati LMS",
    colour,
    onColour,
    wordColour,
    host: base.replace(/^https?:\/\//, ""),
    branded: settings.emailLook.branded,
  };
}

/** A link shown as a button that works in every mail app: a table cell holding a padded link. */
export function emailButton(href: string, words: string, colour: string, onColour: string): string {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 16px"><tr>' +
    // Outlook on Windows ignores a link's padding, so the cell carries it there (mso-padding-alt).
    `<td bgcolor="${colour}" style="border-radius:10px;background:${colour};mso-padding-alt:12px 22px">` +
    `<a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-family:-apple-system,system-ui,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;line-height:1.2;color:${onColour};text-decoration:none;border-radius:10px">${esc(words)}</a>` +
    "</td></tr></table>"
  );
}

const FONT = "-apple-system,system-ui,'Segoe UI',Helvetica,Arial,sans-serif";

/**
 * The whole message: a hidden preview line for the inbox, the site's logo and name at the top (on a band of the main
 * colour), the paragraphs, and at the foot the site's name and address with why the email came. Plain (unbranded)
 * emails keep the paragraphs and the foot on white, without the logo and band. Both are at most 560 pixels wide, which
 * Outlook on Windows is told separately because it ignores max-width.
 */
export function emailDocument(
  subject: string,
  inner: string,
  brand: EmailBrand | null,
  extras: { preheader?: string; footer?: EmailFooter } = {},
): string {
  const head =
    '<!doctype html><html lang="en-GB"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    // The message is drawn light; mail apps that honour these leave its colours alone in dark mode.
    '<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">' +
    `<title>${esc(subject)}</title></head>`;
  // The preview line is hidden; the spacers after it stop mail apps filling the preview with the text that follows.
  const preheader = extras.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff">${esc(extras.preheader)}${"&#8199;&#65279;&#847; ".repeat(30)}</div>`
    : "";
  if (!brand)
    return `${head}<body style="margin:0;padding:16px;background:#ffffff">${preheader}\n${inner}\n</body></html>`;
  const site = brand.siteName;
  const f = extras.footer;
  const foot =
    `${esc(site)} · ${esc(brand.host)}` +
    (f
      ? `<br>${esc(f.reason)}${f.link ? ` <a href="${esc(f.link.href)}" style="color:#5e5e64;text-decoration:underline">${esc(f.link.words)}</a>` : ""}`
      : "");
  const footCell = `<tr><td style="padding:12px 26px 20px;border-top:1px solid #e5e5ea;font-family:${FONT};font-size:12px;line-height:1.5;color:#5e5e64">${foot}</td></tr>`;
  const card = (top: string, rows: string) =>
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" ' +
    `style="max-width:560px;background:#ffffff;border-radius:12px;${top}border-collapse:separate">${rows}</table>`;
  const frame = (ground: string, padding: string, table: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${ground}" style="background:${ground}"><tr><td align="center" style="padding:${padding}">` +
    '<!--[if mso]><table role="presentation" width="560" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->' +
    table +
    "<!--[if mso]></td></tr></table><![endif]--></td></tr></table>";
  const body = `<tr><td style="padding:18px 26px 8px;font-family:${FONT};font-size:15px;line-height:1.5;color:#1d1d1f">\n${inner}\n</td></tr>`;
  if (!brand.branded)
    return `${head}<body style="margin:0;padding:0;background:#ffffff">${preheader}${frame("#ffffff", "8px 0", card("", body + footCell))}</body></html>`;
  // The logo's text alternative is its description, unless that only repeats the name written beside it.
  const alt = brand.logoAlt && brand.logoAlt !== site ? brand.logoAlt : "";
  const logo = brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" alt="${esc(alt)}" height="32" style="display:inline-block;height:32px;width:auto;max-width:160px;border:0;vertical-align:middle;margin-right:10px">`
    : "";
  const top = `<tr><td style="padding:20px 26px 14px;border-bottom:1px solid #e5e5ea;font-family:${FONT};font-size:16px;font-weight:600;line-height:1.3;color:${brand.wordColour}">${logo}<span style="vertical-align:middle">${esc(site)}</span></td></tr>`;
  return `${head}<body style="margin:0;padding:0;background:#f5f5f7">${preheader}${frame("#f5f5f7", "24px 12px", card(`border-top:5px solid ${brand.colour};`, top + body + footCell))}</body></html>`;
}
