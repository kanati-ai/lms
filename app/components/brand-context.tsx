import { createContext, useCallback, useContext } from "react";
import { type CourseIconData, type IconFamily, iconFor } from "~/config/course-icon";

/**
 * The backgrounds for courses with no colour of their own: the organisation's main colour and two neighbours, or
 * null for the built-in backgrounds (docs/features/branding.md). Provided once by the page (app/root.tsx).
 */
export const IconFamilyContext = createContext<IconFamily | null>(null);

/** The icon a course shows, in the organisation's colours when it has none of its own. */
export function useIconFor() {
  const family = useContext(IconFamilyContext);
  return useCallback(
    (icon: CourseIconData | null | undefined, courseId: string) => iconFor(icon, courseId, family),
    [family],
  );
}
