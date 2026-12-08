/** The two documents of terms and privacy (docs/features/terms-and-privacy.md), shared by server and screens. */
export const DOCS = ["terms", "privacy"] as const;
export type Doc = (typeof DOCS)[number];
export const DOC_LABELS: Record<Doc, string> = { terms: "Terms of use", privacy: "Privacy notice" };
/** What people do with each document: accept the terms, confirm they have read the privacy notice. */
export const DOC_ACTION: Record<Doc, string> = { terms: "I accept the", privacy: "I have read the" };
export const isDoc = (v: unknown): v is Doc => DOCS.includes(v as Doc);

/**
 * The page to come back to after accepting, from the address being loaded. In-page moves load a page's data
 * from its address plus ".data" (and a "_routes" setting); coming back needs the page's own address.
 */
export function returnTo(url: URL): string {
  const path = url.pathname === "/_root.data" ? "/" : url.pathname.replace(/\.data$/, "");
  const params = new URLSearchParams(url.search);
  params.delete("_routes");
  const search = params.toString();
  return path + (search ? `?${search}` : "");
}
