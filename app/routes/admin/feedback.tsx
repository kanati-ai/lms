import { data, Form, useLocation, useNavigation } from "react-router";
import { type ReportRow, TONE } from "~/components/feedback-parts";
import { CardHead, PhoneHead, Tag } from "~/components/kanati";
import {
  type ListColumn,
  onePanel,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelNone,
  PanelText,
  SelectTable,
  useOpenWhenChosen,
} from "~/components/list-parts";
import {
  FEEDBACK_EMAIL,
  KIND_LABELS,
  KIND_SHORT,
  KINDS,
  MAX_PICTURE_BYTES,
  STATUS_WORDS,
} from "~/config/feedback";
import type { FrameHandle } from "~/lib/frame";
import { oneChosen, rowsRevalidate } from "~/lib/list-selection";
import { requireStaff } from "~/server/admin.server";
import { buildReport, keepReport, pagePath, reportRows, sendReport } from "~/server/feedback.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/feedback";

/**
 * Send feedback to Kanati (decision 35; docs/features/send-feedback.md): any member of staff tells Kanati about a
 * bug, a problem or an idea. The page lists exactly what goes with their words; nothing else leaves the site.
 */

type Loaded = Awaited<ReturnType<typeof loader>>;

// The right panel shows, in full, something the person sent, chosen in Your feedback.
export const handle: FrameHandle<Loaded> = {
  title: "Send feedback to Kanati",
  guides: ["ADM-HLP-QA-01"],
  frame: {
    title: "heading",
    sub: () => "Bugs, problems and ideas, straight to the people who build Kanati LMS",
    panel: (l, at) =>
      l
        ? onePanel({
            label: "What you sent",
            path: "/admin/feedback",
            search: at.search,
            content: <SentPanel rows={l.rows} />,
          })
        : undefined,
  },
};

/** Everything the person sent is in the loader's data: choosing one does not fetch it again. */
export const shouldRevalidate = rowsRevalidate;

export function meta() {
  return [{ title: "Send feedback to Kanati | Administration" }];
}

const siteHost = (request: Request) => new URL(request.url).host;

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request);
  const url = new URL(request.url);
  return {
    off: !services.feedback || services.feedback.off,
    email: user.email,
    site: siteHost(request),
    version: services.appVersion,
    // The page they came from: its address on this site only, never another site and never its query.
    page: pagePath(url.searchParams.get("from") ?? request.headers.get("Referer"), url.origin),
    browser: request.headers.get("User-Agent") ?? "",
    rows: await reportRows(services, user.id),
  };
}

type Result =
  | { sent: true; reference: string; replyTo: string | null }
  | { sent: false; errors?: Record<string, string>; message?: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request);
  if (!services.feedback || services.feedback.off)
    return data<Result>(
      { sent: false, message: `Feedback is switched off here. Email ${FEEDBACK_EMAIL}.` },
      409,
    );
  const form = await request.formData();
  const picture = form.get("picture");
  const reply = form.get("reply") === "yes";
  const built = await buildReport(
    {
      kind: String(form.get("kind") ?? ""),
      message: String(form.get("message") ?? ""),
      reply,
      email: user.email,
      page: pagePath(String(form.get("page") ?? ""), new URL(request.url).origin),
      browser: request.headers.get("User-Agent") ?? "",
      picture: picture instanceof File ? picture : null,
    },
    { host: siteHost(request), version: services.appVersion },
  );
  if (!built.ok) return data<Result>({ sent: false, errors: built.errors }, 400);
  const r = await sendReport(built.report, services.feedback);
  if (!r.ok) return data<Result>({ sent: false, message: r.message }, 502);
  await keepReport(services.db, services.secret, user.id, built.report, r);
  return data<Result>({ sent: true, reference: r.reference, replyTo: reply ? user.email : null });
}

