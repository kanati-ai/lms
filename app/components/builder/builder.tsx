import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useFetcher, useLocation, useNavigate, useRevalidator } from "react-router";
import { useAddonBlockCheck } from "~/components/addon-course";
import { useScreenTour } from "~/components/screen-tour";
import { compareCourse } from "~/config/course-compare";
import {
  isStage,
  publishLocked,
  type StageFacts,
  type StageKey,
  stageChecks,
  stageStatuses,
  type TopStage,
  topStageOf,
} from "~/config/course-stages";
import { DESIGN_TOUR } from "~/config/role-tours";
import type { BuilderData } from "~/server/course-builder.server";
import type { CourseMedia } from "~/server/courses.server";
import { ArrivedDialog, isNewCourse, StartQuestion } from "./builder-dialogs";
import { CoachPanel } from "./coach";
import { CompareStage, VersionsMenu } from "./compare";
import { type ActionReply, type Builder, BuilderProvider, type DesignPop } from "./context";
import { stageOfItem } from "./describe";
import { DesignStage } from "./design";
import { DesignPops } from "./design-home";
import { FindReplace } from "./find-replace";
import { BuilderFrame, previewUrl, useBuilderWay } from "./frame";
import { BIcon } from "./icons";
import { ItemPop } from "./item-pop";
import { LockedWords } from "./locked";
import { PublishStage } from "./publish";
import { ReviewStage } from "./review";
import type { BankChoice } from "./test-panels";
import type { ViewWidth } from "./toolbar";
import { useClaude } from "./use-claude";
import { useCourseDoc } from "./use-course-doc";

const isPop = (s: string | null): s is DesignPop =>
  s === "home" || s === "look" || s === "style" || s === "map" || s === "preview" || s === "module";

type Place = {
  stage: StageKey;
  itemId: string | null;
  partId: string | null;
  blockId: string | null;
  pop: DesignPop | null;
};

/**
 * Where a move lands (decision 0072). The Design screen is the Outline's place: the Brief opens it with the course
 * home's editor, and Look with the cover and icon. An item is still worked on in its own editor, on Content or Test
 * (with none named, the first there is), which is part of Design.
 */
function settle(p: Place): Place {
  if (p.stage === "brief") return { ...p, stage: "outline", itemId: null, pop: p.pop ?? "home" };
  if (p.stage === "look") return { ...p, stage: "outline", itemId: null, pop: p.pop ?? "look" };
  if (p.stage !== "outline") return { ...p, pop: null };
  return p;
}

function readPlace(search: string): Place {
  const p = new URLSearchParams(search);
  const stage = p.get("stage");
  const open = p.get("open");
  // The Design screen with an item named is that item open in its pop-up (decision 0074): its editor, on Content or
  // Test as the item's kind says (put right once the course is known).
  const item = p.get("item");
  return settle({
    stage: stage === "design" ? (item ? "content" : "outline") : isStage(stage) ? stage : "outline",
    itemId: p.get("item"),
    partId: p.get("part"),
    blockId: p.get("block"),
    pop: isPop(open) ? open : null,
  });
}

/** The page's address for a place: the Design screen is "design", whatever led to it. */
function placeQuery(from: string, next: Place): string {
  const query = new URLSearchParams(from);
  // An item's editor is a pop-up over the Design screen (decision 0074): its address is Design with the item named.
  query.set(
    "stage",
    next.stage === "outline" || next.stage === "content" || next.stage === "test" ? "design" : next.stage,
  );
  for (const [key, value] of [
    ["item", next.itemId],
    ["part", next.partId],
    ["block", next.blockId],
    ["open", next.pop],
  ] as const) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  query.delete("import");
  return `?${query}`;
}

/**
 * The course builder (docs/features/course-builder.md, decision 0020): one workflow for every course, in seven
 * stages. This holds the course as it is being edited, saves it as the author works, and shows the stage the
 * page's address names. Moving between stages never reloads the course, so nothing typed is lost on the way.
 */
