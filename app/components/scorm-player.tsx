import { useEffect, useRef, useState } from "react";
import type { Item } from "~/config/course-model";
import { isXapiPackage, type PackageInfo, type PackageVersion, runtimeVersion } from "~/config/scorm-package";
import { type ApiInit, type ScormData, summarise } from "~/config/scorm-runtime";
import { MediaFrame } from "./course-view/blocks";

/**
 * Runs a SCORM package inside the course home (never a pop-up): a frame on the separate content address
 * holds the package, and this page answers it by message (decision 0008). In the author's preview,
 * progress is kept only in this page, so nothing is recorded.
 */

type ScormItem = Extract<Item, { kind: "scorm" }>;

export interface ScormContext {
  contentOrigin: string;
  /** Per package: a link token, its version and what its manifest said. */
  packages: Record<string, { token: string; version: PackageVersion; info: PackageInfo }>;
  learner: { id: string; name: string };
  /** For an enrolled learner: attempts are kept on the server. */
  record?: { courseId: string; onSaved?: () => void };
  /** For previews and test runs of cmi5 and xAPI packages, which launch through the course (decision 0016). */
  courseId?: string;
}

/** Starts under way, shared by the page's own repeated set-up for a few seconds. */
const starting = new Map<string, Promise<unknown>>();
function once(key: string, start: () => Promise<unknown>): Promise<unknown> {
  const running = starting.get(key);
  if (running) return running;
  const p = start();
  starting.set(key, p);
  const forget = () => setTimeout(() => starting.delete(key), 3000);
  p.then(forget, forget);
  return p;
}

/** A cmi5 or xAPI launch: its session, its address, and whether it opens in its own window. */
type XapiLaunch = { sessionId: string; url: string; external: boolean; ownWindow: boolean };

/** What a package reported, for a test run (docs/features/package-checks.md). */
export type ScormReport =
  | { kind: "save"; data: ScormData; terminated: boolean }
  | { kind: "refused"; element: string; code: number; value: string };

/** What the preview remembers about one item while the page is open. */
export type PreviewAttempts = Map<string, { attempts: ScormData[]; open: boolean; seconds: number }>;

