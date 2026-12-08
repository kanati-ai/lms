import * as z from "zod";
import { hostProblem } from "./addresses";

/**
 * Webhooks' part of the configuration model (decision 45): the other systems this site tells, by an HTTPS POST,
 * when something happens. Shared by the server and the pages, so it holds no secrets and reads nothing. Each
 * webhook's signing secret is kept apart, encrypted (app/integrations/webhooks/secrets.server.ts), and never
 * appears here.
 */

/** The events a webhook can be sent, in the order the form lists them, each with its words for administrators. */
export const EVENTS = {
  "enrolment.created": "Someone is enrolled on a course",
  "course.completed": "Someone completes a course",
  "course.passed": "Someone passes a course's final exam",
  "course.failed": "Someone fails an attempt at a course's final exam",
  "certificate.issued": "A certificate is issued",
  "certificate.expiring": "A certificate is about to expire",
  "purchase.paid": "Someone pays for a course",
  "purchase.refunded": "A payment for a course is refunded",
  "person.created": "A person's account is made",
  "person.deleted": "A person is deleted",
} as const;
export type EventType = keyof typeof EVENTS;
export const EVENT_TYPES = Object.keys(EVENTS) as EventType[];

/** The test event, sent only by "Send a test event"; nobody subscribes to it. */
export const TEST_EVENT = "webhook.test";

/** The version of every event's body. A change that would break a receiver comes as a new event beside the old. */
export const EVENT_VERSION = 1;

/** The most webhooks a site can have. */
export const MOST_WEBHOOKS = 20;

/**
 * When each try after the first is made, in seconds after the try before it: the Standard Webhooks
 * specification's suggested schedule, as far as its 14-hour step, so the last of eight tries is about 31½ hours
 * after the first. Each wait has up to a tenth added at random, so receivers that come back are not all sent to at
 * once.
 */
export const RETRY_AFTER_SECONDS = [5, 5 * 60, 30 * 60, 2 * 3600, 5 * 3600, 10 * 3600, 14 * 3600] as const;
/** After failing for this long without one success, a webhook switches itself off. */
export const SWITCH_OFF_AFTER_DAYS = 3;
/** How long a send may take, from connecting to the answer. */
export const TIMEOUT_SECONDS = 10;
/** The most of a receiver's answer the site reads before closing the connection; the rest is never read. */
export const MOST_ANSWER_BYTES = 1024;
/** The most sends to one webhook in a minute; more wait for the next minute. */
export const SENDS_PER_MINUTE = 120;
/** How long a replaced signing secret still signs messages beside the new one. */
export const OLD_SECRET_HOURS = 24;
/** How long the delivery log, and the messages it lists, are kept. */
export const LOG_DAYS = 30;

/**
 * Said when an address isn't on the public internet. The site never sends there, so a webhook can't be used to
 * reach this computer or a private network behind it (server-side request forgery; ASVS 4.0.3 V5.2.6 and V12.6.1).
 */
export const PUBLIC_ONLY =
  "That address isn't on the public internet, so this site won't send to it: it leads to this computer or a private network. Ask whoever runs the other system for its address on the internet, starting https://.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hasControl = (v: string) => [...v].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);

/**
 * Why an address can't be a webhook's, or null. https only, with no user name, password or #, to a name or
 * address on the public internet. Plain http is accepted for this computer only, for a stand-in receiver in the
 * tests; the site sends to such an address only while its own address is on this computer too
 * (app/integrations/webhooks/deliver.server.ts). Where the name leads is checked again at every send, after it is
 * looked up.
 */
export function urlProblem(value: string, o: { local?: boolean } = {}): string | null {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return "Enter the receiving address, starting https://.";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "The receiving address must start https://.";
  if (u.username || u.password || u.hash) return "Enter the address without a user name, password or #.";
  const host = hostProblem(u.hostname);
  // This computer: only a plain http stand-in receiver, for the tests, and only while the site itself runs on this
  // computer. Anything else on this computer (https://127.0.0.1, say) is refused even then, as on a live site.
  if (host === "loopback") return o.local !== false && u.protocol === "http:" ? null : PUBLIC_ONLY;
  if (u.protocol !== "https:") return "The receiving address must start https://.";
  if (host) return PUBLIC_ONLY;
  return null;
}

