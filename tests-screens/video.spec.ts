import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, type Locator, type Page, test } from "@playwright/test";
import { signedIn } from "./helpers";
import { ADMIN } from "./seed";
import { firstVideos } from "./videos/firsts";
import { guideVideos } from "./videos/from-guide";
import { learnerVideos } from "./videos/learners";

/**
 * Tutorial videos (pilot): carries out a guide on the Northfield sample with a drawn cursor, records the screen,
 * and joins it with the voice clips, captions and the intro and outro cards into one MP4 and a captions file.
 *
 *   npm run video:voice [-- <id>...]          voices any script that changed (tests-screens/videos/<id>.json)
 *   VIDEO=1 [VIDEO_ONLY=LRN-] npm run screens -- video.spec.ts
 *
 * The voice clips are made beforehand, one per line of the script; the screen waits for each line, so the
 * picture and the voice stay together. Skipped in every other screens run. Each video's script is written by
 * the method in the style guide: where the page is, what it is for, the steps, what is safe, what happens next.
 */
test.skip(process.env.VIDEO !== "1", "Videos are made on request: VIDEO=1.");

const W = 1920;
const H = 1080;
const INTRO = 4.5;
const OUTRO = 4;
const VOICE_LEAD = 0.25; // seconds into a segment before the voice starts
const VOICE_TAIL = 0.5; // seconds held after the voice ends
const OUT = process.env.VIDEO_OUT ?? "/tmp/os-lms-video";

export type Line = [id: string, text: string];

function clipLength(file: string) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(r.stdout.toString().trim());
}

/** The middle of each pause in a voice clip (at a comma or a full stop), in seconds from its start. */
function clipPauses(file: string) {
  const r = spawnSync("ffmpeg", ["-i", file, "-af", "silencedetect=noise=-40dB:d=0.1", "-f", "null", "-"]);
  const out = r.stderr.toString();
  const starts = [...out.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  return starts.map((a, i) => (a + (ends[i] ?? a)) / 2).filter((t) => t > 0.05);
}

/**
 * A voice clip with a silence held at each pause the screen needed (a page still loading when its name was due),
 * so the voice waits for the screen instead of running ahead of it.
 */
function heldClip(clip: string, holds: { at: number; dur: number }[], out: string) {
  const cuts = [...holds].sort((a, b) => a.at - b.at);
  const f: string[] = [];
  let from = 0;
  cuts.forEach((h, i) => {
    f.push(
      `[0:a]atrim=start=${from.toFixed(3)}:end=${h.at.toFixed(3)},asetpts=PTS-STARTPTS,apad=pad_dur=${h.dur.toFixed(3)}[p${i}]`,
    );
    from = h.at;
  });
  f.push(`[0:a]atrim=start=${from.toFixed(3)},asetpts=PTS-STARTPTS[p${cuts.length}]`);
  f.push(`${cuts.map((_, i) => `[p${i}]`).join("")}[p${cuts.length}]concat=n=${cuts.length + 1}:v=0:a=1[o]`);
  const r = spawnSync("ffmpeg", ["-y", "-i", clip, "-filter_complex", f.join(";"), "-map", "[o]", out], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  if (r.status !== 0) throw new Error(`ffmpeg failed holding ${clip}:\n${r.stderr.toString().slice(-2000)}`);
  return out;
}

/** The drawn cursor, click ring and highlight, kept across page loads. */
export function cursorScript() {
  const install = () => {
    if (document.getElementById("kv-cursor")) return;
    const st = document.createElement("style");
    st.textContent = `#kv-cursor{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;transition:transform var(--kv-ms,700ms) cubic-bezier(.45,0,.2,1)}
.kv-ring{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid rgba(10,132,255,.9);z-index:2147483646;pointer-events:none;animation:kvring .55s ease-out forwards}
@keyframes kvring{from{transform:scale(.4);opacity:1}to{transform:scale(1.7);opacity:0}}
.kv-mark{position:fixed;border-radius:12px;z-index:2147483645;pointer-events:none;box-shadow:0 0 0 2px rgba(255,255,255,.95),0 0 0 5px rgba(10,132,255,.75),0 0 22px 8px rgba(10,132,255,.25);transition:opacity .25s;opacity:0}`;
    document.head.appendChild(st);
    const c = document.createElement("div");
    c.id = "kv-cursor";
    c.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M3 2 L3 21 L8.2 16.4 L11.6 24 L15 22.5 L11.7 15 L19 15 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const p = JSON.parse(sessionStorage.getItem("kv-pos") ?? '{"x":640,"y":420}');
    c.style.transition = "none";
    c.style.transform = `translate(${p.x - 3}px,${p.y - 2}px)`;
    document.body.appendChild(c);
    requestAnimationFrame(() => requestAnimationFrame(() => (c.style.transition = "")));
  };
  (window as unknown as { __kv: unknown }).__kv = {
    move(x: number, y: number, ms: number) {
      const c = document.getElementById("kv-cursor") as HTMLElement;
      c.style.setProperty("--kv-ms", `${ms}ms`);
      c.style.transform = `translate(${x - 3}px,${y - 2}px)`;
      sessionStorage.setItem("kv-pos", JSON.stringify({ x, y }));
      return new Promise((r) => setTimeout(r, ms));
    },
    ring(x: number, y: number) {
      const r = document.createElement("div");
      r.className = "kv-ring";
      r.style.left = `${x}px`;
      r.style.top = `${y}px`;
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 700);
    },
    /** Outlines the thing being talked about, following it if the page scrolls, until the next one. */
    mark(el: Element) {
      this.unmark();
      const g = document.createElement("div");
      g.className = "kv-mark";
      document.body.appendChild(g);
      const place = () => {
        if (!g.isConnected) return;
        const b = el.getBoundingClientRect();
        Object.assign(g.style, {
          left: `${b.left - 6}px`,
          top: `${b.top - 6}px`,
          width: `${b.width + 12}px`,
          height: `${b.height + 12}px`,
        });
        requestAnimationFrame(place);
      };
      place();
      requestAnimationFrame(() => (g.style.opacity = "1"));
    },
    unmark() {
      for (const o of document.querySelectorAll<HTMLElement>(".kv-mark")) {
        o.style.opacity = "0";
        setTimeout(() => o.remove(), 250);
      }
    },
  };
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install);
}

