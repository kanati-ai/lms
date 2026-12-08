import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { CourseText } from "~/components/course-text";
import { FieldInput } from "~/components/field-input";
import { input } from "~/components/forms";
import { safeNext } from "~/config/next";
import { valuesFromForm } from "~/config/profile-fields";
import { loadSettings } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import { accept } from "~/server/policies.server";
import { saveFieldValues, valuesFor } from "~/server/profile-fields.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import { completeSignUp } from "~/server/sign-in.server";
import { afterWelcome, welcomeAsks, welcomeDue } from "~/server/welcome.server";
import type { Route } from "./+types/welcome";

/** One welcome screen at first sign-in (docs/features/learner-journey.md, section 1). */

export const handle = { bareLayout: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Welcome | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const next = safeNext(new URL(request.url).searchParams.get("next"), "");
  if (!(await welcomeDue(services, me.id))) throw redirect(next || "/home");
  const { due, fields } = await welcomeAsks(services, me.id);
  return {
    name: me.name,
    email: me.email,
    next,
    due,
    fields,
    siteName: (await loadSettings(services.db, services.siteName)).site.name,
  };
}

type Result = { message: string; nameError?: string; fieldErrors?: Record<string, string> };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const form = await request.formData();
  const { due } = await welcomeAsks(services, me.id);
  const name = String(form.get("name") ?? "").trim();
  if (!name)
    return data<Result>({ message: "Enter your name.", nameError: "Enter your name." }, { status: 400 });
  if (name.length > 80)
    return data<Result>(
      { message: "Keep your name under 80 characters.", nameError: "Keep your name under 80 characters." },
      { status: 400 },
    );
  if (due.length && form.get("accept") !== "yes")
    return data<Result>(
      {
        message:
          due.length === 2
            ? "Tick to show you accept the terms of use and have read the privacy notice."
            : due[0]?.doc === "terms"
              ? "Tick to show you accept the terms of use."
              : "Tick to show you have read the privacy notice.",
      },
      { status: 400 },
    );
  const defs = (await valuesFor(services.db, services.secret, me.id, { personal: false })).defs;
  const saved = await saveFieldValues(
    services.db,
    services.secret,
    { id: me.id, kind: "person" },
    me.id,
    valuesFromForm(form, defs),
    (f) => f.fill === "person",
  );
  if (!saved.ok) return data<Result>({ message: saved.message, fieldErrors: saved.errors }, { status: 400 });
  // Required fields left empty are asked for here, not later.
  const empty = defs.filter(
    (f) => f.required && f.fill === "person" && !String(form.get(`field:${f.key}`) ?? "").trim(),
  );
  if (empty.length)
    return data<Result>(
      {
        message: `Fill in: ${empty.map((f) => f.label).join(", ")}.`,
        fieldErrors: Object.fromEntries(empty.map((f) => [f.key, `Enter your ${f.label.toLowerCase()}.`])),
      },
      { status: 400 },
    );
  if (name !== me.name) {
    await services.auth.api.updateUser({ body: { name }, headers: request.headers });
    await services.db.insert(auditEvents).values({
      actorId: me.id,
      actorKind: "person",
      action: "profile.update",
      target: me.email,
      details: { field: "name" },
    });
  }
  await completeSignUp(services.db, me.id);
  if (due.length) {
    const r = await accept(
      services.db,
      me.id,
      due.map((d) => ({ doc: d.doc, version: d.version })),
    );
    if (!r.ok) return data<Result>({ message: r.message }, { status: 400 });
  }
  const next = safeNext(String(form.get("next") ?? ""), "");
  throw redirect(next && next !== "/home" ? next : afterWelcome());
}

export default function Welcome({ loaderData: d }: Route.ComponentProps) {
  const result = useActionData<typeof action>() as Result | undefined;
  const busy = useNavigation().state !== "idle";
  const first = d.name.split(/\s+/)[0] ?? "";
  const terms = d.due.find((x) => x.doc === "terms");
  const privacy = d.due.find((x) => x.doc === "privacy");
  return (
    <div className="k-plain k-solo">
      <div className="k-solo-card wide space-y-5">
        <p className="k-solo-brand">{d.siteName}</p>
        <div>
          <h1>Welcome{first ? `, ${first}` : ""}</h1>
          <p className="k-lead">One quick check and you are in.</p>
        </div>
        {result?.message && (
          <p role="alert" className="k-note k-note-bad">
            {result.message}
          </p>
        )}
        <Form method="post" className="space-y-5" noValidate>
          {d.next && <input type="hidden" name="next" value={d.next} />}
          <div className="space-y-2">
            <label htmlFor="welcome-name" className="k-label">
              Your name
            </label>
            <p id="welcome-name-help" className="k-hint">
              As it will appear on your certificates.
            </p>
            <input
              id="welcome-name"
              name="name"
              defaultValue={d.name}
              autoComplete="name"
              required
              aria-invalid={result?.nameError ? true : undefined}
              aria-describedby={
                result?.nameError ? "welcome-name-help welcome-name-error" : "welcome-name-help"
              }
              className={input}
            />
            {result?.nameError && (
              <p id="welcome-name-error" className="text-xs text-(--badt)">
                {result.nameError}
              </p>
            )}
          </div>
          {d.fields.map(({ def, value }) => (
            <FieldInput key={def.key} field={def} value={value} error={result?.fieldErrors?.[def.key]} />
          ))}
          {d.due.length > 0 && (
            <div className="space-y-2">
              {d.due.map((doc) => (
                <details key={doc.doc} className="k-solo-doc">
                  <summary className="min-h-6 cursor-pointer font-semibold">
                    Read the {doc.label.toLowerCase()} (version {doc.version})
                  </summary>
                  <div className="mt-2 max-h-80 overflow-y-auto">
                    <CourseText text={doc.body} />
                  </div>
                </details>
              ))}
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" name="accept" value="yes" required className="k-check" />
                <span>
                  {terms && "I accept the terms of use"}
                  {terms && privacy && " and "}
                  {privacy && "I have read the privacy notice"}
                </span>
              </label>
            </div>
          )}
          <button type="submit" className="k-btn k-btn-pri w-full" disabled={busy}>
            {busy ? "Saving…" : "Get started"}
          </button>
        </Form>
        <Form method="post" reloadDocument action="/account">
          <input type="hidden" name="intent" value="sign-out" />
          <button type="submit" className="k-lnk min-h-11 cursor-pointer">
            Sign out
          </button>
        </Form>
      </div>
    </div>
  );
}
