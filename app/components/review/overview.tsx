import { type ReactNode, useEffect, useRef, useState } from "react";
import { Form, Link, useActionData, useNavigation } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { fileUrl } from "~/components/course-player";
import { CourseText } from "~/components/course-text";
import { OutcomeMapTable, outcomeMapSummary } from "~/components/outcome-map";
import { Term } from "~/components/term";

import { dueWords } from "~/config/course-model";
import { settingLines } from "~/config/course-settings";
import { courseTimeWords, timeWords } from "~/config/course-view";
import { examSummary } from "~/config/exam-engine";
import {
  type Anchor,
  ATTACH,
  BRIEF_LINES,
  type BriefField,
  cleanLink,
  sourceUseLabel,
} from "~/config/review-model";
import type { ReviewData } from "~/routes/admin/course-review";
import { CommentButton, FilePicker, Pins } from "./comments";
import { RvIcon } from "./icons";
import { placeKey } from "./places";

/**
 * The review's Overview (docs/features/course-reviews.md, "The Overview"): who asked for the review and by when,
 * what the round records in figures, the course's details and rules (each open to comment), the sources the round
 * was built from, and each round's report.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });

/** A small label on what changed since the round before: words, with a bar in the margin beside it. */
export function Changed({ since }: { since: number }) {
  return (
    <span className="rv-chgl" data-changed="">
      Changed since round {since}
    </span>
  );
}

/** A line that takes comments of its own: its pins and its Comment button, at the end of the line. */
function LineActs({ anchor, label }: { anchor: Anchor; label: string }) {
  return (
    <span className="rv-lacts">
      <Pins place={placeKey(anchor)} />
      <CommentButton anchor={anchor} label={label} />
    </span>
  );
}

