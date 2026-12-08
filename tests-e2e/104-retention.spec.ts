import pg from "pg";
import { setSiteSecret } from "../app/server/crypto.server";
import { E2E_SECRET } from "./people";
import {
  address,
  click,
  expect,
  fromAdminMenu,
  person,
  result,
  signedIn,
  sql,
  startSmoke,
  startsWith,
  test,
} from "./smoke";

startSmoke(test);

// The site's own clear-out and its way in to the database. Loaded by name: both are type-checked with the app, not
// with the browser tests.
const ACTIVITY = "../app/server/activity.server";
const DATABASE = "../app/server/db";
const clearOut = async (pool: pg.Pool, secret: string) => {
  const { pruneActivity } = (await import(/* @vite-ignore */ ACTIVITY)) as {
    pruneActivity: (db: unknown, now: Date, secret: string) => Promise<unknown>;
  };
  const { createDatabase } = (await import(/* @vite-ignore */ DATABASE)) as {
    createDatabase: (client: pg.Pool) => unknown;
  };
  await pruneActivity(createDatabase(pool), new Date(), secret);
};

test("SM104 a shorter keeping period for the email log removes the entries now past it", async ({
  browser,
}) => {
  const admin = address(104, "admin");
  const old = address(104, "old");
  const recent = address(104, "recent");
  await startsWith(
    "an administrator; the email log holds one entry 18 months old and one from last week, and is kept for 2 years",
    async () => {
      await sql(`delete from email_sends where user_id in (select id from "user" where email in ($1, $2))`, [
        old,
        recent,
      ]);
      await person(admin, "Ada Onehundredfour", "admin");
      const oldId = await person(old, "Olga Onehundredfour");
      const recentId = await person(recent, "Rex Onehundredfour");
      for (const [id, to, age] of [
        [oldId, old, "18 months"],
        [recentId, recent, "7 days"],
      ] as const)
        await sql(
          `insert into email_sends (batch_id, kind, user_id, to_email, status, attempts, created_at, sent_at)
           values (gen_random_uuid(), 'welcome', $1, $2, 'sent', 1, now() - $3::interval, now() - $3::interval)`,
          [id, to, age],
        );
      await sql(
        `insert into settings (key, value) values ('retention', $1)
         on conflict (key) do update set value = excluded.value`,
        [
          JSON.stringify({
            learning: 72,
            unusedAccounts: 24,
            emailLog: 24,
            examAnswers: 72,
            reviewComments: null,
            audit: 84,
            purchases: 72,
          }),
        ],
      );
    },
  );
  const page = await signedIn(browser, admin);
  await page.goto("/admin");

  await click("Select Data retention under Settings.", async () => {
    await fromAdminMenu(page, "Settings");
    await page.getByRole("link", { name: "Data retention" }).first().click();
    await expect(page).toHaveURL(/\/admin\/retention/);
  });
  await click("Change Email log to 1 year and select Review and save, then Save 1 change.", async () => {
    await page.getByLabel("Email log", { exact: true }).selectOption({ label: "1 year" });
    await page.getByRole("button", { name: "Review and save" }).click();
    await page.getByRole("button", { name: "Save 1 change" }).click();
    await expect(page.getByText("Data retention saved.")).toBeVisible();
  });
  await click("The site's hourly clear-out runs. (No person does this: the test sets it off.)", async () => {
    // The clear-out itself, as the site's own timer runs it each hour, on the same database.
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    try {
      setSiteSecret(E2E_SECRET);
      await clearOut(pool, E2E_SECRET);
    } finally {
      await pool.end();
    }
  });
  await click("Open the email log.", async () => {
    await fromAdminMenu(page, "Notifications and email log");
    await page.getByRole("link", { name: "Email log", exact: true }).click();
    await expect(page).toHaveURL(/tab=log/);
  });

  await result("The 18-month-old entry has gone and last week's is still there.", async () => {
    await expect(page.getByRole("row", { name: /Rex Onehundredfour/ }).first()).toBeVisible();
    await expect(page.getByText("Olga Onehundredfour")).toHaveCount(0);
  });
  await page.context().close();
});
