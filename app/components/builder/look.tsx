import { useMemo, useRef, useState } from "react";
import { AddonLookEdit, useAddonCourseParts } from "~/components/addon-course";
import { useIconFor } from "~/components/brand-context";
import { CourseCover, CourseIcon } from "~/components/course-art";
import { CatalogueCard } from "~/components/course-card";
import { fileUrl } from "~/components/course-player";
import { HelpHint } from "~/components/help-hint";
import { findEntry } from "~/config/catalogue";
import {
  backgroundOf,
  type CourseIconData,
  checkIcon,
  checkIconAgainstOthers,
  hasProblems,
  ICON_BACKGROUNDS,
  ICON_PICTURES,
  pictureOf,
} from "~/config/course-icon";
import type { Course } from "~/config/course-model";
import { courseTime } from "~/config/course-view";
import { WORDING, wordingAdvice } from "~/config/course-wording";
import { COURSE_PICTURE_WORDS } from "~/config/picture-rules";
import { DraftCard } from "./claude-panel";
import { useBuilder } from "./context";
import { Field, Sec } from "./frame";
import { BIcon } from "./icons";
import { UploadField, uploadIcon } from "./uploads";

/**
 * Cover and icon (docs/features/course-builder.md, "Cover and icon"; docs/features/learner-design.md, sections 2 to
 * 4), opened from the course home on the Design screen: the course's icon (automatic, drawn by Claude, or a picture
 * on a colour), its cover and the course picture, each shown beside as learners will see it. A choice of icon with a
 * problem is shown but not saved.
 */

const GUIDELINES = [
  "One symbol and nothing else",
  "The symbol fills about half the tile",
  "White on one rich colour",
  "Still clear at the smallest size",
  "No words or numbers",
  "Not already used by another course",
];

/** The job that asks Claude for three icons to choose between, as the Claude panel offers it. */
const ICON_JOB = { stage: "look", action: "Draw three icons to choose from", where: "The icon and cover" };

