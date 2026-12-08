import pg from "pg";
import { userTypeOf } from "../app/config/permissions";
import { applyChange } from "../app/config/store.server";
import { claudePerson } from "../app/server/claude.server";
import { prepareEnrolmentTool, prepareSettingsTool } from "../app/server/claude-tools.server";
import { addJob, collectJobs, handOver, sendDraft } from "../app/server/course-claude.server";
import { setSiteSecret } from "../app/server/crypto.server";
import { createDatabase } from "../app/server/db";
import type { AppServices } from "../app/server/services";
import { screensURL } from "../playwright.screens.config";
import { demoUrl, sql } from "./db";

/**
 * Changes prepared by Claude on the sample academy, made by the same server functions Claude's tools call
 * (app/server/claude-tools.server.ts), so the Check before saving page shows exactly what Claude would prepare.
 */

const SITE = "Northfield Academy";

export async function withDb<T>(run: (db: ReturnType<typeof createDatabase>) => Promise<T>) {
  // The sample site's own secret (playwright.screens.config.ts), so people and results are read and stored as the
  // site stores them (decision 0059).
  setSiteSecret("screens-secret-that-is-long-enough-0123456789"); // gitleaks:allow (test-only value)
  const pool = new pg.Pool({ connectionString: demoUrl(), max: 1 });
  try {
    return await run(createDatabase(pool));
  } finally {
    await pool.end();
  }
}

/** Switches Claude connections on, as an administrator does on the Connect Claude page. */
export async function switchClaudeOn(adminId: string) {
  await withDb(async (db) => {
    const r = await applyChange(
      db,
      { id: adminId, kind: "person" },
      "claude",
      { on: true },
      { siteName: SITE },
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
  });
}

async function person(db: ReturnType<typeof createDatabase>, userId: string) {
  const r = await claudePerson({ db, siteName: SITE } as unknown as AppServices, userId);
  if (!r.person) throw new Error(`Claude can't act for this person: ${r.refusal}`);
  return r.person;
}

/** The address of the Check before saving page for the change prepared. */
function checkPath(text: string) {
  const m = text.match(/\/admin\/claude\/check\/[0-9a-f-]+/);
  if (!m) throw new Error(`Not prepared: ${text}`);
  return m[0];
}

export async function prepareEnrolment(
  userId: string,
  input: { courseId: string; groupName?: string; emails?: string[]; dueDate?: string },
) {
  return withDb(async (db) => {
    const r = await prepareEnrolmentTool(db, await person(db, userId), screensURL, input);
    return { path: checkPath(r.text), reply: r.text };
  });
}

export async function prepareSettings(userId: string, section: string, changes: Record<string, unknown>) {
  return withDb(async (db) => {
    const r = await prepareSettingsTool(db, await person(db, userId), screensURL, SITE, section, changes);
    return { path: checkPath(r.text), reply: r.text };
  });
}

/**
 * A Claude app connected for this person, as when they approve it on the site: the approval and a live token,
 * so the course builder says Claude is connected.
 */
export async function connectClaudeApp(userId: string) {
  const client = "screens-claude-app";
  await sql(
    `insert into oauth_client (id, client_id, name, redirect_uris, created_at, updated_at)
       values ($1, $1, 'Claude', '{https://claude.ai/api/mcp/auth_callback}', now(), now()) on conflict do nothing`,
    [client],
  );
  await sql(
    `insert into oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
       values (gen_random_uuid()::text, $1, $2, '{openid,offline_access}', now() - interval '3 days', now())`,
    [client, userId],
  );
  await sql(
    `insert into oauth_refresh_token (id, token, client_id, user_id, scopes, expires_at, created_at)
       values (gen_random_uuid()::text, gen_random_uuid()::text, $1, $2, '{openid,offline_access}', now() + interval '20 days', now())`,
    [client, userId],
  );
}

type Job = Parameters<typeof addJob>[3];
type Draft = Omit<Parameters<typeof sendDraft>[2], "courseId" | "jobId">;

/**
 * A course part-way through the builder with Claude: jobs the person picked and handed over, Claude collecting
 * them, and the drafts it sent back, each through the server functions the builder and Claude's tools use.
 * `work` pairs each job with the draft Claude sent for it (or none yet); `later` are jobs added after hand-over.
 */
export async function claudeAtWork(
  userId: string,
  courseId: string,
  work: { job: Job; draft?: Draft }[],
  later: Job[] = [],
) {
  await withDb(async (db) => {
    const person = { id: userId, permissions: userTypeOf("admin").permissions };
    const ids: string[] = [];
    for (const w of work) {
      const r = await addJob(db, person, courseId, w.job);
      if (!r.ok) throw new Error(r.message);
      ids.push(r.job.id);
    }
    const handed = await handOver(db, person, courseId, SITE);
    if (!handed.ok) throw new Error(handed.message);
    const collected = await collectJobs(db, person, courseId);
    if (!collected.ok) throw new Error(collected.message);
    for (const [i, w] of work.entries()) {
      if (!w.draft) continue;
      const r = await sendDraft(db, person, { ...w.draft, courseId, jobId: ids[i] });
      if (!r.ok) throw new Error(r.message);
    }
    for (const job of later) {
      const r = await addJob(db, person, courseId, job);
      if (!r.ok) throw new Error(r.message);
    }
  });
}

/** A settings section changed as an administrator would, through the same checked change. */
export async function changeSettings(
  adminId: string,
  key: Parameters<typeof applyChange>[2],
  value: unknown,
) {
  await withDb(async (db) => {
    const r = await applyChange(db, { id: adminId, kind: "person" }, key, value, { siteName: SITE });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
  });
}
