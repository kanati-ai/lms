import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { CourseIcon } from "~/components/course-art";
import { OutcomeMapTable, outcomeMapSummary } from "~/components/outcome-map";
import { useVisitorDemo } from "~/components/visitor-demo";
import { schemeName } from "~/config/course-look";
import { moduleHeading } from "~/config/course-model";
import { PREVIEW_SIZES } from "~/config/course-preview";
import { timeOrTarget } from "~/config/course-view";
import { outcomeMap } from "~/config/outcome-map";
import { BriefFields } from "./brief";
import { type DesignPop, useBuilder } from "./context";
import { CourseLookFields } from "./course-look";
import type { stageOfItem } from "./describe";
import { BIcon } from "./icons";
import { LookFields } from "./look";
import { PartInspector } from "./outline";
import { useRemoveModule } from "./remove-module";
import { useBarStatus } from "./use-course-doc";

/**
 * The course home on the Design screen (docs/features/course-builder.md, "Course home"; decision 0072): one line
 * with the course's title, summary, time, audience and number of outcomes, and the pop-ups opened from it: Edit
 * course home (its fields beside a live preview of the learner's course home), Cover and icon, the Outcome map and
 * Preview as a learner.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A number and the word after it kept on one line, so "4 outcomes" never breaks between them. */
const together = (words: string) => words.replace(/(\d) /g, "$1\u00a0");

export function HomeLine() {
  const b = useBuilder();
  const d = b.doc.details;
  const outcomes = d.outcomes.filter((o) => o.trim()).length;
  // The course's one time, as learners are told it (decision 0083).
  const line = [
    d.shortDescription.trim(),
    together(timeOrTarget(b.doc)),
    d.audience.trim() ? `for ${d.audience.trim().replace(/^./, (c) => c.toLowerCase())}` : "",
    together(plural(outcomes, "outcome")),
  ].filter(Boolean);
  return (
    <section className="b-home" aria-labelledby="home-title" data-home-line="">
      <CourseIcon icon={d.icon} courseId={b.courseId} size={40} />
      <div className="b-homet">
        <h2 id="home-title">{d.title.trim() || "Untitled course"}</h2>
        <p>{line.join(" · ")}</p>
      </div>
      <div className="b-homeb">
        <button
          type="button"
          className="k-btn k-btn-alt"
          id="open-preview"
          onClick={() => b.go({ pop: "preview" })}
        >
          <BIcon name="desktop" size={16} />
          Preview as a learner
        </button>
        <button type="button" className="k-btn k-btn-alt" id="open-map" onClick={() => b.go({ pop: "map" })}>
          <BIcon name="map" size={16} />
          Outcome map
        </button>
        <button
          type="button"
          className="k-btn k-btn-alt"
          id="open-style"
          onClick={() => b.go({ pop: "style" })}
        >
          <BIcon name="palette" size={16} />
          Course look
        </button>
        <button
          type="button"
          className="k-btn k-btn-alt"
          id="open-home"
          onClick={() => b.go({ pop: "home" })}
        >
          Edit course home
        </button>
      </div>
    </section>
  );
}

/** Whether what is typed in a pop-up is saved, in a word; the top bar behind it says it in full. */
function PopSaved() {
  const status = useBarStatus();
  const visitors = useVisitorDemo();
  return (
    <>
      {visitors
        ? "Not saved"
        : status.kind === "saved"
          ? "Saved"
          : status.kind === "saving"
            ? "Saving…"
            : "Not saved"}
    </>
  );
}

/**
 * Why what is typed in a pop-up is not saved, said inside the pop-up: the page's own banner lies behind it, out of
 * sight while the pop-up is open.
 */
function PopProblem() {
  const status = useBarStatus();
  const visitors = useVisitorDemo();
  if (visitors || (status.kind !== "error" && status.kind !== "conflict") || !status.message) return null;
  return (
    <p className="b-msg-bad b-popmsg" role="alert" data-pop-problem="">
      {status.message}
    </p>
  );
}

/**
 * A pop-up over the Design screen: a native dialog, so the page behind is out of reach while it is open, Escape
 * closes it, and focus goes back to the page. Closing it takes its name out of the page's address.
 */
