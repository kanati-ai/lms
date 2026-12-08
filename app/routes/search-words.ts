import { data, redirect } from "react-router";
import { safeNext } from "~/config/next";
import { sealSearch } from "~/server/crypto.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/search-words";

/**
 * Where a search box sends its words, in the request's body, so they never go in an address (ASVS 8.3.1): the
 * browser is sent back to the page it came from (`to`, a path on this site) with every other field as it was and
 * the words (`q`, or the field named in `key`) sealed for this sign-in. The page opens them with `searchWords`.
 */
export async function loader() {
  throw data("Page not found", { status: 404 });
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const form = await request.formData();
  // The page the search box is on: named in the form, or else the page the browser says it came from on this site.
  const referer = (() => {
    try {
      const r = new URL(request.headers.get("referer") ?? "");
      return r.origin === new URL(request.url).origin ? r.pathname : "";
    } catch {
      return "";
    }
  })();
  const to = safeNext(String(form.get("to") ?? "") || referer, "/home");
  const key = /^[a-z]{1,20}$/i.test(String(form.get("key") ?? "")) ? String(form.get("key")) : "q";
  const url = new URL(to, "http://site.invalid");
  for (const [k, v] of form.entries())
    if (k !== "to" && k !== "key" && k !== key && typeof v === "string" && v) url.searchParams.set(k, v);
  const words = String(form.get(key) ?? "")
    .trim()
    .slice(0, 200);
  url.searchParams.delete(key);
  if (words && me.sessionId)
    url.searchParams.set(key, await sealSearch(services.secret, me.sessionId, words));
  const query = url.searchParams.toString();
  throw redirect(`${url.pathname}${query ? `?${query}` : ""}`);
}
