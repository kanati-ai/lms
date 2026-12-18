import { defaultNotifications } from "~/config/notifications";
import { type EmailBrand, type EmailFooter, emailButton, emailDocument } from "./brand";
import type { EmailMessage } from "./types";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The sign-in email, from the site's wording (Notifications), which must keep its {link}. */
export function signInEmail(input: {
  to: string;
  url: string;
  siteName: string;
  minutes: number;
  template?: { subject: string; body: string };
  colours?: { background: string; text: string };
  brand?: EmailBrand;
}): EmailMessage {
  return templatedEmail({
    to: input.to,
    template: input.template ?? defaultNotifications().signIn,
    values: { site: input.siteName, link: input.url, minutes: String(input.minutes) },
    ...(input.colours ? { colours: input.colours } : {}),
    ...(input.brand
      ? {
          brand: input.brand,
          footer: {
            reason: `You got this email because someone asked to sign in to ${input.siteName} with this address.`,
          },
        }
      : {}),
  });
}

/** Fills a template's {placeholders}. Unknown ones are left as typed (the configuration model refuses them). */
export function fillPlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(/\{([^{}]*)\}/g, (whole, key: string) => values[key] ?? whole);
}

/**
 * Words for a link that stands alone in its paragraph, shown as a button, when the line before it does not give
 * them (see `leadIn`).
 */
const BUTTONS: Record<string, string> = {
  link: "Sign in",
  signInLink: "Sign in",
  courseLink: "Open the course",
  certificateLink: "Download your certificate",
  reviewLink: "Review the course",
  dashboardLink: "Open the dashboard",
  commentLink: "See the comment",
  manageLink: "See your groups",
  requestLink: "See the request",
};

/**
 * A short line ending in a colon just before a button ("Carry on where you left off:") gives the button its words,
 * so the button says what the text says; the line itself then stays only in the plain-text version. Two to six
 * words, on one line, at most 40 characters.
 */
function leadIn(para: string | undefined): string | null {
  const line = para?.trim() ?? "";
  if (!/^[A-Z][^\n]{0,38}:$/.test(line)) return null;
  const words = line.slice(0, -1).trim();
  const count = words.split(/\s+/).length;
  return count >= 2 && count <= 6 ? words : null;
}

/**
 * The inbox's preview line: the first paragraph after the greeting, cut at a word near 110 characters. Mail apps
 * otherwise show "Hello Sam," or the site's name.
 */
export function previewLine(text: string): string {
  const para = text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .find((p) => p && !/^(hello|hi|dear)\b[^.]{0,60},$/i.test(p) && !/^https?:\/\/\S+$/.test(p));
  if (!para) return "";
  const line = para.replace(/:$/, ".");
  if (line.length <= 110) return line;
  const cut = line.slice(0, 110);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 60))}…`;
}

/**
 * The footer every email sent from the queue carries: why it came and, for an email people may turn off, a link to
 * their notification preferences.
 */
export function emailFooter(input: {
  kind: string;
  /** People may turn this email off for themselves. */
  optOut: boolean;
  site: string;
  baseURL: string;
}): EmailFooter {
  const { kind, site } = input;
  if (input.optOut)
    return {
      reason: `You can choose which emails you get from ${site}.`,
      link: {
        href: `${input.baseURL.replace(/\/$/, "")}/account/notifications`,
        words: "Notification preferences",
      },
    };
  if (kind === "security")
    return { reason: "Security notices are always sent, so that you know about changes to your account." };
  if (kind === "welcome" || kind === "lead-welcome")
    return { reason: `You got this email because an account on ${site} was set up for you.` };
  return { reason: `You got this email because you have an account on ${site}.` };
}

/**
 * An email from an administrator-edited template: plain paragraphs, with links clickable and a link that
 * stands alone in its paragraph shown as a button. Values are escaped, so nothing in a name or template
 * can add markup. With `brand` the email is drawn for mail apps in the site's look (app/server/email/brand.ts):
 * the logo and name at the top, the main colour, and the site's name and address at the foot.
 */
export function templatedEmail(input: {
  to: string;
  template: { subject: string; body: string };
  values: Record<string, string>;
  colours?: { background: string; text: string };
  brand?: EmailBrand;
  /** Why it came, at the foot of the email and its plain text (`emailFooter`). */
  footer?: EmailFooter;
}): EmailMessage {
  const { to, template, values, brand, footer } = input;
  const subject = fillPlaceholders(template.subject, values).replace(/[\r\n]+/g, " ");
  if (!brand) {
    const { text, html: inner } = emailBody(template.body, values, input.colours);
    const html = `<!doctype html><html lang="en-GB"><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#1d2733">
