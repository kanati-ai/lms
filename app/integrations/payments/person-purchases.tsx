import { Link } from "react-router";
import { CardHead } from "~/components/kanati";
import { formatMoney, isCurrency } from "./config";

const STATES: Record<string, string> = {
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

/** The courses a person bought, on their page in administration (decision 42). */
export function PersonPurchases({
  purchases,
}: {
  purchases: {
    id: string;
    course: string;
    amount: number;
    currency: string;
    state: string;
    at: string;
    testMode: boolean;
  }[];
}) {
  return (
    <section
      aria-labelledby="person-purchases-h"
      className="k-page mx-auto max-w-[1440px]"
      data-person-purchases=""
    >
      <div className="k-card">
        <CardHead id="person-purchases-h" title="Purchases">
          <Link to="/admin/purchases" className="k-lnk">
            All purchases
          </Link>
        </CardHead>
        <ul className="divide-y-[0.5px] divide-(--sep) px-[18px] pb-3 text-sm">
          {purchases.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span className="font-semibold">{p.course}</span>
              <span>
                {isCurrency(p.currency) ? formatMoney(p.amount, p.currency, { always: true }) : ""} ·{" "}
                {STATES[p.state] ?? p.state}
                {p.testMode ? " · test mode" : ""} ·{" "}
                {new Date(p.at).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
