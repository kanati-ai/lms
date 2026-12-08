import { and, asc, eq, isNotNull } from "drizzle-orm";
import { data, redirect } from "react-router";
import {
  PersonActions,
  PersonView,
  type PersonViewData,
  personLine,
  personTrail,
  tabOf,
} from "~/components/person-view";
import { offeredUserTypes, userTypeOf, within } from "~/config/permissions";
import { activeFields, valuesFromForm } from "~/config/profile-fields";
import { courses } from "~/db/schema";
import { PersonPurchases } from "~/integrations/payments/points";
import { purchasesOf } from "~/integrations/payments/points.server";
import type { FrameHandle } from "~/lib/frame";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { signedInDevices, signOutAllDevices, signOutDevice } from "~/server/devices.server";
import { personEmails } from "~/server/email-log.server";
import { requireFreshProof } from "~/server/fresh-proof.server";
import { enrolPeople, extraAttempt, removeEnrolment, setDueDate } from "~/server/learning.server";
import { logError } from "~/server/log";
import { grantable, refuseOutranked } from "~/server/people.server";
import { applyBulkPeople } from "~/server/people-admin.server";
import {
  addNote,
  deletePerson,
  editPerson,
  getPerson,
  personActivityData,
  personOverview,
  personPerformance,
  personRecordTab,
  resetProgress,
  sendSignInLink,
} from "~/server/person.server";
import { acceptancesOf, closeRequest, openRequest } from "~/server/policies.server";
import { saveFieldValues, valuesFor } from "~/server/profile-fields.server";
import { deleteQueuedFiles } from "~/server/review-tools.server";
import { servicesContext } from "~/server/services";
import { currentSession } from "~/server/session.server";
import { hasCheck, resetCheck } from "~/server/sign-in-check.server";
import { startViewAs } from "~/server/view-as.server";
import type { Route } from "./+types/person";

type Loaded = Awaited<ReturnType<typeof loader>>;

