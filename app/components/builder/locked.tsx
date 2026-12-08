import { Link } from "react-router";
import { type CourseState, stateLabel } from "~/config/course-model";
import { useBuilder } from "./context";
import { BIcon } from "./icons";

/**
 * At the top of an item's pop-up while the course cannot be changed: why, and what to do, as the banner over the
 * builder says it, seen as soon as the item opens rather than under all of it.
 */
export function ItemLocked() {
  const b = useBuilder();
  if (b.editable) return null;
  return (
    <p className="b-banner b-ipop-lock" role="note" data-item-locked="">
      <BIcon name="lock" size={16} />
      <span>
        <LockedWords courseId={b.courseId} state={b.data.course.state} canManage={b.data.canManage} />
      </span>
    </p>
  );
}

/**
 * Why a course cannot be changed, and what this person can do about it, in the same words wherever it is said: the
 * banner over the builder and an item's pop-up (decision 0083). A reviewer reads and comments; a designer is told
 * the way back.
 */
export function LockedWords({
  courseId,
  state,
  canManage,
}: {
  courseId: string;
  state: CourseState;
  canManage: boolean;
}) {
  if (state === "draft") return "You have view-only access to this course.";
  if (!canManage)
    return state === "in_review" ? (
      <>
        This course is in review. You can view the course here and comment from the review page.{" "}
        <Link to={`/admin/courses/${courseId}/review`}>Open the review</Link>
      </>
    ) : (
      `This course is ${stateLabel[state].toLowerCase()}. You have view-only access.`
    );
  return state === "in_review"
    ? "This course is in review and cannot be edited. To edit the course, take it out of review on the Review stage."
    : `This course is ${stateLabel[state].toLowerCase()} and cannot be edited. Return the course to draft to make changes.`;
}
