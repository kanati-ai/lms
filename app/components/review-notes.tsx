import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { KIcon } from "~/components/kanati";
import { AskBox } from "~/components/popup";
import { clip, NOTE_LIMITS, safeAddress, selectorFor } from "~/lib/review-notes";

/**
 * Review notes on a test site (decision 65, docs/features/review-notes.md): an administrator steps through the real
 * product and leaves notes on anything as they go, which the developer reads and answers with
 * scripts/review-notes.ts. Loaded only while the hosting's switch is on and the person is an administrator
 * (app/routes/app/layout.tsx); otherwise none of this is on the page at all.
 *
 * "Review notes" in the bottom corner starts note mode: the part under the pointer is outlined, and a click opens a
 * small box beside it to write the note. Tab reaches any part of the page and N notes the part in focus, so it works
 * without a mouse; Escape closes the box, then leaves note mode. Notes on the page show as numbered markers on their
 * parts, or in a list when the part has gone; "Notes" lists every note on every page.
 */

type Note = {
  id: number;
  path: string;
  title: string;
  selector: string;
  elementText: string;
  viewport: number;
  scheme: "light" | "dark";
  text: string;
  status: "open" | "done";
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
};

type Filter = "open" | "done" | "all";

/** Everything Review notes draws carries this, so note mode never notes its own parts. */
const OURS = "[data-review-notes]";
const ours = (el: Element | null) => Boolean(el?.closest(OURS));

const BOX_WIDTH = 320;
const BOX_HEIGHT = 260;
const GAP = 8;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The page's address as notes keep it. */
const here = () => safeAddress(window.location.pathname, window.location.search);

/** The part's words as a note keeps them: what it says, or for a field its label, never what was typed in it. */
function visibleText(el: Element): string {
  const field = el.matches("input, textarea, select");
  const labelled = el.getAttribute("aria-label") ?? el.getAttribute("alt") ?? el.getAttribute("title");
  if (field) {
    const label = (el as HTMLInputElement).labels?.[0]?.textContent;
    return clip(
      labelled ?? label ?? el.getAttribute("placeholder") ?? el.getAttribute("name"),
      NOTE_LIMITS.elementText,
    );
  }
  // The words as drawn (innerText), not hidden text a part also holds.
  // biome-ignore lint/performance/useDomNodeTextContent: what shows on screen is what the note is about
  const text = el instanceof HTMLElement ? el.innerText : el.textContent;
  return clip(text || labelled, NOTE_LIMITS.elementText);
}

/** Where to put a box of a size beside a part of the page: below it where there is room, else above, on screen. */
function beside(rect: DOMRect, width: number, height: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(width, vw - 2 * GAP);
  const left = Math.max(GAP, Math.min(rect.left, vw - w - GAP));
  const below = rect.bottom + GAP;
  const top =
    below + height <= vh - GAP ? below : Math.max(GAP, Math.min(rect.top - height - GAP, vh - height - GAP));
  return { left, top, width: w };
}