export function Pop({
  id,
  title,
  sub,
  wide = 1100,
  tools,
  children,
  onClosed,
  full = false,
  footer,
  focusAfter,
}: {
  id: string;
  title: string;
  sub?: string;
  /** Its greatest width, in pixels. */
  wide?: number;
  tools?: ReactNode;
  children: ReactNode;
  /** What closing it does; by default it takes the pop-up's name out of the address. */
  onClosed?: () => void;
  /** Filling the window (an item's editor at full screen). */
  full?: boolean;
  /** What its foot holds before Done (an item's Previous and Next). */
  footer?: ReactNode;
  /** Where focus goes once it has closed, when not back to where it was when it opened. */
  focusAfter?: () => Element | null;
}) {
  const b = useBuilder();
  const ref = useRef<HTMLDialogElement>(null);
  // Where focus was, to go back to it when the pop-up closes.
  const from = useRef<Element | null>(null);
  useEffect(() => {
    const d = ref.current;
    from.current = document.activeElement;
    if (d && !d.open) d.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      className={`b-sheet b-pop${full ? " b-popfull" : ""}`}
      style={full ? undefined : { width: `min(${wide}px, calc(100vw - 40px))` }}
      aria-labelledby={`${id}-h`}
      data-pop={id}
      onCancel={(e) => {
        // Escape with one of its menus open (Insert's More) closes the menu, not the pop-up, and focus goes back to
        // the menu's button.
        const menus = [...e.currentTarget.querySelectorAll<HTMLDetailsElement>("details[data-k-pop][open]")];
        if (menus.length === 0) return;
        e.preventDefault();
        for (const d of menus) {
          d.open = false;
          d.querySelector<HTMLElement>("summary")?.focus();
        }
      }}
      onClose={(e) => {
        // A pop-up of its own closing inside this one (a Link or Remove question) is not this one closing.
        if (e.target !== e.currentTarget) return;
        if (onClosed) onClosed();
        else b.go({ pop: null });
        // Focus goes back once the page behind has been drawn again, never to the top of the page.
        // Where it was opened from may have been drawn again (another pop-up it came from): found again by its id.
        const fromId = from.current instanceof HTMLElement ? from.current.id : "";
        const find = () => {
          // Opened with nothing in focus (Edit course home, as a new course starts): back to the button that opens it.
          const was = from.current === document.body ? null : from.current;
          const back =
            focusAfter?.() ?? (was?.isConnected ? was : document.getElementById(fromId || `open-${id}`));
          return back instanceof HTMLElement && back.isConnected ? back : null;
        };
        // The person's own next press ends it: focus they move themselves (pressing More straight after) is left
        // where they put it.
        let theirs = false;
        const moved = () => {
          theirs = true;
        };
        window.addEventListener("keydown", moved, { once: true, capture: true });
        window.addEventListener("pointerdown", moved, { once: true, capture: true });
        const done = () => {
          window.removeEventListener("keydown", moved, { capture: true });
          window.removeEventListener("pointerdown", moved, { capture: true });
        };
        // The page behind, or the pop-up gone back to, may be drawn a good while later on a slow device, and takes
        // focus to its own start as it opens. So for a few seconds focus that has fallen to the top of the page or
        // to a pop-up's start is put back where it belongs, until it has stayed there. It was tried only twice in
        // the first tenth of a second, which a slow machine missed (GitHub's checks, 4 December 2026).
        const until = Date.now() + 4000;
        let heldSince = 0;
        const keep = () => {
          if (theirs) return done();
          const back = find();
          const now = document.activeElement;
          if (
            back &&
            now !== back &&
            (now === null || now === document.body || now.closest("dialog[data-pop]"))
          ) {
            back.focus();
            heldSince = 0;
          }
          if (back && document.activeElement === back) {
            heldSince ||= Date.now();
            if (Date.now() - heldSince >= 400) return done();
          }
          if (Date.now() < until) window.setTimeout(keep, 50);
          else done();
        };
        window.setTimeout(keep, 0);
      }}
    >
      <div className="b-poph">
        <div className="b-popt">
          {sub && <span className="b-hint">{sub}</span>}
          <h2 id={`${id}-h`}>{title}</h2>
        </div>
        {tools}
        <span className="b-hint">
          <PopSaved />
        </span>
        <button type="button" className="b-rnd" aria-label="Close" onClick={close}>
          <BIcon name="x" size={16} />
        </button>
      </div>
      <PopProblem />
      {children}
      <div className="b-popf">
        {footer}
        <button type="button" className="k-btn k-btn-pri" onClick={close}>
          Done
        </button>
      </div>
    </dialog>
  );
}

/**
 * The learner's course home for the draft, in Edit course home (decision 0094): the page itself, at a phone's
 * width, so what the designer sees is exactly what a learner will. It is loaded again each time the draft is saved.
 */
function HomePreview() {
  const b = useBuilder();
  const saved = b.saveStatus.kind === "saved";
  const src = `/learn/${b.courseId}/about?preview=draft&frame=preview`;
  const frame = useRef<HTMLIFrameElement>(null);
  // Drawn once the draft has first been saved, then kept: one frame, loaded again half a second after the saving
  // settles. A frame made afresh on every save was thrown away mid-load while the designer typed.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!saved) return;
    if (!ready) return setReady(true);
    const t = window.setTimeout(() => {
      const at = frame.current;
      if (!at) return;
      try {
        at.contentWindow?.location.replace(src);
      } catch {
        at.src = src;
      }
    }, 500);
    return () => window.clearTimeout(t);
  }, [saved, ready, src]);
  return (
    <aside className="b-homepv" aria-labelledby="home-pv-h" data-home-preview="">
      <div className="b-homepvh">
        <h3 id="home-pv-h">How learners see it</h3>
        <span className="b-live" data-home-preview-state="">
          {saved ? "Up to date" : "Updates when saved"}
        </span>
      </div>
      {ready ? (
        <iframe
          ref={frame}
          className="b-homepvf"
          title="The course home on a phone"
          src={src}
          style={{ width: `min(${PREVIEW_SIZES.phone}px, 100%)` }}
        />
      ) : (
        <p className="b-hint" role="status">
          Saving your changes first…
        </p>
      )}
      <p className="b-hint">
        The course home on a phone, as learners see it.{" "}
        <a
          className="b-lnk"
          href={`/learn/${b.courseId}/about?preview=draft`}
          target="_blank"
          rel="noreferrer"
        >
          Open it in full
        </a>
      </p>
    </aside>
  );
}

