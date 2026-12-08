import { useEffect } from "react";

/**
 * Work in an item's pop-up that is not part of the course until it is saved on its own: a question being written,
 * which goes to its question bank only when Save is pressed. While there is some, moving to another item asks first
 * (docs/features/course-builder.md, "Questions"), so it is never thrown away without a word.
 */
let unsaved: string | null = null;

/** What is not saved yet, in words ("The question you are writing"), or null when nothing is. */
export const unsavedWork = () => unsaved;

/** Says, while `words` is set, that this work is not saved; clears it once saved, cancelled or gone. */
export function useUnsavedWork(words: string | null) {
  useEffect(() => {
    unsaved = words;
    return () => {
      if (unsaved === words) unsaved = null;
    };
  }, [words]);
}
