import { useEffect, useState } from "react";
import { input, secondaryButton } from "~/components/forms";
import {
  CONDITION_OP_LABELS,
  type Condition,
  type ConditionOp,
  type FieldDef,
  opsFor,
  RULE_MESSAGE,
} from "~/config/profile-fields";

type Rule = { conditions: Condition[]; message: string };

/**
 * The rule for "People who meet a rule" (docs/features/profile-fields.md): conditions on profile fields and groups,
 * all of which must hold, the message for people who do not meet it, and how many people meet it today.
 */
export function RuleEditor({
  courseId,
  rule,
  fields,
  groups,
  editable,
  onChange,
}: {
  courseId: string;
  rule: Rule;
  fields: FieldDef[];
  groups: { id: string; name: string }[];
  editable: boolean;
  onChange: (rule: Rule) => void;
}) {
  const [count, setCount] = useState<{ meets: number; enrolled: number } | null>(null);
  const conditions = rule.conditions;
  const signature = JSON.stringify(conditions);
  useEffect(() => {
    const parsed = JSON.parse(signature) as Condition[];
    if (parsed.length === 0) {
      setCount(null);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/admin/courses/${courseId}/rule-count`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: signature,
        });
        if (res.ok) setCount((await res.json()) as { meets: number; enrolled: number });
      } catch {
        setCount(null);
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [signature, courseId]);

  const set = (i: number, c: Condition) =>
    onChange({ ...rule, conditions: conditions.map((x, j) => (j === i ? c : x)) });
  const first = fields[0];
  const blank = (): Condition =>
    first
      ? { kind: "field", field: first.key, op: "filled", value: "" }
      : { kind: "group", groupId: groups[0]?.id ?? "" };

  return (
    <fieldset className="space-y-3 rounded-xl border border-[#E6E9EF] p-3 dark:border-gray-800">
      <legend className="px-1 text-sm font-semibold">The rule: people must meet every condition</legend>
      {conditions.length === 0 && (
        <p className="text-sm text-[#5B6574] dark:text-gray-400">No conditions yet. Add one below.</p>
      )}
      {conditions.map((c, i) => {
        const field = c.kind === "field" ? fields.find((f) => f.key === c.field) : undefined;
        const n = i + 1;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no identity of their own.
          <div key={i} className="space-y-2 rounded-lg bg-[#F4F6F9] p-2 dark:bg-gray-800">
            <div className="flex flex-wrap items-end gap-2">
              {i > 0 && <span className="pb-3 text-sm text-[#5B6574] dark:text-gray-400">and</span>}
              <label className="flex flex-col gap-1 text-xs">
                Condition {n}
                <select
                  className={`${input} w-48`}
                  disabled={!editable}
                  value={c.kind === "group" ? "group" : c.field}
                  onChange={(e) =>
                    set(
                      i,
                      e.target.value === "group"
                        ? { kind: "group", groupId: groups[0]?.id ?? "" }
                        : { kind: "field", field: e.target.value, op: "filled", value: "" },
                    )
                  }
                >
                  {fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                  <option value="group">Group</option>
                </select>
              </label>
              {c.kind === "group" ? (
                <label className="flex flex-col gap-1 text-xs">
                  is in
                  <select
                    className={`${input} w-48`}
                    disabled={!editable}
                    value={c.groupId}
                    onChange={(e) => set(i, { kind: "group", groupId: e.target.value })}
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label className="flex flex-col gap-1 text-xs">
                    Test
                    <select
                      className={`${input} w-36`}
                      disabled={!editable}
                      value={c.op}
                      onChange={(e) =>
                        set(i, {
                          ...c,
                          op: e.target.value as ConditionOp,
                          value:
                            e.target.value === "before" || e.target.value === "after" ? "today" : c.value,
                        })
                      }
                    >
                      {(field ? opsFor(field.type) : (["filled", "empty"] as ConditionOp[])).map((op) => (
                        <option key={op} value={op}>
                          {CONDITION_OP_LABELS[op]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {c.op !== "filled" && c.op !== "empty" && field && (
                    <ValueInput
                      condition={c}
                      field={field}
                      editable={editable}
                      onChange={(value) => set(i, { ...c, value })}
                    />
                  )}
                </>
              )}
              {editable && (
                <button
                  type="button"
                  className="min-h-11 px-2 text-sm text-red-700 underline dark:text-red-400"
                  onClick={() => onChange({ ...rule, conditions: conditions.filter((_, j) => j !== i) })}
                >
                  Remove<span className="sr-only"> condition {n}</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
      {editable && (fields.length > 0 || groups.length > 0) && (
        <button
          type="button"
          className={`${secondaryButton} h-10 px-3 text-sm`}
          onClick={() => onChange({ ...rule, conditions: [...conditions, blank()] })}
        >
          Add a condition
        </button>
      )}
      {fields.length === 0 && (
        <p className="text-xs text-[#5B6574] dark:text-gray-400">
          Add profile fields (People, then Profile fields) to use them in rules.
        </p>
      )}
      <p
        role="status"
        className="rounded-lg bg-[#E6F1FB] p-2 text-sm text-[#0C447C] dark:bg-[#12304F] dark:text-[#CFE3F8]"
      >
        {count
          ? `${count.meets} ${count.meets === 1 ? "person meets" : "people meet"} this rule today. ${count.enrolled} ${count.enrolled === 1 ? "is" : "are"} already enrolled.`
          : "Add a condition to see how many people meet the rule."}
      </p>
      <label className="block text-sm">
        <span className="mb-1 block font-semibold">Message for people who do not meet the rule</span>
        <textarea
          className={`${input} h-auto py-2`}
          rows={2}
          maxLength={500}
          disabled={!editable}
          placeholder={RULE_MESSAGE}
          value={rule.message}
          onChange={(e) => onChange({ ...rule, message: e.target.value })}
        />
      </label>
      <p className="text-xs text-[#5B6574] dark:text-gray-400">
        People who meet the rule see the course in the catalogue. People already enrolled keep their place if
        they stop meeting it.
      </p>
    </fieldset>
  );
}

function ValueInput({
  condition: c,
  field,
  editable,
  onChange,
}: {
  condition: Extract<Condition, { kind: "field" }>;
  field: FieldDef;
  editable: boolean;
  onChange: (value: string) => void;
}) {
  if (c.op === "before" || c.op === "after") {
    const today = c.value === "today";
    return (
      <div className="flex items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          Date
          <select
            className={`${input} w-32`}
            disabled={!editable}
            value={today ? "today" : "date"}
            onChange={(e) =>
              onChange(e.target.value === "today" ? "today" : new Date().toISOString().slice(0, 10))
            }
          >
            <option value="today">today</option>
            <option value="date">a date</option>
          </select>
        </label>
        {!today && (
          <label className="flex flex-col gap-1 text-xs">
            On
            <input
              type="date"
              className={`${input} w-40`}
              disabled={!editable}
              value={c.value}
              onChange={(e) => onChange(e.target.value)}
            />
          </label>
        )}
      </div>
    );
  }
  if (field.type === "yesno" || (field.type !== "text" && field.type !== "number" && c.op === "equals")) {
    const options = field.type === "yesno" ? ["yes", "no"] : field.options;
    return (
      <label className="flex flex-col gap-1 text-xs">
        Value
        <select
          className={`${input} w-44`}
          disabled={!editable}
          value={c.value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Choose…</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {field.type === "yesno" ? (o === "yes" ? "Yes" : "No") : o}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <label className="flex flex-col gap-1 text-xs">
      {c.op === "oneOf" ? "Values, separated by ;" : "Value"}
      <input
        className={`${input} w-48`}
        disabled={!editable}
        value={c.value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
