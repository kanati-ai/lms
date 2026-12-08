import { index, layout, prefix, type RouteConfig, route } from "@react-router/dev/routes";

/**
 * Example pages that exist for the browser tests and for development only (ASVS 14.2.2): built into the
 * development server, and into a build made with KANATI_TEST_PAGES=on (the browser tests' own build,
 * playwright.config.ts and the local checks). A live build leaves them out, so they are not on a live site at all.
 */
export const withTestPages = (env: Record<string, string | undefined> = process.env) =>
  env.NODE_ENV === "development" || env.KANATI_TEST_PAGES === "on";
const testPages = withTestPages();
const only = <T>(pages: T[]) => (testPages ? pages : []);

export default [
  index("routes/home.tsx"),
  route("health", "routes/health.ts"),
  route("sign-in", "routes/sign-in.tsx"),
  // The second sign-in check (decision 0034).
  route("sign-in/check", "routes/sign-in-check.tsx"),
  // Where signing in lands: the Dashboard while the site is being set up, for those who set it up (rule A19).
  route("start", "routes/start.ts"),
  // Signing in with a passkey or security key, and confirming who you are before the riskiest actions (ASVS V2.3.2,
  // V3.3.4, V4.3.3).
  route("sign-in/passkey", "routes/sign-in-passkey.ts"),
  route("account/confirm", "routes/account/confirm.tsx"),
  // Search boxes send their words here, so they never go in an address (ASVS 8.3.1).
  route("search-words", "routes/search-words.ts"),
  // How long the sign-in has left, for the warning before a timed sign-out (WCAG 2.2.1).
  route("session-state", "routes/session-state.ts"),
  route("api/auth/*", "routes/api.auth.ts"),
  route("api/client-log", "routes/api.client-log.ts"),
  // Review notes on a test site (decision 65): "Page not found" while the hosting's switch is off.
  route("review-notes", "routes/review-notes.ts"),
  // The API for other systems (decision 43): "Page not found" while the hosting's Integrations switch is off.
  route("api/v1/*", "integrations/connections/routes/api.ts"),
  // Claude's connection (decision 0015).
  route("mcp", "routes/mcp.ts"),
  route("xapi/*", "routes/xapi.ts"),
  route("xapi-session/:sessionId", "routes/xapi-session.ts"),
  route(".well-known/*", "routes/well-known.ts"),
  route("connect/continue", "routes/connect-continue.ts"),
  route("connect/approve", "routes/connect-approve.tsx"),
  route("connect/refused", "routes/connect-refused.tsx"),
  route("connect/problem", "routes/connect-problem.tsx"),
  route("files/*", "routes/files.ts"),
  // Course purchases (decision 42), part of the Integrations package: each answers "Page not found" while the
  // hosting's release switch is off. The webhook Stripe calls is versioned, as every address other systems call.
  route("courses", "integrations/payments/routes/storefront.tsx"),
  route("courses/:courseId", "integrations/payments/routes/public-course.tsx"),
  route("buy/:courseId", "integrations/payments/routes/buy.ts"),
  route("buy/:courseId/done", "integrations/payments/routes/done.tsx"),
  route("api/v1/integrations/stripe/webhook", "integrations/payments/routes/webhook.ts"),
  // Single sign-on (decision 44), part of the Integrations package: the start address another site may link to,
  // and the return address the login service sends people back to. "Page not found" while the switch is off.
  // A SAML connection also has its SAML return address, where its login service posts the answer, and this site's
  // details (its metadata) for that login service to read.
  route("sso/:slug/start", "integrations/sso/routes/start.ts"),
  route("sso/:slug/metadata", "integrations/sso/routes/metadata.ts"),
  route("sign-in/sso/:slug/return", "integrations/sso/routes/return.tsx"),
  route("sign-in/sso/:slug/saml", "integrations/sso/routes/saml.ts"),
  // The list of published add-ons, on a site that serves it (docs/features/published-add-ons.md).
  route("add-ons/*", "routes/published-addons.ts"),
  ...only([route("learn/example", "routes/learn/example.tsx")]),
  route("learn/:courseId/scorm/:itemId", "routes/learn/scorm-api.ts"),
  route("learn/:courseId/exam/:itemId", "routes/learn/exam-api.ts"),
  route("learn/:courseId/check", "routes/learn/check-api.ts"),
  route("learn/:courseId/time", "routes/learn/time-api.ts"),
  route("learn/:courseId/place", "routes/learn/place-api.ts"),
  // Evidence tasks and live sessions (decision 0077): the learner's evidence and place, and evidence files.
  route("learn/:courseId/evidence/:itemId", "routes/learn/evidence-api.ts"),
  route("learn/:courseId/session/:itemId", "routes/learn/session-api.ts"),
  route("evidence-files/:fileId", "routes/evidence-file.ts"),
  route("certificates/:certId", "routes/certificate.ts"),
  route("check/:number?", "routes/check.tsx"),
  route("consent", "routes/consent.tsx"),
  // Until a privacy notice is published, learners wait here (ASVS 8.3.3).
  route("not-open", "routes/not-open.tsx"),
  route("welcome", "routes/welcome.tsx"),
  route("terms", "routes/policy.tsx", { id: "public-terms" }),
  route("privacy", "routes/policy.tsx", { id: "public-privacy" }),
  route("accessibility", "routes/statement.tsx", { id: "public-accessibility" }),
  route("ai", "routes/statement.tsx", { id: "public-ai" }),
  // The learner pages' earlier addresses (docs/features/learner-design.md, section 1).
  route("my-learning", "routes/old-address.ts", { id: "old-my-learning" }),
  route("my-record", "routes/old-address.ts", { id: "old-my-record" }),
  route("my-record/file", "routes/old-address.ts", { id: "old-my-record-file" }),
  layout("routes/app/layout.tsx", [
    route("home", "routes/app/home.tsx"),
    route("learning", "routes/app/learning.tsx"),
    route("learn/:courseId", "routes/learn/course.tsx"),
    route("learn/:courseId/about", "routes/learn/about.tsx"),
    // Starting a course with a plan, and the follow-up quizzes after it (decision 0073).
    route("learn/:courseId/start", "routes/learn/start.tsx"),
    route("learn/:courseId/follow-up", "routes/learn/follow-up.tsx"),
    route("catalogue", "routes/app/catalogue.tsx"),
    route("record", "routes/app/record.tsx"),
    route("record/file", "routes/app/record-file.ts"),
    route("certificates", "routes/app/certificates-redirect.ts"),
    route("notifications", "routes/app/notifications.tsx"),
    // A learner's own question opens over Help, at its own address (docs/features/kanati-style.md, "Pop-ups").
    route("help", "routes/app/help.tsx", [route("requests/:requestId", "routes/support/my-request.tsx")]),
    route("search", "routes/app/search.tsx"),
    // A small page that shows the frame's right panel (docs/features/next-gen-look.md), for the tests and for
    // anyone building a page that uses one. No menu leads to it.
    ...only([route("frame/example", "routes/app/frame-example.tsx")]),
    // A page that keeps its own heading, for the tests of the top bar's rule for such pages. No menu leads to it.
    ...only([route("frame/example/own-heading", "routes/app/frame-example-own-heading.tsx")]),
    // A page an add-on adds for learners.
    route("more/:author/:name", "routes/app/addon-page.tsx"),
    route("more/:author/:name/:key", "routes/app/addon-page.tsx", { id: "addon-learner-page-keyed" }),
    // A quick answer opens over the list at its own address; every other guide is a page of its own there.
    route("guides", "routes/guides/list.tsx", [route(":guideId", "routes/guides/guide.tsx")]),
    route("help-requests", "routes/support/requests.tsx"),
    route("help-requests/:requestId", "routes/support/request.tsx"),
    ...prefix("manage", [
      index("routes/manage/index.tsx"),
      route(":groupId", "routes/manage/group.tsx"),
      route(":groupId/add", "routes/manage/add.tsx"),
      route(":groupId/people/:userId", "routes/manage/person.tsx"),
      route(":groupId/people/:userId/attempts/:attemptId", "routes/manage/person-attempt.tsx"),
      route(":groupId/people/:userId/file", "routes/manage/person-file.ts"),
      route(":groupId/progress", "routes/manage/progress.tsx"),
      route(":groupId/reports", "routes/manage/reports.tsx"),
      route(":groupId/reports/file", "routes/manage/report-file.ts"),
      route(":groupId/integrity", "routes/manage/integrity.tsx"),
    ]),
    ...prefix("account", [
      layout("routes/account/layout.tsx", [
        index("routes/account/profile.tsx"),
        route("settings", "routes/account/settings.tsx"),
        route("notifications", "routes/account/notifications.tsx"),
        route("language", "routes/account/language.tsx"),
        route("accessibility", "routes/account/accessibility.tsx"),
        route("privacy", "routes/account/privacy.tsx"),
        route("privacy/data", "routes/account/privacy-data.ts"),
      ]),
    ]),
    ...prefix("admin", [
      layout("routes/admin/layout.tsx", [
        index("routes/admin/index.tsx"),
        route("people", "routes/admin/people.tsx"),
        route("people/settings", "routes/admin/people-settings.tsx"),
        route("people/user-types", "routes/admin/user-types-redirect.ts"),
        route("people/export", "routes/admin/people-export.ts"),
        route("people/import", "routes/admin/import.tsx", { id: "people-import" }),
        route("people/:userId", "routes/admin/person.tsx"),
        route("people/:userId/attempts/:attemptId", "routes/admin/person-attempt.tsx"),
        route("people/:userId/file", "routes/admin/person-file.ts"),
        route("groups", "routes/admin/groups.tsx"),
        route("groups/import", "routes/admin/import.tsx", { id: "groups-import" }),
        route("groups/settings", "routes/admin/groups-settings.tsx"),
        route("groups/export", "routes/admin/groups-export.ts"),
        route("groups/:groupId", "routes/admin/group.tsx"),
        route("courses", "routes/admin/courses.tsx"),
        route("courses/banks", "routes/admin/banks.tsx"),
        route("courses/bin", "routes/admin/recycle-bin.tsx"),
        route("courses/banks/:bankId", "routes/admin/bank.tsx"),
        route("courses/banks/:bankId/import", "routes/admin/bank-import.tsx"),
        route("courses/banks/:bankId/upload", "routes/admin/bank-upload.ts"),
        route("courses/banks/:bankId/questions/:questionId", "routes/admin/question.tsx"),
        route(
          "courses/banks/:bankId/questions/:questionId/bring-back",
          "routes/admin/question-bring-back.ts",
        ),
        route("courses/new", "routes/admin/course-start.tsx"),
        route("courses/:courseId", "routes/admin/course.tsx"),
        route("courses/:courseId/claude", "routes/admin/course-claude.ts"),
        route("courses/:courseId/build", "routes/admin/course-build.tsx"),
        route("courses/:courseId/drafts", "routes/admin/course-drafts.tsx"),
        route("courses/:courseId/save", "routes/admin/course-save.ts"),
        route("courses/:courseId/upload", "routes/admin/course-upload.ts"),
        route("courses/:courseId/questions", "routes/admin/course-questions.ts"),
        route("courses/:courseId/scorm", "routes/admin/course-scorm.ts"),
        route("courses/:courseId/preview", "routes/admin/course-preview.tsx"),
        route("courses/:courseId/learners", "routes/admin/course-learners.tsx"),
        route("courses/:courseId/checks", "routes/admin/course-checks.tsx"),
        route("courses/:courseId/xapi-launch", "routes/admin/course-xapi-launch.ts"),
        route("courses/package-rules", "routes/admin/package-rules.tsx"),
        // What a course needs before it is published (decision 0075).
        route("review-rules", "routes/admin/review-rules.tsx"),
        route("courses/:courseId/sign-off", "routes/admin/course-sign-off.tsx"),
        route("learning-records", "routes/admin/learning-records.tsx"),
        route("learning-records/file", "routes/admin/learning-records-file.ts"),
        route("xapi-connections", "routes/admin/xapi-connections.tsx"),
        // The Integrations home (decision 47): always here, with the package's tiles only while it is on.
        route("integrations", "routes/admin/integrations.tsx"),
        // The Integrations package (decision 42): each of its pages answers "Page not found" while the hosting's
        // release switch is off.
        route("integrations/payments", "integrations/payments/routes/payments.tsx"),
        route("integrations/payments/prices", "integrations/payments/routes/prices.ts"),
        route("course-schemes", "routes/admin/course-schemes.ts"),
        route("purchases", "integrations/payments/routes/purchases.tsx"),
        route("purchases/file", "integrations/payments/routes/purchases-file.ts"),
        route("integrations/connections", "integrations/connections/routes/connections.tsx"),
        // Proving a domain opens over Organisation sign-in, and adding a system to tell over its list, each at its
        // own address (docs/features/kanati-style.md, "Pop-ups").
        route("integrations/sso", "integrations/sso/routes/sso.tsx", [
          route(":connectionId/domains/:domain", "integrations/sso/routes/domain.tsx"),
        ]),
        route("integrations/sso/new", "integrations/sso/routes/connection.tsx", { id: "sso-new" }),
        route("integrations/sso/:connectionId", "integrations/sso/routes/connection.tsx", {
          id: "sso-change",
        }),
        route("integrations/sso/:connectionId/test", "integrations/sso/routes/test.ts"),
        route("integrations/webhooks", "integrations/webhooks/routes/webhooks.tsx", [
          route("new", "integrations/webhooks/routes/webhook.tsx", { id: "webhook-new" }),
        ]),
        route("integrations/hosting", "integrations/hosting/routes/hosting.tsx"),
        route("integrations/webhooks/:webhookId", "integrations/webhooks/routes/webhook.tsx", {
          id: "webhook-change",
        }),
        route("courses/:courseId/rule-count", "routes/admin/course-rule-count.ts"),
        route("courses/:courseId/sources", "routes/admin/course-sources.tsx"),
        route("courses/:courseId/sources/:sourceId/download", "routes/admin/course-source-download.ts"),
        route("courses/:courseId/review", "routes/admin/course-review.tsx"),
        route("courses/:courseId/review/report", "routes/admin/course-review-report.tsx"),
        route("courses/:courseId/review/report-file", "routes/admin/course-review-report-file.ts"),
        route("courses/:courseId/review/files/:fileId", "routes/admin/course-review-file.ts"),
        route("reviews", "routes/admin/reviews.tsx"),
        route("evidence", "routes/admin/evidence.tsx"),
        route("evidence/:submissionId", "routes/admin/evidence-mark.tsx"),
        route("sessions", "routes/admin/sessions.tsx"),
        route("sessions/:courseId/:itemId", "routes/admin/session.tsx"),
        route("reports", "routes/admin/reports.tsx"),
        route("reports/file", "routes/admin/report-file.ts"),
        route("reports/integrity", "routes/admin/report-integrity.tsx"),
        route("settings", "routes/admin/settings.tsx"),
        // Add-ons, with Skins as one of their tabs (docs/features/add-ons.md). An add-on's id is two parts.
        route("add-ons", "routes/admin/add-ons.tsx"),
        route("add-ons/skins", "routes/admin/skins.tsx"),
        route("add-ons/catalogue", "routes/admin/add-ons-catalogue.tsx"),
        route("add-ons/catalogue/:author/:name", "routes/admin/add-on-published.tsx"),
        route("add-ons/:author/:name", "routes/admin/add-on.tsx"),
        route("skins", "routes/admin/skins-redirect.ts"),
        route("more/:author/:name", "routes/admin/addon-page.tsx"),
        route("more/:author/:name/:key", "routes/admin/addon-page.tsx", { id: "addon-admin-page-keyed" }),
        route("notifications/add-ons/:author/:name/:key", "routes/admin/addon-email.tsx"),
        route("history", "routes/admin/history.tsx"),
        route("profile-fields", "routes/admin/profile-fields.tsx"),
        route("progress-resets", "routes/admin/progress-resets.tsx"),
        route("progress-resets/file", "routes/admin/progress-resets-file.ts"),
        route("categories", "routes/admin/categories.tsx"),
        route("notifications", "routes/admin/notifications.tsx"),
        route("notifications/file", "routes/admin/notifications-file.ts"),
        route("notifications/:key", "routes/admin/notification.tsx"),
        route("sign-in", "routes/admin/sign-in.tsx"),
        route("security-alerts", "routes/admin/security-alerts.tsx"),
        route("terms", "routes/admin/terms.tsx"),
        route("terms/acceptances", "routes/admin/terms-acceptances.ts"),
        route("labels", "routes/admin/labels.tsx"),
        route("retention", "routes/admin/retention.tsx"),
        route("statistics", "routes/admin/statistics.tsx"),
        route("feedback", "routes/admin/feedback.tsx"),
        route("ai", "routes/admin/ai.tsx"),
        route("claude", "routes/admin/claude.tsx"),
        route("claude/check/:proposalId", "routes/admin/claude-check.tsx"),
        // Each person's own record of what their Claude has sent (decision 0071).
        route("claude/sent", "routes/admin/claude-sent.tsx"),
        route("help", "routes/admin/help-settings.tsx"),
        route("help-requests", "routes/support/requests.tsx", { id: "admin-help-requests" }),
        route("help-requests/:requestId", "routes/support/request.tsx", { id: "admin-help-request" }),
        route("email-progress/:batchId", "routes/admin/email-progress.ts"),
        route("audit", "routes/admin/audit.tsx"),
      ]),
    ]),
  ]),
] satisfies RouteConfig;
