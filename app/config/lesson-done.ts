/**
 * Whether the screen after a lesson may call it done (rule C23): only when it counts as done for the course. A page
 * the learner must mark as done, evidence staff must accept and a live session to attend are done only once their
 * status says so; anything else is done by being reached to its end.
 */
export function lessonCalledDone(
  item: { kind: string; doneWhen?: string },
  state: string | undefined,
): boolean {
  const waitsOnSomething =
    item.kind === "evidence" || item.kind === "live" || (item.kind === "page" && item.doneWhen === "marked");
  return !waitsOnSomething || state === "done";
}
