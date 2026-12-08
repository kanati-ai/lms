import { redirect } from "react-router";
import { movedTo } from "~/config/learner-menu";
import type { Route } from "./+types/old-address";

/**
 * The learner pages' earlier addresses (/my-learning, /my-record) lead to the pages' new ones, keeping anything
 * after the question mark (docs/features/learner-design.md, section 1).
 */
export function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  throw redirect(movedTo(url.pathname, url.search) ?? "/home", 301);
}
