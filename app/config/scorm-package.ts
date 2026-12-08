import { XMLParser } from "~/lib/outside/xml";

/**
 * Reading a course package: the list of files in the .zip and its manifest (imsmanifest.xml for SCORM, cmi5.xml for
 * cmi5, tincan.xml for xAPI; decision 0016).
 * Runs in the browser, which unpacks the .zip, and again on the server, which checks the manifest
 * and the list of files before anything is accepted (docs/features/courses.md, decision 0008).
 */

export type ScormVersion = "1.2" | "2004";
/** Every package format: SCORM 1.2 and 2004, cmi5 and xAPI (decision 0016). */
export type PackageVersion = ScormVersion | "cmi5" | "xapi";

/** The SCORM runtime a package's saved results are read with: cmi5 and xAPI results are kept as SCORM 2004's. */
export const runtimeVersion = (v: string): ScormVersion => (v === "1.2" ? "1.2" : "2004");
export const isXapiPackage = (v: string) => v === "cmi5" || v === "xapi";
export const packageLabel = (v: string) => (v === "cmi5" ? "cmi5" : v === "xapi" ? "xAPI" : `SCORM ${v}`);

/** What cmi5 and xAPI packages add (decision 0016). */
export interface XapiInfo {
  /** cmi5: the course's and the AU's ids from cmi5.xml. xAPI: the activity's id from tincan.xml. */
  courseId: string;
  auId: string;
  /** cmi5's move-on rule: Passed, Completed, CompletedAndPassed, CompletedOrPassed or NotApplicable. */
  moveOn: string;
  /** AnyWindow or OwnWindow (cmi5). */
  launchMethod: string;
  entitlementKey: string;
  activityType: string;
  /** True when the start page is on another website rather than inside the package. */
  external: boolean;
}

export interface PackageInfo {
  version: PackageVersion;
  /** The package's own title, from its organisation or the manifest. */
  title: string;
  /** Path of the page that starts the package, relative to the package root, with any parameters. */
  launch: string;
  /** Pass mark set by the package (0 to 100), if any. */
  masteryScore: number | null;
  /** Data the package asks to receive at launch (adlcp:datafromlms / adlcp:dataFromLMS). */
  launchData: string;
  /** SCORM 2004 completion threshold (0 to 1), if any. */
  completionThreshold: number | null;
  /** SCORM 2004 time limit, as given in the manifest. */
  maxTimeAllowed: string;
  timeLimitAction: string;
  xapi?: XapiInfo;
}

export type ReadResult = { ok: true; info: PackageInfo } | { ok: false; reason: string };

/** Limits on what a package may contain. */
export const PACKAGE_LIMITS = {
  files: 5_000,
  fileBytes: 50 * 1024 * 1024,
  totalBytes: 500 * 1024 * 1024,
  pathLength: 400,
};

/**
 * A path inside a package that is safe to store and serve: relative, forward slashes, no "..",
 * no hidden control characters. Folder entries (ending in "/") are not files.
 */
