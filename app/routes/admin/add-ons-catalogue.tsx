import { useId, useMemo, useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { ADDONS_SUB, AddonIcon, AddonTabs, checkedWhen } from "~/components/addon-parts";
import { PhoneHead, Tag } from "~/components/kanati";
import { CATALOGUE_KINDS, type CatalogueKind } from "~/config/addon-kinds";
import { menuPermission } from "~/config/admin-menu";
import { ADDON_CATALOGUE_GUIDE } from "~/config/releases";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { builtAddons } from "~/server/addons/built.server";
import { requireAddons } from "~/server/addons/guard.server";
import {
  catalogueEntries,
  checkPublishedAddons,
  communityEntries,
  KANATI_ADDON_LIST,
  publishedCheck,
  siteHas,
} from "~/server/addons/published.server";
import { PRODUCT_VERSION } from "~/server/addons/run.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { checkForUpdates } from "~/server/updates.server";
import type { Route } from "./+types/add-ons-catalogue";

/**
 * Add-ons, Catalogue (docs/features/published-add-ons.md), built to the approved design: every add-on and skin
 * Kanati has published, from the list the site last read with its daily check. Opening the page reads nothing from
 * anywhere else; Check now reads the list at once.
 */

export const handle: FrameHandle = {
  title: "Catalogue",
  guides: ["ADM-SET-EX-02"],
  frame: {
    title: "heading",
    sub: () => ADDONS_SUB,
    trail: () => ({
      above: [{ label: "Settings", to: "/admin/settings" }],
    }),
  },
};

export function meta() {
  return [{ title: "Catalogue | Add-ons | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const source = services.addonList ?? KANATI_ADDON_LIST;
  const [found, settings] = await Promise.all([
    publishedCheck(services.db),
    loadSettings(services.db, services.siteName),
  ]);
  // A list read from somewhere else (before the site was pointed at another list) is not this list.
  const list = found?.url === source.url ? found.list : null;
  const entries = catalogueEntries(list, siteHas(settings.skin.custom));
  const community = communityEntries(list);
  return {
    version: PRODUCT_VERSION,
    addons: builtAddons().length,
    test: source.test,
    checkedAt: found?.url === source.url ? found.checkedAt : null,
    problem: found?.url === source.url ? found.problem : null,
    read: list !== null,
    daily: settings.site.updateCheck,
    entries: [
      ...entries.map(({ entry: e, tags, kinds, problem, onSite }) => ({
        id: e.id,
        name: e.name,
        kind: e.kind,
        maker: e.author.name,
        summary: e.summary,
        version: e.version,
        tags,
        kinds,
        problem,
        onSite: onSite.state,
        verified: true,
      })),
      // Sent in and checked automatically, waiting for review: shown, never added (decision 29).
      ...community.map(({ entry: e, tags, kinds, problem }) => ({
        id: e.id,
        name: e.name,
        kind: e.kind,
        maker: e.author.name,
        summary: e.summary,
        version: e.version,
        tags,
        kinds,
        problem,
        onSite: "no" as const,
        verified: false,
      })),
    ].sort((a, b) => a.name.localeCompare(b.name)),
    guide: ADDON_CATALOGUE_GUIDE,
  };
}

type Result = { ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const form = await request.formData();
  if (form.get("intent") !== "check")
    return data<Result>({ ok: false, message: "That could not be done." }, { status: 400 });
  const found = await checkPublishedAddons(services.db, {
    siteName: services.siteName,
    manual: true,
    ...(services.addonList ? { source: services.addonList } : {}),
  });
  // New versions are looked for at the same time, as they are each day.
  await checkForUpdates(services.db, { siteName: services.siteName, manual: true });
  if (!found || found.problem)
    return data<Result>({
      ok: false,
      message: `Checked just now, but ${(found?.problem ?? "the list could not be read.").replace(/^./, (c) => c.toLowerCase())} Try again later.`,
    });
  const gone = new Set(found.list?.withdrawn.map((w) => w.id) ?? []);
  const n = found.list?.addons.filter((e) => !gone.has(e.id)).length ?? 0;
  const c = communityEntries(found.list).length;
  const waiting =
    c <= 0 ? "" : `, and ${c === 1 ? "1 more is" : `${c} more are`} waiting for Kanati's review`;
  return data<Result>({
    ok: true,
    message:
      n <= 0
        ? `Checked just now: nothing is published yet${waiting}.`
        : `Checked just now: ${n === 1 ? "1 add-on or skin is" : `${n} add-ons and skins are`} published${waiting}.`,
  });
}

export default function Catalogue({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const { entries, version } = loaderData;
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<CatalogueKind | "all">("all");
  // As in the approved design, the catalogue opens showing Verified ones only.
  const [verifiedOnly, setVerifiedOnly] = useState(true);
  const searchId = useId();
  const onlyId = useId();
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (!verifiedOnly || e.verified) &&
        (kind === "all" || (e.kinds as string[]).includes(kind)) &&
        (!q || `${e.name} ${e.maker} ${e.summary} ${e.tags.join(" ")}`.toLowerCase().includes(q)),
    );
  }, [entries, query, kind, verifiedOnly]);
  const filtered = shown.length !== entries.length;
  const waiting = entries.filter((e) => !e.verified).length;

  return (
    <div className="k-page st-page st-page-wide space-y-3">
      <PhoneHead title="Catalogue" sub={ADDONS_SUB} />
      <p className="st-lead">
        Add-ons and skins Kanati has checked and published, and those sent in that are waiting for review. A
        skin is added straight away; an add-on with code is added with a guided update, and arrives switched
        off.
      </p>
      <AddonTabs count={loaderData.addons} />
      {actionData && (
        <p
          role={actionData.ok ? "status" : "alert"}
          className={`k-note ${actionData.ok ? "k-note-ok" : "k-note-bad"}`}
          data-catalogue-result={actionData.ok ? "ok" : "problem"}
        >
          {actionData.message}
        </p>
      )}

      <section className="st-grp space-y-3 p-3" aria-label="Catalogue" data-catalogue="">
        <div className="k-cat-head">
          <p className="k-cat-when" data-catalogue-checked="">
            {loaderData.checkedAt ? (
              <>
                Last checked {checkedWhen(loaderData.checkedAt)}.
                {loaderData.problem ? ` ${loaderData.problem}` : ""}
              </>
            ) : (
              "The list of published add-ons has not been read yet."
            )}{" "}
            {loaderData.daily
              ? "The site reads it once a day, with its check for new versions."
              : "The site's daily check is switched off in Site and branding, so it is read only when you press Check now."}
          </p>
          <Form method="post">
            <input type="hidden" name="intent" value="check" />
            <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={busy}>
              Check now
            </button>
          </Form>
        </div>
        {loaderData.test && (
          <p className="k-ao-alert" role="note" data-catalogue-test="">
            <span aria-hidden="true">i</span>
            <span>
              This site reads a test list of add-ons, set for it by whoever runs it, not the list Kanati
              publishes.
            </span>
          </p>
        )}

        {entries.length > 0 && (
          <>
            <div className="k-cat-filter">
              <label htmlFor={searchId} className="sr-only">
                Search the catalogue
              </label>
              <input
                id={searchId}
                type="search"
                className="k-field"
                placeholder="Search the catalogue"
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
              <span className="k-cat-only">
                <label htmlFor={onlyId}>Verified only</label>
                <input
                  id={onlyId}
                  type="checkbox"
                  className="k-switch"
                  checked={verifiedOnly}
                  aria-describedby={waiting ? `${onlyId}-n` : undefined}
                  onChange={(e) => setVerifiedOnly(e.currentTarget.checked)}
                  data-verified-only=""
                />
                {waiting > 0 && (
                  <span id={`${onlyId}-n`} className="sr-only">
                    {waiting === 1
                      ? "1 more is waiting for review"
                      : `${waiting} more are waiting for review`}
                  </span>
                )}
              </span>
            </div>
            <fieldset className="k-chips">
              <legend className="sr-only">Kind of add-on</legend>
              <button
                type="button"
                className="k-chip"
                aria-pressed={kind === "all"}
                onClick={() => setKind("all")}
              >
                All
              </button>
              {CATALOGUE_KINDS.map((k) => (
                <button
                  key={k.key}
                  type="button"
                  className="k-chip"
                  aria-pressed={kind === k.key}
                  onClick={() => setKind(k.key)}
                >
                  {k.label}
                </button>
              ))}
            </fieldset>
          </>
        )}

        <p className="sr-only" role="status" aria-live="polite">
          {filtered ? `${shown.length} of ${entries.length} shown` : ""}
        </p>

        {entries.length === 0 ? (
          <p className="k-cat-none" data-catalogue-empty="">
            {loaderData.read
              ? "Nothing is published yet."
              : "Press Check now to read the list of published add-ons straight away."}
          </p>
        ) : shown.length === 0 ? (
          <p className="k-cat-none" data-catalogue-none="">
            {verifiedOnly && !entries.some((e) => e.verified)
              ? "Nothing is Verified yet. Switch off Verified only to see what is waiting for review."
              : "Nothing in the catalogue matches. Try other words, or choose All."}
          </p>
        ) : (
          <ul className="k-cat-cards">
            {shown.map((e) => (
              <li
                key={e.id}
                data-published={e.verified ? e.id : undefined}
                data-community={e.verified ? undefined : e.id}
              >
                <Link className="k-cat-card" to={`/admin/add-ons/catalogue/${e.id}`}>
                  <span className="k-cat-top">
                    <AddonIcon name={e.name} />
                    <span className="min-w-0">
                      <b>{e.name}</b>
                      <span className="k-cat-by">
                        {e.maker} · {e.version}
                      </span>
                    </span>
                  </span>
                  <span className="k-cat-sum">{e.summary}</span>
                  <span className="k-ao-tags">
                    {e.verified ? (
                      <span className="k-ao-badge k-ao-badge-v">
                        <span aria-hidden="true">✓</span>Verified
                      </span>
                    ) : (
                      <span className="k-ao-badge k-ao-badge-c">Community · waiting for review</span>
                    )}
                    {e.tags.map((t) => (
                      <Tag key={t}>{t}</Tag>
                    ))}
                  </span>
                  <span
                    className={`k-cat-fit ${e.problem || !e.verified ? "no" : "ok"}`}
                    data-works={e.problem || !e.verified ? "no" : "yes"}
                  >
                    {!e.verified
                      ? "Not reviewed yet, so no site can add it"
                      : e.onSite === "same"
                        ? `${e.kind === "skin" ? "In Skins on this site" : "On this site"}${
                            e.problem ? `, but it won't work with Kanati LMS ${version}` : ""
                          }`
                        : e.onSite === "older"
                          ? `On this site at an older version; ${e.version} is published`
                          : e.problem
                            ? `Won't work with Kanati LMS ${version}`
                            : "Works with this site"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="st-grp" aria-labelledby="cat-make-h" data-catalogue-make="">
        <div className="st-gh">
          <h2 id="cat-make-h">Make an add-on</h2>
        </div>
        <div className="st-gnote">
          <p>
            Anyone can make one and send it to the catalogue. It goes through automatic checks, then a review
            by Kanati before it is marked Verified. Until then it is listed as Community and can't be switched
            on.
          </p>
        </div>
        <div className="k-skins-body pt-1">
          <div className="k-cat-make">
            <ol className="k-cat-steps">
              <li>Build it from the guide</li>
              <li>Send it in</li>
              <li>Checks: security, accessibility, licence, works with this version</li>
              <li>Reviewed by Kanati</li>
              <li>Verified in the catalogue</li>
            </ol>
            <a
              className="k-btn k-btn-alt k-btn-sm"
              href={loaderData.guide}
              rel="noreferrer noopener"
              target="_blank"
            >
              How to make an add-on<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
