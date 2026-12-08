import { toCsv } from "~/server/people-admin.server";
import type { personRecord } from "~/server/person.server";

/** A learner's own record as a spreadsheet (docs/features/learner-completion.md, section 3), one section per kind. */
export function recordCsv(record: NonNullable<Awaited<ReturnType<typeof personRecord>>>): string {
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
  return toCsv([
    [`Learning record: ${record.person.name}`, record.person.email, `Made ${day(record.generatedAt)}`],
    [`CPD hours completed this year: ${record.cpdHoursThisYear}`],
    [],
    ["Course", "Status", "Progress (%)", "Due", "Completed", "CPD hours"],
    ...record.courses.map((c) => [
      c.course,
      c.status,
      String(c.progress),
      day(c.due),
      day(c.completed),
      c.cpdHours === null ? "" : String(c.cpdHours),
    ]),
    [],
    ["Course", "Exam", "Attempt", "Handed in", "Score (%)", "Result"],
    ...record.exams.map((e) => [
      e.course,
      e.exam,
      String(e.attempt),
      day(e.handedIn),
      e.score === null ? "" : String(e.score),
      e.passed ? "Passed" : "Not passed",
    ]),
    [],
    ["Topic", "Score (%)"],
    ...record.topics.map((t) => [t.topic, t.score === null ? "" : String(t.score)]),
    [],
    ["Certificate for", "Number", "Issued"],
    ...record.certificates.map((c) => [c.course, c.number, day(c.issued)]),
  ]);
}
