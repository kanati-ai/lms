import { useRef, useState } from "react";
import { Link } from "react-router";
import { fileUrl } from "~/components/course-player";
import { DocumentLine, useVideoMinutes } from "~/components/course-view/blocks";
import {
  type Block,
  type Course,
  MEDIA_WIDTHS,
  type MediaBlock,
  type MediaWidth,
  mediaKey,
  newId,
  widthOf,
} from "~/config/course-model";
import type { CourseMedia } from "~/server/courses.server";
import { useBuilder } from "./context";
import { Field } from "./frame";
import { BIcon, type BIconName } from "./icons";
import { CourseStorage } from "./storage";
import { CAPTIONS_IN_USE, captionsHelp, fileKind, UploadField, upload } from "./uploads";

/**
 * The media library and the media inside a page (docs/features/course-builder.md, "The media library" and "Media
 * inside a page"). The library lists every picture, video and document uploaded for the course, says where each
 * is used, adds any of them to the page that is open, and takes new files through the same upload checks as
 * everything else (random names, the content checked, size limits).
 */

export const WIDTH_WORDS: Record<MediaWidth, string> = { column: "Column", wide: "Wide", full: "Full" };
const KIND_WORDS: Record<CourseMedia["kind"], string> = {
  image: "Picture",
  video: "Video",
  document: "Document",
  audio: "Recording",
  captions: "Captions",
  icon: "Icon",
  package: "Course package",
};
const KIND_ICON: Record<CourseMedia["kind"], BIconName> = {
  image: "picture",
  video: "video",
  document: "document",
  audio: "audio",
  captions: "text",
  icon: "picture",
  package: "scorm",
};
/** The files that can be added to a page from the library: a picture, a video or a document. */
export type PageMedia = CourseMedia & { kind: "image" | "video" | "document" };
const onAPage = (m: CourseMedia): m is PageMedia =>
  m.kind === "image" || m.kind === "video" || m.kind === "document";

/**
 * Where each file of the library is used in the draft: "on this page", "Module 2", "the course picture", or nowhere
 * yet. A captions file is used where its video is, and a package where its item is.
 */
export function usesOf(doc: Course, openId: string | null): Map<string, string> {
  const where = new Map<string, Set<string>>();
  const add = (key: string, place: string) => {
    if (!key) return;
    const set = where.get(key) ?? new Set<string>();
    set.add(place);
    where.set(key, set);
  };
  doc.modules.forEach((m, mi) => {
    for (const it of m.items) {
      const place = it.id === openId ? "on this page" : `Module ${mi + 1}`;
      if (it.kind === "page")
        for (const b of it.blocks) {
          if (b.type === "image" || b.type === "video" || b.type === "document") add(mediaKey(b), place);
          if (b.type === "video") {
            add(b.describedKey ?? "", place);
            add(b.captionsKey, place);
          }
        }
      // Every item that holds a file of the library: slides are a PDF, a video may have a described version.
      if (it.kind === "video" || it.kind === "document" || it.kind === "slides" || it.kind === "audio")
        add(it.fileKey, place);
      if (it.kind === "video") {
        add(it.describedKey ?? "", place);
        add(it.captionsKey, place);
      }
      if (it.kind === "scorm") add(it.packageId, place);
    }
  });
  if (doc.details.imageKey) add(doc.details.imageKey, "the course picture");
  if (doc.details.icon?.imageKey) add(doc.details.icon.imageKey, "the course icon");
  if (doc.theme?.logo?.imageKey) add(doc.theme.logo.imageKey, "the course logo");
  if (doc.theme?.background?.imageKey) add(doc.theme.background.imageKey, "the course background");
  const out = new Map<string, string>();
  for (const [key, places] of where) {
    const list = [...places].sort((a, b) =>
      a === "on this page" ? -1 : b === "on this page" ? 1 : a.localeCompare(b),
    );
    out.set(key, list.join(", ").replace(/, (Module \d+)$/, " and $1"));
  }
  return out;
}

/** A new block on a page for a file from the library. */
export function blockForMedia(m: PageMedia): Block {
  const id = newId();
  if (m.kind === "image") return { id, type: "image", imageKey: m.key, alt: "", caption: "" };
  if (m.kind === "video")
    return {
      id,
      type: "video",
      fileKey: m.key,
      fileName: m.name,
      captionsKey: "",
      transcript: "",
      caption: "",
    };
  return { id, type: "document", fileKey: m.key, fileName: m.name, caption: "" };
}

/**
 * The library, in the left pane of Content: the course's sources (background, never seen by learners) and its media,
 * each of which can be added to the page that is open.
 */
