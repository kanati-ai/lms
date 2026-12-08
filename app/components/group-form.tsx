import type { ReactNode } from "react";
import { Form, Link } from "react-router";
import { input, secondaryButton } from "~/components/forms";
import { HelpHint } from "~/components/help-hint";

/** The fields of a group, used when adding a group and when editing its details. */
export type Values = { name: string; ref: string; description: string; leadEmail: string };
export const blank: Values = { name: "", ref: "", description: "", leadEmail: "" };

export function Field({
  name,
  label,
  hint,
  value,
  error,
  prefix,
  maxLength,
  type = "text",
  help,
}: {
  name: keyof Values;
  label: string;
  hint?: string;
  value: string;
  error?: string;
  prefix: string;
  maxLength: number;
  type?: string;
  /** A help hint (`<HelpHint>`) beside the field's name. */
  help?: ReactNode;
}) {
  const id = `${prefix}-${name}`;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="k-label">
          {label}
        </label>
        {help}
      </div>
      <input
        id={id}
        name={name}
        type={type}
        defaultValue={value}
        maxLength={maxLength}
        className={input}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined
        }
      />
      {hint && (
        <p id={`${id}-hint`} className="k-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="k-err">
          {error}
        </p>
      )}
    </div>
  );
}

export function GroupForm({
  op,
  id,
  values,
  errors,
  busy,
  cancelTo,
  extra,
}: {
  extra?: ReactNode;
  op: "add" | "edit";
  id?: string;
  values: Values;
  errors: Record<string, string>;
  busy: boolean;
  cancelTo?: string;
}) {
  return (
    <Form method="post" className="space-y-4" noValidate>
      <input type="hidden" name="intent" value="review" />
      <input type="hidden" name="op" value={op} />
      {id && <input type="hidden" name="id" value={id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field prefix={op} name="name" label="Name" value={values.name} error={errors.name} maxLength={80} />
        <Field
          prefix={op}
          name="ref"
          label="Ref No (optional)"
          help={<HelpHint id="groups.ref" />}
          value={values.ref}
          error={errors.ref}
          maxLength={50}
        />
        <Field
          prefix={op}
          name="description"
          label="Description (optional)"
          value={values.description}
          error={errors.description}
          maxLength={300}
        />
        <Field
          prefix={op}
          name="leadEmail"
          type="email"
          label="Group lead: their email address (optional)"
          help={<HelpHint id="groups.lead" />}
          hint="The person who owns or leads this group. They must already have an account; add them on the People page first."
          value={values.leadEmail}
          error={errors.leadEmail}
          maxLength={254}
        />
      </div>
      {extra}
      <div className="flex flex-wrap justify-end gap-2">
        {cancelTo && (
          <Link to={cancelTo} className={secondaryButton}>
            Cancel
          </Link>
        )}
        <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
          Review
        </button>
      </div>
    </Form>
  );
}
