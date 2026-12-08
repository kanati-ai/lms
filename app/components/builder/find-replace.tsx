import { useEffect, useMemo, useRef, useState } from "react";
import { findInCourse, replaceInCourse } from "~/config/find-replace";
import { findItem, useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { BIcon } from "./icons";

/**
 * Find and replace (docs/features/course-builder.md, "Find and replace"): words found anywhere a learner reads them,
 * each place listed with the way to it, and replaced everywhere or on the page that is open in one change that Undo
 * takes back. A modal dialog: focus stays in it, Escape closes it and focus goes back to where it was.
 */
export function FindReplace({ onClose }: { onClose: () => void }) {
  const b = useBuilder();
  const ref = useRef<HTMLDialogElement>(null);
  const [find, setFind] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWords, setWholeWords] = useState(false);
  const [said, setSaid] = useState("");
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const opts = { matchCase, wholeWords };
  const found = useMemo(
    () => findInCourse(b.doc, find, { matchCase, wholeWords }),
    [b.doc, find, matchCase, wholeWords],
  );
  const total = found.reduce((n, f) => n + f.count, 0);
  const openPage = b.stage === "content" && b.itemId ? findItem(b.doc, b.itemId)?.item : null;
  const onPage = openPage
    ? found.filter((f) => f.itemId === openPage.id).reduce((n, f) => n + f.count, 0)
    : 0;
  const replace = (only: string | null) => {
    let n = 0;
    b.update((d) => {
      const r = replaceInCourse(d, find, replacement, { ...opts, onlyItem: only });
      n = r.count;
      return r.doc;
    });
    setSaid(`${n} replaced${only ? " on this page" : ""}. Undo takes ${n === 1 ? "it" : "them"} back.`);
    b.setNotice(`${n} replaced.`);
  };
  return (
    <dialog
      ref={ref}
      className="b-sheet b-find"
      aria-labelledby="find-h"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
      onKeyDown={() => undefined}
    >
      <div className="b-sheeth">
        <h2 id="find-h">Find and replace</h2>
        <button type="button" className="b-rnd" aria-label="Close" onClick={() => ref.current?.close()}>
          <BIcon name="x" size={16} />
        </button>
      </div>
      <div className="b-findf">
        <label className="b-l" htmlFor="find-what">
          Find
        </label>
        <input
          id="find-what"
          className="k-field"
          value={find}
          maxLength={200}
          onChange={(e) => setFind(e.target.value)}
        />
        <label className="b-l" htmlFor="find-with">
          Replace with
        </label>
        <input
          id="find-with"
          className="k-field"
          value={replacement}
          maxLength={200}
          disabled={!b.editable}
          onChange={(e) => setReplacement(e.target.value)}
        />
        <div className="b-findo">
          <label className="b-checkrow">
            <input
              type="checkbox"
              className="k-check"
              checked={matchCase}
              onChange={(e) => setMatchCase(e.target.checked)}
            />
            <span>Match capitals</span>
          </label>
          <label className="b-checkrow">
            <input
              type="checkbox"
              className="k-check"
              checked={wholeWords}
              onChange={(e) => setWholeWords(e.target.checked)}
            />
            <span>Whole words only</span>
          </label>
        </div>
      </div>
      <p className="b-note" role="status" data-find-count="">
        {find
          ? total
            ? `Found ${total} ${total === 1 ? "time" : "times"}, in ${found.length} ${found.length === 1 ? "place" : "places"}.`
            : "Not found."
          : "Enter text to find."}
      </p>
      {found.length > 0 && (
        <ul className="b-findl" aria-label="Where it is">
          {found.map((f, i) => {
            const it = f.itemId ? findItem(b.doc, f.itemId)?.item : null;
            return (
              // Two places on one page can share their words ("table", "step"), so a place is told apart by where
              // it comes in the list: rows that shared a key were kept from one search to the next (FA4).
              // biome-ignore lint/suspicious/noArrayIndexKey: a place has no identity but its place in the list.
              <li key={`${i}-${f.partId}-${f.itemId}-${f.where}`}>
                <div className="min-w-0">
                  <b>{f.where}</b>
                  <small>{f.snippet}</small>
                </div>
                {f.count > 1 && <span className="b-cnt">{f.count}</span>}
                <button
                  type="button"
                  className="k-btn k-btn-alt k-btn-sm"
                  aria-label={`Go to it: ${f.where}`}
                  onClick={() => {
                    if (it) b.go({ stage: stageOfItem(it), item: it.id });
                    else b.go({ stage: "outline", part: f.partId });
                    ref.current?.close();
                  }}
                >
                  Go to it
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {said && <p className="b-note b-findsaid">{said}</p>}
      {b.editable && (
        <div className="b-sheetf">
          <span />
          {openPage && (
            <button
              type="button"
              className="k-btn k-btn-alt"
              disabled={!find || onPage === 0}
              onClick={() => replace(openPage.id)}
            >
              Replace on this page
            </button>
          )}
          <button
            type="button"
            className="k-btn k-btn-pri"
            disabled={!find || total === 0}
            onClick={() => replace(null)}
          >
            Replace all
          </button>
        </div>
      )}
    </dialog>
  );
}
