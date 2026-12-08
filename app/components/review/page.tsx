import { type ReactNode, useRef } from "react";
import type { CheckQuestions } from "~/components/check-view";
import { BlockView, ItemView } from "~/components/course-player";
import { type PreviewAttempts, type ScormContext, ScormView } from "~/components/scorm-player";
import {
  type Block,
  type Item,
  isMediaBlock,
  kindLabel,
  mediaKey,
  moduleHeading,
  widthOf,
} from "~/config/course-model";
import type { ViewPage } from "~/config/course-view";
import { examSummary } from "~/config/exam-engine";
import { type Anchor, type Area, blockWording, canSuggest } from "~/config/review-model";
import { CommentButton, Margin, Pins, useReviewing } from "./comments";
import { RvIcon } from "./icons";
import { AreaLayer, Moments } from "./marks";
import { Changed } from "./overview";
import { placeKey } from "./places";

/**
 * One page of the course under review (docs/features/course-reviews.md, "A page"): the page as the learner sees
 * it, drawn by the course view's own components, with a margin beside each block for its Comment button and pins,
 * and the page's settings in a line at its foot.
 */

/** What decides how the learner meets the page, in a line. */
function settingsLine(item: Item): string {
  const lines: string[] = [
    `${kindLabel(item.kind)}; ${item.kind === "check" ? "practice only" : item.required ? "required" : "optional"}.`,
  ];
  if (item.kind === "page")
    lines.push(
      item.doneWhen === "end"
        ? "Done when the learner reaches the end."
        : "Done when the learner marks it done.",
    );
  if (item.kind === "scorm")
    lines.push(
      `Done when the package reports ${item.doneWhen === "either" ? "completed or passed" : item.doneWhen === "passed" ? "a pass" : "completed"}${item.passMark !== null ? `, pass mark ${item.passMark}%` : ""}; ${item.attempts ?? "unlimited"} attempts.`,
    );
  if (item.kind === "check")
    lines.push(
      item.mode === "draw"
        ? `${item.drawCount} questions drawn at random each try.`
        : `${item.questionIds.length} chosen questions.`,
    );
  return lines.join(" ");
}

/** An area of a picture being marked: the picture's place, and what to do with the box once drawn. */
export type Marking = { place: string; onMarked: (area: Area) => void; onStop: () => void };

/**
 * One block of a page under review, with its margin: a Comment button and pins for every block, Suggest an edit
 * for a block of words, and for a picture Mark an area, with the marked areas drawn over it.
 */
function BlockRow({
  itemId,
  block: b,
  changed,
  marking,
}: {
  itemId: string;
  block: Block;
  /** The round the block changed since, or null. */
  changed: number | null;
  marking: Marking | null;
}) {
  const anchor: Anchor = { kind: "item", itemId, blockId: b.id, quote: "" };
  const place = placeKey(anchor);
  const holder = useRef<HTMLDivElement>(null);
  const { open } = useReviewing();
  const picture = b.type === "image" && Boolean(b.imageKey);
  const mine = marking?.place === place ? marking : null;
  // Media set wider than the column keeps to it here, beside its margin; the reviewer is told the width learners get.
  const width = isMediaBlock(b) && mediaKey(b) ? widthOf(b) : "column";
  return (
    <div className={`rv-b${changed !== null ? " rv-chg" : ""}`} data-commentable data-place={place}>
      <div
        className={`rv-bc${picture ? " rv-pict" : ""}${mine ? " marking" : ""}`}
        data-quotable=""
        ref={holder}
      >
        <BlockView block={b} />
        {width !== "column" && (
          <p className="rv-wnote" data-media-width={width}>
            {width === "wide"
              ? "Learners see this wider than the reading column."
              : "Learners see this across the whole width of the page."}{" "}
            It keeps to the column here so its comments stay beside it.
          </p>
        )}
        {picture && (
          <AreaLayer
            holder={holder}
            comments={open.get(place) ?? []}
            marking={Boolean(mine)}
            onMarked={(a) => mine?.onMarked(a)}
            onStop={() => mine?.onStop()}
          />
        )}
        {b.type === "video" && b.fileKey && anchor.kind === "item" && (
          // A video between the words of a page: a comment at the moment it is at, and its moments' pins.
          <div className="rv-under rv-vunder">
            <Moments video={holder} anchor={anchor} comments={open.get(place) ?? []} />
          </div>
        )}
        {changed !== null && <Changed since={changed} />}
      </div>
      <Margin
        anchor={anchor}
        label={`this ${b.type === "image" ? "picture" : b.type}`}
        suggest={canSuggest(b) && blockWording(b) ? blockWording(b) : undefined}
        area={picture}
        question={b.type === "question"}
      />
    </div>
  );
}

