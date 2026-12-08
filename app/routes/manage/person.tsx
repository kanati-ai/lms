import { and, asc, eq, isNotNull } from "drizzle-orm";
import { data } from "react-router";
import {
  PersonActions,
  PersonView,
  type PersonViewData,
  personLine,
  personTrail,
  tabOf,
} from "~/components/person-view";
import { activeFields, valuesFromForm } from "~/config/profile-fields";
import { loadSettings } from "~/config/store.server";
import { courses } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { recordAccess } from "~/server/access-log.server";
import {
  actsAsAdministrator,
  lockedFields,
  managerEnrol,
  managerSaveFields,
  ownEnrolment,
  refuseOwnRecord,
  requireGroupPerson,
} from "~/server/group-managers.server";
import { catalogue, extraAttempt, setDueDate } from "~/server/learning.server";
import {
  addNote,
  getPerson,
  personActivityData,
  personOverview,
  personPerformance,
  personRecordTab,
  sendSignInLink,
} from "~/server/person.server";
import { valuesFor } from "~/server/profile-fields.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/person";

type Loaded = Awaited<ReturnType<typeof loader>>;

/** The shared person page as a group manager has it: enrolling and due dates, never on their own record. */
function viewOf(l: Loaded): PersonViewData {
  return {
    ...l,
    types: [],
    base: `/manage/${l.group.id}/people/${l.person.id}`,
    can: {
      edit: false,
      manage: false,
      reset: false,
      removeCourse: false,
      learnersLink: false,
      dataProtection: false,
      learning: !l.own,
    },
    notesAudience: `seen by administrators and ${l.group.name}'s managers`,
  };
}

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar carries the person's name, the line
// about them and the actions a group manager has.
export const handle: FrameHandle<Loaded | undefined> = {
  title: "Your group",
  frame: {
    title: "heading",
    name: (l) => l?.person.name,
    sub: (l) => (l ? personLine(l.person) : null),
    actions: (l) => (l ? <PersonActions d={viewOf(l)} /> : null),
    trail: personTrail,
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.person.name ?? "Person"} | Your group` }];
}

/** A person in the manager's group: the same page as administrators see, with a group manager's actions. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { me, actor, group } = await requireGroupPerson(services, request, params.groupId, params.userId);
  const db = services.db;
  const custom = (await loadSettings(db, services.siteName)).userTypes.custom;
  const person = await getPerson(db, params.userId, custom);
  if (!person) throw data("That person could not be found.", { status: 404 });
  const tab = tabOf(new URL(request.url).searchParams.get("tab"));
  // A group manager opening someone's record is recorded (ASVS 8.3.5).
  if (me.id !== person.id)
    await recordAccess(services, actor, "access.person", person.name, {
      userId: person.id,
      groupId: group.id,
      tab,
    });
  const [overview, performance, activity, record] = await Promise.all([
    tab === "overview" ? personOverview(db, person.id) : null,
    tab === "performance" ? personPerformance(db, person.id, group.id) : null,
    tab === "activity" ? personActivityData(db, person.id) : null,
    tab === "record" ? personRecordTab(db, person.id) : null,
  ]);
  const flags = tab === "activity" ? (await personOverview(db, person.id)).flags : (overview?.flags ?? []);
  // An administrator keeps every published course; anyone else is offered only the courses open to this person, and
  // nothing for themselves (security review M10).
  const admin = await actsAsAdministrator(db, me);
  const own = me.id === person.id && !admin;
  const published = admin
    ? await db
        .select({ id: courses.id, title: courses.title })
        .from(courses)
        .where(and(eq(courses.isTemplate, false), isNotNull(courses.publishedVersion)))
        .orderBy(asc(courses.title))
    : own
      ? []
      : (await catalogue(db, person.id)).map((c) => ({ id: c.courseId, title: c.title }));
  const profile = await valuesFor(db, services.secret, person.id, { personal: false });
  // Fields a group or course rule tests are shown, not edited, by a group manager.
  const locked = await lockedFields(db, me);
  const fields = activeFields(profile.defs)
    .filter((def) => false || !def.personal)
    .map((def) => ({ def, value: profile.values[def.key] ?? "", locked: locked.has(def.key) }));
  return {
    fields,
    canEditFields: !own,
    own,
    policies: [],
    deletionRequest: null,
    tab,
    person,
    isMe: me.id === person.id,
    flags,
    overview,
    performance,
    activity,
    record,
    published,
    group,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { me, actor } = await requireGroupPerson(services, request, params.groupId, params.userId);
  const db = services.db;
  const person = await getPerson(db, params.userId, []);
  if (!person) throw data("That person could not be found.", { status: 404 });
  const form = await request.formData();
  const get = (k: string) => String(form.get(k) ?? "");
  const intent = get("intent");
  const course = get("courseId");
  const enrolment = get("enrolmentId");
  const done = (r: { ok: boolean; message: string }) => ({ message: r.message, error: !r.ok });
  const notTheirs = { ok: false, message: "That course is not one of this person's." };
  // A group manager in their own group cannot change their own learning or details here (security review M10).
  if (["fields", "enrol", "due", "attempt"].includes(intent)) {
    const refused = await refuseOwnRecord(db, me, person.id);
    if (refused) return done({ ok: false, message: refused });
  }
  switch (intent) {
    case "fields": {
      const defs = (await valuesFor(db, services.secret, person.id, { personal: false })).defs;
      const r = await managerSaveFields(
        db,
        services.secret,
        actor,
        me,
        person.id,
        valuesFromForm(form, defs),
        defs,
      );
      return { message: r.message, error: !r.ok, fieldErrors: r.ok ? undefined : r.errors };
    }
    case "note":
      return done(await addNote(db, actor, person.id, get("text")));
    case "enrol":
      return done(await managerEnrol(db, actor, me, course, [person.id]));
    case "due":
      if (!(await ownEnrolment(db, person.id, enrolment, course))) return done(notTheirs);
      return done(await setDueDate(db, actor, course, enrolment, get("due")));
    case "attempt":
      if (!(await ownEnrolment(db, person.id, enrolment, course))) return done(notTheirs);
      return done(
        await extraAttempt(db, actor, course, enrolment, get("itemId"), get("reason"), services.secret),
      );
    case "link":
      return done(await sendSignInLink(services, request, actor, person));
    default:
      // Everything else on a person (user type, deactivating, resetting, deleting, editing) is for administrators.
      throw data("A group manager cannot do that.", { status: 403 });
  }
}

export default function ManagePerson({ loaderData, actionData }: Route.ComponentProps) {
  return <PersonView actionData={actionData} data={viewOf(loaderData)} />;
}
