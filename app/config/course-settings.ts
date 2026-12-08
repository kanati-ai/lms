import type { Course } from "./course-model";
import { courseSize } from "./course-size";

/**
 * The course's own settings, as the Design screen's Settings panel lists them (docs/features/course-builder.md,
 * section 33; decision 0088): each setting is one line giving its name and what is chosen now. The choices and the
 * words for each are here, so the panel and its tests read the same list. Nothing here reads or writes anything.
 */

export const ORDERS: { value: Course["rules"]["order"]; label: string; line: string }[] = [
  {
    value: "module",
    label: "Module by module",
    line: "Each module unlocks when the previous module is complete",
  },
  { value: "any", label: "Any order", line: "Learners can take items in any order" },
  { value: "sequence", label: "Strictly in sequence", line: "Learners take every item in order" },
];

export const COMPLETIONS: { value: Course["rules"]["completion"]; label: string }[] = [
  { value: "required", label: "Every required item is done" },
  { value: "exam", label: "The final exam is passed" },
  { value: "both", label: "Both" },
];

/** What happens to people part-way through when a new version is published: in full, and short for the line. */
export const NEW_VERSIONS: { value: Course["rules"]["newVersion"]; label: string; short: string }[] = [
  { value: "stay", label: "Learners keep the version they started", short: "Learners keep their version" },
  {
    value: "move",
    label: "Learners move to the new version between modules",
    short: "Learners move between modules",
  },
];

/** What each setting's line says is chosen now. */
export function settingLines(doc: Course): {
  size: string;
  order: string;
  completion: string;
  certificate: string;
  newVersion: string;
} {
  const r = doc.rules;
  const { size, defaults } = courseSize(doc);
  const months = r.certificateMonths;
  return {
    size: `${defaults.name} (${size})`,
    order: ORDERS.find((o) => o.value === r.order)?.label ?? "",
    completion: COMPLETIONS.find((c) => c.value === r.completion)?.label ?? "",
    certificate:
      r.certificate === "none"
        ? "None"
        : months
          ? `Standard, ${months} ${months === 1 ? "month" : "months"}`
          : "Standard, no expiry",
    newVersion: NEW_VERSIONS.find((v) => v.value === (r.newVersion ?? "stay"))?.short ?? "",
  };
}
