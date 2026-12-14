import { addons } from "virtual:kanati-addons/server";
import { createRequestHandler } from "@react-router/express";
import express from "express";
import pg from "pg";
import { RouterContextProvider } from "react-router";
import { parseDemoMode } from "~/config/demo-visitors";
import { stripeStandInTargets } from "~/integrations/payments/points.server";
import { integrationsHourly } from "~/integrations/registry.server";
import { integrationsFormTargets, integrationsOn } from "~/integrations/switch";
import { nodeSender } from "~/integrations/webhooks/node-send.server";
import { sendDue, setWebhooksHost } from "~/integrations/webhooks/points.server";
import { NODE_PACE, NODE_RUNS_PER_HOUR } from "~/lib/email-pace";
import { pruneActivity } from "~/server/activity.server";
import { setAddonHost } from "~/server/addons/built.server";
import { addonListSource, ownAddonListSource, servesAddonList } from "~/server/addons/published.server";
import { addonsOn } from "~/server/addons/switch";
import { appVersionFrom } from "~/server/app-version";
import { createAuth } from "~/server/auth";
import { contentOriginFor, handleContentRequest } from "~/server/content.server";
import { clearDeletedCourseFiles } from "~/server/course-files-clear.server";
import { rememberPreviousSecret, setSiteSecret } from "~/server/crypto.server";
import { createDatabase } from "~/server/db";
import { createLogEmailSender } from "~/server/email/log";
import { createNoEmailSender } from "~/server/email/none";
import type { EmailSender } from "~/server/email/types";
import { runEmailQueue } from "~/server/email-queue.server";
import { feedbackHost } from "~/server/feedback.server";
import { scannerFrom } from "~/server/file-scan";
import { syncGroupRules } from "~/server/group-rules.server";
import { logError } from "~/server/log";
import { nonceContext } from "~/server/nonce";
import { scheduleNotifications } from "~/server/notifications.server";
import { setOutgoingSender } from "~/server/outgoing";
import { readinessProblems } from "~/server/readiness";
import { emptyOldBin } from "~/server/recycle-bin.server";
import { withRequestCache } from "~/server/request-cache";
import { methodRefusal, recordRefusal, refusalResponse } from "~/server/request-checks";
import { reviewNotesOn } from "~/server/review-notes/switch";
import { deleteQueuedFiles } from "~/server/review-tools.server";
import { crossSiteRefusal, newNonce, securityHeaders, selfFramed } from "~/server/security";
import { noteAnswer } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { statisticsHost, statisticsJob } from "~/server/statistics.server";
import { flushSamples, noteRequest } from "~/server/statistics-samples.server";
import { createS3Storage } from "~/server/storage/s3";
import type { Storage } from "~/server/storage/types";
import { linkLimitOffForTests } from "~/server/test-link-limit";
import { testSignInsOn } from "~/server/test-sign-ins";
import { updateJobs } from "~/server/updates.server";
import { recordStoreOrigins, xapiPreflight } from "~/server/xapi/cors";
import { databaseUrlFrom, RotatingPool } from "./database-pool";
import { createDiskStorage } from "./disk-storage";
import {
  guard,
  nodePoolOptions,
  secureServer,
  staticFileHeaders,
  type TrustProxy,
  tlsFilesFrom,
  trustProxyFrom,
} from "./hardening";
import { createOutboxEmailSender } from "./outbox";
import { createSmtpEmailSender } from "./smtp";