export function isSafePackagePath(path: string): boolean {
  if (!path || path.length > PACKAGE_LIMITS.pathLength) return false;
  if (path.startsWith("/") || path.includes("\\") || path.endsWith("/")) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what is refused.
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/** Files the operating system adds to a .zip that are not part of the package. */
export function isJunkPath(path: string): boolean {
  return path.startsWith("__MACOSX/") || path.split("/").pop() === ".DS_Store" || path.endsWith("/");
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
type Node = Record<string, unknown>;
const textOf = (v: unknown): string => {
  if (typeof v === "string" || typeof v === "number") return String(v).trim();
  if (v && typeof v === "object" && "#text" in (v as Node)) return String((v as Node)["#text"]).trim();
  return "";
};
const attr = (n: Node, ...names: string[]) => {
  for (const name of names) {
    const v = n[`@_${name}`];
    if (v !== undefined) return String(v).trim();
  }
  return "";
};
/** A child element, whatever the case of its name (manifests differ between tools and versions). */
const child = (n: Node, name: string): unknown => {
  const want = name.toLowerCase();
  for (const k of Object.keys(n)) if (k.toLowerCase() === want) return n[k];
  return undefined;
};

/** Joins xml:base values and an href, keeping the result inside the package. */
function joinPath(...parts: string[]): string {
  const out: string[] = [];
  for (const part of parts.filter(Boolean)) {
    const [path] = part.split(/[?#]/);
    for (const seg of (path ?? "").split("/")) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") out.pop();
      else out.push(seg);
    }
  }
  return out.join("/");
}

/** Reads the manifest. `files` is every file path in the package, used to check the start page exists. */
export function readManifest(xml: string, files: Set<string>): ReadResult {
  let doc: Node;
  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
      parseTagValue: false,
      parseAttributeValue: false,
      processEntities: true,
    });
    doc = parser.parse(xml) as Node;
  } catch {
    return { ok: false, reason: "The package's manifest (imsmanifest.xml) could not be read." };
  }
  const manifest = child(doc, "manifest") as Node | undefined;
  if (!manifest || typeof manifest !== "object")
    return { ok: false, reason: "The package's manifest (imsmanifest.xml) is not a SCORM manifest." };

  // Version: from the schema version, or the namespaces the manifest uses.
  const meta = (child(manifest, "metadata") ?? {}) as Node;
  const schemaVersion = textOf(child(meta, "schemaversion")).toLowerCase();
  const namespaces = Object.entries(manifest)
    .filter(([k]) => k.startsWith("@_"))
    .map(([, v]) => String(v).toLowerCase())
    .join(" ");
  let version: ScormVersion | null = null;
  if (schemaVersion === "1.2" || namespaces.includes("adlcp_rootv1p2")) version = "1.2";
  if (
    schemaVersion.startsWith("2004") ||
    schemaVersion.startsWith("cam 1.3") ||
    namespaces.includes("adlcp_v1p3")
  )
    version = "2004";
  if (!version)
    return {
      ok: false,
      reason:
        "This package does not say which SCORM version it is. Export it again from the authoring tool as SCORM 1.2 or SCORM 2004.",
    };

  // The organisation to run: the default one, or the first.
  const orgs = (child(manifest, "organizations") ?? {}) as Node;
  const orgList = asArray(child(orgs, "organization") as Node | Node[] | undefined);
  const wanted = attr(orgs, "default");
  const org = orgList.find((o) => attr(o, "identifier") === wanted) ?? orgList[0];
  if (!org) return { ok: false, reason: "The package's manifest lists no course to run (no organisation)." };

  // Items that launch something, in order.
  const launchable: Node[] = [];
  const walk = (n: Node) => {
    for (const it of asArray(child(n, "item") as Node | Node[] | undefined)) {
      if (attr(it, "identifierref")) launchable.push(it);
      walk(it);
    }
  };
  walk(org);

  const resources = (child(manifest, "resources") ?? {}) as Node;
  const resourcesBase = attr(resources, "base");
  const resourceList = asArray(child(resources, "resource") as Node | Node[] | undefined);
  const byId = new Map(resourceList.map((r) => [attr(r, "identifier"), r]));
  const scos = launchable.filter((it) => byId.has(attr(it, "identifierref")));
  if (scos.length === 0)
    return { ok: false, reason: "The package's manifest has no page to start the course from." };
  const scoCount = launchable.filter(
    (it) => attr(byId.get(attr(it, "identifierref")) ?? {}, "scormtype", "scormType").toLowerCase() === "sco",
  ).length;
  if (scoCount > 1)
    return {
      ok: false,
      reason: `This package has ${scoCount} separately tracked parts. Packages with several parts arrive in phase 2; for now, export the course as a single part.`,
    };

  const item = scos[0] as Node;
  const resource = byId.get(attr(item, "identifierref")) as Node;
  const href = attr(resource, "href");
  if (!href) return { ok: false, reason: "The package's start page is not named in its manifest." };
  const path = joinPath(attr(manifest, "base"), resourcesBase, attr(resource, "base"), href);
  const decoded = (() => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  })();
  if (!files.has(path) && !files.has(decoded))
    return { ok: false, reason: `The package's start page (${path}) is missing from the .zip.` };
  const query = [
    href.includes("?") ? href.slice(href.indexOf("?") + 1) : "",
    attr(item, "parameters").replace(/^[?&]/, ""),
  ]
    .filter(Boolean)
    .join("&");

  const mastery = Number(textOf(child(item, "masteryscore")));
  const sequencing = (child(item, "sequencing") ?? {}) as Node;
  const objectives = (child(sequencing, "objectives") ?? {}) as Node;
  const primary = (child(objectives, "primaryObjective") ?? {}) as Node;
  const minMeasure = Number(textOf(child(primary, "minNormalizedMeasure")));
  const satisfiedByMeasure = attr(primary, "satisfiedByMeasure") === "true";
  const threshold = child(item, "completionThreshold");
  const thresholdValue =
    threshold && typeof threshold === "object"
      ? attr(threshold as Node, "minProgressMeasure")
      : textOf(threshold);
  const limits = (child(sequencing, "limitConditions") ?? {}) as Node;

  let masteryScore: number | null = null;
  if (version === "1.2" && textOf(child(item, "masteryscore")) !== "" && Number.isFinite(mastery))
    masteryScore = Math.max(0, Math.min(100, mastery));
  if (version === "2004" && satisfiedByMeasure && Number.isFinite(minMeasure))
    masteryScore = Math.round(Math.max(-1, Math.min(1, minMeasure)) * 100);

  return {
    ok: true,
    info: {
      version,
      title: (textOf(child(item, "title")) || textOf(child(org, "title")) || "SCORM package").slice(0, 200),
      launch: (files.has(path) ? path : decoded) + (query ? `?${query}` : ""),
      masteryScore,
      launchData: textOf(child(item, "datafromlms")).slice(0, 4_096),
      completionThreshold:
        version === "2004" && thresholdValue !== "" && Number.isFinite(Number(thresholdValue))
          ? Math.max(0, Math.min(1, Number(thresholdValue)))
          : null,
      maxTimeAllowed: (
        textOf(child(item, "maxtimeallowed")) || attr(limits, "attemptAbsoluteDurationLimit")
      ).slice(0, 40),
      timeLimitAction: textOf(child(item, "timelimitaction")).slice(0, 40),
    },
  };
}

