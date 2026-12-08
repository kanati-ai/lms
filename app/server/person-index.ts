/**
 * The words the search index of people keeps (decision 0059), with nothing else imported, so the command that
 * re-encrypts the site's values after its secret changes can rebuild the index too.
 */

/** An email address as the site compares them: trimmed, lower case. */
export const normalEmail = (email: string) => email.trim().toLowerCase();

/** What an erased person's address becomes: not anyone's address, so it is kept as it is. */
export const ERASED_DOMAIN = "deleted.invalid";
export const isErasedAddress = (email: string) => normalEmail(email).endsWith(`@${ERASED_DOMAIN}`);

/** The words of a name as the index keeps them: lower case, and each part of a hyphenated or apostrophed word too. */
export function nameWords(name: string): string[] {
  const words = new Set<string>();
  for (const raw of name
    .normalize("NFKC")
    .toLowerCase()
    .split(/[\s,;:()[\]{}"/\\|<>!?.]+/u)) {
    const w = raw.replace(/^[-'’]+|[-'’]+$/gu, "");
    if (!w) continue;
    words.add(w);
    for (const part of w.split(/[-'’]+/u)) if (part) words.add(part);
  }
  return [...words];
}

export const domainOf = (email: string) => normalEmail(email).split("@")[1] ?? "";

/** The texts hashed for a person: each word of their name, their whole address and its domain. */
export function indexTexts(name: string, email: string): string[] {
  const texts = nameWords(name).map((w) => `n:${w}`);
  if (email) texts.push(`e:${normalEmail(email)}`);
  const domain = domainOf(email);
  if (domain) texts.push(`d:${domain}`);
  return texts;
}
