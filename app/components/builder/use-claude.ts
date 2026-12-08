import { useCallback, useEffect, useRef, useState } from "react";
import type { BuilderData } from "~/server/course-builder.server";

/**
 * The builder's link to the hand-over to Claude (docs/features/course-builder-claude.md, section 8): the list of
 * jobs, the hand-over, and Keep and Discard. Every reply carries the list and drafts as they now are; the screen
 * also asks again when the person comes back to the window, so what Claude has sent shows without a reload.
 * It shows only what has arrived: it cannot see what Claude is doing.
 */

export type ClaudeState = NonNullable<BuilderData["claude"]>;
export type ClaudeJob = ClaudeState["jobs"][number];
export type ClaudeDraft = ClaudeState["drafts"][number];
export type NewJob = {
  stage: string;
  action: string;
  where?: string;
  detail?: string;
  itemId?: string;
  blockId?: string;
};
type Reply = { ok: boolean; message: string; claude?: ClaudeState; handedOverAt?: string; request?: string };

export type ClaudeApi = ReturnType<typeof useClaude>;

const REFRESH_SECONDS = 30;

export function useClaude(
  courseId: string,
  initial: ClaudeState | null,
  options: {
    /** Whether the With Claude side is showing: only then is the list asked for again as time passes. */
    live: boolean;
    /** Runs before Keep: save anything unsaved. Returning false stops the Keep. */
    beforeKeep?: () => Promise<boolean>;
    /** Runs after a draft has been kept: load the course again. */
    afterKeep?: () => void;
  },
) {
  const [state, setState] = useState<ClaudeState | null>(initial);
  // The drafts the last Keep all kept, for Undo (decision 0076). Kept here, with the builder, so the arrival pop-up and
  // Claude's panel on any stage offer the same Undo.
  const [keptTogether, setKeptTogether] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const opts = useRef(options);
  opts.current = options;
  const url = `/admin/courses/${courseId}/claude`;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (res.ok) setState((await res.json()) as ClaudeState);
    } catch {
      // Not reachable just now: what is on screen stays as it was.
    }
  }, [url]);

  const send = useCallback(
    async (what: string, body: Record<string, unknown>): Promise<Reply> => {
      setBusy(what);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(body),
        });
        const reply = (await res.json()) as Reply;
        if (reply.claude) setState(reply.claude);
        setMessage({ text: reply.message, error: !reply.ok });
        return reply;
      } catch {
        const reply = { ok: false, message: "That did not reach the server. Try again." };
        setMessage({ text: reply.message, error: true });
        return reply;
      } finally {
        setBusy("");
      }
    },
    [url],
  );

  const enabled = initial !== null;
  const live = options.live;
  useEffect(() => {
    if (!enabled) return;
    const seen = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", seen);
    document.addEventListener("visibilitychange", seen);
    const timer = live ? window.setInterval(seen, REFRESH_SECONDS * 1000) : null;
    return () => {
      window.removeEventListener("focus", seen);
      document.removeEventListener("visibilitychange", seen);
      if (timer) window.clearInterval(timer);
    };
  }, [enabled, live, refresh]);

  return {
    state,
    keptTogether,
    busy,
    message,
    /** Clears what the last action said, as the builder moves to another stage (messages stay on their stage). */
    clearMessage: () => setMessage(null),
    refresh,
    add: (job: NewJob) => send(`add:${job.action}`, { intent: "add", ...job }),
    remove: (jobId: string) => send(`remove:${jobId}`, { intent: "remove", jobId }),
    handOver: (build = false) => send("hand-over", { intent: "hand-over", build }),
    discard: (draftId: string) => send(`discard:${draftId}`, { intent: "discard", draftId }),
    /** Undo after Keep all: takes back the drafts kept together, which wait again; the course is loaded again. */
    undoKept: async (draftIds: string[]) => {
      if (opts.current.beforeKeep && !(await opts.current.beforeKeep())) {
        const reply = {
          ok: false,
          message:
            "Your own changes could not be saved, so nothing was taken back. Check the message at the top.",
        };
        setMessage({ text: reply.message, error: true });
        return reply;
      }
      const reply = await send("undo-kept", { intent: "undo-kept", draftIds });
      if (reply.ok) {
        setKeptTogether([]);
        opts.current.afterKeep?.();
      }
      return reply;
    },
    keep: async (draftId: string) => {
      if (opts.current.beforeKeep && !(await opts.current.beforeKeep())) {
        const reply = {
          ok: false,
          message: "Your own changes could not be saved, so nothing was kept. Check the message at the top.",
        };
        setMessage({ text: reply.message, error: true });
        return reply;
      }
      const reply = await send(`keep:${draftId}`, { intent: "keep", draftId });
      if (reply.ok) opts.current.afterKeep?.();
      return reply;
    },
    /**
     * Keeps several drafts, one after another in the order given. One that cannot be kept is left waiting and the
     * rest carry on. The course is loaded again once, at the end. `onKept` hears how many have been tried so far.
     */
    keepAll: async (draftIds: string[], onKept?: (n: number) => void) => {
      if (opts.current.beforeKeep && !(await opts.current.beforeKeep())) {
        const message =
          "Your own changes could not be saved, so nothing was kept. Check the message at the top.";
        setMessage({ text: message, error: true });
        return { ok: false, kept: 0, keptIds: [] as string[], message };
      }
      let kept = 0;
      const keptIds: string[] = [];
      const refused: string[] = [];
      for (const [n, draftId] of draftIds.entries()) {
        const reply = await send(`keep:${draftId}`, { intent: "keep", draftId });
        if (reply.ok) {
          kept += 1;
          keptIds.push(draftId);
        } else refused.push(reply.message);
        onKept?.(n + 1);
      }
      if (kept) opts.current.afterKeep?.();
      setKeptTogether(keptIds);
      const message = refused.length
        ? `${kept} kept. ${refused.length} could not be, and ${refused.length === 1 ? "is" : "are"} still waiting: ${refused[0]}`
        : `${kept} ${kept === 1 ? "draft" : "drafts"} kept, in order.`;
      setMessage({ text: message, error: refused.length > 0 });
      return { ok: refused.length === 0, kept, keptIds, message };
    },
  };
}

/** "14:02" in UK time, the same on the server and in the browser. */
export const clock = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));

/** "14:02" today, otherwise "6 November, 14:02". */
export function clockOrDay(iso: string, now = new Date()): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d);
  const at = new Date(iso);
  if (day(at) === day(now)) return clock(iso);
  return `${new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long" }).format(at)}, ${clock(iso)}`;
}

/** The latest hand-over among the jobs still open, or null when nothing has been handed over. */
export function handedOverAt(jobs: readonly ClaudeJob[]): string | null {
  const times = jobs.flatMap((j) => (j.handedOverAt ? [j.handedOverAt] : []));
  return times.length ? (times.sort().at(-1) ?? null) : null;
}
