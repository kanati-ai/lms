import { type CSSProperties, type PointerEvent, useEffect, useState } from "react";
import { PickLink, RangeLink, ShowLink, type Shown } from "~/components/dash-pick";
import {
  addDays,
  CHIP_TURNS,
  changeWords,
  chipLanes,
  curveThrough,
  daysBetween,
  isWeekend,
  longDay,
  placeOf,
  RANGE_WORDS,
  RANGES,
  scaleLines,
  shortDay,
  weekDay,
} from "~/lib/dashboard-time";
import { useTerms } from "~/lib/terms";
import type { Dashboard } from "~/server/dashboard.server";

/**
 * The site in time: the dashboard's one picture (docs/features/dashboard.md). A line of daily figures for this
 * month up to today, with the deadlines coming up as chips on the same time line. Today is marked in the accent,
 * the only colour in the picture apart from red for people overdue. A deadline's mark is a hollow ring in the page's
 * own grey and people overdue a solid red dot, so the two differ in shape as well as colour, whatever a course's
 * own colour is (a course's colour can be red or pink, and was once mistaken for overdue).
 * Choosing a chip shows that deadline in the right panel. The same figures are under it as a table.
 */

type Time = NonNullable<Dashboard["time"]>;
type Day = Time["days"][number];

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
/** Hours to one decimal place below ten, whole above. */
export const hoursWords = (h: number) =>
  `${(h >= 10 ? Math.round(h) : Math.round(h * 10) / 10).toLocaleString("en-GB")} h`;

const SERIES: Record<
  Shown,
  {
    label: string;
    /** What the line is, for a screen reader and the table's heading. */
    name: string;
    value: (d: Day) => number;
    /** A day's figure in words, as the pointer's label says it. */
    unit: (v: number) => string;
    /** What the picture says with nothing to draw, given "this month" or the like. */
    none: (range: string) => string;
    whole: boolean;
  }
> = {
  active: {
    label: "Activity",
    name: "People active",
    value: (d) => d.active,
    unit: (v) => `${v.toLocaleString("en-GB")} active`,
    none: (r) => `Nobody has been active yet ${r}.`,
    whole: true,
  },
  finished: {
    label: "Finished",
    name: "Courses finished so far",
    value: (d) => d.finished,
    unit: (v) => `${v.toLocaleString("en-GB")} finished so far`,
    none: (r) => `No courses finished yet ${r}.`,
    whole: true,
  },
  time: {
    label: "Time",
    name: "Hours spent learning",
    value: (d) => d.hours,
    unit: (v) => hoursWords(v),
    none: (r) => `No learning time recorded yet ${r}.`,
    whole: false,
  },
};

/** The item a deadline is in the right panel. */
export const deadlineItem = (d: { courseId: string; day: string }) => `due:${d.courseId}:${d.day}`;

/** How far off a day is, in words: "today", "tomorrow", "in 9 days". */
export function inDays(today: string, day: string): string {
  const n = daysBetween(today, day);
  return n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
}

const pct = (share: number) => `${Math.round(share * 10000) / 100}%`;

