import { useState } from "react";
import { RingFigure } from "~/components/dash-figures";
import { PickLink, usePicked } from "~/components/dash-pick";
import { KIcon, Tag } from "~/components/kanati";
import {
  type DashboardPanel,
  moneyWords,
  type PanelMonth,
  type PanelSide,
  type PanelSource,
  type PanelWider,
  providerHref,
  sourceMeaning,
  sourceWords,
  weakest,
} from "~/integrations/dashboard-panel";

/**
 * A panel an integration adds to the administrator dashboard (decision 62), drawn from its plain data
 * (app/integrations/dashboard-panel.ts): a side for each outside service with its plan, a bar for each amount the
 * plan includes and its cost so far, a link to each provider's own dashboard, and the key to the source words under
 * it. Pressing it anywhere else shows its detail in the right panel (`PanelDetail`): the heading's link covers the
 * whole panel. The core draws every panel the same way and knows none by name.
 */

type Part = PanelMonth["parts"][number];

const share = (used: number, included: number) => (included > 0 ? Math.round((used / included) * 100) : 0);
const width = (p: number) => `${Math.max(0, Math.min(100, p))}%`;

/** A money figure's source word, as a tag: Invoiced plain, the provider's figure in green, Our estimate in amber. */
export function SourceTag({ source, provider }: { source: PanelSource; provider: string }) {
  const tone = source === "provider" ? "ok" : source === "estimate" ? "warn" : "plain";
  return (
    <Tag tone={tone} className="k-dsrc">
      {sourceWords(source, provider)}
    </Tag>
  );
}

/** What a figure covers, after its source word: "for this database". */
function Scope({ scope }: { scope?: string }) {
  return scope ? <span className="k-dcap"> {scope}</span> : null;
}

/** A bill for more than this site, with what it covers: shown apart, never added to this site's own figures. */
export function WiderBill({
  wider,
  provider,
  currency,
}: {
  wider: PanelWider;
  provider: string;
  currency: string;
}) {
  return (
    <>
      <b>{moneyWords(wider.amount, currency)}</b> <SourceTag source={wider.source} provider={provider} />
      <span className="k-dcap">
        <span className="sr-only">:</span> {wider.covers}
      </span>
    </>
  );
}

/**
 * "Open Cloudflare": a link to the provider's own dashboard, where its account is signed in to, in a new tab and
 * saying so. On the panel it lies over the panel's link to its detail; nothing when the side has no https link.
 */
export function ProviderLink({ side, className }: { side: PanelSide; className: string }) {
  const href = providerHref(side);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      data-provider-link={side.id}
    >
      Open {side.name}
      <span className="sr-only"> (opens in a new tab)</span>
      <KIcon name="external" size={16} />
    </a>
  );
}

