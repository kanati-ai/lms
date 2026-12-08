import { data, Form, useNavigation } from "react-router";
import { DetailPage, DetailSummary } from "~/components/detail-parts";
import { secondaryButton } from "~/components/forms";
import { CardHead, KIcon, PhoneHead } from "~/components/kanati";
import { REVIEW_RULES, type ReviewRule, RULE_CHOICES } from "~/config/review-rule";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/review-rules";

export const handle: FrameHandle = {
  title: "Review and sign-off",
  guides: ["ADM-RVW-EX-02"],
  frame: { title: "heading", sub: () => "What a course needs before it is published" },
};

export function meta() {
  return [{ title: "Review and sign-off | Administration" }];
}

/**
 * Review and sign-off (decision 0075): the site's rule for what every course needs before it is published, a review,
 * a review and a final sign-off, or neither. The course builder shows designers the rule, and the server holds every
 * publish to it.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, ["settings.manage", "courses.manage"]);
  const settings = await loadSettings(services.db, services.siteName);
  return {
    rule: settings.courseReview.rule,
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
  const r = await applyChange(
    services.db,
    actor,
    "courseReview",
    { rule: String(form.get("rule") ?? "") },
    { siteName: services.siteName },
  );
  if (!r.ok)
    return data<Result>({ ok: false, message: Object.values(r.errors)[0] ?? "Not saved." }, { status: 400 });
  return data<Result>({ ok: true, message: r.changeId ? "Saved." : "No changes.", changeId: r.changeId });
}

export default function ReviewRules({ loaderData, actionData }: Route.ComponentProps) {
  const { rule, canEdit } = loaderData;
  const busy = useNavigation().state !== "idle";
  return (
    <DetailPage narrow>
      <PhoneHead title="Review and sign-off" sub="What a course needs before it is published" />
      <DetailSummary
        label="About this rule"
        mark={
          <span className="k-dp-mk" aria-hidden="true">
            <KIcon name="check" size={20} />
          </span>
        }
        lines={
          <p>
            One rule for every course on this site. Designers see it on their course's Review stage, and the
            site checks it again whenever anyone publishes.
          </p>
        }
        facts={[{ name: "Before a course is published", value: RULE_CHOICES[rule].label }]}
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
      <section aria-labelledby="rule-h" className="k-card">
        <CardHead
          id="rule-h"
          title="Before a course is published"
          sub="A course in review always waits for its reviewers. A version already published stays published."
        />
        {canEdit ? (
          <Form method="post" key={rule} className="k-cb">
            <fieldset className="flex flex-col gap-3" data-review-rule="">
              <legend className="sr-only">Before a course is published</legend>
              {REVIEW_RULES.map((r: ReviewRule) => (
                <label key={r} className="flex min-h-11 items-start gap-3">
                  <input
                    type="radio"
                    name="rule"
                    value={r}
                    defaultChecked={r === rule}
                    aria-describedby={`rule-${r}-hint`}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-(--accf)"
                  />
                  <span className="flex flex-col">
                    <span className="font-semibold">{RULE_CHOICES[r].label}</span>
                    <span id={`rule-${r}-hint`} className="text-(--tx2) text-sm">
                      {RULE_CHOICES[r].hint}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="k-cf">
              <button type="submit" className="k-btn k-btn-pri order-last" disabled={busy}>
                Save
              </button>
            </div>
          </Form>
        ) : (
          <p className="k-cb" data-review-rule-now="">
            {RULE_CHOICES[rule].says} An administrator sets this.
          </p>
        )}
      </section>
    </DetailPage>
  );
}
