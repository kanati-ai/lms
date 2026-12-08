import { databaseSetting } from "./database-setting";

// Before each test file (test plan BD14): where the database tests are left out on purpose, the file never sees the
// word "none" as a database's address. tests/database-setting.ts takes it away for the whole run; this holds in a
// worker that was given its settings some other way.
if (databaseSetting(process.env.TEST_DATABASE_URL) === "left-out") delete process.env.TEST_DATABASE_URL;
