import { addons } from "virtual:kanati-addons/server";
import pg from "pg";
import { createRequestHandler, RouterContextProvider } from "react-router";
import { isResetTime } from "~/config/demo";
import { parseDemoMode } from "~/config/demo-visitors";
import { integrationsHourly } from "~/integrations/registry.server";
import { integrationsFormTargets, integrationsOn } from "~/integrations/switch";
import { afterRequest, setWebhooksHost } from "~/integrations/webhooks/points.server";
import { CLOUDFLARE_PACE, runsPerHourOf } from "~/lib/email-pace";
import { pruneActivity } from "~/server/activity.server";
import { setAddonHost } from "~/server/addons/built.server";
import { addonListSource, ownAddonListSource, servesAddonList } from "~/server/addons/published.server";
import { addonsOn } from "~/server/addons/switch";
import { appVersionFrom } from "~/server/app-version";
import { createAuth } from "~/server/auth";
import { canonicalRedirect } from "~/server/canonical";
import { contentOriginFor, handleContentRequest, isContentRequest } from "~/server/content.server";
import { clearDeletedCourseFiles } from "~/server/course-files-clear.server";
import { rememberPreviousSecret, setSiteSecret } from "~/server/crypto.server";
import { createDatabase } from "~/server/db";
import { resetDemoSite } from "~/server/demo/reset.server";
import { type CloudflareSendEmailBinding, createCloudflareEmailSender } from "~/server/email/cloudflare";
import { createNoEmailSender } from "~/server/email/none";
import type { EmailSender } from "~/server/email/types";
import { runEmailQueue } from "~/server/email-queue.server";
import { feedbackHost } from "~/server/feedback.server";
import { scannerFrom } from "~/server/file-scan";
import { syncGroupRules } from "~/server/group-rules.server";
import { logError, logEvent, logWarning, safePath } from "~/server/log";
import { nonceContext } from "~/server/nonce";
import { scheduleNotifications } from "~/server/notifications.server";
import { readinessProblems } from "~/server/readiness";
import { emptyOldBin } from "~/server/recycle-bin.server";
import { withRequestCache } from "~/server/request-cache";
import { methodRefusal, recordRefusal, refusalResponse } from "~/server/request-checks";
import { reviewNotesOn } from "~/server/review-notes/switch";
import { deleteQueuedFiles } from "~/server/review-tools.server";
import { crossSiteRefusal, newNonce, selfFramed, withSecurityHeaders } from "~/server/security";
import { noteAnswer } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { statisticsHost, statisticsJob } from "~/server/statistics.server";
import { flushSamples, noteRequest } from "~/server/statistics-samples.server";
import { createR2Storage, type R2BucketLike } from "~/server/storage/r2";
import { testSignInsOn } from "~/server/test-sign-ins";
import { updateJobs } from "~/server/updates.server";
import { recordStoreOrigins, xapiPreflight } from "~/server/xapi/cors";

