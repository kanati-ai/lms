import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import {
  amountText,
  CURRENCIES,
  type Currency,
  currencyKeys,
  formatMoney,
  isCurrency,
  minimumText,
  parseAmount,
} from "./config";
import type { PriceCardData } from "./types";

type Saved = { ok: boolean; message: string; changeId?: string | null; field?: string; priced?: boolean };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

/**
 * The Price in the course builder's Design settings (decision 42, point 5; decision 0072): whether learners buy the
 * course, its price and currency, and its public page. Saved at once, outside the course's versions, with Change
 * history and undo. Once a version is published, a change is asked about first, and the price's history from Change
 * history is listed under it. The buy link and the button for the organisation's own website are in Publish
 * (`BuyLinks`).
 */
export function PriceCard({ card }: { card: PriceCardData }) {
  const fetcher = useFetcher<Saved>();
  const undo = useFetcher<Saved>();
  const busy = fetcher.state !== "idle" || undo.state !== "idle";
  const [sell, setSell] = useState(Boolean(card.price));
  const [currency, setCurrency] = useState<Currency>(
    (isCurrency(card.price?.currency) ? card.price?.currency : card.siteCurrency) as Currency,
  );
  // Once published, a change waits here while it is asked about: the form, and the question in words.
  const [asking, setAsking] = useState<{ form: HTMLFormElement; words: string } | null>(null);
  const ask = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (asking && ask.current && !ask.current.open) ask.current.showModal();
  }, [asking]);
  // What was said after the last save or undo, until the price is changed again.
  const [changed, setChanged] = useState(false);
  const result = changed ? undefined : (undo.data ?? fetcher.data);
  // When a saved price is paid: at once for a course people can buy now, or why nobody can buy it yet.
  const notYet = !card.published
    ? "it is not published"
    : !card.selfEnrol
      ? "learners can't enrol themselves on it"
      : !card.selling || !card.connected
        ? "selling courses is off in Settings, Integrations"
        : "";
  const when = notYet ? `Nobody can buy the course yet: ${notYet}.` : "New buyers pay it from now.";
  const disabled = !card.canEdit || busy;
  const field = fetcher.data && !fetcher.data.ok ? fetcher.data.field : undefined;
  return (
    <section className="b-lsec" id="publish-price" aria-labelledby="price-h">
      <h3 className="b-rh" id="price-h">
        Price
      </h3>
      <fetcher.Form
        method="post"
        action="/admin/integrations/payments/prices"
        data-price-card=""
        onChange={() => setChanged(true)}
        onSubmit={(e) => {
          setChanged(false);
          if (!card.published) return;
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const amount = parseAmount(String(data.get("amount") ?? ""));
          const words =
            data.get("sell") !== "yes"
              ? "Make the course free?"
              : amount === null
                ? "Change the price?"
                : `Change the price to ${formatMoney(amount, currency, { always: true })}?`;
          setAsking({ form: e.currentTarget, words });
        }}
      >
        <input type="hidden" name="courseId" value={card.courseId} />
        <label className="b-lopt" htmlFor="p-sell">
          <input
            id="p-sell"
            name="sell"
            value="yes"
            type="checkbox"
            className="k-check"
            checked={sell}
            disabled={disabled}
            onChange={(e) => setSell(e.target.checked)}
            aria-labelledby="p-sell-name"
            aria-describedby="p-sell-note"
          />
          <span>
            <b id="p-sell-name">Learners buy it</b>
            <small id="p-sell-note">
              Enrolling themselves needs a payment, through Stripe. Administrators and group managers still
              enrol people without one.
            </small>
          </span>
        </label>
        {sell && (
          <>
            <div className="b-lfield">
              <label htmlFor="p-amount" className="b-l">
                Price
              </label>
              <input
                id="p-amount"
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={card.price ? amountText(card.price.amount) : ""}
                disabled={disabled}
                aria-invalid={field === "amount" && result ? true : undefined}
                aria-describedby={field === "amount" && result ? "p-error p-amount-note" : "p-amount-note"}
                className="k-field"
              />
              <p className="b-hint" id="p-amount-note">
                {`${card.vatWords ? `${card.vatWords[0]?.toUpperCase()}${card.vatWords.slice(1)}, as set in Integrations. ` : ""}At least ${minimumText(currency)}.`}
              </p>
              {/* A price refused is said under its box, with why and what to type instead. */}
              {result && !result.ok && field === "amount" && (
                <p id="p-error" role="alert" className="b-fbad" data-price-result="" data-price-problem="">
                  {result.message}
                  {card.price
                    ? ` Until then it stays at ${formatMoney(card.price.amount, card.price.currency as Currency, { always: true })}.`
                    : ""}
                </p>
              )}
            </div>
            <div className="b-lfield">
              <label htmlFor="p-currency" className="b-l">
                Currency
              </label>
              <select
                id="p-currency"
                name="currency"
                className="k-select"
                value={currency}
                disabled={disabled}
                onChange={(e) => setCurrency(e.target.value as Currency)}
              >
                {currencyKeys.map((c) => (
                  <option key={c} value={c}>
                    {CURRENCIES[c].name}
                    {c === card.siteCurrency ? " (the site's)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <label className="b-lopt" htmlFor="p-public">
              <input
                id="p-public"
                name="publicPage"
                value="yes"
                type="checkbox"
                className="k-check"
                defaultChecked={card.price?.publicPage ?? card.everyone}
                disabled={disabled || !card.everyone}
              />
              <span>
                <b>Public course page</b>
                <small>
                  People who aren't signed in can see the course home and buy it. Only for courses everyone
                  can see.
                </small>
              </span>
            </label>
          </>
        )}
        {!card.selfEnrol && (
          <p className="b-hint" data-price-needs-self="">
            You can set the price now, while you design. Learners can buy the course once a published version
            lets them enrol themselves: switch on Enrolling themselves under Who gets it, in Publish.
          </p>
        )}
        {(!card.selling || !card.connected) && (
          <p className="b-hint" data-price-not-selling="">
            Selling courses is off in Settings, Integrations, Sell courses. A price is kept, but nobody can
            buy until it is switched on.
          </p>
        )}
        {card.testMode && (
          <p className="b-hint" data-test-mode="">
            Stripe is in test mode: no real money is taken
          </p>
        )}
        {result && !(!result.ok && field === "amount") && (
          <p
            id="p-error"
            role={result.ok ? "status" : "alert"}
            className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
            data-price-result=""
          >
            {result.message}
            {result === fetcher.data && result.priced ? ` ${when}` : ""}
          </p>
        )}
        <div className="b-send">
          <button type="submit" className="k-btn k-btn-alt" disabled={disabled}>
            Save the price
          </button>
          {fetcher.data?.ok && fetcher.data.changeId && !undo.data && (
            <button
              type="button"
              className="k-btn k-btn-alt"
              disabled={busy}
              onClick={() => {
                setChanged(false);
                undo.submit(
                  { intent: "undo", changeId: fetcher.data?.changeId ?? "" },
                  { method: "post", action: "/admin/integrations/payments/prices" },
                );
              }}
            >
              Undo
            </button>
          )}
        </div>
        <p className="b-hint">
          {card.published ? "It can be changed after publishing: you are asked first. " : ""}A price applies
          to new buyers at once and needs no review or new version. People who have paid keep their place.
        </p>
      </fetcher.Form>
      {card.history.length > 0 && (
        <div className="b-phist" data-price-history="">
          <h4 className="b-l">Price history</h4>
          <ul>
            {card.history.map((h) => (
              <li key={`${h.at}-${h.to}`}>
                {day(h.at)} · {h.by} · {h.from === "free" ? `set at ${h.to}` : `${h.from} → ${h.to}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {asking && (
        <dialog
          ref={ask}
          className="b-sheet b-ask"
          aria-labelledby="price-ask-h"
          aria-describedby="price-ask-d"
          data-price-ask=""
          onClose={() => setAsking(null)}
        >
          <h2 id="price-ask-h">{asking.words}</h2>
          <p className="b-note b-gap" id="price-ask-d">
            The course is published, so new buyers pay the new price at once. People who have already bought
            it are not affected. The change is recorded in Change history with your name and the time, and can
            be undone.
          </p>
          <div className="b-sheetf">
            <span className="b-hint" />
            <button type="button" className="k-btn k-btn-alt" onClick={() => ask.current?.close()}>
              Cancel
            </button>
            <button
              type="button"
              className="k-btn k-btn-pri"
              onClick={() => {
                fetcher.submit(asking.form);
                ask.current?.close();
              }}
            >
              Change the price
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
}

/** The course's public buy link and a plain button for the organisation's own website (no scripts), in Publish. */
export function BuyLinks({ card }: { card: PriceCardData }) {
  const [copied, setCopied] = useState("");
  const copy = (what: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(what),
      () => setCopied(""),
    );
  };
  return (
    <section className="b-grp b-sec" id="publish-buy" aria-labelledby="buy-h" data-buy-links="">
      <div className="b-sechead">
        <h2 className="b-h" id="buy-h">
          Buy link
        </h2>
        <p className="b-p">
          {card.price?.publicPage && card.everyone
            ? "Anyone can open this link and buy the course, signed in or not."
            : "People open this link, sign in, and buy the course from its page."}{" "}
          The price is set in Design, Settings.
        </p>
      </div>
      <label htmlFor="p-link" className="b-l">
        Buy link
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input id="p-link" readOnly value={card.buyLink} className="k-field min-w-0 flex-1" />
        <button type="button" className="k-btn k-btn-alt" onClick={() => copy("link", card.buyLink)}>
          Copy the link
        </button>
      </div>
      <label htmlFor="p-snippet" className="b-l mt-3 block">
        A button for your own website
      </label>
      <p className="b-note" id="p-snippet-note">
        Plain HTML, with no scripts: paste it into a page of your website where a Buy button should go.
      </p>
      <textarea
        id="p-snippet"
        readOnly
        rows={4}
        value={card.snippet}
        aria-describedby="p-snippet-note"
        className="k-field w-full font-mono text-xs"
      />
      <button type="button" className="k-btn k-btn-alt mt-2" onClick={() => copy("button", card.snippet)}>
        Copy the button
      </button>
      <p role="status" className="b-note">
        {copied === "link" ? "The link is copied." : copied === "button" ? "The button is copied." : ""}
      </p>
    </section>
  );
}
