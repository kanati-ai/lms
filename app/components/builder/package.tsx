import { useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { uploadPackage } from "~/components/scorm-upload";
import { Term } from "~/components/term";
import type { Item } from "~/config/course-model";
import { packageLabel } from "~/config/scorm-package";
import { useBuilder } from "./context";
import { NumberInput, SetRow } from "./frame";
import { BIcon } from "./icons";
import { type ScormItem, withPackage } from "./uploads";
import { useBarStatus } from "./use-course-doc";

/**
 * A course package in the builder (docs/features/course-builder.md, "Content"): upload or replace the .zip, see
 * what was read from it, try it before anyone else does, and set how it counts. A course can hold several.
 */

const size = (n: number) =>
  n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export function PackageEditor({ item }: { item: ScormItem }) {
  const b = useBuilder();
  const { courseId, editable, update, addMedia } = b;
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const [startAgain, setStartAgain] = useState(false);
  const has = item.packageId !== "";
  const read = has ? b.data.packages[item.packageId] : undefined;
  // A package just uploaded is read from the server as soon as the course has saved it, so its details show at once.
  const status = useBarStatus();
  const revalidator = useRevalidator();
  const asked = useRef("");
  useEffect(() => {
    if (!has || read || status.kind !== "saved" || revalidator.state !== "idle") return;
    if (asked.current === item.packageId) return;
    asked.current = item.packageId;
    revalidator.revalidate();
  }, [has, read, status.kind, revalidator, item.packageId]);
  const reading = has && !read && asked.current !== item.packageId;
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const r = await uploadPackage(courseId, file, setState);
    setBusy(false);
    if (!r.ok) {
      setState(r.message);
      return;
    }
    update((d) => {
      for (const m of d.modules)
        for (let i = 0; i < m.items.length; i++) {
          const x = m.items[i];
          if (x && x.id === item.id && x.kind === "scorm")
            m.items[i] = withPackage(x, r.pkg, has && startAgain);
        }
      return d;
    });
    // The library lists the package at once, and the course's file storage counts it.
    addMedia({
      key: r.pkg.id,
      kind: "package",
      name: r.pkg.fileName,
      size: file.size,
      uploadedAt: new Date().toISOString(),
    });
    const done = `Uploaded ${r.pkg.title} (${packageLabel(r.pkg.version)}, ${r.pkg.files} files).`;
    setState(
      has ? `${done} ${startAgain ? "Learners will start again." : "Learners keep their progress."}` : done,
    );
  };
  return (
    <div className="b-sec" data-package-editor="">
      {has ? (
        <>
          <h3 className="b-h">{item.packageTitle || item.packageName}</h3>
          <p className="b-p">
            {packageLabel(item.packageVersion)} package, uploaded from {item.packageName}.
          </p>
          <div className="b-read" data-package-read="">
            <h4 className="b-pt">What was read from it</h4>
            <div className="b-rule">
              <BIcon name="done" size={16} />
              <span>Kind: {packageLabel(item.packageVersion)}</span>
            </div>
            {read ? (
              <>
                <div className="b-rule">
                  <BIcon name="done" size={16} />
                  <span>
                    {read.files} files, {size(read.bytes)}
                    {read.state === "ready" ? "" : " (still arriving)"}
                  </span>
                </div>
                <div className={`b-rule${read.masteryScore === null ? " no" : ""}`}>
                  <BIcon name={read.masteryScore === null ? "info" : "done"} size={16} />
                  <span>
                    {read.masteryScore === null
                      ? "The package has no pass mark. You can set a pass mark in the item's settings."
                      : `Its own pass mark is ${read.masteryScore}%`}
                  </span>
                </div>
              </>
            ) : (
              <div className="b-rule no">
                <BIcon name="info" size={16} />
                <span role="status">
                  {reading || revalidator.state !== "idle"
                    ? "Reading its details…"
                    : "The package details could not be read. Upload the package again."}
                </span>
              </div>
            )}
          </div>
          <div className="b-send">
            <a className="k-btn k-btn-alt" href={`/learn/${courseId}?preview=draft&item=${item.id}`}>
              Try it as a learner
            </a>
            <a
              className="k-btn k-btn-alt"
              href={`/admin/courses/${courseId}/checks#package-${item.packageId}`}
            >
              View package checks (accessibility, safety)
            </a>
          </div>
          <p className="b-hint" style={{ marginTop: 8 }}>
            “Try it as a learner” does not save progress. To see what the package reports, use the test run on
            the package checks page.
          </p>
        </>
      ) : (
        <p className="b-note">
          Upload a .zip exported as SCORM 1.2, SCORM 2004, cmi5 or xAPI. The package is checked before it is
          added.
        </p>
      )}
      {has && editable && (
        <fieldset className="b-radios">
          <legend className="b-l">When you replace the package</legend>
          <label>
            <input
              type="radio"
              name={`replace-${item.id}`}
              className="k-check"
              checked={!startAgain}
              onChange={() => setStartAgain(false)}
            />
            <span>
              <Term text={"Learners keep their progress (for corrections to the same course)"} />
            </span>
          </label>
          <label>
            <input
              type="radio"
              name={`replace-${item.id}`}
              className="k-check"
              checked={startAgain}
              onChange={() => setStartAgain(true)}
            />
            <span>
              <Term text={"Learners start again (their earlier attempts are kept on record)"} />
            </span>
          </label>
        </fieldset>
      )}
      <div className="b-f">
        <label htmlFor="sc-file" className="b-l">
          {has ? "Replace with a new package (.zip)" : "Course package (.zip)"}
        </label>
        <div className="b-file">
          <input
            id="sc-file"
            type="file"
            accept=".zip,application/zip"
            disabled={!editable || busy}
            onChange={async (e) => {
              await choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
        <p className="b-hint">Maximum 500 MB unzipped. Maximum 50 MB per file.</p>
      </div>
      {state && (
        <p role="status" className="b-hint" style={{ color: "var(--tx)" }}>
          {state}
        </p>
      )}
    </div>
  );
}

export function ScormSettings({
  item,
  editable,
  setItem,
}: {
  item: ScormItem;
  editable: boolean;
  setItem: (change: (x: Item) => void) => void;
}) {
  const set = (patch: Partial<ScormItem>) =>
    setItem((x) => {
      if (x.kind === "scorm") Object.assign(x, patch);
    });
  const attempts =
    item.attempts === null
      ? "no limit on attempts"
      : `${item.attempts} attempt${item.attempts === 1 ? "" : "s"}`;
  const done = {
    either: "when the package reports it completed or passed",
    completed: "when the package reports it completed",
    passed: "when the package reports a pass",
  }[item.doneWhen];
  return (
    <>
      <p className="b-note b-sum-note">
        Done {done}
        {item.passMark !== null ? `, with a pass mark of ${item.passMark}% set here` : ""}. Learners have{" "}
        {attempts}; the {item.scoreCounts} score counts.
      </p>
      <SetRow id="sc-done" label="Done when">
        <select
          id="sc-done"
          value={item.doneWhen}
          disabled={!editable}
          onChange={(e) => set({ doneWhen: e.target.value as ScormItem["doneWhen"] })}
        >
          <option value="either">The package reports completed or passed</option>
          <option value="completed">The package reports completed</option>
          <option value="passed">The package reports a pass</option>
        </select>
      </SetRow>
      <SetRow id="sc-pass" label="Pass mark (%)" note="Leave blank to use the pass mark set in the package.">
        <NumberInput
          key={`${item.id}-sc-pass`}
          id="sc-pass"
          className=""
          value={item.passMark}
          rule={{ min: 0, max: 100, empty: "to use the package's own" }}
          disabled={!editable}
          onValue={(v) => set({ passMark: v })}
        />
      </SetRow>
      <SetRow id="sc-attempts" label="Attempts allowed" note="Leave blank for unlimited attempts.">
        <NumberInput
          key={`${item.id}-sc-attempts`}
          id="sc-attempts"
          className=""
          value={item.attempts}
          rule={{ min: 1, max: 100, empty: "for no limit" }}
          disabled={!editable}
          onValue={(v) => set({ attempts: v })}
        />
      </SetRow>
      <SetRow id="sc-score" label="Score that counts">
        <select
          id="sc-score"
          value={item.scoreCounts}
          disabled={!editable}
          onChange={(e) => set({ scoreCounts: e.target.value as ScormItem["scoreCounts"] })}
        >
          <option value="best">Best attempt</option>
          <option value="latest">Latest attempt</option>
          <option value="first">First attempt</option>
        </select>
      </SetRow>
    </>
  );
}