// Cloudflare Worker entry point. The database connection goes through Hyperdrive.
interface Env {
  HYPERDRIVE: Hyperdrive;
  BASE_URL: string;
  BETTER_AUTH_SECRET: string;
  /** The secret used before BETTER_AUTH_SECRET, while values are re-encrypted after a change (decision 0039). */
  BETTER_AUTH_SECRET_PREVIOUS?: string;
  SITE_NAME?: string;
  EMAIL?: CloudflareSendEmailBinding;
  EMAIL_FROM?: string;
  /** Further sending addresses (or whole domains) set up on the binding, separated by commas (docs/features/branding.md). */
  EMAIL_SENDER_ADDRESSES?: string;
  APP_VERSION?: string;
  FILES?: R2BucketLike;
  /** The separate address SCORM packages run from (decision 0008). */
  CONTENT_URL?: string;
  /** A test list of published add-ons and the key it is signed with (docs/features/published-add-ons.md). */
  ADDON_LIST_URL?: string;
  ADDON_LIST_KEY?: string;
  /** "on" to serve a list of published add-ons from this site's own file storage. */
  ADDON_LIST_SERVE?: string;
  /** "visitors" for the visitor demo (decision 0030): nothing a visitor does is kept and no email is sent. */
  DEMO_MODE?: string;
  /** "off" switches install statistics off for hosting nobody can click into (decision 32). */
  KANATI_STATISTICS?: string;
  KANATI_INSTALLER?: string;
  /** Where install statistics go, for testing; Kanati's own service unless set. */
  KANATI_STATISTICS_URL?: string;
  /** "off" switches Send feedback off (decision 35); KANATI_FEEDBACK_URL says where it goes. */
  KANATI_FEEDBACK?: string;
  KANATI_FEEDBACK_URL?: string;
  /** "on" makes the Integrations package available (decision 42); anything else leaves it absent. */
  KANATI_INTEGRATIONS?: string;
  /** "on" makes add-ons and skins available (decision 64); anything else leaves them absent. */
  KANATI_ADDONS?: string;
  /** "on" makes Review notes available on a test site (decision 65); anything else leaves them absent. */
  KANATI_REVIEW_NOTES?: string;
  /** Long staff sign-ins on a test site (decision 66): `on` keeps staff signed in for 7 days. */
  KANATI_TEST_SIGN_INS?: string;
  /** Set by a release, so its checks can tell the version from /health without anyone else seeing it. */
  RELEASE_CHECK_KEY?: string;
  /** "cloudmersive" to scan uploads for viruses with that service, and its key (app/server/file-scan.ts). */
  FILE_SCAN?: string;
  FILE_SCAN_KEY?: string;
}

/** True on the visitor demo. */
const visitorDemo = (env: Env) => parseDemoMode(env.DEMO_MODE) === "visitors";

// The add-ons built into this site (docs/features/add-ons.md); each is off until an administrator switches it on.
// Each request and scheduled run hands them over again, or none while the hosting has add-ons and skins off
// (decision 64); until the first does, the site has none.
setAddonHost({ addons: [] });

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

function emailSender(env: Env): EmailSender {
  // The visitor demo never sends email, whatever asks.
  if (visitorDemo(env)) return createNoEmailSender();
  if (env.EMAIL && env.EMAIL_FROM)
    return createCloudflareEmailSender(
      env.EMAIL,
      env.EMAIL_FROM,
      (env.EMAIL_SENDER_ADDRESSES ?? "")
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean),
    );
  return {
    async send() {
      throw new Error("Email is not configured: add the EMAIL binding and EMAIL_FROM.");
    },
  };
}