export default function Feedback({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const result = actionData as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const errors = result && !result.sent ? (result.errors ?? {}) : {};
  const err = (k: string) =>
    errors[k] ? (
      <p id={`${k}-error`} className="k-err">
        {errors[k]}
      </p>
    ) : null;

  if (result?.sent)
    return (
      <div className="k-page mx-auto max-w-3xl space-y-3">
        <PhoneHead title="Send feedback to Kanati" />
        <div role="status" className="k-card">
          <div className="k-cb space-y-2 pt-4">
            <p className="font-semibold">Sent. Thank you.</p>
            <p>
              Your reference is <strong className="font-mono">{result.reference}</strong>.
              {result.replyTo
                ? ` Kanati will reply to ${result.replyTo}, and a copy of what you sent is on its way there.`
                : " You asked for no reply, so keep the reference if you want to mention it later."}
            </p>
            <a href="/admin/feedback" className="k-lnk inline-block min-h-11 pt-2">
              Send something else
            </a>
          </div>
        </div>
        <Yours rows={d.rows} />
      </div>
    );

  return (
    <div className="k-page mx-auto max-w-3xl space-y-3">
      <PhoneHead title="Send feedback to Kanati" />
      {d.off ? (
        <div className="k-card">
          <div className="k-cb pt-4">
            <p>
              Sending feedback from this site is switched off by its hosting. Email Kanati at{" "}
              <strong className="select-all">{FEEDBACK_EMAIL}</strong> instead, with the version ({d.version})
              and what happened.
            </p>
          </div>
        </div>
      ) : (
        <Form method="post" encType="multipart/form-data" className="space-y-3" noValidate>
          {result && !result.sent && result.message && (
            <p role="alert" className="k-note k-note-bad">
              {result.message}
            </p>
          )}
          <fieldset className="k-card">
            <legend className="k-ct float-left w-full px-[18px] pt-[15px] pb-2">What is it?</legend>
            <div className="k-cb clear-left space-y-1">
              {KINDS.map((k, i) => (
                <label key={k} className="flex min-h-11 items-center gap-3">
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    defaultChecked={i === 0}
                    className="k-check"
                    aria-describedby={errors.kind ? "kind-error" : undefined}
                  />
                  <span>{KIND_LABELS[k]}</span>
                </label>
              ))}
              {err("kind")}
            </div>
          </fieldset>
          <section aria-labelledby="words-h" className="k-card">
            <CardHead id="words-h" title="Tell us" />
            <div className="k-cb space-y-3">
              <div className="space-y-1">
                <label htmlFor="message" className="k-label">
                  What happened, or what would you like?
                </label>
                <textarea
                  id="message"
                  name="message"
                  rows={7}
                  maxLength={5000}
                  required
                  aria-invalid={errors.message ? true : undefined}
                  aria-describedby={errors.message ? "message-error message-help" : "message-help"}
                  className="k-field leading-relaxed"
                />
                <p id="message-help" className="k-hint">
                  For a bug, say what you did, what you expected and what happened instead. Please don't
                  include learners' personal details.
                </p>
                {err("message")}
              </div>
              <div className="space-y-1">
                <label htmlFor="page" className="k-label">
                  Which page is it about? (optional)
                </label>
                <input
                  id="page"
                  name="page"
                  defaultValue={d.page}
                  className="k-field"
                  placeholder="/admin/people"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="picture" className="k-label">
                  Add a screenshot (optional)
                </label>
                <input
                  id="picture"
                  name="picture"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="k-file block"
                  aria-invalid={errors.picture ? true : undefined}
                  aria-describedby={errors.picture ? "picture-error picture-help" : "picture-help"}
                />
                <p id="picture-help" className="k-hint">
                  A picture up to {(MAX_PICTURE_BYTES / 1_000_000).toFixed(1)} MB. Check it shows nothing
                  private.
                </p>
                {err("picture")}
              </div>
              <label className="flex min-h-11 items-start gap-3">
                <input type="checkbox" name="reply" value="yes" defaultChecked className="k-check mt-0.5" />
                <span className="min-w-0">
                  Kanati can reply to me at <strong className="[overflow-wrap:anywhere]">{d.email}</strong>
                </span>
              </label>
            </div>
          </section>
          <section aria-labelledby="sent-h" className="k-card">
            <CardHead id="sent-h" title="What goes with your message" />
            <div className="k-cb">
              <ul className="list-disc space-y-1 pl-5 text-sm">
                <li>What it is, your words, the page and the screenshot, if you add them</li>
                <li>Your email address, only if you tick the box above</li>
                <li>
                  This site's address: <span className="font-mono">{d.site}</span>
                </li>
                <li>
                  The version of Kanati LMS: <span className="font-mono">{d.version}</span>
                </li>
                <li>
                  Your browser: <span className="break-all">{d.browser || "not known"}</span>
                </li>
              </ul>
              <p className="k-hint pt-2">
                Nothing else from the site is sent: no learners, courses or settings. It goes to Kanati at{" "}
                {FEEDBACK_EMAIL}.
              </p>
            </div>
          </section>
          <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
            {busy ? "Sending…" : "Send to Kanati"}
          </button>
        </Form>
      )}
      <Yours rows={d.rows} />
    </div>
  );
}

/** The right panel: what the person sent, in full, and Kanati's reply. */
function SentPanel({ rows }: { rows: ReportRow[] }) {
  const location = useLocation();
  const r = rows.find((x) => x.id === oneChosen(location.search));
  if (!r)
    return (
      <PanelBody>
        <PanelNone>Choose something you sent to read it in full here.</PanelNone>
      </PanelBody>
    );
  return (
    <PanelBody>
      <PanelHead
        title={<span className="font-mono">{r.reference}</span>}
        sub={`${KIND_SHORT[r.kind]}, ${r.when}`}
      />
      <PanelFacts
        facts={[
          { name: "Status", value: <Tag tone={TONE[r.status]}>{STATUS_WORDS[r.status]}</Tag> },
          { name: "Kind", value: KIND_LABELS[r.kind] },
        ]}
      />
      <h4 className="k-sp-cap">Your words</h4>
      <PanelText>{r.message}</PanelText>
      <h4 className="k-sp-cap">Kanati's reply</h4>
      <PanelText>{r.note || <span className="k-dim">None yet.</span>}</PanelText>
    </PanelBody>
  );
}

/** Everything the person has sent, newest first; choosing one shows it in full in the panel. */
function Yours({ rows }: { rows: ReportRow[] }) {
  const location = useLocation();
  useOpenWhenChosen(rows.find((x) => x.id === oneChosen(location.search))?.id);
  const listed = rows.map((r) => ({ ...r, name: r.reference }));
  const columns: ListColumn<(typeof listed)[number]>[] = [
    { header: "Reference", main: true, cell: () => null },
    { header: "What", cell: (r) => KIND_SHORT[r.kind] },
    {
      header: "Your words",
      wide: true,
      cell: (r) => <span className="line-clamp-1">{r.message}</span>,
    },
    { header: "Sent", cell: (r) => r.when },
    { header: "Status", keep: true, cell: (r) => <Tag tone={TONE[r.status]}>{STATUS_WORDS[r.status]}</Tag> },
  ];
  return (
    <section id="yours" aria-labelledby="yours-h" className="k-card k-tablecard max-[699px]:scroll-mt-20">
      <CardHead
        id="yours-h"
        title="Your feedback"
        sub="Everything you've sent, newest first, and how Kanati says it stands. Choose one to read it in full."
      />
      <SelectTable
        caption="Your feedback, newest first"
        one="report"
        pick={false}
        rows={listed}
        total={listed.length}
        columns={columns}
        sort={{ by: "", down: false }}
        second={(r) => `${KIND_SHORT[r.kind]} · ${r.when}`}
        empty={<span>Nothing sent yet. What you send is listed here, with how it stands.</span>}
      />
    </section>
  );
}
