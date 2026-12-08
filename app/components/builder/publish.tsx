import { useState } from "react";
import { Link } from "react-router";
import { CourseIcon } from "~/components/course-art";
import { HelpHint } from "~/components/help-hint";
import { RuleEditor } from "~/components/rule-editor";
import { Term } from "~/components/term";

import { whatsNew } from "~/config/course-compare";
import { type Course, rulesSummary } from "~/config/course-model";
import { courseTimeWords } from "~/config/course-view";
import { BuyLinks } from "~/integrations/payments/points";
import { numberOrNull, useBuilder } from "./context";
import { DesignPanel } from "./design-panel";
import { Field, Sec, SetRow, Work } from "./frame";
import { BIcon } from "./icons";

/**
 * Publish (docs/features/course-builder.md, "Publish"): a summary of what is about to go out, who gets it, how it
 * is completed and what it gives, and the one action that publishes it. The action is held back, with the reason,
 * until the readiness list is clear and the reviewers have approved the course.
 */

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });

/**
 * What publishing does, a line at a time, each with whether it is as it should be. Who can see the course is not,
 * while it is for chosen groups and none is chosen, or for a rule with no condition: nobody could see it, so that
 * line is never ticked.
 */
export function whenPublished(doc: Course, next: number): { line: string; ok: boolean }[] {
  const a = doc.access;
  const groups = a.groupIds.length;
  const who =
    a.visibility === "everyone"
      ? { line: "Everyone signed in can see it.", ok: true }
      : a.visibility === "groups"
        ? groups > 0
          ? { line: `${groups} ${groups === 1 ? "group" : "groups"} can see it.`, ok: true }
          : {
              line: "No one can see this course yet. Choose groups, or make the course visible to everyone.",
              ok: false,
            }
        : a.rule.conditions.length > 0
          ? { line: "People who meet the rule can see it.", ok: true }
          : { line: "No one can see this course yet. The visibility rule has no condition.", ok: false };
  return [
    {
      line: `Version ${next} will be locked. Later edits create a new draft, which must be reviewed before it is published.`,
      ok: true,
    },
    {
      line:
        doc.rules.newVersion === "stay"
          ? "People already taking the course keep the version they started."
          : "People already taking the course move to the new version between modules.",
      ok: true,
    },
    who,
    { line: "You can archive the course at any time. Learner records are kept.", ok: true },
  ];
}

