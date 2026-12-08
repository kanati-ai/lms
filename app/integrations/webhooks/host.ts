import type { Sender } from "./send";

/**
 * What the site's host gives webhooks (decision 45), set by each entry point from the same reading of the release
 * switch that goes into the site's services: whether the Integrations package is on, how this host sends a message
 * (Node.js pins the connection to the address it checked; Cloudflare uses fetch), and, on Node.js, how to start
 * sending straight after an event is queued. Events are raised deep inside the site's own steps, which have only the
 * database to hand, so they read the switch here. Absent means off: nothing is queued or sent.
 */
export type WebhooksHost = {
  on: boolean;
  sender?: Sender;
  /** Called once something is queued; Node.js sends soon after. Cloudflare instead asks `takeQueued` per request. */
  kick?: () => void;
};

let host: WebhooksHost = { on: false };
let queued = false;

export function setWebhooksHost(h: WebhooksHost) {
  host = h;
}

export const webhooksHost = (): WebhooksHost => host;

/** True when events are queued for webhooks: only while the hosting has the Integrations package on. */
export const webhooksOn = () => host.on;

/** Notes that a message was queued, so the host sends it soon rather than at its next scheduled run. */
export function noteQueued() {
  queued = true;
  host.kick?.();
}

/** True once since the last call when something was queued (Cloudflare: send it before the request ends). */
export function takeQueued(): boolean {
  const was = queued;
  queued = false;
  return was;
}

/**
 * The public-address check behind every send, which the core's own sending to typed-in addresses
 * (app/server/outgoing.ts) and single sign-on's calls to a login service use as well (ASVS 5.2.6).
 */
export { hostProblem } from "./addresses";
export {
  checkDestination,
  dohResolve,
  fetchSender,
  type Resolver,
  type Sender,
  type SendResult,
} from "./send";
