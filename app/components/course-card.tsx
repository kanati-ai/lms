import { Fragment, type ReactNode } from "react";
import { Form, Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import type { CourseCoverData, CourseIconData } from "~/config/course-icon";
import { ASSIGNED_ONLY, cardButton, earnsLine, lengthLine, type Standing } from "~/config/learner-pages";

/**
 * A course's card in the Catalogue (docs/features/learner-design.md, sections 5 and 9): a tile with the course's
 * icon and its category as a small label, the title and one-line summary, the course's length and parts, what it
 * gives, and one quiet button. Choosing the card anywhere else opens the course home. The course's own colour is on
 * its icon and nowhere else.
 */

export type CardCourse = {
  courseId: string;
  title: string;
  /** The one-line summary. */
  summary: string;
  /** The category's name, or "" for none. */
  category: string;
  icon: CourseIconData | null;
  /** The course's cover, which the card no longer shows; the course builder still draws it. */
  cover: CourseCoverData | null;
  /** The time and parts as the course home gives them: worked out from the content, not counting an exam. */
  minutes: number | null;
  /** True when some pages have no time to add, so the time is "at least". */
  atLeast?: boolean;
  parts: number;
  certificate: boolean;
  cpdHours: number | null;
  standing: Standing;
  /** The course's own page, which the card opens. */
  about: string;
  /** The course itself, which Start, Continue and Open go to. */
  href: string;
  /** Buy with its price, in place of Start, for a course that is bought (decision 42). */
  buy?: ReactNode;
};

/** A course's category: a small label in capitals. */
export function CategoryLabel({ children, className = "" }: { children: string; className?: string }) {
  return (
    <p data-card-category="" className={`k-ccat ${className}`}>
      {children}
    </p>
  );
}

/** "45 minutes · 5 parts", which breaks only between its parts when the card is narrow, never after the dot. */
function Dotted({ text }: { text: string }) {
  return text.split(" · ").map((part, i) => (
    <Fragment key={part}>
      {i > 0 && " "}
      <span className="whitespace-nowrap">{i > 0 ? `· ${part}` : part}</span>
    </Fragment>
  ));
}

export function CatalogueCard({ course: c }: { course: CardCourse }) {
  const button = cardButton(c.standing);
  const length = lengthLine(c.minutes, c.parts, c.atLeast);
  const earns = earnsLine(c.certificate, c.cpdHours);
  return (
    <li data-course-card={c.courseId} className="k-ccard">
      <div className="k-ctop">
        <CourseIcon icon={c.icon} courseId={c.courseId} size={40} />
        {c.category && <CategoryLabel>{c.category}</CategoryLabel>}
      </div>
      <h2 className="k-ctitle">
        <Link to={c.about}>{c.title}</Link>
      </h2>
      {c.summary && (
        <p data-card-summary="" data-shortened="" className="k-csum">
          {c.summary}
        </p>
      )}
      <div data-card-strip="" className="k-cfoot">
        <div className="k-cmeta">
          {length && (
            <p data-card-length="" className="k-cm1">
              <Dotted text={length} />
            </p>
          )}
          {earns && (
            <p data-card-earns="" className="k-cm2">
              <Dotted text={earns} />
            </p>
          )}
          {!button && (
            <p data-card-assigned="" className="k-cm2">
              {ASSIGNED_ONLY}
            </p>
          )}
        </div>
        {c.buy && button?.enrols && c.buy}
        {!c.buy && button?.enrols && (
          <Form method="post" action={c.href}>
            <input type="hidden" name="intent" value="enrol" />
            <button type="submit" aria-label={`${button.word}: ${c.title}`} className="k-cbtn">
              {button.word}
            </button>
          </Form>
        )}
        {button && !button.enrols && (
          <a href={c.href} aria-label={`${button.word}: ${c.title}`} className="k-cbtn">
            {button.word}
          </a>
        )}
      </div>
    </li>
  );
}

/** The Catalogue's grid: as many cards across as fit at 232 pixels or wider, and one on a phone. */
export function CatalogueGrid({ courses }: { courses: CardCourse[] }) {
  return (
    <ul data-catalogue-cards="" className="k-cards">
      {courses.map((c) => (
        <CatalogueCard key={c.courseId} course={c} />
      ))}
    </ul>
  );
}