export function CourseBuilder({ data, guides }: { data: BuilderData; guides?: readonly string[] }) {
  const course = data.course;
  const location = useLocation();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const act = useFetcher<ActionReply>();
  const reply = act.data?.message ? act.data : null;
  const [way, setWay] = useBuilderWay(course.id, data.way);
  const mode = way === "claude" ? "ai" : "manual";
  const [leftTab, setLeftTab] = useState<"parts" | "library">("parts");
  const [view, setView] = useState<ViewWidth>("desktop");
  const [comparingNow, setComparing] = useState(false);
  const [finding, setFinding] = useState(false);
  const [goneTo, setGoneTo] = useState<string | null>(null);
  const designTour = useScreenTour(DESIGN_TOUR);
  const [uploaded, setUploaded] = useState<CourseMedia[]>([]);
  // Names of files uploaded here that the library does not list (captions).
  const [named, setNamed] = useState<Record<string, string>>({});
  const doc = useCourseDoc(course.id, { doc: course.doc, rev: course.rev }, data.canEdit);
  const claude = useClaude(course.id, data.claude, {
    live: mode === "ai",
    beforeKeep: doc.saveNow,
    // Keep changes the course on the server: load it again, which starts the builder afresh on the new revision.
    afterKeep: () => void revalidator.revalidate(),
  });

  // Where the person is: the stage, and the item or part selected in it. It changes at once, and the page's
  // address follows a moment later (so a reload, Back and a copied link all land in the same place).
  const [at, setAt] = useState(() => readPlace(location.search));
  const atNow = useRef(at);
  const asked = useRef(location.search);
  useEffect(() => {
    // The address changed without the builder asking: Back, Forward or a link. Follow it.
    if (location.search === asked.current) return;
    asked.current = location.search;
    atNow.current = readPlace(location.search);
    setAt(atNow.current);
  }, [location.search]);
  // An old address (the Brief, Outline, Look, or Content and Test with nothing chosen) becomes the Design screen's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arriving.
  useEffect(() => {
    // The builder's own address, with no stage named, is the Design screen already: it is left as it is.
    if (!new URLSearchParams(location.search).has("stage")) return;
    const want = placeQuery(location.search, atNow.current);
    if (want === location.search) return;
    asked.current = want;
    void navigate({ search: want }, { replace: true, preventScrollReset: true });
  }, []);
  const go: Builder["go"] = useCallback(
    (to) => {
      const now = atNow.current;
      const next = settle({
        stage: to.stage ?? now.stage,
        itemId: to.item !== undefined ? to.item || null : to.stage ? null : now.itemId,
        partId: to.part !== undefined ? to.part || null : to.stage ? null : now.partId,
        blockId: to.block || null,
        pop: to.pop !== undefined ? to.pop || null : to.stage ? null : now.pop,
      });
      // A move to another screen is a step Back returns from; a pop-up or a choice on the same screen is not.
      const stageChanged = next.stage !== now.stage;
      atNow.current = next;
      setAt(next);
      // From the address last asked for, which the page may not have reached yet: a second move made before the
      // first has arrived (Review, then Fix at once) must still be asked for, or the address stays a move behind.
      const search = placeQuery(asked.current, next);
      // Asking for the address the page already has, or is on its way to, would load the course again for nothing.
      if (search === asked.current) return;
      asked.current = search;
      void navigate({ search }, { replace: !stageChanged, preventScrollReset: !stageChanged });
    },
    [navigate],
  );
  // An item's editor shows the item named, or (from Content's or Test's old address) the first of its kind; and on
  // the stage its kind belongs to. With no such item there is nothing to open, and the Design screen shows.
  const place = useMemo((): Place => {
    if (at.stage !== "content" && at.stage !== "test") return at;
    const all = doc.doc.modules.flatMap((m) => m.items);
    const named = at.itemId ? all.find((i) => i.id === at.itemId) : undefined;
    if (at.itemId && !named) return { ...at, stage: "outline", itemId: null, blockId: null };
    const it = named ?? all.find((i) => stageOfItem(i) === at.stage);
    if (!it) return { ...at, stage: "outline", itemId: null, blockId: null };
    return { ...at, stage: stageOfItem(it), itemId: it.id };
  }, [at, doc.doc]);
  // The address follows what is open, so a reload or a copied link opens the same item.
  useEffect(() => {
    if (place.stage === at.stage && place.itemId === at.itemId) return;
    atNow.current = place;
    setAt(place);
    const search = placeQuery(asked.current, place);
    if (search === asked.current) return;
    asked.current = search;
    void navigate({ search }, { replace: true, preventScrollReset: true });
  }, [place, at, navigate]);
  const { stage, itemId, partId, blockId, pop } = place;
  // What was said belongs to the stage it was said on (decision 0083): Design, Review or Publish. Moving to another
  // stage leaves it behind, so "Removed. Undo brings it back." is never read out on Publish, nor "Comment reopened."
  // on Design. A line said as a move is made (Module added, with the move to Design) belongs to where it leads.
  const top = topStageOf(stage);
  const noticeAt = useRef<{ text: string; at: TopStage }>({ text: "", at: top });
  if (doc.notice !== noticeAt.current.text)
    noticeAt.current = { text: doc.notice, at: topStageOf(atNow.current.stage) };
  const notice = noticeAt.current.at === top ? doc.notice : "";
  const clearNotice = doc.setNotice;
  useEffect(() => {
    if (noticeAt.current.at !== top && noticeAt.current.text) clearNotice("");
  }, [top, clearNotice]);
  // What Claude's panel last said ("Removed from the list.") stays on the stage it was said on, too.
  const clearClaude = useRef(claude.clearMessage);
  clearClaude.current = claude.clearMessage;
  const claudeAt = useRef(top);
  useEffect(() => {
    if (claudeAt.current === top) return;
    claudeAt.current = top;
    clearClaude.current();
  }, [top]);
  const repliedAt = useRef<{ reply: ActionReply | null; at: TopStage }>({ reply: null, at: top });
  if (reply !== repliedAt.current.reply) repliedAt.current = { reply, at: topStageOf(atNow.current.stage) };
  const message = reply && repliedAt.current.at === top ? reply : null;
  // Compare is about what is designed: going to Review or Publish ends it.
  useEffect(() => {
    if (stage === "review" || stage === "publish") setComparing(false);
    // The comment Go to it led to is shown with its item: closing the item puts it away.
    if (stage !== "content" && stage !== "test") setGoneTo(null);
  }, [stage]);

  const addonBlock = useAddonBlockCheck();
  const facts: StageFacts = useMemo(
    () => ({
      state: course.state,
      publishedVersion: course.publishedVersion,
      isTemplate: course.isTemplate,
      banks: data.banks as BankChoice[],
      openComments: data.review.openComments,
      lastOutcome: data.review.lastOutcome,
      addonBlock,
      packageHolds: data.packageHolds,
    }),
    [
      course.state,
      course.publishedVersion,
      course.isTemplate,
      data.banks,
      data.review,
      addonBlock,
      data.packageHolds,
    ],
  );
  const checks = useMemo(() => stageChecks(doc.doc, facts), [doc.doc, facts]);
  const live = data.live;
  const changes = useMemo(() => (live ? compareCourse(live.doc, doc.doc) : []), [live, doc.doc]);
  const comparing = comparingNow && live !== null;
  const media = useMemo(() => {
    const known = new Set(data.media.map((m) => m.key));
    return [...uploaded.filter((m) => !known.has(m.key)), ...data.media];
  }, [uploaded, data.media]);
  const statuses = useMemo(() => stageStatuses(doc.doc, facts), [doc.doc, facts]);
  const history = useMemo(
    () => ({
      undo: doc.undo,
      redo: doc.redo,
      canUndo: data.canEdit && doc.canUndo,
      canRedo: data.canEdit && doc.canRedo,
      said: doc.said,
    }),
    [doc.undo, doc.redo, doc.canUndo, doc.canRedo, doc.said, data.canEdit],
  );

  const builder: Builder = {
    data,
    courseId: course.id,
    doc: doc.doc,
    update: doc.update,
    editable: data.canEdit,
    setNotice: doc.setNotice,
    notice,
    stage,
    itemId,
    partId,
    blockId,
    pop,
    go,
    checks,
    statuses,
    mode,
    way,
    leftTab,
    setLeftTab,
    view,
    setView,
    claude,
    saveStatus: doc.status,
    act,
    history,
    goneTo,
    goToComment: (t) => {
      const it = doc.doc.modules.flatMap((m) => m.items).find((i) => i.id === t.itemId);
      if (!it) return;
      setGoneTo(t.id);
      go({ stage: stageOfItem(it), item: it.id, block: t.blockId || null });
    },
    hideComment: () => setGoneTo(null),
    comparing,
    setComparing: (on) => {
      setComparing(on);
      // Compare takes the place of the Design screen or an item's editor; from Review or Publish it opens on Design.
      if (on && (stage === "review" || stage === "publish")) go({ stage: "outline" });
    },
    changes,
    media,
    addMedia: (m) => setUploaded((list) => (list.some((x) => x.key === m.key) ? list : [m, ...list])),
    fileName: (key) => named[key] ?? media.find((m) => m.key === key)?.name ?? data.fileNames[key] ?? null,
    nameFile: (key, name) => setNamed((n) => ({ ...n, [key]: name })),
    openFind: () => setFinding(true),
  };

  // What the right pane's button carries in one column: by yourself on Review, the open comments; otherwise the
  // drafts from Claude waiting.
  const draftsWaiting = claude.state?.drafts.length ?? 0;
  const openComments = data.review.openComments;
  const panelCount =
    way === "self" && stage === "review" && openComments > 0
      ? { n: openComments, words: openComments === 1 ? "open comment" : "open comments" }
      : undefined;
  const coach = useMemo(
    () => ({
      count: checks.filter(
        (c) => !c.ok && (stage === "outline" ? topStageOf(c.fix.stage) === "design" : c.fix.stage === stage),
      ).length,
      panel: <CoachPanel />,
    }),
    [checks, stage],
  );

  // Asked once, when a course has just been started: how to build it. On coming back to a course, what Claude sent.
  const [asking, setAsking] = useState(
    () => !data.wayChosen && data.canEdit && !course.isTemplate && isNewCourse(course.doc),
  );
  const [arrived, setArrived] = useState(false);
  const arrivedChecked = useRef(false);
  useEffect(() => {
    if (arrivedChecked.current || asking) return;
    arrivedChecked.current = true;
    const ids = (claude.state?.drafts ?? []).map((d) => d.id).sort();
    if (ids.length === 0) return;
    const key = `kanati-arrived-${course.id}`;
    let seen: string[] = [];
    try {
      seen = (window.sessionStorage.getItem(key) ?? "").split(",");
    } catch {
      // Storage may be out of reach (a private window): the question is then asked on each visit.
    }
    if (ids.every((id) => seen.includes(id))) return;
    try {
      window.sessionStorage.setItem(key, ids.join(","));
    } catch {
      // As above.
    }
    setArrived(true);
  }, [asking, claude.state, course.id]);

  const saved = doc.status.kind === "saved";
  // The stage's own main button, at the right of the top bar: Send for review on Review, Publish on Publish.
  // Where the site needs no review, a draft is published once its checks are done (decision 0075).
  const locked = publishLocked(course) || (course.state === "draft" && checks.some((c) => !c.ok));
  const main =
    stage === "review" && course.state === "draft" && data.canManage && !course.isTemplate ? (
      <button
        type="button"
        className="b-next"
        id="go-send"
        onClick={() => {
          const form = document.getElementById("send-h");
          form?.scrollIntoView({ block: "start" });
          document.querySelector<HTMLElement>('input[name="reviewerIds"], #review-due')?.focus();
        }}
      >
        Send for review
      </button>
    ) : stage === "publish" && !course.isTemplate && data.canManage ? (
      <button
        type="submit"
        form="publish-form"
        className="b-next"
        id="publish"
        disabled={locked || !saved || act.state !== "idle"}
        aria-describedby={locked ? "publish-why" : undefined}
      >
        <span>
          Publish<span className="b-nextv"> version {(course.publishedVersion ?? 0) + 1}</span>
        </span>
      </button>
    ) : null;
  const post = (intent: string, text: string, extra?: Record<string, string>) => (
    <act.Form method="post">
      <input type="hidden" name="intent" value={intent} />
      {extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button type="submit" disabled={!saved}>
        {text}
      </button>
    </act.Form>
  );
  const notes = (
    <div className="b-notes">
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? "b-msg-bad" : "b-msg-ok"}>
          {message.message} {message.link && <Link to={message.link.to}>{message.link.text}</Link>}
        </p>
      )}
      {(doc.status.kind === "error" || doc.status.kind === "conflict") && (
        <p role="alert" className="b-msg-bad" data-save-problem="">
          {doc.status.message}{" "}
          {doc.status.kind === "conflict" && (
            <button type="button" className="b-lnk" onClick={() => window.location.reload()}>
              Reload
            </button>
          )}
        </p>
      )}
      {!data.canEdit && !course.isTemplate && (
        <p className="b-banner" data-locked="">
          <LockedWords courseId={course.id} state={course.state} canManage={data.canManage} />
        </p>
      )}
    </div>
  );

  return (
    <BuilderProvider value={builder}>
      {designTour.node}
      <BuilderFrame
        course={{ ...course, title: doc.doc.details.title, icon: doc.doc.details.icon }}
        current={stage}
        saves
        statuses={statuses}
        way={way}
        onWay={setWay}
        draftsWaiting={draftsWaiting}
        panelCount={panelCount}
        leftName={
          (stage === "outline" || stage === "content" || stage === "test") && leftTab === "parts"
            ? "Modules"
            : "Library"
        }
        guides={guides}
        onStage={(to) => go({ stage: to })}
        main={main}
        // Review and Publish have no library on the left (decision 0086), so no room is kept for one and the foot
        // bar on a small screen offers only the right-hand panel.
        sides={{ left: stage !== "review" && stage !== "publish", right: true }}
        roles={
          course.isTemplate || !data.canManage
            ? null
            : [
                "designer",
                ...(data.canReview ? (["reviewer"] as const) : []),
                ...(data.isApprover ? (["approver"] as const) : []),
              ]
        }
        barHelp={
          (stage === "outline" ||
            stage === "content" ||
            stage === "test" ||
            stage === "review" ||
            stage === "publish") &&
          !comparing
        }
        coach={coach}
        history={history}
        notes={notes}
        compare={live ? { on: comparing, onToggle: () => builder.setComparing(!comparing) } : null}
        versions={<VersionsMenu />}
        more={
          <>
            {stage === "outline" && (
              <button
                type="button"
                id="take-tour"
                onClick={() =>
                  designTour.start(document.querySelector<HTMLElement>("#builder-bar summary.b-ib"))
                }
              >
                <BIcon name="help" size={16} />
                Take the tour
              </button>
            )}
            <button type="button" onClick={() => setFinding(true)} id="find-replace">
              <BIcon name="text" size={16} />
              Find and replace
            </button>
            <a href={previewUrl(course.id)} id="preview">
              <BIcon name="eye" size={16} />
              Preview as a learner
            </a>
            <hr />
            <Link to={`/admin/courses/${course.id}/sources`} id="sources">
              <BIcon name="folder" size={16} />
              Sources
              <span className="b-cnt">
                {data.sourceCount}
                <span className="sr-only"> {data.sourceCount === 1 ? "document" : "documents"}</span>
              </span>
            </Link>
            {data.claude && (
              <Link to={`/admin/courses/${course.id}/build`}>
                <BIcon name="spark" size={16} />
                Build with Claude
              </Link>
            )}
            {!course.isTemplate && (
              <Link to={`/admin/courses/${course.id}/learners`}>
                <BIcon name="people" size={16} />
                Learners
              </Link>
            )}
            {!course.isTemplate && (
              <Link to={`/admin/courses/${course.id}/review`}>
                <BIcon name="info" size={16} />
                Reviews
              </Link>
            )}
            <Link to="/admin/history">
              <BIcon name="clock" size={16} />
              Change history
            </Link>
            {data.canManage && (
              <>
                <hr />
                {post("copy", course.isTemplate ? "Copy this template" : "Copy this course")}
                {course.isTemplate
                  ? post("use", "New course from this template")
                  : post("template", "Save as a template")}
                {!course.isTemplate &&
                  course.publishedVersion !== null &&
                  post(
                    course.archived ? "restore" : "archive",
                    course.archived ? "Restore from the archive" : "Archive",
                  )}
              </>
            )}
          </>
        }
      >
        <p role="status" className="sr-only" data-builder-notice="">
          {notice}
        </p>
        {claude.message && !claude.message.error && (
          <p role="status" className="sr-only" data-claude-said="">
            {claude.message.text}
          </p>
        )}
        <p className="b-saveline sr-only" aria-live="polite" data-save-line="">
          {doc.status.kind === "saved" ? "All changes saved" : doc.status.kind === "saving" ? "Saving…" : ""}
        </p>
        {finding && <FindReplace onClose={() => setFinding(false)} />}
        {comparing && <CompareStage />}
        {stage === "outline" && !comparing && <DesignStage />}
        {(stage === "content" || stage === "test") && !comparing && (
          <>
            {/* The Design screen stays behind an item's pop-up, out of reach until it closes. */}
            <div className="b-behind" inert aria-hidden="true">
              <DesignStage />
            </div>
            <ItemPop />
          </>
        )}
        {stage === "review" && <ReviewStage />}
        {stage === "publish" && <PublishStage />}
        {!asking && !arrived && !comparing && <DesignPops />}
        {asking && (
          <StartQuestion
            initial={way}
            opensHome={stage === "outline" && pop === "home"}
            claude={claude}
            onDone={(w) => {
              setWay(w);
              setAsking(false);
            }}
          />
        )}
        {arrived && (
          <ArrivedDialog
            claude={claude}
            editable={data.canEdit}
            onOneByOne={() => {
              // Back from Claude, on the Design screen's Claude tab, lists every draft with Show me, Keep and Discard.
              setWay("claude");
              go({ stage: "outline" });
            }}
            onClose={() => setArrived(false)}
          />
        )}
      </BuilderFrame>
    </BuilderProvider>
  );
}