/** Records the page as frames with their times, and paces each segment by its voice clip. */
export class Director {
  frames: { ts: number; file: string }[] = [];
  /** Where each outlined thing sat on the screen, and when, so a caption is never drawn over it. */
  marks: { from: number; to: number; x: number; y: number; w: number; h: number }[] = [];
  segments: {
    id: string;
    text: string;
    start: number;
    clip: string;
    length: number;
    holds: { at: number; dur: number }[];
  }[] = [];
  /**
   * What happened on the screen, line by line, for the check that every video shows what its voice says
   * (scripts/video-check.mjs): each outline with the words of what it outlines, each page opened without a click.
   */
  events: { line: string; kind: string; name: string; word?: string; wordAt?: number; at: number }[] = [];
  t0 = 0;
  end = 0;
  constructor(
    readonly page: Page,
    readonly dir: string,
    readonly voice: string,
  ) {}

  async start() {
    const cdp = await this.page.context().newCDPSession(this.page);
    cdp.on("Page.screencastFrame", (f) => {
      const file = join(this.dir, `f${String(this.frames.length).padStart(5, "0")}.jpg`);
      writeFileSync(file, Buffer.from(f.data, "base64"));
      this.frames.push({ ts: f.metadata.timestamp ?? Date.now() / 1000, file });
      cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H });
    this.t0 = Date.now() / 1000;
  }

  private line = {
    id: "",
    start: 0,
    length: 0,
    text: "",
    pauses: [] as number[],
    holds: [] as { at: number; dur: number }[],
    /** Where in the clip the last word waited for falls: a hold never goes before it. */
    reached: 0,
  };

  /** Notes something that happened on the screen, for the check. */
  note(kind: string, name: string, word?: string) {
    const wordAt = word ? this.wordTime(word) : undefined;
    this.events.push({
      line: this.line.id,
      kind,
      name,
      word,
      wordAt: wordAt === undefined ? undefined : wordAt - this.t0,
      at: Date.now() / 1000 - this.t0,
    });
  }

  /** Opens a page without a click: the check reports it, since the viewer sees the screen jump. */
  async jump(path: string) {
    this.note("jump", path);
    await this.page.goto(path, { waitUntil: "networkidle" });
  }

  private async noteBox(target: Locator, word?: string) {
    const name = await target
      .evaluate((el) =>
        (el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.textContent || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 120),
      )
      .catch(() => "");
    this.note("box", name, word);
  }

