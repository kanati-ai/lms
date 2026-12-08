/**
 * True for an address on this site only: it starts with a single "/", has no backslash or control character
 * (a browser drops tabs and newlines, which can turn "/\t/example.com" into another site), and still points at
 * this site once a browser reads it (security review M3, 12 November 2026).
 */
export function isOwnPath(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this refuses.
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    return new URL(value, "https://own.invalid").origin === "https://own.invalid";
  } catch {
    return false;
  }
}

/**
 * Where to go after signing in (docs/features/learner-journey.md, section 4): only a page on this site, never
 * another site (an address starting with // or a backslash), the sign-in pages themselves or the API.
 */
export function safeNext(value: string | null | undefined, fallback = "/home"): string {
  const v = (value ?? "").trim();
  // Claude's connection carries its signed sign-in request through, which can be long.
  const limit = v.startsWith("/connect/continue?") ? 4000 : 500;
  if (!isOwnPath(v) || v.length > limit) return fallback;
  if (v === "/" || v.startsWith("/?") || v.startsWith("/api/") || v.startsWith("/sign-in")) return fallback;
  return v;
}