export function LookFields() {
  const b = useBuilder();
  const { doc, update, editable, courseId, data } = b;
  const d = doc.details;
  const saved = d.icon;
  const cover = d.cover;
  /** A choice that has a problem: shown with what is wrong, and kept out of the course until it is fixed. */
  const [unsaved, setUnsaved] = useState<CourseIconData | null>(null);
  const iconOf = useIconFor();
  const shown = useMemo(() => unsaved ?? iconOf(saved, courseId), [unsaved, saved, courseId, iconOf]);
  const chosen = unsaved !== null || saved !== null;
  const picture = useMemo(() => pictureOf(shown), [shown]);
  const background = backgroundOf(shown);
  const findings = useMemo(
    () => (chosen ? [...checkIcon(shown), ...checkIconAgainstOthers(shown, data.otherIcons)] : []),
    [chosen, shown, data.otherIcons],
  );
  const set = (patch: Partial<Course["details"]>, key: string) =>
    update((c) => ({ ...c, details: { ...c.details, ...patch } }), key);
  const choose = (next: CourseIconData) => {
    if (hasProblems(checkIcon(next))) {
      setUnsaved(next);
      return;
    }
    setUnsaved(null);
    set({ icon: next }, "icon");
  };
  const automatic = () => {
    setUnsaved(null);
    set({ icon: null }, "");
  };
  // Upload your own (decision 0078): a PNG is kept as a file and drawn on the colours; an SVG's shapes are taken
  // from it on the server, in the icon's one colour, and checked like any other picture.
  const own = useRef<HTMLInputElement>(null);
  const [ownSaid, setOwnSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const uploadOwn = async (file: File | undefined) => {
    if (!file) return;
    setOwnSaid({ text: `Uploading ${file.name}…`, bad: false });
    const r = await uploadIcon(courseId, file);
    if (own.current) own.current.value = "";
    if (!r.ok) {
      setOwnSaid({ text: r.message, bad: true });
      return;
    }
    // Your own icon replaces Claude's three: the request for them is taken back, so only one way is chosen.
    if (asked) void b.claude.remove(asked.id);
    if (r.key) {
      b.nameFile(r.key, file.name);
      b.addMedia({
        key: r.key,
        kind: "icon",
        name: file.name,
        size: file.size,
        uploadedAt: new Date().toISOString(),
      });
      choose({ from: shown.from, to: shown.to, art: "", imageKey: r.key });
      setOwnSaid({ text: `${file.name} is the icon now, on the background colour below.`, bad: false });
    } else if (r.art) {
      choose({ from: shown.from, to: shown.to, art: r.art });
      setOwnSaid({
        text: `The shapes of ${file.name} are the icon now, in white on the background colour below. Check them against the guidelines.`,
        bad: false,
      });
    }
  };
  // A new background keeps an uploaded picture.
  const keepPicture = shown.imageKey ? { imageKey: shown.imageKey } : {};
  const advice = wordingAdvice({
    title: d.title,
    shortName: d.shortName,
    summary: d.shortDescription,
    outcomes: d.outcomes,
    audience: d.audience,
    category: d.category,
  }).filter((a) => a.field === "shortName");
  const category = findEntry(data.catalogue.categories, d.category)?.name ?? "";
  // Parts of the look that add-ons add (docs/features/add-ons.md, the `course.look` place), kept with the course.
  const addonLooks = useAddonCourseParts().looks;
  const looks = doc.looks ?? [];
  const lookOf = (addon: string, key: string) => looks.find((l) => l.addon === addon && l.key === key);
  const setLook = (addon: string, key: string, data: Record<string, unknown> | null) =>
    update((c) => {
      const rest = (c.looks ?? []).filter((l) => !(l.addon === addon && l.key === key));
      const next = data ? [...rest, { addon, key, data }] : rest;
      const { looks: _old, ...without } = c;
      return next.length ? { ...c, looks: next } : without;
    }, `look-${addon}-${key}`);
  const gone = looks.filter((l) => !addonLooks.some((p) => p.addon === l.addon && p.key === l.key));
  const lookId = (addon: string, key: string) => `look-addon-${addon.replace("/", "-")}-${key}`;

  // Claude's three icons, where Claude is connected to the builder: asked for with the other requests, and kept here.
  const claude = b.claude.state;
  const asked = claude?.jobs.find((j) => j.stage === ICON_JOB.stage && j.action === ICON_JOB.action);
  const iconDrafts = (claude?.drafts ?? []).filter((x) => x.kind === "icon");
  // Why Claude cannot draw them here, in words; empty when it can.
  const claudeOff =
    claude?.connection.state === "switched-off"
      ? "Not available: Claude connections are off on this site"
      : claude?.connection.state === "not-allowed"
        ? "Not available: your role cannot connect Claude"
        : "";

  return (
    <div className="b-lookpop">
      <div className="b-lookmain">
        <Sec
          id="look-icon"
          title="Icon"
          help={<HelpHint id="builder.icon" />}
          lead="One symbol on one colour. The icon represents the course on the Learning page, the Catalogue, the Record and the certificate. The cover is generated from the icon."
        >
          <div className="b-iways">
            <button
              type="button"
              className="b-iway"
              aria-pressed={!chosen}
              disabled={!editable}
              onClick={automatic}
              id="icon-automatic"
            >
              <CourseIcon icon={null} courseId={courseId} size={28} />
              <span>
                <b>Automatic</b>
                <span>From the title and colour</span>
              </span>
            </button>
            {claude && (
              <button
                type="button"
                className="b-iway"
                aria-pressed={claudeOff ? undefined : Boolean(asked)}
                disabled={!editable || b.claude.busy !== "" || claudeOff !== ""}
                onClick={() => void (asked ? b.claude.remove(asked.id) : b.claude.add(ICON_JOB))}
                id="icon-claude"
              >
                <BIcon name="spark" size={20} />
                <span>
                  <b>Claude draws three</b>
                  <span>
                    {claudeOff ||
                      (asked
                        ? "Requested. Sent to Claude with your other requests."
                        : "You pick one to keep")}
                  </span>
                </span>
              </button>
            )}
            <button
              type="button"
              className="b-iway"
              aria-pressed={Boolean(shown.imageKey) && chosen}
              aria-describedby="icon-own-rules"
              disabled={!editable}
              onClick={() => own.current?.click()}
              id="icon-own"
            >
              <BIcon name="up" size={20} />
              <span>
                <b>Upload your own</b>
                <span id="icon-own-rules">
                  SVG or PNG · square · at least 256 × 256 · plain or see-through background · up to 1 MB
                </span>
              </span>
            </button>
            <input
              ref={own}
              type="file"
              accept=".svg,.png,image/svg+xml,image/png"
              className="sr-only"
              tabIndex={-1}
              aria-label="Your own icon (SVG or PNG)"
              data-icon-file=""
              onChange={(e) => void uploadOwn(e.target.files?.[0])}
            />
          </div>
          {ownSaid && (
            <p
              className={ownSaid.bad ? "b-msg-bad" : "b-note"}
              role={ownSaid.bad ? "alert" : "status"}
              data-icon-own=""
            >
              {ownSaid.text}
            </p>
          )}
          {iconDrafts.length > 0 && (
            <div className="b-thread" data-icon-drafts="">
              {iconDrafts.map((x) => (
                <DraftCard key={x.id} draft={x} claude={b.claude} editable={editable} />
              ))}
            </div>
          )}
          <div className="b-icon">
            <div className="b-iconl">
              <div className="b-big">
                <CourseIcon icon={shown} courseId={courseId} size={148} />
              </div>
            </div>
            <div className="b-iconr">
              <p className="b-note" data-icon-state="">
                {!chosen
                  ? "This course uses an automatic icon. Choose an icon to replace the automatic one."
                  : shown.imageKey
                    ? `Your own picture on ${background ? background.label.toLowerCase() : "your own colours"}.`
                    : picture
                      ? `${picture.label} on ${background ? background.label.toLowerCase() : "your own colours"}.`
                      : "Drawn for this course. Choosing a picture below replaces this icon."}
              </p>
              <fieldset className="b-pick" disabled={!editable}>
                <legend className="b-l">Background colour</legend>
                <div className="b-sws">
                  {ICON_BACKGROUNDS.map((bg) => (
                    <label key={bg.id} className="b-colw" title={bg.label}>
                      <input
                        type="radio"
                        name="c-icon-background"
                        className="sr-only"
                        checked={background?.id === bg.id}
                        onChange={() => choose({ from: bg.from, to: bg.to, art: shown.art, ...keepPicture })}
                      />
                      <span
                        className={`b-col${background?.id === bg.id ? " on" : ""}`}
                        style={{ background: `linear-gradient(180deg, ${bg.from}, ${bg.to})` }}
                      />
                      <span className="sr-only">{bg.label}</span>
                    </label>
                  ))}
                </div>
                <div className="b-own">
                  <span>Or your own colours:</span>
                  <label>
                    top
                    <input
                      type="color"
                      aria-label="Your own colour, top"
                      value={shown.from.toLowerCase()}
                      onChange={(e) =>
                        choose({ from: e.target.value, to: shown.to, art: shown.art, ...keepPicture })
                      }
                    />
                  </label>
                  <label>
                    bottom
                    <input
                      type="color"
                      aria-label="Your own colour, bottom"
                      value={shown.to.toLowerCase()}
                      onChange={(e) =>
                        choose({ from: shown.from, to: e.target.value, art: shown.art, ...keepPicture })
                      }
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset className="b-pick" disabled={!editable}>
                <legend className="b-l">Picture</legend>
                <div className="b-syms">
                  {ICON_PICTURES.map((p) => (
                    <label key={p.id} className="b-symw" title={p.label}>
                      <input
                        type="radio"
                        name="c-icon-picture"
                        className="sr-only"
                        checked={picture?.id === p.id}
                        onChange={() => choose({ from: shown.from, to: shown.to, art: p.art })}
                      />
                      <span className={`b-sym${picture?.id === p.id ? " on" : ""}`}>
                        {/* The built-in pictures are fixed drawings in this codebase, never from people's input. */}
                        <svg
                          viewBox="0 0 512 512"
                          aria-hidden="true"
                          focusable="false"
                          // biome-ignore lint/security/noDangerouslySetInnerHtml: fixed icon drawings
                          dangerouslySetInnerHTML={{ __html: p.art }}
                        />
                      </span>
                      <span className="sr-only">{p.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </div>
          {unsaved && (
            <p role="alert" className="b-msg-bad" style={{ marginTop: 12 }}>
              Icon not saved. The course keeps the previous icon until the problem is fixed.
            </p>
          )}
          {unsaved && (
            <ul className="b-findings" aria-label="Problems with this choice" style={{ marginTop: 8 }}>
              {findings
                .filter((f) => f.level === "problem")
                .map((f) => (
                  <li key={f.text} className="b-rule bad">
                    <BIcon name="info" size={16} />
                    <span>
                      <strong>Problem:</strong> {f.text} {f.fix}
                    </span>
                  </li>
                ))}
            </ul>
          )}
          {editable && saved && (
            <div className="b-send">
              <button type="button" className="k-btn k-btn-alt" onClick={automatic}>
                Use the automatic icon
              </button>
            </div>
          )}
        </Sec>

        <Sec
          id="look-cover"
          title="Cover picture"
          lead="The large picture on the catalogue card and the course home."
        >
          <div className="b-coverrow">
            <div className="b-coverbox" data-cover-preview="">
              <CourseCover cover={cover} icon={shown} courseId={courseId} />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <p className="b-note">{cover ? "Drawn for this course." : "Generated from the icon."}</p>
              {editable && cover && (
                <div className="b-send">
                  <button type="button" className="k-btn k-btn-alt" onClick={() => set({ cover: null }, "")}>
                    Use the cover made from the icon
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="b-listimg">
            {d.imageKey && <img src={fileUrl(d.imageKey)} alt={d.imageAlt} />}
            <UploadField
              id="c-image"
              text="Course picture (optional)"
              help={`${COURSE_PICTURE_WORDS} Shown to reviewers only. Learners see the icon and cover.`}
              kind="image"
              use="cover"
              courseId={courseId}
              editable={editable}
              current={d.imageKey ? (b.fileName(d.imageKey) ?? "A picture is in use") : ""}
              onUploaded={(k, n) => {
                b.nameFile(k, n);
                // It joins the library at once, as a file uploaded on a page does.
                b.addMedia({ key: k, kind: "image", name: n, size: 0, uploadedAt: new Date().toISOString() });
                set({ imageKey: k }, "");
              }}
            />
            <Field id="c-alt" label="Alt text">
              <input
                id="c-alt"
                className="k-field"
                value={d.imageAlt}
                disabled={!editable}
                maxLength={300}
                onChange={(e) => set({ imageAlt: e.target.value }, "alt")}
              />
            </Field>
          </div>
        </Sec>
        {addonLooks.map((p) => (
          <Sec
            key={lookId(p.addon, p.key)}
            id={lookId(p.addon, p.key)}
            title={p.label}
            lead={`Added by ${p.name}.`}
          >
            <AddonLookEdit
              part={p}
              look={lookOf(p.addon, p.key)}
              disabled={!editable}
              onChange={(data) => setLook(p.addon, p.key, data)}
            />
          </Sec>
        ))}
        {gone.length > 0 && (
          <Sec id="look-addons-gone" title="From add-ons not available here">
            <ul className="b-addongone">
              {gone.map((l) => (
                <li key={`${l.addon}:${l.key}`} data-addon-look-gone={`${l.addon}:${l.key}`}>
                  <span>
                    Kept with the course from {l.addon} ({l.key}), which is not available on this site.
                    Nothing of it is shown to learners.
                  </span>
                  {editable && (
                    <button
                      type="button"
                      className="k-btn k-btn-alt k-btn-sm"
                      onClick={() => setLook(l.addon, l.key, null)}
                    >
                      Remove it
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Sec>
        )}
      </div>

      <div className="b-lookside" id="look-card">
        <h3 className="b-rh">Preview</h3>
        <div className="b-cardprev" inert data-card-preview="">
          <CatalogueCard
            course={{
              courseId,
              title: d.title || "Untitled course",
              summary: d.shortDescription,
              category,
              icon: shown,
              cover,
              // The course's time as the Catalogue gives it, never its target length.
              minutes: courseTime(doc),
              parts: doc.modules.length,
              certificate: doc.rules.certificate === "standard",
              cpdHours: d.cpdHours,
              standing: "can-enrol",
              about: "#",
              href: "#",
            }}
          />
        </div>
        <p className="b-hint">The card in the Catalogue.</p>
        <div
          role="img"
          aria-label="The icon as learners see it, at three sizes, with the ring 40% full"
          className="b-sizes"
          data-icon-preview=""
        >
          <div>
            <CourseIcon icon={shown} courseId={courseId} size={72} percent={40} />
            Learning
          </div>
          <div>
            <CourseIcon icon={shown} courseId={courseId} size={44} percent={40} />
            Lists
          </div>
          <div>
            <CourseIcon icon={shown} courseId={courseId} size={28} percent={40} />
            Smallest
          </div>
        </div>
        <Field
          id="l-shortname"
          label="Short name (optional)"
          count={`${d.shortName.length} of ${WORDING.shortName}`}
          hint="Shown under the course icon on the Learning page."
          advice={advice}
        >
          <input
            id="l-shortname"
            className="k-field"
            value={d.shortName}
            disabled={!editable}
            maxLength={40}
            onChange={(e) => set({ shortName: e.target.value }, "shortname")}
          />
        </Field>
        <section className="b-lookchecks" aria-label="Icon guidelines" data-icon-checks="">
          <h3 className="b-rh">
            Icon guidelines
            <span>
              {!chosen
                ? "Automatic icon"
                : findings.length === 0
                  ? "All met"
                  : `${findings.length} to look at`}
            </span>
          </h3>
          {chosen && findings.length === 0 && (
            <div className="b-rule">
              <BIcon name="done" size={16} />
              <span>All checks passed.</span>
            </div>
          )}
          {findings.length > 0 && (
            <ul className="b-findings" aria-label="Checks on the icon">
              {findings.map((f) => (
                <li key={f.text} className={`b-rule${f.level === "problem" ? " bad" : " no"}`}>
                  <BIcon name="info" size={16} />
                  <span>
                    <strong>{f.level === "problem" ? "Problem:" : "Advice:"}</strong> {f.text} {f.fix}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ul className="b-plainlist">
            {GUIDELINES.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
          <p className="b-hint">Claude follows the same guidelines.</p>
        </section>
      </div>
    </div>
  );
}
