/**
 * Send feedback to Kanati (decision 35; docs/features/send-feedback.md): a bug, a problem or an idea from a site's
 * staff, with the few details listed on the page and nothing else from the site.
 */

import { and, desc, eq } from "drizzle-orm";
import {
  FEEDBACK_EMAIL,
  FEEDBACK_URL,
  type FeedbackKind,
  type FeedbackStatus,
  KINDS,
  MAX_PICTURE_BYTES,
  statusOf,
} from "~/config/feedback";
import { whenWords } from "~/config/when";
import { feedbackReports } from "~/db/schema";
import { decryptText, encryptText } from "~/server/crypto.server";
import type { Database } from "~/server/db";

export { FEEDBACK_EMAIL, FEEDBACK_URL, KINDS, MAX_PICTURE_BYTES };

const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export type FeedbackHost = { off: boolean; url: string };

/** Where feedback goes as the hosting sets it: KANATI_FEEDBACK=off switches it off, KANATI_FEEDBACK_URL redirects it. */
export const feedbackHost = (env: {
  KANATI_FEEDBACK?: string | undefined;
  KANATI_FEEDBACK_URL?: string | undefined;
}): FeedbackHost => ({
  off: env.KANATI_FEEDBACK?.trim().toLowerCase() === "off",
  url: env.KANATI_FEEDBACK_URL?.trim() || FEEDBACK_URL,
});

/** Exactly what is sent: these fields and no others. */
export type FeedbackReport = {
  feedback: 1;
  source: "site";
  kind: FeedbackKind;
  message: string;
  email: string;
  site: string;
  version: string;
  page: string;
  browser: string;
  screenshot?: string;
};

export type FeedbackInput = {
  kind: string;
  message: string;
  reply: boolean;
  email: string;
  page: string;
  browser: string;
  picture: File | null;
};

/** A page address on this site only, without its query: the address bar's path, never another site. */
export function pagePath(raw: string | null | undefined, origin: string): string {
  if (!raw) return "";
  try {
    const u = new URL(raw, origin);
    return u.origin === new URL(origin).origin ? u.pathname.slice(0, 300) : "";
  } catch {
    return "";
  }
}

async function dataUrl(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${file.type};base64,${btoa(binary)}`;
}

/** The report, or the problems with what was filled in. */
export async function buildReport(
  input: FeedbackInput,
  site: { host: string; version: string },
): Promise<{ ok: true; report: FeedbackReport } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const kind = KINDS.find((k) => k === input.kind);
  if (!kind) errors.kind = "Choose bug, problem or idea.";
  const message = input.message.trim();
  if (message.length < 3)
    errors.message = "Enter a short description of what happened or what you would like.";
  if (message.length > 5_000) errors.message = "Keep it under 5,000 characters.";
  const picture = input.picture && input.picture.size > 0 ? input.picture : null;
  if (picture && !PICTURE_TYPES.includes(picture.type))
    errors.picture = "Add a picture (PNG, JPEG, WebP or GIF), or leave it out.";
  else if (picture && picture.size > MAX_PICTURE_BYTES)
    errors.picture =
      "That picture is too large. Use one under 1.7 MB, such as a screenshot of part of the screen.";
  if (Object.keys(errors).length > 0 || !kind) return { ok: false, errors };
  return {
    ok: true,
    report: {
      feedback: 1,
      source: "site",
      kind,
      message,
      email: input.reply ? input.email : "",
      site: site.host,
      version: site.version,
      page: input.page,
      browser: input.browser.slice(0, 300),
      ...(picture ? { screenshot: await dataUrl(picture) } : {}),
    },
  };
}

/** Sends it to Kanati. A reference number (and its check code) when Kanati took it; otherwise what went wrong. */
export async function sendReport(
  report: FeedbackReport,
  host: FeedbackHost,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true; reference: string; check: string | null } | { ok: false; message: string }> {
  const fallback = `Kanati's feedback service couldn't be reached. Your words are still here: try again, or email them to ${FEEDBACK_EMAIL}.`;
  try {
    const res = await fetcher(host.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      reference?: string;
      check?: string;
      error?: string;
    };
    if (res.ok && body.reference)
      return {
        ok: true,
        reference: body.reference.slice(0, 40),
        check: typeof body.check === "string" ? body.check.slice(0, 64) : null,
      };
    return { ok: false, message: body.error ? `Kanati couldn't take it: ${body.error}` : fallback };
  } catch {
    return { ok: false, message: fallback };
  }
}

