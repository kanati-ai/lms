import { useId } from "react";
import { CardHead } from "~/components/kanati";
import { Popup, usePopupClose } from "~/components/popup";
import type { Category } from "~/server/package-checks/findings";
import { RULES } from "~/server/package-checks/rules";

/**
 * The rules every uploaded package is checked against (docs/features/package-checks.md), by category: as cards on
 * the Package check rules page, and in the pop-up a course's Package checks opens from its top bar and a phone's
 * own heading.
 */

const ORDER: Category[] = ["Accessibility", "Safety", "SCORM"];
const INTRO: Record<Category, string> = {
  Accessibility: "So everyone can take the course, to WCAG 2.2 AA. The same on every site.",
  Safety: "So courses are quick, private and keep working. The same on every site.",
  SCORM: "So the course runs and its results are recorded. The same on every site.",
};

/** The rules as cards on their page, each with its own address (`#rule-id`) that findings link to. */
export function PackageRulesCards() {
  return ORDER.map((cat) => (
    <section key={cat} aria-labelledby={`cat-${cat}`} className="k-card">
      <CardHead id={`cat-${cat}`} title={cat} sub={INTRO[cat]} />
      <div className="pb-2">
        {RULES.filter((r) => r.category === cat).map((r) => (
          <section
            key={r.id}
            id={r.id}
            aria-labelledby={`rule-${r.id}`}
            className="mx-(--dp-in) space-y-1 max-[699px]:scroll-mt-24 border-t border-(--hair2) py-3 first:border-(--hair) target:rounded-xl target:bg-(--accs) target:px-3"
          >
            <h3 id={`rule-${r.id}`} className="font-semibold">
              {r.name}
            </h3>
            <RuleWords id={r.id} />
          </section>
        ))}
      </div>
    </section>
  ));
}

function RuleWords({ id }: { id: string }) {
  const r = RULES.find((x) => x.id === id);
  if (!r) return null;
  return (
    <>
      <p>{r.what}</p>
      <p>
        <strong className="font-semibold">Why we check this:</strong> {r.why}
      </p>
      <p>
        <strong className="font-semibold">How to meet it:</strong> {r.how}
      </p>
    </>
  );
}

function CloseButton() {
  const close = usePopupClose();
  return (
    <button type="button" className="k-btn k-btn-pri" onClick={close}>
      Close
    </button>
  );
}

/** Package check rules: a button that opens the rules in the shared pop-up, over the page it is on. */
export function PackageRulesPopup() {
  // The button is drawn in the top bar and in a phone's own heading, so each copy's headings have names of their own.
  const at = useId();
  return (
    <Popup
      label="Package check rules"
      openerClassName="k-btn k-btn-alt"
      openerAttrs={{ "data-rules-opener": "" }}
      title="The rules every package is checked against"
      intro="Every SCORM, cmi5 or xAPI package uploaded to a course is checked against these rules, whatever tool made it."
    >
      <div data-rules-popup="">
        {ORDER.map((cat) => (
          <section key={cat} aria-labelledby={`${at}-${cat}`} className="mt-4 first:mt-0">
            <h3 id={`${at}-${cat}`} className="font-semibold">
              {cat}
            </h3>
            <p className="k-cs">{INTRO[cat]}</p>
            {RULES.filter((r) => r.category === cat).map((r) => (
              <section
                key={r.id}
                aria-labelledby={`${at}-${r.id}`}
                className="mt-2 space-y-1 border-t border-(--hair2) pt-2"
              >
                <h4 id={`${at}-${r.id}`} className="font-semibold">
                  {r.name}
                </h4>
                <RuleWords id={r.id} />
              </section>
            ))}
          </section>
        ))}
      </div>
      <div className="k-dlg-f">
        <CloseButton />
      </div>
    </Popup>
  );
}
