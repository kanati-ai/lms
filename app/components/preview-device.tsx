import { PREVIEW_SIZES } from "~/config/course-preview";

/**
 * A course preview at a phone's or a tablet's width (docs/features/course-builder.md, "Preview"): the page itself,
 * in a frame of that width, so it lays out exactly as it would on that device. A page only narrowed on a wide
 * screen keeps its wide-screen layout and squeezes. The framed page carries "frame=preview" (selfFramed in
 * app/server/security.ts), which lets the site frame it and leaves out its own preview note.
 */
export function PreviewDevice({ src, size }: { src: string; size: keyof typeof PREVIEW_SIZES }) {
  return (
    <div className="flex justify-center" data-preview-device={size}>
      <iframe
        title={size === "phone" ? "The course on a phone" : "The course on a tablet"}
        src={src}
        className="block max-w-full rounded-[22px] border border-(--sep) bg-(--bg) shadow-lg"
        style={{ width: PREVIEW_SIZES[size], height: "max(560px, calc(100dvh - 200px))" }}
      />
    </div>
  );
}
