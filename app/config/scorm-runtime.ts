/**
 * The SCORM runtime: the API object a package talks to (SCORM 1.2 `API` and SCORM 2004 `API_1484_11`),
 * with the full data model of both versions, their error codes and value checks.
 *
 * `scormApi` and `scormBridge` are self-contained: they use nothing from outside their own bodies, because
 * the content address serves them to the browser as source text (see `app/server/content.server.ts`).
 * Do not make them use imports or anything declared elsewhere in this file.
 */

export type ScormData = Record<string, string>;

export interface ApiInit {
  version: "1.2" | "2004";
  /** Values saved from this attempt so far (empty for a new attempt). */
  data: ScormData;
  learnerId: string;
  /** "Surname, Given" for SCORM 1.2; display name for 2004. */
  learnerName: string;
  entry: "ab-initio" | "resume" | "";
  credit: "credit" | "no-credit";
  mode: "normal" | "browse" | "review";
  launchData: string;
  /** 0 to 100, or null when no pass mark applies. */
  masteryScore: number | null;
  completionThreshold: number | null;
  maxTimeAllowed: string;
  timeLimitAction: string;
  /** Time spent in earlier sessions of this attempt, in seconds. */
  totalSeconds: number;
}

export interface ApiHost {
  /** Called on Commit and Terminate (or Finish) with every value so far. */
  save(data: ScormData, info: { terminated: boolean; exit: string; navRequest: string }): void;
  /** Called when a value is refused, so problems are never silent. */
  refused?(element: string, code: number, value: string): void;
}

export interface ScormApiObject {
  [method: string]: (...args: string[]) => string;
}

