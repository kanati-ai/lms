import { rmSync, writeFileSync } from "node:fs";
import { outboxFile, storageDir } from "../playwright.config";
import { testPool } from "./db";
import { startingPeople, startingSettings } from "./reset";

/** Empties the disposable database and creates the starting accounts. */
export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL ?? "";
  if (!url || url === process.env.DATABASE_URL) {
    throw new Error(
      "Refusing to run: TEST_DATABASE_URL must be set and must not be the development database.",
    );
  }
  writeFileSync(outboxFile, "");
  rmSync(storageDir, { recursive: true, force: true });
  const pool = testPool();
  await pool.query(`truncate table session, account, verification, rate_limit,
    request_limits, settings, setting_changes, audit_events, groups, courses, course_files, scorm_packages, scorm_package_files, scorm_attempts, question_banks, questions, question_versions, question_responses, exam_attempts, exam_adjustments, exam_result_changes, enrolments, course_groups, item_progress, certificates, course_sources, course_source_versions, review_rounds, review_reviewers, review_comments, sign_in_events, learning_time, person_notes, group_managers, person_fields, question_exposure, exam_attempt_events, exam_integrity_flags, policy_versions, policy_acceptances, deletion_requests, self_signups, email_sends, email_preferences, site_secrets, addon_records, addon_files, "user" restart identity cascade`);
  for (const [email, name, role] of startingPeople) {
    await pool.query(
      `insert into "user" (id, name, email, email_verified, role, created_at, updated_at) values (gen_random_uuid(), $1, $2, true, $3, now(), now())`,
      [name, email, role],
    );
  }
  // The starting settings every file begins from (tests-e2e/reset.ts).
  for (const [key, value] of Object.entries(startingSettings))
    await pool.query("insert into settings (key, value) values ($1, $2)", [key, JSON.stringify(value)]);
  await pool.end();
}
