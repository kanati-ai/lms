import { screens } from "virtual:kanati-addons/screens";
import { data } from "react-router";
import { AddonBoundary, AddonProblem } from "~/components/addon-parts";
import { PhoneHead } from "~/components/kanati";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireAddons } from "~/server/addons/guard.server";
import { actOnAddonPage, addonPage, adminPagePermission, loadAddonPage } from "~/server/addons/run.server";
import { requireStaff } from "~/server/admin.server";
import type { AppServices } from "~/server/services";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/addon-page";

/**
 * A page an add-on adds to administration (docs/features/add-ons.md, the `page.admin` place). The product draws
 * the frame, checks who may open it and loads the page through the add-on's own code with the access it was
 * given; the add-on draws what is inside. If the add-on fails, the page says so and the rest of the site carries on.
 */

type Loaded = Awaited<ReturnType<typeof loader>>;

export const handle: FrameHandle<Loaded | undefined> = {
  title: "Add-on page",
  frame: {
    title: "heading",
    name: (d) => d?.label,
    sub: (d) => (d ? `Added by ${d.name}` : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.label ?? "Add-on page"} | Administration` }];
}

/** The add-on's page, for someone allowed to open it: the same permission as the menu heading it sits under. */
async function open(
  services: AppServices,
  request: Request,
  params: { author?: string; name?: string; key?: string },
) {
  const { user } = await requireStaff(services, request);
  const settings = await loadSettings(services.db, services.siteName);
  const found = addonPage(settings, `${params.author}/${params.name}`, "admin", params.key);
  if (!found) throw data("That page is not on this site.", { status: 404 });
  if (!user.permissions.includes(adminPagePermission(found.addon.description, params.key)))
    throw data("Your user type does not include this part of administration.", { status: 403 });
  return { user, settings, found };
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { user, settings, found } = await open(services, request, params);
  const loaded = await loadAddonPage(services.db, settings, found, {
    viewer: { id: user.id },
    query: Object.fromEntries(new URL(request.url).searchParams),
  });
  return {
    id: found.addon.description.id,
    key: found.key ?? null,
    name: found.addon.description.name,
    label: found.label,
    ...(loaded.ok ? { data: loaded.value, problem: null } : { data: null, problem: loaded.message }),
  };
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { user, settings, found } = await open(services, request, params);
  const form: Record<string, string> = {};
  for (const [k, v] of await request.formData()) if (typeof v === "string") form[k] = v;
  const result = await actOnAddonPage(services.db, settings, found, { viewer: { id: user.id }, form });
  return data({ result }, { status: result.ok ? 200 : 400 });
}

export default function AddonAdminPage({ loaderData: d, actionData }: Route.ComponentProps) {
  const own = screens[d.id];
  const Screen = d.key
    ? own?.AdminPages && Object.hasOwn(own.AdminPages, d.key)
      ? own.AdminPages[d.key]
      : undefined
    : own?.AdminPage;
  return (
    <div className="k-page mx-auto max-w-[1440px] space-y-3" data-addon-screen={d.id}>
      <PhoneHead title={d.label} sub={`Added by ${d.name}`} />
      {d.problem ? (
        <AddonProblem message={d.problem} />
      ) : Screen ? (
        <AddonBoundary name={d.name}>
          <Screen data={d.data} result={actionData?.result} />
        </AddonBoundary>
      ) : (
        <AddonProblem message={`${d.name} has no screen for this page.`} />
      )}
    </div>
  );
}
