/**
 * The demonstration site's rules (docs/features/demo-site.md). A demo administrator holds every permission, so they
 * can open every administration page, but these rules refuse what must not change on a site that strangers try out:
 * settings, emails, deletions, Claude and downloads of personal data. Changes are allowed only on the pages listed
 * in MAY_CHANGE, so a page added later is refused until it is added here on purpose.
 */

/** The start of every refusal, which the error page uses for its heading. */
export const DEMO_REFUSAL_START = "This is a demonstration site:";

const refuse = (what: string) => `${DEMO_REFUSAL_START} ${what}`;

/** The pages where a demo administrator may try changes: content, people who are learners, and groups. */
const MAY_CHANGE: RegExp[] = [
  /^\/admin$/,
  /^\/admin\/people$/,
  /^\/admin\/people\/import$/,
  /^\/admin\/people\/(?!settings$|import$|export$|user-types$)[^/]+$/,
  /^\/admin\/people\/[^/]+\/attempts\/[^/]+$/,
  /^\/admin\/groups$/,
  /^\/admin\/groups\/import$/,
  /^\/admin\/groups\/(?!settings$|export$)[^/]+$/,
  /^\/admin\/courses$/,
  /^\/admin\/courses\/new$/,
  /^\/admin\/courses\/banks(\/.*)?$/,
  /^\/admin\/courses\/(?!package-rules$)[^/]+$/,
  /^\/admin\/courses\/[^/]+\/(build|save|upload|scorm|preview|learners|checks|sources|review|rule-count|xapi-launch)(\/.*)?$/,
  /^\/admin\/categories$/,
  /^\/admin\/reviews$/,
  /^\/admin\/reports(\/integrity)?$/,
  /^\/admin\/learning-records$/,
  /^\/admin\/progress-resets$/,
  /^\/admin\/help-requests(\/[^/]+)?$/,
];

/** What a person's page may not do for a demo administrator, by the form's intent. */
const PERSON_REFUSED: Record<string, string> = {
  delete: "people can't be deleted.",
  link: "sign-in links aren't sent from here.",
  type: "user types can't be changed.",
};

/** Downloads that hold personal data, refused even though the pages that offer them open. */
const PERSONAL_DOWNLOADS: RegExp[] = [
  /^\/admin\/people\/export$/,
  /^\/admin\/people\/[^/]+\/file$/,
  /^\/admin\/groups\/export$/,
  /^\/admin\/reports\/file$/,
  /^\/admin\/learning-records\/file$/,
  /^\/admin\/notifications\/file$/,
  /^\/admin\/progress-resets\/file$/,
  /^\/admin\/terms\/acceptances$/,
  /^\/admin\/purchases\/file$/,
];

/** True for a path whose form posts need their intent read to decide (a person's page). */
export const needsIntent = (pathname: string) => /^\/admin\/people\/[^/]+$/.test(pathname);

/**
 * Why a demo administrator's request is refused, or null when it may go ahead. `intent` is the form's intent for
 * a person's page (see needsIntent), and empty otherwise.
 */
export function demoRefusal(method: string, pathname: string, intent = ""): string | null {
  const path = pathname.replace(/\.data$/, "").replace(/\/$/, "") || "/";
  // Downloads of people's details, whether the page asks for them by link or by form.
  if (PERSONAL_DOWNLOADS.some((p) => p.test(path)))
    return refuse("files of people's details can't be downloaded.");
  if (method === "GET" || method === "HEAD") return null;
  if (!MAY_CHANGE.some((p) => p.test(path))) {
    if (/^\/admin\/(courses\/[^/]+\/(claude|drafts)|claude|ai)(\/|$)/.test(path))
      return refuse("Claude and AI can't be used.");
    return refuse("settings can't be changed. You can try courses, groups and learners.");
  }
  if (needsIntent(path) && Object.hasOwn(PERSON_REFUSED, intent))
    return refuse(PERSON_REFUSED[intent] as string);
  return null;
}

/** The note at the top of every administration page for a demo administrator. */
export const DEMO_NOTE =
  "This is a demonstration site. Try courses, groups and learners as you like: everything goes back to the examples at 3am UK time each night. Settings can't be changed, no emails are sent and nobody can be deleted.";

/** The hour, UK time, of the nightly reset. */
export const RESET_HOUR = 3;

/** True for the scheduled run that resets a demonstration site: the one on the hour at 3am UK time. */
export function isResetTime(at: Date): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return n("hour") === RESET_HOUR && n("minute") === 0;
}