  /** One line of the script: the voice starts, the actions run, and the screen holds until the line ends. */
  async say([id, text]: Line, act: () => Promise<void> = async () => {}) {
    const clip = join(this.voice, `${id}.mp3`);
    const length = clipLength(clip);
    const start = Date.now() / 1000;
    const holds: { at: number; dur: number }[] = [];
    this.line = { id, start, length, text, pauses: clipPauses(clip), holds, reached: 0 };
    const seg = { id, text, start: start - this.t0, clip, length, holds };
    this.segments.push(seg);
    await this.page.waitForTimeout(VOICE_LEAD * 1000);
    await act();
    const held = holds.reduce((n, h) => n + h.dur, 0);
    seg.length = length + held;
    const left = start + VOICE_LEAD + length + held + VOICE_TAIL - Date.now() / 1000;
    if (left > 0) await this.page.waitForTimeout(left * 1000);
    await this.kv("unmark");
    const now = Date.now() / 1000 - this.t0;
    for (const m of this.marks) if (m.to === Number.POSITIVE_INFINITY) m.to = now;
  }

  private noteMark(b: { x: number; y: number; width: number; height: number }) {
    this.marks.push({
      from: Date.now() / 1000 - this.t0,
      to: Number.POSITIVE_INFINITY,
      x: b.x,
      y: b.y,
      w: b.width,
      h: b.height,
    });
  }

  private kv(fn: "unmark") {
    return this.page.evaluate(
      (fn) => (window as unknown as { __kv: Record<string, () => void> }).__kv[fn](),
      fn,
    );
  }

  /**
   * Waits until the voice reaches a word of the current line, less `early` seconds. Where a word falls is
   * estimated from its place in the line, which is close enough at an even reading pace.
   */
  /** Where a word of the current line falls in its clip, before any hold. */
  private clipTime(word: string) {
    const at = this.line.text.indexOf(word);
    if (at < 0) throw new Error(`"${word}" is not in the line: ${this.line.text}`);
    return (this.line.length * at) / this.line.text.length;
  }

  private wordTime(word: string) {
    const c = this.clipTime(word);
    const held = this.line.holds.filter((h) => h.at <= c).reduce((n, h) => n + h.dur, 0);
    return this.line.start + VOICE_LEAD + c + held;
  }

  /**
   * Waits until the voice reaches `word`, less `early` seconds. If the screen is already behind (a page still loading
   * when its name was due), the voice is held at the pause before the word for as long as the screen needed, so the
   * word is still said as its outline appears. A hold never goes before a word already waited for.
   */
  private async when(word: string | undefined, early = 0) {
    if (!word) return;
    const late = Date.now() / 1000 - (this.wordTime(word) - early);
    const c = this.clipTime(word);
    if (late > 0.4) {
      const pause = [...this.line.pauses].reverse().find((p) => p < c - 0.05 && p >= this.line.reached);
      const at = pause ?? (this.line.reached === 0 ? 0 : undefined);
      if (at !== undefined) this.line.holds.push({ at, dur: late + 0.25 });
    }
    const wait = this.wordTime(word) - early - Date.now() / 1000;
    if (wait > 0) await this.page.waitForTimeout(wait * 1000);
    this.line.reached = Math.max(this.line.reached, c);
  }

  private async box(target: Locator) {
    // Scrolled to only if it is not already in view, so the outline is not held back for nothing.
    const moved = await target.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth)
        return false;
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return true;
    });
    if (moved) await this.page.waitForTimeout(450);
    const b = await target.boundingBox();
    if (!b) throw new Error(`Nothing to point at: ${target}`);
    return b;
  }

  /** Outlines what the voice is talking about as it says `word`, without the cursor. */
  async show(target: Locator, word?: string) {
    // A page that has just changed may still be drawing what is named.
    await target.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    if ((await target.count()) === 0) throw new Error(`Nothing to outline for "${word}": ${target}`);
    const b = await this.box(target);
    await this.when(word);
    await target.evaluate((el) => (window as unknown as { __kv: { mark(e: Element): void } }).__kv.mark(el));
    this.noteMark(b);
    await this.noteBox(target, word);
  }

  /** Outlines a control and glides the cursor to it, arriving as the voice says `word`. */
  async point(target: Locator, word?: string, ms = 750, early = 0) {
    const b = await this.box(target);
    await this.when(word, ms / 1000 + early);
    const x = b.x + Math.min(b.width / 2, 60);
    const y = b.y + b.height / 2;
    await target.evaluate((el) => (window as unknown as { __kv: { mark(e: Element): void } }).__kv.mark(el));
    this.noteMark(b);
    await this.noteBox(target, word);
    await this.page.evaluate(
      ([x, y, ms]) =>
        (window as unknown as { __kv: { move(...a: number[]): Promise<void> } }).__kv.move(x, y, ms),
      [x, y, ms] as const,
    );
    return { x, y };
  }

  /** Points at a control as the voice says `word`, shows the click and clicks it. */
  async click(
    target: Locator,
    word?: string,
    how: (t: Locator) => Promise<void> = (t) => t.click(),
    /** Seconds before the word to arrive, for a click that leads to the one the word names. */
    early = 0,
  ) {
    // A click no word waits for (a step on the way) moves quicker, so the voice is not left behind.
    const { x, y } = await this.point(target, word, word ? 750 : 450, early);
    await this.page.waitForTimeout(150);
    await this.page.evaluate(
      ([x, y]) => (window as unknown as { __kv: { ring(x: number, y: number): void } }).__kv.ring(x, y),
      [x, y] as const,
    );
    await how(target);
  }

  /** Clicks into a field as the voice says `word` and types `text` at an easy reading pace. */
  async type(target: Locator, text: string, word?: string) {
    await this.click(target, word);
    await this.page.keyboard.type(text, { delay: 35 });
  }

  async stop() {
    await this.page.waitForTimeout(400);
    this.end = Date.now() / 1000;
  }
}

