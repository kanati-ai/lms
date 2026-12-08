import {
  type AccountSnapshot,
  type PaymentProvider,
  type PaymentSnapshot,
  ProviderError,
  type ProviderEvent,
  type SessionSnapshot,
  type StartSession,
} from "./provider";

/**
 * The Stripe adapter (decision 42), calling Stripe's REST API with fetch, so it works the same on Cloudflare and
 * Node.js and needs no library. Every detail it relies on is from Stripe's own documentation, cited in decision 42.
 * It sends Stripe only what a payment needs and never sees a card: payment happens on Stripe's hosted page.
 */

/** Stripe's address. The automated tests point the site at a stand-in on this computer instead (never Stripe). */
export const STRIPE_API = "https://api.stripe.com";

/**
 * The API version every request asks for, so Stripe's answers keep their shape whatever the account's default
 * version is (docs.stripe.com/api/versioning: "The current version is 2026-10-28.endive").
 */
export const STRIPE_VERSION = "2026-10-28.endive";

/** How long the site waits for Stripe before saying payments aren't working. */
const WAIT_MS = 15_000;

/**
 * A stand-in for Stripe on this computer, for the automated tests only: STRIPE_TEST_BASE_URL, honoured only when
 * it is a localhost address, so a live site can never be pointed elsewhere by it.
 */
export function stripeBase(): string {
  const raw = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.STRIPE_TEST_BASE_URL;
  if (!raw) return STRIPE_API;
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return u.origin;
  } catch {
    // Not an address: Stripe itself.
  }
  return STRIPE_API;
}

// ---- Keys and secrets ----

export type KeyCheck =
  | { ok: true; mode: "test" | "live" }
  | { ok: false; kind: "secret" | "publishable" | "malformed"; message: string };

/**
 * What kind of Stripe key was typed (docs.stripe.com/keys): a restricted key (rk_test_ or rk_live_) is accepted;
 * a secret key (sk_) is refused, so a leak of the site's settings could never give full control of the Stripe
 * account; anything else is not a key.
 */
export function checkKey(raw: string): KeyCheck {
  const key = raw.trim();
  if (/^sk_(test|live)_/.test(key))
    return {
      ok: false,
      kind: "secret",
      message:
        "That is a secret key, which can do anything in your Stripe account. Make a restricted key with only the permissions listed, and paste that instead.",
    };
  if (/^pk_(test|live)_/.test(key))
    return {
      ok: false,
      kind: "publishable",
      message:
        "That is a publishable key. Make a restricted key with the permissions listed, and paste that.",
    };
  const m = /^rk_(test|live)_[A-Za-z0-9]{10,250}$/.exec(key);
  if (!m)
    return {
      ok: false,
      kind: "malformed",
      message:
        "That doesn't look like a whole restricted key. It starts rk_test_ or rk_live_: copy it again from Stripe.",
    };
  return { ok: true, mode: m[1] === "live" ? "live" : "test" };
}

/** A webhook signing secret starts whsec_ (docs.stripe.com/webhooks). */
export const isWebhookSecret = (raw: string) => /^whsec_[A-Za-z0-9+/=_-]{16,250}$/.test(raw.trim());

// ---- Signatures ----

/** How old a message may be (seconds): Stripe's libraries default to 5 minutes (docs.stripe.com/webhooks). */
export const SIGNATURE_TOLERANCE = 300;

export type SignatureCheck =
  | { ok: true }
  | { ok: false; reason: "no signature" | "malformed signature" | "signature does not match" | "too old" };

const encoder = new TextEncoder();

async function hmacHex(secret: string, parts: Uint8Array[]): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const data = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    data.set(p, at);
    at += p.byteLength;
  }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares two strings in time that depends only on their length. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks a Stripe-Signature header against the exact bytes received, as Stripe documents for checking by hand
 * (docs.stripe.com/webhooks, "Verify webhook signatures manually"): take `t` and every `v1` (ignoring v0 and any
 * other entry), sign "t.body" with HMAC-SHA256 under the endpoint's secret, compare in constant time with each v1,
 * and refuse a timestamp more than the tolerance from now. Web Crypto, so it is the same on every host.
 */
