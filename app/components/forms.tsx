/**
 * The shared parts older pages build with, now drawn in the Kanati style (docs/features/kanati-style.md,
 * "Shared parts"). New work uses the class names directly (see `k` in ./kanati).
 */
export const card = "k-card p-5";
export const input = "k-field";
export const select = "k-select";
export const primaryButton = "k-btn k-btn-pri";
export const secondaryButton = "k-btn k-btn-alt";

/**
 * A number with a button either side to take a step down or up, and its unit after it ("15 minutes"). The number
 * is an ordinary number field, so it can be typed into and is sent with its form before scripts load; the buttons
 * need scripts. A step from a value between two stops goes to the nearest stop in that direction, and a typed
 * value outside the range is brought back inside it when the field is left. Its look is its own (`st-stepper` in
 * app/settings.css).
 */
export function Stepper({
  id,
  name,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  label,
  describedBy,
  invalid,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  step?: number;
  /** The unit, for one and for several ("minute", "minutes"). */
  unit?: { one: string; many: string };
  /** What the number sets, for the names of the two buttons ("Less: A sign-in link works for"). */
  label: string;
  describedBy?: string;
  invalid?: boolean;
}) {
  const n = Number(value);
  const known = value.trim() !== "" && Number.isFinite(n);
  const move = (by: 1 | -1) => onChange(String(stepFrom(known ? n : min, by, min, max, step)));
  const unitId = `${id}-unit`;
  return (
    <span className="st-stepper" data-invalid={invalid ? "" : undefined}>
      <button
        type="button"
        className="st-step"
        aria-label={`Less: ${label}`}
        disabled={known && n <= min}
        onClick={() => move(-1)}
      >
        <span aria-hidden="true">−</span>
      </button>
      <input
        type="number"
        id={id}
        name={name}
        value={value}
        min={min}
        max={max}
        step={step}
        inputMode="numeric"
        aria-invalid={invalid ? true : undefined}
        aria-describedby={[unit ? unitId : "", describedBy ?? ""].filter(Boolean).join(" ") || undefined}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (known && (n < min || n > max)) onChange(String(Math.min(max, Math.max(min, Math.round(n)))));
        }}
      />
      {unit && (
        <span id={unitId} className="st-unit">
          {known && n === 1 ? unit.one : unit.many}
        </span>
      )}
      <button
        type="button"
        className="st-step"
        aria-label={`More: ${label}`}
        disabled={known && n >= max}
        onClick={() => move(1)}
      >
        <span aria-hidden="true">+</span>
      </button>
    </span>
  );
}

/** One step down or up from a value, to the nearest stop in that direction, kept inside the range. */
export function stepFrom(from: number, by: 1 | -1, min: number, max: number, step: number): number {
  const stops = (from - min) / step;
  const next = by > 0 ? Math.floor(stops) + 1 : Math.ceil(stops) - 1;
  return Math.min(max, Math.max(min, min + next * step));
}

/**
 * A choice of a few, side by side, the chosen one raised: radio buttons drawn as the shared segmented control, so
 * the arrow keys move between them and the choice is sent with its form before scripts load. `labelledBy` is the
 * id of the words that name the choice.
 */
export function Segmented({
  name,
  value,
  onChange,
  options,
  labelledBy,
  describedBy,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  labelledBy: string;
  describedBy?: string;
}) {
  return (
    <div
      className="k-seg k-seg-pick st-seg"
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
    >
      {options.map((o) => (
        <label key={o.value}>
          <input
            type="radio"
            className="sr-only"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}