export interface UnpackedPackage {
  info: PackageInfo;
  manifest: string;
  /** Every file to store, keyed by its path in the package. */
  files: Map<string, Uint8Array>;
  totalBytes: number;
}

/**
 * Checks the files from an unpacked .zip and reads the manifest. The .zip itself is unpacked by the
 * caller (the browser in the editor, tests directly), so a damaged .zip is reported there.
 */
export function readPackage(
  entries: Record<string, Uint8Array>,
): { ok: true; pkg: UnpackedPackage } | { ok: false; reason: string } {
  const files = new Map<string, Uint8Array>();
  let total = 0;
  for (const [path, bytes] of Object.entries(entries)) {
    if (isJunkPath(path)) continue;
    if (!isSafePackagePath(path))
      return { ok: false, reason: `The package contains a file with an unsafe name (${path.slice(0, 80)}).` };
    if (bytes.length > PACKAGE_LIMITS.fileBytes)
      return {
        ok: false,
        reason: `"${path}" is larger than 50 MB. Make the package's media smaller and export it again.`,
      };
    total += bytes.length;
    files.set(path, bytes);
  }
  if (files.size === 0) return { ok: false, reason: "The .zip is empty." };
  if (files.size > PACKAGE_LIMITS.files)
    return {
      ok: false,
      reason: `The package has more than ${PACKAGE_LIMITS.files.toLocaleString("en-GB")} files.`,
    };
  if (total > PACKAGE_LIMITS.totalBytes)
    return { ok: false, reason: "The package is larger than 500 MB once unpacked." };
  const name = structureFile(new Set(files.keys()));
  const manifestBytes = name ? files.get(name) : undefined;
  if (!name || !manifestBytes) {
    const nested = [...files.keys()].find((p) => STRUCTURE_FILES.some((f) => p.endsWith(`/${f}`)));
    return {
      ok: false,
      reason: nested
        ? "The package's manifest is inside a folder. Zip the contents of the folder, not the folder itself."
        : "This .zip is not a course package: it has no imsmanifest.xml (SCORM), cmi5.xml (cmi5) or tincan.xml (xAPI).",
    };
  }
  const manifest = new TextDecoder().decode(manifestBytes);
  const read = readStructure(name, manifest, new Set(files.keys()));
  if (!read.ok) return read;
  return { ok: true, pkg: { info: read.info, manifest, files, totalBytes: total } };
}

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  xsd: "application/xml",
  txt: "text/plain; charset=utf-8",
  vtt: "text/vtt",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  webp: "image/webp",
  ico: "image/x-icon",
  mp4: "video/mp4",
  webm: "video/webm",
  m4v: "video/mp4",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  eot: "application/vnd.ms-fontobject",
  pdf: "application/pdf",
  swf: "application/x-shockwave-flash",
  wasm: "application/wasm",
};

