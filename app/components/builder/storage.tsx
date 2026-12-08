import { useId } from "react";
import { Link } from "react-router";
import { sizeWords, storageView } from "~/config/course-storage";
import { useBuilder } from "./context";
import { BIcon } from "./icons";

/**
 * How much file storage the course uses against what the site's hosting plan includes (decision 0085,
 * docs/features/course-builder.md, "Course storage"): one bar of three parts (other files, this course, space
 * left) over a line in words, and a warning when the storage is nearly full or over. The bar is a meter with its
 * value in words; each part has its own pattern as well as its colour, and a key names each part with its size.
 * Files uploaded since the builder opened are counted at once. With no allowance set, it gives the course's size
 * and the site's total only, and an administrator a link to the setting.
 */
export function CourseStorage() {
  const b = useBuilder();
  const heading = `b-store-${useId().replace(/:/g, "")}`;
  const { storage, media: loaded, canSettings } = b.data;
  // Anything uploaded on this page since it loaded is in the library already; count it in both totals.
  const known = new Set(loaded.map((m) => m.key));
  const added = b.media.filter((m) => !known.has(m.key)).reduce((n, m) => n + m.size, 0);
  const view = storageView({
    courseBytes: storage.courseBytes + added,
    siteBytes: storage.siteBytes + added,
    includedGb: storage.includedGb,
  });
  return (
    <section className="b-store" aria-labelledby={heading} data-course-storage={view.kind}>
      <h3 className="b-lcap" id={heading}>
        File storage
      </h3>
      {view.kind === "plan" && (
        <>
          {/* biome-ignore lint/a11y/useSemanticElements: a meter drawn in parts, which the native one cannot hold */}
          <div
            className={`b-storebar ${view.tone}`}
            role="meter"
            aria-labelledby={heading}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.round(view.usedPercent))}
            aria-valuetext={view.valueText}
            data-used={Math.round(view.usedPercent)}
          >
            {view.parts
              .filter((p) => p.key !== "left")
              .map((p) => (
                <i
                  key={p.key}
                  className={`b-storep ${p.key}${p.bytes > 0 ? " some" : ""}`}
                  style={{ width: `${p.percent}%` }}
                />
              ))}
          </div>
          <ul className="b-storekey" aria-hidden="true">
            {view.parts.map((p) => (
              <li key={p.key}>
                <span className={`b-storesw ${p.key}`} />
                {p.label} <b>{sizeWords(p.bytes)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="b-lnote" data-storage-line="">
        {view.line}
      </p>
      {view.kind === "plan" && view.warning && (
        <p className={`b-storewarn ${view.tone}`} data-storage-warning={view.tone}>
          <BIcon name="warn" size={16} />
          <span>{view.warning}</span>
        </p>
      )}
      {view.kind === "unset" && (
        <p className="b-lnote">
          {canSettings ? (
            <Link to="/admin/settings#sec-storage" className="b-lnk" data-storage-setting="">
              Set file storage limit
            </Link>
          ) : (
            "An administrator can set the file storage limit to show the remaining space."
          )}
        </p>
      )}
    </section>
  );
}
