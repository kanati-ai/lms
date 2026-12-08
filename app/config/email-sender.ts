import { isEmailAddress } from "./email-address";
import type { Settings } from "./model";

/**
 * Who the site's emails come from (docs/features/branding.md, slice 3): the sender name always, and the sender
 * address set in Site and branding only when the site's email service is known to be able to send from it.
 */

/** The address mail is sent from and how far the site's email service can confirm another one. */
export type SenderSetup = {
  /** The site's own sending address, set when the site was installed. */
  from: string;
  /** Which email service sends: decides what can be confirmed. */
  provider: "cloudflare" | "smtp" | "outbox" | "log" | "none";
  /** Further addresses (or whole domains) whoever runs the hosting has set up to send (EMAIL_SENDER_ADDRESSES). */
  allowed: readonly string[];
};

export type SenderStatus =
  | { state: "own"; address: string }
  | { state: "confirmed"; address: string; domain: string }
  | { state: "unconfirmed"; address: string; domain: string }
  | { state: "invalid" };

const domainOf = (address: string) => address.split("@")[1]?.toLowerCase() ?? "";

/**
 * Whether the sender address set in Site and branding can be used. Neither email service lets the site ask which
 * addresses it may send from: Cloudflare's service sends only from domains set up for sending in the Cloudflare
 * account and, on this site's binding, only from the addresses listed for it; SMTP services (Amazon SES, Microsoft
 * 365 and others) each decide for themselves which addresses an account may send as. So an address is confirmed
 * only when it is the site's own sending address, or when whoever runs the hosting has set it up and listed it (or
 * its whole domain) in EMAIL_SENDER_ADDRESSES. Anything else waits, and mail keeps coming from the site's own
 * address.
 */
export function senderStatus(address: string, setup: SenderSetup): SenderStatus {
  const a = address.trim().toLowerCase();
  if (a === "" || a === setup.from.toLowerCase()) return { state: "own", address: setup.from };
  if (!isEmailAddress(a)) return { state: "invalid" };
  const domain = domainOf(a);
  const listed = setup.allowed.map((x) => x.trim().toLowerCase());
  const ok = setup.provider !== "none" && (listed.includes(a) || listed.includes(domain));
  return ok ? { state: "confirmed", address: a, domain } : { state: "unconfirmed", address: a, domain };
}

/** Who an email from the site says it is from: the sender name, and the address only when it is confirmed. */
export function senderFor(
  look: Settings["emailLook"],
  siteName: string,
  setup: SenderSetup,
): { name: string; address?: string } {
  const name = look.senderName.trim() || siteName;
  const status = senderStatus(look.senderAddress, setup);
  return status.state === "confirmed" ? { name, address: status.address } : { name };
}

/** The status in plain words, for the Site and branding page. */
export function senderWords(status: SenderStatus, setup: SenderSetup): string {
  switch (status.state) {
    case "own":
      return `The site's own address: nothing to set up.`;
    case "confirmed":
      return `Confirmed: ${status.address} is set up to send this site's email.`;
    case "unconfirmed":
      return `Not confirmed yet: the site cannot check this address itself, and ${status.address} has not been set up to send its email. Until whoever runs the site's hosting sets it up, emails come from ${setup.from}.`;
    default:
      return "Enter an email address, or leave it blank to use the site's own.";
  }
}