/** The content type a package file is served with, from its extension. */
export function packageContentType(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/** The files that describe a package, in the order they are looked for. */
export const STRUCTURE_FILES = ["imsmanifest.xml", "cmi5.xml", "tincan.xml"] as const;

/** Which describing file a package has, if any. */
export const structureFile = (files: Set<string>) => STRUCTURE_FILES.find((f) => files.has(f)) ?? null;

/** Reads whichever describing file a package has. */
export function readStructure(name: string, xml: string, files: Set<string>): ReadResult {
  if (name === "cmi5.xml") return readCmi5(xml, files);
  if (name === "tincan.xml") return readTincan(xml, files);
  return readManifest(xml, files);
}

function parseXml(xml: string): Node | null {
  try {
    return new XMLParser({
      ignoreAttributes: false,
      removeNSPrefix: true,
      parseTagValue: false,
      parseAttributeValue: false,
      processEntities: true,
    }).parse(xml) as Node;
  } catch {
    return null;
  }
}

/** The text of a cmi5 langstring element (the first, or the one in English), or plain text. */
function langText(v: unknown): string {
  if (!v || typeof v !== "object") return textOf(v);
  const strings = asArray(child(v as Node, "langstring") as Node | Node[] | undefined);
  if (strings.length === 0) return textOf(v);
  const en = strings.find((s) => /^en/i.test(attr(s, "lang")));
  return textOf(en ?? strings[0]);
}

const MOVE_ON = ["Passed", "Completed", "CompletedAndPassed", "CompletedOrPassed", "NotApplicable"];
const isAbsolute = (u: string) => /^https?:\/\//i.test(u);
const IRI_LIKE = /^[a-z][a-z0-9+.-]*:\S+$/i;

/** Where a package starts: a page inside it (which must exist), or a secure address elsewhere. */
function startPage(
  url: string,
  files: Set<string>,
): { ok: true; launch: string; external: boolean } | { ok: false; reason: string } {
  if (!url) return { ok: false, reason: "The package doesn't say which page starts it." };
  if (isAbsolute(url)) {
    if (!/^https:\/\//i.test(url))
      return {
        ok: false,
        reason: "The package's start page is on another website without a secure (https) address.",
      };
    return { ok: true, launch: url.slice(0, 2000), external: true };
  }
  const [path, query] = [
    url.split(/[?#]/)[0] ?? "",
    url.includes("?") ? url.slice(url.indexOf("?") + 1) : "",
  ];
  const joined = joinPath(path);
  if (!files.has(joined))
    return { ok: false, reason: `The package's start page (${joined}) is missing from the .zip.` };
  return { ok: true, launch: joined + (query ? `?${query}` : ""), external: false };
}

/** Reads a cmi5 course structure (cmi5.xml): one course with one assignable unit for now. */
export function readCmi5(xml: string, files: Set<string>): ReadResult {
  const doc = parseXml(xml);
  const root = doc ? (child(doc, "courseStructure") as Node | undefined) : undefined;
  if (!root || typeof root !== "object")
    return { ok: false, reason: "The package's cmi5.xml could not be read as a cmi5 course structure." };
  const course = (child(root, "course") ?? {}) as Node;
  const aus: Node[] = [];
  const walk = (n: Node) => {
    aus.push(...asArray(child(n, "au") as Node | Node[] | undefined));
    for (const b of asArray(child(n, "block") as Node | Node[] | undefined)) walk(b);
  };
  walk(root);
  if (aus.length === 0)
    return { ok: false, reason: "The cmi5 course structure has no assignable unit (au) to launch." };
  if (aus.length > 1)
    return {
      ok: false,
      reason: `This cmi5 course has ${aus.length} separately tracked parts. Courses with several parts arrive in phase 2; for now, export it as a single part.`,
    };
  const au = aus[0] as Node;
  const auId = attr(au, "id");
  const courseId = attr(course, "id");
  if (!IRI_LIKE.test(auId) || !IRI_LIKE.test(courseId))
    return {
      ok: false,
      reason: "The cmi5 course and its unit each need an id that is an IRI (such as a web address).",
    };
  const moveOn = attr(au, "moveOn") || "NotApplicable";
  if (!MOVE_ON.includes(moveOn))
    return { ok: false, reason: `The unit's moveOn value (${moveOn}) isn't one cmi5 allows.` };
  const launchMethod = attr(au, "launchMethod") || "AnyWindow";
  if (launchMethod !== "AnyWindow" && launchMethod !== "OwnWindow")
    return { ok: false, reason: `The unit's launchMethod value (${launchMethod}) isn't one cmi5 allows.` };
  const ms = attr(au, "masteryScore");
  const mastery = ms === "" ? null : Number(ms);
  if (mastery !== null && !(Number.isFinite(mastery) && mastery >= 0 && mastery <= 1))
    return { ok: false, reason: "The unit's masteryScore must be a number from 0 to 1." };
  const start = startPage(textOf(child(au, "url")), files);
  if (!start.ok) return start;
  return {
    ok: true,
    info: {
      version: "cmi5",
      title: (langText(child(au, "title")) || langText(child(course, "title")) || "cmi5 course").slice(
        0,
        200,
      ),
      launch: start.launch,
      masteryScore: mastery === null ? null : Math.round(mastery * 10000) / 100,
      launchData: textOf(child(au, "launchParameters")).slice(0, 4096),
      completionThreshold: null,
      maxTimeAllowed: "",
      timeLimitAction: "",
      xapi: {
        courseId: courseId.slice(0, 500),
        auId: auId.slice(0, 500),
        moveOn,
        launchMethod,
        entitlementKey: textOf(child(au, "entitlementKey")).slice(0, 500),
        activityType: attr(au, "activityType").slice(0, 500),
        external: start.external,
      },
    },
  };
}

/** Reads an xAPI package (tincan.xml): the activity it launches. */
export function readTincan(xml: string, files: Set<string>): ReadResult {
  const doc = parseXml(xml);
  const root = doc ? (child(doc, "tincan") as Node | undefined) : undefined;
  if (!root || typeof root !== "object")
    return { ok: false, reason: "The package's tincan.xml could not be read as an xAPI package." };
  const activities = asArray(
    child((child(root, "activities") ?? {}) as Node, "activity") as Node | Node[] | undefined,
  );
  const launchable = activities.filter((a) => textOf(child(a, "launch")) || langText(child(a, "launch")));
  const act = launchable[0];
  if (!act)
    return { ok: false, reason: "The xAPI package's tincan.xml has no activity with a page to launch." };
  const id = attr(act, "id");
  if (!IRI_LIKE.test(id))
    return {
      ok: false,
      reason: "The xAPI package's activity needs an id that is an IRI (such as a web address).",
    };
  const start = startPage(textOf(child(act, "launch")) || langText(child(act, "launch")), files);
  if (!start.ok) return start;
  return {
    ok: true,
    info: {
      version: "xapi",
      title: (langText(child(act, "name")) || "xAPI course").slice(0, 200),
      launch: start.launch,
      masteryScore: null,
      launchData: "",
      completionThreshold: null,
      maxTimeAllowed: "",
      timeLimitAction: "",
      xapi: {
        courseId: id.slice(0, 500),
        auId: id.slice(0, 500),
        moveOn: "CompletedOrPassed",
        launchMethod: "AnyWindow",
        entitlementKey: "",
        activityType: attr(act, "type").slice(0, 500),
        external: start.external,
      },
    },
  };
}
