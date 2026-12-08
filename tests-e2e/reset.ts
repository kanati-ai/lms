import { sql } from "./db";

/**
 * Clears request counters so one test file's sign-ins do not use up another's allowance.
 * The limits themselves are tested on their own (B8).
 */
export async function resetRequestLimits() {
  await sql("delete from request_limits");
}

/**
 * The site-wide settings every browser test file starts from: the defaults, with the first-visit tour and the
 * getting-started courses off (each is tested on its own, AL5, AM8, AN7), and no second sign-in check (BV). global-setup.ts writes the same.
 */
export const startingSettings: Record<string, unknown> = {
  // The plan when starting a course is tested on its own too.
  help: { tourOn: false, startersOn: false, planOn: false },
  // The second sign-in check (decision 34) is tested on its own.
  sessions: { checkTypes: [] },
  // Security alerts are tested on their own: off here, so the refusals
  // other tests make on purpose raise none.
  securityAlerts: { signInRefusals: 0, accessRefusals: 0, rejectedInput: 0, limitsReached: 0, examFlags: 0 },
};

/** The accounts every browser test file may sign in as, created by global-setup.ts: email, name and user type. */
export const startingPeople: [string, string, string][] = [
  ["admin@example.test", "Ada Admin", "admin"],
  ["learner@example.test", "Lee Learner", "learner"],
  ["reviewer@example.test", "Rae Reviewer", "reviewer"],
  ["content@example.test", "Cam Content", "content-manager"],
  ["reporter@example.test", "Rob Reporter", "reporter"],
  ["limit@example.test", "Lim Limit", "learner"],
];

/**
 * Creates any starting account that is missing. The visitor demo's files (65, 66) load the example set, which
 * removes every learner; they call this when they end, so a file run after them still finds Lee Learner.
 */
export async function restoreStartingPeople() {
  for (const [email, name, role] of startingPeople)
    await sql(
      `insert into "user" (id, name, email, email_verified, role, created_at, updated_at)
       values (gen_random_uuid(), $1, $2, true, $3, now(), now()) on conflict (email) do nothing`,
      [name, email, role],
    );
}

/** Puts the site-wide settings and their change history back to the starting point. */
export async function resetSettings() {
  await sql("delete from setting_changes");
  await sql("delete from settings");
  for (const [key, value] of Object.entries(startingSettings))
    await sql("insert into settings (key, value) values ($1, $2)", [key, JSON.stringify(value)]);
  await ensurePrivacyNotice();
}

/**
 * A published privacy notice that nobody is asked to confirm, as a site needs one before learners can use it
 * (ASVS 8.3.3). Files that test the notices themselves remove it and put it back.
 */
export async function ensurePrivacyNotice() {
  await sql(
    `insert into policy_versions (doc, version, body, changes, reaccept)
     select 'privacy', 1, 'The browser tests'' privacy notice.', '', false
     where not exists (select 1 from policy_versions where doc = 'privacy')`,
  );
}

/**
 * Called once at the top of every browser test file. The file starts from
 * the starting settings whatever ran before it, and puts them back when it ends, so no file depends on the order
 * the files run in or on which of GitHub's four groups it lands in.
 */
export function startFromKnownSettings(t: {
  beforeAll(fn: () => Promise<void>): void;
  afterAll(fn: () => Promise<void>): void;
}) {
  t.beforeAll(resetSettings);
  t.afterAll(resetSettings);
}
