/** The widths "Try it as a learner" shows a course at (docs/features/course-builder.md, "Preview"). */
export const PREVIEW_SIZES = { phone: 390, tablet: 820 } as const;
export type PreviewSize = keyof typeof PREVIEW_SIZES | "desktop";
export const previewSize = (raw: string | null): PreviewSize =>
  raw === "phone" || raw === "tablet" ? raw : "desktop";
