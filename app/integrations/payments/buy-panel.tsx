import { useId, useState } from "react";
import { Form, Link } from "react-router";
import { FormStamp } from "~/components/form-stamp";
import { START_NOW_TEXT, START_NOW_WHY } from "./config";
import type { Offer } from "./types";

/** Said when the buyer comes back from Stripe's page without paying. */
export const NOT_CHARGED = "You haven't been charged.";

export type BuyPanelProps = {
  offer: Offer;
  /** Back from Stripe's page with Back: "You haven't been charged." */
  cancelled?: boolean;
  /** Why the payment could not start, if it couldn't. */
  error?: string | null;
  /** On the public page: offers signing in to someone who already bought it. */
  signedOut?: boolean;
};

/**
 * The price and Buy, where Start would be on a course's page and its public page (docs/features/course-purchases.md):
 * the tick box first when the site asks for it, a real checkbox with its label, and Buy unavailable until it is
 * ticked, with the reason read with it. Buy's name says the course and the price. A plain form, so the browser
 * goes straight to Stripe's own payment page.
 */
export function BuyPanel({ offer, cancelled, error, signedOut }: BuyPanelProps) {
  const id = useId();
  const [ticked, setTicked] = useState(!offer.startNow);
  return (
    <div data-buy="" id="buy" className="space-y-2">
      {cancelled && (
        <p role="status" className="k-note k-note-ok" data-not-charged="">
          {NOT_CHARGED}
        </p>
      )}
      {error && (
        <p role="alert" className="k-note k-note-bad" data-buy-error="">
          {error}
        </p>
      )}
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-2xl font-semibold tracking-[-0.022em]" data-price="">
          {offer.price}
        </span>
        {offer.vat && <span className="text-sm text-(--tx2)">{offer.vat}</span>}
        {offer.testMode && (
          <span className="k-tag k-tag-warn" data-test-mode="">
            Test mode<span className="sr-only">: no real money is taken</span>
          </span>
        )}
      </p>
      {offer.buyText && (
        <p className="k-chd" data-buy-text="">
          {offer.buyText}
        </p>
      )}
      <Form method="post" action={offer.action} reloadDocument className="space-y-2">
        <FormStamp />
        {offer.startNow && (
          <>
            <label className="flex min-h-11 items-start gap-3 text-left text-sm">
              <input
                type="checkbox"
                name="startNow"
                value="yes"
                className="k-check mt-0.5"
                id={`${id}-start`}
                checked={ticked}
                onChange={(e) => setTicked(e.target.checked)}
                aria-describedby={`${id}-why`}
              />
              <span>{START_NOW_TEXT}</span>
            </label>
            <p id={`${id}-why`} className="sr-only">
              {START_NOW_WHY}
            </p>
          </>
        )}
        <button
          type="submit"
          className="k-dgo k-dgo-two"
          data-buy-button=""
          disabled={!ticked}
          aria-describedby={offer.startNow ? `${id}-why` : undefined}
        >
          <b>
            Buy<span className="sr-only">{` ${offer.title} for ${offer.price}`}</span>
          </b>
          <small>Pay securely on Stripe's page</small>
        </button>
      </Form>
      {signedOut && (
        <p className="k-chd">
          Already bought it?{" "}
          <Link className="k-lnk" to={`/?next=${encodeURIComponent(`/learn/${offer.courseId}`)}`}>
            Sign in
          </Link>
        </p>
      )}
    </div>
  );
}

/**
 * Buy on a catalogue card, where Start would be: "Buy · £45", named "Buy £45, Leading Safe Teams". The name starts
 * with the words shown, so someone who says what they see to control the page by voice reaches it (WCAG 2.5.3). With
 * the tick box on, it opens the course's page at Buy, where the box is; otherwise it goes straight to Stripe.
 */
export function CardBuy({ offer }: { offer: Offer }) {
  const label = `${cardBuyName(offer.title, offer.price)}${offer.testMode ? " (test mode: no real money is taken)" : ""}`;
  if (offer.startNow)
    return (
      <Link to={`/learn/${offer.courseId}/about#buy`} aria-label={label} className="k-cbtn" data-card-buy="">
        Buy · {offer.price}
      </Link>
    );
  return (
    <Form method="post" action={offer.action} reloadDocument>
      <button type="submit" aria-label={label} className="k-cbtn w-full" data-card-buy="">
        Buy · {offer.price}
      </button>
    </Form>
  );
}

/** The name of Buy on a course card: the words it shows ("Buy · £45") first, then the course. */
export function cardBuyName(title: string, price: string): string {
  return `Buy ${price}, ${title}`;
}