function HomePop() {
  const b = useBuilder();
  return (
    <Pop id="home" title="Edit course home">
      <div className="b-popbody b-homepop">
        <div className="b-homeform">
          <BriefFields
            onLook={() => {
              lookOpener = document.activeElement instanceof HTMLElement ? document.activeElement.id : "";
              b.go({ pop: "look" });
            }}
          />
        </div>
        <HomePreview />
      </div>
    </Pop>
  );
}

/** The button in Edit course home that opened Cover and icon, for focus to go back to (it is drawn again). */
let lookOpener = "";

/** Cover and icon. Opened from Edit course home, Done goes back there rather than to the Design screen. */
function LookPop({ back }: { back: DesignPop | null }) {
  const b = useBuilder();
  return (
    <Pop
      id="look"
      title="Cover and icon"
      sub="Course home"
      wide={1060}
      onClosed={() => b.go({ pop: back })}
      focusAfter={() => (back === "home" && lookOpener ? document.getElementById(lookOpener) : null)}
    >
      <div className="b-popbody">
        <LookFields />
      </div>
    </Pop>
  );
}

/** Course look: the course's colour scheme, beside a page of the course in it (decision 0089). */
function StylePop() {
  const b = useBuilder();
  return (
    <Pop id="style" title="Course look" sub={schemeName(b.doc.theme?.scheme)} wide={1060}>
      <div className="b-popbody">
        <CourseLookFields />
      </div>
    </Pop>
  );
}

