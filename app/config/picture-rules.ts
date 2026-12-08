/**
 * The size rules for every picture uploaded to the site (docs/features/branding.md, docs/features/course-builder.md):
 * how big a file may be and how many pixels it must have. The server checks each upload against them
 * (app/server/images.ts) and the screens that take a picture say them in the same words, read from here.
 */

export const PICTURE_RULES = {
  /** The sign-in page's background picture. */
  background: { maxBytes: 5 * 1024 * 1024, minWidth: 1200 },
  /** The browser tab icon. */
  icon: { maxBytes: 200 * 1024, min: 32, max: 1024 },
  /** A picture of a signature for certificates. */
  signature: { maxBytes: 1024 * 1024, minWidth: 200 },
  /** A picture uploaded as a course's icon (decision 0078). */
  courseIcon: { maxBytes: 1024 * 1024, min: 256, max: 2048 },
  /** A course's logo (decision 0089): on the course's pages and its certificate. */
  courseLogo: { maxBytes: 1024 * 1024, minHeight: 64, max: 4000 },
  /** A course's own picture, shown to reviewers and on the course's cards: wide, at 16:9 or near it. */
  coursePicture: { maxBytes: 5 * 1024 * 1024, minWidth: 1600, minHeight: 900 },
} as const;

const px = (n: number) => n.toLocaleString("en-GB");

/** The course picture's rule in words, for the box that takes it. */
export const COURSE_PICTURE_WORDS = `JPEG, PNG or WebP, at least ${px(PICTURE_RULES.coursePicture.minWidth)} × ${px(PICTURE_RULES.coursePicture.minHeight)} pixels (16:9), up to ${PICTURE_RULES.coursePicture.maxBytes / (1024 * 1024)} MB.`;

/** The course logo's rule in words, for the box that takes it. */
export const COURSE_LOGO_WORDS = `PNG or JPEG, at least ${PICTURE_RULES.courseLogo.minHeight} pixels tall, up to ${PICTURE_RULES.courseLogo.maxBytes / (1024 * 1024)} MB. A PNG with a see-through background looks best.`;

/** A course background picture's rule in words (it keeps to the rule for the sign-in background). */
export const BACKGROUND_PICTURE_WORDS = `JPEG, PNG or WebP, wider than it is tall, at least ${px(PICTURE_RULES.background.minWidth)} pixels across, up to ${PICTURE_RULES.background.maxBytes / (1024 * 1024)} MB.`;
