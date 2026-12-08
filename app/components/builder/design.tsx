import { type ReactNode, useState } from "react";
import { HelpHint } from "~/components/help-hint";
import { MAX_CERTIFICATE_MONTHS } from "~/config/certificate-expiry";
import { type Course, cpdWords } from "~/config/course-model";
import { COMPLETIONS, NEW_VERSIONS, ORDERS, settingLines } from "~/config/course-settings";
import type { NumberRule } from "~/config/number-field";
import { PriceCard } from "~/integrations/payments/points";
import { useBuilder } from "./context";
import { CourseSizeField } from "./course-size";
import { HomeLine } from "./design-home";
import { DesignModules } from "./design-modules";
import { DesignPanel } from "./design-panel";
import { NumberInput, Work } from "./frame";
import { Library } from "./media";

/**
 * The Design screen (docs/features/course-builder.md, "Design"; decision 0072): the course home on one line, the
 * drag-in bar and the modules as cards in the middle; the course's settings and its library on the left; and on
 * the right Checks, Comments and Claude (decision 0074). Designing needs a laptop's width or more;
 * below it the screen says so, as reviewing and signing off still work there.
 */

/** How long certificates last, in whole months; left empty, they never expire. */
export const CERT_MONTHS: NumberRule = {
  min: 1,
  max: MAX_CERTIFICATE_MONTHS,
  empty: "for certificates that never expire",
};

/** A heading's words with its help: the last word and the help kept on one line, so the help never sits alone. */
function Titled({ text, help }: { text: string; help: ReactNode }) {
  const at = text.lastIndexOf(" ");
  return (
    <>
      {text.slice(0, at + 1)}
      <span className="b-nowrap">
        {text.slice(at + 1)} {help}
      </span>
    </>
  );
}

/**
 * One setting of the course, as a line giving its name and what is chosen now; pressed, it opens in place to show
 * its choices (decision 0088). The lines share a name, so opening one closes the one that was open.
 */
function Setting({
  id,
  name,
  value,
  children,
}: {
  id: string;
  name: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <details className="b-sline" name="design-setting" data-setting={id}>
      <summary>
        <span className="b-slinen">{name}</span>
        <span className="b-slinev" data-setting-value="">
          {value}
        </span>
      </summary>
      <div className="b-slineb">{children}</div>
    </details>
  );
}

/**
 * The course's own settings, in the left panel: its size, the order it is taken in, when it is complete, its
 * certificate and what a new version does, each one line that opens in place, then its price where it is sold.
 */