// Node.js entry point: used for containers on AWS, Azure, a single server, and local development.
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See docs/install.md.`);
  return value;
}

// NODE_ENV=test runs the built site with the same test-only behaviour as development (the outbox for email, no
// HTTPS needed), so the browser tests check the code that is actually deployed. Like "development", it is never set
// on a live site.
const production = process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test";
/** The version this site runs: APP_VERSION, or package.json's on a site installed by hand (app/server/app-version.ts). */
const appVersion = appVersionFrom(process.env.APP_VERSION, production);
const siteName = process.env.SITE_NAME ?? "Kanati LMS";
// In production this file runs once. The development server evaluates it again whenever a file it uses changes,
// so the pool and the background timers are kept on the process: a reload reuses the one pool and replaces the
// timers, instead of opening ten more connections each time and leaving the old timers running.
const kept = globalThis as typeof globalThis & {
  lmsPool?: pg.Pool | RotatingPool;
  lmsTimers?: ReturnType<typeof setInterval>[];
};
// With DATABASE_URL_FILE the connection string is read from a file the host keeps up to date, and a changed
// database password is taken without a restart (docs/install.md, Changing the database password).
const databaseFile = process.env.DATABASE_URL_FILE?.trim();
if (!kept.lmsPool) {
  kept.lmsPool = databaseFile
    ? new RotatingPool(databaseFile, nodePoolOptions)
    : new pg.Pool(nodePoolOptions(required("DATABASE_URL")));
  // A connection waiting in the pool can fail on its own (the database restarts, or ends idle connections). Without
  // a listener that error would stop the whole server; it is recorded, and the pool opens a new connection when one
  // is next needed (docs/it/logs-and-alerts.md).
  kept.lmsPool.on("error", (error) => logError("database.connection", error, { idle: true }));
}
for (const timer of kept.lmsTimers ?? []) clearInterval(timer);
kept.lmsTimers = [];
// People's names and email addresses are opened and sealed with the site's secret at the database layer (decision 0059).
setSiteSecret(required("BETTER_AUTH_SECRET"));
const db = createDatabase(kept.lmsPool as pg.Pool);

/** The visitor demo (DEMO_MODE=visitors, decision 0030): nothing a visitor does is kept and no email is sent. */
const visitorDemo = parseDemoMode(process.env.DEMO_MODE) === "visitors";

const emailProvider = process.env.EMAIL_PROVIDER ?? (production ? "" : "log");

/** Further sending addresses (or whole domains) whoever runs the hosting has set up (docs/features/branding.md). */
const senderAddresses = (process.env.EMAIL_SENDER_ADDRESSES ?? "")
  .split(",")
  .map((d) => d.trim())
  .filter(Boolean);

function emailSender(): EmailSender {
  if (visitorDemo) return createNoEmailSender();
  if (emailProvider === "log")
    return createLogEmailSender({
      production,
      ...(process.env.EMAIL_FROM ? { from: process.env.EMAIL_FROM } : {}),
    });
  if (emailProvider === "outbox")
    return createOutboxEmailSender(required("EMAIL_OUTBOX_FILE"), {
      production,
      ...(process.env.EMAIL_FROM ? { from: process.env.EMAIL_FROM } : {}),
      allowed: senderAddresses,
    });
  if (emailProvider === "smtp") {
    return createSmtpEmailSender({
      host: required("SMTP_HOST"),
      port: Number(process.env.SMTP_PORT ?? 587),
      user: required("SMTP_USER"),
      password: required("SMTP_PASSWORD"),
      from: required("EMAIL_FROM"),
      allowed: senderAddresses,
    });
  }
  return {
    async send() {
      throw new Error("No email provider is configured.");
    },
  };
}

const storageProvider = process.env.STORAGE_PROVIDER ?? (production ? "" : "disk");

function storage(): Storage {
  if (storageProvider === "disk") return createDiskStorage(process.env.STORAGE_DIR ?? "./storage");
  if (storageProvider === "s3") {
    return createS3Storage({
      endpoint: required("S3_ENDPOINT"),
      bucket: required("S3_BUCKET"),
      region: process.env.S3_REGION ?? "auto",
      accessKeyId: required("S3_ACCESS_KEY_ID"),
      secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    });
  }
  return {
    async put() {
      throw new Error("No file storage is configured.");
    },
    async get() {
      return null;
    },
    async delete() {},
  };
}

const problems = readinessProblems({
  production,
  baseURL: process.env.BASE_URL ?? (production ? undefined : "http://localhost:3000"),
  secret: process.env.BETTER_AUTH_SECRET,
  emailConfigured: visitorDemo || emailProvider === "smtp",
  storageConfigured: storageProvider === "disk" || storageProvider === "s3",
  contentURL: process.env.CONTENT_URL,
  demoMode: process.env.DEMO_MODE,
  databaseURL: databaseUrlFrom(process.env),
  tls: tlsFilesFrom(process.env),
  ...(storageProvider === "s3" ? { s3Endpoint: process.env.S3_ENDPOINT ?? "" } : {}),
});
/** The proxy whose word on the visitor's address and on http or https the site takes (docs/install.md). */
const trust = trustProxyFrom(process.env);
if (typeof trust === "string") problems.push(trust);
/** The virus scanner for uploads the hosting chose (app/server/file-scan.ts). */
const fileScan = scannerFrom(process.env);
if (typeof fileScan === "string") problems.push(fileScan);
if (problems.length > 0) {
  throw new Error(
    `This site is not ready to run safely:\n- ${problems.join("\n- ")}\nRun "npm run doctor" for details.`,
  );
}

const baseURL = process.env.BASE_URL ?? "http://localhost:3000";
const email = emailSender();
/** Long staff sign-ins, as this hosting sets them (decision 66): KANATI_TEST_SIGN_INS=on, read once; a test site only. */
const testSignIns = testSignInsOn(process.env.KANATI_TEST_SIGN_INS);
const auth = createAuth({
  db,
  baseURL,
  secret: required("BETTER_AUTH_SECRET"),
  email,
  siteName,
  demoVisitors: visitorDemo,
  integrations: integrationsOn(process.env.KANATI_INTEGRATIONS),
  testSignIns,
  // The browser tests' own site only: never on a live one (decision 80).
  linkLimitOff: linkLimitOffForTests({
    setting: process.env.KANATI_TEST_LINK_LIMIT,
    nodeEnv: process.env.NODE_ENV,
    baseURL: process.env.BASE_URL,
  }),
});

const files = storage();
// Emails are queued; every 20 seconds a run sends as many as are due within its time allowance, the daily limit and
// the email service's pace (decision 0063), and the site looks for automatic emails every five minutes. One run at a
// time from this server. The visitor demo sends no email at all, so neither runs there.
if (!visitorDemo) {
  let sending = false;
  const queueTimer = setInterval(() => {
    if (sending) return;
    sending = true;
    runEmailQueue(
      { db, email, baseURL, siteName, storage: files },
      { ...NODE_PACE, runsPerHour: NODE_RUNS_PER_HOUR },
    )
      .catch((error) => logError("email.queue", error))
      .finally(() => {
        sending = false;
      });
  }, 20_000);
  queueTimer.unref();
  kept.lmsTimers.push(queueTimer);
}
// EMAIL_SCHEDULE_MINUTES=0 turns the automatic emails off (the browser tests do, so their outbox stays predictable).
const scheduleMinutes = visitorDemo ? 0 : Number(process.env.EMAIL_SCHEDULE_MINUTES ?? 5);
if (scheduleMinutes > 0) {
  const scheduleTimer = setInterval(() => {
    scheduleNotifications(db, { siteName }).catch((error) => logError("email.schedule", error));
  }, scheduleMinutes * 60_000);
  scheduleTimer.unref();
  kept.lmsTimers.push(scheduleTimer);
}
/** The Integrations package, as this hosting sets it (decision 42): KANATI_INTEGRATIONS=on, read once. */
const integrations = integrationsOn(process.env.KANATI_INTEGRATIONS);
/** Install statistics as this hosting sets them (decision 32). */
const statistics = statisticsHost(process.env, "node");
// Every minute, groups filled by rules catch up with profile, email and import changes, and Share more's figures
// held in memory are added up (decision 32).
const rulesTimer = setInterval(() => {
  syncGroupRules(db).catch((error) => logError("group-rules.sync", error));
  flushSamples(db, { off: statistics.off, siteName }).catch((error) => logError("statistics.flush", error));
}, 60_000);
rulesTimer.unref();
kept.lmsTimers.push(rulesTimer);
// Once an hour, delete sign-ins and learning time past their keeping period,
// and see whether a newer version of Kanati LMS has been released (decision 27).
// Where the list of published add-ons is read from, and whether this site serves one (docs/features/published-add-ons.md).
const serveAddonList = servesAddonList(process.env.ADDON_LIST_SERVE);
const addonList = ownAddonListSource(addonListSource(process.env), files, serveAddonList, baseURL);
const pruneTimer = setInterval(() => {
  pruneActivity(db, new Date(), required("BETTER_AUTH_SECRET"))
    // Then the stored files whose records went (a reviewer's recordings when they are deleted, say).
    .then(() => deleteQueuedFiles(db, files))
    // What has been in the recycle bin for 30 days is deleted for good (decision 0067), then the files of courses
    // deleted too long ago to bring back, that no other course uses (decision 0063).
    .then(() => emptyOldBin(db))
    .then(() => clearDeletedCourseFiles(db, files))
    .catch((error) => logError("activity.prune", error));
  updateJobs(db, appVersion, siteName, addonList);
  // The weekly install statistics, if due: kept apart from the check for new versions (decision 32).
  statisticsJob(db, statistics, appVersion, siteName);
  // The Integrations package's hourly jobs, while the hosting has it on (decision 42).
  integrationsHourly(integrations, {
    db,
    secret: required("BETTER_AUTH_SECRET"),
    baseURL,
    siteName,
    email,
    now: new Date(),
  }).catch((error) => logError("integrations.hourly", error));
}, 3_600_000);
pruneTimer.unref();
kept.lmsTimers.push(pruneTimer);
// Webhooks (decision 45), while the hosting has the Integrations package on: messages are sent from their queue a
// moment after an event and every 15 seconds (which makes the retries), never while a person's request waits. The
// sender connects only to an address it has checked is public.
if (integrations) {
  const webhookContext = { db, secret: required("BETTER_AUTH_SECRET"), baseURL, siteName };
  let sending = false;
  const sendWebhooks = () => {
    if (sending) return;
    sending = true;
    sendDue(webhookContext)
      .catch((error) => logError("webhooks.send", error))
      .finally(() => {
        sending = false;
      });
  };
  let soon: ReturnType<typeof setTimeout> | null = null;
  setWebhooksHost({
    on: true,
    sender: nodeSender(),
    kick: () => {
      soon ??= setTimeout(() => {
        soon = null;
        sendWebhooks();
      }, 500);
      soon.unref();
    },
  });
  const webhookTimer = setInterval(sendWebhooks, 15_000);
  webhookTimer.unref();
  kept.lmsTimers.push(webhookTimer);
} else setWebhooksHost({ on: false });
// Addresses typed in by administrators (another record store, say) are sent to only by the sender that connects to
// the address it checked is public (app/server/outgoing.ts).
setOutgoingSender(nodeSender());
const contentOrigin = contentOriginFor(process.env.CONTENT_URL, baseURL, production);
const secret = required("BETTER_AUTH_SECRET");
// While the site's secret is being changed, values written with the previous one are still read (decision 0039).
rememberPreviousSecret(secret, process.env.BETTER_AUTH_SECRET_PREVIOUS);
/** Add-ons and skins, as this hosting sets them (decision 64): KANATI_ADDONS=on, read once. */
const addonsSwitch = addonsOn(process.env.KANATI_ADDONS);
/** Review notes, as this hosting sets them (decision 65): KANATI_REVIEW_NOTES=on, read once; a test site only. */
const reviewNotes = reviewNotesOn(process.env.KANATI_REVIEW_NOTES);
// The add-ons built into this site (docs/features/add-ons.md); each is off until an administrator switches it on.
// While the hosting has add-ons and skins off, the site is handed none, so none runs or adds anything.
setAddonHost({
  addons: addonsSwitch ? addons : [],
  secret,
  storage: files,
  ...(typeof fileScan === "string" ? {} : { fileScan }),
});
// The browser tests' stand-in for Stripe's payment page is allowed as Stripe's own page is (CJ53).
const formTargets = [
  ...integrationsFormTargets(integrations),
  ...(integrations ? stripeStandInTargets() : []),
];
/** The built site under test runs under the same content security policy as a live site; development does not. */
const csp = process.env.NODE_ENV !== "development";
const headerOptions = { production, csp, contentOrigin, formTargets };

/** The headers the site's own built files are sent with (server.js): the same protections as its pages. */
export const staticHeaders = staticFileHeaders(securityHeaders(headerOptions));

/**
 * Runs before anything else, for the site and the content address alike (server.js): http to https behind a trusted
 * proxy, the visitor's address from the trusted source only, and a limit on the size of every request (M7).
 */
export const protect = guard({
  production,
  trust: trust as TrustProxy,
  siteOrigin: new URL(baseURL).origin,
  contentOrigin,
});

/**
 * Starts a live site's HTTPS server (server.js): the certificate and key named by TLS_CERT_FILE and TLS_KEY_FILE,
 * which the start-up checks above insist on, TLS 1.2 and 1.3 only, and plain HTTP never answered (ASVS 9.2.2).
 */
export function listenSecurely(handler: express.Express, port: number, ready: () => void) {
  const files = tlsFilesFrom(process.env);
  if (!files.cert || !files.key) throw new Error("TLS_CERT_FILE and TLS_KEY_FILE are not set.");
  return secureServer(handler, { cert: files.cert, key: files.key }).server.listen(port, ready);
}

/** True when a request is for the content address (decision 0008), which server.js routes to `content`. */
export function isContent(host: string | undefined): boolean {
  return contentOrigin !== null && host === new URL(contentOrigin).host;
}

/** Serves the content address: SCORM packages only, with no sign-in, database or site pages. */
export const content = express();
// Neither app names the software it runs on (ASVS 14.3.3, test LG48): only the outer one in server.js did.
content.disable("x-powered-by");
content.use(async (req, res, next) => {
  try {
    if (!contentOrigin) return next();
    const url = new URL(req.originalUrl, contentOrigin);
    const request = new Request(url, {
      method: req.method,
      headers: Object.entries(req.headers).flatMap(([k, v]) =>
        typeof v === "string" ? [[k, v] as [string, string]] : [],
      ),
    });
    const response = await handleContentRequest(request, {
      secret,
      storage: files,
      siteOrigin: new URL(baseURL).origin,
      contentOrigin,
    });
    res.status(response.status);
    response.headers.forEach((value, name) => {
      res.setHeader(name, value);
    });
    if (!response.body) return res.end();
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
    res.end();
  } catch (error) {
    next(error);
  }
});

export const app = express();
app.disable("x-powered-by");

/**
 * The record store answers preflight requests from the websites on its list (decision 0016, xapi/cors.ts). True
 * when it has answered.
 */
export async function preflight(req: express.Request, res: express.Response): Promise<boolean> {
  if (req.method !== "OPTIONS" || !req.path.startsWith("/xapi/")) return false;
  const allowed = await recordStoreOrigins(db, { siteOrigin: new URL(baseURL).origin, contentOrigin });
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : null;
  const answer = xapiPreflight(req.method, req.path, origin, allowed);
  if (!answer) return false;
  res.status(answer.status);
  answer.headers.forEach((v, k) => {
    res.setHeader(k, v);
  });
  res.end();
  return true;
}

// Each answer that shows a security event (a refused sign-in or page, rejected input, a limit reached) is recorded
// with who, what and when, and counted towards its alert (docs/it/logs-and-alerts.md). First, so refusals by the
// handlers below are recorded too: a request type the address does not take, and a change from another website.
app.use((req, res, next) => {
  res.on("finish", () => {
    const location = res.getHeader("location");
    const address = req.headers["cf-connecting-ip"];
    noteAnswer(
      { db, auth, secret, siteName, demoVisitors: visitorDemo },
      {
        method: req.method,
        url: req.originalUrl,
        headers: new Headers(
          Object.entries(req.headers).flatMap(([k, v]) =>
            typeof v === "string" ? [[k, v] as [string, string]] : [],
          ),
        ),
        address: typeof address === "string" ? address : null,
        status: res.statusCode,
        location: typeof location === "string" ? location : null,
      },
    ).catch((error) => logError("security.record", error));
  });
  next();
});

app.use(async (req, res, next) => {
  try {
    if (!(await preflight(req, res))) next();
  } catch (error) {
    next(error);
  }
});

// A request type the address does not take is refused and recorded (ASVS 14.5.1, app/server/request-checks.ts).
app.use((req, res, next) => {
  const refused = methodRefusal(req.method, req.path);
  if (!refused) return next();
  recordRefusal({ method: req.method, path: req.path, type: req.headers["content-type"] ?? null }, refused);
  const answer = refusalResponse(refused);
  res.status(answer.status);
  answer.headers.forEach((v, k) => {
    res.setHeader(k, v);
  });
  answer.text().then((text) => res.end(text), next);
});

// A change asked for by another website is refused before anything else (security review M2).
app.use((req, res, next) => {
  const refused = crossSiteRefusal(
    new Request(new URL(req.originalUrl, baseURL), {
      method: req.method,
      headers: Object.entries(req.headers).flatMap(([k, v]) =>
        typeof v === "string" ? [[k, v] as [string, string]] : [],
      ),
    }),
    baseURL,
  );
  if (!refused) return next();
  res
    .status(refused.status)
    .type("text/plain")
    .send("This request came from another website, so it was refused.");
});

// How quickly each page answered, for Share more (decision 32): only its band of time and any error code are kept.
app.use((_req, res, next) => {
  const started = performance.now();
  res.on("finish", () => noteRequest(performance.now() - started, res.statusCode));
  next();
});

app.use((req, res, next) => {
  // A new one-off code for each answer, which the page's scripts carry (app/server/nonce.ts).
  const nonce = newNonce();
  res.locals.nonce = nonce;
  const own = securityHeaders({
    ...headerOptions,
    nonce,
    selfFrame: selfFramed(new URL(req.originalUrl, baseURL)),
  });
  for (const [name, value] of Object.entries(own)) res.setHeader(name, value);
  next();
});

// Each request keeps its own answers to repeated questions, such as the settings (request-cache.ts).
app.use((_req, _res, next) => withRequestCache(() => next()));

app.use(
  createRequestHandler({
    build: () => import("virtual:react-router/server-build"),
    getLoadContext(_req, res) {
      const context = new RouterContextProvider();
      context.set(nonceContext, (res.locals.nonce as string | undefined) ?? null);
      context.set(servicesContext, {
        db,
        auth,
        storage: files,
        siteName,
        appVersion: appVersion,
        secret,
        email,
        baseURL,
        ...(contentOrigin ? { content: { origin: contentOrigin, secret } } : {}),
        addonList,
        serveAddonList,
        demoVisitors: visitorDemo,
        statistics,
        feedback: feedbackHost(process.env),
        ...(process.env.KANATI_INSTALLER === "hosted" ? { installedWith: "hosted" as const } : {}),
        ...(process.env.RELEASE_CHECK_KEY ? { releaseCheckKey: process.env.RELEASE_CHECK_KEY } : {}),
        ...(typeof fileScan === "string" ? {} : { fileScan }),
        integrations,
        addons: addonsSwitch,
        reviewNotes,
        testSignIns,
      });
      return context;
    },
  }),
);
