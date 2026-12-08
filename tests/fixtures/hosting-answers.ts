/**
 * Recorded answers from Cloudflare's and PlanetScale's APIs, in the shapes their documentation gives (checked 30
 * November 2026), for the Hosting costs readers' tests (test plan DK). Every value is made up. `standIn` answers a
 * reader's requests from them, so no test touches the network; `answer` changes one part for a test.
 */

export const ACCOUNT = "0123456789abcdef0123456789abcdef";
export const CF_TOKEN = "cf-made-up-read-only-token-0000wxyz"; // gitleaks:allow (made-up test value)
export const PS_TOKEN = "pscale_tkn_madeUpForTheTestsOnly0000"; // gitleaks:allow (made-up test value)

const ok = (result: unknown) => ({ success: true, errors: [], messages: [], result });

/** Each dataset's rows for the month so far. */
export const graphql: Record<string, unknown> = {
  workersInvocationsAdaptive: [
    { sum: { requests: 1_000_000 }, quantiles: { cpuTimeP50: 3000 } },
    { sum: { requests: 200_000 }, quantiles: { cpuTimeP50: 2000 } },
  ],
  r2StorageAdaptiveGroups: [
    {
      max: { payloadSize: 2_000_000_000, metadataSize: 300_000_000 },
      dimensions: { bucketName: "site-files" },
    },
  ],
  r2OperationsAdaptiveGroups: [
    { sum: { requests: 40_000 }, dimensions: { actionType: "PutObject" } },
    { sum: { requests: 600_000 }, dimensions: { actionType: "GetObject" } },
    { sum: { requests: 500 }, dimensions: { actionType: "DeleteObject" } },
  ],
  emailSendingAdaptiveGroups: [{ count: 500 }, { count: 320 }],
};

export const subscriptions = ok([
  { id: "s1", price: 0, currency: "USD", rate_plan: { id: "free", public_name: "Free Website" } },
  {
    id: "s2",
    price: 5,
    currency: "USD",
    frequency: "monthly",
    rate_plan: { id: "workers_paid", public_name: "Workers Paid" },
  },
]);

export const billableUsage = ok([
  { BilledCost: 0.2, BillingCurrency: "USD", ServiceName: "Workers", ChargeCategory: "Usage" },
  { BilledCost: 0.11, BillingCurrency: "USD", ServiceName: "R2", ChargeCategory: "Usage" },
]);

export const verify = ok({ id: "fedcba9876543210fedcba9876543210", status: "active" });
export const ownToken = ok({
  id: "fedcba9876543210fedcba9876543210",
  policies: [
    {
      effect: "allow",
      permission_groups: [{ name: "Account Analytics Read" }, { name: "Billing Read" }],
    },
  ],
});

export const branch = {
  id: "b1",
  name: "main",
  kind: "postgresql",
  state: "ready",
  ready: true,
  production: true,
  cluster_name: "PS_5",
  region: { slug: "eu-west" },
};

export const metrics = {
  type: "list",
  start_date: "2026-11-01T00:00:00Z",
  end_date: "2026-11-30T09:00:00Z",
  interval: 3600,
  series: [
    {
      type: "series",
      metric: "planetscale_storage_usage_bytes",
      label: "Storage",
      labels: {},
      points: [
        [1, 300_000_000],
        [2, 400_000_000],
      ],
    },
    {
      type: "series",
      metric: "egress_bytes",
      label: "Egress",
      labels: {},
      points: [
        [1, 500_000_000],
        [2, 400_000_000],
      ],
    },
  ],
};

export const invoices = {
  type: "list",
  current_page: 1,
  next_page: null,
  data: [
    {
      id: "inv-oct",
      total: "14.42",
      billing_period_start: "2026-10-01",
      billing_period_end: "2026-10-31",
      paid: true,
      overdue: false,
    },
    {
      id: "inv-sep",
      total: "5.00",
      billing_period_start: "2026-09-01",
      billing_period_end: "2026-09-30",
      paid: true,
      overdue: false,
    },
  ],
};

export const lineItems = {
  type: "list",
  data: [
    {
      id: "l1",
      subtotal: "5.00",
      description: "PS-5 cluster",
      metric_name: "cluster",
      database_name: "academy",
    },
    {
      id: "l2",
      subtotal: "0.42",
      description: "Storage over included",
      metric_name: "storage",
      database_name: "academy",
    },
    {
      id: "l3",
      subtotal: "9.00",
      description: "Another database",
      metric_name: "cluster",
      database_name: "other",
    },
  ],
};

export type Answers = {
  /** Status and body by a part's name: a dataset, or subscriptions, billable-usage, verify, token, branch, metrics, invoices, lines. */
  [part: string]: { status: number; body: unknown } | "network" | undefined;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch that answers from the recorded answers, with `change` replacing any part. Records each address asked. */
export function standIn(change: Answers = {}) {
  const asked: { url: string; auth: string }[] = [];
  const fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    asked.push({
      url,
      auth: String((init?.headers as Record<string, string> | undefined)?.authorization ?? ""),
    });
    const part = partOf(url, init);
    const changed = change[part];
    if (changed === "network") throw new TypeError("fetch failed");
    if (changed)
      return typeof changed.body === "string"
        ? new Response(changed.body, { status: changed.status })
        : json(changed.status, changed.body);
    if (part in graphql)
      return json(200, { data: { viewer: { accounts: [{ [part]: graphql[part] }] } }, errors: null });
    const bodies: Record<string, unknown> = {
      subscriptions,
      "billable-usage": billableUsage,
      verify,
      token: ownToken,
      branch,
      metrics,
      invoices,
      lines: lineItems,
    };
    return part in bodies ? json(200, bodies[part]) : json(404, { errors: [{ message: "Not found" }] });
  };
  return { fetch, asked };
}

function partOf(url: string, init?: RequestInit): string {
  if (url.endsWith("/graphql")) {
    const query = String(JSON.parse(String(init?.body ?? "{}")).query ?? "");
    return Object.keys(graphql).find((d) => query.includes(d)) ?? "graphql";
  }
  if (url.includes("/tokens/verify")) return "verify";
  if (url.includes("/user/tokens/")) return "token";
  if (url.endsWith("/subscriptions")) return "subscriptions";
  if (url.endsWith("/billable-usage")) return "billable-usage";
  if (url.includes("/line-items")) return "lines";
  if (url.endsWith("/invoices")) return "invoices";
  if (url.includes("/metrics")) return "metrics";
  if (url.includes("/branches/")) return "branch";
  return "unknown";
}

/** A GraphQL answer refusing a dataset, as Cloudflare answers a token without the permission. */
export const graphqlDenied = {
  status: 200,
  body: { data: null, errors: [{ message: "not authorized for that account" }] },
};
/** A GraphQL answer for a dataset the account doesn't have. */
export const graphqlAbsent = {
  status: 200,
  body: { data: null, errors: [{ message: 'unknown field "emailSendingAdaptiveGroups"' }] },
};
