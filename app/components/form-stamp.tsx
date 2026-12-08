import { useRouteLoaderData } from "react-router";
import { STAMP_FIELD } from "~/server/form-timing";

/**
 * Sends back, with a form that must come at a person's speed, when its page was drawn (app/server/form-timing.ts).
 * The stamp comes from the page itself, signed by the site.
 */
export function FormStamp() {
  const root = useRouteLoaderData("root") as { formStamp?: string } | undefined;
  return <input type="hidden" name={STAMP_FIELD} value={root?.formStamp ?? ""} />;
}
