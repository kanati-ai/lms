/**
 * Send to Claude (decision 0076, docs/features/course-builder.md, section 23): the words a new Claude chat opens with,
 * and the address that opens it, in the Claude app or in a browser. The words name the course and the jobs, and tell
 * Claude to read its briefing, to work only from the course's sources and to send its work back through the
 * connection. They are typed into the chat for the person, who sends them. Nothing here reads or writes anything.
 */

/** Where the person uses Claude: its desktop app or a web browser. Asked once, remembered in this browser. */
export type ClaudeOpens = "app" | "browser";
export const CLAUDE_OPENS_KEY = "kanati-claude-opens";
export const isClaudeOpens = (v: unknown): v is ClaudeOpens => v === "app" || v === "browser";

/**
 * The most characters the words may take, so the address stays well within what browsers and Claude accept. Jobs
 * that do not fit are counted instead: Claude collects every one of them with collect_course_requests anyway.
 */
export const SEND_TEXT_LIMIT = 1_000;

export type SendJob = { action: string; where: string };

const one = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * How the work comes back, the same for every request: as drafts through the connection, checked as landed with
 * read_course before Claude says it is done, so you never come back to a course that looks as if nothing arrived.
 */
const BACK = (site: string) =>
  `Send each piece of work back through the ${site} connection as a draft for me to keep or discard. Before you say you are done, check your drafts landed by reading the course back with read_course, then tell me what is waiting.`;

/**
 * The words Start in Claude opens a new chat with, for a course just started (decision 0076): build the whole course
 * from its sources, asking first what it needs.
 */
export function buildText(
  courseTitle: string,
  siteName: string,
  courseId: string,
  limit = SEND_TEXT_LIMIT,
): string {
  const title = one(courseTitle) || "Untitled course";
  const site = one(siteName) || "the site";
  const text = `Please build the course “${title}” in ${site} (its id is ${courseId}). First read your briefing with get_briefing, then start the build with collect_course_requests for that id, with build set to true. Read the course's source documents, and ask me what people should be able to do afterwards and who it is for. Then draft the brief, the outline, the pages, the questions and the icon, the brief and outline first.\nUse only the course's own sources, and ask me where they do not cover something. ${BACK(site)}`;
  return text.length > limit ? text.slice(0, limit) : text;
}

/** The words a new Claude chat opens with, at most `limit` characters. */
export function sendText(
  courseTitle: string,
  siteName: string,
  jobs: readonly SendJob[],
  limit = SEND_TEXT_LIMIT,
): string {
  const title = one(courseTitle) || "Untitled course";
  const site = one(siteName) || "the site";
  const head = `Please do my course requests for “${title}” in ${site}. First read your briefing with get_briefing. Then collect the requests with collect_course_requests.`;
  const tail = `\nUse only the course's own sources, and ask me where they do not cover something. ${BACK(site)}`;
  const lines = jobs.map((j) => `\n- ${one(j.action)}${one(j.where) ? ` (${one(j.where)})` : ""}`);
  const intro = lines.length ? `\nThe requests:` : "";
  let text = `${head}${intro}${lines.join("")}${tail}`;
  // Too long: keep as many jobs as fit, and say how many more Claude will find when it collects them.
  for (let n = lines.length - 1; text.length > limit && n >= 0; n--) {
    const more = `\n- and ${lines.length - n} more`;
    text = `${head}${n > 0 ? intro : ""}${lines.slice(0, n).join("")}${n > 0 ? more : ""}${tail}`;
  }
  if (text.length > limit) text = `${head}${tail}`;
  return text.length > limit ? text.slice(0, limit) : text;
}

/** The address that opens a new Claude chat with the words typed in, in the Claude app or in a browser. */
export function claudeChatLink(opens: ClaudeOpens, text: string): string {
  const q = encodeURIComponent(text);
  return opens === "app" ? `claude://claude.ai/new?q=${q}` : `https://claude.ai/new?q=${q}`;
}