export async function verifySignature(
  body: Uint8Array,
  header: string | null,
  secret: string,
  now = Date.now(),
  tolerance = SIGNATURE_TOLERANCE,
): Promise<SignatureCheck> {
  if (!header) return { ok: false, reason: "no signature" };
  let t: string | null = null;
  const v1: string[] = [];
  for (const item of header.split(",")) {
    const i = item.indexOf("=");
    if (i < 1) continue;
    const k = item.slice(0, i).trim();
    const v = item.slice(i + 1).trim();
    if (k === "t" && t === null) t = v;
    else if (k === "v1") v1.push(v);
  }
  if (t === null || !/^\d{1,12}$/.test(t) || v1.length === 0)
    return { ok: false, reason: "malformed signature" };
  const expected = await hmacHex(secret, [encoder.encode(`${t}.`), body]);
  if (!v1.some((s) => sameText(s, expected))) return { ok: false, reason: "signature does not match" };
  if (Math.abs(now / 1000 - Number(t)) > tolerance) return { ok: false, reason: "too old" };
  return { ok: true };
}

/** A signature header for a body, as Stripe makes it: for the tests' own messages. */
export async function signForTest(body: string, secret: string, at = Math.floor(Date.now() / 1000)) {
  return `t=${at},v1=${await hmacHex(secret, [encoder.encode(`${at}.`), encoder.encode(body)])}`;
}

/** The parts of a checked message the site uses. Everything else in it is ignored. */
export function readEvent(text: string): ProviderEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const e = raw as {
    id?: unknown;
    type?: unknown;
    livemode?: unknown;
    data?: { object?: { id?: unknown; payment_intent?: unknown } };
  };
  if (typeof e.id !== "string" || typeof e.type !== "string" || typeof e.livemode !== "boolean") return null;
  const obj = e.data?.object;
  if (!obj || typeof obj.id !== "string") return null;
  const pi = typeof obj.payment_intent === "string" ? obj.payment_intent : null;
  if (e.id.length > 255 || obj.id.length > 255 || (pi?.length ?? 0) > 255) return null;
  return { id: e.id, type: e.type, livemode: e.livemode, objectId: obj.id, paymentIntent: pi };
}

// ---- Requests ----

type Params = { [k: string]: string | number | boolean | null | undefined | Params | Params[] | string[] };

/** Stripe's form encoding, with brackets for nested values (line_items[0][price_data][currency]). */
export function formEncode(params: Params, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v))
      v.forEach((item, i) => {
        if (typeof item === "object") out.push(...formEncode(item, `${name}[${i}]`));
        else out.push(`${encodeURIComponent(`${name}[${i}]`)}=${encodeURIComponent(String(item))}`);
      });
    else if (typeof v === "object") out.push(...formEncode(v, name));
    else out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** A Stripe client for one restricted key. `fetchWith` is the tests' stand-in for the network. */
