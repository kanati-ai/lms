import { data, Link } from "react-router";
import { HelpThread, STATUS_WORDS } from "~/components/help-thread";
import { RoutePopup } from "~/components/route-popup";
import { replyToRequest, requestById } from "~/server/help-requests.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/my-request";

// It opens over Help (app/routes.ts), whose top bar stays: this page names no title of its own.

export function meta() {
  return [{ title: "Your question" }];
}

/**
 * A learner's own help request and its replies (docs/features/learner-journey.md, section 10), in the shared pop-up
 * over Help, at its own address: a reply email's link opens Help with the question open.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const r = await requestById(services.db, params.requestId);
  if (!r || r.userId !== user.id) throw data("That question could not be found.", { status: 404 });
  return { r };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const r = await requestById(services.db, params.requestId);
  if (!r || r.userId !== user.id) throw data("That question could not be found.", { status: 404 });
  const form = await request.formData();
  const res = await replyToRequest(
    services.db,
    user,
    r.id,
    String(form.get("message") ?? ""),
    services.siteName,
    "ask",
  );
  return data(res, { status: res.ok ? 200 : 400 });
}

export default function MyRequest({ loaderData: { r }, actionData }: Route.ComponentProps) {
  return (
    <RoutePopup
      title="Your question"
      back="/help"
      intro={
        <p data-my-request="">
          {STATUS_WORDS[r.status]}
          {r.place ? ` · Asked from ${r.place}` : ""}
          {r.path ? (
            <>
              {" "}
              · <Link to={r.path}>Go back there</Link>
            </>
          ) : null}
        </p>
      }
    >
      <HelpThread
        r={r}
        replyLabel="Add to your question"
        message={actionData?.message}
        ok={actionData?.ok}
        inPopup
      />
    </RoutePopup>
  );
}
