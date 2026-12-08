import { useEffect, useState } from "react";

/**
 * Where a picture sits inside the block that holds it, so a layer can lie exactly over it: the reviewer's marked
 * areas (app/components/review/marks.tsx) and the area a comment is on, shown to the designer
 * (app/components/builder/gone-comment.tsx). Measured again whenever the block or the picture changes size.
 */
export type PictureBox = { left: number; top: number; width: number; height: number };

export function usePictureBox(holder: () => HTMLElement | null | undefined, key = ""): PictureBox | null {
  const [box, setBox] = useState<PictureBox | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the holder is found afresh each time the key changes.
  useEffect(() => {
    const el = holder();
    const img = el?.querySelector("img");
    if (!el || !img) return setBox(null);
    const measure = () => {
      const a = el.getBoundingClientRect();
      const b = img.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return setBox(null);
      setBox({ left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height });
    };
    measure();
    img.addEventListener("load", measure);
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    watch.observe(img);
    return () => {
      img.removeEventListener("load", measure);
      watch.disconnect();
    };
  }, [key]);
  return box;
}