/** A picture drawn from HTML at the video's size (cards) or its own size (captions). */
async function draw(browser: Browser, html: string, file: string, selector?: string) {
  const p = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await p.setContent(html);
  await p.waitForTimeout(150);
  if (selector) await p.locator(selector).screenshot({ path: file, omitBackground: true });
  else await p.screenshot({ path: file });
  await p.close();
}

const FONT = `'Helvetica Neue', Helvetica, Arial, sans-serif`;

function card(lockup: string, title: string, sub: string, script = "") {
  return `<body style="margin:0;width:${W}px;height:${H}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:60px;font-family:${FONT};background:radial-gradient(1200px 700px at 30% 20%,#eaf2ff,transparent),radial-gradient(1000px 700px at 80% 90%,#f3ecff,transparent),#f7f8fb;color:#0b1220">
<style>.lk svg{height:170px;width:auto;display:block}</style><div class="lk">${lockup}</div>
<div style="text-align:center;display:flex;flex-direction:column;gap:22px">
<div id="h" style="font-size:78px;font-weight:650;letter-spacing:-1.5px">${title}</div>
<div id="s" style="font-size:34px;color:#4a5568">${sub}</div></div>${script}</body>`;
}

/**
 * The opening card's movement: the orange lower half of LMS sweeps in from the left, then the logo's accent rises
 * out from behind the lettering into the K, growing to its full height; the title and subtitle follow.
 * window.render(seconds) draws one moment, so each frame is drawn exactly.
 */
const OPENING = `<script>
const q$=s=>document.querySelector(s);
const acc=q$('#acc'), band=q$('#band'), mark=q$('.lk svg'), h=q$('#h'), s=q$('#s');
const cl=x=>Math.max(0,Math.min(1,x)), lerp=(a,b,p)=>a+(b-a)*p, seg=(t,a,b)=>cl((t-a)/(b-a));
const io=p=>p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2, out=p=>1-Math.pow(1-p,3);
const back=p=>{const c1=1.4,c3=c1+1;return 1+c3*Math.pow(p-1,3)+c1*Math.pow(p-1,2)};
const BAND_TOP=115-0.75522*7.414, SY0=0.75522*7.414/13.5;
window.render=t=>{
  mark.style.opacity=out(seg(t,0,.45));
  const w=io(seg(t,.35,1.3)), q=back(seg(t,1.35,2.15));
  band.setAttribute('x',-10); band.setAttribute('width',lerp(0,135,w));
  const top=lerp(BAND_TOP,62.5,q), sy=lerp(SY0,1,q);
  acc.setAttribute('transform','translate(0 '+(top-sy*62.5)+') scale(1 '+sy+')');
  acc.style.opacity=t<1.35?0:1;
  for (const [el,d] of [[h,0],[s,.2]]) { const p=out(seg(t,2.3+d,3+d)); el.style.opacity=p; el.style.transform='translateY('+((1-p)*14)+'px)'; }
};
window.render(0);
</script>`;

