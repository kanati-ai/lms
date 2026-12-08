/**
 * The shapes course purchases' named points give the core's pages (decision 42), and the purchase states' names.
 * No server code: safe everywhere, the browser included.
 */

/** How someone can get a course they are not on, when it is sold: the price and what the Buy button needs. */
export type Offer = {
  courseId: string;
  title: string;
  amount: number;
  currency: string;
  /** "£45", for the button, and "£45" in full words for its name. */
  price: string;
  /** "including VAT", "plus VAT" or nothing. */
  vat: string;
  testMode: boolean;
  /** The tick box above Buy is shown and must be ticked. */
  startNow: boolean;
  /** The organisation's line above Buy, if any. */
  buyText: string;
  /** Where Buy posts to start the payment. */
  action: string;
};

/** The Price card's data, for the course builder's Publish stage (null while the package is off). */
export type PriceCardData = {
  courseId: string;
  title: string;
  /** The saved price, or null for a free course. */
  price: { amount: number; currency: string; publicPage: boolean } | null;
  siteCurrency: string;
  vatWords: string;
  testMode: boolean;
  selling: boolean;
  connected: boolean;
  /** Whether the published course lets learners enrol themselves, and everyone see it. */
  selfEnrol: boolean;
  everyone: boolean;
  canEdit: boolean;
  /** The public buy link and the ready-to-paste button for the organisation's own website. */
  buyLink: string;
  snippet: string;
  /** Whether a version of the course is published: a change of price is then asked about first. */
  published: boolean;
  /** The price's changes in Change history, newest first: when, who, and the price before and after. */
  history: { at: string; by: string; from: string; to: string }[];
};

/** Where a purchase stands. */
export type PurchaseState =
  | "started"
  | "waiting"
  | "paid"
  | "part-refunded"
  | "refunded"
  | "disputed"
  | "dispute-lost"
  | "not-completed"
  | "failed";

/** The name of each state on the Purchases page and in its download. */
export const STATE_LABELS: Record<PurchaseState, string> = {
  started: "Started, not paid yet",
  waiting: "Waiting for the payment",
  paid: "Paid",
  "part-refunded": "Part refunded",
  refunded: "Refunded",
  disputed: "Disputed",
  "dispute-lost": "Dispute lost",
  "not-completed": "Not completed",
  failed: "Payment failed",
};