export function PublishStage() {
  const b = useBuilder();
  const { doc, update, editable, data, courseId } = b;
  const course = data.course;
  const [filter, setFilter] = useState("");
  const r = doc.rules;
  const a = doc.access;
  const d = doc.details;
  const setRules = (patch: Partial<Course["rules"]>) =>
    update((c) => ({ ...c, rules: { ...c.rules, ...patch } }));
  const setAccess = (patch: Partial<Course["access"]>) =>
    update((c) => ({ ...c, access: { ...c.access, ...patch } }));
  const shown = data.groups.filter((g) => g.name.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  const all = doc.modules.flatMap((m) => m.items);
  const exam = all.find((i) => i.kind === "exam");
  const drawn = exam?.kind === "exam" ? exam.plan.reduce((n, row) => n + row.count, 0) : 0;
  const open = b.checks.filter((c) => !c.ok).length;
  const next = (course.publishedVersion ?? 0) + 1;
  const saved = b.saveStatus.kind === "saved";
  // The site's rule decides (decision 0075): its reason, worked out on the server, or what is left to fix.
  const why = course.isTemplate
    ? "Templates cannot be published. Create a course from the template instead."
    : course.publishOpen
      ? course.state === "draft" && open > 0
        ? `${open} ${open === 1 ? "thing" : "things"} to fix in Review`
        : ""
      : course.state !== "approved" && open > 0
        ? `${open} ${open === 1 ? "thing" : "things"} to fix in Review`
        : course.publishWhy;
  const latestRound = data.feedback?.latest;
  const signoffBrief = data.reviewRule === "signoff" ? (latestRound?.approverBrief ?? "").trim() : "";
  const approverName = data.reviewers.find((r) => r.id === latestRound?.approverId)?.name;
  const facts = [
    // The course's one time, as learners are told it (decision 0083).
    courseTimeWords(doc),
    `${doc.modules.length} ${doc.modules.length === 1 ? "module" : "modules"}`,
    `${all.length} ${all.length === 1 ? "item" : "items"}`,
    // The exam by its title, then how many questions it draws: "Final check: safe lifting, an exam of 2 questions".
    exam
      ? `${exam.title ? `${exam.title}, an exam` : "an exam"} of ${drawn} ${drawn === 1 ? "question" : "questions"}`
      : "",
  ].filter(Boolean);

  return (
    // One column, as agreed (decision 0075's design): the sign-off brief, why publishing is locked if it is, who
    // gets the course and what publishing does.
    <Work
      toolbar={false}
      // The Design screen's tabs beside it (decision 0076); Checks starts with what publishing does.
      panel={
        <DesignPanel
          at="publish"
          lead={
            <section aria-label="When you publish" data-when-publish="">
              <h3 className="b-pt b-pb">When you publish</h3>
              <div className="b-pb">
                {whenPublished(doc, next).map(({ line, ok }) => (
                  <div key={line} className={`b-rule${ok ? "" : " no"}`} data-publish-line={ok ? "" : "fix"}>
                    <BIcon name={ok ? "done" : "warn"} size={16} />
                    <span>{line}</span>
                  </div>
                ))}
              </div>
              <div className="b-pb">
                <h3 className="b-pt">The rules in a sentence</h3>
                <p className="b-note" data-rules-summary="">
                  {rulesSummary(doc)}
                </p>
              </div>
            </section>
          }
        />
      }
    >
      <span hidden data-one-column="" />
      {signoffBrief && (
        <section className="b-grp b-flush pb-brief" aria-labelledby="publish-brief-h" data-signoff-brief="">
          <div className="b-sec">
            <h2 className="b-h" id="publish-brief-h">
              Sign-off brief{approverName ? ` for ${approverName}` : ""}
            </h2>
            <p className="b-p pb-pre">{signoffBrief}</p>
            <p className="b-hint">
              Written by the designer for the final approver to read before signing off.
            </p>
          </div>
        </section>
      )}
      {why && !course.isTemplate && (
        <p className="b-banner pb-locked" data-publish-locked="">
          <BIcon name="lock" size={16} />
          <span>
            <strong>Publishing is locked</strong>
            <br />
            <span id="publish-why" data-publish-blocked="">
              {why}
            </span>
          </span>
        </p>
      )}
      <section className="b-grp b-flush" id="publish-summary" aria-labelledby="publish-summary-h">
        <div className="b-sec">
          <div className="b-sum">
            <CourseIcon icon={d.icon} courseId={courseId} size={76} />
            <div>
              <h2 className="b-h" id="publish-summary-h" style={{ fontSize: "1.25rem" }}>
                {d.title || "Untitled course"}
              </h2>
              <p className="b-p">
                {course.isTemplate ? "Template" : `Version ${next}`} · {facts.join(" · ")}
              </p>
              {course.publishedVersion !== null && (
                <p className="b-p">
                  <span className="b-tag ok">Live: version {course.publishedVersion}</span>
                  {course.archived && <span className="b-tag"> Archived</span>}
                </p>
              )}
            </div>
          </div>
        </div>
        <div className="b-go">
          {why ? (
            // A course's reason is in Publishing is locked, above; a template's is here.
            course.isTemplate && (
              <span className="b-tag warn" id="publish-why" data-publish-blocked="">
                {why}
              </span>
            )
          ) : (
            // With no review needed (decision 0075) a draft is published once its checks are done: nobody approved it.
            <span className="b-tag ok" data-publish-open="">
              {course.state === "approved" ? "Approved by the reviewers" : "Ready to publish"}
            </span>
          )}
          {!course.isTemplate && open > 0 && (
            <button type="button" className="k-pill" onClick={() => b.go({ stage: "review" })}>
              Open Review
            </button>
          )}
          <span style={{ flex: 1 }} />
          {course.isTemplate
            ? data.canManage && (
                <b.act.Form method="post">
                  <input type="hidden" name="intent" value="use" />
                  <button type="submit" className="k-btn k-btn-pri">
                    New course from this template
                  </button>
                </b.act.Form>
              )
            : data.canManage && (
                // Publish version n is the stage's main button, in the top bar; it sends this form.
                <b.act.Form method="post" id="publish-form" hidden>
                  <input type="hidden" name="intent" value="publish" />
                </b.act.Form>
              )}
        </div>
      </section>

      {data.live && !course.isTemplate && <WhatsNew />}

      <Sec id="publish-who" title="Who gets it">
        <SetRow id="s-vis" label="Who can see it">
          <select
            id="s-vis"
            value={a.visibility}
            disabled={!editable}
            onChange={(e) => setAccess({ visibility: e.target.value as Course["access"]["visibility"] })}
          >
            <option value="groups">Chosen groups</option>
            <option value="everyone">Everyone</option>
            <option value="rule">People who meet a rule</option>
          </select>
        </SetRow>
        {a.visibility === "rule" && (
          <div className="b-legacy" style={{ padding: "6px 0 12px" }}>
            <RuleEditor
              courseId={courseId}
              rule={a.rule}
              fields={data.fields}
              groups={data.groups}
              editable={editable}
              onChange={(rule) => setAccess({ rule })}
            />
          </div>
        )}
        {a.visibility === "groups" && (
          <fieldset className="b-groups">
            <legend className="b-l">Groups ({a.groupIds.length} chosen)</legend>
            <input
              aria-label="Find a group"
              placeholder="Find a group"
              className="k-field"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <div className="b-grouplist">
              {shown.length === 0 && (
                <p className="b-hint">
                  <Term text={"No groups yet. Add groups on the Groups page."} />
                </p>
              )}
              {shown.map((g) => (
                <label key={g.id}>
                  <input
                    type="checkbox"
                    className="k-check"
                    disabled={!editable}
                    checked={a.groupIds.includes(g.id)}
                    onChange={(e) =>
                      setAccess({
                        groupIds: e.target.checked
                          ? [...a.groupIds, g.id]
                          : a.groupIds.filter((x) => x !== g.id),
                      })
                    }
                  />
                  {g.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <SetRow
          id="s-self"
          label="Enrolling themselves"
          note={<Term text={"Learners may enrol themselves from the catalogue"} />}
        >
          <input
            id="s-self"
            type="checkbox"
            className="k-switch"
            disabled={!editable}
            checked={a.selfEnrol}
            onChange={(e) => setAccess({ selfEnrol: e.target.checked })}
          />
        </SetRow>
        <SetRow id="s-leave" label="Leaving" note={<Term text={"Learners may leave the course"} />}>
          <input
            id="s-leave"
            type="checkbox"
            className="k-switch"
            disabled={!editable}
            checked={a.canLeave}
            onChange={(e) => setAccess({ canLeave: e.target.checked })}
          />
        </SetRow>
        <SetRow id="s-due" label="Due">
          <select
            id="s-due"
            value={r.dueKind}
            disabled={!editable}
            onChange={(e) =>
              setRules({
                dueKind: e.target.value as Course["rules"]["dueKind"],
                dueDays: e.target.value === "days" ? (r.dueDays ?? 30) : r.dueDays,
              })
            }
          >
            <option value="none">No due date</option>
            <option value="days">A number of days after enrolment</option>
            <option value="date">On a date</option>
          </select>
        </SetRow>
        {r.dueKind === "days" && (
          <SetRow id="s-days" label="Days after enrolment">
            <input
              id="s-days"
              type="number"
              min={1}
              value={r.dueDays ?? ""}
              disabled={!editable}
              onChange={(e) => setRules({ dueDays: numberOrNull(e.target.value) })}
            />
          </SetRow>
        )}
        {r.dueKind === "date" && (
          <SetRow id="s-date" label="Due date">
            <input
              id="s-date"
              type="date"
              value={r.dueDate}
              disabled={!editable}
              onChange={(e) => setRules({ dueDate: e.target.value })}
            />
          </SetRow>
        )}
        <SetRow
          id="s-access"
          label="Access ends (days after enrolment)"
          note="Leave blank for unlimited access."
        >
          <input
            id="s-access"
            type="number"
            min={1}
            value={r.accessDays ?? ""}
            disabled={!editable}
            onChange={(e) => setRules({ accessDays: numberOrNull(e.target.value) })}
          />
        </SetRow>
        {!course.isTemplate && (
          <div className="b-send">
            <Link className="k-btn k-btn-alt" to={`/admin/courses/${courseId}/learners`}>
              <BIcon name="people" size={16} />
              Learners and enrolment
            </Link>
          </div>
        )}
        <p className="b-hint" style={{ marginTop: 8 }} data-settings-moved="">
          Completion rules, the certificate{data.price ? " and the price" : ""} are set on the Design screen,
          under Settings.{" "}
          <button type="button" className="b-lnk" onClick={() => b.go({ stage: "outline" })}>
            Open Design
          </button>
        </p>
      </Sec>

      {data.price?.price && <BuyLinks card={data.price} />}

      {data.versions.length > 0 && (
        <Sec id="publish-versions" title="Published versions" help={<HelpHint id="builder.versions" />}>
          <ul className="b-versions">
            {data.versions.map((v) => (
              <li key={v.version} className="b-set">
                <div className="b-t">
                  <b>Version {v.version}</b>
                  <span className="b-d">Published {day(v.publishedAt)}</span>
                </div>
                <a className="k-pill" href={`/learn/${courseId}?preview=${v.version}`}>
                  View<span className="sr-only"> version {v.version}</span>
                </a>
                {course.state === "draft" && data.canManage && (
                  <b.act.Form method="post">
                    <input type="hidden" name="intent" value="restore-version" />
                    <input type="hidden" name="version" value={v.version} />
                    <button type="submit" className="k-pill" disabled={!saved}>
                      Restore<span className="sr-only"> version {v.version} as the draft</span>
                    </button>
                  </b.act.Form>
                )}
              </li>
            ))}
          </ul>
        </Sec>
      )}
    </Work>
  );
}

/**
 * The "What's new" note (docs/features/course-builder.md, "Versions and Compare"): made from Compare's list of
 * changes since the live version, and changed here if wanted. It is sent with Publish and kept with the version.
 */
function WhatsNew() {
  const b = useBuilder();
  const made = whatsNew(b.changes);
  const [note, setNote] = useState<string | null>(null);
  const live = b.data.live?.version;
  return (
    <Sec id="publish-new" title="What's new">
      <div className="b-sec b-sectop">
        <Field
          id="publish-notes"
          label={`What's new since version ${live}`}
          hint="Generated from the list of changes. You can edit the note. The note is saved with the published version."
        >
          <textarea
            id="publish-notes"
            name="notes"
            form="publish-form"
            className="k-field b-ta"
            rows={Math.min(10, Math.max(3, (note ?? made).split("\n").length + 1))}
            maxLength={4000}
            value={note ?? made}
            disabled={!b.data.canManage}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {b.changes.length > 0 && (
          <button type="button" className="k-pill" onClick={() => b.setComparing(true)}>
            Open Compare
          </button>
        )}
      </div>
    </Sec>
  );
}
