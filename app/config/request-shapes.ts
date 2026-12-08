import { z } from "zod";

/**
 * The shapes of the JSON the site's own pages send to its addresses (ASVS 5.1.3, 13.2.2), each read through
 * app/server/json-input.ts: every field named, with its type and length, and any field not named refused.
 */

const id = z.string().max(100);
const ids = z.array(id).max(100);

/** A learner's answer to a question, in each of its formats (app/config/questions.ts, Response). */
export const answerShape = z.discriminatedUnion("format", [
  z.object({ format: z.literal("single"), optionId: id }).strict(),
  z.object({ format: z.literal("multiple"), optionIds: ids }).strict(),
  z.object({ format: z.literal("truefalse"), answer: z.boolean() }).strict(),
  z.object({ format: z.literal("gap"), answers: z.array(z.string().max(500)).max(100) }).strict(),
  z
    .object({
      format: z.literal("matching"),
      matches: z.record(id, id).refine((m) => Object.keys(m).length <= 100, "Too many pairs."),
    })
    .strict(),
  z.object({ format: z.literal("order"), stepIds: ids }).strict(),
]);

/** Time spent on a course (app/routes/learn/time-api.ts): seconds since the last report. */
export const timeShape = z.object({ seconds: z.number().finite().min(0).max(86_400) }).strict();

/** Where the learner is in a course (app/routes/learn/place-api.ts). */
export const placeShape = z.object({ itemId: z.string().regex(/^[a-z0-9-]{6,40}$/) }).strict();

/** Practice in a course (app/routes/learn/check-api.ts). */
export const checkShape = z
  .object({
    action: z.enum(["mark", "quick", "draw", "warm-up"]).optional(),
    itemId: id,
    questionId: id.optional(),
    version: z.number().int().min(0).max(1_000_000).optional(),
    response: answerShape.optional(),
    attempt: z.number().int().min(0).max(1_000).optional(),
    blockId: id.optional(),
    optionId: id.optional(),
  })
  .strict();

/** An exam's steps (app/routes/learn/exam-api.ts). */
export const examShape = z
  .object({
    action: z.enum(["start", "events", "answer", "submit"]),
    attemptId: id.optional(),
    questionId: id.optional(),
    response: answerShape.nullable().optional(),
    moveTo: z.number().int().min(0).max(10_000).optional(),
    events: z
      .array(
        z
          .object({
            kind: z.string().max(40),
            at: z.string().max(40),
            questionId: id.optional(),
            seconds: z.number().finite().min(0).max(1_000_000).optional(),
          })
          .strict(),
      )
      .max(200)
      .optional(),
  })
  .strict();

/** A course package's own record of progress (app/routes/learn/scorm-api.ts). */
export const scormShape = z
  .object({
    action: z.enum(["launch", "save"]),
    again: z.boolean().optional(),
    attemptId: id.optional(),
    // The package's own values, named as the SCORM standard names them: text, numbers and true or false only.
    data: z
      .record(z.string().max(255), z.union([z.string().max(64_000), z.number(), z.boolean(), z.null()]))
      .refine((d) => Object.keys(d).length <= 10_000, "Too many values.")
      .optional(),
    terminated: z.boolean().optional(),
  })
  .strict();

/** A browser's error report (app/routes/api.client-log.ts). */
export const clientLogShape = z
  .object({
    kind: z.string().max(40),
    message: z.string().max(20_000),
    stack: z.string().max(20_000).optional(),
    path: z.string().max(2_000).optional(),
    userAgent: z.string().max(500).optional(),
  })
  .strict();

/**
 * Saving a course's draft (app/routes/admin/course-save.ts). The course itself is then checked against the course
 * model, field by field (app/config/course-model.ts, courseSchema), before anything is saved.
 */
export const courseSaveShape = z
  .object({ rev: z.number().int().min(0), doc: z.record(z.string(), z.unknown()) })
  .strict();

/** Asking Claude about a course (app/routes/admin/course-claude.ts). */
const text = (max: number) => z.string().max(max);
export const courseClaudeShape = z.discriminatedUnion("intent", [
  z
    .object({
      intent: z.literal("add"),
      stage: text(40),
      action: text(60),
      where: text(200).optional(),
      detail: text(4_000).optional(),
      itemId: id.optional(),
      blockId: id.optional(),
    })
    .strict(),
  z.object({ intent: z.literal("remove"), jobId: id }).strict(),
  z.object({ intent: z.literal("hand-over"), build: z.boolean().optional() }).strict(),
  z.object({ intent: z.literal("keep"), draftId: id }).strict(),
  z.object({ intent: z.literal("discard"), draftId: id }).strict(),
  z.object({ intent: z.literal("undo-kept"), draftIds: z.array(id).min(1).max(200) }).strict(),
]);

/**
 * Saving a question (app/routes/admin/question.tsx); the question itself is then checked against the question
 * model (app/config/questions.ts, questionSchema).
 */
export const questionSaveShape = z
  .object({ content: z.record(z.string(), z.unknown()), status: z.enum(["draft", "ready"]).optional() })
  .strict();

/**
 * Importing questions (app/routes/admin/bank-import.tsx); each row is then checked as the import reads it.
 */
export const bankImportShape = z
  .object({
    intent: z.enum(["check", "apply", "undo"]),
    format: text(20).optional(),
    rows: z
      .array(z.record(z.string().max(200), z.string().max(10_000)))
      .max(5_000)
      .optional(),
    changeId: id.optional(),
  })
  .strict();

/** A course package's file list and its finishing step (app/routes/admin/course-scorm.ts). */
export const packageStepShape = z.discriminatedUnion("step", [
  z
    .object({
      step: z.literal("start"),
      fileName: text(300),
      manifest: z.string().max(2_000_000),
      files: z
        .array(z.object({ path: z.string().max(1_000), size: z.number().int().min(0) }).strict())
        .max(20_000),
    })
    .strict(),
  z.object({ step: z.literal("finish"), packageId: z.string().uuid() }).strict(),
]);

/** Asking for a package's launch address to try it out (app/routes/admin/course-xapi-launch.ts). */
export const xapiLaunchShape = z.object({ packageId: z.string().uuid() }).strict();

/**
 * Review notes on a test site (app/routes/review-notes.ts, decision 65): adding a note on part of a page, changing
 * one's own open note, or deleting it. The note's words are at most 4,000 characters; the server cleans the address
 * again and cuts each other value to the length it keeps.
 */
const noteId = z.number().int().min(1).max(2_147_483_647);
const noteWords = z.string().max(4_000);
export const reviewNoteShape = z.discriminatedUnion("intent", [
  z
    .object({
      intent: z.literal("add"),
      path: z.string().max(2_000),
      title: z.string().max(1_000),
      selector: z.string().max(1_000),
      elementText: z.string().max(1_000),
      viewport: z.number().int().min(0).max(100_000),
      scheme: z.enum(["light", "dark"]),
      text: noteWords,
    })
    .strict(),
  z.object({ intent: z.literal("edit"), id: noteId, text: noteWords }).strict(),
  z.object({ intent: z.literal("delete"), id: noteId }).strict(),
]);

/**
 * A question written in the builder's test pop-up (app/routes/admin/course-questions.ts, decision 0078): the bank it
 * is kept in, the question (null for a new one), its content, checked against the question model before it is saved,
 * and whether it is ready.
 */
export const builderQuestionShape = z
  .object({
    bankId: z.string().uuid(),
    questionId: z.string().uuid().nullable(),
    content: z.record(z.string(), z.unknown()),
    status: z.enum(["draft", "ready"]),
  })
  .strict();
