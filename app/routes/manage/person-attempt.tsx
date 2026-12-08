import { data } from "react-router";
import { AttemptView, attemptLine, attemptName, attemptTrail } from "~/components/attempt-view";
import type { FrameHandle } from "~/lib/frame";
import { recordAccess } from "~/server/access-log.server";
import { requireGroupPerson } from "~/server/group-managers.server";
import { attemptDetail, getPerson } from "~/server/person.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/person-attempt";

// A detail page (docs/features/next-gen-look.md, "Detail pages"): the top bar names the attempt and its result.
export const handle: FrameHandle<Awaited<ReturnType<typeof loader>> | undefined> = {
  title: "Your group",
  frame: {
    title: "heading",
    name: (d) => (d ? attemptName(d) : undefined),
    sub: (d) => (d ? attemptLine(d.attempt) : null),
    trail: (d) => attemptTrail(d, (id) => `/manage/${d?.group.id}/people/${id}`),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Attempt ${loaderData?.attempt.number ?? ""} | ${loaderData?.person.name ?? "Person"}` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { group, me, actor } = await requireGroupPerson(services, request, params.groupId, params.userId);
  // A group manager may be in their own group; their own attempts are not theirs to mark (security review S3).
  if (me.id === params.userId) throw data("That attempt could not be found.", { status: 404 });
  const person = await getPerson(services.db, params.userId, []);
  const attempt = person ? await attemptDetail(services.db, person.id, params.attemptId) : null;
  if (!person || !attempt) throw data("That attempt could not be found.", { status: 404 });
  await recordAccess(services, actor, "access.person", person.name, {
    userId: person.id,
    groupId: group.id,
    attemptId: params.attemptId,
  });
  return { person: { id: person.id, name: person.name }, attempt, group };
}

export default function ManagePersonAttempt({ loaderData }: Route.ComponentProps) {
  const { person } = loaderData;
  return <AttemptView person={person} attempt={loaderData.attempt} />;
}
