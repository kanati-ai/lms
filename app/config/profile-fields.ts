import * as z from "zod";

/**
 * Profile fields (docs/features/profile-fields.md): administrators' own fields on each person's record.
 * Definitions live in the configuration model; values are stored per person. Shared by server and screens.
 */

export const FIELD_TYPES = ["text", "number", "date", "yesno", "choice", "choices"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  yesno: "Yes or no",
  choice: "Choice list (one answer)",
  choices: "Choice list (several answers)",
};

export const FILL = ["admin", "admin-visible", "person"] as const;
export type Fill = (typeof FILL)[number];
export const FILL_LABELS: Record<Fill, string> = {
  admin: "Administrators only",
  "admin-visible": "Administrators (the person sees it)",
  person: "The person",
};

/**
 * What a text field asks for, when it is about the person (WCAG 2.2 1.3.5, identify input purpose): the browser
 * and assistive tools then know it, can fill it in and can show it with a familiar icon. The values are the HTML
 * autocomplete names; "" is none.
 */
export const PURPOSES = [
  "",
  "tel",
  "organization",
  "organization-title",
  "street-address",
  "address-level2",
  "postal-code",
  "country-name",
  "bday",
  "honorific-prefix",
  "nickname",
  "url",
] as const;
export type Purpose = (typeof PURPOSES)[number];
export const PURPOSE_LABELS: Record<Purpose, string> = {
  "": "Nothing in particular",
  tel: "Phone number",
  organization: "Organisation",
  "organization-title": "Job title",
  "street-address": "Street address",
  "address-level2": "Town or city",
  "postal-code": "Postcode",
  "country-name": "Country",
  bday: "Date of birth",
  "honorific-prefix": "Title (Mr, Ms, Dr)",
  nickname: "Name they go by",
  url: "Website",
};

export const MAX_FIELDS = 50;

const text = (max: number, what: string) =>
  z.string().trim().max(max, `Keep the ${what} under ${max} characters.`);

export const fieldSchema = z
  .object({
    key: z.string().regex(/^f-[0-9a-f]{8}$/, "That field could not be found."),
    label: text(60, "name").min(1, "Give the field a name."),
    type: z.enum(FIELD_TYPES, "Choose a type."),
    help: text(200, "help text"),
    options: z.array(text(80, "choice").min(1, "A choice cannot be empty.")).max(100, "At most 100 choices."),
    format: text(40, "format"),
    // Fields saved before this setting have none.
    purpose: z.enum(PURPOSES, "Choose what the field asks for.").default(""),
    required: z.boolean(),
    unique: z.boolean(),
    fill: z.enum(FILL, "Choose who fills it in."),
    personal: z.boolean(),
    retired: z.boolean(),
  })
  .superRefine((f, ctx) => {
    const choiceType = f.type === "choice" || f.type === "choices";
    if (choiceType && f.options.length === 0)
      ctx.addIssue({ code: "custom", path: ["options"], message: `Give "${f.label}" at least one choice.` });
    if (choiceType && new Set(f.options.map((o) => o.toLowerCase())).size !== f.options.length)
      ctx.addIssue({ code: "custom", path: ["options"], message: `"${f.label}" has the same choice twice.` });
    if (f.format && f.type !== "text")
      ctx.addIssue({ code: "custom", path: ["format"], message: "Only text fields can have a format." });
    if (f.purpose && f.type !== "text" && !(f.purpose === "bday" && f.type === "date"))
      ctx.addIssue({
        code: "custom",
        path: ["purpose"],
        message: "Only text fields, or a date of birth, can say what they ask for.",
      });
    if (f.unique && (f.type === "yesno" || f.type === "choices" || f.personal))
      ctx.addIssue({
        code: "custom",
        path: ["unique"],
        message: f.personal
          ? `"${f.label}" is personal, so it cannot also be unique.`
          : `"${f.label}" cannot be unique: many people will share its answers.`,
      });
  });
export type FieldDef = z.infer<typeof fieldSchema>;

export const profileFieldsSchema = z
  .object({ fields: z.array(fieldSchema).max(MAX_FIELDS, `At most ${MAX_FIELDS} fields.`) })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    for (const f of v.fields) {
      const k = f.label.toLowerCase();
      if (seen.has(k))
        ctx.addIssue({ code: "custom", path: ["fields"], message: `Two fields are called "${f.label}".` });
      seen.add(k);
    }
    if (new Set(v.fields.map((f) => f.key)).size !== v.fields.length)
      ctx.addIssue({ code: "custom", path: ["fields"], message: "Two fields have the same key." });
  });

export function newFieldKey(random: () => number = Math.random) {
  return `f-${Math.floor(random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0")}`;
}

