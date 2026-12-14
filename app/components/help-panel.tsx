import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useFetcher, useLocation, useNavigation } from "react-router";
import { FormStamp } from "~/components/form-stamp";
import { GuideText } from "~/components/guide-text";
import { GuideVideo } from "~/components/guide-video";
import { KIcon } from "~/components/kanati";
import { SupportChannels } from "~/components/support-channels";
import type { Channels, HelpPlace } from "~/config/help";
import type { HelpVideo } from "~/config/help-videos";
import { keepTabInside } from "~/lib/keep-focus";
import { useTerms } from "~/lib/terms";

/**
 * Help that knows where the person is (docs/features/learner-journey.md, section 5): a Help button opens a
 * panel beside the page with the questions for this kind of page, the support channels that are on and,
 * when switched on, "Ask for help" with the page attached. "Back to …" closes it without losing anything.
 * An administration screen whose route handle names its guides (app/lib/frame.ts) gets the panel from the top bar,
 * opening on those guides first (docs/features/documentation.md, section 6).
 *
 * Inside the page frame one panel serves the whole page (`HelpProvider`, docs/features/context-help.md): the top
 * bar's Help, "Need help?" at the foot of every page and a help hint's "Read the guide" all open it, the last with
 * that guide shown in full at the top. Focus goes back to whatever opened it when it closes.
 */

export type HelpWhere = { path: string; label: string; courseId: string | null; itemId: string | null };

type HelpData = {
  questions: { q: string; a: string; place: HelpPlace }[];
  channels: Channels;
  guides: { id: string; title: string; places: HelpPlace[] }[];
};

type AskResult = { ok: boolean; message: string; id: string | null };

/** The short form for a help request; the page it was asked from goes with it. */
export function AskForHelp({ place }: { place: HelpWhere }) {
  const fetcher = useFetcher<AskResult>();
  const id = useId().replace(/:/g, "");
  const sent = fetcher.data?.ok;
  const busy = fetcher.state !== "idle";
  if (sent)
    return (
      <p role="status" className="k-note k-note-ok">
        {fetcher.data?.message}
      </p>
    );
  return (
    <fetcher.Form method="post" action="/help" className="space-y-2">
      <input type="hidden" name="intent" value="ask" />
      <FormStamp />
      <input type="hidden" name="path" value={place.path} />
      <input type="hidden" name="label" value={place.label} />
      {place.courseId && <input type="hidden" name="courseId" value={place.courseId} />}
      {place.itemId && <input type="hidden" name="itemId" value={place.itemId} />}
      <label htmlFor={`${id}-message`} className="k-label">
        Ask for help
      </label>
      <p id={`${id}-about`} className="k-hint">
        {place.label ? `Your question will say you asked from ${place.label}.` : "Tell us what you need."}
      </p>
      <textarea
        id={`${id}-message`}
        name="message"
        rows={3}
        maxLength={4000}
        required
        aria-describedby={`${id}-about${fetcher.data && !fetcher.data.ok ? ` ${id}-error` : ""}`}
        className="k-field"
      />
      {fetcher.data && !fetcher.data.ok && (
        <p id={`${id}-error`} role="alert" className="text-sm font-semibold text-(--badt)">
          {fetcher.data.message}
        </p>
      )}
      <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
        {busy ? "Sending…" : "Send"}
      </button>
    </fetcher.Form>
  );
}

/** What the panel needs to know about the page it is opened beside. */
export type PageHelp = {
  place: HelpPlace;
  where: HelpWhere;
  backLabel: string;
  inExam?: boolean;
  /** The guides for this screen, by reference, shown first. */
  screenGuides?: readonly string[];
  /** The screen's tour, when it has one this person may take (decision 0102): Help starts it at any time. */
  tour?: { name: string; start: (from?: HTMLElement | null) => void };
};

