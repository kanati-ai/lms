import { setSiteSecret } from "~/server/crypto.server";

/** The site's secret in the tests, set as each entry point sets it, so people are stored as a site stores them. */
export const TEST_SITE_SECRET = "tests-site-secret-long-enough-for-every-test-0123456789"; // gitleaks:allow (test-only value)

// Decision 0059: names and addresses are sealed and opened with it at the database layer.
setSiteSecret(TEST_SITE_SECRET);
