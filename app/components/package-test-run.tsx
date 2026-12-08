import { useEffect, useRef, useState } from "react";
import { Form } from "react-router";
import { primaryButton, secondaryButton } from "~/components/forms";
import {
  type PreviewAttempts,
  type ScormContext,
  type ScormReport,
  ScormView,
} from "~/components/scorm-player";
import type { Item } from "~/config/course-model";
import { runtimeVersion } from "~/config/scorm-package";
import { summarise } from "~/config/scorm-runtime";

type ScormItem = Extract<Item, { kind: "scorm" }>;

/** How long a test run waits for the package's first report before saying it hasn't had one. */
const QUIET_SECONDS = 20;

/**
 * A test run of an uploaded package (docs/features/package-checks.md): plays it with nothing recorded against
 * anyone, and shows as it goes what the package reports to the site and any values the site refuses. The person can
 * record the run with the package.
 */
export function PackageTestRun({
  item,
  context,
  canRecord,
}: {
  item: ScormItem;
  context: ScormContext;
  canRecord: boolean;
}) {
  const [on, setOn] = useState(false);
  const [saves, setSaves] = useState(0);
  const [last, setLast] = useState<{ data: Record<string, string>; terminated: boolean } | null>(null);
  const [refused, setRefused] = useState<{ element: string; code: number; value: string }[]>([]);
  const [quiet, setQuiet] = useState(false);
  const memory = useRef<PreviewAttempts>(new Map());
  const pkg = item.packageId ? context.packages[item.packageId] : undefined;

  useEffect(() => {
    if (!on || saves > 0) return;
    const t = setTimeout(() => setQuiet(true), QUIET_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [on, saves]);

  if (!pkg) return null;
  if (!on)
    return (
      <button type="button" className={secondaryButton} onClick={() => setOn(true)}>
        Start a test run
      </button>
    );

  const onReport = (r: ScormReport) => {
    if (r.kind === "refused") setRefused((x) => (x.length < 50 ? [...x, r] : x));
    else {
      setSaves((n) => n + 1);
      setLast({ data: r.data, terminated: r.terminated });
    }
  };
  const s = last
    ? summarise(runtimeVersion(pkg.version), last.data, {
        passMark: item.passMark,
        completionThreshold: pkg.info.completionThreshold,
        masteryScore: pkg.info.masteryScore,
      })
    : null;
  const location = last
    ? ((pkg.version === "1.2" ? last.data["cmi.core.lesson_location"] : last.data["cmi.location"]) ??
      (pkg.version === "cmi5" || pkg.version === "xapi" ? "Kept by the course" : ""))
    : "";
  const run = {
    reported: saves > 0,
    completion: s?.completion ?? "",
    success: s?.success ?? "",
    score: s?.scorePercent ?? null,
    location,
    terminated: last?.terminated ?? false,
    refused,
  };
  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-3 border-b border-(--hair2) py-1 last:border-0">
      <dt>{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
  return (
    <div className="space-y-3">
      <p>
        Go through the package as a learner would, to the end if you can. Nothing is recorded against anyone;
        this panel shows what the package tells the site.
      </p>
      <ScormView
        item={item}
        context={{ ...context, record: undefined }}
        memory={memory.current}
        onReport={onReport}
      />
      <section aria-labelledby={`run-${item.id}`} className="rounded-xl border border-(--hair) p-3">
        <h3 id={`run-${item.id}`} className="font-semibold">
          What the package has reported
        </h3>
        <dl aria-live="polite">
          {row(
            "Reported to the site",
            saves > 0
              ? `Yes (${saves} time${saves === 1 ? "" : "s"})`
              : quiet
                ? "Not yet: try going to the next screen"
                : "Waiting…",
          )}
          {row("Bookmark", location || "None")}
          {row("Completion", s ? s.completion : "None")}
          {row("Pass or fail", s && s.success !== "unknown" ? s.success : "None")}
          {row("Score", s?.scorePercent != null ? `${s.scorePercent}%` : "None")}
          {row("Closed the session", last?.terminated ? "Yes" : "No")}
          {row("Values the site refused", refused.length ? String(refused.length) : "None")}
        </dl>
        {refused.length > 0 && (
          <ul className="mt-2 list-disc pl-5">
            {refused.slice(0, 10).map((r, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: refusals have no ids and never reorder
              <li key={i}>
                {r.element} = "{r.value}" (error {r.code})
              </li>
            ))}
          </ul>
        )}
      </section>
      {canRecord && (
        <Form method="post" className="flex flex-wrap gap-3">
          <input type="hidden" name="intent" value="test-run" />
          <input type="hidden" name="packageId" value={item.packageId ?? ""} />
          <input type="hidden" name="run" value={JSON.stringify(run)} />
          <button type="submit" className={primaryButton}>
            Record this test run
          </button>
        </Form>
      )}
    </div>
  );
}
