import type { Actor } from "~/config/store.server";
import { auditEvents } from "~/db/schema";
import { scanProblem } from "~/server/file-scan";
import { checkBackground, checkIcon, checkSignature, type PictureCheck } from "~/server/images";
import type { AppServices } from "~/server/services";
import { quotaProblem } from "~/server/upload-quota";
import { checkLogo, MAX_LOGO_BYTES } from "~/server/uploads";

/**
 * The pictures an administrator adds in Site and branding (docs/features/branding.md): each is checked by its own
 * bytes, stored under a new random name (so a replaced picture is kept, and undo can bring it back), and recorded in
 * the audit log. Only its storage key goes into the settings.
 */

export type BrandingFile = {
  /** The setting that holds the file's storage key. */
  field: string;
  /** The file input's name in the form. */
  input: string;
  /** The tick box (or button value) that asks for the file to be taken off. */
  remove: string;
  folder: string;
  check: (bytes: Uint8Array) => PictureCheck | ReturnType<typeof checkLogo>;
};

export const BRANDING_FILES: readonly BrandingFile[] = [
  { field: "logoKey", input: "logo", remove: "removeLogo", folder: "logos", check: checkLogo },
  {
    field: "pictureKey",
    input: "picture",
    remove: "removePicture",
    folder: "backgrounds",
    check: checkBackground,
  },
  { field: "faviconKey", input: "favicon", remove: "removeFavicon", folder: "icons", check: checkIcon },
  {
    field: "signatureKey",
    input: "signature",
    remove: "removeSignature",
    folder: "signatures",
    check: checkSignature,
  },
];

/** The most a branding form can carry: every picture at its largest, and the words. */
export const MAX_BRANDING_REQUEST_BYTES =
  MAX_LOGO_BYTES + 5 * 1024 * 1024 + 200 * 1024 + 1024 * 1024 + 256 * 1024;

/**
 * Stores any pictures sent with a branding form whose fields are in `values`, and puts their keys there. Returns
 * the first problem for each field, by field.
 */
export async function storeBrandingFiles(
  services: AppServices,
  actor: Actor,
  form: FormData,
  values: Record<string, string>,
): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  for (const f of BRANDING_FILES) {
    if (!(f.field in values)) continue;
    const file = form.get(f.input);
    if (form.get(f.remove) === "yes") {
      values[f.field] = "";
      continue;
    }
    if (!(file instanceof File) || file.size === 0) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = f.check(bytes);
    if (!check.ok) {
      errors[f.field] = check.message;
      continue;
    }
    // Within the upload quota (ASVS 12.1.3) and scanned for viruses (ASVS 12.4.2), as every upload is.
    const over = await quotaProblem(services.db, actor.id, { bytes: bytes.length, files: 1 });
    if (over) {
      errors[f.field] = over;
      continue;
    }
    const infected = await scanProblem(services.fileScan, { bytes, name: file.name });
    if (infected) {
      errors[f.field] = infected;
      continue;
    }
    const storageKey = `${f.folder}/${crypto.randomUUID()}.${check.type.extension}`;
    await services.storage.put(storageKey, bytes, check.type.contentType);
    await services.db.insert(auditEvents).values({
      actorId: actor.id,
      actorKind: actor.kind,
      action: "file.upload",
      target: storageKey,
      details: { bytes: bytes.length, type: check.type.contentType },
    });
    values[f.field] = storageKey;
  }
  return errors;
}