/** The site itself: each request, and the scheduled jobs. The exported handler below is the last resort around it. */
const site = {
  async fetch(request, env, ctx) {
    rememberPreviousSecret(env.BETTER_AUTH_SECRET, env.BETTER_AUTH_SECRET_PREVIOUS);
    // People's names and email addresses are opened and sealed at the database layer (decision 0059).
    setSiteSecret(env.BETTER_AUTH_SECRET);
    const problems = readinessProblems({
      production: true,
      baseURL: env.BASE_URL,
      secret: env.BETTER_AUTH_SECRET,
      // The visitor demo signs people in without email, and sends none.
      emailConfigured: visitorDemo(env) || Boolean(env.EMAIL && env.EMAIL_FROM),
      storageConfigured: Boolean(env.FILES),
      contentURL: env.CONTENT_URL,
      demoMode: env.DEMO_MODE,
    });
    // The virus scanner for uploads the hosting chose (app/server/file-scan.ts); a setting that cannot be used stops
    // the site opening, as any other unsafe setting does.
    const fileScan = scannerFrom(env as unknown as Record<string, string | undefined>);
    if (typeof fileScan === "string") problems.push(fileScan);
    const contentOrigin = contentOriginFor(env.CONTENT_URL, env.BASE_URL, true);
    // The Integrations package (decision 42), read once for this request: the site's services and its headers.
    const integrations = integrationsOn(env.KANATI_INTEGRATIONS);
    // Add-ons and skins (decision 64), read once for this request.
    const addonsSwitch = addonsOn(env.KANATI_ADDONS);
    // Webhooks (decision 45) read the same switch; Cloudflare sends with fetch.
    setWebhooksHost({ on: integrations });
    // A new one-off code for this answer, which the page's scripts carry (app/server/nonce.ts).
    const nonce = newNonce();
    const headerOptions = {
      production: true,
      contentOrigin,
      formTargets: integrationsFormTargets(integrations),
      nonce,
    };
    // The content address serves packages and nothing else; it needs no database.
    if (problems.length === 0 && contentOrigin && isContentRequest(request, contentOrigin))
      return handleContentRequest(request, {
        secret: env.BETTER_AUTH_SECRET,
        storage: createR2Storage(env.FILES as R2BucketLike),
        siteOrigin: new URL(env.BASE_URL).origin,
        contentOrigin,
      });
    // Visitors to any other address (such as the old workers.dev one) go to the same page at the site's address.
    if (problems.length === 0) {
      const redirect = canonicalRedirect(request, env.BASE_URL);
      if (redirect) return withSecurityHeaders(redirect, headerOptions);
    }
    if (problems.length > 0) {
      logError("site.not-ready", new Error("This site is not ready to run safely."), { problems });
      return withSecurityHeaders(
        new Response("This site is being set up and is not open yet.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "3600" },
        }),
        { production: true },
      );
    }
    // A request type the address does not take is refused and recorded (ASVS 14.5.1, app/server/request-checks.ts).
    const askedPath = new URL(request.url).pathname;
    const wrongMethod = methodRefusal(request.method, askedPath);
    if (wrongMethod) {
      recordRefusal(request, wrongMethod);
      // Rejected input, recorded before any database connection is opened for the request.
      logWarning("input.rejected", {
        reason: `refused (${wrongMethod.status})`,
        method: request.method,
        path: safePath(request.url),
        status: wrongMethod.status,
      });
      return withSecurityHeaders(refusalResponse(wrongMethod), headerOptions);
    }
    // A change asked for by another website is refused before anything else (security review M2).
    const foreign = crossSiteRefusal(request, env.BASE_URL);
    if (foreign) {
      // A refused access, recorded before any database connection is opened for the request.
      logWarning("access.refused", {
        reason: "from another website",
        method: request.method,
        path: safePath(request.url),
        status: foreign.status,
      });
      return withSecurityHeaders(foreign, headerOptions);
    }
    // A few connections for this request, so the questions a page asks together go to the database together
    // rather than one after another on a single connection (otherwise clicks took
    // one to two seconds, nearly all of it waiting on the database). Hyperdrive keeps the real connections warm.
    // A query that takes longer than 10 seconds fails rather than leaving the visitor waiting forever.
    const pool = new pg.Pool({
      connectionString: env.HYPERDRIVE.connectionString,
      query_timeout: 10_000,
      max: 5,
    });
    const db = createDatabase(pool);
    const statistics = statisticsHost(env, "cloudflare");
    const started = Date.now();
    let status = 500;
    let location: string | null = null;
    let auth: ReturnType<typeof createAuth> | null = null;
    try {
      // The record store answers preflight requests from the websites on its list (decision 0016, xapi/cors.ts).
      const path = new URL(request.url).pathname;
      if (request.method === "OPTIONS" && path.startsWith("/xapi/")) {
        const allowed = await recordStoreOrigins(db, {
          siteOrigin: new URL(env.BASE_URL).origin,
          contentOrigin,
        });
        const preflight = xapiPreflight(request.method, path, request.headers.get("origin"), allowed);
        if (preflight) {
          status = preflight.status;
          return preflight;
        }
      }
      const siteName = env.SITE_NAME ?? "Kanati LMS";
      auth = createAuth({
        db,
        baseURL: env.BASE_URL,
        secret: env.BETTER_AUTH_SECRET,
        email: emailSender(env),
        siteName,
        demoVisitors: visitorDemo(env),
        integrations,
        testSignIns: testSignInsOn(env.KANATI_TEST_SIGN_INS),
      });
      const context = new RouterContextProvider();
      context.set(nonceContext, nonce);
      const storage = createR2Storage(env.FILES as R2BucketLike);
      // While the hosting has add-ons and skins off, the site is handed none, so none runs or adds anything.
      setAddonHost({
        addons: addonsSwitch ? addons : [],
        secret: env.BETTER_AUTH_SECRET,
        storage,
        ...(typeof fileScan === "string" ? {} : { fileScan }),
      });
      context.set(servicesContext, {
        db,
        auth,
        storage,
        siteName,
        appVersion: appVersionFrom(env.APP_VERSION),
        secret: env.BETTER_AUTH_SECRET,
        email: emailSender(env),
        baseURL: env.BASE_URL,
        ...(contentOrigin ? { content: { origin: contentOrigin, secret: env.BETTER_AUTH_SECRET } } : {}),
        addonList: ownAddonListSource(
          addonListSource(env),
          storage,
          servesAddonList(env.ADDON_LIST_SERVE),
          env.BASE_URL,
        ),
        serveAddonList: servesAddonList(env.ADDON_LIST_SERVE),
        demoVisitors: visitorDemo(env),
        statistics,
        feedback: feedbackHost(env),
        ...(env.KANATI_INSTALLER === "hosted" ? { installedWith: "hosted" as const } : {}),
        ...(env.RELEASE_CHECK_KEY ? { releaseCheckKey: env.RELEASE_CHECK_KEY } : {}),
        ...(typeof fileScan === "string" ? {} : { fileScan }),
        integrations,
        addons: addonsSwitch,
        reviewNotes: reviewNotesOn(env.KANATI_REVIEW_NOTES),
        testSignIns: testSignInsOn(env.KANATI_TEST_SIGN_INS),
      });
      const response = await requestHandler(request, context);
      status = response.status;
      location = response.headers.get("location");
      return withSecurityHeaders(response, { ...headerOptions, selfFrame: selfFramed(new URL(request.url)) });
    } finally {
      // How quickly the page answered, for Share more (decision 32): counted, and added up now and then.
      noteRequest(Date.now() - started, status);
      // Webhook messages this request queued (decision 45), and any retries come due, are sent after it is answered.
      const siteName = env.SITE_NAME ?? "Kanati LMS";
      ctx.waitUntil(
        flushSamples(db, { off: statistics.off, siteName })
          .catch(() => false)
          .then(() => afterRequest({ db, secret: env.BETTER_AUTH_SECRET, baseURL: env.BASE_URL, siteName }))
          .catch(() => 0)
          // A refused sign-in or page, rejected input or a limit reached is recorded with who, what and when, and
          // counted towards its alert (docs/it/logs-and-alerts.md).
          .then(() =>
            auth
              ? noteAnswer(
                  { db, auth, secret: env.BETTER_AUTH_SECRET, siteName, demoVisitors: visitorDemo(env) },
                  {
                    method: request.method,
                    url: request.url,
                    headers: request.headers,
                    address: request.headers.get("cf-connecting-ip"),
                    status,
                    location,
                  },
                )
              : undefined,
          )
          .catch((error) => logError("security.record", error))
          .finally(() => pool.end()),
      );
    }
  },
  // Each time the site's timer runs (every 15 minutes on an installed site): send the emails that are due.
  async scheduled(controller, env, ctx) {
    rememberPreviousSecret(env.BETTER_AUTH_SECRET, env.BETTER_AUTH_SECRET_PREVIOUS);
    setSiteSecret(env.BETTER_AUTH_SECRET);
    const client = new pg.Client({
      connectionString: env.HYPERDRIVE.connectionString,
      query_timeout: 10_000,
    });
    await client.connect();
    try {
      const db = createDatabase(client);
      const files = env.FILES ? createR2Storage(env.FILES as R2BucketLike) : undefined;
      setAddonHost({
        addons: addonsOn(env.KANATI_ADDONS) ? addons : [],
        secret: env.BETTER_AUTH_SECRET,
        ...(files ? { storage: files } : {}),
      });
      const minute = new Date(controller.scheduledTime).getUTCMinutes();
      const siteName = env.SITE_NAME ?? "Kanati LMS";
      // Once an hour, delete sign-ins, learning time and email log entries past their keeping period.
      if (minute === 0) await pruneActivity(db, new Date(), env.BETTER_AUTH_SECRET);
      // With it, the stored files whose records went (a reviewer's recordings when they are deleted, say).
      if (minute === 0 && files) await deleteQueuedFiles(db, files);
      // What has been in the recycle bin for 30 days is deleted for good (decision 0067).
      if (minute === 0) await emptyOldBin(db);
      // And the files of courses deleted too long ago to bring back, that no other course uses (decision 0063), a
      // batch at a time within two minutes and 1,000 deletions, so the run stays inside Cloudflare's limits.
      if (minute === 0 && files) await clearDeletedCourseFiles(db, files);
      // Once an hour, see whether a newer version has been released, and notice a move to a new one (decision 27);
      // with it, the list of published add-ons (decision 28).
      if (minute === 0)
        await updateJobs(
          db,
          appVersionFrom(env.APP_VERSION),
          siteName,
          ownAddonListSource(
            addonListSource(env),
            files,
            servesAddonList(env.ADDON_LIST_SERVE),
            env.BASE_URL,
          ),
        );
      // Once an hour, the weekly install statistics if they are due (decision 32): kept apart from the check for
      // new versions, which carries nothing about the site.
      if (minute === 0)
        await statisticsJob(db, statisticsHost(env, "cloudflare"), appVersionFrom(env.APP_VERSION), siteName);
      // Once an hour, the Integrations package's own jobs, while the hosting has it on (decision 42), among them
      // sending webhook messages that are due (decision 45).
      const integrations = integrationsOn(env.KANATI_INTEGRATIONS);
      setWebhooksHost({ on: integrations });
      if (minute === 0)
        await integrationsHourly(integrations, {
          db,
          secret: env.BETTER_AUTH_SECRET,
          baseURL: env.BASE_URL,
          siteName,
          email: emailSender(env),
          now: new Date(controller.scheduledTime),
        });
      // Every five minutes, queue the automatic emails that are due (reminders, certificates, summaries). The
      // visitor demo sends no email at all, so it queues none and sends none.
      const visitors = visitorDemo(env);
      if (minute % 5 === 0 && !visitors) await scheduleNotifications(db, { siteName });
      // At 3am UK time, a demonstration site goes back to its example courses, groups and learners.
      if (isResetTime(new Date(controller.scheduledTime)))
        await resetDemoSite(db, client, siteName, { visitors });
      // Each time the timer runs (every 15 minutes on an installed site), groups filled by rules catch up with
      // profile, email and import changes.
      await syncGroupRules(db);
      // Then as many queued emails as the run can send inside its share of Cloudflare's limits, the site's daily
      // limit and the email service's own pace (decision 0063, app/lib/email-pace.ts).
      if (!visitors)
        await runEmailQueue(
          {
            db,
            email: emailSender(env),
            baseURL: env.BASE_URL,
            siteName,
            ...(env.FILES ? { storage: createR2Storage(env.FILES as R2BucketLike) } : {}),
          },
          { ...CLOUDFLARE_PACE, runsPerHour: runsPerHourOf(controller.cron) },
        );
    } finally {
      ctx.waitUntil(client.end());
    }
  },
} satisfies ExportedHandler<Env>;

