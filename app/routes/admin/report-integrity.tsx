import { IntegrityReport } from "~/components/integrity-report";
import { REPORTS, type ReportKey } from "~/config/reports";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { listFlags, mostShown, reviewFlag } from "~/server/integrity.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/report-integrity";

// In the Kanati style the top bar carries the page's name and which report is showing.
export const handle: FrameHandle = {
  title: "Reports",
  guides: ["ADM-EXM-EX-01", "ADM-EXM-HT-01"],
  frame: { title: "heading", sub: () => "Exam integrity", trail: () => ({ name: "Exam integrity" }) },
};

export function meta() {
  return [{ title: "Exam integrity | Reports | Administration" }];
}

/** The Exam integrity report: everyone who may see reports sees it; people who manage people review. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, "reports.view");
  const url = new URL(request.url);
  return {
    flags: await listFlags(services.db),
    shown: await mostShown(services.db),
    canReview: user.permissions.includes("people.manage"),
    reviewing: url.searchParams.get("review") ?? "",
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "people.manage");
  const form = await request.formData();
  const outcome = form.get("outcome") === "retake" ? "retake" : "no-action";
  const r = await reviewFlag(
    services.db,
    actor,
    String(form.get("attemptId") ?? ""),
    outcome,
    String(form.get("note") ?? ""),
    services.secret,
  );
  return { message: r.message, error: !r.ok };
}

export default function ReportIntegrity({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <IntegrityReport
      title="Reports"
      tabs={[
        ...(Object.keys(REPORTS) as ReportKey[]).map((k) => ({
          to: `/admin/reports?report=${k}`,
          label: REPORTS[k].title,
        })),
        { to: "/admin/reports/integrity", label: "Exam integrity", current: true },
      ]}
      flags={loaderData.flags}
      shown={loaderData.shown}
      attemptLink={(f) => `/admin/people/${f.userId}/attempts/${f.attemptId}`}
      canReview={loaderData.canReview}
      reviewing={loaderData.reviewing}
      actionData={actionData}
      barTitle
    />
  );
}
