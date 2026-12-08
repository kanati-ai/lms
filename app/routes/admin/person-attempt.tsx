import { data } from "react-router";
import { AttemptView, attemptLine, attemptName, attemptTrail } from "~/components/attempt-view";
import type { FrameHandle } from "~/lib/frame";
import { recordAccess } from "~/server/access-log.server";
import { requireStaff } from "~/server/admin.server";
import { attemptDetail, getPerson } from "~/server/person.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/person-attempt";

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names the attempt and its result.
export const handle: FrameHandle<Awaited<ReturnType<typeof loader>> | undefined> = {
  title: "Exam attempt",
  guides: ["ADM-PEO-EX-01"],
  frame: {
    title: "heading",
    name: (d) => (d ? attemptName(d) : undefined),
    sub: (d) => (d ? attemptLine(d.attempt) : null),
    trail: (d) => attemptTrail(d, (id) => `/admin/people/${id}`),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `Attempt ${loaderData?.attempt.number ?? ""} | ${loaderData?.person.name ?? "Person"} | Administration`,
    },
  ];
}

/** Exactly the questions one attempt was given, the person's answers, the right answers and the marks. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "people.manage");
  const person = await getPerson(services.db, params.userId, access.custom);
  const attempt = person ? await attemptDetail(services.db, person.id, params.attemptId) : null;
  if (!person || !attempt) throw data("That attempt could not be found.", { status: 404 });
  await recordAccess(services, actor, "access.person", person.name, {
    userId: person.id,
    attemptId: params.attemptId,
  });
  return { person: { id: person.id, name: person.name }, attempt };
}

export default function PersonAttempt({ loaderData }: Route.ComponentProps) {
  const { person } = loaderData;
  return <AttemptView person={person} attempt={loaderData.attempt} />;
}
