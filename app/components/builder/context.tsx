import { createContext, type ReactNode, useContext } from "react";
import type { FetcherWithComponents } from "react-router";
import type { Change } from "~/config/course-compare";
import type { Course, Item } from "~/config/course-model";
import { isStage, type StageCheck, type StageKey, type StageStatus } from "~/config/course-stages";
import type { BuilderData } from "~/server/course-builder.server";
import type { CourseMedia } from "~/server/courses.server";
import { type OfferContext, offersFor, ownPlace } from "./claude-jobs";
import { ClaudePanel } from "./claude-panel";
import type { BuilderMode, BuilderWay } from "./frame";
import { usePopSide } from "./pop-context";
import type { ViewWidth } from "./toolbar";
import type { ClaudeApi } from "./use-claude";
import type { SaveStatus, Update } from "./use-course-doc";

/**
 * A pop-up over the Design screen: the course home's editor, the cover and icon, the outcome map, the preview, and a
 * module's settings (decision 0074).
 */
export type DesignPop = "home" | "look" | "style" | "map" | "preview" | "module";

/** What every stage of the course builder is given (docs/features/course-builder.md). */
export type Builder = {
  data: BuilderData;
  courseId: string;
  doc: Course;
  update: Update;
  /** False while the course cannot be changed: in review, approved, or no permission. */
  editable: boolean;
  setNotice: (text: string) => void;
  /** What was last said to a screen reader on this screen, for the few things also shown where they happened. */
  notice: string;
  stage: StageKey;
  /** The item or part chosen within the stage, from the page's address. */
  itemId: string | null;
  partId: string | null;
  /** The block on the page to select on arriving, when Fix leads to one. */
  blockId: string | null;
  /** The pop-up open over the Design screen, if any (decision 0072). */
  pop: DesignPop | null;
  /**
   * Moves to a stage, an item or part in it and (with Fix) a block on a page; any other move leaves no block. The
   * Brief and Look open the Design screen with their pop-up; `pop` opens or (with null) closes one there.
   */
  go: (to: {
    stage?: StageKey;
    item?: string | null;
    part?: string | null;
    block?: string | null;
    pop?: DesignPop | null;
  }) => void;
  /**
   * The reviewer's comment that Go to it led to (decision 0093): shown where its item is edited, with the block or
   * the area of a picture it is on outlined, until it is hidden or the item is closed.
   */
  goneTo: string | null;
  /** Go to it: opens the comment's item at its block, and shows the comment there. */
  goToComment: (t: { id: string; itemId: string | null; blockId?: string }) => void;
  hideComment: () => void;
  checks: StageCheck[];
  statuses: Record<StageKey, StageStatus>;
  mode: BuilderMode;
  claude: ClaudeApi;
  saveStatus: SaveStatus;
  /**
   * Sends one of the course's actions to the server (send for review, publish, restore a version, copy). It
   * carries on if the person moves to another stage meanwhile, and the course is loaded again when it is done.
   */
  act: FetcherWithComponents<ActionReply>;
  /** Undo and Redo, first in the toolbar. */
  /** Undo and Redo, and what the last of them did in words (`said`), until the next change. */
  history: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; said: string };
  /** How the person is building: by themselves, with the coach or with Claude (Work with, in the right panel). */
  way: BuilderWay;
  /** What the left panel shows on Outline, Content and Test: the parts of the course, or its library. */
  leftTab: "parts" | "library";
  setLeftTab: (tab: "parts" | "library") => void;
  /** How a page is shown in the middle: at a computer's, a tablet's or a phone's width (View as, in the toolbar). */
  view: ViewWidth;
  setView: (w: ViewWidth) => void;
  /** Comparing the draft with the live version, and each change between them (none before one is live). */
  comparing: boolean;
  setComparing: (on: boolean) => void;
  changes: Change[];
  /** The course's media library, with anything uploaded on this page since it loaded. */
  media: CourseMedia[];
  addMedia: (m: CourseMedia) => void;
  /** The name a file of the course was uploaded with (a picture, a video, captions or a document), when known. */
  fileName: (key: string) => string | null;
  /** Remembers the name of a file just uploaded that the library does not list (a captions file). */
  nameFile: (key: string, name: string) => void;
  /** Opens Find and replace. */
  openFind: () => void;
};

export type ActionReply = { message: string; error: boolean; link?: { to: string; text: string } };

const Ctx = createContext<Builder | null>(null);
export const BuilderProvider = Ctx.Provider;
export function useBuilder(): Builder {
  const b = useContext(Ctx);
  if (!b) throw new Error("The course builder's parts are used inside the builder only.");
  return b;
}

export type Shared = Pick<Builder, "doc" | "update" | "editable">;

export function findItem(doc: Course, id: string | null): { m: number; i: number; item: Item } | null {
  if (!id) return null;
  for (let m = 0; m < doc.modules.length; m++) {
    const i = doc.modules[m]?.items.findIndex((x) => x.id === id) ?? -1;
    const item = doc.modules[m]?.items[i];
    if (i > -1 && item) return { m, i, item };
  }
  return null;
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const copy = [...list];
  const [x] = copy.splice(from, 1);
  if (x !== undefined) copy.splice(Math.max(0, Math.min(to, copy.length)), 0, x);
  return copy;
}

export const numberOrNull = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));

/**
 * Beside an item in its pop-up: the item's own settings, or, on the pop-up's Claude tab, Claude's panel for that item
 * alone (decision 0076). The coach and the library are the pop-up's other tabs.
 */
export function SidePanel({
  manual,
  offer,
  context,
  inPlace,
}: {
  manual: ReactNode;
  offer: OfferContext;
  context?: string;
  inPlace?: string[];
}) {
  const b = useBuilder();
  const side = usePopSide();
  if (side !== "claude") return <>{manual}</>;
  const itemId = offer.place === "content" || offer.place === "test" ? offer.item?.id : undefined;
  return (
    <ClaudePanel
      claude={b.claude}
      stage={itemId ? undefined : b.stage}
      itemId={itemId}
      onGo={(to) => {
        if (isStage(to)) b.go({ stage: to });
      }}
      offers={offersFor({ doc: b.doc, ...offer })}
      own={ownPlace({ doc: b.doc, ...offer })}
      context={context}
      editable={b.editable}
      inPlace={inPlace}
    />
  );
}
