import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { SupportChannels } from "~/components/support-channels";
import type { CourseIconData } from "~/config/course-icon";
import { timeWords } from "~/config/course-view";
import { anyChannel, type Channels } from "~/config/help";
import { CvIcon } from "./icons";

/**
 * Finished (docs/features/course-view.md, section 8): the certificate, how to keep and check it, and what happens
 * next. Calm: no confetti, points or badges. In a preview the certificate is an example, marked as such.
 */

export type FinishedData = {
  learnerName: string;
  organisation: string;
  completedAt: string;
  /** The exam's result, when the course has one. */
  percent: number | null;
  cpdHours: number | null;
  certificate: {
    id: string;
    number: string;
    expiresAt: string | null;
    check: { size: number; path: string } | null;
  } | null;
  /** Days before expiry the site sends a reminder; null when it sends none. */
  reminderDays: number | null;
  next: {
    courseId: string;
    title: string;
    assigned: boolean;
    overdue: boolean;
    /** Begun already: the button carries on (Continue) and the time is what is left. */
    started?: boolean;
    minutes: number | null;
  } | null;
  support: Channels | null;
  /**
   * The follow-up quizzes still to come (docs/features/learner-plan.md): how long after finishing ("a week") and the
   * day each falls due, as YYYY-MM-DD. Empty in a preview and once all are done.
   */
  followUps?: { after: string; dueOn: string; due: boolean }[];
};

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

/** "9 December": a follow-up's day. */
const dayMonth = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