/** What sits under a page that is one thing (a video, a document, a check, a package): its pins and its Comment button. */
function Under({ anchor, children }: { anchor: Anchor; children: ReactNode }) {
  return (
    <div className="rv-under" data-commentable data-place={placeKey(anchor)}>
      <Pins place={placeKey(anchor)} />
      {children}
    </div>
  );
}

export function ItemPage({
  page,
  scorm,
  checks,
  memory,
  location,
  onLocation,
  start,
  changed,
  since,
  marking,
}: {
  page: ViewPage;
  scorm: ScormContext | null;
  checks: CheckQuestions;
  memory: PreviewAttempts;
  /** The bookmark the package on this page last reported, so a comment can say which screen it is about. */
  location: string;
  onLocation: (location: string) => void;
  /** Opens the package at a bookmark, for a comment's "Go to it". */
  start?: { location: string; n: number };
  /** The ids of items and blocks that changed since the round before. */
  changed: Set<string>;
  since: number | null;
  /** While an area of a picture is being marked: where, and what to do with it. */
  marking: Marking | null;
}) {
  const it = page.item;
  const itemAnchor = { kind: "item", itemId: it.id, blockId: "", quote: "" } as const;
  const video = useRef<HTMLDivElement>(null);
  const { open, canComment } = useReviewing();
  const blocks = it.kind === "page" ? it.blocks : [];
  const settings: Anchor = { kind: "settings", itemId: it.id };
  return (
    <>
      <p className="cv-kick" data-page-part="">
        {page.test ? "Exam" : moduleHeading(page.part, page.module.title)}
      </p>
      <h1 className="cv-h1" id="page-title">
        {it.title}
      </h1>
      {since !== null && changed.has(it.id) && (
        <p className="rv-chgp">
          <Changed since={since} />
        </p>
      )}
      {canComment && blocks.length > 0 && (
        // What the tools beside each block are, in words, where the reviewer starts on the page.
        <p className="rv-key" data-tools-key="">
          <b>Beside each block:</b>
          <span>
            <RvIcon name="say" size={16} />
            Comment
          </span>
          {blocks.some((b) => canSuggest(b) && blockWording(b)) && (
            <span>
              <RvIcon name="edit" size={16} />
              Suggest an edit
            </span>
          )}
          {blocks.some((b) => b.type === "image" && b.imageKey) && (
            <span>
              <RvIcon name="box" size={16} />
              Mark an area of a picture
            </span>
          )}
        </p>
      )}
      {it.kind === "page" ? (
        <>
          {it.lead?.trim() && (
            <p className="cv-lead" data-page-lead="">
              {it.lead}
            </p>
          )}
          <div className="cv-body rv-blocks">
            {it.blocks.map((b) => (
              <BlockRow
                key={b.id}
                itemId={it.id}
                block={b}
                changed={since !== null && changed.has(b.id) ? since : null}
                marking={marking}
              />
            ))}
          </div>
        </>
      ) : it.kind === "scorm" ? (
        <>
          <div className="cv-body">
            <ScormView
              key={it.id}
              item={it}
              context={scorm}
              memory={memory}
              onLocation={onLocation}
              start={start}
            />
          </div>
          <Under anchor={{ kind: "screen", itemId: it.id, location: "", label: "" }}>
            <CommentButton
              words
              text="Comment on this screen"
              label="this screen"
              anchor={() => ({
                kind: "screen",
                itemId: it.id,
                location,
                label: location ? `at ${location}` : "first screen",
              })}
            />
            <span className="rv-at">
              {location
                ? `The package reports it is at "${location}".`
                : "The package has not reported a screen yet; the comment is pinned to the start."}
            </span>
          </Under>
        </>
      ) : (
        <>
          {it.kind === "exam" ? (
            <p className="rv-exam">{examSummary(it)}</p>
          ) : (
            <div className="cv-body" ref={video}>
              <ItemView item={it} scorm={scorm} memory={memory} checks={checks} />
            </div>
          )}
          <Under anchor={itemAnchor}>
            <CommentButton
              words
              anchor={itemAnchor}
              label={it.title}
              question={it.kind === "check" || it.kind === "exam"}
            />
            {it.kind === "video" && it.fileKey && (
              <Moments video={video} anchor={itemAnchor} comments={open.get(placeKey(itemAnchor)) ?? []} />
            )}
          </Under>
        </>
      )}
      <section className="rv-set rv-b" data-commentable data-place={placeKey(settings)} aria-label="Settings">
        <div className="rv-bc" data-quotable="">
          <span className="cv-kind">Settings</span>
          <p>{settingsLine(it)}</p>
        </div>
        <Margin anchor={settings} label={`the settings of ${it.title}`} />
      </section>
    </>
  );
}