/** Keeps what was sent for the person who sent it, so they can see it and how it stands. */
export async function keepReport(
  db: Database,
  siteSecret: string,
  userId: string,
  report: FeedbackReport,
  sent: { reference: string; check: string | null },
): Promise<void> {
  await db.insert(feedbackReports).values({
    userId,
    reference: sent.reference,
    kind: report.kind,
    message: report.message,
    page: report.page,
    check: sent.check ? await encryptText(siteSecret, sent.check, "feedback-check") : null,
  });
}

export type KeptReport = {
  id: string;
  reference: string;
  kind: FeedbackKind;
  message: string;
  page: string;
  status: FeedbackStatus;
  note: string | null;
  createdAt: Date;
};

/** Kanati is asked again at most this often for the same report. */
const RECHECK_MS = 5 * 60_000;

/** Where to ask how reports stand: beside the address reports go to. */
export const statusAddress = (host: FeedbackHost) => `${host.url.replace(/\/+$/, "")}/status`;

/**
 * The person's own reports, newest first, with Kanati's latest status. Reports not checked for five minutes are
 * checked first, in one short request; if Kanati can't be reached, the last status known is shown.
 */
export async function myReports(
  db: Database,
  siteSecret: string,
  userId: string,
  host: FeedbackHost | undefined,
  opts: { limit?: number; fetcher?: typeof fetch; now?: Date } = {},
): Promise<KeptReport[]> {
  const rows = await db
    .select()
    .from(feedbackReports)
    .where(eq(feedbackReports.userId, userId))
    .orderBy(desc(feedbackReports.createdAt))
    .limit(opts.limit ?? 50);
  const now = opts.now ?? new Date();
  const due = rows.filter(
    (r) => r.check && (!r.statusCheckedAt || now.getTime() - r.statusCheckedAt.getTime() > RECHECK_MS),
  );
  if (host && !host.off && due.length > 0) {
    const asked = (
      await Promise.all(
        due.map(async (r) => ({
          row: r,
          check: await decryptText(siteSecret, r.check ?? "", "feedback-check"),
        })),
      )
    ).filter((a): a is { row: (typeof rows)[number]; check: string } => Boolean(a.check));
    try {
      const res = await (opts.fetcher ?? fetch)(statusAddress(host), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: asked.map((a) => ({ reference: a.row.reference, check: a.check })) }),
        signal: AbortSignal.timeout(4_000),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          items?: { reference?: string; status?: string; note?: string | null }[];
        };
        for (const a of asked) {
          const got = body.items?.find((i) => i.reference === a.row.reference);
          const status = got ? statusOf(got.status) : a.row.status;
          const note = got ? (typeof got.note === "string" ? got.note.slice(0, 2_000) : null) : a.row.note;
          await db
            .update(feedbackReports)
            .set({ status, note, statusCheckedAt: now })
            .where(and(eq(feedbackReports.id, a.row.id), eq(feedbackReports.userId, userId)));
          a.row.status = status;
          a.row.note = note;
        }
      }
    } catch {
      // Kanati can't be reached just now: the last status known is shown.
    }
  }
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    kind: KINDS.find((k) => k === r.kind) ?? "idea",
    message: r.message,
    page: r.page,
    status: statusOf(r.status),
    note: r.note,
    createdAt: r.createdAt,
  }));
}

/** The person's reports as the pages show them, with the date in words. */
export async function reportRows(
  services: { db: Database; secret: string; feedback?: FeedbackHost },
  userId: string,
  limit?: number,
) {
  const now = new Date();
  const rows = await myReports(services.db, services.secret, userId, services.feedback, { limit });
  return rows.map(({ createdAt, page: _page, ...r }) => ({ ...r, when: whenWords(createdAt, now) }));
}
