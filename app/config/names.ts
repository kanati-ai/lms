/** Titles a name may begin with, which are not the person's first name (rule F18). */
const TITLES = new Set(["dr", "mr", "mrs", "ms", "miss", "mx", "prof"]);

/**
 * The first name to greet a person by: the first word of their name that is not a title, so "Dr Helen Marsh" is
 * greeted as Helen. A name that is only a title gives no first name, rather than greeting someone as "Dr".
 */
export function firstNameOf(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.find((w) => !TITLES.has(w.toLowerCase().replace(/\.$/, ""))) ?? "";
}
