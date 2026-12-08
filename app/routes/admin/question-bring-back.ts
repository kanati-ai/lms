import { eq } from "drizzle-orm";
import { data, redirect } from "react-router";
import { auditEvents, questionExposure } from "~/db/schema";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/question-bring-back";

/** Brings back a rested question: its count of times shown in exams starts again (docs/features/exam-integrity.md). */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  if (!/^[0-9a-f-]{36}$/.test(params.questionId))
    throw data("That question could not be found.", { status: 404 });
  await services.db
    .update(questionExposure)
    .set({ shown: 0, since: new Date() })
    .where(eq(questionExposure.questionId, params.questionId));
  await services.db.insert(auditEvents).values({
    actorId: actor.id,
    actorKind: actor.kind,
    action: "question.bring-back",
    target: params.questionId,
    details: { questionId: params.questionId },
  });
  throw redirect(`/admin/courses/banks/${params.bankId}/questions/${params.questionId}`);
}
