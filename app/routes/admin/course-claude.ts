import { data } from "react-router";
import { courseClaudeShape } from "~/config/request-shapes";
import { requireStaff } from "~/server/admin.server";
import {
  addJob,
  builderClaude,
  discardDraft,
  handOver,
  keepDraft,
  removeJob,
  undoKept,
} from "~/server/course-claude.server";
import { jsonInput } from "~/server/json-input";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/course-claude";

/**
 * The builder's side of the hand-over to Claude (docs/features/course-builder-claude.md, section 8): the list of
 * jobs for one course, Send to Claude, and Keep, Discard and Undo after Keep all on what Claude sends back. Each reply carries the list
 * and the drafts as they now are, so the screen shows only what has arrived.
 */

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, "courses.manage");
  return Response.json(
    await builderClaude(services.db, services.siteName, user, params.courseId, services.baseURL),
  );
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user } = await requireStaff(services, request, "courses.manage");
  if (request.method !== "POST") throw data("Not allowed.", { status: 405 });
  // Only a body of the right shape is read (app/config/request-shapes.ts).
  const input = await jsonInput(request, courseClaudeShape, 64 * 1024);
  if (!input.ok)
    return Response.json(
      { ok: false, message: "That could not be read. Reload and try again." },
      { status: input.status },
    );
  const body = input.data as Record<string, unknown>;
  const { db, siteName, baseURL } = services;
  const id = params.courseId;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  let result: { ok: boolean; message: string } & Record<string, unknown>;
  switch (text(body.intent)) {
    case "add":
      result = await addJob(db, user, id, {
        stage: text(body.stage),
        action: text(body.action),
        where: text(body.where) || undefined,
        detail: text(body.detail) || undefined,
        itemId: text(body.itemId) || undefined,
        blockId: text(body.blockId) || undefined,
      });
      break;
    case "remove":
      result = await removeJob(db, user, id, text(body.jobId));
      break;
    case "hand-over":
      result = await handOver(db, user, id, siteName, { build: body.build === true });
      break;
    case "keep":
      result = await keepDraft(db, user, id, text(body.draftId));
      break;
    case "discard":
      result = await discardDraft(db, user, id, text(body.draftId));
      break;
    case "undo-kept":
      result = await undoKept(
        db,
        user,
        id,
        Array.isArray(body.draftIds) ? body.draftIds.map((d) => text(d)) : [],
      );
      break;
    default:
      result = { ok: false, message: "That action is not recognised." };
  }
  return Response.json({ ...result, claude: await builderClaude(db, siteName, user, id, baseURL) });
}
