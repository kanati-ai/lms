/**
 * A learner's streak (the agreed learner design, Home and Lesson done): how many days in a row, up to today, they
 * have finished something in a course. Days are UK days. A streak still counts on a day nothing is done yet, if
 * yesterday had something; it is broken once a whole day passes with nothing.
 */
export function streakDays(days: readonly string[], today: string): number {
  const set = new Set(days);
  const back = (day: string, n: number) => {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  let start = set.has(today) ? today : set.has(back(today, 1)) ? back(today, 1) : null;
  if (!start) return 0;
  let n = 0;
  while (set.has(start)) {
    n++;
    start = back(start, 1);
  }
  return n;
}

/** The greeting for the time of day, in the UK: morning to noon, afternoon to six, then evening. */
export function greeting(now: Date): string {
  const hour = Number(
    now.toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Europe/London" }),
  );
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}