const learnerName12 = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts.at(-1)}, ${parts.slice(0, -1).join(" ")}` : name;
};

export function ScormView({
  item,
  context,
  memory,
  onLocation,
  start,
  onReport,
}: {
  item: ScormItem;
  context: ScormContext | null;
  memory: PreviewAttempts;
  /** Told the bookmark the package reports, so a reviewer's comment can say which screen it is about. */
  onLocation?: (location: string) => void;
  /** Opens the package at a bookmark (for "Go to it" in a review); `n` changes for each request. */
  start?: { location: string; n: number };
  /** Told everything the package reports and every value refused, for a test run. */
  onReport?: (report: ScormReport) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [run, setRun] = useState(0);
  const [status, setStatus] = useState("");
  // The frame is given its address only once this page is listening for it, so no message is missed.
  const [src, setSrc] = useState("");
  // cmi5 courses that open in their own window, and courses hosted on another website.
  const [openUrl, setOpenUrl] = useState("");
  const pkg = item.packageId ? context?.packages[item.packageId] : undefined;
  const key = `${item.id}:${item.packageRev}`;

  // Restart the package only when what it runs actually changes, not whenever the page refreshes its data.
  const signature = JSON.stringify({
    o: context?.contentOrigin,
    t: pkg?.token,
    c: context?.record?.courseId,
    item,
    s: start?.n ?? 0,
  });
  // Whether a new attempt can be started now (after a finished attempt, with attempts left).
  const [canRestart, setCanRestart] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: restarts only when the signature (what the package runs) changes.
  useEffect(() => {
    if (!context || !pkg) return;
    let cancelled = false;
    let onMessage: ((event: MessageEvent) => void) | null = null;
    let stopPolling: (() => void) | null = null;
    let launched: XapiLaunch | null = null;
    // cmi5 and xAPI: the course talks to the site's record store; this page follows what it has reported.
    const runXapi = async (
      begin: { number: number; data: ScormData; review: boolean },
      fromLaunch: XapiLaunch | null,
    ): Promise<(() => void) | null> => {
      let l = fromLaunch;
      if (!context.record) {
        try {
          const r = (await once(`preview:${context.courseId}:${item.packageId}:${run}`, () =>
            fetch(`/admin/courses/${context.courseId}/xapi-launch`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ packageId: item.packageId }),
            }).then((res) => res.json()),
          )) as ({ ok: true } & XapiLaunch) | { ok: false; message: string };
          if (!r.ok) {
            setStatus(r.message);
            return null;
          }
          l = r;
        } catch {
          setStatus("The course could not be started. Check the connection and reload the page.");
          return null;
        }
      }
      if (!l || cancelled) return null;
      setOpenUrl(l.external || l.ownWindow ? l.url : "");
      if (!l.external && !l.ownWindow) setSrc(l.url);
      let seen = -1;
      let refusedSeen = 0;
      let done = false;
      const sessionId = l.sessionId;
      const poll = async () => {
        if (cancelled || done) return;
        try {
          const res = await fetch(`/xapi-session/${sessionId}`, { cache: "no-store" });
          const st = (await res.json()) as {
            ok: boolean;
            data: ScormData;
            statements: number;
            terminated: boolean;
            satisfied: boolean;
            refused: { verb: string; reason: string }[];
          };
          if (!st.ok || cancelled) return;
          for (const r of st.refused.slice(refusedSeen))
            onReport?.({ kind: "refused", element: r.verb, code: 0, value: r.reason });
          refusedSeen = st.refused.length;
          if (st.statements !== seen) {
            seen = st.statements;
            const finished = st.terminated || st.satisfied;
            if (st.statements > 0) onReport?.({ kind: "save", data: st.data, terminated: st.terminated });
            setStatus(
              begin.review
                ? `Attempt ${begin.number} is finished. Showing it for review; nothing is saved.`
                : `Attempt ${begin.number}${of}: ${st.statements > 0 ? outcome(st.data) : outcome(begin.data)}${finished ? ". This attempt is finished." : "."}`,
            );
            if (finished && context.record && !begin.review) context.record.onSaved?.();
            if (st.terminated) done = true;
          }
        } catch {
          // A missed check is caught up by the next one.
        }
      };
      void poll();
      const timer = setInterval(poll, 3000);
      return () => clearInterval(timer);
    };
    const options = {
      passMark: item.passMark,
      completionThreshold: pkg.info.completionThreshold,
      masteryScore: pkg.info.masteryScore,
    };
    const outcome = (d: ScormData) => {
      const s = summarise(runtimeVersion(pkg.version), d, options);
      const parts = [
        s.completion === "completed"
          ? "completed"
          : s.completion === "not attempted"
            ? "not started"
            : "in progress",
        s.success === "unknown" ? "" : s.success,
        s.scorePercent === null ? "" : `score ${s.scorePercent}%`,
      ].filter(Boolean);
      return parts.join(", ");
    };
    const of = item.attempts ? ` of ${item.attempts}` : "";

    (async () => {
      // Where the attempt comes from: the server for an enrolled learner, this page for the preview.
      let begin: { number: number; data: ScormData; review: boolean; seconds: number; attemptId: string };
      const record = memory.get(key) ?? { attempts: [], open: false, seconds: 0 };
      if (context.record) {
        let r: {
          ok: boolean;
          attemptId: string;
          number: number;
          mode: string;
          data: ScormData;
          totalSeconds: number;
          message?: string;
          xapi?: XapiLaunch;
        };
        try {
          // A start already under way for this item is shared, so the page starting twice (as it can while it
          // loads) doesn't make cmi5 abandon the first session.
          r = (await once(`launch:${context.record.courseId}:${item.id}:${run}:${start?.n ?? 0}`, () =>
            fetch(`/learn/${context.record?.courseId}/scorm/${item.id}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "launch", again: run > 0 }),
            }).then((res) => res.json()),
          )) as typeof r;
        } catch {
          setStatus("The package could not be started. Check the connection and reload the page.");
          return;
        }
        if (cancelled) return;
        if (!r.ok) {
          setStatus(r.message ?? "The package could not be started.");
          return;
        }
        begin = {
          number: r.number,
          data: r.data ?? {},
          review: r.mode === "review",
          seconds: r.totalSeconds,
          attemptId: r.attemptId,
        };
        launched = r.xapi ?? null;
      } else {
        if (start?.location !== undefined && start.n > 0) {
          // Open at the bookmark: a fresh attempt that resumes there, if the package supports resuming.
          record.attempts = [
            { [pkg.version === "1.2" ? "cmi.core.lesson_location" : "cmi.location"]: start.location },
          ];
          record.open = true;
          record.seconds = 0;
        }
        memory.set(key, record);
        // Coming back to a finished attempt shows it for review; a new attempt starts only when asked for.
        const left = item.attempts === null || record.attempts.length < item.attempts;
        const review = !record.open && record.attempts.length > 0 && (run === 0 || !left);
        if (!record.open && !review) {
          record.attempts.push({});
          record.open = true;
          record.seconds = 0;
        }
        begin = {
          number: record.attempts.length,
          data: record.attempts[record.attempts.length - 1] ?? {},
          review,
          seconds: record.seconds,
          attemptId: "",
        };
      }
      const left = item.attempts === null || begin.number < item.attempts;
      setCanRestart(begin.review && left);
      setStatus(
        begin.review
          ? `Attempt ${begin.number} is finished (${outcome(begin.data)}). Showing it for review; nothing is saved.`
          : `Attempt ${begin.number}${of}: ${outcome(begin.data)}.`,
      );
      if (isXapiPackage(pkg.version)) {
        stopPolling = await runXapi(begin, launched);
        return;
      }
      const init: ApiInit = {
        version: runtimeVersion(pkg.version),
        data: begin.data,
        learnerId: context.learner.id,
        learnerName: pkg.version === "1.2" ? learnerName12(context.learner.name) : context.learner.name,
        entry: begin.review ? "" : Object.keys(begin.data).length ? "resume" : "ab-initio",
        credit: begin.review ? "no-credit" : "credit",
        mode: begin.review ? "review" : "normal",
        launchData: pkg.info.launchData,
        masteryScore: item.passMark ?? pkg.info.masteryScore,
        completionThreshold: pkg.info.completionThreshold,
        maxTimeAllowed: pkg.info.maxTimeAllowed,
        timeLimitAction: pkg.info.timeLimitAction,
        totalSeconds: begin.seconds,
      };
      onMessage = (event: MessageEvent) => {
        if (event.origin !== context.contentOrigin || event.source !== frame.current?.contentWindow) return;
        const msg = event.data as { type?: string; data?: ScormData; terminated?: boolean };
        if (msg.type === "scorm:ready") {
          frame.current?.contentWindow?.postMessage(
            { type: "scorm:start", init, launch: pkg.info.launch },
            context.contentOrigin,
          );
          return;
        }
        if (msg.type === "scorm:refused") {
          const r = event.data as { element?: unknown; code?: unknown; value?: unknown };
          onReport?.({
            kind: "refused",
            element: String(r.element ?? "").slice(0, 255),
            code: Number(r.code) || 0,
            value: String(r.value ?? "").slice(0, 255),
          });
          return;
        }
        if (msg.type !== "scorm:save" || !msg.data || begin.review) return;
        onReport?.({ kind: "save", data: msg.data, terminated: Boolean(msg.terminated) });
        const s = summarise(runtimeVersion(pkg.version), msg.data, options);
        onLocation?.(
          (pkg.version === "1.2" ? msg.data["cmi.core.lesson_location"] : msg.data["cmi.location"]) ?? "",
        );
        const finished = Boolean(msg.terminated) && !s.suspended;
        const line = `Attempt ${begin.number}${of}: ${outcome(msg.data)}${
          msg.terminated ? (s.suspended ? ". Left to carry on later." : ". This attempt is finished.") : "."
        }`;
        if (context.record) {
          const body = JSON.stringify({
            action: "save",
            attemptId: begin.attemptId,
            data: msg.data,
            terminated: Boolean(msg.terminated),
          });
          fetch(`/learn/${context.record.courseId}/scorm/${item.id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: body.length < 60_000,
          })
            .then((res) => res.json())
            .then((r: { ok: boolean; message?: string; completed?: boolean }) => {
              if (!r.ok) setStatus(r.message ?? "Your progress could not be saved. Check the connection.");
              else if (msg.terminated) context.record?.onSaved?.();
            })
            .catch(() =>
              setStatus("Your progress could not be saved. Check the connection and keep this page open."),
            );
        } else {
          record.attempts[record.attempts.length - 1] = msg.data;
          if (msg.terminated) {
            record.seconds += s.sessionSeconds;
            if (!s.suspended) record.open = false;
          }
        }
        setStatus(line);
        if (finished) setCanRestart(left);
      };
      window.addEventListener("message", onMessage);
      setSrc(`${context.contentOrigin}/r/${pkg.token}`);
    })();
    return () => {
      cancelled = true;
      if (onMessage) window.removeEventListener("message", onMessage);
      stopPolling?.();
    };
  }, [signature, run]);

  if (!item.packageId) return <Notice text="No SCORM package uploaded yet." />;
  if (!context || !pkg)
    return (
      <Notice text="This package cannot be shown: the site's content address for SCORM packages is not set up." />
    );
  return (
    <MediaFrame
      kind="Course package"
      width="full"
      plate="pack"
      data-package=""
      caption={<span role="status">{status}</span>}
      actions={
        canRestart ? (
          <button type="button" className="cv-tbtn" onClick={() => setRun((n) => n + 1)}>
            Start a new attempt
          </button>
        ) : null
      }
    >
      {openUrl ? (
        <div className="cv-plate-note">
          <p>This course opens in its own window. Your progress is kept as you go.</p>
          <a href={openUrl} target="_blank" rel="noopener" className="mt-3 inline-block font-semibold">
            Open the course<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      ) : (
        <iframe
          key={`${run}-${start?.n ?? 0}`}
          ref={frame}
          title={item.packageTitle || item.title}
          src={src || undefined}
          // Packages may open their own windows and forms, but never take over the course home.
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"
          allow="autoplay; fullscreen"
          allowFullScreen
        />
      )}
    </MediaFrame>
  );
}

function Notice({ text }: { text: string }) {
  return <p className="cv-missing">{text}</p>;
}
