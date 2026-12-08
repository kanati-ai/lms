import { useMemo } from "react";
import { courseAdvice } from "~/config/course-coach";
import { STAGES, topStageOf } from "~/config/course-stages";
import { findItem, useBuilder } from "./context";
import { stageOfItem } from "./describe";
import { Inspector } from "./frame";
import { GuidedSteps } from "./guided";
import { BIcon } from "./icons";
import type { BankChoice } from "./test-panels";

/**
 * The coach (docs/features/course-builder.md, "The coach"), one of the three ways of working in the right panel. It
 * keeps to the stage on screen: what on this stage holds the course back from review, each with Fix, then on Content
 * the page step by step, then advice worked out from the course that never holds it back.
 */

export function CoachPanel() {
  const b = useBuilder();
  const all = b.checks.filter((c) => !c.ok);
  // On the Design screen, everything its parts hold: the course home, the modules and the items in them.
  const design = b.stage === "outline";
  const open = all.filter((c) => (design ? topStageOf(c.fix.stage) === "design" : c.fix.stage === b.stage));
  const elsewhere = all.length - open.length;
  const advice = useMemo(
    () =>
      courseAdvice(b.doc, b.checks, b.data.banks as BankChoice[], b.stage === "content" ? b.itemId : null),
    [b.doc, b.checks, b.data.banks, b.stage, b.itemId],
  );
  const stageName = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key;
  const here = design ? "Design" : stageName(b.stage);
  // On Content, the page open: the one named, or the first page there is.
  const items = b.doc.modules.flatMap((m) => m.items);
  const item =
    b.stage === "content"
      ? (findItem(b.doc, b.itemId)?.item ?? items.find((it) => stageOfItem(it) === "content") ?? null)
      : null;
  return (
    <Inspector
      title={open.length ? `${open.length} to fix on ${here}` : `Nothing to fix on ${here}`}
      sub="The coach"
    >
      <div className="b-pb" data-coach="">
        <p className="b-note">Fix these before sending the course for review.</p>
        <ul className="b-cards">
          {open.map((c) => (
            <li key={`${c.text}-${c.fix.item ?? c.fix.part ?? ""}`} className="b-card" data-coach-fix="">
              <b>{c.text}</b>
              <p>{c.level === "problem" ? "This needs correcting." : "This needs adding."}</p>
              <div className="b-cacts">
                <button
                  type="button"
                  className="k-btn k-btn-alt k-btn-sm"
                  aria-label={`Fix: ${c.text}`}
                  onClick={() =>
                    b.go({
                      stage: c.fix.stage,
                      item: c.fix.item ?? null,
                      part: c.fix.part ?? null,
                      block: c.fix.block ?? null,
                    })
                  }
                >
                  Fix
                </button>
              </div>
            </li>
          ))}
        </ul>
        {open.length === 0 && (
          <div className="b-rule">
            <BIcon name="done" size={16} />
            <span>
              {all.length === 0 ? "This course is ready for review." : `Nothing to fix on ${here}.`}
            </span>
          </div>
        )}
        {elsewhere > 0 && (
          <p className="b-hint b-gap" data-coach-elsewhere="">
            {elsewhere} more on other stages. The Review stage lists all of them.
          </p>
        )}
      </div>
      {item?.kind === "page" && (
        <div className="b-pb">
          <GuidedSteps
            page={item}
            onLibrary={() => b.setLeftTab("library")}
            onSelect={(blockId) => b.go({ block: blockId })}
          />
        </div>
      )}
      <div className="b-pb">
        <h3 className="b-pt">Worth a look</h3>
        <p className="b-note">Optional advice. These items do not block review.</p>
        <ul className="b-cards">
          {advice.map((a) => {
            const it = a.itemId ? items.find((x) => x.id === a.itemId) : null;
            return (
              <li key={a.id} className={`b-card adv${a.good ? " good" : ""}`} data-advice={a.id}>
                <b>{a.title}</b>
                <p>{a.text}</p>
                {it && !a.good && (it.id !== b.itemId || b.stage !== "content") && (
                  <div className="b-cacts">
                    <button
                      type="button"
                      className="k-btn k-btn-alt k-btn-sm"
                      aria-label={`Open it: ${it.title}`}
                      onClick={() =>
                        b.go({
                          stage: it.kind === "check" || it.kind === "exam" ? "test" : "content",
                          item: it.id,
                        })
                      }
                    >
                      Open it
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {advice.length === 0 && <p className="b-note">No suggestions.</p>}
      </div>
    </Inspector>
  );
}
