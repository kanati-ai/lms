import { strToU8, zipSync } from "fflate";

/**
 * Small SCORM test packages, built in code so no third-party course content is used.
 * The test page finds the API, starts, shows what it was given, and has buttons that exercise
 * every part of the data model.
 */

const manifest12 = (title: string) => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="test-12" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="org1">
    <organization identifier="org1">
      <title>${title}</title>
      <item identifier="item1" identifierref="res1">
        <title>${title}</title>
        <adlcp:masteryscore>70</adlcp:masteryscore>
        <adlcp:datafromlms>launch-data-12</adlcp:datafromlms>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res1" type="webcontent" adlcp:scormtype="sco" href="content/index.html">
      <file href="content/index.html"/>
    </resource>
  </resources>
</manifest>`;

const manifest2004 = (title: string) => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="test-2004" version="1"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss">
  <metadata><schema>ADL SCORM</schema><schemaversion>2004 4th Edition</schemaversion></metadata>
  <organizations default="org1">
    <organization identifier="org1">
      <title>${title}</title>
      <item identifier="item1" identifierref="res1">
        <title>${title}</title>
        <adlcp:dataFromLMS>launch-data-2004</adlcp:dataFromLMS>
        <imsss:sequencing>
          <imsss:objectives>
            <imsss:primaryObjective objectiveID="primary" satisfiedByMeasure="true">
              <imsss:minNormalizedMeasure>0.7</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res1" type="webcontent" adlcp:scormType="sco" xml:base="content/" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
</manifest>`;

/** Valid values for every element a package can write, per version. */
export const WRITABLE: Record<"1.2" | "2004", [string, string][]> = {
  "1.2": [
    ["cmi.core.lesson_location", "page-2"],
    ["cmi.core.lesson_status", "incomplete"],
    ["cmi.core.score.raw", "50"],
    ["cmi.core.score.min", "0"],
    ["cmi.core.score.max", "100"],
    ["cmi.core.exit", "suspend"],
    ["cmi.core.session_time", "0000:01:30.5"],
    ["cmi.suspend_data", "state=1"],
    ["cmi.comments", "A learner comment"],
    ["cmi.objectives.0.id", "obj-1"],
    ["cmi.objectives.0.score.raw", "8"],
    ["cmi.objectives.0.score.min", "0"],
    ["cmi.objectives.0.score.max", "10"],
    ["cmi.objectives.0.status", "passed"],
    ["cmi.student_preference.audio", "50"],
    ["cmi.student_preference.language", "en-GB"],
    ["cmi.student_preference.speed", "0"],
    ["cmi.student_preference.text", "1"],
    ["cmi.interactions.0.id", "q1"],
    ["cmi.interactions.0.objectives.0.id", "obj-1"],
    ["cmi.interactions.0.time", "10:15:00"],
    ["cmi.interactions.0.type", "choice"],
    ["cmi.interactions.0.correct_responses.0.pattern", "a"],
    ["cmi.interactions.0.weighting", "1"],
    ["cmi.interactions.0.student_response", "a"],
    ["cmi.interactions.0.result", "correct"],
    ["cmi.interactions.0.latency", "0000:00:12"],
  ],
  "2004": [
    ["cmi.comments_from_learner.0.comment", "A learner comment"],
    ["cmi.comments_from_learner.0.location", "page-2"],
    ["cmi.comments_from_learner.0.timestamp", "2026-11-07T10:15:00"],
    ["cmi.completion_status", "incomplete"],
    ["cmi.exit", "suspend"],
    ["cmi.interactions.0.id", "q1"],
    ["cmi.interactions.0.type", "choice"],
    ["cmi.interactions.0.objectives.0.id", "obj-1"],
    ["cmi.interactions.0.timestamp", "2026-11-07T10:15:00"],
    ["cmi.interactions.0.correct_responses.0.pattern", "a"],
    ["cmi.interactions.0.weighting", "1"],
    ["cmi.interactions.0.learner_response", "a"],
    ["cmi.interactions.0.result", "correct"],
    ["cmi.interactions.0.latency", "PT12S"],
    ["cmi.interactions.0.description", "Which ladder angle is safe?"],
    ["cmi.learner_preference.audio_level", "1"],
    ["cmi.learner_preference.language", "en-GB"],
    ["cmi.learner_preference.delivery_speed", "1"],
    ["cmi.learner_preference.audio_captioning", "1"],
    ["cmi.location", "page-2"],
    ["cmi.objectives.0.id", "obj-1"],
    ["cmi.objectives.0.score.scaled", "0.8"],
    ["cmi.objectives.0.score.raw", "8"],
    ["cmi.objectives.0.score.min", "0"],
    ["cmi.objectives.0.score.max", "10"],
    ["cmi.objectives.0.success_status", "passed"],
    ["cmi.objectives.0.completion_status", "completed"],
    ["cmi.objectives.0.progress_measure", "1"],
    ["cmi.objectives.0.description", "Choose the right access equipment"],
    ["cmi.progress_measure", "0.5"],
    ["cmi.score.scaled", "0.5"],
    ["cmi.score.raw", "5"],
    ["cmi.score.min", "0"],
    ["cmi.score.max", "10"],
    ["cmi.session_time", "PT1M30S"],
    ["cmi.success_status", "unknown"],
    ["cmi.suspend_data", "state=1"],
    ["adl.nav.request", "_none_"],
  ],
};

