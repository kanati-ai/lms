import type { Finding } from "./findings";
import { ruleOf } from "./rules";

/**
 * Checks on any uploaded SCORM, cmi5 or xAPI package, whatever made it (docs/features/package-checks.md): the fixed
 * checks a package's own pages can be read for. Findings say where and how to fix it in the tool that made the package.
 */

const PAGE = /\.(x?html?)$/i;
const SHEET = /\.css$/i;
const SVG = /\.svg$/i;
const MAX_READ = 2_000_000;

/*
 * Every search here takes time in step with the size of the page (security review M7). A pattern such as
 * `<img\b[^>]*>` looks good but, on a page of "<img" with no ">", reads to the end once for each "<img": a 2 MB page
 * would then take hours. So tags are found by their start and their closing ">" is looked for once, and anything
 * that repeats is matched so that no character is read again from each place it could start.
 */

/** Each `<tag ...>` in a page, as `<tag\b[^>]*>` would match them, without rereading the page from every "<tag". */
export function tagsOf(html: string, tag: string): string[] {
  const out: string[] = [];
  const start = new RegExp(`<${tag}\\b`, "gi");
  for (let m = start.exec(html); m; m = start.exec(html)) {
    const close = html.indexOf(">", m.index);
    // No ">" after this one means none after any later one either.
    if (close === -1) break;
    out.push(html.slice(m.index, close + 1));
    start.lastIndex = close + 1;
  }
  return out;
}

/** The text of every `<style>` element in a page, joined, found the same way. */
export function styleText(html: string): string {
  const out: string[] = [];
  const open = /<style\b/gi;
  const close = /<\/style>/gi;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const gt = html.indexOf(">", m.index);
    if (gt === -1) break;
    close.lastIndex = gt + 1;
    const end = close.exec(html);
    if (!end) break;
    out.push(html.slice(gt + 1, end.index));
    open.lastIndex = end.index + end[0].length;
  }
  return out.join("\n");
}
const attr = (tag: string, name: string) =>
  tag
    .match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))
    ?.slice(2)
    .find((v) => v !== undefined);
/** CSS that flashes: an endless animation repeating faster than three times a second, or blinking text. */
export function flashes(css: string): boolean {
  // Each declaration is taken whole, so the search for "blink" reads it once.
  for (const m of css.matchAll(/text-decoration[^;{}]*/gi)) if (/\bblink\b/i.test(m[0])) return true;
  const endlessAnywhere = /animation-iteration-count\s*:\s*infinite/i.test(css);
  for (const m of css.matchAll(/animation(?:-duration)?\s*:([^;{}]*)/gi)) {
    const rule = m[1] ?? "";
    const endless = endlessAnywhere || /\binfinite\b/i.test(rule);
    // A time starts where no digit or point comes just before it, so a long run of digits is read once.
    const times = [...rule.matchAll(/(?<![\d.])(\d+(?:\.\d+)?|\.\d+)(ms|s)\b/gi)].map((t) =>
      t[2]?.toLowerCase() === "ms" ? Number(t[1]) / 1000 : Number(t[1]),
    );
    if (endless && times.length && times[0] !== undefined && times[0] > 0 && times[0] < 0.34) return true;
  }
  return false;
}

/** Heading levels that skip one, such as a level 2 heading followed by a level 4. */
export function skippedHeadings(html: string): string[] {
  const levels = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
  const out: string[] = [];
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1] as number;
    const b = levels[i] as number;
    if (b > a + 1) out.push(`level ${a} then level ${b}`);
  }
  return out;
}