/** The logo with its accent and the orange half of LMS named, so the opening can move them. */
const movableLogo = (svg: string) =>
  svg
    .replace(
      /<polygon fill="#C24E1B"([^>]*)\/>/,
      '<g clip-path="url(#rise)"><polygon id="acc" fill="#C24E1B"$1/></g><clipPath id="rise"><rect x="-20" y="-60" width="120" height="150"/></clipPath>',
    )
    .replace('<clipPath id="k-b"><rect ', '<clipPath id="k-b"><rect id="band" ');

/** Draws the opening card's movement as numbered frames, 30 a second. */
async function drawOpening(browser: Browser, lockup: string, title: string, sub: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  const p = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await p.setContent(card(movableLogo(lockup), title, sub, OPENING));
  for (let i = 0; i < Math.round(INTRO * 30); i++) {
    await p.evaluate((t) => (window as unknown as { render(t: number): void }).render(t), i / 30);
    await p.screenshot({ path: join(dir, `${String(i).padStart(4, "0")}.png`) });
  }
  await p.close();
}

/** Splits a line into caption chunks of about two lines each, timed by their share of the words. */
function chunks(text: string) {
  const parts = text.split(/(?<=[.:])\s+/);
  const out: string[] = [];
  for (const p of parts) {
    if (p.length <= 70) out.push(p);
    else {
      const cut = p.lastIndexOf(", ", Math.ceil(p.length / 2) + 15);
      if (cut > 20) out.push(p.slice(0, cut + 1), p.slice(cut + 2));
      else out.push(p);
    }
  }
  return out;
}