/** The format pattern as a check: A is any letter, 9 any digit, everything else as written. */
export function formatRegex(format: string): RegExp {
  const body = [...format]
    .map((ch) =>
      ch === "A" ? "[A-Za-z]" : ch === "9" ? "[0-9]" : ch.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${body}$`);
}

/** Describes a format in words, for help and messages: "AA999999" is "2 letters then 6 digits". */
export function describeFormat(format: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < format.length) {
    const ch = format[i] as string;
    let n = 1;
    while (format[i + n] === ch) n++;
    parts.push(
      ch === "A"
        ? `${n} letter${n > 1 ? "s" : ""}`
        : ch === "9"
          ? `${n} digit${n > 1 ? "s" : ""}`
          : `"${ch.repeat(n)}"`,
    );
    i += n;
  }
  return parts.join(" then ");
}

export type Checked = { ok: true; value: string | null } | { ok: false; message: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (s: string) =>
  ISO_DATE.test(s) &&
  !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) &&
  new Date(`${s}T12:00:00Z`).toISOString().startsWith(s);

/**
 * Checks one value against its field and gives the stored form (null for empty). Several choices are stored
 * as a JSON list; yes/no as "yes" or "no"; dates as YYYY-MM-DD.
 */
export function checkValue(f: FieldDef, raw: unknown): Checked {
  const list = Array.isArray(raw) ? raw.map((x) => String(x).trim()).filter(Boolean) : null;
  const s = list ? "" : raw === null || raw === undefined ? "" : String(raw).trim();
  const empty = list ? list.length === 0 : s === "";
  if (empty)
    return f.required ? { ok: false, message: `${f.label} is required.` } : { ok: true, value: null };
  switch (f.type) {
    case "text":
      if (s.length > 500) return { ok: false, message: `${f.label} must be under 500 characters.` };
      if (f.format && !formatRegex(f.format).test(s))
        return { ok: false, message: `${f.label} must be ${describeFormat(f.format)}.` };
      return { ok: true, value: s };
    case "number": {
      const n = Number(s.replace(/,/g, ""));
      if (!Number.isFinite(n)) return { ok: false, message: `${f.label} must be a number.` };
      return { ok: true, value: String(n) };
    }
    case "date": {
      const uk = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      const iso = uk ? `${uk[3]}-${uk[2]?.padStart(2, "0")}-${uk[1]?.padStart(2, "0")}` : s.slice(0, 10);
      if (!realDate(iso)) return { ok: false, message: `${f.label} must be a date, such as 31/12/2027.` };
      return { ok: true, value: iso };
    }
    case "yesno": {
      const v = s.toLowerCase();
      if (["yes", "y", "true", "1", "on"].includes(v)) return { ok: true, value: "yes" };
      if (["no", "n", "false", "0", "off"].includes(v)) return { ok: true, value: "no" };
      return { ok: false, message: `${f.label} must be yes or no.` };
    }
    case "choice": {
      const match = f.options.find((o) => o.toLowerCase() === s.toLowerCase());
      return match
        ? { ok: true, value: match }
        : { ok: false, message: `${f.label} must be one of: ${f.options.join(", ")}.` };
    }
    case "choices": {
      const given =
        list ??
        s
          .split(/[;,]/)
          .map((x) => x.trim())
          .filter(Boolean);
      const out: string[] = [];
      for (const g of given) {
        const match = f.options.find((o) => o.toLowerCase() === g.toLowerCase());
        if (!match) return { ok: false, message: `${f.label}: "${g}" is not one of the choices.` };
        if (!out.includes(match)) out.push(match);
      }
      return { ok: true, value: JSON.stringify(out) };
    }
  }
}

/** A stored value as people read it. */
export function showValue(f: FieldDef, value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  if (f.type === "date")
    return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Europe/London",
    });
  if (f.type === "yesno") return value === "yes" ? "Yes" : "No";
  if (f.type === "choices") {
    try {
      return (JSON.parse(value) as string[]).join(", ");
    } catch {
      return value;
    }
  }
  return value;
}

/** The fields in use (not retired), in order. */
export const activeFields = (fields: readonly FieldDef[]) => fields.filter((f) => !f.retired);

// ---- Rules for who can take a course ----

export const CONDITION_OPS = ["filled", "empty", "equals", "oneOf", "before", "after"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];
export const CONDITION_OP_LABELS: Record<ConditionOp, string> = {
  filled: "is filled in",
  empty: "is empty",
  equals: "equals",
  oneOf: "is one of",
  before: "is before",
  after: "is after",
};

export const conditionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("field"),
    field: z.string().regex(/^f-[0-9a-f]{8}$/),
    op: z.enum(CONDITION_OPS),
    /** For equals, a value; for one of, values separated by semicolons; for dates, YYYY-MM-DD or "today". */
    value: z.string().trim().max(500),
  }),
  z.object({ kind: z.literal("group"), groupId: z.string().uuid() }),
]);
export type Condition = z.infer<typeof conditionSchema>;

/** Which operators make sense for a field type. */
export function opsFor(type: FieldType): ConditionOp[] {
  if (type === "date") return ["filled", "empty", "before", "after"];
  if (type === "yesno") return ["filled", "empty", "equals"];
  return ["filled", "empty", "equals", "oneOf"];
}

const londonToday = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** Whether one person meets every condition. Unknown or retired fields never match. */
export function meetsRule(
  conditions: readonly Condition[],
  person: { values: Record<string, string>; groupIds: readonly string[] },
  fields: readonly FieldDef[],
  now = new Date(),
): boolean {
  if (conditions.length === 0) return false;
  return conditions.every((c) => {
    if (c.kind === "group") return person.groupIds.includes(c.groupId);
    const f = fields.find((x) => x.key === c.field && !x.retired && !x.personal);
    if (!f) return false;
    const v = person.values[f.key] ?? "";
    const values =
      f.type === "choices" && v ? (JSON.parse(v) as string[]).map((x) => x.toLowerCase()) : [v.toLowerCase()];
    const want = c.value.trim().toLowerCase();
    switch (c.op) {
      case "filled":
        return v !== "";
      case "empty":
        return v === "";
      case "equals":
        return v !== "" && values.includes(want);
      case "oneOf": {
        const list = want
          .split(";")
          .map((x) => x.trim())
          .filter(Boolean);
        return v !== "" && values.some((x) => list.includes(x));
      }
      case "before":
      case "after": {
        if (!v) return false;
        const target = want === "today" ? londonToday(now) : want;
        return c.op === "before" ? v < target : v > target;
      }
    }
    return false;
  });
}

/** A condition in words, for summaries: "Membership number is filled in". */
export function describeCondition(
  c: Condition,
  fields: readonly FieldDef[],
  groupName: (id: string) => string,
) {
  if (c.kind === "group") return `is in ${groupName(c.groupId)}`;
  const f = fields.find((x) => x.key === c.field);
  const name = f?.label ?? "A removed field";
  const value =
    c.op === "filled" || c.op === "empty"
      ? ""
      : c.op === "before" || c.op === "after"
        ? ` ${c.value === "today" ? "today" : f ? showValue({ ...f, type: "date" }, c.value) : c.value}`
        : ` ${c.value
            .split(";")
            .map((x) => x.trim())
            .filter(Boolean)
            .join(" or ")}`;
  return `${name} ${CONDITION_OP_LABELS[c.op]}${value}`;
}

/** A profile fields change in words: fields added, retired, brought back, removed or changed. */
export function describeFieldChanges(before: unknown, after: unknown): string[] {
  const was = ((before as { fields?: FieldDef[] })?.fields ?? []) as FieldDef[];
  const now = ((after as { fields?: FieldDef[] })?.fields ?? []) as FieldDef[];
  const lines: string[] = [];
  for (const n of now) {
    const w = was.find((x) => x.key === n.key);
    if (!w) lines.push(`Added the field ${n.label}`);
    else if (w.retired !== n.retired)
      lines.push(`${n.retired ? "Retired" : "Brought back"} the field ${n.label}`);
    else if (JSON.stringify(w) !== JSON.stringify(n)) lines.push(`Changed the field ${n.label}`);
  }
  for (const w of was) if (!now.some((x) => x.key === w.key)) lines.push(`Removed the field ${w.label}`);
  if (lines.length === 0 && was.map((f) => f.key).join() !== now.map((f) => f.key).join())
    lines.push("Changed the order of the fields");
  return lines.length ? lines : ["No visible change"];
}

/** The values a form sent for these fields (inputs named "field:" + key; several choices as repeated inputs). */
export function valuesFromForm(form: FormData, defs: readonly FieldDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of defs) {
    const name = `field:${f.key}`;
    if (f.type === "choices") {
      if (form.has(`${name}:shown`)) out[f.key] = form.getAll(name).map(String);
    } else if (form.has(name)) out[f.key] = String(form.get(name) ?? "");
  }
  return out;
}

/** What a group manager is told about a field a group or course rule tests (docs/features/group-managers.md). */
export const RULE_FIELD = "Used by a course or group rule; only an administrator can change it.";

/** Shown to someone who does not meet a course's rule, unless the course gives its own message. */
export const RULE_MESSAGE =
  "This course is for people who meet its requirements. If you think you should have access, ask your administrator.";
