/**
 * Addresses no email can reach: the domains set aside for examples (example.com, example.net, example.org and
 * anything under them, RFC 2606) and the names reserved for testing and for no real use (.test, .example, .invalid,
 * .localhost, RFC 2606 and RFC 6761). Test and sample people often have such addresses. Sending to them only
 * bounces, and an email service counts bounces against the sending domain: too many and it stops sending, which
 * would stop sign-in links. So a real email service is never asked to send to them.
 */
const SET_ASIDE = ["example.com", "example.net", "example.org"];
const RESERVED_ENDINGS = ["test", "example", "invalid", "localhost"];

/** Why an email to this address would not be sent, or null when it can be. */
export function undeliverableReason(address: string): string | null {
  const domain = (address.trim().toLowerCase().split("@").pop() ?? "").replace(/\.$/, "");
  if (!domain || !address.includes("@")) return "Not sent: the address has no domain.";
  const ending = domain.split(".").pop() ?? "";
  const setAside = SET_ASIDE.some((d) => domain === d || domain.endsWith(`.${d}`));
  if (setAside || RESERVED_ENDINGS.includes(ending))
    return `Not sent: ${domain} is set aside for examples and testing, and cannot receive email.`;
  return null;
}

/** Thrown by a real email service's adapter for an address no email can reach (see `undeliverableReason`). */
export class UndeliverableAddressError extends Error {
  override name = "UndeliverableAddressError";
}