const vtt = (s: number) => {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = (ms % 60000) / 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${sec.toFixed(3).padStart(6, "0")}`;
};

/** One video: its script (tests-screens/videos/<id>.json) and what happens on screen as each line is said. */
export type Video = {
  id: string;
  /** Who is signed in, or null to start signed out. */
  as: { email: string } | null;
  /** The page the screen starts on. */
  start: string;
  /** Anything the sample needs before signing in (the reporter's own account, the guides before this one). */
  setup?: (browser: Browser) => Promise<void>;
  /** Puts back anything the video changed that later videos rely on, once it is recorded. */
  after?: () => Promise<void>;
  play(d: Director, page: Page, line: (id: string) => Line): Promise<void>;
};

type Script = {
  id: string;
  title: string;
  sub: string;
  /** Raised, with a dated note in `history`, whenever the words change once a version has been made. */
  version: number;
  history: { version: number; date: string; note: string }[];
  lines: Line[];
};

/**
 * Where finished videos are kept, a folder per video, each version beside the last: VIDEO_STORE (set in
 * folders.local), outside this repository, since the kept videos are working records.
 */
function store(): string {
  const dir = process.env.VIDEO_STORE;
  if (!dir)
    throw new Error(
      "Set VIDEO_STORE to the folder where finished videos are kept (for example in folders.local).",
    );
  return dir;
}

/**
 * Makes one video: the voice clips (made beforehand by `npm run video:voice`) must match the script word for word,
 * so a changed line can't go out with the old voice.
 */
/** A PNG's width and height, read from its header. */
function pngSize(file: string) {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/**
 * Whether a caption at the foot of the screen would cover something outlined while it shows. If it would, it goes
 * at the top instead, unless that covers more. Outlines are in the page's 1280 by 720 points; the video is 1920 by
 * 1080 pixels, and its screen part starts after the opening card.
 */
function coversMark(marks: Director["marks"], file: string, from: number, to: number) {
  const { w, h } = pngSize(file);
  const k = W / 1280;
  const area = (y0: number) => {
    const x0 = (W - w) / 2;
    let n = 0;
    for (const m of marks) {
      if (m.from >= to - INTRO || m.to <= from - INTRO) continue;
      const mx0 = m.x * k - 16;
      const my0 = m.y * k - 16;
      const ox = Math.min(x0 + w, mx0 + m.w * k + 32) - Math.max(x0, mx0);
      const oy = Math.min(y0 + h, my0 + m.h * k + 32) - Math.max(y0, my0);
      if (ox > 0 && oy > 0) n += ox * oy;
    }
    return n;
  };
  const bottom = area(H - h - 64);
  return bottom > 0 && area(64) < bottom;
}

async function make(browser: Browser, v: Video) {
  test.setTimeout(900_000);
  const script = JSON.parse(readFileSync(`tests-screens/videos/${v.id}.json`, "utf8")) as Script;
  const voice = join(process.env.VIDEO_VOICE ?? join(OUT, "voice"), v.id);
  const voiced = JSON.stringify(JSON.parse(readFileSync(join(voice, "lines.json"), "utf8")));
  if (voiced !== JSON.stringify(script.lines))
    throw new Error(`${v.id}: the voice is out of date; run npm run video:voice`);
  if (script.history.at(-1)?.version !== script.version)
    throw new Error(`${v.id}: version ${script.version} has no note in its history`);
  const kept = join(store(), "files", v.id, `${v.id} v${script.version}.json`);
  if (
    existsSync(kept) &&
    JSON.stringify(JSON.parse(readFileSync(kept, "utf8")).lines) !== JSON.stringify(script.lines)
  )
    throw new Error(
      `${v.id}: the words changed since version ${script.version} was made; raise the version and say why`,
    );
  const byId = Object.fromEntries(script.lines.map((l) => [l[0], l])) as Record<string, Line>;
  const line = (id: string) => {
    if (!byId[id]) throw new Error(`${v.id}: no line "${id}"`);
    return byId[id];
  };
  const dir = join(OUT, v.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "frames"), { recursive: true });

  // The development server builds pages on first visit: load the sign-in page once so it is ready to type into.
  const warm = await browser.newPage();
  await warm.goto("/", { waitUntil: "networkidle" });
  await warm.waitForTimeout(3000);
  await warm.close();

  await v.setup?.(browser);
  const size = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 };
  const { context, page } = v.as
    ? await signedIn(browser, v.as.email, size)
    : await (async () => {
        const context = await browser.newContext(size);
        return { context, page: await context.newPage() };
      })();
  await context.addInitScript(cursorScript);
  // Something no longer on the screen fails the video within half a minute, naming it, rather than hanging.
  page.setDefaultTimeout(30_000);
  await page.goto(v.start, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  // A pop-up the course builder remembers from an earlier video is closed before recording starts.
  for (let i = 0; i < 3; i++) {
    const pop = page.locator("dialog[open][data-pop]").first();
    if (!(await pop.count())) break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  }

  const d = new Director(page, join(dir, "frames"), voice);
  await d.start();
  await v.play(d, page, line);
  // The same sign-off ends every video.
  await d.say(line("signoff"), async () => {
    // A course has its own screen without the foot of the page: the sign-off is said over Home.
    if (!(await page.getByText("Need help?", { exact: true }).first().isVisible()))
      await page.goto("/home", { waitUntil: "networkidle" });
    // Room under the button, so it and its outline sit clear of the bottom edge rather than cut off by it.
    await page.evaluate(() => {
      const foot = document.querySelector<HTMLElement>("[data-need-help]");
      if (!foot) return;
      foot.style.paddingBottom = "120px";
      foot.scrollIntoView({ block: "end" });
    });
    await page.waitForTimeout(400);
    await d.show(page.getByText("Need help?", { exact: true }).first(), "Need help");
  });
  await d.stop();
  await context.close();
  await v.after?.();

  // The screen: each frame held until the next, from the start of the first line to the end of the last.
  const list = ["ffconcat version 1.0"];
  const fr = d.frames.filter((f) => f.ts <= d.end);
  for (const [i, f] of fr.entries()) {
    const from = Math.max(f.ts, d.t0);
    const to = i + 1 < fr.length ? Math.max(fr[i + 1].ts, d.t0) : d.end;
    if (to - from <= 0) continue;
    list.push(`file '${f.file}'`, `duration ${(to - from).toFixed(4)}`);
  }
  list.push(`file '${fr.at(-1)?.file}'`);
  writeFileSync(join(dir, "frames.ffconcat"), list.join("\n"));
  const screen = d.end - d.t0;

  // Cards and captions, drawn as pictures.
  const lockup = readFileSync("public/brand/kanati-lms-lockup-ink.svg", "utf8");
  await drawOpening(browser, lockup, script.title, script.sub, join(dir, "intro"));
  await draw(
    browser,
    card(lockup, "More help on this topic", "Click “Need help?” at the bottom of the screen"),
    join(dir, "outro.png"),
  );
  const caps: { file: string; from: number; to: number; text: string; top: boolean }[] = [];
  for (const s of d.segments) {
    const parts = chunks(s.text);
    const total = parts.reduce((n, p) => n + p.length, 0);
    let at = INTRO + s.start + VOICE_LEAD;
    for (const p of parts) {
      const len = (s.length * p.length) / total;
      const file = join(dir, `cap-${caps.length}.png`);
      await draw(
        browser,
        `<body style="margin:0;background:transparent"><div id="c" style="display:inline-block;max-width:1500px;padding:14px 28px;border-radius:14px;background:rgba(11,18,32,.78);color:#fff;font-family:${FONT};font-size:48px;line-height:1.3;text-align:center">${p}</div></body>`,
        file,
        "#c",
      );
      caps.push({ file, from: at, to: at + len, text: p, top: coversMark(d.marks, file, at, at + len) });
      at += len;
    }
  }
  writeFileSync(
    join(dir, `${v.id}.vtt`),
    `WEBVTT\n\n${caps.map((c, i) => `${i + 1}\n${vtt(c.from)} --> ${vtt(c.to)}\n${c.text}\n`).join("\n")}`,
  );
  writeFileSync(join(dir, `${v.id}.txt`), d.segments.map((s) => s.text).join("\n\n"));
  writeFileSync(
    join(dir, "events.json"),
    `${JSON.stringify({ id: v.id, segments: d.segments.map(({ clip, ...s }) => s), events: d.events }, null, 1)}\n`,
  );

  // Joining it all: intro, screen, outro; captions over the screen; each voice clip at its line's time.
  const total = INTRO + screen + OUTRO;
  const args = ["-y", "-framerate", "30", "-i", join(dir, "intro", "%04d.png")];
  args.push("-f", "concat", "-safe", "0", "-i", join(dir, "frames.ffconcat"));
  args.push("-loop", "1", "-t", String(OUTRO), "-i", join(dir, "outro.png"));
  for (const c of caps) args.push("-i", c.file);
  for (const s of d.segments)
    args.push("-i", s.holds.length ? heldClip(s.clip, s.holds, join(dir, `held-${s.id}.wav`)) : s.clip);
  const fmt = `fps=30,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1,format=yuv420p`;
  const f: string[] = [
    `[0:v]${fmt},fade=out:st=${INTRO - 0.4}:d=0.4[i]`,
    `[1:v]${fmt},trim=duration=${screen.toFixed(3)},setpts=PTS-STARTPTS,fade=in:st=0:d=0.4,fade=out:st=${(screen - 0.4).toFixed(3)}:d=0.4[s]`,
    `[2:v]${fmt},fade=in:st=0:d=0.4,fade=out:st=${OUTRO - 0.6}:d=0.6[o]`,
    `[i][s][o]concat=n=3:v=1:a=0[v0]`,
  ];
  caps.forEach((c, i) => {
    f.push(
      `[v${i}][${3 + i}:v]overlay=x=(W-w)/2:y=${c.top ? "64" : "H-h-64"}:enable='between(t,${c.from.toFixed(3)},${c.to.toFixed(3)})'[v${i + 1}]`,
    );
  });
  const a0 = 3 + caps.length;
  d.segments.forEach((s, i) => {
    const ms = Math.round((INTRO + s.start + VOICE_LEAD) * 1000);
    f.push(`[${a0 + i}:a]adelay=${ms}:all=1[a${i}]`);
  });
  f.push(
    `${d.segments.map((_, i) => `[a${i}]`).join("")}amix=inputs=${d.segments.length}:normalize=0:duration=longest,apad,atrim=duration=${total.toFixed(3)}[a]`,
  );
  args.push("-filter_complex", f.join(";"), "-map", `[v${caps.length}]`, "-map", "[a]");
  args.push("-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p");
  args.push("-c:a", "aac", "-b:a", "192k", "-t", total.toFixed(3), "-movflags", "+faststart");
  args.push(join(dir, `${v.id}.mp4`));
  const r = spawnSync("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
  if (r.status !== 0) throw new Error(`ffmpeg failed:\n${r.stderr.toString().slice(-3000)}`);
  // Kept with its version: the video, its captions and transcript, and what it was made from.
  const keep = join(store(), "files", v.id);
  mkdirSync(keep, { recursive: true });
  const name = `${v.id} v${script.version}`;
  for (const ext of ["mp4", "vtt", "txt"])
    copyFileSync(join(dir, `${v.id}.${ext}`), join(keep, `${name}.${ext}`));
  const git = (args: string[]) => spawnSync("git", args).stdout.toString().trim();
  writeFileSync(
    join(keep, `${name}.json`),
    `${JSON.stringify(
      {
        id: v.id,
        title: script.title,
        sub: script.sub,
        version: script.version,
        note: script.history.at(-1)?.note,
        made: new Date().toISOString(),
        lms: JSON.parse(readFileSync("package.json", "utf8")).version,
        commit:
          git(["rev-parse", "--short", "HEAD"]) + (git(["status", "--porcelain"]) ? " (with changes)" : ""),
        seconds: Number(total.toFixed(1)),
        lines: script.lines,
      },
      null,
      1,
    )}\n`,
  );
  console.log(`Video: ${join(keep, `${name}.mp4`)} (${total.toFixed(1)} s)`);
}

const pilot: Video = {
  id: "ADM-PEO-HT-02",
  as: ADMIN,
  start: "/admin",
  async play(d, page, line) {
    await d.say(line("01-opening"));
    // Everything the voice names is outlined as it is said; controls are also clicked.
    // People is a section of the menu: it opens to show its pages, the first of them the list of people.
    const menu = page.getByRole("navigation", { name: "Administration" });
    const section = menu
      .getByRole("group")
      .filter({ hasText: /^People/ })
      .first();
    const people = async (word: string) => {
      if (!(await section.getByRole("link", { name: "People", exact: true }).isVisible()))
        await d.click(section.locator("summary").first(), word);
      await d.click(section.getByRole("link", { name: "People", exact: true }).first(), word);
      await page.waitForLoadState("networkidle");
    };
    await d.say(line("02-open"), async () => {
      await d.show(section.locator("summary").first(), "“People”, where");
      await people("Open");
      await d.click(page.getByRole("button", { name: "Add people", exact: true }).first(), "“Add people”");
      await d.click(
        page.getByRole("link", { name: "Import from a spreadsheet", exact: true }).first(),
        "“Import from",
      );
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("03-kind"), async () => {
      await d.show(page.getByText("Choose what to import", { exact: true }).locator(".."), "choose what");
      await d.click(
        page.locator("label").filter({ hasText: "People allocated into groups" }).first(),
        "People allocated",
      );
    });
    await d.say(line("04-template"), async () => {
      await d.show(page.getByText("Choose an Excel or CSV file", { exact: true }).locator(".."), "Your file");
      await d.point(
        page.getByRole("button", { name: /^Download the .* template$/ }).first(),
        "download the template",
      );
    });
    await d.say(line("05-file"), async () => {
      const file = page.getByLabel("Choose an Excel or CSV file", { exact: true }).first();
      await d.click(
        page.getByText("Choose an Excel or CSV file", { exact: true }).locator(".."),
        "Choose your file",
        async () => file.setInputFiles("tests-screens/files/new-starters.csv"),
      );
      await page.waitForTimeout(600);
      await d.show(page.getByRole("region", { name: "Match your columns" }).first(), "Each column");
      await d.click(page.getByRole("button", { name: "Check rows", exact: true }).first(), "Check rows");
      await page.waitForLoadState("networkidle");
    });
    await d.say(line("06-check"), async () => {
      await d.show(
        page.getByRole("region", { name: "Check before applying", exact: true }).first(),
        "Nothing",
      );
      await d.show(page.getByRole("list", { name: "Totals" }).first(), "matched by");
    });
    await d.say(line("07-rows"), async () => {
      await d.show(page.getByRole("table").first(), "Each row");
      await d.show(page.getByRole("listitem").filter({ hasText: "rows with problems" }).first(), "problem");
    });
    await d.say(line("08-apply"), async () => {
      await d.click(page.getByRole("button", { name: "Apply 3 rows", exact: true }).first(), "Apply");
      await page.waitForLoadState("networkidle");
      await d.show(page.getByRole("button", { name: "Undo the whole import" }).first(), "undo");
    });
    await d.say(line("09-done"), async () => {
      await d.show(page.getByText(/3 people added/).first(), "people are added");
    });
    await d.say(line("10-next"), async () => {
      await people("go back");
      // The first people in the list stand in for the ones just imported, so the ticks stay in view.
      await d.click(page.getByLabel("Select Amira Hassan", { exact: true }).first(), "tick");
      await d.click(page.getByLabel("Select Ben Carter", { exact: true }).first(), "people to tell");
      await d.show(
        page
          .getByRole("region", { name: "Bulk actions" })
          .getByRole("button", { name: "Send welcome email" })
          .first(),
        "Send welcome",
      );
    });
  },
};

const videos: Video[] = [pilot, ...learnerVideos, ...firstVideos, ...guideVideos];
const only = process.env.VIDEO_ONLY?.split(",");
for (const v of videos.filter((x) => !only || only.some((o) => x.id.startsWith(o)))) {
  test(`${v.id}: video`, async ({ browser }) => make(browser, v));
}
