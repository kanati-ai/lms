import { Outlet, useLoaderData } from "react-router";
import { WithSettingsColumn } from "~/components/settings-column";
import { DEMO_NOTE } from "~/config/demo";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/layout";

// Administration sits inside the signed-in shell; this layout checks the person is staff and, for a demo
// administrator, says what the demonstration site allows (docs/features/demo-site.md). A Settings page gets
// Settings' own list of pages beside it (docs/features/next-gen-look.md, "A settings form").
export async function loader({ request, context }: Route.LoaderArgs) {
  const { user } = await requireStaff(context.get(servicesContext), request);
  return { demo: user.demo };
}

export default function AdminLayout() {
  const { demo } = useLoaderData<typeof loader>();
  return (
    <>
      {demo && (
        <div className="k-page mx-auto max-w-[1440px] pb-3">
          <p className="k-note k-note-warn" data-demo-note>
            {DEMO_NOTE}
          </p>
        </div>
      )}
      <WithSettingsColumn>
        <Outlet />
      </WithSettingsColumn>
    </>
  );
}