export function FinishedScreen({
  title,
  courseId,
  icon,
  data,
  justFinished,
  example = false,
}: {
  title: string;
  courseId: string;
  icon: CourseIconData | null;
  data: FinishedData;
  justFinished: boolean;
  /** A preview: the certificate is an example and nothing links to a real one. */
  example?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // Finished while here: focus the heading, so a screen reader hears it. Opening it later leaves focus alone.
    if (justFinished) heading.current?.focus();
  }, [justFinished]);
  const cert = data.certificate;
  const share = async () => {
    if (!cert) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/certificates/${cert.id}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <article
      className="cv-card cv-tight"
      id="content"
      tabIndex={-1}
      aria-labelledby="done-title"
      data-finished=""
    >
      <div className="cv-done-head">
        <span className="cv-dic" aria-hidden="true">
          <CourseIcon icon={icon} courseId={courseId} size={68} badge="done" />
        </span>
        <div>
          {/* The agreed learner design: with a certificate, "You're certified" and the course; otherwise finished. */}
          <p className="cv-kick">{cert ? title : "Course finished"}</p>
          <h1 className="cv-h1" id="done-title" ref={heading} tabIndex={-1}>
            {cert ? "You're certified" : `You have finished ${title}`}
          </h1>
        </div>
      </div>
      <p className="cv-lead">
        {example
          ? "In a preview nothing is recorded. A learner sees their own certificate here, like this example."
          : cert
            ? "Your certificate is ready, and a copy is saved in your Record."
            : `You finished it on ${longDate(data.completedAt)}, and it is saved in your Record.`}
      </p>
      {cert && (
        <section className="cv-certbox" aria-label="Your certificate">
          <div className="k-cert cv-cert2" data-certificate-card="">
            {example && <span className="cv-example">Example</span>}
            <div className="k-certx">
              <p className="k-ce1">Certificate of completion</p>
              <p className="k-ce2" data-certificate-name="">
                {data.learnerName || "Your name"}
              </p>
              <p className="k-ce3">{title}</p>
              {data.organisation && <p className="k-ce4">{data.organisation}</p>}
              <dl className="cv-cdl">
                <div>
                  <dt>Completed</dt>
                  <dd>{longDate(data.completedAt)}</dd>
                </div>
                {data.percent !== null && (
                  <div>
                    <dt>Result</dt>
                    <dd>{data.percent}%</dd>
                  </div>
                )}
                {data.cpdHours ? (
                  <div>
                    <dt>CPD</dt>
                    <dd>
                      {data.cpdHours} {data.cpdHours === 1 ? "hour" : "hours"}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>Valid until</dt>
                  <dd>{cert.expiresAt ? longDate(cert.expiresAt) : "Does not expire"}</dd>
                </div>
              </dl>
            </div>
            {cert.check && (
              <div className="k-qr cv-qr2">
                <svg
                  viewBox={`-2 -2 ${cert.check.size + 4} ${cert.check.size + 4}`}
                  shapeRendering="crispEdges"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d={cert.check.path} fill="currentColor" />
                </svg>
                <span>
                  Scan or enter the code to check it<b>{cert.number}</b>
                </span>
              </div>
            )}
          </div>
          {!example && (
            <div className="cv-certact">
              <a href={`/certificates/${cert.id}`} className="k-btn k-btn-pri">
                <CvIcon name="down" size={20} />
                Download your certificate (PDF)
              </a>
              <Link to="/record" className="k-btn k-btn-alt">
                <CvIcon name="record" size={20} />
                Open your Record
              </Link>
              <button type="button" onClick={share} className="k-btn k-btn-alt">
                Share the certificate
              </button>
              <span role="status" className="cv-small">
                {copied
                  ? "The certificate's link is copied, to paste where you want to share it. It opens for you and for staff who can see your record."
                  : ""}
              </span>
            </div>
          )}
        </section>
      )}
      {(cert?.expiresAt ||
        data.next ||
        data.followUps?.length ||
        (data.support && anyChannel(data.support))) && (
        <section className="cv-sec" aria-labelledby="next-steps-title">
          <h2 id="next-steps-title">What happens next</h2>
          <div className="cv-after">
            {cert?.expiresAt && (
              <div className="cv-arow" data-renewal="">
                <span className="cv-ai" aria-hidden="true">
                  <CvIcon name="again" size={20} />
                </span>
                <div className="cv-at">
                  <h3>Renewal</h3>
                  <p>
                    The certificate lasts until {longDate(cert.expiresAt)}.
                    {data.reminderDays
                      ? ` We'll remind you ${data.reminderDays} days before it runs out.`
                      : ""}
                  </p>
                </div>
              </div>
            )}
            {data.followUps && data.followUps.length > 0 && (
              <div className="cv-arow" data-follow-ups="">
                <span className="cv-ai" aria-hidden="true">
                  <CvIcon name="practice" size={20} />
                </span>
                <div className="cv-at">
                  <h3>Follow-up questions</h3>
                  <p>
                    {`A few quick questions ${data.followUps.map((f) => `${f.after} on (${dayMonth(f.dueOn)})`).join(", ")}, to keep it fresh. Under 3 minutes each; they don't change your certificate.`}
                  </p>
                </div>
                {data.followUps[0]?.due && (
                  <Link to={`/learn/${courseId}/follow-up`} className="k-btn k-btn-pri k-btn-sm">
                    Answer them now
                  </Link>
                )}
              </div>
            )}
            {data.next && (
              <div className="cv-arow" data-next-course="">
                <span className="cv-ai" aria-hidden="true">
                  <CourseIcon icon={null} courseId={data.next.courseId} size={36} />
                </span>
                <div className="cv-at">
                  <h3>Next on your list: {data.next.title}</h3>
                  <p>
                    {data.next.overdue && <span className="late">Overdue. </span>}
                    {data.next.assigned ? "" : "A course you can choose. "}
                    {data.next.minutes
                      ? `About ${timeWords(data.next.minutes)}${data.next.started ? " left" : ""}.`
                      : ""}
                  </p>
                </div>
                <Link
                  to={`/learn/${data.next.courseId}`}
                  className="k-btn k-btn-pri k-btn-sm"
                  aria-label={`${data.next.started ? "Continue" : "Start"} ${data.next.title}`}
                  data-next-course-go=""
                >
                  {data.next.started ? "Continue" : "Start"}
                </Link>
              </div>
            )}
            {data.support && anyChannel(data.support) && (
              <div className="cv-arow">
                <span className="cv-ai" aria-hidden="true">
                  <CvIcon name="help" size={20} />
                </span>
                <div className="cv-at">
                  <h3>Questions about this course?</h3>
                  {data.support.requestsOn && <p>Use Help at the top of the page to ask us.</p>}
                  <SupportChannels c={data.support} compact />
                </div>
              </div>
            )}
          </div>
        </section>
      )}
      <div className="cv-cact">
        <Link to="/learning" className="k-btn k-btn-alt">
          <CvIcon name="back" size={20} />
          Back to Learning
        </Link>
      </div>
    </article>
  );
}
