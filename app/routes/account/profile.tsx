import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { FieldInput } from "~/components/field-input";
import { input, primaryButton, secondaryButton } from "~/components/forms";
import { accountTile } from "~/components/learner-tiles";
import { userTypeOf } from "~/config/permissions";
import { activeFields, showValue, valuesFromForm } from "~/config/profile-fields";
import { loadSettings } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { missingRequired, saveFieldValues, valuesFor } from "~/server/profile-fields.server";
import { servicesContext } from "~/server/services";
import { requireUser, SIGNED_OUT_CLEAR } from "~/server/session.server";
import { completeSignUp, needsName } from "~/server/sign-in.server";
import type { Route } from "./+types/profile";

export const handle: FrameHandle = { title: "My profile", frame: { title: "heading" } };

export function meta() {
  return [{ title: "My profile" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const type = userTypeOf(user.role, (await loadSettings(services.db, services.siteName)).userTypes.custom);
  // On phones the left menu is replaced by tabs, so staff reach administration from here.
  const adminLinks = (
    [
      ["/admin/people", "People", "people.manage"],
      ["/admin/groups", "Groups", "groups.manage"],
      ["/admin/courses", "Courses", "courses.manage"],
      ["/admin/reviews", "Reviews", "courses.review"],
      ["/admin/reports", "Reports", "reports.view"],
      ["/admin/settings", "Settings", "settings.manage"],
      ["/admin/audit", "Audit log", "audit.view"],
    ] as const
  )
    .filter(([, , p]) => type.permissions.includes(p))
    .map(([to, label]) => ({ to, label }));
  const profile = await valuesFor(services.db, services.secret, user.id, { personal: true });
  const fields = activeFields(profile.defs)
    .filter((f) => f.fill !== "admin")
    .map((def) => ({ def, value: profile.values[def.key] ?? "" }));
  const complete = new URL(request.url).searchParams.get("complete") === "1";
  const missing = complete
    ? [
        ...((await needsName(services.db, user.id)) ? ["your name"] : []),
        ...(await missingRequired(services.db, services.secret, user.id)).map((f) => f.label),
      ]
    : [];
  return { user, roleLabel: type.label, staff: type.permissions.length > 0, adminLinks, fields, missing };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  if (form.get("intent") === "fields") {
    const user = await requireUser(services, request);
    const defs = (await valuesFor(services.db, services.secret, user.id, { personal: false })).defs;
    const r = await saveFieldValues(
      services.db,
      services.secret,
      { id: user.id, kind: "person" },
      user.id,
      valuesFromForm(form, defs),
      (f) => f.fill === "person",
    );
    if (!r.ok)
      return data(
        { error: null, saved: false, fieldErrors: r.errors, fieldMessage: r.message },
        { status: 400 },
      );
    // Someone sent here to complete their profile goes on once nothing required is missing.
    if (
      new URL(request.url).searchParams.get("complete") === "1" &&
      (await missingRequired(services.db, services.secret, user.id)).length === 0
    )
      throw redirect("/home");
    return { error: null, saved: false, fieldErrors: undefined, fieldMessage: r.message };
  }
  if (form.get("intent") === "name") {
    const user = await requireUser(services, request);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return data({ error: "Enter your name.", saved: false }, { status: 400 });
    if (name.length > 80)
      return data({ error: "Keep your name under 80 characters.", saved: false }, { status: 400 });
    await services.auth.api.updateUser({ body: { name }, headers: request.headers });
    await services.db.insert(auditEvents).values({
      actorId: user.id,
      actorKind: "person",
      action: "profile.update",
      target: user.email,
      details: { field: "name" },
    });
    // Someone who signed themselves up has now given their name.
    await completeSignUp(services.db, user.id);
    if (
      new URL(request.url).searchParams.get("complete") === "1" &&
      (await missingRequired(services.db, services.secret, user.id)).length === 0
    )
      throw redirect("/home");
    return { error: null, saved: true };
  }
  const { headers } = await services.auth.api.signOut({ headers: request.headers, returnHeaders: true });
  // The browser drops the copies of pages it kept from the session (ASVS 8.2.3); the sign-in page then clears what
  // the session left in the tab's storage (app/lib/trail.ts, forgetAll).
  headers.set("Clear-Site-Data", SIGNED_OUT_CLEAR);
  throw redirect("/", { headers });
}

export default function Profile({ loaderData }: Route.ComponentProps) {
  const { user, roleLabel, staff, adminLinks, fields, missing } = loaderData;
  const result = useActionData<typeof action>() as
    | { error: string | null; saved: boolean; fieldErrors?: Record<string, string>; fieldMessage?: string }
    | undefined;
  const saving = useNavigation().state !== "idle";
  // One main button on the page: Save for the name, or for the fields still to fill in when some are missing.
  const fieldsFirst = missing.length > 0;
  return (
    <>
      {missing.length > 0 && (
        <p role="alert" className="k-note k-note-warn">
          Before you carry on, please fill in: {missing.join(", ")}.
        </p>
      )}
      <Form
        method="post"
        action={missing.length ? "/account?complete=1" : "/account"}
        className={accountTile}
        aria-labelledby="details-h"
        noValidate
      >
        <h2 id="details-h" className="k-dth">
          Your details
        </h2>
        <input type="hidden" name="intent" value="name" />
        <div className="k-acc-field">
          <label htmlFor="profile-name" className="k-label">
            Your name
          </label>
          <input
            id="profile-name"
            name="name"
            defaultValue={user.name}
            autoComplete="name"
            aria-invalid={result?.error ? true : undefined}
            aria-describedby={result?.error ? "profile-name-error" : undefined}
            className={input}
          />
          {result?.error && (
            <p id="profile-name-error" role="alert" className="font-semibold text-(--badt)">
              {result.error}
            </p>
          )}
          {result?.saved && (
            <p role="status" className="k-acc-saved">
              Saved.
            </p>
          )}
        </div>
        <dl className="k-acc-kv">
          <div>
            <dt>Email:</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Role:</dt>
            <dd>{roleLabel}</dd>
          </div>
        </dl>
        <button type="submit" disabled={saving} className={fieldsFirst ? secondaryButton : primaryButton}>
          Save
        </button>
      </Form>
      {fields.length > 0 && (
        <Form
          method="post"
          action={missing.length ? "/account?complete=1" : "/account"}
          className={accountTile}
          aria-labelledby="more-h"
        >
          <h2 id="more-h" className="k-dth">
            More about you
          </h2>
          <input type="hidden" name="intent" value="fields" />
          {fields
            .filter((f) => f.def.fill === "person")
            .map(({ def, value }) => (
              <FieldInput key={def.key} field={def} value={value} error={result?.fieldErrors?.[def.key]} />
            ))}
          {fields.some((f) => f.def.fill === "admin-visible") && (
            <dl className="k-acc-kv">
              {fields
                .filter((f) => f.def.fill === "admin-visible")
                .map(({ def, value }) => (
                  <div key={def.key}>
                    <dt>{def.label}:</dt>
                    <dd>
                      {showValue(def, value) || "–"}{" "}
                      <span className="k-acc-quiet">(set by your administrator)</span>
                    </dd>
                  </div>
                ))}
            </dl>
          )}
          {result?.fieldMessage && (
            <p
              role={result.fieldErrors ? "alert" : "status"}
              className={result.fieldErrors ? "font-semibold text-(--badt)" : "k-acc-saved"}
            >
              {result.fieldMessage}
            </p>
          )}
          {fields.some((f) => f.def.fill === "person") && (
            <button type="submit" disabled={saving} className={fieldsFirst ? primaryButton : secondaryButton}>
              Save
            </button>
          )}
        </Form>
      )}
      {staff && adminLinks.length > 0 && (
        <section aria-labelledby="admin-links" className={`${accountTile} md:hidden`}>
          <h2 id="admin-links" className="k-dth">
            Administration
          </h2>
          <ul className="k-acc-links">
            {adminLinks.map((l) => (
              <li key={l.to}>
                <a href={l.to}>{l.label}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Form method="post" reloadDocument>
        <input type="hidden" name="intent" value="sign-out" />
        <button type="submit" className={secondaryButton}>
          Sign out
        </button>
      </Form>
    </>
  );
}
