/** What an uploaded image really is, judged by its first bytes, never by its name. */
export type ImageType = {
  contentType: "image/png" | "image/jpeg" | "image/webp";
  extension: "png" | "jpg" | "webp";
};

export const MAX_LOGO_BYTES = 1024 * 1024;

export function detectImageType(bytes: Uint8Array): ImageType | null {
  const starts = (sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { contentType: "image/png", extension: "png" };
  if (starts([0xff, 0xd8, 0xff])) return { contentType: "image/jpeg", extension: "jpg" };
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) {
    return { contentType: "image/webp", extension: "webp" };
  }
  return null;
}

export type LogoCheck = { ok: true; type: ImageType } | { ok: false; message: string };

/** Checks a logo upload: present, at most 1 MB, and really a PNG, JPEG or WebP image. */
export function checkLogo(bytes: Uint8Array): LogoCheck {
  if (bytes.length === 0) return { ok: false, message: "Choose an image file to upload." };
  if (bytes.length > MAX_LOGO_BYTES) return { ok: false, message: "The logo must be 1 MB or smaller." };
  const type = detectImageType(bytes);
  if (!type)
    return { ok: false, message: "The logo must be a PNG, JPEG or WebP image. SVG files are not accepted." };
  return { ok: true, type };
}
