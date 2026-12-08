import { useState } from "react";
import { type UploadedPackage, uploadPackage } from "~/components/scorm-upload";
import { type Item, newId, newItem } from "~/config/course-model";
import { useBuilder } from "./context";
import { BIcon } from "./icons";

/** Uploads from the course builder: files for a page, a video or a document, and course packages. */

export type ScormItem = Extract<Item, { kind: "scorm" }>;
export type UploadKind = "image" | "video" | "captions" | "document" | "audio";

export const fileKind = (file: File): "video" | "document" | "image" | "scorm" | "audio" | null => {
  const name = file.name.toLowerCase();
  if (file.type.startsWith("audio/") || /\.(mp3|m4a)$/.test(name)) return "audio";
  if (file.type.startsWith("video/") || /\.(mp4|webm)$/.test(name)) return "video";
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "document";
  if (file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/.test(name)) return "image";
  if (name.endsWith(".zip")) return "scorm";
  return null;
};

/**
 * Uploads one file for a course; `use` marks a picture as the course's own ("cover"), its logo ("logo") or its
 * background ("background"), each checked against its own rule.
 */
export async function upload(
  courseId: string,
  kind: UploadKind,
  file: File,
  use?: "cover" | "logo" | "background",
) {
  const body = new FormData();
  body.set("kind", kind);
  body.set("file", file);
  if (use) body.set("use", use);
  try {
    const res = await fetch(`/admin/courses/${courseId}/upload`, { method: "POST", body });
    return (await res.json()) as { ok: true; key: string; name: string } | { ok: false; message: string };
  } catch {
    return { ok: false as const, message: "The upload did not reach the server. Try again." };
  }
}

/**
 * Uploads the course's own icon (decision 0078): a PNG comes back as the file it was stored as, an SVG as the
 * shapes the server took from it.
 */
export async function uploadIcon(
  courseId: string,
  file: File,
): Promise<{ ok: true; key?: string; art?: string } | { ok: false; message: string }> {
  const body = new FormData();
  body.set("kind", "icon");
  body.set("file", file);
  try {
    const res = await fetch(`/admin/courses/${courseId}/upload`, { method: "POST", body });
    return (await res.json()) as { ok: true; key?: string; art?: string } | { ok: false; message: string };
  } catch {
    return { ok: false, message: "The upload did not reach the server. Try again." };
  }
}

/** Puts an uploaded package on an item. Replacing it can keep learners' progress or start them again. */
export function withPackage(item: ScormItem, pkg: UploadedPackage, startAgain: boolean): ScormItem {
  return {
    ...item,
    packageId: pkg.id,
    packageName: pkg.fileName,
    packageTitle: pkg.title,
    packageVersion: pkg.version,
    packageRev: startAgain ? item.packageRev + 1 : item.packageRev,
  };
}

/**
 * Makes an item from a file dropped on the outline: a video, a PDF, a picture (as a page holding it) or a
 * course package. Says what it is doing as it goes, and why when it cannot.
 */
export async function itemFromFile(
  courseId: string,
  file: File,
  progress: (text: string) => void,
): Promise<{ ok: true; item: Item; said: string } | { ok: false; message: string }> {
  const kind = fileKind(file);
  if (!kind) return { ok: false, message: `${file.name} is not a file a course can use.` };
  const title = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  if (kind === "scorm") {
    const r = await uploadPackage(courseId, file, progress);
    if (!r.ok) return { ok: false, message: r.message };
    const item = withPackage(newItem("scorm", r.pkg.title || title) as ScormItem, r.pkg, false);
    return { ok: true, item, said: `Added the course package ${r.pkg.title}.` };
  }
  progress(`Uploading ${file.name}…`);
  const r = await upload(courseId, kind, file);
  if (!r.ok) return { ok: false, message: r.message };
  const item: Item =
    kind === "audio"
      ? { ...(newItem("audio", title) as Extract<Item, { kind: "audio" }>), fileKey: r.key, fileName: r.name }
      : kind === "video"
        ? {
            ...(newItem("video", title) as Extract<Item, { kind: "video" }>),
            fileKey: r.key,
            fileName: r.name,
          }
        : kind === "document"
          ? {
              ...(newItem("document", title) as Extract<Item, { kind: "document" }>),
              fileKey: r.key,
              fileName: r.name,
            }
          : {
              ...(newItem("page", title) as Extract<Item, { kind: "page" }>),
              blocks: [{ id: newId(), type: "image", imageKey: r.key, alt: "", caption: "" }],
            };
  return { ok: true, item, said: `Added ${file.name}.` };
}

const ACCEPT: Record<UploadKind, string> = {
  image: "image/png,image/jpeg,image/webp",
  video: "video/mp4,video/webm",
  captions: ".vtt,text/vtt",
  document: "application/pdf",
  audio: "audio/mpeg,audio/mp4,.mp3,.m4a",
};

const ICON = {
  image: "picture",
  video: "video",
  captions: "document",
  document: "document",
  audio: "audio",
} as const;

/** What a video's captions file is and where one comes from; it is asked for until there is one. */
export const captionsHelp = (has: boolean) =>
  `Upload a .vtt file. Most video editors can export one.${has ? "" : " Required before review."}`;
export const CAPTIONS_IN_USE = "A captions file is in use";

export function UploadField({
  id,
  text,
  kind,
  courseId,
  editable,
  current,
  help,
  onUploaded,
  what,
  use,
}: {
  id: string;
  text: string;
  kind: UploadKind;
  /** What a picture is for ("cover", "logo" or "background"): the server checks each against its own rule. */
  use?: "cover" | "logo" | "background";
  /** What the file is for, where a block takes two files of one kind (a video and its described version). */
  what?: string;
  courseId: string;
  editable: boolean;
  current: string;
  help?: string;
  onUploaded: (key: string, name: string) => void;
}) {
  const { addMedia } = useBuilder();
  // One line says which file is in use, or that one is on its way; a failed upload says why under it.
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(null);
  return (
    <div className="b-f">
      <label htmlFor={id} className="b-l">
        {text}
      </label>
      {help && <p className="b-hint">{help}</p>}
      <div className="b-file" data-upload={what ?? kind}>
        <span className="b-fnow" data-file-now="">
          {busy ? (
            `Uploading ${busy}…`
          ) : current ? (
            <>
              <BIcon name={ICON[kind]} size={16} />
              <span>{current}</span>
            </>
          ) : (
            "No file yet"
          )}
        </span>
        {/* The browser's own control is kept for the keyboard and screen readers, drawn as the button beside it. */}
        <input
          id={id}
          type="file"
          className="b-fin"
          disabled={!editable || busy !== ""}
          accept={ACCEPT[kind]}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(file.name);
            setSaid(null);
            const r = await upload(courseId, kind, file, use);
            setBusy("");
            if (r.ok) {
              onUploaded(r.key, r.name);
              // The library lists it at once, on every stage, as it lists a file added to it directly.
              addMedia({
                key: r.key,
                kind,
                name: r.name,
                size: file.size,
                uploadedAt: new Date().toISOString(),
              });
              setSaid({ text: `Uploaded ${r.name}.`, failed: false });
            } else setSaid({ text: r.message, failed: true });
            e.target.value = "";
          }}
        />
        <label htmlFor={id} className="k-btn k-btn-alt k-btn-sm b-fbtn">
          {current ? "Replace" : "Choose a file"}
        </label>
      </div>
      <p role="status" className={said?.failed ? "b-hint b-fbad" : "sr-only"}>
        {said?.text ?? ""}
      </p>
    </div>
  );
}