const outside = (url: string | undefined) => Boolean(url && /^(https?:)?\/\//i.test(url.trim()));

export function checkPackage(files: Map<string, Uint8Array>): {
  findings: Finding[];
  passed: number;
  total: number;
} {
  const findings: Finding[] = [];
  let total = 0;
  const check = (ok: boolean, f: () => Finding) => {
    total += 1;
    if (!ok) {
      const found = f();
      findings.push({ ...found, rule: found.rule ?? ruleOf(found) });
    }
  };
  const read = (b: Uint8Array) =>
    new TextDecoder("utf-8").decode(b.length > MAX_READ ? b.subarray(0, MAX_READ) : b);
  const outsideScripts = new Map<string, string[]>();
  const outsideOther = new Map<string, string[]>();
  for (const [path, bytes] of files) {
    if (PAGE.test(path)) {
      const html = read(bytes);
      const scripts = tagsOf(html, "script")
        .map((t) => attr(t, "src"))
        .filter(outside) as string[];
      const loads = [
        ...tagsOf(html, "link").map((t) => attr(t, "href")),
        ...tagsOf(html, "img").map((t) => attr(t, "src")),
        ...tagsOf(html, "iframe").map((t) => attr(t, "src")),
        ...tagsOf(html, "video").map((t) => attr(t, "src")),
        ...tagsOf(html, "source").map((t) => attr(t, "src")),
      ].filter(outside) as string[];
      if (scripts.length) outsideScripts.set(path, scripts);
      if (loads.length) outsideOther.set(path, loads);
      const images = tagsOf(html, "img");
      const noAlt = images.filter((t) => attr(t, "alt") === undefined).length;
      check(noAlt === 0, () => ({
        category: "Accessibility",
        title: `${noAlt} image${noAlt === 1 ? " has" : "s have"} no description`,
        where: path,
        why: "People using screen readers won't know what the images show.",
        fix: "In the tool that made the package, give each image alternative text (alt text) describing it, or mark it as decorative, then export and upload it again.",
      }));
      const videos = tagsOf(html, "video").length;
      const tracks = tagsOf(html, "track").filter((t) =>
        /kind\s*=\s*["']?(captions|subtitles)/i.test(t),
      ).length;
      check(videos === 0 || tracks >= videos, () => ({
        category: "Accessibility",
        title: "A video has no captions",
        where: path,
        why: "Captions are needed for people who can't hear the audio.",
        fix: "In the tool that made the package, add a captions track to each video, then export and upload it again.",
      }));
      const skipped = skippedHeadings(html);
      check(skipped.length === 0, () => ({
        category: "Accessibility",
        title: "Headings skip a level",
        where: `${path} · ${skipped.slice(0, 3).join("; ")}`,
        why: "Screen reader users move around a page by its headings; a skipped level makes it look as if part is missing.",
        fix: "In the tool that made the package, use heading levels in order (a main heading, then sections, then sub-sections), then export and upload it again.",
      }));
      const mouseOnly = tagsOf(html, "(?:div|span|img|li|td|p|section|article)").filter(
        (t) => /\bonclick\s*=/i.test(t) && !/\btabindex\s*=/i.test(t),
      ).length;
      check(mouseOnly === 0, () => ({
        category: "Accessibility",
        title: `${mouseOnly} thing${mouseOnly === 1 ? "" : "s"} can be clicked but not reached by keyboard`,
        where: path,
        why: "People who use a keyboard or switch instead of a mouse can't use them.",
        fix: "In the tool that made the package, use real buttons and links for anything that can be clicked, then export and upload it again.",
      }));
      check(!/\btabindex\s*=\s*["']?[1-9]/i.test(html), () => ({
        category: "Accessibility",
        title: "The page changes the keyboard order",
        where: path,
        why: "A forced order (a tabindex above 0) makes keyboard users jump around the page unpredictably.",
        fix: "In the tool that made the package, leave the tab order to follow the page, then export and upload it again.",
      }));
      const styles = styleText(html);
      check(!/<(blink|marquee)\b/i.test(html) && !flashes(styles), () => ({
        category: "Accessibility",
        title: "Something on the page flashes or blinks",
        where: path,
        why: "Content flashing more than three times a second can cause seizures, and blinking or moving text is hard to read.",
        fix: "In the tool that made the package, remove the flashing or blinking effect, or slow it right down and let learners stop it, then export and upload it again.",
      }));
      const viewport = tagsOf(html, "meta").find((t) => /name\s*=\s*["']?viewport/i.test(t));
      const vc = viewport ? (attr(viewport, "content") ?? "") : "";
      const maxScale = Number(/maximum-scale\s*=\s*([\d.]+)/i.exec(vc)?.[1] ?? "10");
      check(!/user-scalable\s*=\s*(no|0)\b/i.test(vc) && maxScale >= 2, () => ({
        category: "Accessibility",
        title: "The page stops text being enlarged",
        where: path,
        why: "People with low vision need to zoom in, and this page prevents it on phones and tablets.",
        fix: "In the tool that made the package, allow zooming (remove user-scalable=no and any maximum-scale below 2 from the page settings), then export and upload it again.",
      }));
      if (/<html\b/i.test(html))
        check(
          tagsOf(html, "html").some((t) => /\blang\s*=/i.test(t)),
          () => ({
            category: "Accessibility",
            title: "A page doesn't say what language it is in",
            where: path,
            why: "Screen readers need it to pronounce the words correctly.",
            fix: "In the tool that made the package, set the course language to English (United Kingdom), then export and upload it again.",
          }),
        );
    }
    if (SHEET.test(path)) {
      const css = read(bytes);
      const imports = [...css.matchAll(/@import\s+(?:url\()?["']?([^"')\s]+)/gi)]
        .map((m) => m[1])
        .filter(outside) as string[];
      if (imports.length) outsideOther.set(path, [...(outsideOther.get(path) ?? []), ...imports]);
      check(!flashes(css), () => ({
        category: "Accessibility",
        title: "Something in the package flashes or blinks",
        where: path,
        why: "Content flashing more than three times a second can cause seizures, and blinking text is hard to read.",
        fix: "In the tool that made the package, remove the flashing or blinking effect, or slow it right down and let learners stop it, then export and upload it again.",
      }));
    }
    if (SVG.test(path))
      check(!/<script\b|\bon\w+\s*=/i.test(read(bytes)), () => ({
        category: "Safety",
        title: "An image contains code",
        where: path,
        why: "Code hidden in an image can run in learners' browsers.",
        fix: "Export the image again as a plain SVG without scripts, or as a PNG.",
      }));
  }
  check(outsideScripts.size === 0, () => ({
    category: "Safety",
    title: "The package loads a script from an outside site",
    where: [...outsideScripts].map(([p, u]) => `${p} · ${[...new Set(u)].slice(0, 3).join(", ")}`).join("; "),
    why: "Outside scripts can track learners, and break or change without warning.",
    fix: "In the tool that made the package, turn off anything that loads from the internet (such as analytics, web fonts or a hosted player), then export and upload it again.",
  }));
  check(outsideOther.size === 0, () => ({
    category: "Safety",
    title: "The package loads files from an outside site",
    where: [...outsideOther].map(([p, u]) => `${p} · ${[...new Set(u)].slice(0, 3).join(", ")}`).join("; "),
    why: "Outside files can track learners and may disappear, leaving gaps in the course.",
    fix: "Include the images, fonts and videos inside the package instead of linking to them, then export and upload it again.",
  }));
  return { findings, passed: Math.max(0, total - findings.length), total };
}