/** Builds the API object for one launch. Self-contained: see the note at the top of this file. */
export function scormApi(
  init: ApiInit,
  host: ApiHost,
): { api: ScormApiObject; data: () => ScormData; state: () => string } {
  const v12 = init.version === "1.2";
  const data: ScormData = { ...init.data };
  let state = "new"; // new, running, ended
  let lastError = 0;
  let diagnostic = "";

  // ---- Value checks ----
  const MAX_SUSPEND = 256_000;
  const isDecimal = (s: string) => /^-?\d+(\.\d+)?$/.test(s) || /^-?\.\d+$/.test(s);
  const isReal = (s: string) =>
    /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(s) && Number.isFinite(Number(s));
  const isTimespan12 = (s: string) => /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/.test(s);
  const isTime12 = (s: string) => /^\d{2}:\d{2}:\d{2}(\.\d{1,2})?$/.test(s);
  const isTime2004 = (s: string) =>
    /^\d{4}(-\d{2}(-\d{2}(T\d{2}(:\d{2}(:\d{2}(\.\d{1,2})?)?)?(Z|[+-]\d{2}(:\d{2})?)?)?)?)?$/.test(s);
  const isInterval = (s: string) =>
    /^P(?!$)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d{1,2})?S)?)?$/.test(s);

  type Check = (s: string) => "" | "type" | "range";
  const str =
    (max: number): Check =>
    (s) =>
      s.length <= max ? "" : "type";
  const vocab =
    (...words: string[]): Check =>
    (s) =>
      words.includes(s) ? "" : "type";
  const decimal: Check = (s) => (s === "" || isDecimal(s) ? "" : "type");
  const real =
    (min?: number, max?: number): Check =>
    (s) => {
      if (!isReal(s)) return "type";
      const n = Number(s);
      if ((min !== undefined && n < min) || (max !== undefined && n > max)) return "range";
      return "";
    };
  const integer =
    (min: number, max: number): Check =>
    (s) => {
      if (!/^-?\d+$/.test(s)) return "type";
      const n = Number(s);
      return n < min || n > max ? (v12 ? "type" : "range") : "";
    };
  const id12: Check = (s) => (s.length > 0 && s.length <= 255 && !/\s/.test(s) ? "" : "type");
  const longId: Check = (s) => (s.length > 0 && s.length <= 4000 ? "" : "type");
  const result12: Check = (s) =>
    ["correct", "wrong", "unanticipated", "neutral"].includes(s) || isDecimal(s) ? "" : "type";
  const result2004: Check = (s) =>
    ["correct", "incorrect", "unanticipated", "neutral"].includes(s) || isReal(s) ? "" : "type";
  const navRequest: Check = (s) =>
    ["continue", "previous", "exit", "exitAll", "abandon", "abandonAll", "suspendAll", "_none_"].includes(
      s,
    ) || /^\{target=[^}]+\}(choice|jump)$/.test(s)
      ? ""
      : "type";

  // ---- The data model ----
  // Each element (array positions written as "n") is read-only (r), write-only (w) or both (rw).
  type Rule = { a: "r" | "w" | "rw"; check?: Check; needs?: string; set?: boolean };
  const rw = (check: Check, needs?: string): Rule => ({ a: "rw", check, needs });
  const wo = (check: Check, needs?: string): Rule => ({ a: "w", check, needs });
  const ro: Rule = { a: "r" };

  const children: Record<string, string> = v12
    ? {
        "cmi.core":
          "student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time",
        "cmi.core.score": "raw,min,max",
        "cmi.objectives": "id,score,status",
        "cmi.objectives.n.score": "raw,min,max",
        "cmi.student_data": "mastery_score,max_time_allowed,time_limit_action",
        "cmi.student_preference": "audio,language,speed,text",
        "cmi.interactions":
          "id,objectives,time,type,correct_responses,weighting,student_response,result,latency",
      }
    : {
        "cmi.comments_from_learner": "comment,location,timestamp",
        "cmi.comments_from_lms": "comment,location,timestamp",
        "cmi.interactions":
          "id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description",
        "cmi.learner_preference": "audio_level,language,delivery_speed,audio_captioning",
        "cmi.objectives": "id,score,success_status,completion_status,progress_measure,description",
        "cmi.objectives.n.score": "scaled,raw,min,max",
        "cmi.score": "scaled,raw,min,max",
        "adl.data": "id,store",
      };
  const arrays = v12
    ? [
        "cmi.objectives",
        "cmi.interactions",
        "cmi.interactions.n.objectives",
        "cmi.interactions.n.correct_responses",
      ]
    : [
        "cmi.comments_from_learner",
        "cmi.comments_from_lms",
        "cmi.interactions",
        "cmi.interactions.n.objectives",
        "cmi.interactions.n.correct_responses",
        "cmi.objectives",
        "adl.data",
      ];
  const status12 = vocab("passed", "completed", "failed", "incomplete", "browsed");
  const rules: Record<string, Rule> = v12
    ? {
        "cmi._version": ro,
        "cmi.core.student_id": ro,
        "cmi.core.student_name": ro,
        "cmi.core.lesson_location": rw(str(255)),
        "cmi.core.credit": ro,
        "cmi.core.lesson_status": rw(status12),
        "cmi.core.entry": ro,
        "cmi.core.score.raw": rw(decimal),
        "cmi.core.score.min": rw(decimal),
        "cmi.core.score.max": rw(decimal),
        "cmi.core.total_time": ro,
        "cmi.core.lesson_mode": ro,
        "cmi.core.exit": wo(vocab("time-out", "suspend", "logout", "")),
        "cmi.core.session_time": wo((s) => (isTimespan12(s) ? "" : "type")),
        // SCORM 1.2 promises 4,096 characters; Kanati LMS keeps far more, so long saved progress is never cut off.
        "cmi.suspend_data": rw(str(MAX_SUSPEND)),
        "cmi.launch_data": ro,
        "cmi.comments": rw(str(4096)),
        "cmi.comments_from_lms": ro,
        "cmi.objectives.n.id": rw(id12),
        "cmi.objectives.n.score.raw": rw(decimal),
        "cmi.objectives.n.score.min": rw(decimal),
        "cmi.objectives.n.score.max": rw(decimal),
        "cmi.objectives.n.status": rw(
          vocab("passed", "completed", "failed", "incomplete", "browsed", "not attempted"),
        ),
        "cmi.student_data.mastery_score": ro,
        "cmi.student_data.max_time_allowed": ro,
        "cmi.student_data.time_limit_action": ro,
        "cmi.student_preference.audio": rw(integer(-1, 100)),
        "cmi.student_preference.language": rw(str(255)),
        "cmi.student_preference.speed": rw(integer(-100, 100)),
        "cmi.student_preference.text": rw(integer(-1, 1)),
        "cmi.interactions.n.id": wo(id12),
        "cmi.interactions.n.objectives.n.id": wo(id12),
        "cmi.interactions.n.time": wo((s) => (isTime12(s) ? "" : "type")),
        "cmi.interactions.n.type": wo(
          vocab(
            "true-false",
            "choice",
            "fill-in",
            "matching",
            "performance",
            "sequencing",
            "likert",
            "numeric",
          ),
        ),
        "cmi.interactions.n.correct_responses.n.pattern": wo(str(4096)),
        "cmi.interactions.n.weighting": wo(decimal),
        "cmi.interactions.n.student_response": wo(str(4096)),
        "cmi.interactions.n.result": wo(result12),
        "cmi.interactions.n.latency": wo((s) => (isTimespan12(s) ? "" : "type")),
      }
    : {
        "cmi._version": ro,
        "cmi.comments_from_learner.n.comment": rw(str(4000)),
        "cmi.comments_from_learner.n.location": rw(str(250)),
        "cmi.comments_from_learner.n.timestamp": rw((s) => (isTime2004(s) ? "" : "type")),
        "cmi.comments_from_lms.n.comment": ro,
        "cmi.comments_from_lms.n.location": ro,
        "cmi.comments_from_lms.n.timestamp": ro,
        "cmi.completion_status": rw(vocab("completed", "incomplete", "not attempted", "unknown")),
        "cmi.completion_threshold": ro,
        "cmi.credit": ro,
        "cmi.entry": ro,
        "cmi.exit": wo(vocab("time-out", "suspend", "logout", "normal", "")),
        "cmi.interactions.n.id": rw(longId),
        "cmi.interactions.n.type": rw(
          vocab(
            "true-false",
            "choice",
            "fill-in",
            "long-fill-in",
            "matching",
            "performance",
            "sequencing",
            "likert",
            "numeric",
            "other",
          ),
          "cmi.interactions.n.id",
        ),
        "cmi.interactions.n.objectives.n.id": rw(longId, "cmi.interactions.n.id"),
        "cmi.interactions.n.timestamp": rw((s) => (isTime2004(s) ? "" : "type"), "cmi.interactions.n.id"),
        "cmi.interactions.n.correct_responses.n.pattern": rw(str(8000), "cmi.interactions.n.type"),
        "cmi.interactions.n.weighting": rw(real(), "cmi.interactions.n.id"),
        "cmi.interactions.n.learner_response": rw(str(8000), "cmi.interactions.n.type"),
        "cmi.interactions.n.result": rw(result2004, "cmi.interactions.n.id"),
        "cmi.interactions.n.latency": rw((s) => (isInterval(s) ? "" : "type"), "cmi.interactions.n.id"),
        "cmi.interactions.n.description": rw(str(250), "cmi.interactions.n.id"),
        "cmi.launch_data": ro,
        "cmi.learner_id": ro,
        "cmi.learner_name": ro,
        "cmi.learner_preference.audio_level": rw(real(0)),
        "cmi.learner_preference.language": rw(str(250)),
        "cmi.learner_preference.delivery_speed": rw(real(0)),
        "cmi.learner_preference.audio_captioning": rw(vocab("-1", "0", "1")),
        "cmi.location": rw(str(1000)),
        "cmi.max_time_allowed": ro,
        "cmi.mode": ro,
        "cmi.objectives.n.id": rw(longId),
        "cmi.objectives.n.score.scaled": rw(real(-1, 1), "cmi.objectives.n.id"),
        "cmi.objectives.n.score.raw": rw(real(), "cmi.objectives.n.id"),
        "cmi.objectives.n.score.min": rw(real(), "cmi.objectives.n.id"),
        "cmi.objectives.n.score.max": rw(real(), "cmi.objectives.n.id"),
        "cmi.objectives.n.success_status": rw(vocab("passed", "failed", "unknown"), "cmi.objectives.n.id"),
        "cmi.objectives.n.completion_status": rw(
          vocab("completed", "incomplete", "not attempted", "unknown"),
          "cmi.objectives.n.id",
        ),
        "cmi.objectives.n.progress_measure": rw(real(0, 1), "cmi.objectives.n.id"),
        "cmi.objectives.n.description": rw(str(250), "cmi.objectives.n.id"),
        "cmi.progress_measure": rw(real(0, 1)),
        "cmi.scaled_passing_score": ro,
        "cmi.score.scaled": rw(real(-1, 1)),
        "cmi.score.raw": rw(real()),
        "cmi.score.min": rw(real()),
        "cmi.score.max": rw(real()),
        "cmi.session_time": wo((s) => (isInterval(s) ? "" : "type")),
        "cmi.success_status": rw(vocab("passed", "failed", "unknown")),
        "cmi.suspend_data": rw(str(MAX_SUSPEND)),
        "cmi.time_limit_action": ro,
        "cmi.total_time": ro,
        "adl.nav.request": rw(navRequest),
        "adl.nav.request_valid.continue": ro,
        "adl.nav.request_valid.previous": ro,
        "adl.data.n.id": ro,
        "adl.data.n.store": ro,
      };

  // ---- Values the LMS supplies ----
  const pad = (n: number, w: number) => String(Math.floor(n)).padStart(w, "0");
  const timespan12 = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${pad(Math.min(h, 9999), 4)}:${pad(m, 2)}:${s.toFixed(2).padStart(5, "0")}`;
  };
  const interval = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.round((secs % 60) * 100) / 100;
    return `PT${h}H${m}M${s}S`;
  };
  const supplied: ScormData = v12
    ? {
        "cmi._version": "3.4",
        "cmi.core.student_id": init.learnerId,
        "cmi.core.student_name": init.learnerName,
        "cmi.core.credit": init.credit,
        "cmi.core.entry": init.entry,
        "cmi.core.total_time": timespan12(init.totalSeconds),
        "cmi.core.lesson_mode": init.mode,
        "cmi.launch_data": init.launchData,
        "cmi.comments_from_lms": "",
        "cmi.student_data.mastery_score": init.masteryScore === null ? "" : String(init.masteryScore),
        "cmi.student_data.max_time_allowed": init.maxTimeAllowed,
        "cmi.student_data.time_limit_action": init.timeLimitAction,
      }
    : {
        "cmi._version": "1.0",
        "cmi.credit": init.credit,
        "cmi.entry": init.entry,
        "cmi.learner_id": init.learnerId,
        "cmi.learner_name": init.learnerName,
        "cmi.mode": init.mode,
        "cmi.total_time": interval(init.totalSeconds),
        "cmi.time_limit_action": init.timeLimitAction || "continue,no message",
        "adl.nav.request_valid.continue": "unknown",
        "adl.nav.request_valid.previous": "unknown",
      };
  if (!v12) {
    if (init.launchData) supplied["cmi.launch_data"] = init.launchData;
    if (init.masteryScore !== null) supplied["cmi.scaled_passing_score"] = String(init.masteryScore / 100);
    if (init.completionThreshold !== null)
      supplied["cmi.completion_threshold"] = String(init.completionThreshold);
    if (init.maxTimeAllowed) supplied["cmi.max_time_allowed"] = init.maxTimeAllowed;
  }
  // Starting values for elements the package can change.
  const defaults: ScormData = v12
    ? {
        "cmi.core.lesson_location": "",
        "cmi.core.lesson_status": "not attempted",
        "cmi.core.score.raw": "",
        "cmi.core.score.min": "",
        "cmi.core.score.max": "",
        "cmi.suspend_data": "",
        "cmi.comments": "",
        "cmi.student_preference.audio": "0",
        "cmi.student_preference.language": "",
        "cmi.student_preference.speed": "0",
        "cmi.student_preference.text": "0",
      }
    : {
        "cmi.completion_status": "unknown",
        "cmi.success_status": "unknown",
        "cmi.learner_preference.audio_level": "1",
        "cmi.learner_preference.language": "",
        "cmi.learner_preference.delivery_speed": "1",
        "cmi.learner_preference.audio_captioning": "0",
        "adl.nav.request": "_none_",
      };
  for (const [k, val] of Object.entries(defaults)) if (!(k in data)) data[k] = val;

  // ---- Errors ----
  const messages: Record<number, string> = v12
    ? {
        0: "No error",
        101: "General exception",
        201: "Invalid argument error",
        202: "Element cannot have children",
        203: "Element not an array - cannot have count",
        301: "Not initialized",
        401: "Not implemented error",
        402: "Invalid set value, element is a keyword",
        403: "Element is read only",
        404: "Element is write only",
        405: "Incorrect data type",
      }
    : {
        0: "No error",
        101: "General exception",
        102: "General initialization failure",
        103: "Already initialized",
        104: "Content instance terminated",
        111: "General termination failure",
        112: "Termination before initialization",
        113: "Termination after termination",
        122: "Retrieve data before initialization",
        123: "Retrieve data after termination",
        132: "Store data before initialization",
        133: "Store data after termination",
        142: "Commit before initialization",
        143: "Commit after termination",
        201: "General argument error",
        301: "General get failure",
        351: "General set failure",
        391: "General commit failure",
        401: "Undefined data model element",
        402: "Unimplemented data model element",
        403: "Data model element value not initialized",
        404: "Data model element is read only",
        405: "Data model element is write only",
        406: "Data model element type mismatch",
        407: "Data model element value out of range",
        408: "Data model dependency not established",
      };
  const fail = (code: number, why = "", ret = "false") => {
    lastError = code;
    diagnostic = why;
    return ret;
  };
  const ok = (ret = "true") => {
    lastError = 0;
    diagnostic = "";
    return ret;
  };

  // ---- Arrays ----
  /** "cmi.interactions.3.objectives.1.id" becomes "cmi.interactions.n.objectives.n.id". */
  const shape = (el: string) => el.replace(/\.\d+(?=\.|$)/g, ".n");
  const countOf = (prefix: string) => {
    let n = 0;
    const start = `${prefix}.`;
    for (const k of Object.keys(data)) {
      if (!k.startsWith(start)) continue;
      const i = Number(k.slice(start.length).split(".")[0]);
      if (Number.isInteger(i) && i + 1 > n) n = i + 1;
    }
    if (prefix === "cmi.comments_from_lms" || prefix === "adl.data") return 0;
    return n;
  };
  /** For "cmi.interactions.2.id", checks every array position is no more than one past the end. */
  const positionsOk = (el: string) => {
    const parts = el.split(".");
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i] as string;
      if (!/^\d+$/.test(p)) continue;
      const prefix = parts.slice(0, i).join(".");
      if (Number(p) > countOf(prefix)) return false;
    }
    return true;
  };
  const sameItem = (el: string, needs: string) => {
    // Turns "cmi.interactions.n.id" into "cmi.interactions.2.id" using el's positions.
    const nums = el.match(/\.\d+(?=\.|$)/g) ?? [];
    let i = 0;
    return needs.replace(/\.n(?=\.|$)/g, () => nums[i++] ?? ".0");
  };

  // ---- 2004 evaluated statuses ----
  const evaluated = (el: string): string | undefined => {
    if (v12) return undefined;
    if (el === "cmi.completion_status" && init.completionThreshold !== null) {
      const p = data["cmi.progress_measure"];
      if (p !== undefined) return Number(p) >= init.completionThreshold ? "completed" : "incomplete";
      return "unknown";
    }
    if (el === "cmi.success_status" && init.masteryScore !== null) {
      const s = data["cmi.score.scaled"];
      if (s !== undefined) return Number(s) >= init.masteryScore / 100 ? "passed" : "failed";
      return "unknown";
    }
    return undefined;
  };

  // ---- Reading and writing ----
  const getValue = (el: string): string => {
    if (v12 ? state !== "running" : state === "new") return fail(v12 ? 301 : 122, "", "");
    if (!v12 && state === "ended") return fail(123, "", "");
    if (el === "") return fail(v12 ? 201 : 301, "No element named.", "");
    const s = shape(el);
    if (s.endsWith("._children")) {
      const base = s.slice(0, -"._children".length);
      if (children[base] !== undefined) return ok(children[base]);
      return fail(v12 ? (rules[base] || base in children ? 202 : 201) : 301, `${base} has no children.`, "");
    }
    if (s.endsWith("._count")) {
      const base = el.slice(0, -"._count".length);
      if (arrays.includes(shape(base))) return ok(String(countOf(base)));
      return fail(v12 ? 203 : 301, `${base} is not a list.`, "");
    }
    if (s === "cmi._version") return ok(supplied[s] ?? "");
    if (!v12 && s.startsWith("adl.nav.request_valid.")) {
      if (s === "adl.nav.request_valid.continue" || s === "adl.nav.request_valid.previous")
        return ok("unknown");
      if (/^adl\.nav\.request_valid\.(choice|jump)\.\{target=[^}]+\}$/.test(el)) return ok("unknown");
      return fail(401, "", "");
    }
    const rule = rules[s];
    if (!rule) return fail(v12 ? 201 : 401, `${el} is not part of the SCORM ${init.version} data model.`, "");
    if (rule.a === "w") return fail(v12 ? 404 : 405, `${el} can be written but not read.`, "");
    // A value inside a list needs that list entry to exist.
    const entry = /^(.*\.\d+)(?:\.|$)/.exec(el)?.[1];
    if (entry && !Object.keys(data).some((k) => k.startsWith(`${entry}.`)))
      return fail(v12 ? 201 : 301, `${el}: there is no such entry in the list.`, "");
    const e = evaluated(s);
    if (e !== undefined) return ok(e);
    if (el in supplied) return ok(supplied[el] as string);
    if (el in data) return ok(data[el] as string);
    if (v12) return ok("");
    return fail(403, `${el} has no value yet.`, "");
  };

  const setValue = (el: string, raw: string): string => {
    const value = String(raw);
    if (v12 ? state !== "running" : state === "new") return fail(v12 ? 301 : 132);
    if (!v12 && state === "ended") return fail(133);
    if (el === "") return fail(v12 ? 201 : 351, "No element named.");
    const s = shape(el);
    if (s.endsWith("._children") || s.endsWith("._count") || s === "cmi._version")
      return fail(v12 ? 402 : 404, `${el} is a keyword and cannot be set.`);
    if (!v12 && s.startsWith("adl.nav.request_valid.")) return fail(404, `${el} is read only.`);
    const rule = rules[s];
    if (!rule) return fail(v12 ? 201 : 401, `${el} is not part of the SCORM ${init.version} data model.`);
    if (rule.a === "r") {
      host.refused?.(el, v12 ? 403 : 404, value);
      return fail(v12 ? 403 : 404, `${el} is read only.`);
    }
    if (!positionsOk(el)) return fail(v12 ? 201 : 351, `${el}: positions must be filled in order.`);
    if (!v12 && rule.needs) {
      const needed = sameItem(el, rule.needs);
      if (!(needed in data)) return fail(408, `Set ${needed} first.`);
    }
    if (v12 && s === "cmi.core.lesson_status" && value === "not attempted")
      return fail(405, "The status cannot be set back to not attempted.");
    const problem = rule.check?.(value) ?? "";
    if (problem) {
      const code = v12 ? 405 : problem === "range" ? 407 : 406;
      host.refused?.(el, code, value.slice(0, 200));
      return fail(code, `${el} cannot be "${value.slice(0, 80)}".`);
    }
    if (!v12 && /^cmi\.objectives\.\d+\.id$/.test(el) && el in data && data[el] !== value)
      return fail(351, "An objective's id cannot be changed once set.");
    data[el] = value;
    return ok();
  };

  const exitValue = () => (v12 ? data["cmi.core.exit"] : data["cmi.exit"]) ?? "";
  const save = (terminated: boolean) =>
    host.save(
      { ...data },
      { terminated, exit: exitValue(), navRequest: v12 ? "" : (data["adl.nav.request"] ?? "_none_") },
    );

  const initialize = (arg: string) => {
    if (arg !== "" && arg !== undefined) return fail(201, "Initialize takes an empty string.");
    if (v12 && state === "running") return fail(101, "Already initialised.");
    if (!v12 && state === "running") return fail(103);
    if (!v12 && state === "ended") return fail(104);
    if (v12 && state === "ended") return fail(101, "This session has finished.");
    state = "running";
    return ok();
  };
  const terminate = (arg: string) => {
    if (arg !== "" && arg !== undefined) return fail(201, "Terminate takes an empty string.");
    if (state === "new") return fail(v12 ? 301 : 112);
    if (state === "ended") return fail(v12 ? 301 : 113);
    state = "ended";
    save(true);
    return ok();
  };
  const commit = (arg: string) => {
    if (arg !== "" && arg !== undefined) return fail(201, "Commit takes an empty string.");
    if (state === "new") return fail(v12 ? 301 : 142);
    if (state === "ended") return fail(v12 ? 301 : 143);
    save(false);
    return ok();
  };
  const lastErr = () => String(lastError);
  const errorString = (code: string) => messages[Number(code)] ?? "";
  const diag = (code: string) =>
    code === "" || Number(code) === lastError ? diagnostic : (messages[Number(code)] ?? "");

  const api: ScormApiObject = v12
    ? {
        LMSInitialize: initialize,
        LMSFinish: terminate,
        LMSGetValue: getValue,
        LMSSetValue: setValue,
        LMSCommit: commit,
        LMSGetLastError: lastErr,
        LMSGetErrorString: errorString,
        LMSGetDiagnostic: diag,
      }
    : {
        Initialize: initialize,
        Terminate: terminate,
        GetValue: getValue,
        SetValue: setValue,
        Commit: commit,
        GetLastError: lastErr,
        GetErrorString: errorString,
        GetDiagnostic: diag,
      };
  return { api, data: () => ({ ...data }), state: () => state };
}

/**
 * Runs on the content address, in the page that holds a package. Asks the course home (on the site's
 * own address) how to start, offers the API to the package, and passes every save back by message.
 * Self-contained: see the note at the top of this file.
 */
export function scormBridge(
  win: {
    parent: { postMessage(message: unknown, targetOrigin: string): void };
    addEventListener(type: string, listener: (event: { origin: string; data: unknown }) => void): void;
    document: {
      createElement(tag: string): { setAttribute(n: string, v: string): void; src: string; title: string };
      body: { appendChild(node: unknown): void };
    };
    location: { href: string };
    [name: string]: unknown;
  },
  config: { parentOrigin: string; packageRoot: string },
): void {
  let running: ReturnType<typeof scormApi> | null = null;
  const post = (message: unknown) => win.parent.postMessage(message, config.parentOrigin);
  win.addEventListener("message", (event) => {
    if (event.origin !== config.parentOrigin) return;
    const msg = event.data as { type?: string; init?: ApiInit; launch?: string };
    if (msg?.type !== "scorm:start" || running || !msg.init || typeof msg.launch !== "string") return;
    running = scormApi(msg.init, {
      save(data, info) {
        post({ type: "scorm:save", data, ...info });
      },
      refused(element, code, value) {
        post({ type: "scorm:refused", element, code, value });
      },
    });
    if (msg.init.version === "1.2") win.API = running.api;
    else win.API_1484_11 = running.api;
    // The start page must be inside this package.
    const url = new URL(msg.launch, config.packageRoot);
    if (!url.href.startsWith(config.packageRoot)) return;
    const frame = win.document.createElement("iframe");
    frame.title = "Course package";
    frame.setAttribute("allow", "autoplay; fullscreen");
    frame.setAttribute("allowfullscreen", "");
    frame.src = url.href;
    win.document.body.appendChild(frame);
  });
  // If the page closes before the package says it has finished, keep what it has saved so far.
  win.addEventListener("pagehide", () => {
    if (running && running.state() === "running")
      post({
        type: "scorm:save",
        data: running.data(),
        terminated: false,
        exit: "",
        navRequest: "",
        unloaded: true,
      });
  });
  post({ type: "scorm:ready" });
}

export interface AttemptSummary {
  completion: "completed" | "incomplete" | "not attempted" | "unknown";
  success: "passed" | "failed" | "unknown";
  /** Score as a percentage, if the package reported one. */
  scorePercent: number | null;
  /** Time in this session, in seconds. */
  sessionSeconds: number;
  /** True when the package was left to be resumed later. */
  suspended: boolean;
}

/** Seconds in a SCORM 1.2 timespan (HHHH:MM:SS.SS) or a SCORM 2004 interval (PT1H2M3S). */
export function secondsOf(value: string | undefined): number {
  if (!value) return 0;
  const t = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value);
  if (t) return Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
  const p = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(
    value,
  );
  if (!p) return 0;
  const [, y, mo, d, h, mi, s] = p.map((x) => Number(x ?? 0));
  return (
    (y ?? 0) * 31_536_000 +
    (mo ?? 0) * 2_592_000 +
    (d ?? 0) * 86_400 +
    (h ?? 0) * 3600 +
    (mi ?? 0) * 60 +
    (s ?? 0)
  );
}

/**
 * What an attempt's saved values mean: completion and pass or fail kept separately (SCORM 1.2's single
 * status is mapped to both), score as a percentage, and whether the package expects to be resumed.
 * `passMark` (0 to 100), when set, decides pass or fail from the score instead of the package.
 */
export function summarise(
  version: "1.2" | "2004",
  data: ScormData,
  options: { passMark: number | null; completionThreshold?: number | null; masteryScore?: number | null },
): AttemptSummary {
  const num = (k: string) => {
    const v = data[k];
    return v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
  };
  let completion: AttemptSummary["completion"] = "unknown";
  let success: AttemptSummary["success"] = "unknown";
  let scorePercent: number | null = null;
  if (version === "1.2") {
    const status = data["cmi.core.lesson_status"] ?? "not attempted";
    completion =
      status === "passed" || status === "completed" || status === "failed"
        ? "completed"
        : status === "not attempted"
          ? "not attempted"
          : "incomplete";
    success = status === "passed" ? "passed" : status === "failed" ? "failed" : "unknown";
    const raw = num("cmi.core.score.raw");
    const min = num("cmi.core.score.min") ?? 0;
    const max = num("cmi.core.score.max") ?? 100;
    if (raw !== null) scorePercent = max > min ? ((raw - min) / (max - min)) * 100 : raw;
  } else {
    completion = (data["cmi.completion_status"] as AttemptSummary["completion"]) ?? "unknown";
    success = (data["cmi.success_status"] as AttemptSummary["success"]) ?? "unknown";
    const progress = num("cmi.progress_measure");
    if (options.completionThreshold != null && progress !== null)
      completion = progress >= options.completionThreshold ? "completed" : "incomplete";
    const scaled = num("cmi.score.scaled");
    const raw = num("cmi.score.raw");
    const min = num("cmi.score.min");
    const max = num("cmi.score.max");
    if (scaled !== null) scorePercent = scaled * 100;
    else if (raw !== null && max !== null && max > (min ?? 0))
      scorePercent = ((raw - (min ?? 0)) / (max - (min ?? 0))) * 100;
    if (options.masteryScore != null && scaled !== null)
      success = scaled * 100 >= options.masteryScore ? "passed" : "failed";
  }
  if (scorePercent !== null)
    scorePercent = Math.round(Math.max(-100, Math.min(100, scorePercent)) * 100) / 100;
  if (options.passMark !== null && scorePercent !== null)
    success = scorePercent >= options.passMark ? "passed" : "failed";
  const exit = (version === "1.2" ? data["cmi.core.exit"] : data["cmi.exit"]) ?? "";
  const sessionSeconds = secondsOf(
    version === "1.2" ? data["cmi.core.session_time"] : data["cmi.session_time"],
  );
  // An attempt is over only when the package says so and it has reached an outcome; anything else is kept
  // open to be resumed, so progress is never lost because a package left the exit value empty.
  const finishedExit =
    exit === "normal" ||
    exit === "logout" ||
    exit === "time-out" ||
    (exit === "" && completion === "completed");
  return {
    completion,
    success,
    scorePercent,
    sessionSeconds,
    suspended: exit === "suspend" || !finishedExit,
  };
}