export function stripeProvider(
  key: string,
  options: { base?: string; fetchWith?: FetchLike } = {},
): PaymentProvider {
  const base = options.base ?? stripeBase();
  const send = options.fetchWith ?? ((input: string, init: RequestInit) => fetch(input, init));

  async function call<T>(
    method: "GET" | "POST",
    path: string,
    params: Params = {},
    idempotency?: string,
  ): Promise<T> {
    const query = formEncode(params).join("&");
    const url = `${base}${path}${method === "GET" && query ? `?${query}` : ""}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": STRIPE_VERSION,
    };
    if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (idempotency) headers["Idempotency-Key"] = idempotency;
    let response: Response;
    try {
      response = await send(url, {
        method,
        headers,
        ...(method === "POST" ? { body: query } : {}),
        signal: AbortSignal.timeout(WAIT_MS),
      });
    } catch {
      throw new ProviderError("unreachable", "Stripe could not be reached.");
    }
    const text = await response.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (response.ok && body && typeof body === "object") return body as T;
    // Stripe's own words about the error, never the key or what was sent.
    const said = (body as { error?: { message?: unknown } } | null)?.error?.message;
    const words = typeof said === "string" ? said.slice(0, 300) : `Stripe answered ${response.status}.`;
    if (response.status === 401) throw new ProviderError("refused", words, 401);
    if (response.status === 403) throw new ProviderError("permission", words, 403);
    if (response.status >= 500 || response.status === 429)
      throw new ProviderError("unreachable", words, response.status);
    throw new ProviderError("answer", words, response.status);
  }

  type RawSession = {
    id: string;
    status: SessionSnapshot["status"];
    payment_status: SessionSnapshot["paymentStatus"];
    amount_subtotal: number | null;
    amount_total: number | null;
    total_details?: { amount_tax?: number | null } | null;
    currency: string | null;
    customer_details?: { email?: string | null; name?: string | null } | null;
    customer_email?: string | null;
    payment_intent: string | { id: string } | null;
    client_reference_id: string | null;
    metadata?: Record<string, string> | null;
    livemode: boolean;
    url?: string | null;
  };
  const snapshot = (s: RawSession): SessionSnapshot => ({
    id: s.id,
    status: s.status,
    paymentStatus: s.payment_status,
    amountSubtotal: s.amount_subtotal ?? null,
    amountTotal: s.amount_total ?? null,
    taxAmount: s.total_details?.amount_tax ?? null,
    currency: String(s.currency ?? "").toLowerCase(),
    email: s.customer_details?.email ?? s.customer_email ?? null,
    name: s.customer_details?.name ?? null,
    paymentIntent: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
    clientReferenceId: s.client_reference_id ?? null,
    metadata: s.metadata ?? {},
    livemode: Boolean(s.livemode),
    url: s.url ?? null,
  });

  return {
    async startSession(input: StartSession) {
      const s = await call<RawSession>(
        "POST",
        "/v1/checkout/sessions",
        {
          mode: "payment",
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: input.currency,
                unit_amount: input.amount,
                tax_behavior: input.taxBehavior === "unspecified" ? undefined : input.taxBehavior,
                product_data: { name: input.courseTitle.slice(0, 250) },
              },
            },
          ],
          ...(input.automaticTax ? { automatic_tax: { enabled: true } } : {}),
          customer_email: input.email ?? undefined,
          client_reference_id: input.purchaseId,
          metadata: { purchase: input.purchaseId, course: input.courseId },
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
        },
        // The same purchase never makes two sessions, however often the request is repeated.
        `purchase-${input.purchaseId}`,
      );
      if (!s.url) throw new ProviderError("answer", "Stripe did not give a payment page.");
      return { id: s.id, url: s.url, livemode: Boolean(s.livemode) };
    },

    async readSession(id: string) {
      return snapshot(await call<RawSession>("GET", `/v1/checkout/sessions/${encodeURIComponent(id)}`));
    },

    async readPayment(paymentIntent: string): Promise<PaymentSnapshot> {
      const charges = await call<{
        data: { id: string; amount: number; amount_refunded: number; refunded: boolean; status?: string }[];
      }>("GET", "/v1/charges", { payment_intent: paymentIntent, limit: 10 });
      const charge = charges.data.find((c) => c.status === "succeeded") ?? charges.data[0] ?? null;
      const disputes = await call<{ data: { id: string; status: string; created: number }[] }>(
        "GET",
        "/v1/disputes",
        {
          payment_intent: paymentIntent,
          limit: 10,
        },
      );
      const dispute = [...disputes.data].sort((a, b) => b.created - a.created)[0] ?? null;
      return {
        chargeId: charge?.id ?? null,
        amount: charge?.amount ?? 0,
        amountRefunded: charge?.amount_refunded ?? 0,
        refunded: Boolean(charge?.refunded),
        dispute: dispute ? { id: dispute.id, status: dispute.status } : null,
      };
    },

    async readAccount(): Promise<AccountSnapshot> {
      const a = await call<{
        country?: string | null;
        settings?: { dashboard?: { display_name?: string | null } | null } | null;
        business_profile?: { name?: string | null } | null;
        email?: string | null;
      }>("GET", "/v1/account");
      return {
        name: a.settings?.dashboard?.display_name || a.business_profile?.name || "Your Stripe account",
        country: a.country ?? null,
      };
    },

    async taxReady() {
      try {
        const t = await call<{ status?: string }>("GET", "/v1/tax/settings");
        return t.status === "active";
      } catch (error) {
        if (error instanceof ProviderError && error.kind === "permission") return null;
        throw error;
      }
    },
  };
}