const text = (max: number, empty: string) =>
  z
    .string(empty)
    .trim()
    .min(1, empty)
    .max(max, `Keep it under ${max} characters.`)
    .refine((v) => !hasControl(v), "Control characters are not allowed.");

export const webhookSchema = z
  .object({
    id: z.string().regex(UUID, "That webhook could not be found."),
    name: text(80, "Enter a name for the webhook."),
    url: z
      .string("Enter the receiving address.")
      .trim()
      .min(1, "Enter the receiving address, starting https://.")
      .max(2000, "Keep the address under 2000 characters."),
    events: z
      .array(z.enum(EVENT_TYPES as [EventType, ...EventType[]], "Choose events from the list."))
      .min(1, "Choose at least one event to send.")
      .max(EVENT_TYPES.length),
    on: z.boolean().default(false),
  })
  .superRefine((w, ctx) => {
    const p = urlProblem(w.url);
    if (p) ctx.addIssue({ code: "custom", path: ["url"], message: p });
    if (new Set(w.events).size !== w.events.length)
      ctx.addIssue({ code: "custom", path: ["events"], message: "An event is chosen twice." });
  });
export type Webhook = z.infer<typeof webhookSchema>;

export const webhooksSchema = z
  .object({
    webhooks: z
      .array(webhookSchema)
      .max(MOST_WEBHOOKS, `A site can have at most ${MOST_WEBHOOKS} webhooks.`)
      .default([]),
  })
  .superRefine((s, ctx) => {
    if (new Set(s.webhooks.map((w) => w.id)).size !== s.webhooks.length)
      ctx.addIssue({ code: "custom", path: ["webhooks"], message: "Two webhooks share an id." });
  });
export type WebhooksSettings = z.infer<typeof webhooksSchema>;

export const defaultWebhooks = (): WebhooksSettings => ({ webhooks: [] });

/** The section's one field, for Preview the change and Change history. */
export const webhooksLabels = { webhooks: "Webhooks" } as const;

/** The events a system is told about, in the form's own words: "someone completes a course or a person is deleted". */
export function eventWords(events: readonly string[]): string {
  const words = events.map((e) => {
    const w: string = EVENTS[e as EventType] ?? e;
    return w.charAt(0).toLowerCase() + w.slice(1);
  });
  if (words.length === 0) return "nothing happens (no events are chosen)";
  return words.length === 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;
}

/**
 * A change to the systems this site tells, as full sentences in the page's own words, for Check this change before
 * saving it and for Change history.
 */
export function describeWebhooksChange(before: WebhooksSettings, after: WebhooksSettings): string[] {
  const lines: string[] = [];
  for (const a of after.webhooks) {
    const b = before.webhooks.find((x) => x.id === a.id);
    if (!b) {
      lines.push(
        `${a.name} is added, switched ${a.on ? "on" : "off"}. It is told when ${eventWords(a.events)}, at ${a.url}.`,
      );
      continue;
    }
    if (b.name !== a.name) lines.push(`${b.name} is renamed ${a.name}.`);
    if (b.url !== a.url) lines.push(`${a.name}'s messages go to ${a.url} instead of ${b.url}.`);
    if (b.events.join() !== a.events.join())
      lines.push(`${a.name} is told when ${eventWords(a.events)}, instead of when ${eventWords(b.events)}.`);
    if (b.on !== a.on)
      lines.push(
        a.on
          ? `${a.name} is switched on: it starts being told when these things happen.`
          : `${a.name} is switched off: it stops being told when things happen here.`,
      );
  }
  for (const b of before.webhooks)
    if (!after.webhooks.some((a) => a.id === b.id))
      lines.push(
        `${b.name} is removed, with its signing secret and delivery log. Undo brings back its settings but not its secret: make a new one before switching it on again.`,
      );
  return lines.length ? lines : ["Nothing visible changes."];
}

/** What Preview the change shows and Save sends back. */
export type PreviewData = {
  lines: string[];
  /** The webhooks after the change, sent back with Save. */
  after: string;
  /** The section's fingerprint before the change, so a change saved meanwhile isn't overwritten. */
  since: string;
  /** The webhook the change is about. */
  webhookId: string;
  /** True when Save will make a signing secret for a new webhook. */
  makesSecret: boolean;
};

/** Where each webhook's settings and delivery log are. */
export const WEBHOOKS_TAB = "/admin/integrations/webhooks";
export const webhookPath = (id: string) => `${WEBHOOKS_TAB}/${id}`;