${inner}
</body></html>`;
    return { to, subject, text, html };
  }
  const { text: body, html: inner } = emailBody(
    template.body,
    values,
    { background: brand.colour, text: brand.onColour },
    { forMail: true, site: brand.branded ? brand.siteName : undefined, linkColour: brand.wordColour },
  );
  const html = emailDocument(subject, inner, brand, {
    preheader: previewLine(body),
    ...(footer ? { footer } : {}),
  });
  // The plain text ends as the HTML does: the site, its address and why the email came.
  const foot = footer
    ? [
        `${brand.siteName}, ${brand.host}`,
        footer.reason,
        ...(footer.link ? [`${footer.link.words}: ${footer.link.href}`] : []),
      ].join("\n")
    : "";
  return { to, subject, text: foot ? `${body}\n\n-- \n${foot}` : body, html };
}

/** An email's text, and its paragraphs as HTML (escaped, so safe to show in a page as a preview). */
export function emailBody(
  body: string,
  values: Record<string, string>,
  colours?: { background: string; text: string },
  /** For a sent email: buttons that work in every mail app, and spacing set inline; `site` names the sign-in. */
  mail?: { forMail: true; site?: string | undefined; linkColour?: string },
): { text: string; html: string } {
  const text = fillPlaceholders(body, values)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // Only the site's own links ({link}, {courseLink} and the like) become links or buttons. A name or a course title
  // that happens to be a web address is shown as text, so it can never take the email's button (rule J14).
  const links = Object.entries(values).filter(
    ([k, v]) => (k === "link" || k.endsWith("Link")) && /^https?:\/\/\S+$/.test(v),
  );
  const bg = colours?.background ?? "#1f6f78";
  const fg = colours?.text ?? "#ffffff";
  const paras = text.split(/\n{2,}/);
  const loneLink = (para: string | undefined) => links.find(([, url]) => para?.trim() === url);
  const linkStyle = mail?.linkColour ? ` style="color:${mail.linkColour};text-decoration:underline"` : "";
  const html = paras
    .map((para, i) => {
      // A short line that names the button below it becomes the button's words (`leadIn`).
      if (loneLink(paras[i + 1]) && leadIn(para)) return "";
      const alone = loneLink(para);
      const named = alone ? leadIn(paras[i - 1]) : null;
      const fallback = alone ? (BUTTONS[alone[0]] ?? "Open") : "";
      if (alone && mail) {
        const words =
          named ??
          (mail.site && (alone[0] === "link" || alone[0] === "signInLink")
            ? `Sign in to ${mail.site}`
            : fallback);
        return emailButton(alone[1], words, bg, fg);
      }
      if (alone)
        return `<p><a href="${escapeHtml(alone[1])}" style="display:inline-block;padding:10px 16px;background:${bg};color:${fg};border-radius:6px;text-decoration:none">${escapeHtml(named ?? fallback)}</a></p>`;
      let safe = escapeHtml(para).replace(/\n/g, "<br>");
      for (const [, url] of links) {
        const e = escapeHtml(url);
        safe = safe.split(e).join(`<a href="${e}"${linkStyle}>${e}</a>`);
      }
      return mail ? `<p style="margin:0 0 12px">${safe}</p>` : `<p>${safe}</p>`;
    })
    .filter(Boolean)
    .join("\n");
  return { text, html };
}