export function Library({
  onAdd,
  pageOpen,
  openId,
}: {
  onAdd: (m: PageMedia) => void;
  pageOpen: boolean;
  /** The item open in Content, however it was reached (the address names one only after a choice or a Fix). */
  openId: string | null;
}) {
  const b = useBuilder();
  const { data, media, editable, courseId } = b;
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState("");
  const uses = usesOf(b.doc, openId);
  const take = async (files: FileList | null) => {
    for (const file of [...(files ?? [])]) {
      const kind = fileKind(file);
      if (kind !== "image" && kind !== "video" && kind !== "document") {
        setSaid(`${file.name} is not a picture, a video or a PDF.`);
        continue;
      }
      setSaid(`Uploading ${file.name}…`);
      const r = await upload(courseId, kind, file);
      if (!r.ok) {
        setSaid(r.message);
        continue;
      }
      b.addMedia({ key: r.key, kind, name: r.name, size: file.size, uploadedAt: new Date().toISOString() });
      setSaid(`${r.name} is in the library.`);
    }
    if (input.current) input.current.value = "";
  };
  return (
    <div className="b-lib" data-library="">
      <div className="b-rh">
        Library
        {editable && (
          <>
            <input
              ref={input}
              type="file"
              id="library-file"
              className="sr-only"
              multiple
              accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,application/pdf"
              tabIndex={-1}
              aria-hidden="true"
              aria-label="Files to add to the library"
              onChange={(e) => void take(e.target.files)}
            />
            <button
              type="button"
              className="b-ib"
              id="library-add"
              aria-label="Add files to the library"
              title="Add files to the library"
              onClick={() => input.current?.click()}
            >
              <BIcon name="plus" size={16} />
            </button>
          </>
        )}
      </div>
      {said && (
        <p className="b-lnote" role="status">
          {said}
        </p>
      )}
      <h3 className="b-lcap">
        Sources<span>{data.sources.length}</span>
      </h3>
      <p className="b-lnote">Reference material for you and Claude. Not shown to learners.</p>
      {data.sources.map((s) => (
        <Link key={s.id} className="b-librow" to={`/admin/courses/${courseId}/sources`}>
          <BIcon name="document" size={16} />
          <span className="b-t">
            {s.title || s.fileName}
            <small>
              Version {s.version}
              {s.fileName && s.title ? ` · ${s.fileName}` : ""}
            </small>
          </span>
        </Link>
      ))}
      {data.sources.length === 0 && (
        <p className="b-lnote">No sources yet. Add sources on the Sources page.</p>
      )}
      <h3 className="b-lcap">
        Media in this course<span>{media.length}</span>
      </h3>
      <p className="b-lnote">
        {pageOpen ? "Add files to the open lesson." : "Open a page to add files from the library."}
      </p>
      <ul className="b-llist">
        {media.map((m) => (
          <li key={m.key} className="b-librow" data-media={m.key}>
            <BIcon name={KIND_ICON[m.kind]} size={16} />
            <span className="b-t">
              {m.name}
              <small>
                {KIND_WORDS[m.kind]} · {uses.get(m.key) ?? "not used yet"}
              </small>
            </span>
            {editable && pageOpen && onAPage(m) && (
              <button
                type="button"
                className="b-ib"
                aria-label={`Add ${m.name} to the page`}
                title="Add to the page"
                onClick={() => onAdd(m)}
              >
                <BIcon name="plus" size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {media.length === 0 && (
        <p className="b-lnote">
          No files yet. Uploaded pictures, videos, PDFs, recordings and packages appear here.
        </p>
      )}
      <CourseStorage />
    </div>
  );
}

/** The width a picture, a video or a document is drawn at: in the bar under the page, for the selected block. */
export function WidthChoice({ block, onWidth }: { block: MediaBlock; onWidth: (w: MediaWidth) => void }) {
  const now = widthOf(block);
  return (
    // biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here.
    <div className="b-wseg b-mw" role="group" aria-label="Width of the selected media">
      {MEDIA_WIDTHS.map((w) => (
        <button key={w} type="button" aria-pressed={now === w} onClick={() => onWidth(w)}>
          {WIDTH_WORDS[w]}
        </button>
      ))}
    </div>
  );
}

type Patch = (change: Partial<Block>, key?: string) => void;

/** A video inside a page, as the learner will see it, with its file, caption, captions and transcript under it. */
export function VideoBlockEdit({
  block,
  selected,
  patch,
}: {
  block: Extract<Block, { type: "video" }>;
  selected: boolean;
  patch: Patch;
}) {
  const b = useBuilder();
  const { courseId, editable } = b;
  const width = widthOf(block);
  // Its length on the line, as learners see it, once the file has said how long it is.
  const player = useRef<HTMLVideoElement>(null);
  const minutes = useVideoMinutes(player, block.fileKey);
  return (
    <div className="b-imgblk">
      {block.fileKey ? (
        <figure className={`cv-media${width === "column" ? "" : ` ${width}`}`}>
          <div className="cv-plate v">
            {/* biome-ignore lint/a11y/useMediaCaption: captions are attached once uploaded; this is the author's own view. */}
            <video ref={player} controls preload="metadata" src={fileUrl(block.fileKey)}>
              {block.captionsKey && (
                <track
                  kind="captions"
                  src={fileUrl(block.captionsKey)}
                  srcLang="en"
                  label="English"
                  default
                />
              )}
            </video>
          </div>
          <figcaption className="cv-mline">
            <span className="cv-kind">{minutes ? `Video · ${minutes} min` : "Video"}</span>
            {block.caption && <span className="cv-capt">{block.caption}</span>}
          </figcaption>
        </figure>
      ) : (
        <p className="b-noimg">No video selected</p>
      )}
      {(selected || !block.fileKey) && (
        <div className="b-imgf">
          <UploadField
            id={`vid-${block.id}`}
            text="Video (MP4 or WebM, up to 50 MB)"
            kind="video"
            courseId={courseId}
            editable={editable}
            current={block.fileName}
            onUploaded={(k, n) => patch({ fileKey: k, fileName: n })}
          />
          <Field id={`vcap-${block.id}`} label="Title shown under the video (optional)">
            <input
              id={`vcap-${block.id}`}
              className="k-field"
              value={block.caption}
              disabled={!editable}
              maxLength={300}
              onChange={(e) => patch({ caption: e.target.value }, `vcap-${block.id}`)}
            />
          </Field>
          <UploadField
            id={`vtt-${block.id}`}
            text="Captions file"
            kind="captions"
            courseId={courseId}
            editable={editable}
            current={block.captionsKey ? (b.fileName(block.captionsKey) ?? CAPTIONS_IN_USE) : ""}
            help={captionsHelp(Boolean(block.captionsKey))}
            onUploaded={(k, n) => {
              b.nameFile(k, n);
              patch({ captionsKey: k });
            }}
          />
          <UploadField
            id={`vad-${block.id}`}
            text="Version with audio description (optional)"
            kind="video"
            what="described"
            courseId={courseId}
            editable={editable}
            current={
              block.describedKey ? (b.fileName(block.describedKey) ?? "Audio-described version uploaded") : ""
            }
            help="A version of the video with narration describing what is shown. Learners can switch to this version below the player. Required when the video shows important information that is not spoken."
            onUploaded={(k, n) => {
              b.nameFile(k, n);
              patch({ describedKey: k });
            }}
          />
          <Field
            id={`vtr-${block.id}`}
            label="Transcript"
            hint="A text version of the video, for people who cannot watch or hear it."
          >
            <textarea
              id={`vtr-${block.id}`}
              className="k-field b-ta"
              value={block.transcript}
              disabled={!editable}
              onChange={(e) => patch({ transcript: e.target.value }, `vtr-${block.id}`)}
            />
          </Field>
        </div>
      )}
    </div>
  );
}

/** A document inside a page: the line learners see, with Open and Download, and its file and caption under it. */
export function DocumentBlockEdit({
  block,
  selected,
  patch,
}: {
  block: Extract<Block, { type: "document" }>;
  selected: boolean;
  patch: Patch;
}) {
  const { courseId, editable } = useBuilder();
  return (
    <div className="b-imgblk">
      {block.fileKey ? <DocumentLine block={block} /> : <p className="b-noimg">No document selected</p>}
      {(selected || !block.fileKey) && (
        <div className="b-imgf">
          <UploadField
            id={`doc-${block.id}`}
            text="Document (PDF, up to 20 MB)"
            kind="document"
            courseId={courseId}
            editable={editable}
            current={block.fileName}
            onUploaded={(k, n) => patch({ fileKey: k, fileName: n })}
          />
          <Field id={`dcap-${block.id}`} label="Display name" hint="Defaults to the file name.">
            <input
              id={`dcap-${block.id}`}
              className="k-field"
              value={block.caption}
              disabled={!editable}
              maxLength={300}
              onChange={(e) => patch({ caption: e.target.value }, `dcap-${block.id}`)}
            />
          </Field>
        </div>
      )}
    </div>
  );
}
