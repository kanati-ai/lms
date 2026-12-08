import { type GuidedStep, layoutBlocks, pageSteps } from "~/config/course-coach";
import { type Item, isMediaBlock, newId, newItem } from "~/config/course-model";
import { itemProgress } from "~/config/course-stages";
import { findItem, useBuilder } from "./context";
import { BIcon } from "./icons";
import { LayoutButtons } from "./page-tools";

/**
 * The page step by step (docs/features/course-builder.md, "The coach"): on Content the coach shows the page open as
 * steps, each ticked off as it is done and the next one with the way to do it, then layouts to start a new page from
 * and the way to the next page still to write.
 */

type Page = Extract<Item, { kind: "page" }>;

export function GuidedSteps({
  page,
  onLibrary,
  onSelect,
}: {
  page: Page | null;
  onLibrary: () => void;
  onSelect: (blockId: string) => void;
}) {
  const b = useBuilder();
  const all = b.doc.modules.flatMap((m) => m.items);
  const pages = all.filter((it) => it.kind === "page");
  // A page is still to write while anything on the readiness list is open for it or any of its steps is to do, so
  // the count agrees with the steps shown.
  const toWrite = pages.filter(
    (it) =>
      itemProgress(it, b.checks) !== "done" || (it.kind === "page" && pageSteps(it).some((s) => !s.done)),
  );
  const here = page ? pages.findIndex((p) => p.id === page.id) : -1;
  const nextToWrite = toWrite.find((p) => pages.indexOf(p) > here) ?? toWrite.find((p) => p.id !== page?.id);
  const steps = page ? pageSteps(page) : [];
  const now = steps.find((s) => !s.done);
  const focus = (selector: string) =>
    window.setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(), 40);
  const addBlock = (type: "text" | "question") => {
    if (!page) return;
    const id = newId();
    b.update((d) => {
      const at = findItem(d, page.id);
      if (at?.item.kind !== "page") return d;
      at.item.blocks.push(
        type === "text"
          ? { id, type, text: "" }
          : {
              id,
              type,
              text: "",
              options: [
                { id: newId(), text: "", correct: true, feedback: "" },
                { id: newId(), text: "", correct: false, feedback: "" },
              ],
            },
      );
      return d;
    });
    onSelect(id);
  };
  const act = (s: GuidedStep) => {
    if (!page) return;
    if (s.key === "title") focus("#i-title");
    if (s.key === "lead") focus("#i-lead");
    if (s.key === "explain") {
      const first = page.blocks.find((x) => x.type === "text");
      if (first) {
        onSelect(first.id);
        focus(`[data-block="${first.id}"] [role="textbox"]`);
      } else addBlock("text");
    }
    if (s.key === "show") onLibrary();
    if (s.key === "describe") {
      const need = page.blocks.find(
        (x) =>
          isMediaBlock(x) &&
          (x.type === "image"
            ? x.imageKey && !x.alt.trim()
            : x.type === "video"
              ? x.fileKey && (!x.captionsKey || !x.transcript.trim())
              : false),
      );
      if (need) {
        onSelect(need.id);
        focus(`[data-block="${need.id}"] :is(#alt-${need.id}, #vtt-${need.id})`);
      }
    }
    if (s.key === "check") addBlock("question");
  };
  const ACT: Record<GuidedStep["key"], string> = {
    title: "Write it now",
    lead: "Write it now",
    explain: "Write it now",
    show: "Choose from the library",
    describe: "Write it now",
    check: "Add a quick question",
  };
  const newPage = (key: Parameters<typeof layoutBlocks>[0], label: string) => {
    const fresh = { ...(newItem("page", "New page") as Page), blocks: layoutBlocks(key) };
    b.update((d) => {
      const at = page ? findItem(d, page.id) : null;
      const part = at ? d.modules[at.m] : d.modules[d.modules.length - 1];
      if (!part) return d;
      part.items.splice(at ? at.i + 1 : part.items.length, 0, fresh);
      return d;
    });
    b.go({ stage: "content", item: fresh.id });
    b.setNotice(`A new page from “${label}” is open, after this one.`);
  };
  return (
    <div className="b-guided" data-guided-steps="">
      <h2 className="b-rh">This page, step by step</h2>
      {page ? (
        <ol className="b-gsteps">
          {steps.map((s) => (
            <li
              key={s.key}
              className={`b-gstep${s.done ? " ok" : s === now ? " now" : ""}`}
              data-step={s.key}
            >
              <span className="b-gtk" aria-hidden="true">
                {s.done && <BIcon name="tick" size={16} />}
              </span>
              <div className="min-w-0">
                {s.title}
                <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
                {s.hint && !s.done && <small>{s.hint}</small>}
                {s === now && b.editable && (
                  <button type="button" className="k-btn k-btn-alt k-btn-sm" onClick={() => act(s)}>
                    {ACT[s.key]}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="b-lnote">Open a page to follow the step-by-step guide.</p>
      )}
      {b.editable && (
        <>
          <h3 className="b-lcap">Start a new page from a layout</h3>
          <LayoutButtons onPick={newPage} />
        </>
      )}
      <button type="button" className="b-ri b-libback" onClick={onLibrary}>
        <BIcon name="folder" size={16} />
        <span className="b-t">Open the library: sources and media</span>
      </button>
      <div className="b-gfoot">
        <span>
          {here > -1 ? `Page ${here + 1} of ${pages.length}` : `${pages.length} pages`} · {toWrite.length}{" "}
          {toWrite.length === 1 ? "page" : "pages"} still to write
        </span>
        {nextToWrite && (
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            onClick={() => b.go({ stage: "content", item: nextToWrite.id })}
          >
            Next page to write
            <BIcon name="right" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