/** Elements a package can read, per version (write-only ones are left out). */
export const READABLE: Record<"1.2" | "2004", string[]> = {
  "1.2": [
    "cmi._version",
    "cmi.core._children",
    "cmi.core.student_id",
    "cmi.core.student_name",
    "cmi.core.lesson_location",
    "cmi.core.credit",
    "cmi.core.lesson_status",
    "cmi.core.entry",
    "cmi.core.score._children",
    "cmi.core.score.raw",
    "cmi.core.score.min",
    "cmi.core.score.max",
    "cmi.core.total_time",
    "cmi.core.lesson_mode",
    "cmi.suspend_data",
    "cmi.launch_data",
    "cmi.comments",
    "cmi.comments_from_lms",
    "cmi.objectives._children",
    "cmi.objectives._count",
    "cmi.objectives.0.id",
    "cmi.objectives.0.score._children",
    "cmi.objectives.0.score.raw",
    "cmi.objectives.0.status",
    "cmi.student_data._children",
    "cmi.student_data.mastery_score",
    "cmi.student_data.max_time_allowed",
    "cmi.student_data.time_limit_action",
    "cmi.student_preference._children",
    "cmi.student_preference.audio",
    "cmi.student_preference.language",
    "cmi.student_preference.speed",
    "cmi.student_preference.text",
    "cmi.interactions._children",
    "cmi.interactions._count",
    "cmi.interactions.0.objectives._count",
    "cmi.interactions.0.correct_responses._count",
  ],
  "2004": [
    "cmi._version",
    "cmi.comments_from_learner._children",
    "cmi.comments_from_learner._count",
    "cmi.comments_from_learner.0.comment",
    "cmi.comments_from_learner.0.location",
    "cmi.comments_from_learner.0.timestamp",
    "cmi.comments_from_lms._children",
    "cmi.comments_from_lms._count",
    "cmi.completion_status",
    "cmi.credit",
    "cmi.entry",
    "cmi.interactions._children",
    "cmi.interactions._count",
    "cmi.interactions.0.id",
    "cmi.interactions.0.type",
    "cmi.interactions.0.objectives._count",
    "cmi.interactions.0.objectives.0.id",
    "cmi.interactions.0.timestamp",
    "cmi.interactions.0.correct_responses._count",
    "cmi.interactions.0.correct_responses.0.pattern",
    "cmi.interactions.0.weighting",
    "cmi.interactions.0.learner_response",
    "cmi.interactions.0.result",
    "cmi.interactions.0.latency",
    "cmi.interactions.0.description",
    "cmi.launch_data",
    "cmi.learner_id",
    "cmi.learner_name",
    "cmi.learner_preference._children",
    "cmi.learner_preference.audio_level",
    "cmi.learner_preference.language",
    "cmi.learner_preference.delivery_speed",
    "cmi.learner_preference.audio_captioning",
    "cmi.location",
    "cmi.mode",
    "cmi.objectives._children",
    "cmi.objectives._count",
    "cmi.objectives.0.id",
    "cmi.objectives.0.score._children",
    "cmi.objectives.0.score.scaled",
    "cmi.objectives.0.score.raw",
    "cmi.objectives.0.score.min",
    "cmi.objectives.0.score.max",
    "cmi.objectives.0.success_status",
    "cmi.objectives.0.completion_status",
    "cmi.objectives.0.progress_measure",
    "cmi.objectives.0.description",
    "cmi.progress_measure",
    "cmi.scaled_passing_score",
    "cmi.score._children",
    "cmi.score.scaled",
    "cmi.score.raw",
    "cmi.score.min",
    "cmi.score.max",
    "cmi.success_status",
    "cmi.suspend_data",
    "cmi.time_limit_action",
    "cmi.total_time",
    "adl.nav.request",
    "adl.nav.request_valid.continue",
    "adl.nav.request_valid.previous",
    "adl.data._count",
  ],
};

