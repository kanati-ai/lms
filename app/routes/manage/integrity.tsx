import { IntegrityReport } from "~/components/integrity-report";
import type { FrameHandle } from "~/lib/frame";
import { requireGroupManager } from "~/server/group-managers.server";
import { listFlags, mostShown } from "~/server/integrity.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/integrity";

type Loaded = Awaited<ReturnType<typeof loader>>;

// The top bar names the page and the group; on phones the report shows its own heading.
export const handle: FrameHandle<Loaded> = {
  title: "Reports",
  frame: {
    title: "heading",
    sub: (l) => l?.group.name,
    trail: (l) => (l ? { under: `/manage/${l.group.id}/reports`, name: "Exam integrity" } : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Exam integrity | ${loaderData?.group.name ?? "Your group"}` }];
}

/** The Exam integrity report for a group manager: their group's people only, to see (reviews are for administrators). */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { group } = await requireGroupManager(services, request, params.groupId);
  return {
    group,
    flags: await listFlags(services.db, { groupId: group.id }),
    // Only the questions put to this group's people, counted from their own attempts.
    shown: await mostShown(services.db, 10, { groupId: group.id }),
  };
}

export default function ManageIntegrity({ loaderData }: Route.ComponentProps) {
  const { group } = loaderData;
  return (
    <IntegrityReport
      title={`Reports for ${group.name}`}
      tabs={[
        { to: `/manage/${group.id}/reports?report=learners`, label: "Learners" },
        { to: `/manage/${group.id}/reports?report=exams`, label: "Exam results" },
        { to: `/manage/${group.id}/reports?report=topics`, label: "Results by topic" },
        { to: `/manage/${group.id}/integrity`, label: "Exam integrity", current: true },
      ]}
      flags={loaderData.flags}
      shown={loaderData.shown}
      attemptLink={(f) => `/manage/${group.id}/people/${f.userId}/attempts/${f.attemptId}`}
      canReview={false}
      reviewing=""
      barTitle
    />
  );
}
