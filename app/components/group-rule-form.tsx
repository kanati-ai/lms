import { useState } from "react";
import { Form } from "react-router";
import { input, secondaryButton } from "~/components/forms";
import { HelpHint } from "~/components/help-hint";
import { CardHead } from "~/components/kanati";
import { CONDITION_OP_LABELS, type FieldDef, opsFor } from "~/config/profile-fields";
import type { GroupRule, RuleCondition, RulePlan } from "~/server/group-rules.server";

/**
 * "How people join" on a group's page (docs/features/admin-completion.md, section 2): by hand only, or by a
 * rule on profile fields and the email address. "Check" shows what the rule would do before it is saved.
 */
export function GroupRuleForm({
  rule,
  fields,
  plan,
  checked,
  busy,
}: {
  rule: GroupRule | null;
  fields: FieldDef[];
  plan: RulePlan | null;
  checked: GroupRule | null;
  busy: boolean;
}) {
  const start = checked ?? rule;
  const [mode, setMode] = useState<"hand" | "rule">(start ? "rule" : "hand");
  const [conditions, setConditions] = useState<RuleCondition[]>(
    start?.conditions ?? [{ kind: "email", value: "" }],
  );
  const [onStop, setOnStop] = useState<"remove" | "keep">(start?.onStop ?? "remove");
  const value = mode === "rule" ? JSON.stringify({ conditions, onStop }) : "null";
  const set = (i: number, c: RuleCondition) => setConditions((list) => list.map((x, j) => (j === i ? c : x)));
  const first = fields[0];
  const plural = (n: number) => (n === 1 ? "1 person" : `${n} people`);

  return (
    <section aria-labelledby="join-heading" className="k-card">
      <CardHead id="join-heading" title="How people join" hint={<HelpHint id="group.join" />} />
      <Form method="post">
        <div className="k-cb space-y-4">
          <input type="hidden" name="rule" value={value} />
          <fieldset className="space-y-2">
            <legend className="sr-only">How people join</legend>
            {(
              [
                ["hand", "Manually only", "Administrators, imports and the group lead add people."],
                [
                  "rule",
                  "By rule, and manually",
                  "Everyone who matches the rule is in the group; others can still be added manually.",
                ],
              ] as const
            ).map(([key, label, about]) => (
              <label
                key={key}
                className="flex cursor-pointer gap-3 rounded-2xl p-3 shadow-[inset_0_0_0_1px_var(--sep)] transition-colors has-checked:bg-(--accs) has-checked:[--tx2:var(--tx2g)] has-checked:shadow-[inset_0_0_0_1.5px_var(--acc)]"
              >
                <input
                  type="radio"
                  name="mode"
                  checked={mode === key}
                  onChange={() => setMode(key)}
                  className="mt-0.5 h-5 w-5 flex-none accent-(--accf)"
                />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="k-cs block">{about}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {mode === "rule" && (
            <>
              <fieldset className="space-y-2">
                <legend className="k-label">Add people whose</legend>
                {conditions.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no identity of their own
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    {i > 0 && <span className="w-8 text-sm text-(--tx2)">and</span>}
                    <select
                      aria-label={`Condition ${i + 1}: what to check`}
                      value={c.kind === "email" ? "email" : c.field}
                      onChange={(e) =>
                        set(
                          i,
                          e.target.value === "email"
                            ? { kind: "email", value: "" }
                            : { kind: "field", field: e.target.value, op: "equals", value: "" },
                        )
                      }
                      className="k-select w-auto min-w-40"
                    >
                      <option value="email">Email address</option>
                      {fields.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    {c.kind === "email" ? (
                      <span className="text-sm">ends with</span>
                    ) : (
                      <select
                        aria-label={`Condition ${i + 1}: how`}
                        value={c.op}
                        onChange={(e) => set(i, { ...c, op: e.target.value as typeof c.op })}
                        className="k-select w-auto min-w-32"
                      >
                        {opsFor(fields.find((f) => f.key === c.field)?.type ?? "text").map((op) => (
                          <option key={op} value={op}>
                            {CONDITION_OP_LABELS[op]}
                          </option>
                        ))}
                      </select>
                    )}
                    {(c.kind === "email" || !["filled", "empty"].includes(c.op)) && (
                      <input
                        aria-label={`Condition ${i + 1}: value`}
                        value={c.value}
                        placeholder={c.kind === "email" ? "@example.org" : "Value"}
                        onChange={(e) => set(i, { ...c, value: e.target.value })}
                        className={`${input} w-auto min-w-48 flex-1`}
                      />
                    )}
                    {conditions.length > 1 && (
                      <button
                        type="button"
                        className={`${secondaryButton} k-btn-sm`}
                        onClick={() => setConditions((list) => list.filter((_, j) => j !== i))}
                      >
                        Remove<span className="sr-only"> condition {i + 1}</span>
                      </button>
                    )}
                  </div>
                ))}
                {conditions.length < 10 && (
                  <button
                    type="button"
                    className="k-pill"
                    onClick={() =>
                      setConditions((list) => [
                        ...list,
                        first
                          ? { kind: "field", field: first.key, op: "equals", value: "" }
                          : { kind: "email", value: "" },
                      ])
                    }
                  >
                    + Add a condition
                  </button>
                )}
              </fieldset>
              <div className="grid max-w-md gap-1">
                <span className="flex items-center gap-1">
                  <label htmlFor="rule-on-stop" className="k-label">
                    When someone stops matching
                  </label>
                  <HelpHint id="group.stop-matching" />
                </span>
                <select
                  id="rule-on-stop"
                  value={onStop}
                  onChange={(e) => setOnStop(e.target.value as "remove" | "keep")}
                  aria-describedby="rule-on-stop-hint"
                  className="k-select"
                >
                  <option value="remove">Take them out of the group</option>
                  <option value="keep">Keep them in the group</option>
                </select>
                <span id="rule-on-stop-hint" className="k-hint">
                  Only people the rule added are ever taken out.
                </span>
              </div>
            </>
          )}
          {plan && (
            <div role="status" className="k-note space-y-2">
              <p>
                <span className="font-semibold">Check before saving:</span> {plural(plan.matching.length)}{" "}
                match now. {plan.already} {plan.already === 1 ? "is" : "are"} already in the group,{" "}
                {plan.add.length} will be added and {plan.remove.length} taken out.
                {plan.elsewhere.length > 0 &&
                  ` ${plural(plan.elsewhere.length)} in another group will not be moved, as people can be in one group only.`}
              </p>
              {(plan.add.length > 0 || plan.remove.length > 0) && (
                <details>
                  <summary className="k-lnk cursor-pointer">See the list</summary>
                  <ul className="mt-2 list-disc pl-5">
                    {plan.add.map((p) => (
                      <li key={`a-${p.id}`}>Added: {p.name}</li>
                    ))}
                    {plan.remove.map((p) => (
                      <li key={`r-${p.id}`}>Taken out: {p.name}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
        <div className="k-cf">
          {mode === "rule" && (
            <button
              type="submit"
              name="intent"
              value="rule-check"
              className={secondaryButton}
              disabled={busy}
            >
              Check
            </button>
          )}
          <button type="submit" name="intent" value="rule-save" className={secondaryButton} disabled={busy}>
            {mode === "rule" ? "Save rule" : "Save"}
          </button>
        </div>
      </Form>
    </section>
  );
}
