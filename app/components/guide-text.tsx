import { useTerms } from "~/lib/terms";

/** Guide text: the organisation's own words (Labels) applied, and **names on screen** in bold. */
export function GuideText({ text }: { text: string }) {
  const { t } = useTerms();
  return (
    <>
      {t(text)
        .split(/(\*\*[^*]+\*\*)/g)
        .map((part, i) =>
          part.startsWith("**") ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            part
          ),
        )}
    </>
  );
}
