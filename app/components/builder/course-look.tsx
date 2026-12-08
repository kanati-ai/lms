import { type CSSProperties, useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { fileUrl } from "~/components/course-player";
import {
  backgroundProps,
  backgroundWords,
  type CourseBackground,
  type CourseScheme,
  lookProps,
  OWN_SCHEME_NAME,
  READY_SCHEMES,
  readyScheme,
  SITE_SCHEME_NAME,
  sameScheme,
  schemeProblem,
} from "~/config/course-look";
import { moduleHeading } from "~/config/course-model";
import { BACKGROUND_PICTURE_WORDS, COURSE_LOGO_WORDS } from "~/config/picture-rules";
import { useBuilder } from "./context";
import { Field, Sec, SetRow } from "./frame";
import { UploadField } from "./uploads";

/**
 * Course look (docs/features/course-builder.md, section 34; decision 0089), opened from the course home on the
 * Design screen: the course's colour scheme, one of the ready-made ones or the designer's own two colours, its
 * logo and its background, shown beside on a page of the course as learners will see it. A scheme that cannot be used is shown with what is wrong
 * and kept out of the course until it is put right.
 */

const HEX = /^#[0-9a-f]{6}$/i;

/** One colour of the designer's own scheme: the browser's colour picker and the colour as #rrggbb, kept in step. */
function ColourField({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  const [typed, setTyped] = useState(value);
  const shown = HEX.test(typed) && typed.toLowerCase() !== value.toLowerCase() ? value : typed;
  return (
    <div className="b-lookcol">
      <label htmlFor={`${id}-hex`} className="b-l">
        {label}
      </label>
      <div className="b-lookcolr">
        <input
          type="color"
          id={id}
          aria-label={`${label}: colour picker`}
          value={HEX.test(value) ? value.toLowerCase() : "#000000"}
          disabled={disabled}
          onChange={(e) => {
            setTyped(e.target.value);
            onChange(e.target.value);
          }}
        />
        <input
          id={`${id}-hex`}
          className="k-field"
          value={shown}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!HEX.test(shown)}
          onChange={(e) => {
            const v = e.target.value.trim();
            setTyped(v);
            if (HEX.test(v)) onChange(v.toLowerCase());
          }}
        />
      </div>
    </div>
  );
}

/** The four colours a scheme is known by on its button: heading, main, and the two as learners see them softened. */
function Swatches({ scheme }: { scheme: CourseScheme | null }) {
  if (!scheme)
    return (
      <span className="b-schsw" aria-hidden="true">
        <i style={{ background: "var(--ink)" }} />
        <i style={{ background: "var(--accf)" }} />
      </span>
    );
  return (
    <span className="b-schsw" aria-hidden="true">
      <i style={{ background: scheme.heading }} />
      <i style={{ background: scheme.main }} />
    </span>
  );
}

export function CourseLookFields() {
  const b = useBuilder();
  const { doc, update, editable } = b;
  const saved = doc.theme?.scheme ?? null;
  /** The schemes the organisation has saved for every course. */
  const org = b.data.schemes;
  const savedOrg = org.find((o) => sameScheme(o, saved)) ?? null;
  const savedOwn = saved && !readyScheme(saved) && !savedOrg ? saved : null;
  // Saving the designer's own scheme for every course, and removing a saved one (app/routes/admin/course-schemes.ts).
  const saving = useFetcher<{ ok: boolean; message: string }>();
  const [saveName, setSaveName] = useState("");
  const [lastSent, setLastSent] = useState<"save" | "remove" | "">("");
  const savedNow =
    saving.state === "idle" &&
    saving.data?.ok === true &&
    saving.formData === undefined &&
    lastSent === "save";
  /** The designer's own two colours as they stand in the boxes, used or not. */
  const [own, setOwn] = useState<CourseScheme>(
    savedOwn ?? {
      name: OWN_SCHEME_NAME,
      main: saved?.main ?? "#0a66e8",
      heading: saved?.heading ?? "#1d1d1f",
    },
  );
  /** Whether "Your own" is the choice: also true while its colours have a problem and nothing of it is saved. */
  const [making, setMaking] = useState(Boolean(savedOwn));
  // Once its colours are saved for every course, the course takes the scheme under its name, and the choice is
  // that saved scheme, no longer "Your own". A save that was refused changes nothing in the course.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once for each save that succeeds.
  useEffect(() => {
    if (!savedNow) return;
    setMaking(false);
    update(
      (c) => ({
        ...c,
        theme: {
          ...(c.theme ?? {}),
          scheme: { name: saveName.trim(), main: own.main.toLowerCase(), heading: own.heading.toLowerCase() },
        },
      }),
      "scheme",
    );
  }, [savedNow]);
  const problem = making ? schemeProblem(own) : "";
  const setScheme = (scheme: CourseScheme | null) =>
    update((c) => ({ ...c, theme: { ...(c.theme ?? {}), scheme } }), "scheme");
  const choose = (scheme: CourseScheme | null) => {
    setMaking(false);
    // Your own then starts from the scheme chosen last.
    if (scheme) setOwn({ name: OWN_SCHEME_NAME, main: scheme.main, heading: scheme.heading });
    setScheme(scheme);
  };
  const chooseOwn = (next: CourseScheme) => {
    setMaking(true);
    setOwn(next);
    // Colours with a problem are shown with what is wrong, and the course keeps the scheme it had.
    if (!schemeProblem(next)) setScheme(next);
  };
  const logo = doc.theme?.logo ?? null;
  const setLogo = (next: typeof logo, key: string) =>
    update(
      (c) => ({ ...c, theme: { scheme: c.theme?.scheme ?? null, ...(c.theme ?? {}), logo: next } }),
      key,
    );
  const bg = doc.theme?.background ?? null;
  const setBg = (next: CourseBackground | null) =>
    update(
      (c) => ({ ...c, theme: { scheme: c.theme?.scheme ?? null, ...(c.theme ?? {}), background: next } }),
      "",
    );
  // Beside, the page is drawn on the background wherever it is used, so the designer sees it at once.
  const ground = backgroundProps(bg && !(bg.kind === "picture" && !bg.imageKey) ? bg : null);
  // The page beside shows the choice being made, even one with a problem (then drawn in the site's colours).
  const shown = making ? own : saved;
  const look = lookProps({ scheme: shown });
  const first = doc.modules[0];
  const page = first?.items[0];
  const next = first?.items[1];
  const d = doc.details;
  const outcome = d.outcomes.map((o) => o.trim()).find(Boolean);

  return (
    <div className="b-lookcols">
      <div className="b-lookmain">
        <Sec
          id="look-scheme"
          title="Colour scheme"
          lead="Sets the colour of headings, buttons, links and key points on every page of the course."
        >
          <fieldset className="b-schemes" disabled={!editable}>
            <legend className="sr-only">Colour scheme</legend>
            <label className="b-scheme">
              <input
                type="radio"
                name="look-scheme"
                value=""
                checked={!making && !saved}
                onChange={() => choose(null)}
              />
              <Swatches scheme={null} />
              <span>{SITE_SCHEME_NAME}</span>
            </label>
            {READY_SCHEMES.map((s) => (
              <label key={s.name} className="b-scheme">
                <input
                  type="radio"
                  name="look-scheme"
                  value={s.name}
                  checked={!making && sameScheme(saved, s)}
                  onChange={() => choose({ ...s })}
                />
                <Swatches scheme={s} />
                <span>{s.name}</span>
              </label>
            ))}
            {org.map((s) => (
              <label key={`saved:${s.name}`} className="b-scheme" data-saved-scheme={s.name}>
                <input
                  type="radio"
                  name="look-scheme"
                  value={`saved:${s.name}`}
                  checked={!making && !readyScheme(saved) && sameScheme(saved, s)}
                  onChange={() => choose({ ...s })}
                />
                <Swatches scheme={s} />
                <span>{s.name}</span>
              </label>
            ))}
            <label className="b-scheme">
              <input
                type="radio"
                name="look-scheme"
                value="own"
                checked={making}
                onChange={() => chooseOwn(own)}
              />
              <Swatches scheme={own} />
              <span>{OWN_SCHEME_NAME}</span>
            </label>
          </fieldset>
          {making && (
            <fieldset className="b-lookown" disabled={!editable} data-own-scheme="">
              <legend className="sr-only">{OWN_SCHEME_NAME}</legend>
              <ColourField
                id="look-main"
                label="Main colour"
                value={own.main}
                disabled={!editable}
                onChange={(main) => chooseOwn({ ...own, main })}
              />
              <ColourField
                id="look-heading"
                label="Heading colour"
                value={own.heading}
                disabled={!editable}
                onChange={(heading) => chooseOwn({ ...own, heading })}
              />
              {problem ? (
                <p className="b-msg-bad" role="alert" data-scheme-problem="">
                  {problem} The course keeps the scheme it had.
                </p>
              ) : (
                <p className="b-hint">
                  Shades are adjusted so words stay readable in the light look and the dark look.
                </p>
              )}
              {!problem && (
                <div className="b-looksave" data-save-scheme="">
                  <div className="b-lookcol">
                    <label htmlFor="look-save-name" className="b-l">
                      Name
                    </label>
                    <input
                      id="look-save-name"
                      className="k-field"
                      value={saveName}
                      maxLength={40}
                      autoComplete="off"
                      onChange={(e) => setSaveName(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="k-btn k-btn-alt"
                    id="look-save"
                    disabled={saving.state !== "idle" || !saveName.trim()}
                    onClick={() => {
                      const name = saveName.trim();
                      setLastSent("save");
                      saving.submit(
                        { intent: "save", name, main: own.main, heading: own.heading },
                        { method: "post", action: "/admin/course-schemes" },
                      );
                    }}
                  >
                    Save for every course
                  </button>
                </div>
              )}
            </fieldset>
          )}
          {saving.data && (
            <p
              className={saving.data.ok ? "b-note" : "b-msg-bad"}
              role={saving.data.ok ? "status" : "alert"}
              data-scheme-saved=""
            >
              {saving.data.message}
            </p>
          )}
          {org.length > 0 && (
            <div className="b-looksaved" data-saved-schemes="">
              <h4 className="b-l">Saved for every course</h4>
              <ul>
                {org.map((s) => (
                  <li key={s.name}>
                    <Swatches scheme={s} />
                    <span>{s.name}</span>
                    <button
                      type="button"
                      className="b-lnk"
                      disabled={saving.state !== "idle"}
                      aria-label={`Remove ${s.name} from the saved schemes`}
                      onClick={() => {
                        setLastSent("remove");
                        saving.submit(
                          { intent: "remove", name: s.name },
                          { method: "post", action: "/admin/course-schemes" },
                        );
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <p className="b-hint">
                A course that uses a scheme keeps its colours when the scheme is removed.
              </p>
            </div>
          )}
        </Sec>
        <Sec
          id="look-logo"
          title="Course logo"
          lead="Shown at the top of every page of the course, on the course home and on the certificate."
        >
          <UploadField
            id="look-logo-file"
            text="Logo"
            help={COURSE_LOGO_WORDS}
            kind="image"
            use="logo"
            what="logo"
            courseId={b.courseId}
            editable={editable}
            current={logo ? (b.fileName(logo.imageKey) ?? "A logo is in use") : ""}
            onUploaded={(k, n) => {
              b.nameFile(k, n);
              setLogo({ imageKey: k, alt: logo?.alt ?? "", show: true }, "");
            }}
          />
          {logo && (
            <>
              <Field id="look-logo-alt" label="Alt text" hint="The organisation's name, as on the logo.">
                <input
                  id="look-logo-alt"
                  className="k-field"
                  value={logo.alt}
                  disabled={!editable}
                  maxLength={120}
                  onChange={(e) => setLogo({ ...logo, alt: e.target.value }, "logo-alt")}
                />
              </Field>
              <SetRow id="look-logo-show" label="Show the logo">
                <input
                  id="look-logo-show"
                  type="checkbox"
                  className="k-switch"
                  disabled={!editable}
                  checked={logo.show}
                  onChange={(e) => setLogo({ ...logo, show: e.target.checked }, "")}
                />
              </SetRow>
              {editable && (
                <p>
                  <button
                    type="button"
                    className="k-btn k-btn-alt k-btn-sm"
                    id="look-logo-remove"
                    onClick={() => setLogo(null, "")}
                  >
                    Remove the logo
                  </button>
                </p>
              )}
            </>
          )}
        </Sec>
        <Sec
          id="look-background"
          title="Background"
          lead="Behind the words of a page: a soft tint of the main colour, or a picture shown faintly so the words stay readable."
        >
          <fieldset className="b-schemes" disabled={!editable}>
            <legend className="sr-only">Background</legend>
            {(
              [
                ["", "None"],
                ["colour", "Colour"],
                ["picture", "Picture"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="b-scheme">
                <input
                  type="radio"
                  name="look-bg"
                  value={value}
                  checked={(bg?.kind ?? "") === value}
                  onChange={() =>
                    setBg(
                      value === ""
                        ? null
                        : {
                            kind: value,
                            imageKey: bg?.imageKey ?? "",
                            on: bg?.on ?? "all",
                            moduleIds: bg?.moduleIds ?? [],
                            itemIds: bg?.itemIds ?? [],
                          },
                    )
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          {bg?.kind === "picture" && (
            <UploadField
              id="look-bg-file"
              text="Picture"
              help={BACKGROUND_PICTURE_WORDS}
              kind="image"
              use="background"
              what="background"
              courseId={b.courseId}
              editable={editable}
              current={bg.imageKey ? (b.fileName(bg.imageKey) ?? "A picture is in use") : ""}
              onUploaded={(k, n) => {
                b.nameFile(k, n);
                setBg({ ...bg, imageKey: k });
              }}
            />
          )}
          {bg && (
            <>
              <fieldset className="b-lookon" disabled={!editable}>
                <legend className="b-l">Use on</legend>
                <label className="b-lopt">
                  <input
                    type="radio"
                    className="k-check"
                    name="look-bg-on"
                    checked={bg.on === "all"}
                    onChange={() => setBg({ ...bg, on: "all" })}
                  />
                  <span>
                    <b>The whole course</b>
                  </span>
                </label>
                <label className="b-lopt">
                  <input
                    type="radio"
                    className="k-check"
                    name="look-bg-on"
                    checked={bg.on === "some"}
                    onChange={() => setBg({ ...bg, on: "some" })}
                  />
                  <span>
                    <b>Modules and pages I choose</b>
                  </span>
                </label>
              </fieldset>
              {bg.on === "some" && (
                <fieldset className="b-lookmap" disabled={!editable} data-background-map="">
                  <legend className="sr-only">Modules and pages with the background</legend>
                  {doc.modules.map((m, mi) => {
                    const whole = bg.moduleIds.includes(m.id);
                    return (
                      <div key={m.id} className="b-lookmod">
                        <label className="b-lookrow">
                          <input
                            type="checkbox"
                            className="k-check"
                            checked={whole}
                            onChange={(e) =>
                              setBg({
                                ...bg,
                                moduleIds: e.target.checked
                                  ? [...bg.moduleIds, m.id]
                                  : bg.moduleIds.filter((x) => x !== m.id),
                              })
                            }
                          />
                          <b>{moduleHeading(mi + 1, m.title)}</b>
                        </label>
                        <ul>
                          {m.items.map((it) => (
                            <li key={it.id}>
                              <label className="b-lookrow">
                                <input
                                  type="checkbox"
                                  className="k-check"
                                  checked={whole || bg.itemIds.includes(it.id)}
                                  disabled={whole}
                                  onChange={(e) =>
                                    setBg({
                                      ...bg,
                                      itemIds: e.target.checked
                                        ? [...bg.itemIds, it.id]
                                        : bg.itemIds.filter((x) => x !== it.id),
                                    })
                                  }
                                />
                                <span>{it.title || "Untitled"}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </fieldset>
              )}
              <p className="b-hint" data-background-words="">
                {bg.kind === "picture" && !bg.imageKey
                  ? "Upload a picture to use."
                  : `${backgroundWords(bg)}.`}
              </p>
            </>
          )}
        </Sec>
      </div>

      <div className="b-lookside" id="look-preview">
        <h3 className="b-rh">How learners see it</h3>
        <div
          className={`b-lookpv${look.className ? ` ${look.className}` : ""}${ground.className ? ` ${ground.className}` : ""}`}
          style={{ ...look.style, ...ground.style } as CSSProperties}
          data-look-background={
            ground.className ? (ground.className === "cv-bgp" ? "picture" : "colour") : undefined
          }
          inert
          data-look-preview={look.className ? "own" : "site"}
        >
          {logo?.show && (
            <p className="b-lookpvlogo">
              <img className="cv-logo" src={fileUrl(logo.imageKey)} alt={logo.alt} data-course-logo="" />
            </p>
          )}
          <p className="cv-kick">{first ? moduleHeading(1, first.title) : "Module 1"}</p>
          <p className="cv-h1" data-look-heading="">
            {page?.title || d.title || "Untitled course"}
          </p>
          {outcome && (
            <p className="cv-lead" data-page-lead="">
              {outcome}
            </p>
          )}
          {d.shortDescription.trim() && (
            <p className="cv-text">
              {d.shortDescription.trim()} <a href="#look-preview">More about this course</a>
            </p>
          )}
          <p className="b-lookgo">
            <span className="k-btn k-btn-pri" data-look-button="">
              {next ? `Next: ${next.title}` : "Next"}
            </span>
          </p>
        </div>
        <p className="b-hint">“Preview as a learner” shows the whole course in this scheme.</p>
      </div>
    </div>
  );
}
