import { useEffect, useRef } from "react";
import { Link } from "react-router";

/**
 * "You're the designer", for someone with more than one role on a course (decisions 0072 and 0094): one menu, in
 * the same place at the right of the top bar on the designer's, the reviewer's and the final approver's screens,
 * that says which role the screen is for and opens the others. Drawn only for someone who has another role.
 */
export type CourseRole = "designer" | "reviewer" | "approver";

const ROLE_NAME: Record<CourseRole, string> = {
  designer: "Designer",
  reviewer: "Reviewer",
  approver: "Final approver",
};
const ORDER: CourseRole[] = ["designer", "reviewer", "approver"];

/** Where each role's screen is: from a review, the designer's is the Review stage, where the comments are. */
export const roleUrl = (courseId: string, role: CourseRole) =>
  role === "designer"
    ? `/admin/courses/${courseId}?stage=review`
    : role === "reviewer"
      ? `/admin/courses/${courseId}/review`
      : `/admin/courses/${courseId}/sign-off`;

export function RoleMenu({
  courseId,
  current,
  roles,
}: {
  courseId: string;
  /** The role this screen is for. */
  current: CourseRole;
  /** Every role the person has on the course, the current one among them or not. */
  roles: readonly CourseRole[];
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  // Escape, a press elsewhere or focus moving on closes it, on every screen it is drawn on.
  useEffect(() => {
    const away = (e: Event) => {
      const d = menu.current;
      if (d?.open && e.target instanceof Node && !d.contains(e.target)) d.open = false;
    };
    const key = (e: KeyboardEvent) => {
      const d = menu.current;
      if (e.key !== "Escape" || !d?.open) return;
      d.open = false;
      d.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", key);
    };
  }, []);
  const others = ORDER.filter((r) => r !== current && roles.includes(r));
  if (others.length === 0) return null;
  return (
    <details ref={menu} className="k-rolemenu" data-k-pop data-roles="">
      <summary className="k-rolebtn" id="role-menu">
        <span className="k-rolel">You're the</span> <b>{ROLE_NAME[current].toLowerCase()}</b>
        <span className="sr-only">: switch role</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="m4 6 4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </summary>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the menu after a choice; the choices are links. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a link arrives here as a click. */}
      <div
        className="k-rolelist"
        onClick={(e) => {
          const menu = e.currentTarget.parentElement;
          if ((e.target as HTMLElement).closest("a") && menu instanceof HTMLDetailsElement) menu.open = false;
        }}
      >
        <p className="k-roleh">Your role on this course</p>
        <ul>
          {ORDER.filter((r) => r === current || others.includes(r)).map((r) =>
            r === current ? (
              <li key={r}>
                <span className="k-rolei" aria-current="true">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="m3.5 8.5 3 3 6-7"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {ROLE_NAME[r]}
                  <span className="sr-only"> (this screen)</span>
                </span>
              </li>
            ) : (
              <li key={r}>
                <Link className="k-rolei" to={roleUrl(courseId, r)} id={`role-${r}`}>
                  <span className="k-rolegap" aria-hidden="true" />
                  {ROLE_NAME[r]}
                </Link>
              </li>
            ),
          )}
        </ul>
      </div>
    </details>
  );
}
