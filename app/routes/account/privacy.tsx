import { Link, useNavigation } from "react-router";
import { secondaryButton } from "~/components/forms";
import { accountTile } from "~/components/learner-tiles";
import { AskFirst } from "~/components/popup";
import type { FrameHandle } from "~/lib/frame";
import { acceptancesOf, currentVersion, openRequest, requestDeletion } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/privacy";

export const handle: FrameHandle = { title: "Privacy and my data", frame: { title: "heading" } };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Privacy and my data" }];
}

/** What a person has agreed to, a download of their data, and a request to delete their account. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const agreed = await acceptancesOf(services.db, me.id);
  const latest = new Map<string, (typeof agreed)[number]>();
  for (const a of agreed) if (!latest.has(a.doc)) latest.set(a.doc, a);
  const current = {
    terms: (await currentVersion(services.db, "terms"))?.version ?? null,
    privacy: (await currentVersion(services.db, "privacy"))?.version ?? null,
  };
  return { agreed: [...latest.values()], current, request: await openRequest(services.db, me.id) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const r = await requestDeletion(services.db, me.id);
  return { message: r.message };
}

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

export default function Privacy({ loaderData, actionData }: Route.ComponentProps) {
  const { agreed, current, request } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {actionData?.message && (
        <p role="status" className="k-note k-note-ok">
          {actionData.message}
        </p>
      )}
      <section aria-labelledby="agreed-h" className={accountTile}>
        <h2 id="agreed-h" className="k-dth">
          What you have agreed to
        </h2>
        {agreed.length === 0 ? (
          <p>Nothing yet: this site has not published its terms or privacy notice.</p>
        ) : (
          <table className="k-acc-table">
            <caption className="sr-only">The terms and privacy notice you have agreed to</caption>
            <thead>
              <tr>
                <th scope="col">Document</th>
                <th scope="col">Version</th>
                <th scope="col">When</th>
                <th scope="col">
                  <span className="sr-only">Read</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {agreed.map((a) => (
                <tr key={a.doc}>
                  <td>{a.label}</td>
                  <td>
                    {a.version}
                    {current[a.doc] === a.version ? " (current)" : ""}
                  </td>
                  <td>{when(a.acceptedAt)}</td>
                  <td>
                    <a href={a.doc === "terms" ? "/terms" : "/privacy"}>
                      Read<span className="sr-only"> the {a.label.toLowerCase()}</span>
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-labelledby="data-h" className={accountTile}>
        <h2 id="data-h" className="k-dth">
          Your data
        </h2>
        <p>
          Download everything this site holds about you: your account, groups, sign-ins, learning, answers,
          certificates and emails.
        </p>
        <a href="/account/privacy/data" className={secondaryButton}>
          Download my data
        </a>
        <p className="k-acc-small">
          Questions about your data? <Link to="/help">Help</Link> says who to contact.
        </p>
      </section>
      <section aria-labelledby="delete-h" className={accountTile}>
        <h2 id="delete-h" className="k-dth">
          Delete my account
        </h2>
        {request ? (
          <p>
            You asked for your account to be deleted on {when(request.requestedAt)}. An administrator will
            contact you to confirm.
          </p>
        ) : (
          <>
            <p>
              Ask for your account to be deleted. An administrator will contact you to confirm. Your
              certificates are deleted with it, so download any you want to keep first.
            </p>
            <AskFirst
              label="Ask for my account to be deleted"
              openerClassName={`${secondaryButton} text-(--badt)!`}
              disabled={busy}
              title="Ask for your account to be deleted?"
              says="The request goes to an administrator, who will contact you to confirm. You can't take it back from here."
              confirm="Ask for deletion"
            />
          </>
        )}
      </section>
    </>
  );
}
