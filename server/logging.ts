import type { NextFunction, Request, Response } from "express";
import { logError, logEvent, safePath } from "../app/server/log.ts";

/**
 * The Node.js server's own log and its last-resort error handling (docs/it/logs-and-alerts.md), in the site's one
 * log format (app/server/log.ts). Used by server.js directly, before the built site is loaded, so it imports
 * nothing of the site's but the log.
 */

/**
 * One record for each request, once it is answered: the method, the path, the answer's status, how long it took and
 * its size. The query is never written, so a sign-in link's code, an email address used to filter a list and the
 * words someone searched for stay out of the log.
 */
export function requestLog(req: Request, res: Response, next: NextFunction) {
  const started = performance.now();
  res.on("finish", () => {
    const length = Number(res.getHeader("content-length"));
    logEvent("request", {
      method: req.method,
      path: safePath(req.originalUrl),
      status: res.statusCode,
      ms: Math.round(performance.now() - started),
      ...(Number.isFinite(length) ? { bytes: length } : {}),
    });
  });
  next();
}

/** What a visitor sees when something unexpected goes wrong: plain words, nothing technical. */
export const UNEXPECTED = "Something went wrong on the site. Try again in a moment.";

/**
 * The last of the server's handlers: any error a request's own handling did not deal with is recorded and answered
 * with a plain page, never the error's details.
 */
export function lastResortHandler(error: unknown, req: Request, res: Response, next: NextFunction) {
  logError("error.request", error, { method: req.method, path: safePath(req.originalUrl) });
  // Part of the answer has gone already: Express's own handler closes the connection.
  if (res.headersSent) return next(error);
  res.status(500).type("text/plain").send(UNEXPECTED);
}

let watching = false;

/**
 * The last word on errors nothing else caught anywhere in the process. A promise refused with nobody listening is
 * recorded and the server carries on. An error thrown with nobody to catch it is recorded and the server stops with
 * an error code, as Node.js itself would, since it may no longer be in a sound state; the host (a container, or a
 * service manager on a server of the organisation's own) starts it again.
 */
export function catchUnhandled(
  proc: Pick<NodeJS.Process, "on"> = process,
  stop: (code: number) => void = (code) => process.exit(code),
) {
  if (watching && proc === process) return;
  if (proc === process) watching = true;
  proc.on("unhandledRejection", (reason: unknown) => {
    logError("error.unhandled", reason, { origin: "unhandledRejection" });
  });
  proc.on("uncaughtException", (error: Error, origin: string) => {
    logError("error.unhandled", error, { origin });
    stop(1);
  });
}
