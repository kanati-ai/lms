import { input } from "~/components/forms";
import { Term } from "~/components/term";
import { type ExamItem, paperVariety } from "~/config/exam-engine";

type Integrity = ExamItem["integrity"];
const LEVEL = {
  good: ["Good", "bg-[#1D5E3A]", 90],
  fair: ["Fair", "bg-[#B7791F]", 50],
  low: ["Low", "bg-[#8F2626]", 15],
} as const;

/** An exam's integrity settings (docs/features/exam-integrity.md): paper variety, resting, the record, the checks. */
export function IntegritySettings({
  item,
  ready,
  editable,
  onChange,
}: {
  item: ExamItem;
  /** Ready questions for each plan row. */
  ready: Record<string, number>;
  editable: boolean;
  onChange: (integrity: Integrity) => void;
}) {
  const v = item.integrity;
  const set = (patch: Partial<Integrity>) => onChange({ ...v, ...patch });
  const variety = paperVariety(item.plan, ready);
  const number = (
    key: "restAfter" | "fastSeconds" | "jumpPoints" | "leftTimes",
    label: string,
    fallback: number,
    min: number,
    max: number,
    unit?: string,
  ) => (
    <span className="inline-flex items-center gap-1">
      <label className="sr-only" htmlFor={`int-${key}`}>
        {label}
      </label>
      <input
        id={`int-${key}`}
        type="number"
        min={min}
        max={max}
        className={`${input} h-9 w-20`}
        disabled={!editable || v[key] === null}
        value={v[key] ?? fallback}
        onChange={(e) =>
          set({ [key]: Math.max(min, Math.min(max, Math.round(Number(e.target.value) || fallback))) })
        }
      />
      {unit}
    </span>
  );
  const toggle = (key: "restAfter" | "fastSeconds" | "jumpPoints" | "leftTimes", fallback: number) => ({
    checked: v[key] !== null,
    disabled: !editable,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.checked ? fallback : null }),
  });
  const box = "mt-0.5 h-6 w-6 shrink-0 accent-[#185FA5]";
  const row = "flex items-start gap-3 text-sm";
  return (
    <section
      aria-labelledby="integrity-h"
      className="space-y-4 rounded-xl border border-[#E6E9EF] p-3 dark:border-gray-800"
    >
      <h3 id="integrity-h" className="font-semibold">
        <Term text={"Exam integrity"} />
      </h3>
      <div className="space-y-2">
        <p className="text-sm font-semibold">A different paper for each candidate</p>
        {item.plan.length === 0 ? (
          <p className="text-sm text-[#5B6574] dark:text-gray-400">
            Add rows to the plan to see how varied papers will be.
          </p>
        ) : (
          <>
            <table className="w-full text-sm">
              <caption className="sr-only">Paper variety for each row of the plan</caption>
              <thead>
                <tr className="text-left text-[#5B6574] dark:text-gray-400">
                  <th scope="col" className="p-1 font-semibold">
                    Row
                  </th>
                  <th scope="col" className="p-1 font-semibold">
                    Draws
                  </th>
                  <th scope="col" className="p-1 font-semibold">
                    Ready
                  </th>
                  <th scope="col" className="p-1 font-semibold">
                    Variety
                  </th>
                </tr>
              </thead>
              <tbody>
                {variety.rows.map((r, i) => {
                  const [word, colour, width] = LEVEL[r.level];
                  return (
                    <tr key={r.rowId}>
                      <td className="p-1">{item.plan[i]?.topic || `Row ${i + 1}`}</td>
                      <td className="p-1">{r.draws}</td>
                      <td className="p-1">{r.ready}</td>
                      <td className="p-1">
                        <span
                          className="mr-2 inline-block h-2 w-16 overflow-hidden rounded-full bg-[#E6E9EF] align-middle dark:bg-gray-800"
                          aria-hidden="true"
                        >
                          <span className={`block h-full ${colour}`} style={{ width: `${width}%` }} />
                        </span>
                        {word}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-xs text-[#5B6574] dark:text-gray-400">
              Two candidates' papers would share about {variety.shared} of {variety.total} questions on
              average. A person's next attempt draws questions they have not seen first.
            </p>
          </>
        )}
        <div className={row}>
          <input
            type="checkbox"
            className={box}
            aria-label={`Rest questions shown more than ${v.restAfter ?? 150} times: they are not drawn again until a designer brings them back.`}
            {...toggle("restAfter", 150)}
          />
          <span>
            Rest questions shown more than{" "}
            {number("restAfter", "Times shown before a question is rested", 150, 10, 100000)} times: they are
            not drawn again until a designer brings them back.
          </span>
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold">A record of each attempt</p>
        {(
          [
            [
              "record",
              "Record leaving the exam page or window, leaving full screen, pasting, reloading the page and time on each question",
            ],
            ["fullScreen", "Ask candidates to use full screen"],
            ["blockPaste", "Block pasting into answers"],
          ] as const
        ).map(([key, text]) => (
          <label key={key} className={row}>
            <input
              type="checkbox"
              className={box}
              checked={v[key]}
              disabled={!editable || (key !== "record" && !v.record)}
              onChange={(e) => set({ [key]: e.target.checked })}
            />
            {text}
          </label>
        ))}
        <p className="text-xs text-[#5B6574] dark:text-gray-400">
          Candidates are told before they start what is recorded. The record is for administrators; it never
          fails anyone or changes a result.
        </p>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold">
          <Term text={"Answer-pattern checks after the exam"} />
        </p>
        <label className={row}>
          <input
            type="checkbox"
            className={box}
            checked={v.sharedWrong}
            disabled={!editable}
            onChange={(e) => set({ sharedWrong: e.target.checked })}
          />
          Two candidates sharing most of the same wrong answers
        </label>
        <div className={row}>
          <input
            type="checkbox"
            className={box}
            aria-label={`Three or more correct answers in under ${v.fastSeconds ?? 5} seconds each`}
            {...toggle("fastSeconds", 5)}
          />
          <span>
            Three or more correct answers in under{" "}
            {number("fastSeconds", "Seconds for a fast answer", 5, 1, 60)} seconds each
          </span>
        </div>
        <div className={row}>
          <input
            type="checkbox"
            className={box}
            aria-label={`A score jump of more than ${v.jumpPoints ?? 40} points between attempts`}
            {...toggle("jumpPoints", 40)}
          />
          <span>
            A score jump of more than {number("jumpPoints", "Points for a score jump", 40, 1, 100)} points
            between attempts
          </span>
        </div>
        <div className={row}>
          <input
            type="checkbox"
            className={box}
            aria-label={`Leaving the exam page more than ${v.leftTimes ?? 5} times`}
            {...toggle("leftTimes", 5)}
          />
          <span>
            Leaving the exam page more than {number("leftTimes", "Times leaving the page", 5, 1, 100)} times
          </span>
        </div>
        <p className="text-xs text-[#5B6574] dark:text-gray-400">
          Anything flagged goes to the Exam integrity report. The only outcomes are no action or a free retake
          on a different paper. Flags never change a result, are never shown to the candidate on the site (a
          free retake is offered without saying why) and are never sent to another system. Fast correct
          answers and leaving the exam page are checked only when A record of each attempt is on.
        </p>
      </div>
    </section>
  );
}