/** The shared person page as an administrator has it: every action, and their data protection. */
function viewOf(l: Loaded): PersonViewData {
  return {
    ...l,
    base: `/admin/people/${l.person.id}`,
    can: {
      edit: true,
      manage: true,
      reset: true,
      removeCourse: true,
      learnersLink: true,
      dataProtection: true,
      viewAs: l.learnerOnly,
    },
    notesAudience: "seen by administrators and the managers of their groups",
  };
}

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar carries the person's name, the line
// about them and their actions, with Enrol on a course as the main one.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Person",
  guides: ["ADM-PEO-HT-07", "ADM-PEO-HT-06", "ADM-PEO-HT-13", "ADM-PEO-EX-01", "ADM-SEC-HT-07"],
  frame: {
    title: "heading",
    name: (l) => l?.person.name,
    sub: (l) => (l ? personLine(l.person) : null),
    actions: (l) => (l ? <PersonActions d={viewOf(l)} /> : null),
    trail: personTrail,
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.person.name ?? "Person"} | People | Administration` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user: me, actor, access } = await requireStaff(services, request, "people.manage");
  const person = await getPerson(services.db, params.userId, access.custom);
  if (!person) throw data("That person could not be found.", { status: 404 });
  const tab = tabOf(new URL(request.url).searchParams.get("tab"));
  // Opening someone's record, with their private profile fields, is recorded (ASVS 8.3.5).
  if (me.id !== person.id)
    await recordAccess(services, actor, "access.person", person.name, {
      userId: person.id,
      tab,
      privateFields: true,
    });
  const db = services.db;
  const [overview, performance, activity, record] = await Promise.all([
    tab === "overview" ? personOverview(db, person.id) : null,
    tab === "performance" ? personPerformance(db, person.id) : null,
    tab === "activity" ? personActivityData(db, person.id) : null,
    tab === "record" ? personRecordTab(db, person.id) : null,
  ]);
  // Warning signs show on the activity tab too.
  const flags = tab === "activity" ? (await personOverview(db, person.id)).flags : (overview?.flags ?? []);
  const published = await db
    .select({ id: courses.id, title: courses.title })
    .from(courses)
    .where(and(eq(courses.isTemplate, false), isNotNull(courses.publishedVersion)))
    .orderBy(asc(courses.title));
  const profile = await valuesFor(db, services.secret, person.id, { personal: true });
  const fields = activeFields(profile.defs)
    .filter((def) => true || !def.personal)
    .map((def) => ({ def, value: profile.values[def.key] ?? "" }));
  return {
    learnerOnly:
      person.role !== "group-manager" && userTypeOf(person.role, access.custom).permissions.length === 0,
    fields,
    canEditFields: true,
    policies: await acceptancesOf(db, person.id),
    deletionRequest: await openRequest(db, person.id),
    devices: tab === "activity" ? await signedInDevices(db, person.id) : null,
    // Whether they have set up the second sign-in check (decision 0034), for the reset button.
    check: tab === "activity" ? await hasCheck(db, person.id) : null,
    emails: tab === "emails" ? await personEmails(db, person.id) : null,
    tab,
    person,
    isMe: me.id === person.id,
    flags,
    overview,
    performance,
    activity,
    record,
    published,
    types: offeredUserTypes(access.custom, access.demoSite === true)
      .filter((t) => within(grantable(access), t.permissions))
      .map((t) => ({ key: t.key, label: t.label })),
    // Their purchases (decision 42), for people who can see purchases, while the Integrations package is on.
    purchases:
      tab === "overview" && me.permissions.includes("purchases.view")
        ? (await purchasesOf(services, person.id)).map((p) => ({ ...p, at: p.at.toISOString() }))
        : [],
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "people.manage");
  const db = services.db;
  const person = await getPerson(db, params.userId, access.custom);
  if (!person) throw data("That person could not be found.", { status: 404 });
  const form = await request.formData();
  const get = (k: string) => String(form.get(k) ?? "");
  const intent = get("intent");
  const course = get("courseId");
  const enrolment = get("enrolmentId");
  const done = (r: { ok: boolean; message: string }) => ({ message: r.message, error: !r.ok, intent });
  // The riskiest changes to a person ask for fresh proof of who is making them (ASVS 4.0.3 V4.3.3).
  if (intent === "type" || intent === "check-reset" || intent === "delete")
    await requireFreshProof(services, request, `/admin/people/${person.id}`);
  switch (intent) {
    case "view-as": {
      const { result } = await currentSession(services, request);
      if (!result) throw redirect("/");
      const r = await startViewAs(
        db,
        actor as typeof actor & { id: string },
        result.session.id,
        person.id,
        services.siteName,
      );
      if (r.ok) throw redirect("/home");
      return done(r);
    }
    case "edit":
      return done(await editPerson(db, actor, access, person.id, { name: get("name"), email: get("email") }));
    case "device-sign-out":
      return done(await signOutDevice(db, actor, access, person.id, get("sessionId")));
    case "devices-sign-out":
      return done(await signOutAllDevices(db, actor, access, person.id));
    case "check-reset": {
      const outranked = await refuseOutranked(db, actor, access, person.id);
      if (outranked) return done({ ok: false, message: outranked });
      const reset = await resetCheck(db, actor, { id: person.id, name: person.name });
      return done({
        ok: true,
        message: reset
          ? `${person.name}'s multi-factor authentication is reset. They set up their authenticator app again when they next sign in.`
          : `${person.name} hasn't set up multi-factor authentication, so there was nothing to reset.`,
      });
    }
    case "close-request":
      return done(await closeRequest(db, actor, person.id, get("note")));
    case "fields": {
      const defs = (await valuesFor(db, services.secret, person.id, { personal: false })).defs;
      const r = await saveFieldValues(
        db,
        services.secret,
        actor,
        person.id,
        valuesFromForm(form, defs),
        () => true,
      );
      return { message: r.message, error: !r.ok, fieldErrors: r.ok ? undefined : r.errors };
    }
    case "note":
      return done(await addNote(db, actor, person.id, get("text")));
    case "enrol":
      return done(await enrolPeople(db, actor, course, [person.email]));
    case "due":
      return done(await setDueDate(db, actor, course, enrolment, get("due")));
    case "attempt":
      return done(
        await extraAttempt(db, actor, course, enrolment, get("itemId"), get("reason"), services.secret),
      );
    case "remove":
      return done(await removeEnrolment(db, actor, course, enrolment));
    case "reset":
      return done(await resetProgress(db, actor, person.id, enrolment, new Date(), get("reason")));
    case "type":
      return done(
        await applyBulkPeople(db, actor, access, [person.id], { action: "type", role: get("role") }),
      );
    case "deactivate":
    case "reactivate":
      return done(await applyBulkPeople(db, actor, access, [person.id], { action: intent }));
    case "delete": {
      const r = await deletePerson(db, actor, access, person.id, get("confirm"), services.secret);
      // Their spoken review comments are deleted from storage now, not at the next hourly job (decision 0057).
      if (r.ok) await deleteQueuedFiles(db, services.storage).catch((e) => logError("storage.delete", e));
      return done(r);
    }
    case "link":
      return done(await sendSignInLink(services, request, actor, person));
    default:
      return done({ ok: false, message: "That action is not recognised." });
  }
}

export default function Person({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <PersonView actionData={actionData} data={viewOf(loaderData)}>
      {loaderData.purchases.length > 0 && <PersonPurchases purchases={loaderData.purchases} />}
    </PersonView>
  );
}