export function SiteInTime({ time, shown }: { time: Time; shown: Shown }) {
  const { t } = useTerms();
  const [hover, setHover] = useState<number | null>(null);
  // The label that follows the pointer closes with Escape without moving the pointer (WCAG 1.4.13); moving the
  // pointer shows it again.
  useEffect(() => {
    if (hover === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHover(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hover]);
  const series = SERIES[shown];
  const values = time.days.map(series.value);
  const max = Math.max(0, ...values);
  const top = max > 0 ? max * 1.15 : 1;
  const x = (day: string) => placeOf(day, time.from, time.to);
  const y = (v: number) => v / top;
  const todayX = x(time.today);
  const todayValue = values.at(-1) ?? 0;
  const span = Math.max(1, daysBetween(time.from, time.to));

  // The chips: people overdue first (where the first of them became so, or the start of the line), then each
  // deadline coming up, soonest first.
  const marks = [
    ...(time.overdue
      ? [
          {
            item: "overdue",
            // The later of the two days: a day before the line starts is drawn at its start.
            day: [time.from, time.overdue.since].sort()[1] as string,
            colour: "var(--bad)",
            over: true,
            name: time.overdue.course ?? plural(time.overdue.courses, "course", "courses"),
            text: `${time.overdue.people.toLocaleString("en-GB")} overdue`,
            more: `since ${longDay(time.overdue.since)}`,
          },
        ]
      : []),
    ...time.deadlines.map((d) => ({
      item: deadlineItem(d),
      day: d.day,
      // A ring, not the course's colour: see the note at the top.
      colour: undefined,
      over: false,
      name: d.title,
      text: `${d.people.toLocaleString("en-GB")} due ${shortDay(d.day)}`,
      more: inDays(time.today, d.day),
    })),
  ];
  // A deadline past the end of the line (a week's line ends a week ahead) is listed under the picture, not drawn.
  const onLine = marks.map((m) => m.day <= time.to);
  const placed = chipLanes(marks.filter((_, i) => onLine[i]).map((m) => x(m.day)));
  let k = 0;
  const lanes = onLine.map((on) => (on ? (placed[k++] ?? null) : null));
  const laneCount = Math.max(0, ...lanes.map((l) => (l === null ? 0 : l + 1)));
  const valueOn = (day: string) => (day <= time.today ? (values[daysBetween(time.from, day)] ?? 0) : 0);

  const next = time.deadlines[0];
  const deadlineWords = next
    ? `next deadline ${inDays(time.today, next.day)}`
    : "no deadlines in the next four weeks";
  const words = RANGE_WORDS[time.range];
  // The headline, and how it compares with the range before up to the same point: today against the same day of
  // the range before, or the range so far against the same days of the one before.
  const head =
    shown === "active"
      ? {
          big: todayValue.toLocaleString("en-GB"),
          sub: `active today · ${deadlineWords}`,
          change: changeWords(todayValue, time.before.active, words.last),
        }
      : shown === "finished"
        ? {
            big: todayValue.toLocaleString("en-GB"),
            sub: t(todayValue === 1 ? `course finished ${words.this}` : `courses finished ${words.this}`),
            change: changeWords(todayValue, time.before.finished, words.last),
          }
        : {
            big: hoursWords(time.rangeHours),
            sub: `spent learning ${words.this}`,
            change: changeWords(time.rangeHours, time.before.hours, words.last, hoursWords),
          };

  const best = time.days.reduce<Day | null>(
    (b, d) => (b && series.value(b) >= series.value(d) ? b : d),
    null,
  );
  const summary =
    max > 0 && best
      ? `${t(series.name)} each day from ${longDay(time.from)} to today, ${longDay(time.today)}: ${series.unit(todayValue)} today, and the most was ${series.unit(series.value(best))} on ${weekDay(best.day)}. The figures for each day are in the table under the picture.`
      : t(series.none(words.this));

  const points = values.map((v, i) => [(i / span) * 100, 100 - y(v) * 100] as const);
  const line = curveThrough(points);
  // Weekends are shaded while the line is short enough for them to be told apart (up to a quarter).
  const weekends: [number, number][] = [];
  for (let i = 0; i <= span && span <= 130; i++) {
    const day = addDays(time.from, i);
    if (isWeekend(day) && (i === 0 || !isWeekend(addDays(day, -1)))) {
      const end = isWeekend(addDays(day, 1)) ? i + 1.5 : i + 0.5;
      weekends.push([Math.max(0, ((i - 0.5) / span) * 100), Math.min(100, (end / span) * 100)]);
    }
  }
  // The days named under the line: every day of a week, every seven days of a month or quarter, and the first of
  // each month over a year.
  const labels: string[] = [];
  if (time.range === "year") {
    for (let i = 0; i <= span; i++) {
      const day = addDays(time.from, i);
      if (day.endsWith("-01")) labels.push(day);
    }
  } else {
    const step = time.range === "week" ? 1 : time.range === "quarter" ? 14 : 7;
    for (let i = 0; i <= span; i += step) labels.push(addDays(time.from, i));
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if ((e.target as Element).closest?.("a")) return setHover(null);
    const i = Math.round(((e.clientX - box.left) / box.width) * span);
    setHover(i >= 0 && i < values.length ? i : null);
  };
  const hovered = hover === null ? null : time.days[hover];

  return (
    <section className="k-dtile k-dhero" aria-labelledby="time-h" data-shown={shown}>
      <div className="k-dhh">
        <span className="k-dnow" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              d="M3 12.5h4l2.5-6 4 11 2.5-5h5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <div className="k-dhw">
          <h2 id="time-h" className="sr-only">
            The site in time
          </h2>
          <div className="k-dbigrow">
            <p className="k-dbig" data-time-figure="">
              {head.big}
            </p>
            {/* The comparison says which way in words (a plus or minus), so its colour is never the only sign. */}
            <p className="k-dchg" data-dir={head.change.dir} data-time-change="">
              {head.change.words}
            </p>
          </div>
          <p className="k-dsub">{head.sub}</p>
        </div>
        <div className="k-dsegs">
          {/* biome-ignore lint/a11y/useSemanticElements: a group of links that choose what is drawn, not a form's set of fields */}
          <div className="k-seg k-dseg" role="group" aria-label="What the picture shows">
            {(Object.keys(SERIES) as Shown[]).map((s) => (
              <ShowLink key={s} show={s}>
                {SERIES[s].label}
              </ShowLink>
            ))}
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: a group of links that choose the time range, not a form's set of fields */}
          <div className="k-seg k-dseg" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <RangeLink key={r} range={r}>
                {RANGE_WORDS[r].label}
              </RangeLink>
            ))}
          </div>
        </div>
      </div>
      <p className="sr-only" data-time-summary="">
        {summary}
      </p>

      <div className="k-tline" style={{ "--lanes": laneCount } as CSSProperties}>
        {/* The pointer's label is an extra: every figure is in the table under the picture. */}
        <div className="k-tline-plot" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id="k-tline-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--ink)", stopOpacity: 0.16 }} />
                <stop offset="1" style={{ stopColor: "var(--ink)", stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            {weekends.map(([a, b]) => (
              <rect key={a} className="k-tline-wk" x={a} y="0" width={b - a} height="100" />
            ))}
            {scaleLines(max, series.whole).map((v) => (
              <line
                key={v}
                className="k-tline-grid"
                x1="0"
                x2="100"
                y1={100 - y(v) * 100}
                y2={100 - y(v) * 100}
              />
            ))}
            <line className="k-tline-base" x1="0" x2={todayX * 100} y1="100" y2="100" />
            <line className="k-tline-base k-tline-ahead" x1={todayX * 100} x2="100" y1="100" y2="100" />
            {max > 0 && (
              <g className="k-tline-draw" key={shown}>
                <path d={`${line}L${todayX * 100},100L0,100Z`} fill="url(#k-tline-fill)" />
                <path className="k-tline-line" d={line} />
              </g>
            )}
          </svg>
          {scaleLines(max, series.whole).map((v) => (
            <span key={v} className="k-tline-y" style={{ bottom: pct(y(v)) }} aria-hidden="true">
              {v.toLocaleString("en-GB")}
            </span>
          ))}
          {max === 0 && <p className="k-tline-none">{t(series.none(words.this))}</p>}

          {marks.map((m, i) => {
            const lane = lanes[i];
            const at = x(m.day);
            if (!onLine[i]) return null;
            return (
              <span key={m.item} aria-hidden="true">
                {lane !== null && lane !== undefined && (
                  <i
                    className="k-tline-stem"
                    style={{ left: pct(at), bottom: pct(y(valueOn(m.day))), "--l": lane } as CSSProperties}
                  />
                )}
                <i
                  className={`k-tline-dot ${m.over ? "" : "due"}`}
                  style={{ left: pct(at), bottom: pct(y(valueOn(m.day))), background: m.colour }}
                />
              </span>
            );
          })}

          <i className="k-tline-today" style={{ left: pct(todayX) }} aria-hidden="true" />
          <span className="k-tline-tlab" style={{ left: pct(todayX) }} aria-hidden="true">
            Today
          </span>
          <i
            className="k-tline-nowdot"
            style={{ left: pct(todayX), bottom: pct(y(todayValue)) }}
            aria-hidden="true"
          />

          {hovered && hover !== null && (
            <>
              <i
                className="k-tline-hdot"
                style={{ left: pct(hover / span), bottom: pct(y(series.value(hovered))) }}
                aria-hidden="true"
              />
              <span
                className="k-tline-tip"
                data-edge={hover / span < 0.12 ? "start" : hover / span > 0.88 ? "end" : undefined}
                style={{ left: pct(hover / span), bottom: pct(y(series.value(hovered))) }}
                aria-hidden="true"
              >
                {weekDay(hovered.day).replace(/^(\w{3})\w*/, "$1")} · {series.unit(series.value(hovered))}
              </span>
            </>
          )}

          {marks.map((m, i) => {
            const lane = lanes[i];
            if (lane === null || lane === undefined) return null;
            const at = x(m.day);
            const turned = at > CHIP_TURNS;
            return (
              <PickLink
                key={m.item}
                item={m.item}
                reveal
                className={`k-tline-chip ${turned ? "turned" : ""} ${m.over ? "over" : ""}`}
                style={
                  { [turned ? "right" : "left"]: pct(turned ? 1 - at : at), "--l": lane } as CSSProperties
                }
                title={`${m.name}: ${m.text}, ${m.more}`}
                data-pick={m.item}
              >
                <i
                  className={m.over ? undefined : "due"}
                  style={{ background: m.colour }}
                  aria-hidden="true"
                />
                {/* The name as far as it fits, for the eye; the whole of it is said, and shown in the panel. */}
                <b aria-hidden="true">{m.name}</b>
                <span className="sr-only">{m.name}: </span>
                <span>{m.text}</span>
              </PickLink>
            );
          })}
        </div>
        <div className="k-tline-days" aria-hidden="true">
          {labels.map((day, i) => (
            <span key={day} style={{ left: pct(x(day)) }} data-first={i === 0 ? "" : undefined}>
              {shortDay(day)}
            </span>
          ))}
        </div>
      </div>

      {marks.length > 0 && (
        <ul
          className="k-tline-list"
          aria-label="Deadlines"
          data-all-drawn={lanes.every((l) => l !== null) ? "" : undefined}
        >
          {marks.map((m, i) => (
            <li key={m.item} data-drawn={lanes[i] !== null ? "" : undefined}>
              <PickLink
                item={m.item}
                reveal
                className={`k-tline-row ${m.over ? "over" : ""}`}
                data-pick={m.item}
              >
                <i
                  className={m.over ? undefined : "due"}
                  style={{ background: m.colour }}
                  aria-hidden="true"
                />
                <b>{m.name}</b>
                <span>
                  {m.text}, {m.more}
                </span>
              </PickLink>
            </li>
          ))}
        </ul>
      )}

      <details className="k-tline-figs">
        <summary>The figures as a table</summary>
        {/* It scrolls by itself, so the keyboard must be able to reach it. */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard */}
        <section className="k-tline-tablewrap" aria-label="The figures for each day" tabIndex={0}>
          <table>
            <caption className="sr-only">Each day {words.this} up to today</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                {(Object.keys(SERIES) as Shown[]).map((s) => (
                  <th key={s} scope="col">
                    {t(SERIES[s].name)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {time.days.map((d) => (
                <tr key={d.day}>
                  <th scope="row">{weekDay(d.day)}</th>
                  <td>{d.active.toLocaleString("en-GB")}</td>
                  <td>{d.finished.toLocaleString("en-GB")}</td>
                  <td>{d.hours.toLocaleString("en-GB")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </details>
    </section>
  );
}