/** The test package's page: plain script, no libraries. */
function testPage(version: "1.2" | "2004"): string {
  const v12 = version === "1.2";
  const m = v12
    ? {
        init: "LMSInitialize",
        fin: "LMSFinish",
        get: "LMSGetValue",
        set: "LMSSetValue",
        commit: "LMSCommit",
        err: "LMSGetLastError",
        name: "API",
      }
    : {
        init: "Initialize",
        fin: "Terminate",
        get: "GetValue",
        set: "SetValue",
        commit: "Commit",
        err: "GetLastError",
        name: "API_1484_11",
      };
  const loc = v12 ? "cmi.core.lesson_location" : "cmi.location";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test package</title>
<style>body{font-family:system-ui,sans-serif;margin:16px}button{display:block;margin:8px 0;min-height:44px;font-size:16px}</style>
</head><body>
<h1>Test package (SCORM ${version})</h1>
<p id="status">Starting</p>
<p id="given"></p>
<p id="result" role="status"></p>
<button id="page3">Go to page 3</button>
<button id="long">Save long progress</button>
<button id="every">Try every element</button>
<button id="pass">Finish with 80%</button>
<button id="fail">Finish with 40%</button>
<button id="later">Leave for later</button>
<script>
var WRITABLE = ${JSON.stringify(WRITABLE[version])};
var READABLE = ${JSON.stringify(READABLE[version])};
function findApi(w){ for (var i=0; w && i<10; i++){ if (w.${m.name}) return w.${m.name}; if (w.parent===w) break; w=w.parent; } return null; }
var api = findApi(window);
var out = function(id, t){ document.getElementById(id).textContent = t; };
if (!api) { out("status", "No SCORM API found"); }
else {
  out("status", api.${m.init}("") === "true" ? "Started" : "Could not start: " + api.${m.err}());
  out("given", "Entry: " + api.${m.get}("${v12 ? "cmi.core.entry" : "cmi.entry"}") + "; Location: " + (api.${m.get}("${loc}") || "none") + "; Saved: " + api.${m.get}("cmi.suspend_data").length + " characters; Learner: " + api.${m.get}("${v12 ? "cmi.core.student_name" : "cmi.learner_name"}") + "; Launch data: " + api.${m.get}("cmi.launch_data"));
}
document.getElementById("page3").onclick = function(){ api.${m.set}("${loc}", "page-3"); api.${m.set}("${v12 ? "cmi.core.exit" : "cmi.exit"}", "suspend"); out("result", "Moved to page 3: " + api.${m.commit}("")); };
document.getElementById("long").onclick = function(){ var s = ""; while (s.length < 10000) s += "progress-"; var r = api.${m.set}("cmi.suspend_data", s.slice(0, 10000)); api.${m.commit}(""); out("result", "Saved long progress: " + r + " (" + api.${m.get}("cmi.suspend_data").length + " characters)"); };
document.getElementById("every").onclick = function(){
  var bad = [];
  WRITABLE.forEach(function(p){ if (api.${m.set}(p[0], p[1]) !== "true") bad.push("set " + p[0] + " " + api.${m.err}()); });
  READABLE.forEach(function(e){ api.${m.get}(e); var c = api.${m.err}(); if (c !== "0") bad.push("get " + e + " " + c); });
  api.${m.commit}("");
  out("result", bad.length ? "Problems: " + bad.join(", ") : "Every element works");
};
function finish(pct){
  ${
    v12
      ? `api.LMSSetValue("cmi.core.score.raw", String(pct)); api.LMSSetValue("cmi.core.score.min", "0"); api.LMSSetValue("cmi.core.score.max", "100"); api.LMSSetValue("cmi.core.lesson_status", pct >= 70 ? "passed" : "failed"); api.LMSSetValue("cmi.core.session_time", "0000:02:00"); api.LMSSetValue("cmi.core.exit", "");`
      : `api.SetValue("cmi.score.scaled", String(pct/100)); api.SetValue("cmi.score.raw", String(pct)); api.SetValue("cmi.completion_status", "completed"); api.SetValue("cmi.success_status", pct >= 70 ? "passed" : "failed"); api.SetValue("cmi.session_time", "PT2M"); api.SetValue("cmi.exit", "normal");`
  }
  api.${m.commit}(""); var r = api.${m.fin}(""); out("result", "Finished with " + pct + "%: " + r);
}
document.getElementById("pass").onclick = function(){ finish(80); };
document.getElementById("fail").onclick = function(){ finish(40); };
document.getElementById("later").onclick = function(){ api.${m.set}("${v12 ? "cmi.core.exit" : "cmi.exit"}", "suspend"); out("result", "Left for later: " + api.${m.fin}("")); };
</script></body></html>`;
}

export type FixtureKind = "scorm12" | "scorm2004" | "no-manifest" | "damaged" | "nested" | "multi-sco";

/** A test .zip as bytes. */
export function scormZip(kind: FixtureKind, title = "Ladder safety"): Uint8Array {
  if (kind === "damaged") {
    const good = scormZip("scorm12", title);
    return good.slice(0, Math.floor(good.length / 2));
  }
  if (kind === "no-manifest")
    return zipSync({ "index.html": strToU8("<!doctype html><title>Not a package</title>") });
  if (kind === "nested")
    return zipSync({
      "course/imsmanifest.xml": strToU8(manifest12(title)),
      "course/content/index.html": strToU8(testPage("1.2")),
    });
  if (kind === "multi-sco") {
    const xml = manifest12(title)
      .replace(
        "</organization>",
        `<item identifier="item2" identifierref="res2"><title>Part 2</title></item></organization>`,
      )
      .replace(
        "</resources>",
        `<resource identifier="res2" type="webcontent" adlcp:scormtype="sco" href="content/two.html"/></resources>`,
      );
    return zipSync({
      "imsmanifest.xml": strToU8(xml),
      "content/index.html": strToU8(testPage("1.2")),
      "content/two.html": strToU8(testPage("1.2")),
    });
  }
  const version = kind === "scorm12" ? "1.2" : "2004";
  return zipSync({
    "imsmanifest.xml": strToU8(version === "1.2" ? manifest12(title) : manifest2004(title)),
    "content/index.html": strToU8(testPage(version)),
    "content/media/notes.txt": strToU8("Supporting file."),
  });
}