/** What each source word means, under the panel and in its detail. */
export function SourceKey({ panel }: { panel: DashboardPanel }) {
  const [first, ...more] = panel.sides.map((s) => s.name);
  const provider = first ?? "The provider";
  return (
    <dl className="k-dkey" aria-label="What the words beside each amount mean" data-source-key="">
      {(["invoiced", "provider", "estimate"] as const).map((s) => (
        <div key={s}>
          <dt>
            <SourceTag source={s} provider={provider} />
            {s === "provider" && more.length > 0 ? (
              <span className="k-dcap"> (or {more.map((m) => `${m}'s`).join(", ")})</span>
            ) : null}
          </dt>
          <dd>{sourceMeaning(s)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Side({ side, panelId, currency }: { side: PanelSide; panelId: string; currency: string }) {
  const head = `${panelId}-${side.id}-h`;
  return (
    <section className="k-dside" aria-labelledby={head} data-panel-side={side.id}>
      <h4 id={head}>{side.name}</h4>
      <p className="k-dcap">
        {side.what} · {side.plan ?? "plan not read"}
      </p>
      {side.items.length > 0 && (
        <ul className="k-dincl" aria-label={`${side.name}: share of what the plan includes, used this month`}>
          {side.items.map((i) => {
            const p = share(i.used, i.included);
            return (
              <li key={i.key} data-included={i.key}>
                <span>{i.label}</span>
                <b>
                  {p}%<span className="sr-only"> used: {i.words}</span>
                </b>
                <i aria-hidden="true">
                  <i style={{ width: width(p) }} data-over={p > 100 ? "" : undefined} />
                </i>
              </li>
            );
          })}
        </ul>
      )}
      <p className="k-dcost" data-panel-cost={side.id}>
        {side.cost ? (
          <>
            <b>{moneyWords(side.cost.total, currency)}</b> <span className="k-dcap">so far</span>{" "}
            <SourceTag source={side.cost.source} provider={side.name} />
            <Scope scope={side.cost.scope} />
          </>
        ) : (
          <span className="k-dcap">Cost not known yet</span>
        )}
      </p>
      {side.wider && (
        <p className="k-dcost" data-panel-wider={side.id}>
          <WiderBill wider={side.wider} provider={side.name} currency={currency} />
        </p>
      )}
      <ProviderLink side={side} className="k-btn k-btn-alt k-btn-sm k-dprov" />
    </section>
  );
}

/** The panel on the dashboard. */
export function IntegrationPanelTile({ panel }: { panel: DashboardPanel }) {
  const item = `panel:${panel.id}`;
  const { item: chosen } = usePicked();
  const head = `panel-${panel.id}-h`;
  return (
    <section
      className="k-dtile k-dwide k-dpanel"
      aria-labelledby={head}
      data-dashboard-panel={panel.id}
      data-chosen={chosen?.startsWith(item) ? "" : undefined}
    >
      <h3 id={head} className="k-dth">
        <KIcon name="reports" size={16} />
        <PickLink item={item} reveal className="k-dtl" data-pick={item}>
          {panel.title}
        </PickLink>
      </h3>
      <p className="k-dcap">
        {panel.checked
          ? `Checked ${panel.checked.replace(/^Today/, "today").replace(/^Yesterday/, "yesterday")}`
          : "Not read yet"}
        . In {panel.currency === "USD" ? "US dollars" : panel.currency}, as billed.
      </p>
      {panel.sides.length === 0 ? (
        <p className="k-dcap">The first figures arrive with the next read, by tomorrow morning.</p>
      ) : (
        <div className="k-dsides">
          {panel.sides.map((s) => (
            <Side key={s.id} side={s} panelId={panel.id} currency={panel.currency} />
          ))}
        </div>
      )}
      <p className="k-dcap">Bars: share of what each plan includes, used so far this month.</p>
      <SourceKey panel={panel} />
    </section>
  );
}

const RANGES = [
  { key: "month", label: "Month", months: 2, words: "This month and last" },
  { key: "quarter", label: "3 months", months: 3, words: "The last 3 months" },
  { key: "year", label: "Year", months: 12, words: "The last 12 months" },
] as const;

/** The panel's detail, in the dashboard's right panel: dials, the cost split, the forecast and past months. */
export function PanelDetail({ panel }: { panel: DashboardPanel }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("month");
  const chosen = RANGES.find((r) => r.key === range) ?? RANGES[0];
  const money = (v: number) => moneyWords(v, panel.currency);
  const past = panel.months.slice(0, chosen.months - 1);
  const now: Part[] = panel.sides.flatMap((s) => [
    ...(s.cost ? [{ side: s.id, name: s.name, amount: s.cost.total, source: s.cost.source }] : []),
    ...(s.wider
      ? [{ side: s.id, name: s.name, amount: s.wider.amount, source: s.wider.source, wider: s.wider.covers }]
      : []),
  ]);
  const all = [...now, ...past.flatMap((m) => m.parts)];
  // A bill for more than this site (an organisation's whole bill) is never added to this site's own figures: it is
  // totalled apart, for each service.
  const parts = all.filter((p) => !p.wider);
  const total = parts.reduce((t, p) => t + p.amount, 0);
  const totalSource = weakest(parts.map((p) => p.source));
  const totalProvider =
    panel.sides.find((s) => s.cost?.source === "provider")?.name ?? panel.sides[0]?.name ?? "";
  const apart = [...new Set(all.filter((p) => p.wider).map((p) => p.side))].map((side) => {
    const mine = all.filter((p) => p.wider && p.side === side);
    return {
      side,
      name: mine[0]?.name ?? "",
      wider: {
        amount: mine.reduce((t, p) => t + p.amount, 0),
        source: weakest(mine.map((p) => p.source)),
        covers: mine[0]?.wider ?? "",
      },
    };
  });
  const partWords = (p: Part) =>
    `${p.name} ${money(p.amount)} (${sourceWords(p.source, p.name)}${p.scope ? ` ${p.scope}` : ""})`;
  return (
    <div className="k-dpdet" data-panel-detail={panel.id} data-range={range}>
      <div className="k-ny-parth">
        <h4>{chosen.words}</h4>
        {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons that choose the period, not a form's set of fields */}
        <div className="k-seg" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <p className="k-ny-text" data-range-total="">
        <b>{money(total)}</b> in all, this month so far included{" "}
        {parts.length > 0 && <SourceTag source={totalSource} provider={totalProvider} />}
      </p>
      {apart.map((a) => (
        <p key={a.side} className="k-ny-note" data-range-wider={a.side}>
          Apart, not added in: <WiderBill wider={a.wider} provider={a.name} currency={panel.currency} />
        </p>
      ))}
      {panel.sides.map((s) => (
        <section key={s.id} className="k-ny-part" aria-labelledby={`det-${s.id}-h`} data-detail-side={s.id}>
          <div className="k-ny-parth">
            <h4 id={`det-${s.id}-h`}>{s.name}</h4>
          </div>
          <p className="k-ny-note">
            {s.what} · {s.plan ?? "plan not read"} · {panel.monthName} so far
          </p>
          {s.items.length > 0 && (
            <ul className="k-ddials" aria-label={`${s.name}: what the plan includes, used this month`}>
              {s.items.map((i) => {
                const p = share(i.used, i.included);
                return (
                  <li key={i.key} data-dial={i.key}>
                    <span className="k-ddial">
                      <RingFigure percent={p} label={`${i.label}: ${p}% used, ${i.words}`} />
                      <b aria-hidden="true">{p}%</b>
                    </span>
                    <span>{i.label}</span>
                    <small>
                      {i.words}
                      {i.estimated ? " (Our estimate)" : ""}
                    </small>
                  </li>
                );
              })}
            </ul>
          )}
          {s.cost ? (
            <>
              <div
                className="k-dsplit"
                role="img"
                aria-label={`Plan ${money(s.cost.plan)}, extra use ${money(s.cost.extra)}`}
              >
                <i style={{ flexGrow: Math.max(s.cost.plan, 0.01) }} />
                {s.cost.extra > 0 && <i data-extra="" style={{ flexGrow: s.cost.extra }} />}
              </div>
              <p className="k-ny-text" data-cost-split={s.id}>
                Plan {money(s.cost.plan)} + extra use {money(s.cost.extra)} = <b>{money(s.cost.total)}</b>{" "}
                <SourceTag source={s.cost.source} provider={s.name} />
                <Scope scope={s.cost.scope} />
              </p>
              {s.forecast !== null && (
                <p className="k-ny-note" data-forecast={s.id}>
                  At this pace, about {money(s.forecast)} by the end of {panel.monthName}{" "}
                  <SourceTag source="estimate" provider={s.name} />
                </p>
              )}
            </>
          ) : (
            <p className="k-ny-note">This month's cost can't be worked out yet.</p>
          )}
          {s.wider && (
            <p className="k-ny-text" data-wider={s.id}>
              Apart, not added in: <WiderBill wider={s.wider} provider={s.name} currency={panel.currency} />
            </p>
          )}
          {s.notes.map((n) => (
            <p key={n} className="k-ny-note">
              {n}
            </p>
          ))}
        </section>
      ))}
      <section className="k-ny-part" aria-labelledby="det-months-h">
        <div className="k-ny-parth">
          <h4 id="det-months-h">Past months</h4>
        </div>
        {past.length === 0 ? (
          <p className="k-ny-note">None yet: each month is listed here once it is over.</p>
        ) : (
          <ul className="k-ny-lines" data-past-months="">
            {past.map((m) => {
              // The month's sum is of this site's own figures; a bill for more than this site is said apart, and
              // stands as the month's figure only when it is all there is.
              const own = m.parts.filter((p) => !p.wider);
              const wide = m.parts.filter((p) => p.wider);
              const shown = own.length > 0 ? own : wide;
              const sum = shown.reduce((t, p) => t + p.amount, 0);
              const source = weakest(shown.map((p) => p.source));
              const provider = shown.find((p) => p.source === "provider")?.name ?? shown[0]?.name ?? "";
              const wideWords = wide
                .map((p) => `${p.wider}, ${money(p.amount)} (${sourceWords(p.source, p.name)})`)
                .join("; ");
              return (
                <li key={m.month} data-month={m.month}>
                  <span className="k-ny-l1">
                    <span>{m.label}</span>
                    <small>
                      {[
                        own.map(partWords).join(", "),
                        wide.length > 0 ? `${own.length > 0 ? "Apart, not added in: " : ""}${wideWords}` : "",
                      ]
                        .filter(Boolean)
                        .join(". ")}
                    </small>
                  </span>
                  <span className="k-ny-side">
                    <b>{money(sum)}</b> <SourceTag source={source} provider={provider} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <div className="k-ny-part">
        <p className="k-ny-note" data-published="">
          Included amounts as published on {panel.publishedOn}. Amounts in{" "}
          {panel.currency === "USD" ? "US dollars" : panel.currency}, as billed.
        </p>
        <SourceKey panel={panel} />
      </div>
    </div>
  );
}
