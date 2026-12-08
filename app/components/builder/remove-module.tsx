import { useState } from "react";
import { AskBox, PopupActions } from "~/components/popup";
import { kindLabel, moduleName } from "~/config/course-model";
import { useBuilder } from "./context";

/**
 * Remove this module, from a module's menu or its settings (docs/features/course-builder.md, "Modules and the
 * drag-in bar"): a module with anything in it is asked about first, in the product's own pop-up, naming what goes
 * with it; an empty one goes at once. Either way the page says it was removed, and Undo brings it back.
 */
export function useRemoveModule(after?: () => void) {
  const b = useBuilder();
  const [asking, setAsking] = useState<string | null>(null);
  const removeNow = (id: string) => {
    const at = b.doc.modules.findIndex((m) => m.id === id);
    const was = b.doc.modules[at];
    if (!was) return;
    b.update((d) => ({ ...d, modules: d.modules.filter((x) => x.id !== id) }));
    b.setNotice(`${moduleName(at + 1, was.title)} removed. Undo brings it back.`);
    after?.();
    // The button pressed has gone with the module: focus goes to the modules' heading, not to the top of the page.
    window.setTimeout(() => document.getElementById("modules-h")?.focus(), 0);
  };
  const ask = (id: string) => {
    const m = b.doc.modules.find((x) => x.id === id);
    if (!m) return;
    if (m.items.length === 0) removeNow(id);
    else setAsking(id);
  };
  const at = asking ? b.doc.modules.findIndex((m) => m.id === asking) : -1;
  const m = at > -1 ? b.doc.modules[at] : undefined;
  const items = m?.items ?? [];
  const named = items
    .slice(0, 5)
    .map((it) => `${it.title.trim() || kindLabel(it.kind)} (${kindLabel(it.kind).toLowerCase()})`);
  const list =
    items.length > 5
      ? `${named.join(", ")} and ${items.length - 5} more`
      : named.length > 1
        ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`
        : (named[0] ?? "");
  const tests = items.some((it) => it.kind === "check" || it.kind === "exam");
  const box = (
    <AskBox
      open={m !== undefined}
      title={m ? `Remove ${moduleName(at + 1, m.title)}?` : ""}
      intro={
        m ? (
          <p data-remove-says="">
            {`It holds ${items.length === 1 ? "one item" : `${items.length} items`}: ${list}. ${
              items.length === 1 ? "It goes" : "They go"
            } with it${tests ? "; the questions stay in their question bank" : ""}. Undo brings it all back.`}
          </p>
        ) : null
      }
      onStay={() => {
        // Kept: focus goes back to the module, by its name on its card, since the menu it was asked from has closed.
        const id = asking;
        setAsking(null);
        window.setTimeout(
          () => document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(`${id}:module`)}"]`)?.focus(),
          0,
        );
      }}
    >
      <PopupActions>
        <button
          type="button"
          className="k-btn k-btn-bad"
          data-remove-module=""
          onClick={() => {
            const id = asking;
            setAsking(null);
            if (id) removeNow(id);
          }}
        >
          Remove the module
        </button>
      </PopupActions>
    </AskBox>
  );
  return { ask, box };
}
