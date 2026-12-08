import type { Permission } from "~/config/permissions";
import { type Actor, loadSettings } from "~/config/store.server";
import { getCourse } from "~/server/courses.server";
import {
  remindReviewer,
  replaceReviewer,
  saveApproverBrief,
  sendQuestions,
  setApprover,
  setSummaryOn,
  withdrawReviewer,
} from "~/server/review-stage.server";
import { addComment, resolveComment } from "~/server/reviews.server";
import type { AppServices } from "~/server/services";

/**
 * The Review stage's form actions in the course builder (decision 0075), one name each, so the builder's route reads
 * them in one place. Null for a name that is not one of them. Every action checks who is asking itself.
 */
export async function reviewStageAction(
  services: AppServices,
  actor: Actor,
  permissions: readonly Permission[],
  courseId: string,
  intent: string,
  form: FormData,
): Promise<{ message: string; error: boolean } | null> {
  const s = (k: string) => String(form.get(k) ?? "");
  const out = (r: { ok: boolean; message: string }) => ({ message: r.message, error: !r.ok });
  const site = services.siteName;
  switch (intent) {
    case "remind":
      return out(await remindReviewer(services.db, actor, permissions, courseId, s("userId"), site));
    case "withdraw-reviewer":
      return out(await withdrawReviewer(services.db, actor, permissions, courseId, s("userId"), site));
    case "replace-reviewer": {
      const custom = (await loadSettings(services.db, site)).userTypes.custom;
      if (!s("toId")) return { message: "Choose who takes over.", error: true };
      return out(
        await replaceReviewer(
          services.db,
          actor,
          permissions,
          custom,
          courseId,
          s("userId"),
          s("toId"),
          site,
        ),
      );
    }
    case "approver": {
      const custom = (await loadSettings(services.db, site)).userTypes.custom;
      return out(await setApprover(services.db, actor, permissions, custom, courseId, s("approverId"), site));
    }
    case "approver-brief":
      return out(await saveApproverBrief(services.db, actor, permissions, courseId, s("brief")));
    case "ask":
      return out(
        await addComment(services.db, actor, permissions, courseId, {
          anchor: null,
          text: s("text"),
          parentId: s("commentId"),
          hold: true,
        }),
      );
    case "send-questions": {
      const course = await getCourse(services.db, courseId);
      if (!course) return { message: "That course could not be found.", error: true };
      return out(
        await sendQuestions(services.db, actor, permissions, courseId, s("userId"), course.doc, site),
      );
    }
    case "done":
    case "not-done":
      return out(
        await resolveComment(
          services.db,
          actor,
          permissions,
          courseId,
          s("commentId"),
          intent === "not-done",
        ),
      );
    case "summary":
      return out(await setSummaryOn(services.db, actor, permissions, courseId, s("on") === "1"));
    default:
      return null;
  }
}
