/**
 * Course purchases' named points for the pages (decision 42): the shapes the core's pages receive, and the parts
 * they draw. Nothing here reads the database; the server half is points.server.ts. Code outside
 * app/integrations/payments/ imports from these two files and config.ts only.
 */

export { BuyPanel, type BuyPanelProps, CardBuy } from "./buy-panel";
export { coursePricesLabels, describePaymentsChange, describePricesChange, paymentsLabels } from "./config";
export { PersonPurchases } from "./person-purchases";
export { BuyLinks, PriceCard } from "./price-card";

export type { Offer, PriceCardData } from "./types";
