import { data, Form, useNavigation } from "react-router";
import { DetailPage, DetailSummary } from "~/components/detail-parts";
import { secondaryButton } from "~/components/forms";
import { CardHead, KIcon, PhoneHead, SetRow } from "~/components/kanati";
import { PackageRulesCards } from "~/components/package-rules-list";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { RULES } from "~/server/package-checks/rules";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/package-rules";

export const handle: FrameHandle = {
  title: "Package check rules",
  guides: ["ADM-CRS-RF-02"],
  frame: { title: "heading", sub: () => "What every uploaded package is checked against" },
};

export function meta() {
  return [{ title: "Package check rules | Administration" }];
}

/**
 * The short guide behind each rule an uploaded package is checked against, and the site's setting for what happens
 * when a package fails them (docs/features/package-checks.md).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, ["courses.manage", "courses.review"]);
  const settings = await loadSettings(services.db, services.siteName);
  return {
    blockOnFailure: settings.courseKit.blockOnFailure,
    olderXapiLaunch: settings.courseKit.olderXapiLaunch,
    canEdit: user.permissions.includes("settings.manage") && !user.demo,
  };
}

type Result = { ok: boolean; message: string; changeId?: string | null };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, "settings.manage");
  const form = await request.formData();
  if (form.get("intent") === "undo") {
    const r = await undoAnyChange(
      services.db,
      actor,
      access,
      String(form.get("changeId")),
      services.siteName,
    );
    return data<Result>(r, { status: r.ok ? 200 : 409 });
  }
  // Each card saves its own switch and keeps the other as it is.
  const current = (await loadSettings(services.db, services.siteName)).courseKit;
  const next =
    form.get("intent") === "xapi-launch"
      ? { ...current, olderXapiLaunch: form.get("olderXapiLaunch") === "1" }
      : { ...current, blockOnFailure: form.get("blockOnFailure") === "1" };
  const r = await applyChange(services.db, actor, "courseKit", next, { siteName: services.siteName });
  if (!r.ok)
    return data<Result>({ ok: false, message: Object.values(r.errors)[0] ?? "Not saved." }, { status: 400 });
  return data<Result>({ ok: true, message: r.changeId ? "Saved." : "No changes.", changeId: r.changeId });
}

export default function PackageRules({ loaderData, actionData }: Route.ComponentProps) {
  const { blockOnFailure, olderXapiLaunch, canEdit } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <DetailPage narrow>
      <PhoneHead title="Package check rules" sub="What every uploaded package is checked against" />
      <DetailSummary
        label="About these rules"
        mark={
          <span className="k-dp-mk" aria-hidden="true">
            <KIcon name="check" size={20} />
          </span>
        }
        lines={
          <p>
            Every SCORM, cmi5 or xAPI package uploaded to a course is checked against these rules, whatever
            tool made it. Each finding on a course's Package checks page links here.
          </p>
        }
        facts={[
          { name: "Rules", value: RULES.length },
          {
            name: "A package that fails",
            value: blockOnFailure ? "Holds its course back" : "Is shown, not held back",
          },
        ]}
      />
      {actionData && (
        <div
          className={`k-note flex flex-wrap items-center justify-between gap-3 ${
            actionData.ok ? "k-note-ok" : "k-note-bad"
          }`}
        >
          <p role={actionData.ok ? "status" : "alert"}>
            {actionData.message}
            {actionData.changeId ? " Listed in the change history." : ""}
          </p>
          {actionData.changeId && (
            <Form method="post">
              <input type="hidden" name="intent" value="undo" />
              <input type="hidden" name="changeId" value={actionData.changeId} />
              <button type="submit" className={secondaryButton} disabled={busy}>
                Undo
              </button>
            </Form>
          )}
        </div>
      )}
      <section aria-labelledby="hold-h" className="k-card">
        <CardHead
          id="hold-h"
          title="When a package fails its checks"
          sub="For every course on this site. An administrator can still record why an exception is accepted for one package."
        />
        {canEdit ? (
          <Form method="post" key={String(blockOnFailure)}>
            <SetRow
              label="Hold the course back until it is fixed"
              htmlFor="hold-on"
              hint="On: the course can't go to review or be published until its packages pass or an exception is recorded. Off: the findings are shown but don't hold it back."
              hintId="hold-on-hint"
              fit
            >
              <input
                id="hold-on"
                type="checkbox"
                name="blockOnFailure"
                value="1"
                defaultChecked={blockOnFailure}
                aria-describedby="hold-on-hint"
                className="k-switch"
              />
            </SetRow>
            <div className="k-cf">
              <button type="submit" className="k-btn k-btn-pri order-last" disabled={busy}>
                Save
              </button>
            </div>
          </Form>
        ) : (
          <p className="k-cb">
            {blockOnFailure
              ? "On this site, a course whose package fails its checks can't go to review or be published until it is fixed or an administrator records an exception."
              : "On this site, failed checks are shown but don't hold a course back."}
          </p>
        )}
      </section>
      <section aria-labelledby="xapi-launch-h" className="k-card">
        <CardHead
          id="xapi-launch-h"
          title="The older xAPI launch"
          sub="cmi5 courses fetch their credential once they have opened, so nothing secret is in the address they open at. Older xAPI courses are given it in that address, which the security standard this site follows (OWASP ASVS 3.1.1) does not allow."
        />
        {canEdit ? (
          <Form method="post" key={String(olderXapiLaunch)}>
            <input type="hidden" name="intent" value="xapi-launch" />
            <SetRow
              label="Allow the older xAPI launch"
              htmlFor="xapi-older"
              hint="Off (the standard setting): older xAPI courses do not open, and say why. On: they open with their credential in the address, as an exception to the standard; it lasts only for that launch."
              hintId="xapi-older-hint"
              fit
            >
              <input
                id="xapi-older"
                type="checkbox"
                name="olderXapiLaunch"
                value="1"
                defaultChecked={olderXapiLaunch}
                aria-describedby="xapi-older-hint"
                className="k-switch"
              />
            </SetRow>
            <div className="k-cf">
              <button type="submit" className="k-btn k-btn-pri order-last" disabled={busy}>
                Save the launch setting
              </button>
            </div>
          </Form>
        ) : (
          <p className="k-cb">
            {olderXapiLaunch
              ? "On this site, older xAPI courses open with their credential in the address, as an exception to the standard."
              : "On this site, older xAPI courses do not open; cmi5 courses do."}
          </p>
        )}
      </section>
      <PackageRulesCards />
    </DetailPage>
  );
}
