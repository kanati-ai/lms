import { fetchSender, hostProblem, type Sender, type SendResult } from "~/integrations/webhooks/host";

/**
 * Sending to an address someone typed in (ASVS 5.2.6, 12.6.1). The site's other outgoing calls go to fixed services;
 * an address an administrator types, such as another record store
 * to forward learning records to, goes only through the checked sender: the name is looked up and the message is
 * sent only if every address it has is on the public internet, no redirect is followed, and the answer is given a
 * time limit and read no further than a little. The host sets the sender: on Node.js the one that connects only to
 * the address it checked (integrations/webhooks/node-send.server.ts); on Cloudflare, and wherever none is set, the
 * DNS-over-HTTPS check before fetch (integrations/webhooks/send.ts).
 */

let sender: Sender = fetchSender();

/** Set once by the host at start (server/app.ts). */
export function setOutgoingSender(s: Sender) {
  sender = s;
}

/** True only while the site's own address is on this computer: a stand-in receiver there may then be used. */
export const localAllowed = (baseURL: string) => hostProblem(new URL(baseURL).hostname) === "loopback";

/** Why an address typed in for the site to send to can't be used, or null when it may be saved. */
export function typedAddressProblem(address: string, baseURL: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "That isn't a web address.";
  }
  const local = localAllowed(baseURL);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    return "The address must start with https://.";
  if (url.username || url.password)
    return "The address can't hold a name or password; enter those in their own boxes.";
  const p = hostProblem(url.hostname.replace(/^\[|\]$/g, ""));
  if (p && !(p === "loopback" && local))
    return "That address leads into a private or internal network, which the site never sends to.";
  return null;
}

/** Sends one message to a typed-in address through the checked sender. */
export function sendChecked(
  req: { url: string; headers: Record<string, string>; body: string },
  options: { baseURL: string; timeoutMs?: number },
): Promise<SendResult> {
  return sender(req, {
    allowLocal: localAllowed(options.baseURL),
    timeoutMs: options.timeoutMs ?? 5_000,
    maxBytes: 64 * 1024,
  });
}
