import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import compression from "compression";
import express from "express";
import { logEvent } from "./app/server/log.ts";
import { catchUnhandled, lastResortHandler, requestLog } from "./server/logging.ts";

// Before anything else: an error nothing else catches is still recorded, in the site's log format
// (docs/it/logs-and-alerts.md).
catchUnhandled();

// Node gives each database address only half a second to answer before trying the next; on a slow or busy
// network every address can fail at once. Five seconds is still well inside the database query timeout.
setDefaultAutoSelectFamilyAttemptTimeout(5_000);

// Short-circuit the type-checking of the built output.
const BUILD_PATH = "./build/server/index.js";
const DEVELOPMENT = process.env.NODE_ENV === "development";
const PORT = Number.parseInt(process.env.PORT || "3000", 10);

const app = express();

app.use(compression());
app.disable("x-powered-by");

if (DEVELOPMENT) {
  logEvent("server.starting", { mode: "development" });
  const viteDevServer = await import("vite").then((vite) =>
    vite.createServer({
      // Each server gets its own live-reload port, so a test server and a development server can run side by side.
      // The site sets its own cross-origin headers (the record store, decision 0016); the development server's own
      // would add a second, which browsers refuse.
      server: { middlewareMode: true, hmr: { port: PORT + 20000 }, cors: false },
    }),
  );
  // Requests for the content address (SCORM packages, decision 0008) never reach the site's pages.
  app.use(async (req, res, next) => {
    try {
      const source = await viteDevServer.ssrLoadModule("./server/app.ts");
      source.protect(req, res, next);
    } catch (error) {
      next(error);
    }
  });
  app.use(async (req, res, next) => {
    try {
      const source = await viteDevServer.ssrLoadModule("./server/app.ts");
      if (source.isContent(req.headers.host)) return source.content(req, res, next);
      // Before the development server's own handling, which would answer the record store's preflight requests.
      if (await source.preflight(req, res)) return;
      next();
    } catch (error) {
      next(error);
    }
  });
  app.use(viteDevServer.middlewares);
  app.use(async (req, res, next) => {
    try {
      const source = await viteDevServer.ssrLoadModule("./server/app.ts");
      return await source.app(req, res, next);
    } catch (error) {
      if (typeof error === "object" && error instanceof Error) {
        viteDevServer.ssrFixStacktrace(error);
      }
      next(error);
    }
  });
} else {
  logEvent("server.starting", { mode: "production" });
  const built = await import(BUILD_PATH);
  // Before anything else: http to https, the visitor's address, and a limit on each request's size (security review M7).
  app.use(built.protect);
  // Requests for the content address (SCORM packages, decision 0008) never reach the site's pages.
  app.use((req, res, next) => (built.isContent(req.headers.host) ? built.content(req, res, next) : next()));
  // The site's own built files carry the same protections as its pages (server/hardening.ts, staticFileHeaders).
  const setHeaders = built.staticHeaders;
  app.use("/assets", express.static("build/client/assets", { immutable: true, maxAge: "1y", setHeaders }));
  // Each request's method, path and answer, in the site's log format; never its query, which can carry a sign-in
  // link's code or an email address.
  app.use(requestLog);
  app.use(express.static("build/client", { maxAge: "1h", setHeaders }));
  app.use(built.app);
}

// The last handler: any error the site's own handling did not deal with gets a plain page, and is recorded.
app.use(lastResortHandler);

// Development and test settings show sign-in links in the log and need no HTTPS, so those servers listen on this
// computer only (both its IPv4 and IPv6 addresses), never the network (security review M7). A live site listens on
// every address, as a container or a server behind a load balancer needs, and only over HTTPS, so even the link
// from the host's proxy is encrypted (ASVS 9.2.2).
const LOCAL_ONLY = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
if (LOCAL_ONLY) {
  app.listen(PORT, "127.0.0.1", () => {
    logEvent("server.listening", { address: `http://localhost:${PORT}`, only: "this computer" });
  });
  // Where IPv6 is switched off the second address does not exist; the IPv4 one is enough.
  app.listen(PORT, "::1").on("error", () => {});
} else {
  const built = await import(BUILD_PATH);
  built.listenSecurely(app, PORT, () => {
    logEvent("server.listening", { address: `https://localhost:${PORT}`, https: true });
  });
}
