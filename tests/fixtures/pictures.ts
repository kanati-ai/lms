import { deflateSync } from "node:zlib";

/**
 * Real, decodable PNG pictures made for tests: a soft landscape (sky, sun and three hills) in any size and colour,
 * so the sign-in background, the browser tab icon and signatures can be uploaded and looked at.
 */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

type Rgba = [number, number, number, number];

/** A PNG of the given size, each pixel from `paint` (x and y from 0 to 1). */
export function png(width: number, height: number, paint: (x: number, y: number) => Rgba): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = paint(x / width, y / height);
      raw.set([r, g, b, a], row + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array()),
  ]);
}

const hexRgb = (h: string) =>
  [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const mixRgb = (a: number[], b: number[], t: number) =>
  a.map((v, i) => Math.round(v + ((b[i] as number) - v) * t));

/** A soft landscape: a pale sky, a sun towards the right and three hills in shades of `hill`. */
export function landscape(width: number, height: number, hill = "#1d6b4c"): Buffer {
  const h = hexRgb(hill);
  const sky = [216, 237, 224];
  const warm = [248, 229, 191];
  return png(width, height, (x, y) => {
    const ridge = (base: number, amp: number, f: number) => base + Math.sin(x * f + base * 7) * amp;
    let c = mixRgb(sky, warm, y);
    const sun = Math.hypot((x - 0.68) * (width / height), y - 0.42);
    if (sun < 0.07) c = [246, 212, 126];
    else if (sun < 0.2) c = mixRgb([255, 231, 163], c, (sun - 0.07) / 0.13);
    if (y > ridge(0.58, 0.04, 5)) c = mixRgb(h, [255, 255, 255], 0.6);
    if (y > ridge(0.7, 0.035, 7)) c = mixRgb(h, [255, 255, 255], 0.3);
    if (y > ridge(0.82, 0.03, 9)) c = h;
    return [c[0] as number, c[1] as number, c[2] as number, 255];
  });
}

/** A square icon: a rounded square of `colour` with a white dot, on transparency. */
export function squareIcon(size: number, colour = "#1d6b4c"): Buffer {
  const c = hexRgb(colour);
  return png(size, size, (x, y) => {
    const dx = Math.max(Math.abs(x - 0.5) - 0.28, 0);
    const dy = Math.max(Math.abs(y - 0.5) - 0.28, 0);
    if (Math.hypot(dx, dy) > 0.2) return [0, 0, 0, 0];
    return Math.hypot(x - 0.5, y - 0.5) < 0.16 ? [255, 255, 255, 255] : [c[0], c[1], c[2], 255];
  });
}

/** A signature: a dark looping line on transparency. */
export function signature(width = 420, height = 160): Buffer {
  return png(width, height, (x, y) => {
    const line = 0.55 + Math.sin(x * 19) * 0.22 * Math.sin(x * 3.1) - x * 0.1;
    return Math.abs(y - line) < 0.025 && x > 0.05 && x < 0.95 ? [27, 42, 74, 255] : [0, 0, 0, 0];
  });
}
