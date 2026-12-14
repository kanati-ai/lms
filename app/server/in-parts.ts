/** How many enrolments or people one question to the database names at most, when a list is looked up in parts. */
export const LOOKUP_PART = 5000;

/**
 * Looks `ids` up in parts of at most `LOOKUP_PART`, four parts at a time, and joins the answers: a list of tens of
 * thousands is more than one question to the database can name.
 */
export async function inParts<R>(
  ids: readonly string[],
  look: (part: string[]) => Promise<R[]>,
): Promise<R[]> {
  const unique = [...new Set(ids)];
  const parts: string[][] = [];
  for (let i = 0; i < unique.length; i += LOOKUP_PART) parts.push(unique.slice(i, i + LOOKUP_PART));
  const out: R[][] = new Array(parts.length);
  let next = 0;
  const run = async () => {
    while (next < parts.length) {
      const i = next++;
      out[i] = await look(parts[i] as string[]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, parts.length) }, run));
  return out.flat();
}
