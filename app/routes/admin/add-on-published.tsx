import { useEffect, useRef, useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { AddonIcon, AddonLine, longDate } from "~/components/addon-parts";
import { secondaryButton } from "~/components/forms";
import { accessLabels, placeLabels } from "~/config/addons";
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import { rangeInWords } from "~/config/versions";
import type { FrameHandle } from "~/lib/frame";
import { builtAddon } from "~/server/addons/built.server";
import { requireAddons } from "~/server/addons/guard.server";
import {
  addPublishedSkin,
  catalogueEntries,
  communityEntries,
  guidedUpdateWords,
  KANATI_ADDON_LIST,
  publishedCheck,
  siteHas,
  waitingVersion,
} from "~/server/addons/published.server";
import { PRODUCT_VERSION } from "~/server/addons/run.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/add-on-published";

/**
 * One published add-on or skin in the Catalogue (docs/features/published-add-ons.md), built to the approved design:
 * what it adds, what it needs and sends, the checks it passed, its versions, and Add to this site. A skin is
 * checked and added at once; an add-on with code is added with a guided update, and the page gives the words to ask
 * Claude with.
 */

type Loaded = Awaited<ReturnType<typeof loader>>;

export const handle: FrameHandle<Loaded | undefined> = {
  title: "Catalogue",
  guides: ["ADM-SET-EX-02"],
  frame: {
    title: "label",
    name: (d) => d?.addon.name,
    sub: (d) => (d ? `Catalogue · by ${d.addon.maker}` : undefined),
    trail: (d) => ({
      above: [{ label: "Settings", to: "/admin/settings" }],
      path: [{ label: "Catalogue", to: "/admin/add-ons/catalogue" }],
      name: d?.addon.name,
    }),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.addon.name ?? "Catalogue"} | Add-ons | Administration` }];
}

const idOf = (params: { author?: string; name?: string }) => `${params.author}/${params.name}`;

/** Where each place shows, in the page's words. */
const WHERE: Record<string, string> = {
  "page.admin": "in the administration menu",
  "page.learner": "in the learners' menu",
  "dashboard.panel": "on the dashboard",
  report: "in Reports",
  "course.block": "for authors to add to a page in the course builder",
  "course.look": "in the course builder's Look stage",
  "record.action": "on each finished course in a learner's Record",
  email: "listed in Notifications, with its own switch",
  settings: "on its own page in Add-ons",
};

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const id = idOf(params);
  const source = services.addonList ?? KANATI_ADDON_LIST;
  const [found, settings] = await Promise.all([
    publishedCheck(services.db),
    loadSettings(services.db, services.siteName),
  ]);
  const list = found?.url === source.url ? found.list : null;
  const withdrawn = list?.withdrawn.find((w) => w.id === id);
  if (withdrawn) throw data(`${withdrawn.name} has been withdrawn: ${withdrawn.reason}`, { status: 404 });
  const shown = catalogueEntries(list, siteHas(settings.skin.custom)).find((c) => c.entry.id === id);
  // Sent in and checked automatically, waiting for review (decision 29): its page can be read, nothing added.
  const sent = shown ? null : communityEntries(list).find((c) => c.entry.id === id);
  if (!shown && !sent) throw data("That is not in the catalogue.", { status: 404 });
  const e = (shown ?? sent)?.entry as NonNullable<typeof shown>["entry"] | NonNullable<typeof sent>["entry"];
  const published = shown?.entry ?? null;
  return {
    productVersion: PRODUCT_VERSION,
    builtIn: Boolean(builtAddon(id)),
    addon: {
      id: e.id,
      kind: e.kind,
      name: e.name,
      version: e.version,
      maker: e.author.name,
      makerUrl: e.author.url && /^https:\/\//.test(e.author.url) ? e.author.url : null,
      licence: e.licence,
      summary: e.summary,
      worksWith: rangeInWords(e.worksWith),
      verified: Boolean(published),
      published: published?.published ?? null,
      updated: published?.updated ?? ("checked" in e ? e.checked : null),
      versions: published?.versions ?? [],
      tested: published?.tested ?? null,
      flagged: published?.flagged ?? null,
      problem: (shown ?? sent)?.problem ?? null,
      onSite: shown?.onSite ?? { state: "no" as const },
      checks: (e.checks ?? []).filter((c) => c.ok),
      sentIn: e.sentIn ?? null,
      waiting: published ? waitingVersion(list, e.id) : null,
      adds: e.adds
        .filter((a) => a.place !== "settings")
        .map((a, i) => ({
          id: `${i}`,
          label: a.label,
          what: placeLabels[a.place as keyof typeof placeLabels] ?? "Something newer versions add",
          where: WHERE[a.place] ?? "",
        })),
      hasSettings: e.adds.some((a) => a.place === "settings"),
      needs: e.needs.map((n) => ({
        key: n,
        label: accessLabels[n as keyof typeof accessLabels] ?? `Access this version does not know (${n})`,
      })),
      sends: e.sends.map((s) => {
        let host = s.address;
        try {
          host = new URL(s.address).host;
        } catch {}
        return { to: s.to, what: s.what, when: s.when, address: s.address, host };
      }),
      words: guidedUpdateWords(e.id),
    },
  };
}

type Result = {
  ok: boolean;
  message: string;
  reasons?: string[];
  changeId?: string | null;
};

export async function action({ request, params, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>(r, { status: r.ok ? 200 : 409 });
  }
  if (intent !== "add")
    return data<Result>({ ok: false, message: "That could not be done." }, { status: 400 });
  const r = await addPublishedSkin(services.db, actor, {
    id: idOf(params),
    source: services.addonList ?? KANATI_ADDON_LIST,
    siteName: services.siteName,
  });
  return r.ok
    ? data<Result>({ ok: true, message: r.message, changeId: r.changeId })
    : data<Result>(
        { ok: false, message: r.message, ...(r.reasons ? { reasons: r.reasons } : {}) },
        { status: r.status },
      );
}

const cap = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

/** The automatic checks of an add-on sent in, as Checks it passed names them (as in the approved design). */
const CHECK_LABELS: Record<string, string> = {
  security: "Security scan",
  accessibility: "Accessibility, WCAG 2.2 AA",
  licence: "Licence",
  originality: "Original work",
  description: "Its description file",
  works: "Works with this version",
};

export default function PublishedAddon({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const { addon: a, productVersion, builtIn } = loaderData;
  const result = actionData;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const sheet = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const skin = a.kind === "skin";
  // On the site already, at this version or a newer one.
  const here = a.onSite.state === "same" || a.onSite.state === "newer";
  // Added: the check has done its work.
  useEffect(() => {
    if (result?.ok) setOpen(false);
  }, [result]);
  useEffect(() => {
    if (!open) return;
    sheet.current?.focus({ preventScroll: true });
    sheet.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(a.words);
      setCopied("Copied. Paste it to Claude in the folder this site was installed from.");
    } catch {
      setCopied("It could not be copied here: select the words and copy them.");
    }
  };

  return (
    <div className="k-page st-page st-page-wide space-y-3" data-published-page={a.id}>
      {result && (
        <div
          className={`k-note flex flex-wrap items-center justify-between gap-3 ${result.ok ? "k-note-ok" : "k-note-bad"}`}
          data-published-result={result.ok ? "ok" : "refused"}
        >
          <div role={result.ok ? "status" : "alert"} className="min-w-0 space-y-1">
            <p className={result.reasons ? "font-semibold" : undefined}>
              {result.message}
              {result.changeId ? " Listed in the change history." : ""}
            </p>
            {result.reasons && (
              <ul className="list-disc space-y-0.5 pl-5">
                {result.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </div>
          {result.changeId && (
            <span className="flex flex-wrap gap-2">
              <Link to="/admin/add-ons/skins" className={`${secondaryButton} k-btn-sm`}>
                Open Skins
              </Link>
              <Form method="post">
                <input type="hidden" name="intent" value="undo" />
                <input type="hidden" name="changeId" value={result.changeId} />
                <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                  Undo
                </button>
              </Form>
            </span>
          )}
        </div>
      )}

      <section className="pb-1" aria-labelledby="published-h">
        <div className="k-ao-hero">
          <AddonIcon name={a.name} big />
          <div className="min-w-0">
            <h1 id="published-h">{a.name}</h1>
            <p className="k-cs mt-1">
              By{" "}
              {a.makerUrl ? (
                <a href={a.makerUrl} className="k-lnk" rel="noreferrer noopener" target="_blank">
                  {a.maker}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                a.maker
              )}{" "}
              · version {a.version} · free to use under the {a.licence} licence
            </p>
            <div className="k-ao-tags mt-2">
              {a.verified ? (
                <span className="k-ao-badge k-ao-badge-v">
                  <span aria-hidden="true">✓</span>Verified
                </span>
              ) : (
                <span className="k-ao-badge k-ao-badge-c">Community · waiting for review</span>
              )}
              <span className="k-ao-badge">Works with Kanati LMS {a.worksWith}</span>
              {a.verified && a.updated ? (
                <span className="k-ao-badge">Updated {longDate(a.updated)}</span>
              ) : a.sentIn ? (
                <span className="k-ao-badge">Sent in {longDate(a.sentIn.date)}</span>
              ) : null}
              {skin && <span className="k-ao-badge">A skin</span>}
            </div>
          </div>
          <div className="k-ao-acts">
            {!a.verified ? null : here ? (
              skin ? (
                <Link to="/admin/add-ons/skins" className="k-btn k-btn-alt">
                  In Skins
                </Link>
              ) : builtIn ? (
                <Link to={`/admin/add-ons/${a.id}`} className="k-btn k-btn-alt">
                  On this site
                </Link>
              ) : null
            ) : (
              <button
                type="button"
                ref={opener}
                className="k-btn k-btn-pri"
                aria-expanded={open}
                aria-controls="published-check"
                disabled={Boolean(a.problem)}
                onClick={() => setOpen(true)}
              >
                {a.onSite.state === "older" ? `Update to ${a.version}` : "Add to this site"}
              </button>
            )}
          </div>
        </div>
        {!a.verified && (
          <p className="k-ao-alert mt-3" role="note" data-community-note="">
            <span aria-hidden="true">i</span>
            <span>
              {a.name} has passed Kanati's automatic checks and is waiting for Kanati's review. No site can
              add it until it has been reviewed and marked Verified.
            </span>
          </p>
        )}
        {a.waiting && (
          <p className="k-ao-alert mt-3" role="note" data-published-waiting="">
            <span aria-hidden="true">i</span>
            <span>
              Version {a.waiting} has been sent in and is waiting for Kanati's review. Version {a.version} is
              the one published.
            </span>
          </p>
        )}
        {a.problem && a.verified && (
          <p className="k-ao-alert mt-3" role="note" data-published-problem="">
            <span aria-hidden="true">!</span>
            <span>
              {a.name} can't be added to this site. {a.problem}
            </span>
          </p>
        )}
        {a.onSite.state === "older" && !a.problem && (
          <p className="k-ao-alert mt-3" role="note">
            <span aria-hidden="true">i</span>
            <span>
              This site has version {a.onSite.version}. Version {a.version} is published.
            </span>
          </p>
        )}
      </section>

      {a.verified && !here && !a.problem && (
        <section
          className="k-ao-sheet"
          id="published-check"
          ref={sheet}
          tabIndex={-1}
          hidden={!open}
          aria-labelledby="published-check-h"
        >
          {skin ? (
            <>
              <h2 id="published-check-h">Check before adding</h2>
              <p className="k-ao-note">
                {a.name} is a skin: it changes how the site looks and holds no code. It is added to Skins and
                changes nothing until you choose it there and save. Its seal is checked first, and its colours
                are checked with your colour.
              </p>
              <ul className="k-ao-list" data-published-check="">
                <AddonLine mark="adds">A skin in Skins, ready to choose</AddonLine>
                <AddonLine mark="never">
                  It gets no access to the site's data and sends nothing off the site
                </AddonLine>
              </ul>
              <Form method="post" className="k-ao-acts">
                <input type="hidden" name="intent" value="add" />
                <button type="button" className="k-btn k-btn-alt" onClick={close}>
                  Cancel
                </button>
                <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                  Add to Skins
                </button>
              </Form>
            </>
          ) : (
            <>
              <h2 id="published-check-h">Added with a guided update</h2>
              <p className="k-ao-note">
                {a.name} has code, and a running site never loads code, so it is added with a guided update.
                Claude downloads it, checks Kanati's seal and refuses a changed copy, puts it in the site's
                add-ons folder, then updates the site with a backup first and the usual checks. It arrives
                switched off, and you check its access before you switch it on.
              </p>
              <p className="k-ao-note">In the folder this site was installed from, ask Claude:</p>
              <p className="k-ao-words" data-published-words="">
                {a.words}
              </p>
              <div className="k-ao-acts">
                <button type="button" className="k-btn k-btn-alt" onClick={close}>
                  Close
                </button>
                <button type="button" className="k-btn k-btn-pri" onClick={copy}>
                  Copy the words
                </button>
              </div>
              <p className="k-ao-note" role="status" aria-live="polite">
                {copied}
              </p>
            </>
          )}
        </section>
      )}

      <p data-published-summary="">{a.summary}</p>

      <div className="k-ao-two">
        <section className="st-grp" aria-labelledby="published-adds-h">
          <div className="st-gh">
            <h2 id="published-adds-h">What it adds</h2>
          </div>
          <div className="k-skins-body pt-1">
            <ul className="k-ao-list">
              {skin ? (
                <AddonLine mark="adds" note="Colours for light and dark, panels, corners, shadows and fonts">
                  A skin for the whole site
                </AddonLine>
              ) : (
                a.adds.map((x) => (
                  <AddonLine key={x.id} mark="adds" note={x.where ? `${x.what}, ${x.where}` : x.what}>
                    {x.label || x.what}
                  </AddonLine>
                ))
              )}
              {a.hasSettings && (
                <AddonLine mark="adds" note="On its own page in Add-ons">
                  Its own settings
                </AddonLine>
              )}
            </ul>
          </div>
        </section>

        <section className="st-grp" aria-labelledby="published-needs-h">
          <div className="st-gh">
            <h2 id="published-needs-h">What it needs</h2>
          </div>
          <div className="k-skins-body pt-1">
            <ul className="k-ao-list">
              {a.needs.map((n) => (
                <AddonLine key={n.key} mark="needs">
                  {n.label}
                </AddonLine>
              ))}
              {a.sends.map((s) => (
                <AddonLine
                  key={s.address}
                  mark="sends"
                  note={`${cap(s.what)}, to ${s.to} (${s.host}). Listed in your privacy notice while it is switched on.`}
                >
                  Send data off this site, {s.when}
                </AddonLine>
              ))}
              <AddonLine
                mark="never"
                note={
                  skin
                    ? "A skin has no code: it can't see anything on the site or send anything anywhere"
                    : "It can't see exam answers, the audit log, sign-in details, notes or the site's settings, and it can contact nowhere it has not named here"
                }
              >
                Nothing else
              </AddonLine>
            </ul>
          </div>
        </section>

        <section className="st-grp" aria-labelledby="published-checks-h">
          <div className="st-gh">
            <h2 id="published-checks-h">Checks it passed</h2>
          </div>
          <div className="k-skins-body pt-1">
            <ul className="k-ao-list" data-published-checks="">
              {a.checks
                .filter((c) => c.key in CHECK_LABELS && c.key !== "works" && c.key !== "description")
                .map((c) => (
                  <AddonLine key={c.key} mark="never" note={c.note}>
                    {CHECK_LABELS[c.key]}
                  </AddonLine>
                ))}
              {a.verified ? (
                <AddonLine
                  mark="never"
                  note={a.published ? `Published on ${longDate(a.published)}` : undefined}
                >
                  Approved by Kanati
                </AddonLine>
              ) : (
                <AddonLine
                  mark="needs"
                  note={
                    a.sentIn
                      ? `Sent in on ${longDate(a.sentIn.date)}; reviewed by Kanati before any site can add it`
                      : undefined
                  }
                >
                  Not reviewed by Kanati yet
                </AddonLine>
              )}
              <AddonLine
                mark="never"
                note={
                  skin
                    ? `Every field, and readable words in light and dark, when it was ${a.verified ? "published" : "checked"}`
                    : `Every field, the places it adds to and the access it asks for, when it was ${a.verified ? "published" : "checked"}`
                }
              >
                Its description file
              </AddonLine>
              {a.verified && (
                <AddonLine
                  mark="never"
                  note="This site checks Kanati's seal before adding it, and refuses a copy that has been changed"
                >
                  Sealed by Kanati
                </AddonLine>
              )}
              {a.flagged ? (
                <AddonLine mark="sends" note={a.flagged.reason}>
                  Did not pass with Kanati LMS {a.flagged.product}
                </AddonLine>
              ) : a.problem ? (
                <AddonLine mark="sends" note={a.problem}>
                  Doesn't work with this version
                </AddonLine>
              ) : (
                <AddonLine
                  mark="never"
                  note={
                    a.tested?.ok
                      ? `Re-tested with Kanati LMS ${a.tested.product} on ${longDate(a.tested.date)}`
                      : `It works with Kanati LMS ${a.worksWith}, which includes ${productVersion}`
                  }
                >
                  Works with this version
                </AddonLine>
              )}
            </ul>
          </div>
        </section>

        <section className="st-grp" aria-labelledby="published-vers-h">
          <div className="st-gh">
            <h2 id="published-vers-h">Versions</h2>
          </div>
          <div className="k-skins-body pt-1">
            <dl className="k-ao-vers">
              {!a.verified && a.sentIn && (
                <div>
                  <dt>{a.version}</dt>
                  <dd>
                    Sent in for review by {a.sentIn.by}.{" "}
                    <span className="k-ao-vers-d">{longDate(a.sentIn.date)}</span>
                  </dd>
                </div>
              )}
              {a.versions.map((v) => (
                <div key={v.version}>
                  <dt>{v.version}</dt>
                  <dd>
                    {v.notes.length ? v.notes.join(" ") : "No notes."}{" "}
                    <span className="k-ao-vers-d">{longDate(v.date)}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </div>

      <p className="k-cs">
        This site runs Kanati LMS {productVersion}. Back to the{" "}
        <Link to="/admin/add-ons/catalogue" className="k-lnk">
          Catalogue
        </Link>
        .
      </p>
    </div>
  );
}
