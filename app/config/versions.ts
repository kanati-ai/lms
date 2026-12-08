/**
 * Version numbers and version ranges, as an add-on's description file gives them in `worksWith`
 * (docs/add-ons/description-file.md): one or more conditions separated by spaces, all of which must hold, such as
 * ">=0.6.0 <0.8.0". Each condition is a comparison (>=, >, <=, <, =) and a version of three numbers; a bare version
 * means exactly that version. Free of imports, so the site, its build and the guided update's script can all use it.
 */

/** Numeric comparison of x.y.z versions (the same as the release list's). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

const CONDITION = /^(>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/;

/** True when the range is written correctly. */
export function isRange(range: string): boolean {
  const parts = range.trim().split(/\s+/);
  return parts.length > 0 && parts.every((p) => CONDITION.test(p));
}

/** True when the version meets every condition in the range. A range written wrongly is never met. */
export function satisfies(version: string, range: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !isRange(range)) return false;
  return range
    .trim()
    .split(/\s+/)
    .every((part) => {
      const [, op = "=", v] = CONDITION.exec(part) as RegExpExecArray;
      const c = compareVersions(version, v as string);
      return op === ">=" ? c >= 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : op === "<" ? c < 0 : c === 0;
    });
}

/** The three numbers of a version that may carry more after them ("0.6.0-dev+e2e" is 0.6.0); null when it has none. */
export function plainVersion(version: string): string | null {
  return /^\d+\.\d+\.\d+/.exec(version.trim())?.[0] ?? null;
}

/**
 * A range in words a person would use: ">=0.6.0" is "0.6.0 and later", ">=0.6.0 <0.8.0" is "0.6.0 and later, before
 * 0.8.0", "0.6.0" is "0.6.0 only". A range written wrongly is given back as written.
 */
export function rangeInWords(range: string): string {
  if (!isRange(range)) return range;
  const words: Record<string, (v: string) => string> = {
    ">=": (v) => `${v} and later`,
    ">": (v) => `later than ${v}`,
    "<=": (v) => `up to ${v}`,
    "<": (v) => `before ${v}`,
    "=": (v) => `${v} only`,
  };
  return range
    .trim()
    .split(/\s+/)
    .map((part) => {
      const [, op = "=", v] = CONDITION.exec(part) as RegExpExecArray;
      return (words[op] as (v: string) => string)(v as string);
    })
    .join(", ");
}
