import { data, Form, Link, useNavigation } from "react-router";
import { DetailPage, DetailSummary, usePageAddress } from "~/components/detail-parts";
import { HelpThread, STATUS_WORDS } from "~/components/help-thread";
import { Avatar, PhoneHead } from "~/components/kanati";
import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { canAnswer, closeRequest, replyToRequest, requestById } from "~/server/help-requests.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/request";

type Loaded = Awaited<ReturnType<typeof loader>>;

/** Close this request, while it is open: in the top bar, and in a phone's own heading. */
function RequestActions({ r }: { r: Loaded["r"] }) {
  const to = usePageAddress();
  const busy = useNavigation().state !== "idle";
  if (r.status === "closed") return null;
  return (
    <Form method="post" action={to} className="k-dp-form">
      <input type="hidden" name="intent" value="close" />
      <button type="submit" className="k-btn k-btn-alt" disabled={busy}>
        Close this request
      </button>
    </Form>
  );
}

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names who asked and where the request
// stands, with Close this request; the reply, the page's main action, is under the messages.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Help request",
  guides: ["ADM-HLP-HT-02"],
  frame: {
    title: "heading",
    name: (l) => (l ? l.r.name || l.r.email : undefined),
    sub: (l) => (l ? STATUS_WORDS[l.r.status] : null),
    actions: (l) => (l ? <RequestActions r={l.r} /> : null),
  },
};
export function meta() {
  return [{ title: "Help request" }];
}

async function load(request: Request, context: Route.LoaderArgs["context"], id: string) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const r = await requestById(services.db, id);
  if (!r || !(await canAnswer(services.db, user, r.userId, services.siteName)))
    throw data("That request could not be found.", { status: 404 });
  return { services, user, r };
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { services, user, r } = await load(request, context, params.requestId);
  const s = await loadSettings(services.db, services.siteName);
  const admin = userTypeOf(user.role, s.userTypes.custom).permissions.includes("people.manage");
  const base = new URL(request.url).pathname.startsWith("/admin") ? "/admin/help-requests" : "/help-requests";
  return { base, r, personLink: admin ? `/admin/people/${r.userId}` : null };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, user, r } = await load(request, context, params.requestId);
  if (user.viewOnly) throw data("Viewing only.", { status: 403 });
  const form = await request.formData();
  if (form.get("intent") === "close") return closeRequest(services.db, user, r.id);
  const res = await replyToRequest(
    services.db,
    user,
    r.id,
    String(form.get("message") ?? ""),
    services.siteName,
    // This page answers the request, even when the person answering is the one who asked.
    "answer",
  );
  return data(res, { status: res.ok ? 200 : 400 });
}

export default function Request({ loaderData: { r, personLink }, actionData }: Route.ComponentProps) {
  return (
    <DetailPage narrow>
      <PhoneHead title={r.name || r.email} sub={STATUS_WORDS[r.status]}>
        <RequestActions r={r} />
      </PhoneHead>
      <DetailSummary
        label="About this request"
        mark={<Avatar name={r.name || r.email} />}
        lines={
          <p>
            {STATUS_WORDS[r.status]}
            {r.place ? ` · Asked from ${r.place}` : ""}
            {r.path ? (
              <>
                {" "}
                · <Link to={r.path}>Open that page</Link>
              </>
            ) : null}
            {personLink ? (
              <>
                {" "}
                · <Link to={personLink}>Their record</Link>
              </>
            ) : null}
          </p>
        }
        facts={[
          { name: "Email", value: r.email },
          { name: "Messages", value: r.messages.length },
        ]}
      />
      <HelpThread r={r} replyLabel="Your reply" message={actionData?.message} ok={actionData?.ok} />
    </DetailPage>
  );
}
