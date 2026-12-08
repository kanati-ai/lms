/**
 * The payments adapter (decision 42): everything the rest of course purchases asks of a payment provider. Stripe
 * is the first and only one (stripe.server.ts); another provider is added by writing another adapter to this.
 */

/** A payment session's state as the provider reports it. */
export type SessionSnapshot = {
  id: string;
  /** open (the buyer is on the payment page), complete or expired. */
  status: "open" | "complete" | "expired";
  /** paid, unpaid (not yet, or a payment that takes time to clear) or no_payment_required. */
  paymentStatus: "paid" | "unpaid" | "no_payment_required";
  /** The price before tax, the tax and the total, in the smallest unit. */
  amountSubtotal: number | null;
  amountTotal: number | null;
  taxAmount: number | null;
  currency: string;
  /** The email address the buyer gave, if any. */
  email: string | null;
  /** The name the buyer gave on the payment page, if any. */
  name: string | null;
  paymentIntent: string | null;
  clientReferenceId: string | null;
  metadata: Record<string, string>;
  livemode: boolean;
  /** The hosted payment page, while the session is open. */
  url: string | null;
};

/** How a payment stands after it was taken: refunds and any dispute. */
export type PaymentSnapshot = {
  chargeId: string | null;
  amount: number;
  amountRefunded: number;
  /** Refunded in full. */
  refunded: boolean;
  /** The latest dispute and its status in the provider's words (needs_response, won, lost and so on). */
  dispute: { id: string; status: string } | null;
};

/** A message from the provider, once its signature has been checked. */
export type ProviderEvent = {
  id: string;
  type: string;
  livemode: boolean;
  /** The object the message is about: its id and, for charges and disputes, the payment it belongs to. */
  objectId: string;
  paymentIntent: string | null;
};

export type StartSession = {
  /** The site's own reference for the purchase; also the request's idempotency key. */
  purchaseId: string;
  courseId: string;
  courseTitle: string;
  amount: number;
  currency: string;
  /** inclusive or exclusive for tax Stripe works out; unspecified without Stripe Tax. */
  taxBehavior: "inclusive" | "exclusive" | "unspecified";
  automaticTax: boolean;
  /** The signed-in buyer's address, filled in on the payment page. */
  email: string | null;
  successUrl: string;
  cancelUrl: string;
};

export type AccountSnapshot = { name: string; country: string | null };

/** Why a call to the provider failed: it could not be reached, it refused the key, or it answered with an error. */
export class ProviderError extends Error {
  constructor(
    readonly kind: "unreachable" | "refused" | "permission" | "answer",
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

export interface PaymentProvider {
  startSession(input: StartSession): Promise<{ id: string; url: string; livemode: boolean }>;
  readSession(id: string): Promise<SessionSnapshot>;
  readPayment(paymentIntent: string): Promise<PaymentSnapshot>;
  readAccount(): Promise<AccountSnapshot>;
  /** Whether the provider's own tax calculation is set up (Stripe Tax: active), or null when it can't say. */
  taxReady(): Promise<boolean | null>;
}
