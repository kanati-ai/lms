import * as z from "zod";

/**
 * Help hints (docs/features/context-help.md, decision 49): the small help icons beside the tricky parts of a page.
 * Each hint is one entry in the registry, docs/hints/<area>.yaml, tied to the screens it shows on and the part of
 * the screen it sits beside. The registry is read when the site is built (scripts/hints-plugin.ts), never while it
 * runs, and checked by `npm run docs:check` (scripts/docs/hints-check.ts).
 *
 * This file holds the format only, with no imports of the product's own, so the build, the check and the screens
 * share it.
 */

/** A hint's id: its area, a dot, and what it is about, such as `people.add-email`. */
export const HINT_ID = /^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)+$/;

/** A guide's reference (app/guides), as the documentation map writes it. */
const GUIDE_REF = /^(LRN|LED|AUT|REV|REP|ADM)-[A-Z]{3}-(QA|HT|EX|RF)-\d{2}$/;

/** How many sentences a piece of text has: each ends with a full stop, question mark or exclamation mark. */
export const sentenceCount = (text: string) => (text.trim().match(/[.?!](?=\s|$)/g) ?? []).length;

export const hintSchema = z
  .object({
    id: z.string().regex(HINT_ID, "An id such as people.add-email: the area, a dot, then what it is about."),
    /** The screens it shows on, by their address in app/routes.ts, such as /admin/groups/:groupId. */
    screens: z
      .array(z.string().regex(/^\/[\w:/-]*$/, "A screen's address such as /admin/people."))
      .min(1, "Name the screen the hint shows on."),
    /** The part of the screen it sits beside, as the screen names it: the icon is "Help: <part>". */
    part: z.string().trim().min(2).max(60),
    /** Two or three sentences in plain words, in the standard words (the site puts them in its own, Labels). */
    text: z
      .string()
      .trim()
      .min(40)
      .max(420, "Keep a hint under 420 characters: two or three sentences.")
      .refine((t) => /[.?!]$/.test(t), "End the hint with a full stop.")
      .refine((t) => {
        const n = sentenceCount(t);
        return n >= 1 && n <= 3;
      }, "A hint is one to three sentences."),
    /** The guide "Read the guide" opens in the Help panel, when there is one for this part. */
    guide: z.string().regex(GUIDE_REF, "A guide reference such as ADM-PEO-HT-01.").optional(),
  })
  .strict();

export const hintFileSchema = z
  .object({
    /** In the Integrations package (decision 42): its hints are built only into the package's own pages. */
    integrations: z.boolean().default(false),
    hints: z.array(hintSchema).min(1),
  })
  .strict();

export type HintEntry = z.output<typeof hintSchema>;
/** One hint as the screens have it: the entry, and whether it belongs to the Integrations package. */
export type Hint = HintEntry & { integrations: boolean };
