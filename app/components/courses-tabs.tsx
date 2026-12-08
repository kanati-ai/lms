import type { ReactNode } from "react";
import { Link } from "react-router";
import { PhoneHead } from "~/components/kanati";
import { LiveSay } from "~/components/live-say";
import { COURSES_VIEWS, type CoursesView } from "~/config/courses-views";

export type { CoursesView };

/**
 * The views of the Courses area: courses, templates, question banks and the recycle bin, each shown only to someone
 * who may open it (rule B47). Pages only course managers reach show all four.
 */
export function CoursesTabs({ current, views }: { current: CoursesView; views?: readonly CoursesView[] }) {
  return (
    <nav aria-label="Courses views" className="k-seg k-seg-lg">
      {COURSES_VIEWS.filter((v) => !views || views.includes(v.key)).map((v) => (
        <Link key={v.key} to={v.to} aria-current={current === v.key ? "page" : undefined}>
          {v.text}
        </Link>
      ))}
    </nav>
  );
}

/**
 * The top of every view of the Courses area, the same on each so only the words and the main button change
 * (docs/features/courses.md): on a phone the view's name, its count and its main button (the top bar carries them
 * on wider screens); the answer to the last thing done; then the switch between the views, always in the same
 * place, and one line saying what the view holds.
 */
export function CoursesHead({
  current,
  title,
  count,
  lead,
  main,
  message,
  views,
}: {
  current: CoursesView;
  /** The views this person may open; all four when left out. */
  views?: readonly CoursesView[];
  title: string;
  count: ReactNode;
  lead: ReactNode;
  main?: ReactNode;
  message?: { message?: string; error?: boolean; more?: ReactNode } | null;
}) {
  return (
    <>
      <div className="k-lp-notes">
        {/* Phones have no top bar: the view's name, its count and its main action are here instead. */}
        <PhoneHead title={title} sub={count} foot>
          {main}
        </PhoneHead>
        <LiveSay message={message?.message} urgent={Boolean(message?.error)} token={message} />
        {message?.message && (
          <p className={`k-note ${message.error ? "k-note-bad" : "k-note-ok"}`}>
            {message.message} {!message.error && message.more}
          </p>
        )}
      </div>
      <div className="k-chead">
        <CoursesTabs current={current} views={views} />
        <p className="k-chead-lead">{lead}</p>
      </div>
    </>
  );
}
