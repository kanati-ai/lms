import { redirect } from "react-router";
import type { Route } from "./+types/skins-redirect";

// Skins moved into the Add-ons pages, as one of their tabs (docs/features/add-ons.md).
export function loader({ request }: Route.LoaderArgs) {
  return redirect(`/admin/add-ons/skins${new URL(request.url).search}`, 301);
}
