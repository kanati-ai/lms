export type CoursesView = "courses" | "templates" | "banks" | "bin";

/** The views of the Courses area, each with what a person needs to open it. */
export const COURSES_VIEWS: readonly {
  key: CoursesView;
  to: string;
  text: string;
  needs: readonly string[];
}[] = [
  { key: "courses", to: "/admin/courses", text: "Courses", needs: ["courses.manage", "courses.review"] },
  {
    key: "templates",
    to: "/admin/courses?tab=templates",
    text: "Templates",
    needs: ["courses.manage", "courses.review"],
  },
  { key: "banks", to: "/admin/courses/banks", text: "Question banks", needs: ["courses.manage"] },
  { key: "bin", to: "/admin/courses/bin", text: "Recycle bin", needs: ["courses.manage"] },
];

/**
 * The views a person is offered (rule B47): only those their user type lets them open, so a reviewer is never shown
 * Question banks or the Recycle bin only to be refused.
 */
export function coursesViews(permissions: readonly string[]): CoursesView[] {
  return COURSES_VIEWS.filter((v) => v.needs.some((p) => permissions.includes(p))).map((v) => v.key);
}
