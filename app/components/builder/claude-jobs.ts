import { CLAUDE_LIMITS, type ClaudeStage } from "~/config/course-claude";
import type { Block, Course, Item } from "~/config/course-model";
import type { BIconName } from "./icons";
import type { NewJob } from "./use-claude";

/**
 * The jobs the builder offers for Claude on each stage (docs/features/course-builder.md, "With Claude"): each fits
 * the stage and whatever is selected, and names it in the person's own words so the list reads on its own.
 * Review and Publish stay with the person, so nothing is offered there beyond a check of the whole course.
 */

export type JobOffer = NewJob & { stage: ClaudeStage; where: string; icon: BIconName };

export type OfferContext = {
  place: "sources" | "brief" | "outline" | "content" | "test" | "look" | "review" | "publish" | "build";
  doc?: Course;
  item?: Item | null;
  block?: Block | null;
  /** The selected block's place on its page, from 1. */
  blockNumber?: number;
  /** Claude cannot be connected here (the site has connections off, or the person's role cannot): what needs a connection is not offered. */
  claudeOff?: boolean;
};

const BLOCK_WORD: Record<Block["type"], string> = {
  heading: "heading",
  text: "paragraph",
  callout: "callout",
  image: "picture",
  video: "video",
  document: "document",
  table: "table",
  steps: "list of steps",
  example: "worked example",
  question: "quick question",
  addon: "block from an add-on",
};

export function offersFor(c: OfferContext): JobOffer[] {
  const item = c.item ?? null;
  switch (c.place) {
    case "sources":
      return [
        { stage: "sources", action: "Draft the brief from these sources", where: "The brief", icon: "page" },
        {
          stage: "sources",
          action: "Find what the sources cover that the course does not",
          where: "The whole course",
          icon: "list",
        },
        {
          stage: "sources",
          action: "Check every page against the sources",
          where: "The whole course",
          icon: "exam",
        },
      ];
    case "brief":
      return [
        {
          stage: "brief",
          action: "Draft the course home from the sources",
          where: "The course home",
          icon: "page",
        },
        { stage: "brief", action: "Suggest three summaries", where: "The summary", icon: "text" },
        { stage: "brief", action: "Check each outcome can be tested", where: "The outcomes", icon: "check" },
      ];
    case "outline":
      return [
        {
          stage: "outline",
          action: "Propose modules from the course home",
          where: "The modules",
          icon: "list",
        },
        { stage: "outline", action: "Balance the modules", where: "The modules", icon: "swap" },
        {
          stage: "outline",
          action: "Add a knowledge check to every module",
          where: "The modules",
          icon: "check",
        },
      ];
    case "content": {
      if (!item) return [];
      const name = `“${item.title || "Untitled"}”`;
      if (item.kind !== "page")
        return item.kind === "video"
          ? [
              {
                stage: "content",
                action: "Tidy the transcript into paragraphs",
                where: name,
                itemId: item.id,
                icon: "text",
              },
            ]
          : [];
      const offers: JobOffer[] = [];
      const b = c.block;
      if (b && b.type !== "image") {
        const where = `${name}, ${BLOCK_WORD[b.type]} ${c.blockNumber ?? ""}`.trim();
        const at = { stage: "content" as const, where, itemId: item.id, blockId: b.id };
        offers.push(
          { ...at, action: "Make it plainer", icon: "text" },
          { ...at, action: "Shorten it", icon: "crop" },
        );
        if (b.type === "text") offers.push({ ...at, action: "Turn it into steps", icon: "list" });
      }
      offers.push({
        stage: "content",
        action: "Write the whole page from the outline",
        where: name,
        itemId: item.id,
        icon: "page",
      });
      return offers;
    }
    case "test": {
      if (!item) return [];
      const name = `“${item.title || "Untitled"}”`;
      const at = { stage: "test" as const, where: name, itemId: item.id };
      return [
        { ...at, action: "Write 6 questions", icon: "check" },
        { ...at, action: "Check every question has one clear answer", icon: "exam" },
        { ...at, action: "Write feedback for wrong answers", icon: "text" },
      ];
    }
    case "look":
      // Claude's icons come back through its connection to the builder, so they are offered only where it can connect.
      return [
        ...(c.claudeOff
          ? []
          : [
              {
                stage: "look" as const,
                action: "Draw three icons to choose from",
                where: "The icon and cover",
                icon: "spark" as const,
              },
            ]),
        { stage: "look", action: "Write the card wording", where: "The card wording", icon: "text" },
      ];
    case "review":
      return [
        {
          stage: "content",
          action: "Check the whole course against the brief",
          where: "The whole course",
          icon: "exam",
        },
      ];
    default:
      return [];
  }
}

