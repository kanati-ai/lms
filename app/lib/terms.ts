import { useRouteLoaderData } from "react-router";
import { relabel, STANDARD_TERMS, type Terms } from "~/config/labels";

/**
 * The site's own words (docs/features/admin-completion.md, section 3) for screens inside the signed-in area.
 * `t("Groups")` gives the organisation's word for a fixed piece of text; `terms` has each word by itself.
 */
export function useTerms(): { terms: Terms; t: (text: string) => string } {
  const data = useRouteLoaderData("routes/app/layout") as { terms?: Terms } | undefined;
  const terms = data?.terms ?? STANDARD_TERMS;
  return { terms, t: (text: string) => relabel(text, terms) };
}
