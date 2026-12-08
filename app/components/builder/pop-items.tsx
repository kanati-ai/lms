import { kindLabel, moduleHeading } from "~/config/course-model";
import { findItem, useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { BIcon } from "./icons";
import { usePopGo } from "./pop-context";

/**
 * The module's items beside an item open in its pop-up (decision 0078): a compact list down its left side, the open
 * one marked, so the designer moves between the items of a module without closing the pop-up. Previous item and
 * Next item at its foot still go through the whole course in order.
 */
export function PopItems() {
  const b = useBuilder();
  const popGo = usePopGo();
  const at = findItem(b.doc, b.itemId);
  if (!at) return null;
  const module = b.doc.modules[at.m];
  if (!module) return null;
  const heading = moduleHeading(at.m + 1, module.title);
  return (
    <nav className="b-iprail" aria-label={`Items in ${heading}`} data-pop-items="">
      <p className="b-iprh">{heading}</p>
      <ol>
        {module.items.map((it) => {
          const here = it.id === at.item.id;
          return (
            <li key={it.id}>
              <button
                type="button"
                className={`b-ipi${here ? " on" : ""}`}
                aria-current={here ? "page" : undefined}
                // Named in one piece: a hidden part after the title was read with a stray space ("New exam , exam").
                aria-label={`${it.title || kindLabel(it.kind)}, ${kindLabel(it.kind).toLowerCase()}`}
                data-pop-item={it.id}
                onClick={() => {
                  if (here) return;
                  // Through the pop-up, which asks first if a question being written would be lost.
                  if (popGo) popGo(it.id);
                  else b.go({ stage: stageOfItem(it), item: it.id });
                }}
              >
                <BIcon name={it.kind} size={16} />
                <span className="b-ipit">{it.title || kindLabel(it.kind)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
