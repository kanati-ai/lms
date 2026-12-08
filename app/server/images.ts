import { PICTURE_RULES } from "~/config/picture-rules";
import { detectImageType, type ImageType } from "./uploads";

/**
 * Checks for the pictures an administrator adds in Site and branding (docs/features/branding.md): the sign-in
 * background, the browser tab icon and a certificate signature. Each is judged by its bytes, never its name, and
 * its size in pixels is read from the file's own header.
 */

export type Size = { width: number; height: number };

const u16be = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32be = (b: Uint8Array, i: number) => u16be(b, i) * 65536 + u16be(b, i + 2);
const u24le = (b: Uint8Array, i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8) | ((b[i + 2] ?? 0) << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** Start-of-frame markers, which carry a JPEG's size (not the huffman, arithmetic or other tables in between). */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** A PNG, JPEG or WebP image's width and height in pixels, or null when the header cannot be read. */
export function imageSize(bytes: Uint8Array, type: ImageType): Size | null {
  if (type.extension === "png") {
    if (bytes.length < 24 || ascii(bytes, 12, 4) !== "IHDR") return null;
    return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }
  if (type.extension === "jpg") {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1] as number;
      // Padding, and markers with no length.
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        i += 2;
        continue;
      }
      if (SOF.has(marker)) return { width: u16be(bytes, i + 7), height: u16be(bytes, i + 5) };
      i += 2 + u16be(bytes, i + 2);
    }
    return null;
  }
  // WebP: a RIFF file whose first chunk says which of the three kinds it is.
  if (bytes.length < 30) return null;
  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8 ") return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
  if (chunk === "VP8L") {
    const [b0, b1, b2, b3] = [21, 22, 23, 24].map((n) => bytes[n] ?? 0) as [number, number, number, number];
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
    };
  }
  if (chunk === "VP8X") return { width: 1 + u24le(bytes, 24), height: 1 + u24le(bytes, 27) };
  return null;
}
function u16le(b: Uint8Array, i: number) {
  return (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
}

export type PictureCheck = { ok: true; type: ImageType; size: Size } | { ok: false; message: string };

export { PICTURE_RULES };

const mb = (bytes: number) => `${bytes / (1024 * 1024)} MB`;

/**
 * A course's own picture: a PNG, JPEG or WebP picture at least 1,600 by 900 pixels, up to 5 MB, as the box that takes
 * it says (`COURSE_PICTURE_WORDS`). A smaller one is refused with its own size, so the designer knows what to change.
 */
export function checkCoursePicture(bytes: Uint8Array): PictureCheck {
  const rules = PICTURE_RULES.coursePicture;
  if (bytes.length === 0) return { ok: false, message: "Choose a picture to upload." };
  if (bytes.length > rules.maxBytes)
    return { ok: false, message: `The picture must be ${mb(rules.maxBytes)} or smaller.` };
  const type = detectImageType(bytes);
  if (!type) return { ok: false, message: "The picture must be a PNG, JPEG or WebP image." };
  const size = imageSize(bytes, type);
  if (!size) return { ok: false, message: "That picture could not be read. Save it again as a JPEG or PNG." };
  if (size.width < rules.minWidth || size.height < rules.minHeight)
    return {
      ok: false,
      message: `The picture is ${size.width.toLocaleString("en-GB")} × ${size.height.toLocaleString("en-GB")} pixels. Use one at least ${rules.minWidth.toLocaleString("en-GB")} × ${rules.minHeight.toLocaleString("en-GB")} pixels: save it larger from the program it was made in, or choose a bigger photo.`,
    };
  return { ok: true, type, size };
}

/** The sign-in background: a PNG, JPEG or WebP picture, landscape, at least 1,200 pixels across, up to 5 MB. */
export function checkBackground(bytes: Uint8Array): PictureCheck {
  const rules = PICTURE_RULES.background;
  if (bytes.length === 0) return { ok: false, message: "Choose a picture to upload." };
  if (bytes.length > rules.maxBytes)
    return { ok: false, message: `The picture must be ${mb(rules.maxBytes)} or smaller.` };
  const type = detectImageType(bytes);
  if (!type) return { ok: false, message: "The picture must be a PNG, JPEG or WebP image." };
  const size = imageSize(bytes, type);
  if (!size) return { ok: false, message: "That picture could not be read. Save it again as a JPEG or PNG." };
  if (size.width < size.height)
    return { ok: false, message: "Choose a landscape picture: wider than it is tall." };
  if (size.width < rules.minWidth)
    return {
      ok: false,
      message: `The picture is ${size.width} pixels across. Use one at least ${rules.minWidth.toLocaleString("en-GB")} pixels across (2,000 or more looks best).`,
    };
  return { ok: true, type, size };
}

/** The browser tab icon: a square PNG from 32 to 1,024 pixels, up to 200 KB. */
export function checkIcon(bytes: Uint8Array): PictureCheck {
  const rules = PICTURE_RULES.icon;
  if (bytes.length === 0) return { ok: false, message: "Choose an icon to upload." };
  if (bytes.length > rules.maxBytes) return { ok: false, message: "The icon must be 200 KB or smaller." };
  const type = detectImageType(bytes);
  if (type?.extension !== "png")
    return { ok: false, message: "The icon must be a PNG image. SVG and ICO files are not accepted." };
  const size = imageSize(bytes, type);
  if (!size) return { ok: false, message: "That icon could not be read. Save it again as a PNG." };
  if (size.width !== size.height)
    return {
      ok: false,
      message: `The icon must be square; this one is ${size.width} by ${size.height} pixels.`,
    };
  if (size.width < rules.min || size.width > rules.max)
    return {
      ok: false,
      message: `The icon must be from ${rules.min} to ${rules.max.toLocaleString("en-GB")} pixels square (180 or more looks best on phones).`,
    };
  return { ok: true, type, size };
}

/** A course's own icon: a square PNG from 256 to 2,048 pixels, up to 1 MB, plain or see-through behind. */
export function checkCourseIcon(bytes: Uint8Array): PictureCheck {
  const rules = PICTURE_RULES.courseIcon;
  if (bytes.length === 0) return { ok: false, message: "Choose a picture to upload." };
  if (bytes.length > rules.maxBytes) return { ok: false, message: "The icon must be 1 MB or smaller." };
  const type = detectImageType(bytes);
  if (type?.extension !== "png") return { ok: false, message: "The icon must be a PNG or an SVG picture." };
  const size = imageSize(bytes, type);
  if (!size) return { ok: false, message: "That icon could not be read. Save it again as a PNG." };
  if (size.width !== size.height)
    return {
      ok: false,
      message: `The icon must be square; this one is ${size.width} by ${size.height} pixels.`,
    };
  if (size.width < rules.min || size.width > rules.max)
    return {
      ok: false,
      message: `The icon must be from ${rules.min} to ${rules.max.toLocaleString("en-GB")} pixels square; this one is ${size.width}.`,
    };
  return { ok: true, type, size };
}

/**
 * A course's logo (decision 0089): a PNG or JPEG (the formats a certificate can carry), at least 64 pixels tall,
 * no side over 4,000 pixels, up to 1 MB.
 */
export function checkCourseLogo(bytes: Uint8Array): PictureCheck {
  const rules = PICTURE_RULES.courseLogo;
  if (bytes.length === 0) return { ok: false, message: "Choose a picture to upload." };
  if (bytes.length > rules.maxBytes) return { ok: false, message: "The logo must be 1 MB or smaller." };
  const type = detectImageType(bytes);
  if (!type || type.extension === "webp")
    return { ok: false, message: "The logo must be a PNG or JPEG image." };
  const size = imageSize(bytes, type);
  if (!size) return { ok: false, message: "That picture could not be read. Save it again as a PNG." };
  if (size.height < rules.minHeight)
    return {
      ok: false,
      message: `The logo is ${size.height} pixels tall. Use one at least ${rules.minHeight} pixels tall.`,
    };
  if (size.width > rules.max || size.height > rules.max)
    return {
      ok: false,
      message: `The logo is ${size.width.toLocaleString("en-GB")} × ${size.height.toLocaleString("en-GB")} pixels. Use one no larger than ${rules.max.toLocaleString("en-GB")} pixels on its longer side.`,
    };
  return { ok: true, type, size };
}

/** A signature: a PNG or JPEG (the formats a certificate can carry), at least 200 pixels across, up to 1 MB. */
export function checkSignature(bytes: Uint8Array): PictureCheck {
  const rules = PICTURE_RULES.signature;
  if (bytes.length === 0) return { ok: false, message: "Choose a picture of the signature." };
  if (bytes.length > rules.maxBytes) return { ok: false, message: "The signature must be 1 MB or smaller." };
  const type = detectImageType(bytes);
  if (!type || type.extension === "webp")
    return { ok: false, message: "The signature must be a PNG or JPEG image." };
  const size = imageSize(bytes, type);
  if (!size) return { ok: false, message: "That picture could not be read. Save it again as a PNG." };
  if (size.width < rules.minWidth)
    return { ok: false, message: `Use a picture at least ${rules.minWidth} pixels across.` };
  return { ok: true, type, size };
}