/** Preview as a learner: the learner's course home for the draft, on a computer's width or a phone's. */
function PreviewPop() {
  const b = useBuilder();
  const [view, setView] = useState<"computer" | "phone">("computer");
  const saved = b.saveStatus.kind === "saved";
  // Loaded once what is typed has been saved, so the preview shows it.
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    if (saved) setStamp(Date.now());
  }, [saved]);
  const width = view === "phone" ? PREVIEW_SIZES.phone : 1000;
  return (
    <Pop
      id="preview"
      title="Preview as a learner"
      wide={view === "phone" ? 520 : 1100}
      tools={
        // biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here.
        <div className="b-seg" role="group" aria-label="Show it on">
          {(["computer", "phone"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
              <BIcon name={v === "computer" ? "desktop" : "phone"} size={16} />
              {v === "computer" ? "Computer" : "Phone"}
            </button>
          ))}
        </div>
      }
    >
      <div className="b-popbody b-pvframe" data-preview-view={view}>
        {stamp === 0 ? (
          <p className="b-hint" role="status">
            Saving your changes first…
          </p>
        ) : (
          <iframe
            key={`${view}-${stamp}`}
            title={view === "phone" ? "The course home on a phone" : "The course home on a computer"}
            src={`/learn/${b.courseId}/about?preview=draft&frame=preview`}
            style={{ width: `min(${width}px, 100%)` }}
          />
        )}
        <p className="b-hint">
          Preview of the course home. Actions in the preview are not saved.{" "}
          <a
            className="b-lnk"
            href={`/learn/${b.courseId}/about?preview=draft${view === "phone" ? "&size=phone" : ""}`}
          >
            Open it in full
          </a>
        </p>
      </div>
    </Pop>
  );
}

/** The outcome map: each outcome against what teaches it, the practice and the exam, with the gaps marked. */
function MapPop() {
  const b = useBuilder();
  const map = useMemo(() => outcomeMap(b.doc, b.data.banks), [b.doc, b.data.banks]);
  const open = (id: string, kind: Parameters<typeof stageOfItem>[0]["kind"]) =>
    b.go({ stage: kind === "check" || kind === "exam" ? "test" : "content", item: id, pop: null });
  type Named = { id: string; title: string; kind: Parameters<typeof stageOfItem>[0]["kind"]; module: string };
  // Each item with the module it is in, so two of one title ("New page") are told apart.
  const named = (it: Named) => (
    <button type="button" onClick={() => open(it.id, it.kind)}>
      {it.title}
      {it.module && <span className="k-omapwhere"> · {it.module}</span>}
    </button>
  );
  return (
    <Pop id="map" title="Outcome map" sub="Course home">
      <div className="b-popbody">
        <p className="b-note" data-map-summary="">
          {outcomeMapSummary(
            map,
            "No outcomes yet. Add outcomes in “Edit course home”, then select the outcomes each item covers.",
          )}
        </p>
        {map.rows.length > 0 && <OutcomeMapTable map={map} item={named} />}
        {map.untaught.length > 0 && (
          <div className="b-mapfree" data-map-untaught="">
            <h3 className="b-rh">Items that teach no outcome</h3>
            <ul className="k-omaplist">
              {map.untaught.map((it) => (
                <li key={it.id}>{named(it)}</li>
              ))}
            </ul>
            <p className="b-hint">
              Select the outcomes each item covers in the item's settings, or remove items that cover no
              outcome.
            </p>
          </div>
        )}
        <p className="b-hint">
          Set an item's outcomes in the item's settings. A question counts towards an outcome when the outcome
          is selected on the question.
        </p>
      </div>
    </Pop>
  );
}

/** A module's settings (decision 0074): its title, introduction, what learners can do after it, and when it opens. */
function ModulePop() {
  const b = useBuilder();
  const index = b.doc.modules.findIndex((m) => m.id === b.partId);
  const part = b.doc.modules[index];
  // Asked first when the module holds anything, as from its menu on the card.
  const removing = useRemoveModule(() => b.go({ pop: null, part: null }));
  if (!part) return null;
  return (
    <Pop id="module" title="Module settings" sub={moduleHeading(index + 1, part.title)} wide={560}>
      <div className="b-popbody">
        <PartInspector index={index} part={part} onRemove={() => removing.ask(part.id)} />
      </div>
      {removing.box}
    </Pop>
  );
}

/** The pop-up the page's address names over the Design screen, if any. */
export function DesignPops() {
  const b = useBuilder();
  // The pop-up open before this one, so one opened from another goes back to it when it closes.
  const shown = useRef<DesignPop | null>(null);
  const before = useRef<DesignPop | null>(null);
  if (b.pop !== shown.current) {
    before.current = shown.current;
    shown.current = b.pop;
  }
  if (b.stage !== "outline") return null;
  if (b.pop === "home") return <HomePop />;
  if (b.pop === "look") return <LookPop key="look" back={before.current === "home" ? "home" : null} />;
  if (b.pop === "style") return <StylePop />;
  if (b.pop === "map") return <MapPop />;
  if (b.pop === "preview") return <PreviewPop />;
  if (b.pop === "module") return <ModulePop />;
  return null;
}