function DesignSettings() {
  const b = useBuilder();
  const { doc, update, editable, data } = b;
  const r = doc.rules;
  const lines = settingLines(doc);
  const setRules = (patch: Partial<Course["rules"]>) =>
    update((c) => ({ ...c, rules: { ...c.rules, ...patch } }));
  return (
    <div className="b-lset" data-design-settings="">
      <Setting id="size" name="Course size" value={lines.size}>
        <CourseSizeField
          doc={doc}
          editable={editable}
          onChange={(size) => update((c) => ({ ...c, details: { ...c.details, size } }), "size")}
        />
      </Setting>
      <Setting id="order" name="Order" value={lines.order}>
        <fieldset className="b-lchoice" disabled={!editable}>
          <legend className="b-l">
            <Titled text="Moving through the course" help={<HelpHint id="builder.order" />} />
          </legend>
          {ORDERS.map((o) => (
            <label key={o.value} className="b-lopt">
              <input
                type="radio"
                className="k-check"
                name="s-order"
                value={o.value}
                checked={r.order === o.value}
                onChange={() => setRules({ order: o.value })}
              />
              <span>
                <b>{o.label}</b>
                <small>{o.line}</small>
              </span>
            </label>
          ))}
        </fieldset>
      </Setting>
      <Setting id="completion" name="Complete when" value={lines.completion}>
        <fieldset className="b-lchoice" disabled={!editable} id="publish-done">
          <legend className="b-l">
            <Titled text="The course is complete when" help={<HelpHint id="builder.completion" />} />
          </legend>
          {COMPLETIONS.map((c) => (
            <label key={c.value} className="b-lopt">
              <input
                type="radio"
                className="k-check"
                name="s-done"
                value={c.value}
                checked={r.completion === c.value}
                onChange={() => setRules({ completion: c.value })}
              />
              <span>
                <b>{c.label}</b>
              </span>
            </label>
          ))}
        </fieldset>
      </Setting>
      <Setting id="certificate" name="Certificate" value={lines.certificate}>
        <fieldset className="b-lchoice" disabled={!editable}>
          <legend className="sr-only">Certificate</legend>
          <label className="b-lopt">
            <input
              type="radio"
              className="k-check"
              name="s-cert"
              value="standard"
              checked={r.certificate === "standard"}
              onChange={() => setRules({ certificate: "standard" })}
            />
            <span>
              <b>Standard certificate</b>
              <small id="s-cert-note">
                Includes a verification number
                {doc.details.cpdHours ? `, and ${cpdWords(doc.details.cpdHours)} from the course home` : ""}.
              </small>
            </span>
          </label>
          <label className="b-lopt">
            <input
              type="radio"
              className="k-check"
              name="s-cert"
              value="none"
              checked={r.certificate === "none"}
              onChange={() => setRules({ certificate: "none" })}
            />
            <span>
              <b>None</b>
            </span>
          </label>
        </fieldset>
        {r.certificate === "standard" && (
          <div className="b-lfield">
            <label htmlFor="s-cert-months" className="b-l">
              Certificate validity (months)
            </label>
            <NumberInput
              id="s-cert-months"
              value={r.certificateMonths ?? null}
              rule={CERT_MONTHS}
              describedBy="s-cert-months-note"
              disabled={!editable}
              onValue={(v) => setRules({ certificateMonths: v })}
            />
            <p className="b-hint" id="s-cert-months-note">
              Leave blank for no expiry. Changes apply to new certificates only.
            </p>
          </div>
        )}
      </Setting>
      <Setting id="version" name="New versions" value={lines.newVersion}>
        <fieldset className="b-lchoice" disabled={!editable}>
          <legend className="b-l">When a new version is published</legend>
          {NEW_VERSIONS.map((v) => (
            <label key={v.value} className="b-lopt">
              <input
                type="radio"
                className="k-check"
                name="s-newversion"
                value={v.value}
                checked={(r.newVersion ?? "stay") === v.value}
                onChange={() => setRules({ newVersion: v.value })}
              />
              <span>
                <b>{v.label}</b>
              </span>
            </label>
          ))}
        </fieldset>
      </Setting>
      {data.price && <PriceCard card={data.price} />}
    </div>
  );
}

/** The left panel: the course's settings, or its library of sources and media. */
function DesignLeft() {
  const [tab, setTab] = useState<"settings" | "library">("settings");
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: buttons that say which is pressed read better than a fieldset here. */}
      <div className="b-ltabs" role="group" aria-label="Show in this panel" data-keep-sheet="">
        <button
          type="button"
          id="left-settings"
          aria-pressed={tab === "settings"}
          onClick={() => setTab("settings")}
        >
          Settings
        </button>
        <button
          type="button"
          id="left-library"
          aria-pressed={tab === "library"}
          onClick={() => setTab("library")}
        >
          Library
        </button>
      </div>
      {tab === "settings" ? (
        <DesignSettings />
      ) : (
        <Library onAdd={() => undefined} pageOpen={false} openId={null} />
      )}
    </>
  );
}

export function DesignStage() {
  return (
    <Work
      railAside
      railLabel="Course settings and materials"
      rail={<DesignLeft />}
      toolbar={false}
      wide
      panel={<DesignPanel />}
    >
      <div className="b-design" data-design="">
        <HomeLine />
        <DesignModules />
      </div>
      <div className="b-bigger" data-bigger-screen="">
        <h2>Designing a course needs a bigger screen</h2>
        <p className="b-p">
          Open this course on a laptop or desktop to design it. Reviewing and signing off still work here:
          choose Review at the top.
        </p>
      </div>
    </Work>
  );
}
