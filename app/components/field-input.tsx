import { input } from "~/components/forms";
import type { FieldDef } from "~/config/profile-fields";

/** One profile field as a form input, named "field:" + key (docs/features/profile-fields.md). */
export function FieldInput({ field: f, value, error }: { field: FieldDef; value: string; error?: string }) {
  const id = `field-${f.key}`;
  const name = `field:${f.key}`;
  const described =
    [f.help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const labelText = `${f.label}${f.required ? " (required)" : ""}`;
  const help = f.help && (
    <p id={`${id}-help`} className="mt-1 text-xs text-(--tx2)">
      {f.help}
    </p>
  );
  const err = error && (
    <p id={`${id}-error`} className="mt-1 text-xs text-(--badt)">
      {error}
    </p>
  );
  if (f.type === "choices") {
    let chosen: string[] = [];
    try {
      chosen = value ? (JSON.parse(value) as string[]) : [];
    } catch {
      chosen = [];
    }
    return (
      <fieldset aria-describedby={described}>
        <legend className="mb-1 text-sm font-semibold">{labelText}</legend>
        <input type="hidden" name={`${name}:shown`} value="1" />
        {f.options.map((o) => (
          <label key={o} className="flex min-h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={name}
              value={o}
              defaultChecked={chosen.includes(o)}
              className="k-check"
            />
            {o}
          </label>
        ))}
        {help}
        {err}
      </fieldset>
    );
  }
  const common = {
    id,
    name,
    "aria-describedby": described,
    "aria-invalid": error ? true : undefined,
    className: input,
  };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {labelText}
      </label>
      {f.type === "yesno" || f.type === "choice" ? (
        <select {...common} defaultValue={value}>
          <option value="">Not given</option>
          {(f.type === "yesno" ? ["yes", "no"] : f.options).map((o) => (
            <option key={o} value={o}>
              {f.type === "yesno" ? (o === "yes" ? "Yes" : "No") : o}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={f.type === "date" ? "date" : "text"}
          inputMode={f.type === "number" ? "decimal" : f.purpose === "tel" ? "tel" : undefined}
          autoComplete={f.purpose || undefined}
          defaultValue={value}
        />
      )}
      {help}
      {err}
    </div>
  );
}
