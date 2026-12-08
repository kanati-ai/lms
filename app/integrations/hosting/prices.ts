/**
 * The hosting providers' published allowances and prices (decision 62), in one place with the date they were
 * checked. Every "Our estimate" on the dashboard is worked out from these. When a provider changes them, change
 * them here and the date with them; until then the site shows these, and says which date they are from.
 *
 * Sources, as checked on the date below:
 * - Cloudflare Workers: developers.cloudflare.com/workers/platform/pricing (Workers Paid).
 * - Cloudflare R2: developers.cloudflare.com/r2/pricing (Standard storage), and which operations are Class A and B.
 * - Cloudflare Email Sending: developers.cloudflare.com/email-service (pricing).
 * - PlanetScale: planetscale.com/pricing (Postgres, single node) and planetscale.com/docs/postgres/pricing. Its
 *   rates for storage beyond the 10 GB included and for data sent out vary by region; the ones here are those
 *   PlanetScale's plans page gives, and are marked to be confirmed with a real account.
 * All amounts are in US dollars, as both providers bill.
 */

/** The day the figures below were last checked against the providers' published ones (YYYY-MM-DD). */
export const PUBLISHED_ON = "2026-11-30";

export const CURRENCY = "USD";

export const CLOUDFLARE = {
  plan: { name: "Workers Paid", price: 5 },
  /** Requests to the site's Worker: pages, files and everything else it answers. */
  requests: { included: 10_000_000, perMillion: 0.3 },
  /** CPU time the Worker uses, in milliseconds. */
  cpuMs: { included: 30_000_000, perMillion: 0.02 },
  /** R2 file storage: GB-months, and Class A and Class B operations. */
  storage: { includedGb: 10, perGbMonth: 0.015 },
  classA: { included: 1_000_000, perMillion: 4.5 },
  classB: { included: 10_000_000, perMillion: 0.36 },
  /** Emails sent with Cloudflare's Email Sending. */
  emails: { included: 3_000, perThousand: 0.35 },
} as const;

/** R2's operations by class (developers.cloudflare.com/r2/pricing); any other operation is free. */
export const R2_CLASS_A: readonly string[] = [
  "ListBuckets",
  "PutBucket",
  "ListObjects",
  "PutObject",
  "CopyObject",
  "CompleteMultipartUpload",
  "CreateMultipartUpload",
  "LifecycleStorageTierTransition",
  "ListMultipartUploads",
  "UploadPart",
  "UploadPartCopy",
  "ListParts",
  "PutBucketEncryption",
  "PutBucketCors",
  "PutBucketLifecycleConfiguration",
];
export const R2_CLASS_B: readonly string[] = [
  "HeadBucket",
  "HeadObject",
  "GetObject",
  "UsageSummary",
  "GetBucketEncryption",
  "GetBucketLocation",
  "GetBucketCors",
  "GetBucketLifecycleConfiguration",
];

/** A PlanetScale database size: its monthly price on each kind of processor, and what it includes. */
export type PlanetScaleSize = { x86: number; arm: number; storageGb: number; egressGb: number };

export const PLANETSCALE = {
  /** Postgres, single node. PS-5 non-HA includes 10 GB of data sent out; a production branch of a larger size 100 GB. */
  sizes: {
    "PS-5": { x86: 5, arm: 5, storageGb: 10, egressGb: 10 },
    "PS-10": { x86: 13, arm: 10, storageGb: 10, egressGb: 100 },
  } as Record<string, PlanetScaleSize>,
  /** Storage beyond what the size includes, a GB a month; and data sent out beyond it, a GB. To be confirmed. */
  storagePerGb: 0.5,
  egressPerGb: 0.06,
} as const;

/** The published date in words: "30 November 2026". */
export function publishedOnWords(): string {
  return new Date(`${PUBLISHED_ON}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