/**
 * The Help panel itself: a dialog beside the page. The page frame draws it floating over the page's right edge.
 * The course view docks it in its own right-hand pane (`dock`), and on a tablet or a phone, where that pane lies
 * over the page, keeps focus inside it (`modal`).
 */
export function HelpDialog({
  page,
  guide,
  onClose,
  portal = false,
  dock = false,
  modal = false,
}: {
  page: PageHelp;
  /** A guide to show in full at the top: the one a help hint's "Read the guide" asked for. */
  guide?: string;
  onClose: () => void;
  /** Drawn at the end of the page, outside whatever holds the button (the top bar would otherwise hold it). */
  portal?: boolean;
  /** Fills the pane it is put in, in place of floating over the page. */
  dock?: boolean;
  /** The page behind cannot be reached while it is open: Tab stays inside. */
  modal?: boolean;
}) {
  const fetcher = useFetcher<HelpData>();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId().replace(/:/g, "");
  const { t } = useTerms();
  const { place, where, backLabel, inExam = false, screenGuides = [] } = page;
  // The guide shown in full at the top: the one a help hint asked for, or one chosen from the lists below, which
  // opens here, with its video, so the person never leaves the screen they wanted help with.
  const [shownGuide, setShownGuide] = useState(guide);
  useEffect(() => setShownGuide(guide), [guide]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: loaded once, when the panel first opens
  useEffect(() => {
    if (!fetcher.data && fetcher.state === "idle") fetcher.load("/help");
  }, []);
  // Focus moves into the panel when it opens, and again when it is asked to show another guide.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on opening, and on each guide asked for
  useEffect(() => {
    panel.current?.focus();
  }, [shownGuide]);

  // This screen's guides, in the order its handle names them, among those the person may see.
  const forScreen = fetcher.data
    ? screenGuides.flatMap((id) => fetcher.data?.guides.filter((g) => g.id === id) ?? [])
    : [];
  const shown = fetcher.data
    ? (() => {
        const here = fetcher.data.questions.filter((x) => x.place === place);
        return here.length ? here : fetcher.data.questions.filter((x) => x.place === "");
      })()
    : [];
  const node = (
    <div
      ref={panel}
      role="dialog"
      aria-modal={modal ? "true" : "false"}
      aria-labelledby={titleId}
      tabIndex={-1}
      data-help-panel=""
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
        if (modal) keepTabInside(e, panel.current);
      }}
      className={
        dock
          ? "cv-helpd k-page"
          : "k-page fixed inset-y-0 right-0 z-40 flex w-full max-w-[400px] flex-col border-l-[0.5px] border-(--sep) bg-(--card) text-(--tx) shadow-[0_0_40px_rgba(10,14,30,0.22)] outline-none sm:inset-y-3 sm:right-3 sm:rounded-[22px] sm:border-[0.5px]"
      }
    >
      <div
        className={
          dock
            ? "cv-hh"
            : "flex items-center justify-between gap-3 border-b-[0.5px] border-(--sep) px-[18px] py-3"
        }
      >
        <h2 id={titleId} className={dock ? undefined : "k-ct"}>
          Help
        </h2>
        {/* In the course's own pane the main button is Send, so the way back is a quiet one. */}
        <button
          type="button"
          onClick={onClose}
          className={dock ? "k-btn k-btn-sm" : "k-btn k-btn-pri k-btn-sm"}
        >
          Back to {backLabel}
        </button>
      </div>
      <div className={dock ? "cv-hb space-y-5" : "flex-1 space-y-5 overflow-y-auto p-[18px]"}>
        {inExam && (
          <p className="k-note k-note-warn">
            Your answers are saved. If the exam is timed, the clock keeps running while this is open.
          </p>
        )}
        {shownGuide && <GuideInPanel id={shownGuide} />}
        {page.tour && (
          <div data-help-tour="">
            <h3 className="k-n1 mb-2">Tour of this screen</h3>
            <button
              type="button"
              className="k-btn k-btn-alt k-btn-sm"
              onClick={() => {
                const start = page.tour?.start;
                onClose();
                // Once the panel has gone, so the tour can point at what it covered.
                window.setTimeout(() => start?.(), 0);
              }}
            >
              Take the tour: {page.tour.name}
            </button>
          </div>
        )}
        {!fetcher.data ? (
          <p role="status">Loading…</p>
        ) : (
          <>
            {forScreen.length > 0 && (
              <div data-screen-guides="">
                <h3 className="k-n1 mb-2">Guides for this page</h3>
                <ul className="space-y-1 text-sm [&_a]:text-(--acct) [&_a]:underline">
                  {forScreen.map((g) => (
                    <li key={g.id}>
                      <GuideButton
                        title={t(g.title)}
                        on={shownGuide === g.id}
                        onOpen={() => setShownGuide(g.id)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {shown.length > 0 && (
              <div>
                <h3 className="k-n1 mb-2">Common questions</h3>
                <div className="k-qa k-list">
                  {shown.map((x) => (
                    <details key={x.q}>
                      <summary>
                        {x.q}
                        <span className="k-chev">
                          <KIcon name="chev" size={16} />
                        </span>
                      </summary>
                      <p className="k-ans whitespace-pre-wrap">{x.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            )}
            {fetcher.data.guides.some((g) => g.places.includes(place)) && (
              <div data-place-guides="">
                <h3 className="k-n1 mb-2">Guides for this page</h3>
                <ul className="space-y-1 text-sm [&_a]:text-(--acct) [&_a]:underline">
                  {fetcher.data.guides
                    .filter((g) => g.places.includes(place))
                    .map((g) => (
                      <li key={g.id}>
                        <GuideButton
                          title={t(g.title)}
                          on={shownGuide === g.id}
                          onOpen={() => setShownGuide(g.id)}
                        />
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {fetcher.data.channels.requestsOn && <AskForHelp place={where} />}
            {(fetcher.data.channels.email ||
              fetcher.data.channels.phone ||
              fetcher.data.channels.chatUrl ||
              fetcher.data.channels.forumUrl) && (
              <div>
                <h3 className="k-n1 mb-2">Other ways to reach us</h3>
                <SupportChannels c={fetcher.data.channels} />
              </div>
            )}
            <p className="text-sm">
              <a href="/help" className="k-lnk">
                All of Help
              </a>
            </p>
          </>
        )}
      </div>
    </div>
  );
  return portal ? createPortal(node, document.body) : node;
}

type GuideData = {
  g: { id: string; title: string; summary: string; paragraphs: string[]; steps: { say: string }[] };
  version: string;
  video: HelpVideo | null;
};

/** A guide in one of the panel's lists: it opens in full at the top of the panel, without leaving the screen. */
function GuideButton({ title, on, onOpen }: { title: string; on: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={on ? "true" : undefined}
      className="cursor-pointer text-start text-(--acct) underline"
    >
      {title}
    </button>
  );
}

/** One guide, in full, at the top of the panel: what a help hint's "Read the guide", or a guide listed, opens. */
function GuideInPanel({ id }: { id: string }) {
  const fetcher = useFetcher<GuideData>();
  const headId = useId().replace(/:/g, "");
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads each guide asked for, once
  useEffect(() => {
    fetcher.load(`/guides/${id}`);
  }, [id]);
  const g = fetcher.data?.g.id === id ? fetcher.data.g : null;
  if (!g) return <p role="status">Loading the guide…</p>;
  return (
    <section aria-labelledby={headId} className="space-y-2" data-panel-guide={id}>
      <h3 id={headId} className="text-base font-semibold leading-snug">
        <GuideText text={g.title} />
      </h3>
      <p className="font-semibold">
        <GuideText text={g.summary} />
      </p>
      {/* Its video, as on the guide's own page, played here without leaving the screen (rules L16, K23, I24). */}
      {fetcher.data?.video && <GuideVideo video={fetcher.data.video} level={4} />}
      {g.paragraphs.map((p) => (
        <p key={p} className="text-sm">
          <GuideText text={p} />
        </p>
      ))}
      {g.steps.length > 0 && (
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {g.steps.map((s) => (
            <li key={s.say}>
              <GuideText text={s.say} />
            </li>
          ))}
        </ol>
      )}
      <p className="text-sm">
        <a href={`/guides/${id}`} target="_blank" rel="noreferrer" className="k-lnk">
          Open the guide with its pictures
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </p>
    </section>
  );
}

/** Open from a control, perhaps on a guide, for the page at `page`: the one shown, or the one on its way. */
type Opened = { from: string; guide?: string; page: string };
type HelpControl = {
  /** Opens the panel, from the control called `from`; with a guide, that guide is shown in full at the top. */
  open: (from: string, el: HTMLElement | null, guide?: string) => void;
  close: () => void;
  /** Which control the panel is open from, if it is open. */
  openFrom: string | null;
};
const HelpContext = createContext<HelpControl | null>(null);

/** The page frame's Help panel, opened from anywhere on the page (docs/features/context-help.md). */
export function HelpProvider({ page, children }: { page: PageHelp; children: ReactNode }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const { pathname } = useLocation();
  // Help pressed while the next page is still on its way is for that page, which the person has already chosen:
  // arriving there must not close the panel they have just opened, which looked as if Help did nothing.
  const navigation = useNavigation();
  const going = useRef<string | null>(null);
  going.current = navigation.location?.pathname ?? null;

  const close = useCallback(() => {
    setOpened(null);
    opener.current?.focus();
  }, []);
  const open = useCallback(
    (from: string, el: HTMLElement | null, guide?: string) => {
      opener.current = el;
      const page = going.current ?? pathname;
      setOpened((now) => (now && now.from === from && !guide ? null : { from, guide, page }));
    },
    [pathname],
  );
  // Going to another page closes it, unless it was opened for that page.
  const was = useRef(pathname);
  useEffect(() => {
    if (was.current === pathname) return;
    was.current = pathname;
    setOpened((now) => (now && now.page === pathname ? now : null));
  }, [pathname]);

  const control = useMemo(() => ({ open, close, openFrom: opened?.from ?? null }), [open, close, opened]);
  return (
    <HelpContext.Provider value={control}>
      {children}
      {opened && <HelpDialog page={page} guide={opened.guide} onClose={close} portal />}
    </HelpContext.Provider>
  );
}

/** The page frame's Help panel, when there is one around this part of the page. */
export const useHelpPanel = () => useContext(HelpContext);

/** The top bar's Help button on a screen that names its guides: "Help for this page". */
export function TopHelpButton() {
  const help = useHelpPanel();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={button}
      type="button"
      aria-expanded={help?.openFrom === "top"}
      onClick={() => help?.open("top", button.current)}
      className="k-gb cursor-pointer"
      aria-label="Help for this page"
      title="Help for this page"
    >
      <KIcon name="help" />
    </button>
  );
}

/**
 * "Need help?" at the foot of every page in the frame (docs/features/context-help.md, section 3): it opens the
 * Help panel on the page's own guides, with Ask for help underneath. It shows whatever the person's choice about
 * help hints.
 */
export function NeedHelp() {
  const help = useHelpPanel();
  const button = useRef<HTMLButtonElement>(null);
  if (!help) return null;
  return (
    <div className="k-needhelp" data-need-help="">
      <button
        ref={button}
        type="button"
        aria-expanded={help.openFrom === "foot"}
        onClick={() => help.open("foot", button.current)}
        className="k-btn k-btn-alt k-btn-sm"
      >
        <KIcon name="help" size={16} />
        Need help?
      </button>
    </div>
  );
}