export function Overview({
  data,
  changedPages,
  changedMinutes,
  earlier,
  changed,
  since,
  openComments,
  map,
}: {
  data: ReviewData;
  /** The course map, drawn under the figures (app/components/review/course-map.tsx). */
  map?: ReactNode;
  /** How many pages changed since the round before; null in a first round. */
  changedPages: number | null;
  /** The minutes the changed pages take, as far as they are known; null in a first round. */
  changedMinutes: { minutes: number; unknown: number } | null;
  /** The reviewer's own comments from earlier rounds, and how many have been resolved. */
  earlier: { total: number; resolved: number } | null;
  changed: { details: boolean; rules: boolean };
  /** The round before, which changes are measured from; null in a first round. */
  since: number | null;
  openComments: number;
}) {
  const { course, doc, round, lastRound, built, roundNumbers, me } = data;
  const d = doc.details;
  const items = doc.modules.flatMap((m) => m.items);
  const exam = items.find((i) => i.kind === "exam");
  // The lines that take a comment of their own (decision 0057), each under the heading the course home gives it
  // (decision 0096): Good to know, Learning outcomes, and the exam with the course's settings.
  const lineValue: Record<BriefField, string> = {
    audience: d.audience,
    prerequisites: d.prerequisites ?? "",
    why: d.why ?? "",
    length: [
      // What the course was asked to do: its target length, named as the target (decision 0083).
      d.durationMinutes ? `Target ${timeWords(d.durationMinutes)}` : "",
      d.level ? `${d.level[0]?.toUpperCase()}${d.level.slice(1)}` : "",
      d.cpdHours ? `${d.cpdHours} CPD ${d.cpdHours === 1 ? "hour" : "hours"}` : "",
    ]
      .filter(Boolean)
      .join(", "),
    test: exam?.kind === "exam" ? examSummary(exam) : "",
  };
  const line = (field: BriefField, where: string) => {
    const value = lineValue[field].trim();
    if (!value) return null;
    const label = BRIEF_LINES.find((b) => b.field === field)?.label ?? field;
    const anchor: Anchor = { kind: "brief", field };
    return (
      <div
        key={field}
        className={`rv-bline${field === "why" || field === "test" ? " w" : ""}`}
        data-commentable
        data-place={placeKey(anchor)}
      >
        <dt>{label}</dt>
        <dd>
          <span data-quotable="">{value}</span>
          <LineActs anchor={anchor} label={`${where}: ${label}`} />
        </dd>
      </div>
    );
  };
  const goodToKnow = (["audience", "prerequisites", "length"] as const).some((f) => lineValue[f].trim());
  const settings = settingLines(doc);
  const courseTime = courseTimeWords(doc);
  const reviewing = Boolean(round && me.isReviewer);
  return (
    <>
      {/* The course as the designer sees it on Design (agreed design): its home line, then its modules as cards.
          The designer's note for the round is in the left column, "Note from the designer". */}
      <div className="rv-home" data-review-ask="">
        <span className="rv-homei" aria-hidden="true">
          <CourseIcon icon={d.icon} courseId={course.id} size={40} />
        </span>
        <div className="min-w-0">
          <h1 className="rv-homet" id="page-title">
            {course.title}
          </h1>
          <p className="rv-homes">
            {[
              d.shortDescription || d.why || "",
              courseTime,
              d.audience ? `for ${d.audience.charAt(0).toLowerCase()}${d.audience.slice(1)}` : "",
              d.outcomes.length
                ? `${d.outcomes.length} ${d.outcomes.length === 1 ? "outcome" : "outcomes"}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {!round && (
            <p className="rv-homes" data-review-state="">
              {lastRound?.outcome === "changes"
                ? `Changes asked for in round ${lastRound.number}: ${plural(openComments, "comment")} open. It is sent for round ${lastRound.number + 1} from the course builder.`
                : lastRound?.outcome === "approved"
                  ? `Approved in round ${lastRound.number}. Earlier comments are kept here.`
                  : "This course is not in review. Comments from earlier rounds are kept here."}
            </p>
          )}
        </div>
      </div>
      {map}
      {data.canComment && (
        <p className="rv-tip">
          <b>To comment, press the Comment button beside anything.</b> Select words first to quote them.
        </p>
      )}

      <section
        className={`rv-sec${changed.details ? " rv-chg" : ""}`}
        data-commentable
        data-place="details"
        aria-labelledby="review-details"
        data-home=""
      >
        <div className="rv-sh">
          <h2 id="review-details">
            <Term text={"Course home"} />
          </h2>
          {changed.details && since !== null && <Changed since={since} />}
          <span className="rv-acts">
            <Pins place="details" />
            <CommentButton anchor={{ kind: "details" }} label="the course home" words />
          </span>
        </div>
        <p className="rv-sub">
          What learners read before they start, under the headings of Edit course home. A line with its own
          Comment button takes a comment of its own.
        </p>
        <h3 className="rv-h3">The course</h3>
        <dl className="rv-brief" data-quotable="">
          <div className="w">
            <dt>Title</dt>
            <dd>{d.title}</dd>
          </div>
          {d.shortDescription && (
            <div className="w">
              <dt>Summary</dt>
              <dd>{d.shortDescription}</dd>
            </div>
          )}
          {d.category && (
            <div>
              <dt>Category</dt>
              <dd>{d.category}</dd>
            </div>
          )}
        </dl>
        {d.imageKey && (
          <>
            <h3 className="rv-h3">Cover and icon</h3>
            <dl className="rv-brief">
              <div className="w">
                <dt>Cover picture</dt>
                <dd>
                  <img src={fileUrl(d.imageKey)} alt={d.imageAlt} className="rv-cover" />
                </dd>
              </div>
            </dl>
          </>
        )}
        {goodToKnow && (
          <>
            <h3 className="rv-h3">Good to know</h3>
            <dl className="rv-brief" data-brief="">
              {line("audience", "the course home")}
              {line("prerequisites", "the course home")}
              {line("length", "the course home")}
            </dl>
          </>
        )}
        {(d.code || d.description) && (
          <>
            <h3 className="rv-h3">Not shown to learners</h3>
            <dl className="rv-brief" data-quotable="">
              {d.code && (
                <div>
                  <dt>Course code</dt>
                  <dd>{d.code}</dd>
                </div>
              )}
              {d.description && (
                <div className="w">
                  <dt>Full description</dt>
                  <dd>
                    <CourseText text={d.description} />
                  </dd>
                </div>
              )}
            </dl>
          </>
        )}
      </section>

      {(data.outcomeMap.rows.length > 0 || lineValue.why.trim()) && (
        // The designer's Outcome map, under the same name (decision 0094): what the course is for, then each
        // outcome with what teaches it, the practice and the exam, and a comment of its own.
        <section className="rv-sec" aria-labelledby="review-outcomes" data-outcomes="">
          <div className="rv-sh">
            <h2 id="review-outcomes">Learning outcomes</h2>
          </div>
          {lineValue.why.trim() && (
            <dl className="rv-brief" data-brief="">
              {line("why", "the learning outcomes")}
            </dl>
          )}
          {data.outcomeMap.rows.length > 0 && (
            <>
              <p className="rv-sub" data-map-summary="">
                {outcomeMapSummary(data.outcomeMap, "")}
              </p>
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than a phone scrolls sideways in its own box, which the keyboard must reach. */}
              {/* biome-ignore lint/a11y/useSemanticElements: a named box that scrolls, not a set of form fields. */}
              <div className="rv-omap" role="group" aria-label="The outcome map" tabIndex={0}>
                <OutcomeMapTable
                  map={data.outcomeMap}
                  item={(it) => (
                    <Link to={`?at=${it.id}`}>
                      {it.title}
                      {it.module && <span className="k-omapwhere"> · {it.module}</span>}
                    </Link>
                  )}
                  rowProps={(r) => ({
                    "data-commentable": "",
                    "data-place": placeKey({ kind: "outcome", index: r.index }),
                  })}
                  rowActs={{
                    heading: "Comment",
                    cell: (r) => (
                      <LineActs
                        anchor={{ kind: "outcome", index: r.index }}
                        label={`outcome ${r.index + 1}`}
                      />
                    ),
                  }}
                />
              </div>
              {data.outcomeMap.untaught.length > 0 && (
                <p className="rv-sub" data-map-untaught="">
                  {data.outcomeMap.untaught.length === 1
                    ? "One item teaches"
                    : `${data.outcomeMap.untaught.length} items teach`}{" "}
                  no outcome: {data.outcomeMap.untaught.map((it) => it.title).join(", ")}.
                </p>
              )}
            </>
          )}
        </section>
      )}

      <section
        className={`rv-sec${changed.rules ? " rv-chg" : ""}`}
        data-commentable
        data-place="rules"
        aria-labelledby="review-rules"
      >
        <div className="rv-sh">
          <h2 id="review-rules">Settings</h2>
          {changed.rules && since !== null && <Changed since={since} />}
          <span className="rv-acts">
            <Pins place="rules" />
            <CommentButton anchor={{ kind: "rules" }} label="the settings" words />
          </span>
        </div>
        {/* The designer's Settings, line for line (decision 0096), then when it is due and who gets it. */}
        <dl className="rv-brief" data-quotable="" data-settings="">
          <div>
            <dt>Course size</dt>
            <dd>{settings.size}</dd>
          </div>
          <div>
            <dt>Order</dt>
            <dd>{settings.order}</dd>
          </div>
          <div>
            <dt>Complete when</dt>
            <dd>{settings.completion}</dd>
          </div>
          <div>
            <dt>Certificate</dt>
            <dd>{settings.certificate}</dd>
          </div>
          <div>
            <dt>New versions</dt>
            <dd>{settings.newVersion}</dd>
          </div>
          <div>
            <dt>Due and access</dt>
            <dd>{dueWords(doc)}</dd>
          </div>
          <div className="w">
            <dt>Who gets it</dt>
            <dd>
              {doc.access.visibility === "everyone"
                ? "Everyone can see it."
                : doc.access.visibility === "rule"
                  ? `Seen by people who meet a rule of ${doc.access.rule.conditions.length} condition(s).`
                  : `Seen by ${doc.access.groupIds.length} chosen group(s).`}{" "}
              {doc.access.selfEnrol ? "Learners can enrol themselves." : "Assigned by administrators."}
            </dd>
          </div>
        </dl>
        {lineValue.test.trim() && (
          <dl className="rv-brief" data-brief="">
            {line("test", "the settings")}
          </dl>
        )}
      </section>

      {built && (
        <section className="rv-sec" aria-labelledby="review-built" data-built-from="">
          <div className="rv-sh">
            <h2 id="review-built">Built from</h2>
          </div>
          <p className="rv-sub">
            {built.sources.length
              ? `Round ${built.round} was built from these versions of the course's sources.`
              : `No sources were recorded for round ${built.round}.`}
          </p>
          {built.sources.length > 0 && (
            <ul className="rv-rows">
              {built.sources.map((s) => {
                const anchor: Anchor = { kind: "source", sourceId: s.id, title: s.title };
                return (
                  <li key={s.id} className="rv-srow" data-commentable data-place={placeKey(anchor)}>
                    <span className="rv-pic" aria-hidden="true">
                      <RvIcon name="file" size={16} />
                    </span>
                    <span className="rv-nm">
                      <b>{s.title}</b>
                      <small>
                        {s.fileName ? `${s.fileName} · ` : ""}version {s.version}
                      </small>
                    </span>
                    {s.use && <span className="rv-use">{sourceUseLabel(s.use)}</span>}
                    <a
                      className="cv-tbtn"
                      href={`/admin/courses/${course.id}/sources/${s.id}/download?version=${s.version}`}
                      aria-label={`Download ${s.title}, version ${s.version}`}
                    >
                      Download
                    </a>
                    <LineActs anchor={anchor} label={`the source ${s.title}`} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <References data={data} reviewing={reviewing} />

      {roundNumbers.length > 0 && (
        <section className="rv-sec" aria-labelledby="review-reports">
          <div className="rv-sh">
            <h2 id="review-reports">Reports</h2>
          </div>
          <p className="rv-sub">Each round's comments, collated by where they were made.</p>
          <p className="rv-links">
            {roundNumbers.map((n) => (
              <Link key={n} className="cv-tbtn" to={`/admin/courses/${course.id}/review/report?round=${n}`}>
                Round {n} report
              </Link>
            ))}
          </p>
        </section>
      )}
    </>
  );
}

/**
 * The reviewers' own references (decision 0057): files, pictures and links that go to the designer with the decision.
 * A reviewer in the open round adds theirs here, and removes them while the round is open. Those from earlier rounds
 * stay listed, marked with their round, as the designer may still be working from them. Plain forms, so they work
 * without the page's scripts; what goes wrong is said beside the form it came from.
 */
function References({ data, reviewing }: { data: ReviewData; reviewing: boolean }) {
  const { course, references, me, round } = data;
  const nav = useNavigation();
  const answer = useActionData<{ message: string; error: boolean; at?: string }>();
  const busy = nav.state !== "idle" && nav.formData?.get("intent") === "reference";
  // Which of the two forms was used last: only its message shows.
  const [used, setUsed] = useState<"files" | "link" | null>(null);
  if (!reviewing && references.length === 0) return null;
  const href = (id: string) => `/admin/courses/${course.id}/review/files/${id}`;
  const said = (at: string) => (answer?.at === at ? answer : undefined);
  return (
    <section className="rv-sec" aria-labelledby="review-refs" data-references="">
      <div className="rv-sh">
        <h2 id="review-refs">{reviewing ? "Your references" : "Reviewers' references"}</h2>
      </div>
      <p className="rv-sub">
        {reviewing
          ? "Add anything the designer should work from: a standard, a photo from site, a link. They go to the designer with your decision."
          : "What the reviewers gave the designer to work from."}
      </p>
      {references.length > 0 ? (
        <ul className="rv-rows">
          {references.map((r) => (
            <li key={r.id} className="rv-srow" data-reference={r.kind}>
              <span className="rv-pic" aria-hidden="true">
                <RvIcon name={r.kind === "link" ? "link" : r.kind === "picture" ? "box" : "file"} size={16} />
              </span>
              <span className="rv-nm">
                {r.kind === "link" ? (
                  <a href={r.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow">
                    <b>{r.name}</b>
                    <span className="sr-only"> (link, opens in a new tab)</span>
                  </a>
                ) : (
                  <a
                    href={href(r.id)}
                    {...(r.kind === "picture"
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : { download: true })}
                  >
                    <b>{r.name}</b>
                    <span className="sr-only">
                      {r.kind === "picture" ? " (picture, opens in a new tab)" : " (download)"}
                    </span>
                  </a>
                )}
                <small>
                  {r.kind === "link" ? "Link" : r.kind === "picture" ? "Picture" : "File"} · from{" "}
                  {r.ownerId === me.id ? "you" : r.by}
                  {r.current ? "" : ` · round ${r.round}`}
                </small>
              </span>
              {round && r.current && r.ownerId === me.id && (
                <Form method="post" className="rv-inl">
                  <input type="hidden" name="intent" value="reference-remove" />
                  <input type="hidden" name="id" value={r.id} />
                  <button
                    type="submit"
                    className="cv-tbtn"
                    aria-label={`Remove ${r.name} from your references`}
                  >
                    Remove
                  </button>
                </Form>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rv-empty">No references yet.</p>
      )}
      {reviewing && (
        <div className="rv-refadd">
          <ReferenceFiles
            busy={busy}
            said={said("reference-files")}
            active={used !== "link"}
            onUse={() => setUsed("files")}
          />
          <ReferenceLink
            busy={busy}
            said={said("reference-link")}
            active={used !== "files"}
            onUse={() => setUsed("link")}
          />
        </div>
      )}
    </section>
  );
}

type Said = { message: string; error: boolean } | undefined;
/**
 * A reference form: the site's answer to it, whether it was the form used last (only its message shows), and what
 * to call when it is used.
 */
type FormProps = { busy: boolean; said: Said; active: boolean; onUse: () => void };

/** Files and pictures added as references: chosen with the site's own control, listed before they are added. */
function ReferenceFiles({ busy, said, active, onUse }: FormProps) {
  const [problem, setProblem] = useState("");
  const [count, setCount] = useState(0);
  const [batch, setBatch] = useState(0);
  // A new answer from the site replaces what was said here before; once files are added the list starts afresh.
  useEffect(() => {
    setProblem("");
    if (said && !said.error) setBatch((b) => b + 1);
  }, [said]);
  const message = problem || (said?.error ? said.message : "");
  return (
    <Form
      method="post"
      encType="multipart/form-data"
      className="rv-refform"
      preventScrollReset
      onSubmit={(e) => {
        onUse();
        if (count > 0) return;
        e.preventDefault();
        setProblem("Choose a file or picture first.");
      }}
    >
      <input type="hidden" name="intent" value="reference" />
      <FilePicker
        key={batch}
        id="reference-files"
        label="Choose files or pictures"
        max={ATTACH.references}
        tooMany={`You can add up to ${ATTACH.references} references to a round, so only the first ${ATTACH.references} were kept.`}
        onChange={(n) => {
          setCount(n);
          if (n) setProblem("");
        }}
      />
      {active && message && (
        <p role="alert" className="rv-err" data-reference-error="">
          {message}
        </p>
      )}
      <button type="submit" className="cv-tbtn" disabled={busy}>
        Add
      </button>
    </Form>
  );
}

/**
 * A link added as a reference: its address and what it is (the fields `link_url` and `link_name`). An address that
 * is not one is said beside the box, and what was typed stays so it can be put right.
 */
function ReferenceLink({ busy, said, active, onUse }: FormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [problem, setProblem] = useState("");
  // Only the message for the form last used shows.
  const shown = active ? problem : "";
  // Emptied once the link has been added; kept, with the reason, when it was not.
  useEffect(() => {
    if (!said) return;
    if (said.error) {
      setProblem(said.message);
      form.current?.querySelector<HTMLInputElement>("#reference-link")?.focus();
    } else {
      setProblem("");
      form.current?.reset();
    }
  }, [said]);
  return (
    <Form
      ref={form}
      method="post"
      className="rv-refform rv-reflink"
      preventScrollReset
      onSubmit={(e) => {
        onUse();
        const typed = String(new FormData(e.currentTarget).get("link_url") ?? "");
        const why = !typed.trim()
          ? "Type the link's web address first."
          : !cleanLink(typed)
            ? "A link must be a web address, such as https://example.org/page."
            : "";
        if (!why) return;
        e.preventDefault();
        setProblem(why);
        e.currentTarget.querySelector<HTMLInputElement>("#reference-link")?.focus();
      }}
    >
      <input type="hidden" name="intent" value="reference" />
      <div className="rv-fld">
        <label htmlFor="reference-link">Add a link</label>
        <input
          id="reference-link"
          name="link_url"
          className="k-field"
          type="text"
          inputMode="url"
          placeholder="https://"
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown ? "reference-link-error" : undefined}
          onInput={() => setProblem("")}
        />
      </div>
      {shown && (
        <p role="alert" className="rv-err" id="reference-link-error" data-reference-error="">
          {shown}
        </p>
      )}
      <div className="rv-fld">
        <label htmlFor="reference-link-name">What it is (optional)</label>
        <input id="reference-link-name" name="link_name" className="k-field" type="text" maxLength={200} />
      </div>
      <button type="submit" className="cv-tbtn" disabled={busy}>
        Add the link
      </button>
    </Form>
  );
}
