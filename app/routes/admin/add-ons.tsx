import { useId, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { ADDONS_SUB, AddonIcon, AddonTabs } from "~/components/addon-parts";
import { secondaryButton } from "~/components/forms";
import { PhoneHead, Tag } from "~/components/kanati";
import { placeLabels } from "~/config/addons";
import { menuPermission } from "~/config/admin-menu";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { switchAddon } from "~/server/addons/admin.server";
import { requireAddons } from "~/server/addons/guard.server";
import { addonStates, PRODUCT_VERSION } from "~/server/addons/run.server";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/add-ons";

/**
 * Add-ons, "On this site" (docs/features/add-ons.md), built to the approved design: every add-on built into this
 * site, with what it adds and a switch. An add-on is off until it is switched on, and switching one on goes by way
 * of its own page, where what it will be able to do is checked first.
 */

export const handle: FrameHandle = {
  title: "Add-ons",
  guides: ["ADM-SET-EX-01"],
  frame: {
    title: "heading",
    sub: () => ADDONS_SUB,
    // As in the approved design: Add-ons sits under Settings, whose first page is Site and branding.
    trail: () => ({ above: [{ label: "Settings", to: "/admin/settings" }] }),
  },
};

export function meta() {
  return [{ title: "Add-ons | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  requireAddons(services);
  await requireStaff(services, request, menuPermission("/admin/add-ons"));
  const settings = await loadSettings(services.db, services.siteName);
  return {
    version: PRODUCT_VERSION,
    addons: addonStates(settings).map(({ addon, on, problem }) => {
      const d = addon.description;
      return {
        id: d.id,
        name: d.name,
        maker: d.author.name,
        version: d.version,
        // What it adds, each kind of place once, in the order it gives them.
        tags: [...new Set(d.adds.map((a) => placeLabels[a.place]))],
        on,
        problem,
      };
    }),
  };
}

type Result = { ok: boolean; message: string; changeId?: string | null };

export async function action({ request, context }: Route.ActionArgs) {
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
  const id = String(form.get("id") ?? "");
  const settings = await loadSettings(services.db, services.siteName);
  if (intent === "off") {
    const r = await switchAddon(services.db, actor, settings, { id, on: false }, services.siteName);
    return data<Result>(
      r.ok ? { ok: true, message: r.message, changeId: r.changeId } : { ok: false, message: r.message },
      { status: r.ok ? 200 : r.status },
    );
  }
  if (intent === "on") {
    // Nothing is switched on from the list: the add-on's own page shows what it will be able to do first.
    const state = addonStates(settings).find((s) => s.addon.description.id === id);
    if (!state)
      return data<Result>({ ok: false, message: "That add-on is not part of this site." }, { status: 404 });
    if (state.problem)
      return data<Result>(
        { ok: false, message: `${state.addon.description.name} can't be switched on. ${state.problem}` },
        { status: 409 },
      );
    throw redirect(`/admin/add-ons/${id}?check=1`);
  }
  return data<Result>({ ok: false, message: "That could not be done." }, { status: 400 });
}

export default function AddOns({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const { addons, version } = loaderData;
  const result = actionData;
  const [guide, setGuide] = useState(false);
  const guideId = useId();
  return (
    <div className="k-page st-page st-page-wide space-y-3">
      <PhoneHead title="Add-ons" sub={ADDONS_SUB} />
      <p className="st-lead">
        An add-on is switched off until you switch it on, and gets only the access it asks for. Before an
        update, each one is checked to work with the new version.
      </p>
      <AddonTabs count={addons.length} />
      {result && (
        <div
          className={`k-note flex flex-wrap items-center justify-between gap-3 ${result.ok ? "k-note-ok" : "k-note-bad"}`}
          data-addon-result={result.ok ? "ok" : "refused"}
        >
          <p role={result.ok ? "status" : "alert"} className="min-w-0">
            {result.message}
            {result.changeId ? " Listed in the change history." : ""}
          </p>
          {result.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="changeId" value={result.changeId} />
              <button type="submit" className={`${secondaryButton} k-btn-sm`} disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}

      {addons.length === 0 ? (
        <section className="st-grp k-ao-none p-3" aria-label="Add-ons on this site" data-addons-empty="">
          <p className="font-semibold">No add-ons are built into this site.</p>
          <p>
            Add-ons are included when the site is installed or updated: each one is put in the site's add-ons
            folder, checked, and built in. A running site never fetches code, so nothing can be added from
            this page.
          </p>
        </section>
      ) : (
        <section className="st-grp p-3" aria-label="Add-ons on this site">
          <ul className="k-ao-rows">
            {addons.map((a) => (
              <li className="k-ao-row" key={a.id} data-addon={a.id}>
                <AddonIcon name={a.name} />
                <div className="k-ao-t">
                  <Link to={`/admin/add-ons/${a.id}`} className="k-ao-name">
                    {a.name}
                  </Link>
                  <span className="k-ao-by">
                    {a.maker} <span className="k-ao-badge">{a.version}</span>
                  </span>
                </div>
                <div className="k-ao-more">
                  <div className="k-ao-tags">
                    {a.tags.map((t) => (
                      <Tag key={t}>{t}</Tag>
                    ))}
                  </div>
                  {a.problem && (
                    <p className="k-ao-alert" data-addon-problem="">
                      <span aria-hidden="true">!</span>
                      <span>
                        {a.name} {a.version} won't work with Kanati LMS {version}, so it can't be switched on.{" "}
                        <Link className="k-lnk" to={`/admin/add-ons/${a.id}`}>
                          See why
                        </Link>
                      </span>
                    </p>
                  )}
                </div>
                <Form method="post" className="k-ao-c">
                  <input type="hidden" name="intent" value={a.on ? "off" : "on"} />
                  <input type="hidden" name="id" value={a.id} />
                  <button
                    type="submit"
                    role="switch"
                    className="k-switch"
                    aria-checked={a.on}
                    aria-label={`${a.name} switched on`}
                    title={
                      a.on
                        ? `Switch ${a.name} off`
                        : a.problem
                          ? `${a.name} can't be switched on`
                          : `Check ${a.name}, then switch it on`
                    }
                    disabled={busy || (!a.on && Boolean(a.problem))}
                  />
                </Form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="st-grp" aria-labelledby="addons-make-h">
        <div className="st-gh">
          <h2 id="addons-make-h">Make an add-on</h2>
        </div>
        <div className="st-gnote">
          <p>
            An add-on is a folder holding one description file and its code. It is built into a site when the
            site is installed or updated, and stays off until someone switches it on here.
          </p>
        </div>
        <div className="k-skins-body pt-1">
          <div className="k-skin-make">
            <ol className="k-skin-steps">
              <li>Write its description file</li>
              <li>Write its code</li>
              <li>Put it in the site's add-ons folder</li>
              <li>Update the site: it is checked and built in</li>
              <li>Check it and switch it on here</li>
            </ol>
            <div className="k-skin-acts">
              <button
                type="button"
                className="k-btn k-btn-alt"
                aria-expanded={guide}
                aria-controls={guideId}
                onClick={() => setGuide((g) => !g)}
              >
                How to make an add-on
              </button>
            </div>
          </div>
          <div id={guideId} className="k-skin-guide" hidden={!guide}>
            <p>
              The description file, <code>addon.json</code>, says what the add-on is called and who made it,
              each place it adds something (a page, a dashboard panel, a button on a learner's Record,
              something it does when an event happens, its own settings), the access it needs, and anything it
              sends off the site. People read exactly that before they switch it on.
            </p>
            <p>
              Its code is handed one object and reaches the site only through it: the access it asked for and
              nothing else. Using anything else is refused and written to the audit log, and it can contact
              only the addresses its description file names.
            </p>
            <p>
              The product's own files explain each part: <code>docs/add-ons/description-file.md</code> for the
              description file, <code>docs/add-ons/interface.md</code> for what the code is handed, and{" "}
              <code>docs/add-ons/contributing.md</code> for the rules every add-on must meet. A skin needs no
              code: make one on the{" "}
              <Link to="/admin/add-ons/skins" className="k-lnk">
                Skins
              </Link>{" "}
              tab.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