async function send(body: unknown): Promise<{ ok: boolean; id?: number; message?: string }> {
  try {
    const r = await fetch("/review-notes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    return (await r.json()) as { ok: boolean; id?: number; message?: string };
  } catch {
    return { ok: false, message: "The note could not be sent. Check the connection and try again." };
  }
}

export function ReviewNotes() {
  const location = useLocation();
  const [notes, setNotes] = useState<Note[]>([]);
  const [mode, setMode] = useState(false);
  const [target, setTarget] = useState<Element | null>(null);
  const [box, setBox] = useState<{ el: Element; restore: HTMLElement | null } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [openMarker, setOpenMarker] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  // Bumped when the page scrolls or changes size, so outlines and markers follow their parts.
  const [, setFrame] = useState(0);
  const modeButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/review-notes?status=all", { headers: { Accept: "application/json" } });
      if (r.ok) setNotes(((await r.json()) as { notes: Note[] }).notes);
    } catch {
      // Tried again on the next page.
    }
  }, []);

  // The notes, again on each page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new page is the reason to fetch them again
  useEffect(() => {
    load();
    setOpenMarker(null);
  }, [load, location.pathname, location.search]);

  // The page leaves a strip at its foot for the buttons, so they never cover any of its own (app/app.css).
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute("data-k-review-notes", "");
    return () => html.removeAttribute("data-k-review-notes");
  }, []);

  // Outlines and markers follow the page as it scrolls, changes size or redraws.
  useEffect(() => {
    let queued = 0;
    const redraw = () => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        setFrame((f) => f + 1);
      });
    };
    window.addEventListener("scroll", redraw, true);
    window.addEventListener("resize", redraw);
    const timer = window.setInterval(redraw, 1500);
    return () => {
      window.removeEventListener("scroll", redraw, true);
      window.removeEventListener("resize", redraw);
      window.clearInterval(timer);
      cancelAnimationFrame(queued);
    };
  }, []);

  const stopMode = useCallback(() => {
    setMode(false);
    setTarget(null);
    setBox(null);
    setSaid("Note mode is off.");
    modeButton.current?.focus();
  }, []);

  const openBox = useCallback((el: Element) => {
    const restore =
      document.activeElement instanceof HTMLElement && document.activeElement === el ? el : null;
    setTarget(el);
    setBox({ el, restore: restore as HTMLElement | null });
  }, []);

  // Note mode: the part under the pointer or in focus is outlined; a click or N opens the note box on it.
  useEffect(() => {
    if (!mode) return;
    const move = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      setTarget(el && !ours(el) ? el : null);
    };
    const focus = (e: FocusEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el && !ours(el)) setTarget(el);
    };
    const click = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el || ours(el)) return;
      // The page does nothing with this click: it chooses the part to note.
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      openBox(el);
    };
    // A press that would follow a link, open a menu or start a drag does nothing while note mode is on.
    const swallow = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el && !ours(el)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // The note box, the panel and a question each close themselves first.
        if (panelOpen || (e.target instanceof Element && ours(e.target))) return;
        e.preventDefault();
        if (box) setBox(null);
        else stopMode();
        return;
      }
      if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const el = document.activeElement;
        if (box || panelOpen || ours(el)) return;
        e.preventDefault();
        e.stopPropagation();
        openBox(
          el && el !== document.body ? el : (document.querySelector("main, #content") ?? document.body),
        );
      }
    };
    document.addEventListener("mousemove", move, true);
    document.addEventListener("focusin", focus, true);
    document.addEventListener("click", click, true);
    document.addEventListener("auxclick", swallow, true);
    document.addEventListener("submit", swallow, true);
    document.addEventListener("dragstart", swallow, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("auxclick", swallow, true);
      document.removeEventListener("submit", swallow, true);
      document.removeEventListener("dragstart", swallow, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [mode, box, panelOpen, openBox, stopMode]);

  // A marker's note closes with Escape outside note mode.
  useEffect(() => {
    if (openMarker === null || mode) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMarker(null);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [openMarker, mode]);

  const path = typeof window === "undefined" ? "" : here();
  const onPage = notes.filter((n) => n.path === path);
  const placed: { note: Note; rect: DOMRect }[] = [];
  const gone: Note[] = [];
  for (const note of onPage) {
    let el: Element | null = null;
    try {
      el = note.selector ? document.querySelector(note.selector) : null;
    } catch {
      el = null;
    }
    const rect = el && !ours(el) ? el.getBoundingClientRect() : null;
    if (rect && (rect.width > 0 || rect.height > 0)) placed.push({ note, rect });
    else gone.push(note);
  }
  const openCount = notes.filter((n) => n.status === "open").length;
  // While the box is open, the part it is about stays outlined.
  const outlined = box?.el ?? target;
  const outline = mode && outlined && !ours(outlined) ? outlined.getBoundingClientRect() : null;

  return (
    <div data-review-notes="" className="k-rn">
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {mode && (
        <section className="k-rn-banner" aria-label="Note mode">
          <p>
            <strong>Click anything to add a note. Esc to stop.</strong>
            <span className="k-rn-sub">Or Tab to a part and press N.</span>
          </p>
          <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={stopMode}>
            Stop
          </button>
        </section>
      )}
      {outline && (
        <div
          aria-hidden="true"
          className="k-rn-outline"
          style={{
            left: outline.left - 2,
            top: outline.top - 2,
            width: outline.width + 4,
            height: outline.height + 4,
          }}
        />
      )}
      {placed.map(({ note, rect }) => (
        <Marker
          key={note.id}
          note={note}
          rect={rect}
          open={openMarker === note.id}
          onToggle={() => setOpenMarker((m) => (m === note.id ? null : note.id))}
          onChanged={(message) => {
            setSaid(message);
            load();
          }}
        />
      ))}
      {box && (
        <NoteBox
          el={box.el}
          onCancel={() => {
            const back = box.restore;
            setBox(null);
            (back ?? modeButton.current)?.focus();
          }}
          onSaved={(id) => {
            const back = box.restore;
            setBox(null);
            setSaid(`Note ${id} saved.`);
            load();
            (back ?? modeButton.current)?.focus();
          }}
        />
      )}
      <div className="k-rn-dock">
        {gone.length > 0 && (
          <details className="k-rn-gone">
            <summary>
              {gone.length} note{gone.length === 1 ? "" : "s"} on this page not placed
            </summary>
            <p className="k-rn-sub">
              The part {gone.length === 1 ? "it was" : "they were"} left on is not on the page now.
            </p>
            <ol>
              {gone.map((n) => (
                <li key={n.id}>
                  <NoteCard
                    note={n}
                    onChanged={(message) => {
                      setSaid(message);
                      load();
                    }}
                  />
                </li>
              ))}
            </ol>
          </details>
        )}
        <div className="k-rn-buttons">
          <button
            ref={modeButton}
            type="button"
            aria-pressed={mode}
            className="k-btn k-btn-alt k-btn-sm k-rn-main"
            onClick={() => {
              if (mode) stopMode();
              else {
                setMode(true);
                setOpenMarker(null);
                setSaid(
                  "Note mode is on. Click anything to add a note, or Tab to a part and press N. Esc to stop.",
                );
              }
            }}
          >
            <KIcon name="note" size={16} />
            <span className="k-rn-label">Review notes</span>
          </button>
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            aria-haspopup="dialog"
            onClick={() => {
              setBox(null);
              setPanelOpen(true);
            }}
          >
            <span className="k-rn-label">Notes</span>
            <span className="k-rn-count">
              {openCount}
              <span className="sr-only"> open</span>
            </span>
          </button>
        </div>
      </div>
      <NotesPanel
        open={panelOpen}
        notes={notes}
        onClose={() => setPanelOpen(false)}
        onChanged={(message) => {
          setSaid(message);
          load();
        }}
      />
    </div>
  );
}

/** The box beside the part being noted: its heading, the note, Save and Cancel. */
function NoteBox({
  el,
  onCancel,
  onSaved,
}: {
  el: Element;
  onCancel: () => void;
  onSaved: (id: number) => void;
}) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const title = typeof document === "undefined" ? "" : document.title;
  const words = visibleText(el);
  useLayoutEffect(() => {
    area.current?.focus();
  }, []);
  const place = beside(el.getBoundingClientRect(), BOX_WIDTH, BOX_HEIGHT);
  const save = async () => {
    if (!text.trim()) {
      setProblem("Write the note first.");
      area.current?.focus();
      return;
    }
    setBusy(true);
    // Working out where the note is can never stop it being saved: anything that fails there is left out.
    let selector = "";
    try {
      selector = selectorFor(el, (s) => document.querySelectorAll(s).length);
    } catch {
      // Saved without one; the note lists under the page instead of on its part.
    }
    const r = await send({
      intent: "add",
      path: here(),
      title: clip(title, NOTE_LIMITS.title),
      selector,
      elementText: words,
      viewport: Math.round(window.innerWidth),
      scheme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
      text,
    });
    setBusy(false);
    if (r.ok && r.id) onSaved(r.id);
    else {
      setProblem(r.message ?? "The note could not be saved.");
      area.current?.focus();
    }
  };
  return (
    <div
      role="dialog"
      aria-labelledby={`${id}-h`}
      className="k-rn-box"
      style={{ left: place.left, top: place.top, width: place.width }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <h2 id={`${id}-h`} className="k-rn-h">
        Note on {title || "this page"}
      </h2>
      {words && <p className="k-rn-sub">On “{words}”</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label htmlFor={`${id}-t`} className="k-label">
          Note
        </label>
        <textarea
          ref={area}
          id={`${id}-t`}
          rows={4}
          maxLength={NOTE_LIMITS.text}
          className="k-field"
          value={text}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-p` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (problem) setProblem("");
          }}
        />
        {problem && (
          <p id={`${id}-p`} className="k-err" role="alert">
            {problem}
          </p>
        )}
        <div className="k-rn-actions">
          <button type="submit" className="k-btn k-btn-pri k-btn-sm" disabled={busy}>
            Save
          </button>
          <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

/** A numbered marker on a part with a note; pressed, it shows the note, how it stands and any reply. */
function Marker({
  note,
  rect,
  open,
  onToggle,
  onChanged,
}: {
  note: Note;
  rect: DOMRect;
  open: boolean;
  onToggle: () => void;
  onChanged: (message: string) => void;
}) {
  const id = useId();
  const size = 24;
  const vw = typeof window === "undefined" ? 0 : window.innerWidth;
  const vh = typeof window === "undefined" ? 0 : window.innerHeight;
  // Off screen, it is not drawn; it comes back as the part scrolls into view.
  if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) return null;
  const left = Math.max(GAP, Math.min(rect.right - size / 2, vw - size - GAP));
  const top = Math.max(GAP, Math.min(rect.top - size / 2, vh - size - GAP));
  const card = beside(new DOMRect(left, top, size, size), BOX_WIDTH, 200);
  return (
    <>
      <button
        type="button"
        className="k-rn-marker"
        data-status={note.status}
        aria-expanded={open}
        aria-controls={open ? `${id}-c` : undefined}
        aria-label={`Note ${note.id}, ${note.status === "done" ? "Done" : "Open"}${note.reply ? ", replied" : ""}`}
        style={{ left, top }}
        onClick={onToggle}
      >
        {note.id}
      </button>
      {open && (
        <section
          id={`${id}-c`}
          aria-label={`Note ${note.id}`}
          className="k-rn-card"
          style={{ left: card.left, top: card.top, width: card.width }}
        >
          <NoteCard note={note} onChanged={onChanged} />
        </section>
      )}
    </>
  );
}

/** A note as it is listed: its number and status, the part it is on, its words, any reply, and Edit and Delete. */
function NoteCard({
  note,
  withPage = false,
  onChanged,
  onFollow,
}: {
  note: Note;
  withPage?: boolean;
  onChanged: (message: string) => void;
  onFollow?: () => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState(false);
  const editable = note.mine && note.status === "open";
  const save = async () => {
    const r = await send({ intent: "edit", id: note.id, text });
    if (r.ok) {
      setEditing(false);
      onChanged(`Note ${note.id} changed.`);
    } else setProblem(r.message ?? "The note could not be changed.");
  };
  const remove = async () => {
    const r = await send({ intent: "delete", id: note.id });
    setAsking(false);
    if (r.ok) onChanged(`Note ${note.id} deleted.`);
    else setProblem(r.message ?? "The note could not be deleted.");
  };
  return (
    <article className="k-rn-note" aria-labelledby={`${id}-n`}>
      <p className="k-rn-top">
        <span id={`${id}-n`} className="k-rn-num">
          Note {note.id}
        </span>
        <span className="k-rn-status" data-status={note.status}>
          {note.status === "done" ? "Done" : "Open"}
        </span>
        <span className="k-rn-when">{when(note.createdAt)}</span>
      </p>
      {withPage && (
        <p className="k-rn-page">
          <Link to={note.path} onClick={onFollow}>
            {note.title || note.path}
          </Link>
          <span className="k-rn-sub"> {note.path}</span>
        </p>
      )}
      {note.elementText && <p className="k-rn-sub">On “{note.elementText}”</p>}
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label htmlFor={`${id}-e`} className="k-label">
            Note
          </label>
          <textarea
            id={`${id}-e`}
            rows={3}
            maxLength={NOTE_LIMITS.text}
            className="k-field"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="k-rn-actions">
            <button type="submit" className="k-btn k-btn-pri k-btn-sm">
              Save
            </button>
            <button
              type="button"
              className="k-btn k-btn-alt k-btn-sm"
              onClick={() => {
                setEditing(false);
                setText(note.text);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p className="k-rn-text">{note.text}</p>
      )}
      {note.reply && (
        <div className="k-rn-reply">
          <p className="k-rn-sub">Reply{note.repliedAt ? `, ${when(note.repliedAt)}` : ""}</p>
          <p className="k-rn-text">{note.reply}</p>
        </div>
      )}
      {problem && (
        <p className="k-err" role="alert">
          {problem}
        </p>
      )}
      {editable && !editing && (
        <div className="k-rn-actions">
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            aria-label={`Edit note ${note.id}`}
            onClick={() => setEditing(true)}
          >
            Edit
          </button>
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            aria-label={`Delete note ${note.id}`}
            onClick={() => setAsking(true)}
          >
            Delete
          </button>
        </div>
      )}
      <AskBox open={asking} title={`Delete note ${note.id}?`} onStay={() => setAsking(false)}>
        <p>The note and any reply go for good.</p>
        <div className="k-dlg-f">
          <button type="button" className="k-btn k-btn-alt" onClick={() => setAsking(false)}>
            Cancel
          </button>
          <button type="button" className="k-btn k-btn-bad" onClick={remove}>
            Delete note
          </button>
        </div>
      </AskBox>
    </article>
  );
}

/** Every note on every page, newest first, Open, Done or All. */
function NotesPanel({
  open,
  notes,
  onClose,
  onChanged,
}: {
  open: boolean;
  notes: Note[];
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState<Filter>("open");
  useLayoutEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  const shown = notes.filter((n) => filter === "all" || n.status === filter);
  return (
    <dialog ref={dialog} aria-labelledby={`${id}-h`} className="k-rn-panel" onClose={onClose}>
      <div className="k-rn-panel-top">
        <h2 id={`${id}-h`} className="k-rn-h">
          Review notes
        </h2>
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          aria-label="Close"
          title="Close"
          onClick={() => dialog.current?.close()}
        >
          <KIcon name="x" size={16} />
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons that choose which notes show, not a form's set of fields */}
      <div className="k-seg" role="group" aria-label="Show">
        {(["open", "done", "all"] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === "open" ? "Open" : f === "done" ? "Done" : "All"}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="k-rn-sub">
          {filter === "all" ? "No notes yet." : `No ${filter === "open" ? "open" : "done"} notes.`}
        </p>
      ) : (
        <ol className="k-rn-list">
          {shown.map((n) => (
            <li key={`${n.id}-${n.updatedAt}`}>
              <NoteCard note={n} withPage onChanged={onChanged} onFollow={() => dialog.current?.close()} />
            </li>
          ))}
        </ol>
      )}
    </dialog>
  );
}
