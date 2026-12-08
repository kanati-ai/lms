import type { Course } from "~/config/course-model";
import { COURSE_SIZES, type CourseSize, courseSize, SIZE_DEFAULTS, sizeName } from "~/config/course-size";
import { courseTimeWords, timeWords } from "~/config/course-view";

/**
 * Course size (docs/features/course-builder.md, "Course size"): the three sizes as a choice, each with its line.
 * It stands on its own, needing only the course and what to do with a choice, so it can sit wherever the
 * course-wide settings are. Until the designer chooses, the size the course's length suggests is the one shown.
 */
export function CourseSizeField({
  doc,
  editable,
  onChange,
  onFocus,
  id = "c-size",
}: {
  doc: Course;
  editable: boolean;
  onChange: (size: CourseSize) => void;
  /** Told when a choice takes focus, for guidance beside it. */
  onFocus?: () => void;
  id?: string;
}) {
  const { size, chosen, suggested } = courseSize(doc);
  // The course's time as the builder shows it everywhere (decision 0083), so the size is always seen against it.
  const time = courseTimeWords(doc);
  const target = doc.details.durationMinutes;
  const takes = time
    ? ` The course takes ${time}.`
    : target
      ? ` No timed items yet. Target length: ${timeWords(target)}.`
      : "";
  const note = `${
    !chosen
      ? "Suggested from the course length. You can choose a different size."
      : suggested !== size
        ? `The course length suggests ${sizeName(suggested)}.`
        : "Matches the course length."
  }${takes}`;
  return (
    // A row like every other field: its name on the left and the three choices on the right, or one above the
    // other where the column is narrow. Native radio buttons, grouped under the name.
    <div
      className="b-f b-sizes"
      id={id}
      role="radiogroup"
      aria-labelledby={`${id}-label`}
      aria-describedby={note ? `${id}-note` : undefined}
      onFocus={onFocus}
    >
      <p className="b-l" id={`${id}-label`}>
        Course size
      </p>
      {COURSE_SIZES.map((s) => {
        const d = SIZE_DEFAULTS[s];
        return (
          <label key={s} className="b-size" data-size={s}>
            <input
              type="radio"
              className="k-check"
              name={`${id}-choice`}
              value={s}
              checked={size === s}
              disabled={!editable}
              onChange={() => onChange(s)}
            />
            <span>
              <b>
                {d.name} <span className="b-sizek">({s})</span>
              </b>
              <span>{d.line}</span>
            </span>
          </label>
        );
      })}
      {note && (
        <p className="b-hint" id={`${id}-note`}>
          {note}
        </p>
      )}
    </div>
  );
}
