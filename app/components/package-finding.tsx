import type { Finding } from "~/server/package-checks/findings";
import { RULES_PATH, ruleById } from "~/server/package-checks/rules";

/** One finding on an uploaded package, a row in a detail page's list (docs/features/next-gen-look.md): what is wrong, where, why we check it, how to fix it, and the guide to its rule. */
export function FindingCard({ f }: { f: Finding }) {
  const rule = f.rule ? ruleById(f.rule) : undefined;
  return (
    <li className="k-dp-row-full">
      <div className="py-2">
        <p className="font-semibold">
          <span className="k-tag k-tag-bad mr-2 align-middle">{f.category}</span>
          {f.title}
        </p>
        <p className="mt-0.5 text-xs text-(--ink2)">{f.where}</p>
        <p className="mt-1">{f.why}</p>
        <p className="mt-1">
          <strong className="font-semibold">How to fix it:</strong> {f.fix}
        </p>
        {rule && (
          <p className="mt-1">
            <a href={`${RULES_PATH}#${rule.id}`} className="font-semibold text-(--acct) underline">
              About this rule: {rule.name}
            </a>
          </p>
        )}
      </div>
    </li>
  );
}
