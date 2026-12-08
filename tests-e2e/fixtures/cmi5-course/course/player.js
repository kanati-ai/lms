(function () {
  var course = window.COURSE_DATA, pages = course.pages, at = 0, answers = {}, finished = false, mode = course.version;
  var passMark = course.passMark, browse = false;
  var main = document.getElementById("main"), back = document.getElementById("back"), next = document.getElementById("next"), progress = document.getElementById("progress"), bar = document.getElementById("bar");

  // ---- SCORM 1.2 and 2004 ----
  function findAPI(w, name) { var n = 0; while (w && n < 10) { try { if (w[name]) return w[name]; } catch (e) { return null; } if (w.parent === w) break; w = w.parent; n++; } return null; }
  function scormAdapter() {
    var v2004 = mode === "2004", name = v2004 ? "API_1484_11" : "API";
    var raw = findAPI(window, name) || (window.opener ? findAPI(window.opener, name) : null);
    if (!raw) return null;
    var call = v2004
      ? { init: function () { raw.Initialize(""); }, get: function (k) { return raw.GetValue(k); }, set: function (k, v) { raw.SetValue(k, String(v)); }, commit: function () { raw.Commit(""); }, end: function () { raw.Terminate(""); } }
      : { init: function () { raw.LMSInitialize(""); }, get: function (k) { return raw.LMSGetValue(k); }, set: function (k, v) { raw.LMSSetValue(k, String(v)); }, commit: function () { raw.LMSCommit(""); }, end: function () { raw.LMSFinish(""); } };
    var LOC = v2004 ? "cmi.location" : "cmi.core.lesson_location";
    return {
      start: function (done) {
        call.init(); var loc = call.get(LOC); if (/^\d+$/.test(loc || "")) at = Math.min(+loc, pages.length - 1);
        try { answers = JSON.parse(call.get("cmi.suspend_data") || "{}") || {}; } catch (e) { answers = {}; }
        done();
      },
      report: function (s, last) {
        call.set(LOC, at); call.set("cmi.suspend_data", JSON.stringify(answers));
        if (v2004) {
          if (s !== null) { call.set("cmi.score.min", 0); call.set("cmi.score.max", 100); call.set("cmi.score.raw", s); call.set("cmi.score.scaled", (s / 100).toFixed(2)); }
          call.set("cmi.progress_measure", ((at + 1) / pages.length).toFixed(2));
          call.set("cmi.completion_status", last ? "completed" : "incomplete");
          call.set("cmi.success_status", last && s !== null ? (s >= passMark ? "passed" : "failed") : "unknown");
          call.set("cmi.exit", "suspend");
        } else {
          if (s !== null) { call.set("cmi.core.score.min", 0); call.set("cmi.core.score.max", 100); call.set("cmi.core.score.raw", s); }
          call.set("cmi.core.lesson_status", last ? (s === null ? "completed" : (s >= passMark ? "passed" : "failed")) : "incomplete");
          call.set("cmi.core.exit", "suspend");
        }
        call.commit();
      },
      answered: function () {},
      end: function (last) { call.set(v2004 ? "cmi.exit" : "cmi.core.exit", last ? (v2004 ? "normal" : "") : "suspend"); call.end(); }
    };
  }

  // ---- xAPI: cmi5, or an xAPI launch ----
  function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (c) { return (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16); })); }
  function xapiAdapter() {
    var q = new URLSearchParams(location.search), endpoint = q.get("endpoint");
    if (!endpoint) return null;
    endpoint = endpoint.replace(/\/?$/, "/");
    var cmi5 = mode === "cmi5", auth = "", actor, registration = q.get("registration"), activity = q.get(cmi5 ? "activityId" : "activity_id");
    try { actor = JSON.parse(q.get("actor")); } catch (e) { return null; }
    var context = { registration: registration, contextActivities: {}, extensions: {} }, started = Date.now(), sentDone = false, sentResult = false, queue = Promise.resolve();
    var CAT = "https://w3id.org/xapi/cmi5/context/categories/cmi5", MOVEON = "https://w3id.org/xapi/cmi5/context/categories/moveon";
    function headers(json) { var h = { "X-Experience-API-Version": "1.0.3", Authorization: auth }; if (json) h["Content-Type"] = "application/json"; return h; }
    function stateUrl(id) { return endpoint + "activities/state?activityId=" + encodeURIComponent(activity) + "&agent=" + encodeURIComponent(JSON.stringify(actor)) + "&registration=" + encodeURIComponent(registration) + "&stateId=" + encodeURIComponent(id); }
    function duration() { return "PT" + Math.round((Date.now() - started) / 10) / 100 + "S"; }
    function send(verb, extra, keep) {
      var ctx = JSON.parse(JSON.stringify(context)), cats = (extra && extra.cats) || [];
      if (cats.length) ctx.contextActivities.category = (ctx.contextActivities.category || []).concat(cats.map(function (id) { return { id: id }; }));
      var st = { id: uuid(), actor: actor, verb: { id: verb, display: { "en-GB": verb.split("/").pop() } }, object: (extra && extra.object) || { objectType: "Activity", id: activity }, context: ctx, timestamp: new Date().toISOString() };
      if (extra && extra.result) st.result = extra.result;
      // One at a time, in order, so the record store sees completed and passed before terminated.
      queue = queue.then(function () { return fetch(endpoint + "statements", { method: "POST", headers: headers(true), body: JSON.stringify([st]), keepalive: Boolean(keep) }).catch(function () {}); });
      return queue;
    }
    var V = "http://adlnet.gov/expapi/verbs/";
    return {
      start: function (done) {
        var ready = cmi5
          ? fetch(q.get("fetch"), { method: "POST" }).then(function (r) { return r.json(); }).then(function (t) { if (!t["auth-token"]) throw new Error("no token"); auth = "Basic " + t["auth-token"]; })
          : Promise.resolve().then(function () { auth = q.get("auth") || ""; });
        ready
          .then(function () { return cmi5 ? fetch(stateUrl("LMS.LaunchData"), { headers: headers() }).then(function (r) { return r.ok ? r.json() : {}; }) : {}; })
          .then(function (ld) {
            if (ld && ld.contextTemplate) { context.contextActivities = ld.contextTemplate.contextActivities || {}; context.extensions = ld.contextTemplate.extensions || {}; }
            if (ld && typeof ld.masteryScore === "number") passMark = Math.round(ld.masteryScore * 100);
            if (ld && ld.launchMode && ld.launchMode !== "Normal") browse = true;
            return fetch(stateUrl("course.progress"), { headers: headers() }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
          })
          .then(function (saved) {
            if (saved && typeof saved.at === "number") at = Math.min(saved.at, pages.length - 1);
            if (saved && saved.answers) answers = saved.answers;
            return send(V + "initialized", { cats: cmi5 ? [CAT] : [] });
          })
          .then(done, function () { lms = null; done(); });
      },
      report: function (s, last) {
        fetch(stateUrl("course.progress"), { method: "PUT", headers: headers(true), body: JSON.stringify({ at: at, answers: answers }) }).catch(function () {});
        if (browse || !last) return;
        if (!sentDone) { sentDone = true; send(V + "completed", { cats: cmi5 ? [CAT, MOVEON] : [], result: { completion: true, duration: duration() } }); }
        if (s !== null && !sentResult) {
          var passed = s >= passMark;
          sentResult = true;
          send(V + (passed ? "passed" : "failed"), { cats: cmi5 ? [CAT, MOVEON] : [], result: { success: passed, score: { scaled: Math.round(s) / 100, raw: s, min: 0, max: 100 }, duration: duration() } });
        }
      },
      answered: function (key, q, k) {
        if (browse) return;
        send(V + "answered", {
          object: { objectType: "Activity", id: activity + "/question/" + key, definition: { type: "http://adlnet.gov/expapi/activities/cmi.interaction", name: { "en-GB": q.text }, interactionType: "choice", correctResponsesPattern: [String(q.answer)], choices: q.options.map(function (o, i) { return { id: String(i), description: { "en-GB": o } }; }) } },
          result: { success: k === q.answer, response: String(k) }
        });
      },
      end: function () { send(V + "terminated", { cats: cmi5 ? [CAT] : [], result: { duration: duration() } }, true); }
    };
  }

  var lms = mode === "cmi5" || mode === "xapi" ? xapiAdapter() : scormAdapter();
  function questionsAll() { var qs = []; pages.forEach(function (p, i) { if (p.kind === "check") p.questions.forEach(function (q, j) { qs.push({ key: i + "-" + j, q: q }); }); }); return qs; }
  function score() { var qs = questionsAll(); if (!qs.length) return null; var right = 0; qs.forEach(function (x) { if (answers[x.key] === x.q.answer) right++; }); return Math.round(100 * right / qs.length); }
  function report() { if (lms && !finished) lms.report(score(), at === pages.length - 1); }
  function finish() { if (!lms || finished) return; report(); finished = true; lms.end(at === pages.length - 1); }
  function el(tag, text) { var e = document.createElement(tag); if (text) e.textContent = text; return e; }
  function show() {
    var p = pages[at]; main.innerHTML = "";
    if (p.lesson && p.lesson !== p.heading) main.appendChild(el("p", p.lesson)).className = "lesson";
    main.appendChild(el("h1", p.heading));
    if (p.kind === "content") { var div = document.createElement("div"); div.innerHTML = p.html; main.appendChild(div); }
    else p.questions.forEach(function (q, j) {
      var key = at + "-" + j, fs = el("fieldset"); fs.appendChild(el("legend", (j + 1) + ". " + q.text));
      var fb = el("p"); fb.className = "feedback"; fb.setAttribute("aria-live", "polite");
      q.options.forEach(function (o, k) {
        var lab = el("label"), r = document.createElement("input"); r.type = "radio"; r.name = key; r.value = k; r.checked = answers[key] === k;
        r.addEventListener("change", function () { answers[key] = k; var ok = k === q.answer; fb.textContent = (ok ? "Right. " : "Not quite. ") + (q.explanation || ""); fb.className = "feedback " + (ok ? "right" : "wrong"); if (lms && !finished) lms.answered(key, q, k); report(); });
        lab.appendChild(r); lab.appendChild(el("span", o)); fs.appendChild(lab);
      });
      fs.appendChild(fb); main.appendChild(fs);
    });
    progress.textContent = (at + 1) + " of " + pages.length;
    if (bar) bar.style.width = Math.round(((at + 1) / pages.length) * 100) + "%";
    back.disabled = at === 0 || finished; next.textContent = at === pages.length - 1 ? "Finish" : "Next";
    main.focus(); window.scrollTo(0, 0); report();
  }
  back.addEventListener("click", function () { if (at > 0) { at--; show(); } });
  next.addEventListener("click", function () { if (at < pages.length - 1) { at++; show(); } else { finish(); next.disabled = true; back.disabled = true; progress.textContent = "Finished"; if (bar) bar.style.width = "100%"; main.innerHTML = ""; main.appendChild(el("h1", "You've finished")); main.appendChild(el("p", lms ? "Your progress is saved. You can close this course now." : "That's the end of the course.")); main.focus(); } });
  window.addEventListener("pagehide", finish);
  window.addEventListener("beforeunload", finish);
  if (lms) lms.start(show); else show();
})();
