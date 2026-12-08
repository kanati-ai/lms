/**
 * How much file storage a course uses against what the site's hosting plan includes (decision 0085,
 * docs/features/course-builder.md, "Course storage"). Shared by the server and the builder, so it reads nothing:
 * the byte totals come from the files the site has recorded, and the allowance from the File storage setting.
 */

export const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** From this share of the plan used, the builder warns that the storage is nearly full. */
export const NEARLY_FULL = 0.8;

const oneDecimal = (n: number) => n.toFixed(1).replace(/\.0$/, "");

/** A size in words: "640 KB", "4.2 MB", "240 MB", "3.1 GB". */
export function sizeWords(bytes: number): string {
  const b = Math.max(0, bytes);
  if (b < MB) return `${b === 0 ? 0 : Math.max(1, Math.round(b / 1024))} KB`;
  if (b < GB) return `${b < 10 * MB ? oneDecimal(b / MB) : Math.round(b / MB)} MB`;
  const gb = b / GB;
  return `${gb < 100 ? oneDecimal(gb) : Math.round(gb).toLocaleString("en-GB")} GB`;
}

export type StorageInput = {
  /** This course's stored files: its uploads, icons, pictures, packages and sources. */
  courseBytes: number;
  /** Every stored file on the site, this course's among them. */
  siteBytes: number;
  /** What the hosting plan includes, in GB, or null when no one has said. */
  includedGb: number | null;
};

/** One part of the bar, as a share of the plan from 0 to 100. */
export type StoragePart = { key: "other" | "course" | "left"; label: string; bytes: number; percent: number };

export type StorageView =
  | {
      /** No allowance is set: the course's size and the site's total, with no proportion. */
      kind: "unset";
      line: string;
    }
  | {
      kind: "plan";
      /** ok, nearly full (from NEARLY_FULL), or over what the plan includes. */
      tone: "ok" | "nearly" | "over";
      /** The share of the plan used, 0 to 100 and more when over. */
      usedPercent: number;
      parts: StoragePart[];
      line: string;
      /** The warning in words when nearly full or over, else empty. */
      warning: string;
      /** The meter's value in words, for screen readers. */
      valueText: string;
    };

const percentOf = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

/** The bar's parts and its words, worked out from the totals and the setting. */
export function storageView({ courseBytes, siteBytes, includedGb }: StorageInput): StorageView {
  const course = Math.max(0, courseBytes);
  const other = Math.max(0, siteBytes - course);
  const uses = course === 0 ? "This course has no files yet." : `This course uses ${sizeWords(course)}.`;
  if (includedGb === null || !(includedGb > 0))
    return {
      kind: "unset",
      line: `${uses} The site holds ${sizeWords(other + course)} of files in all.`,
    };
  const included = includedGb * GB;
  const left = included - other - course;
  const used = percentOf(other + course, included);
  const tone = left < 0 ? "over" : used >= NEARLY_FULL * 100 ? "nearly" : "ok";
  // The parts fill the bar in order and never pass its end: when over, the bar is full.
  const otherShare = Math.min(100, percentOf(other, included));
  const courseShare = Math.min(100 - otherShare, percentOf(course, included));
  const parts: StoragePart[] = [
    { key: "other", label: "Other files", bytes: other, percent: otherShare },
    { key: "course", label: "This course", bytes: course, percent: courseShare },
    {
      key: "left",
      label: "Left",
      bytes: Math.max(0, left),
      percent: Math.max(0, 100 - otherShare - courseShare),
    },
  ];
  const plan = `The site's plan includes ${sizeWords(included)}`;
  const otherWords =
    other === 0 ? "no other files are stored yet" : `${sizeWords(other)} is already used by other files`;
  const line =
    left >= 0
      ? `${uses} ${plan}, and ${otherWords}, so ${sizeWords(left)} is left.`
      : `${uses} ${plan}, and ${otherWords}, so the site's files come to ${sizeWords(-left)} more than the plan includes.`;
  const shown = Math.round(used);
  const warning =
    tone === "over"
      ? "Storage limit exceeded. Additional files may cost extra or be refused. Contact an administrator before adding more."
      : tone === "nearly"
        ? `Storage almost full (${shown}% used). Contact an administrator before adding large files.`
        : "";
  return {
    kind: "plan",
    tone,
    usedPercent: used,
    parts,
    line,
    warning,
    valueText: `${shown}% of the plan's file storage used: this course ${sizeWords(course)}, other files ${sizeWords(other)}, ${left >= 0 ? `${sizeWords(left)} left` : `${sizeWords(-left)} over`}.`,
  };
}