/**
 * What Add for Claude on a suggestion under Checks puts on the list (decision 0076): the job as the server keeps it,
 * for you and this course. A suggestion about an item is a job on that item; an outcome with no questions is a job
 * for the tests; anything else is a job for the course's outline.
 */
export function jobForSuggestion(
  s: { id: string; title: string; text: string; itemId: string | null },
  item: Item | undefined,
): NewJob & { stage: ClaudeStage } {
  const gap = /^gap-\d+-(.+)$/.exec(s.id)?.[1];
  const stage: ClaudeStage = item
    ? item.kind === "check" || item.kind === "exam"
      ? "test"
      : "content"
    : gap === "not tested" || gap === "no practice"
      ? "test"
      : "outline";
  const long = s.text.length > CHECK_WHERE;
  return {
    stage,
    action: s.title.length > CHECK_ACTION ? `${s.title.slice(0, CHECK_ACTION - 1)}…` : s.title,
    where: long ? `${s.text.slice(0, CHECK_WHERE - 1)}…` : s.text,
    ...(long ? { detail: s.text } : {}),
    ...(item ? { itemId: item.id } : {}),
  };
}
/** The longest job and where it points that the builder's list takes (app/config/request-shapes.ts). */
const CHECK_ACTION = 60;
const CHECK_WHERE = 200;

/** Whether a job like this one is already on the list and not yet taken by Claude. */
export const sameJob = (job: { action: string; where: string; status: string }, offer: JobOffer) =>
  job.action === offer.action &&
  job.where === offer.where &&
  (job.status === "waiting" || job.status === "handed_over");

/**
 * A request in the person's own words (docs/features/course-builder.md, section 37; decision 0092): what the request
 * is about, named as the ready-made requests name it, so the list reads on its own.
 */
export type OwnPlace = { stage: ClaudeStage; where: string; itemId?: string; blockId?: string };

/** The longest request of your own: the most a request's detail holds. */
export const OWN_REQUEST_MOST = CLAUDE_LIMITS.detail;

/** What a request of your own is about here: the selected block, the open item, or the part of the course on screen. */
export function ownPlace(c: OfferContext): OwnPlace | null {
  const item = c.item ?? null;
  const name = `“${item?.title || "Untitled"}”`;
  switch (c.place) {
    case "sources":
      return { stage: "sources", where: "The whole course" };
    case "brief":
      return { stage: "brief", where: "The course home" };
    case "outline":
      return { stage: "outline", where: "The modules" };
    case "look":
      return { stage: "look", where: "The icon and cover" };
    case "content": {
      if (!item) return null;
      const b = c.block;
      return b
        ? {
            stage: "content",
            where: `${name}, ${BLOCK_WORD[b.type]} ${c.blockNumber ?? ""}`.trim(),
            itemId: item.id,
            blockId: b.id,
          }
        : { stage: "content", where: name, itemId: item.id };
    }
    case "test":
      return item ? { stage: "test", where: name, itemId: item.id } : null;
    default:
      return null;
  }
}

/**
 * The request as the list keeps it: its first words are its name on the list, and the whole of it goes to Claude as
 * the detail when it is longer than a name can be.
 */
export function ownJob(words: string, at: OwnPlace): NewJob & { stage: ClaudeStage } {
  const text = words.trim().slice(0, OWN_REQUEST_MOST);
  const line = text.replace(/\s+/g, " ");
  const long = line.length > CHECK_ACTION || line !== text;
  return {
    ...at,
    action: line.length > CHECK_ACTION ? `${line.slice(0, CHECK_ACTION - 1)}…` : line,
    ...(long ? { detail: text } : {}),
  };
}

/** A request's own words in full, where its name on the list is only their start; "" for a ready-made request. */
export const ownWords = (job: { action: string; detail?: string }): string =>
  job.detail &&
  job.action.endsWith("…") &&
  job.detail.replace(/\s+/g, " ").startsWith(job.action.slice(0, -1))
    ? job.detail
    : "";