/** What a visitor sees when something unexpected goes wrong: plain words, nothing technical. */
const UNEXPECTED = "Something went wrong on the site. Try again in a moment.";

/**
 * The last resort around the site: an error nothing else caught is recorded in the site's log format and answered
 * with a plain page, never Cloudflare's own error page or the error's details. Each request is recorded once
 * answered, by its path only (docs/it/logs-and-alerts.md); Cloudflare's own record of each request, which keeps the
 * whole address, is switched off in wrangler.jsonc ("invocation_logs": false).
 */
export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    let response: Response;
    try {
      // Each request keeps its own answers to repeated questions, such as the settings (request-cache.ts).
      response = await withRequestCache(() => site.fetch(request, env, ctx));
    } catch (error) {
      logError("error.request", error, { method: request.method, path: safePath(request.url) });
      response = withSecurityHeaders(
        new Response(UNEXPECTED, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } }),
        { production: true },
      );
    }
    logEvent("request", {
      method: request.method,
      path: safePath(request.url),
      status: response.status,
      ms: Date.now() - started,
    });
    return response;
  },
  async scheduled(controller, env, ctx) {
    try {
      await site.scheduled(controller, env, ctx);
    } catch (error) {
      // Recorded in the site's log format, then passed on so Cloudflare marks the run as failed.
      logError("scheduled.run", error);
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;
