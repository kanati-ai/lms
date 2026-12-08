import type { ReactNode } from "react";
import type { OutcomeRow, outcomeMap } from "~/config/outcome-map";

/**
 * The outcome map as a table (docs/features/course-builder.md, "Outcome map"; decision 0094): each learning outcome
 * against the items that teach it, the practice that uses it and the exam that tests it, with the gaps marked. One
 * drawing, used by the designer's Outcome map and the reviewer's Overview, so both see the same thing under the
 * same names. How an item is named and opened, and anything more on an outcome's row, is the screen's own.
 */
export type OutcomeMap = ReturnType<typeof outcomeMap>;
type Named = OutcomeMap["untaught"][number];

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What the map says first: whether every outcome is taught, practised and tested. */
export function outcomeMapSummary(map: OutcomeMap, none: string): string {
  const gaps = map.rows.filter((r) => r.gaps.length > 0).length;
  return map.rows.length === 0
    ? none
    : gaps === 0
      ? "Every outcome is taught, practised and tested."
      : `${plural(gaps, "outcome")} ${gaps === 1 ? "has a gap" : "have gaps"}: each outcome needs a lesson, practice and exam questions.`;
}

export function OutcomeMapTable({
  map,
  item,
  rowActs,
  rowProps,
}: {
  map: OutcomeMap;
  /** An item's name as this screen shows it: a button or a link that opens it. */
  item: (it: Named) => ReactNode;
  /** More on an outcome's row, in a last column (the reviewer's Comment button). */
  rowActs?: { heading: string; cell: (row: OutcomeRow) => ReactNode };
  /** Attributes for an outcome's row. */
  rowProps?: (row: OutcomeRow) => Record<string, string | undefined>;
}) {
  const cell = (list: Named[], extra: string, gap: string) =>
    list.length === 0 ? (
      <span className="k-omapgap" data-gap="">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 2.5 14 13H2L8 2.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M8 6.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8" cy="11.2" r=".8" fill="currentColor" />
        </svg>
        {gap}
      </span>
    ) : (
      <>
        <ul className="k-omaplist">
          {list.map((it) => (
            <li key={it.id}>{item(it)}</li>
          ))}
        </ul>
        {extra && <span className="k-omapx">{extra}</span>}
      </>
    );
  return (
    <table className="k-omap" data-outcome-map="">
      <caption className="sr-only">
        Each outcome, with the items that teach it, practise it and test it
      </caption>
      <thead>
        <tr>
          <th scope="col">Outcome</th>
          <th scope="col">Taught by</th>
          <th scope="col">Practice</th>
          <th scope="col">Exam</th>
          {rowActs && (
            <th scope="col">
              <span className="sr-only">{rowActs.heading}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {map.rows.map((r) => (
          <tr
            key={r.index}
            className={r.gaps.length ? "gap" : ""}
            data-outcome-row={r.index + 1}
            {...(rowProps?.(r) ?? {})}
          >
            <th scope="row">
              <span className="k-omapn" aria-hidden="true">
                {r.index + 1}
              </span>
              <span className="k-omapt" data-quotable="">
                {r.text}
              </span>
            </th>
            <td>{cell(r.teach, "", "Not taught")}</td>
            <td>
              {cell(
                r.practice,
                r.practiceQuestions ? plural(r.practiceQuestions, "question") : "",
                "No practice",
              )}
            </td>
            <td>{cell(r.exam, r.examQuestions ? plural(r.examQuestions, "question") : "", "Not tested")}</td>
            {rowActs && <td className="k-omapa">{rowActs.cell(r)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
