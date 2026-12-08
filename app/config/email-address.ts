/** The longest email address that can be delivered (RFC 5321 limits a path to 256 characters, 254 of them the address). */
export const MAX_EMAIL_LENGTH = 254;

/**
 * Whether a value looks like an email address: something before one "@", and a domain after it with a dot that is
 * neither its first nor its last character, with no spaces anywhere. The one shared check for every form, import and
 * tool on the site (security review M7).
 *
 * The length is checked first and the rest is plain string searching, so the time it takes grows only in step with
 * the input: a pattern with nested repeats here once took most of a second on a long made-up value.
 */
export function isEmailAddress(value: string): boolean {
  if (value.length === 0 || value.length > MAX_EMAIL_LENGTH) return false;
  // No spaces or control characters, which could split a header or a log line (ASVS 5.1.4).
  if (/[\s\p{Cc}]/u.test(value)) return false;
  const at = value.indexOf("@");
  if (at < 1 || value.indexOf("@", at + 1) !== -1) return false;
  const domain = value.slice(at + 1);
  // A dot with at least one character on each side.
  return domain.length >= 3 && domain.slice(1, -1).includes(".");
}
