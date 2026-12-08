import { data, Form, redirect, useNavigation } from "react-router";
import { CourseText } from "~/components/course-text";
import { isOwnPath } from "~/config/next";
import { DOC_ACTION, isDoc } from "~/config/policies";
import { loadSettings } from "~/config/store.server";
import { accept, outstanding } from "~/server/policies.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/consent";

export const handle = { bareLayout: true };

export function meta() {
  return [{ title: "Before you carry on" }];
}

// Only a page on this site (security review M3): the shared check, which also refuses backslashes and control characters.
const safeNext = (v: string | null) => (v && isOwnPath(v) ? v : "/home");

/** Asks for the terms of use and privacy notice before anything else, until they are up to date. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const due = await outstanding(services.db, me.id);
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  if (due.length === 0) throw redirect(next);
  return { due, next, siteName: (await loadSettings(services.db, services.siteName)).site.name };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const form = await request.formData();
  const ticked = form
    .getAll("accept")
    .map(String)
    .map((v) => v.split(":"))
    .filter(([doc]) => isDoc(doc))
    .map(([doc, version]) => ({ doc: doc as "terms" | "privacy", version: Number(version) }));
  const r = await accept(services.db, me.id, ticked);
  if (!r.ok) return data({ message: r.message }, { status: 400 });
  throw redirect(safeNext(String(form.get("next") ?? "")));
}

export default function Consent({ loaderData, actionData }: Route.ComponentProps) {
  const { due, next, siteName } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <div className="k-plain k-solo">
      <div className="k-solo-card wide space-y-4">
        <p className="k-solo-brand">{siteName}</p>
        <h1>Before you carry on</h1>
        <p className="k-solo-p">
          To use the site, please read and{" "}
          {due.some((d) => d.doc === "terms") ? "accept our terms of use" : ""}
          {due.length === 2 ? ", and " : ""}
          {due.some((d) => d.doc === "privacy") ? "confirm you have read our privacy notice" : ""}.
        </p>
        {due
          .filter((d) => d.changes.length)
          .map((d) => (
            <div key={d.doc} className="k-note k-note-warn">
              <p className="font-semibold">What changed in the {d.label.toLowerCase()}:</p>
              <ul className="list-disc pl-5">
                {d.changes.map((c) => (
                  <li key={c.version}>
                    Version {c.version}: {c.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        {actionData?.message && (
          <p role="alert" className="k-note k-note-bad">
            {actionData.message}
          </p>
        )}
        <Form method="post" className="space-y-3">
          <input type="hidden" name="next" value={next} />
          {due.map((d) => (
            <div key={d.doc} className="space-y-2">
              <details className="k-solo-doc">
                <summary className="min-h-6 cursor-pointer font-semibold">
                  Read the {d.label.toLowerCase()} (version {d.version})
                </summary>
                <div className="mt-2 max-h-80 overflow-y-auto">
                  <CourseText text={d.body} />
                </div>
              </details>
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  name="accept"
                  value={`${d.doc}:${d.version}`}
                  required
                  className="k-check"
                />
                {DOC_ACTION[d.doc]} {d.label.toLowerCase()} (version {d.version})
              </label>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              Continue
            </button>
          </div>
        </Form>
        <Form method="post" reloadDocument action="/account">
          <input type="hidden" name="intent" value="sign-out" />
          <button type="submit" className="k-lnk min-h-11 cursor-pointer">
            Sign out
          </button>
        </Form>
        <p className="k-hint">You can read them again at any time from Privacy and my data.</p>
      </div>
    </div>
  );
}
