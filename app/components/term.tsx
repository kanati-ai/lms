import { useTerms } from "~/lib/terms";

/** A fixed piece of text in the organisation's own words (Labels), for places that show it once. */
export function Term({ text }: { text: string }) {
  return <>{useTerms().t(text)}</>;
}
