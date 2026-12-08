import { Form, useNavigation } from "react-router";
import { primaryButton } from "~/components/forms";
import { accountTile } from "~/components/learner-tiles";
import type { FrameHandle } from "~/lib/frame";
import { preferencesFor, savePreferences } from "~/server/notifications.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/notifications";

export const handle: FrameHandle = { title: "Notification preferences", frame: { title: "heading" } };

export function meta() {
  return [{ title: "Notification preferences" }];
}

/** Which emails a person gets, among those the site lets people turn off (docs/features/notifications-and-email-log.md). */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  return preferencesFor(services.db, user, services.siteName);
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const form = await request.formData();
  const wanted = new Set(form.getAll("on").map(String));
  return savePreferences(services.db, user, wanted, services.siteName);
}

const listed = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

export default function Notifications({ loaderData, actionData }: Route.ComponentProps) {
  const { choices, always } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <p className="k-acc-quiet">Choose which emails you get from us.</p>
      {actionData?.message && (
        <p role="status" className="k-note k-note-ok">
          {actionData.message}
        </p>
      )}
      <Form method="post" className="k-acc-body">
        {choices.length > 0 ? (
          <fieldset className="k-acc-fs">
            <legend className="sr-only">Emails you can turn off</legend>
            <div className={accountTile}>
              {choices.map((c) => (
                <label key={c.key} className="k-acc-row">
                  <span>
                    <b>{c.label}</b>
                    <span className="k-acc-small block">{c.about}</span>
                  </span>
                  <input type="checkbox" name="on" value={c.key} defaultChecked={c.on} className="k-switch" />
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <p className={accountTile}>There are no emails you can turn off at the moment.</p>
        )}
        <p className="k-acc-quiet">You always get {listed(always)}.</p>
        {choices.length > 0 && (
          <p>
            <button type="submit" className={primaryButton} disabled={busy}>
              Save
            </button>
          </p>
        )}
      </Form>
    </>
  );
}
