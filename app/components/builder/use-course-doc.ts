import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRevalidator } from "react-router";
import { changeWords } from "~/config/course-compare";
import type { Course } from "~/config/course-model";
import { courseSize, isCourseSize } from "~/config/course-size";

/**
 * The course builder's save path (docs/features/courses.md, "Saving"): every change goes through `update`, is
 * kept for undo (typing in one field counts as one step) and is saved shortly afterwards with the revision the
 * builder last saw, so two people editing at once are told rather than overwriting each other.
 */

export type SaveStatus = { kind: "saved" | "saving" | "error" | "conflict"; message?: string };
export type Update = (change: (d: Course) => Course, key?: string) => void;

// What the builder's top bar shows ("Saved", "Saving…"): the builder tells it here.
const SAVED: SaveStatus = { kind: "saved" };
let barStatus: SaveStatus = SAVED;
const listeners = new Set<() => void>();
function tellBar(next: SaveStatus) {
  barStatus = next;
  for (const l of listeners) l();
}
export function useBarStatus(): SaveStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => barStatus,
    () => SAVED,
  );
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useCourseDoc(courseId: string, initial: { doc: Course; rev: number }, canEdit: boolean) {
  const [doc, setDoc] = useState<Course>(initial.doc);
  const [status, setStatusState] = useState<SaveStatus>(SAVED);
  const [notice, setNotice] = useState("");
  // What the last Undo or Redo did, in words, shown beside Undo and Redo until the next change.
  const [said, setSaid] = useState("");
  const [, redraw] = useState(0);
  const statusRef = useRef<SaveStatus>(SAVED);
  const rev = useRef(initial.rev);
  const past = useRef<{ doc: Course; key: string; at: number }[]>([]);
  const future = useRef<Course[]>([]);
  const pending = useRef<Course | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const revalidator = useRevalidator();
  const revalidate = useRef(revalidator.revalidate);
  revalidate.current = revalidator.revalidate;

  const setStatus = useCallback((next: SaveStatus) => {
    statusRef.current = next;
    setStatusState(next);
    tellBar(next);
  }, []);

  const flush = useCallback(async () => {
    if (saving.current || !pending.current) return;
    const toSave = pending.current;
    pending.current = null;
    saving.current = true;
    setStatus({ kind: "saving" });
    try {
      const res = await fetch(`/admin/courses/${courseId}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rev: rev.current, doc: toSave }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        rev?: number;
        message?: string;
        conflict?: boolean;
        markedDone?: number;
      };
      if (data.ok && data.rev) {
        rev.current = data.rev;
        // The change marked reviewers' comments done: they are read again, so none still offers Resolve.
        if (data.markedDone) revalidate.current();
        setStatus(pending.current ? { kind: "saving" } : { kind: "saved" });
      } else setStatus({ kind: data.conflict ? "conflict" : "error", message: data.message });
    } catch {
      pending.current ??= toSave;
      setStatus({
        kind: "error",
        message: "Could not reach the server. Your changes will be saved when the connection returns.",
      });
    } finally {
      saving.current = false;
      if (pending.current) timer.current = setTimeout(flush, 1500);
    }
  }, [courseId, setStatus]);

  const schedule = useCallback(
    (next: Course) => {
      pending.current = next;
      setStatus({ kind: "saving" });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    [flush, setStatus],
  );

  useEffect(() => {
    tellBar(SAVED);
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current || saving.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      // Leaving for another page of the site: send what has not gone yet.
      if (timer.current) clearTimeout(timer.current);
      void flush();
    };
  }, [flush]);

  const docRef = useRef(doc);

  // The server has a newer course than this page (a draft from Claude was kept, a version was restored): take
  // it, and start Undo afresh. An older or equal one is this page's own saves coming back, and changes nothing.
  // With something still unsaved the page keeps its own, and the save says if the two have parted.
  const serverRev = initial.rev;
  const serverDoc = initial.doc;
  useEffect(() => {
    if (serverRev <= rev.current || pending.current || saving.current) return;
    rev.current = serverRev;
    docRef.current = serverDoc;
    past.current = [];
    future.current = [];
    setDoc(serverDoc);
    setStatus(SAVED);
  }, [serverRev, serverDoc, setStatus]);

  const show = useCallback(
    (next: Course) => {
      docRef.current = next;
      setDoc(next);
      schedule(next);
    },
    [schedule],
  );
  const update: Update = useCallback(
    (change, key = "") => {
      if (!canEdit) return;
      const current = docRef.current;
      const next = change(structuredClone(current));
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      // A course's size changes only when its designer changes it (decision 0081): one still on the size its length
      // suggested keeps the size it showed before this change, as the server does on saving.
      if (!isCourseSize(next.details.size)) next.details.size = courseSize(current).size;
      const last = past.current.at(-1);
      const now = Date.now();
      if (!(key && last && last.key === key && now - last.at < 2000))
        past.current.push({ doc: current, key, at: now });
      else last.at = now;
      if (past.current.length > 100) past.current.shift();
      future.current = [];
      setSaid("");
      show(next);
    },
    [canEdit, show],
  );

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    const now = docRef.current;
    future.current.push(now);
    show(prev.doc);
    // Said with what was taken back, so someone who cannot see the change knows what Undo did, and shown too.
    const words = `Undone: ${changeWords(prev.doc, now)}.`;
    setNotice(words);
    setSaid(words);
    redraw((n) => n + 1);
  }, [show]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    const now = docRef.current;
    past.current.push({ doc: now, key: "", at: 0 });
    show(next);
    const words = `Redone: ${changeWords(now, next)}.`;
    setNotice(words);
    setSaid(words);
    redraw((n) => n + 1);
  }, [show]);

  /** Sends anything not yet saved and waits for it. False when it could not be saved. */
  const saveNow = useCallback(async () => {
    for (let i = 0; i < 200; i++) {
      if (timer.current) clearTimeout(timer.current);
      if (saving.current) await pause(50);
      else if (pending.current) await flush();
      else break;
      if (statusRef.current.kind === "error" || statusRef.current.kind === "conflict") return false;
    }
    return statusRef.current.kind === "saved";
  }, [flush]);

  return {
    doc,
    /** The course as it is this instant, for handlers that run after an await. */
    docNow: () => docRef.current,
    update,
    status,
    notice,
    setNotice,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    /** What the last Undo or Redo did, until the next change. */
    said,
    saveNow,
  };
}
