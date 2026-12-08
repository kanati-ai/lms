import type { ReactNode } from "react";
import { useState } from "react";
import { Form, Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import type { CourseIconData } from "~/config/course-icon";
import { timeWords, type ViewPage } from "~/config/course-view";
import type { WarmUp } from "~/config/practice";
import { QuickQuestion } from "./blocks";
import { CvIcon } from "./icons";
import { markWarmUp } from "./practice-api";

/**
 * Carry on or start again (docs/features/course-view.md, section 3): shown for Start again, or when a learner comes
 * back after a day or more. Starting again moves the place only; nothing else is changed.
 */

export type { WarmUp };

export function ResumeScreen({
  name,
  courseId,
  icon,
  strip,
  place,
  placeName,
  when,
  minutesLeft,
  carryOn,
  firstPage,
  again,
  warmUp,
  preview,
}: {
  name: string;
  courseId: string;
  icon: CourseIconData | null;
  /** The progress marks (`ProgressStrip`). */
  strip: ReactNode;
  place: ViewPage | null;
  placeName: string;
  /** "You were last here yesterday at 4:12 pm, on your iPhone." */
  when: string;
  minutesLeft: number | null;
  /** The address of the place. */
  carryOn: string;
  firstPage: string;
  /** Opened from Start again: the question is already asked. */
  again: boolean;
  warmUp: WarmUp | null;
  /** In a preview nothing is saved, so Start again only moves to the first page. */
  preview: boolean;
}) {
  const [asking, setAsking] = useState(again);
  return (
    <div className="cv-card cv-resume" id="content" tabIndex={-1} data-resume="">
      <div className="cv-rhead">
        <span className="cv-ric" aria-hidden="true">
          <CourseIcon icon={icon} courseId={courseId} size={58} />
        </span>
        <div>
          <h1>Welcome back{name ? `, ${name.split(/\s+/)[0]}` : ""}</h1>
          {when && <p data-last-here="">{when}</p>}
        </div>
      </div>
      <div className="cv-choices">
        {place && (
          <Link to={carryOn} className="cv-choice go" data-carry-on="">
            <span className="cv-cic" aria-hidden="true">
              <CvIcon name="play" size={24} />
            </span>
            <span className="cv-ctx">
              <span className="cv-c1">Carry on where you left off</span>
              <span className="cv-c2">
                {placeName} · page {place.n} of {place.of}
              </span>
              <span className="cv-c3">
                {strip}
                {minutesLeft ? (
                  <span data-resume-left="">{`About ${timeWords(minutesLeft)} left`}</span>
                ) : null}
              </span>
            </span>
            <span className="cv-chev" aria-hidden="true">
              <CvIcon name="next" size={20} />
            </span>
          </Link>
        )}
        <div className={`cv-choice-wrap${asking ? " open" : ""}`}>
          <button
            type="button"
            className="cv-choice"
            id="choice-again"
            aria-expanded={asking}
            aria-controls="again-confirm"
            onClick={() => setAsking((a) => !a)}
          >
            <span className="cv-cic" aria-hidden="true">
              <CvIcon name="again" size={24} />
            </span>
            <span className="cv-ctx">
              <span className="cv-c1">Start again from the beginning</span>
              <span className="cv-c2">Go back to Module 1, page 1</span>
            </span>
          </button>
          {asking && (
            <div className="cv-confirm" id="again-confirm">
              <div className="cv-keep">
                <div>
                  <h3>
                    <CvIcon name="tick" size={16} />
                    What stays
                  </h3>
                  <p>
                    Your record that you started, the pages you have finished, your exam results and any
                    certificate you have earned.
                  </p>
                </div>
                <div>
                  <h3>
                    <CvIcon name="again" size={16} />
                    What starts again
                  </h3>
                  <p>
                    Your place, which goes back to Module 1, page 1, and the practice checks, which start
                    fresh.
                  </p>
                </div>
              </div>
              <div className="cv-cact">
                {preview ? (
                  <Link to={firstPage} className="k-btn k-btn-pri">
                    Start again
                  </Link>
                ) : (
                  <Form method="post" action={`/learn/${courseId}`}>
                    <input type="hidden" name="intent" value="again" />
                    <button type="submit" className="k-btn k-btn-pri" data-again-yes="">
                      Start again
                    </button>
                  </Form>
                )}
                {place ? (
                  <Link to={carryOn} className="k-btn k-btn-alt">
                    Keep my place
                  </Link>
                ) : (
                  <button type="button" className="k-btn k-btn-alt" onClick={() => setAsking(false)}>
                    Keep my place
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {warmUp && (
        <section className="cv-warm" aria-label="One question from last time" data-warm-up="">
          <QuickQuestion
            text={warmUp.text}
            options={warmUp.options}
            ask={(optionId) => markWarmUp(courseId, warmUp, optionId)}
            tag="Optional"
            heading="h2"
            title="One question from last time"
          />
        </section>
      )}
    </div>
  );
}
