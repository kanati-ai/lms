import { Term } from "~/components/term";
import type { ExampleCourse } from "~/lib/examples";

const statusStyles: Record<ExampleCourse["status"], string> = {
  "Not started": "",
  "In progress": "k-tag-acc",
  Complete: "k-tag-ok",
  "Due soon": "k-tag-warn",
  Overdue: "k-tag-bad",
};

export function StatusPill({ status, label }: { status: ExampleCourse["status"]; label?: string }) {
  return <span className={`k-tag ${statusStyles[status]}`}>{label ?? status}</span>;
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className="h-1.5 w-full overflow-hidden rounded-full bg-(--fill)"
    >
      <div className="h-full rounded-full bg-(--accf)" style={{ width: `${value}%` }} />
    </div>
  );
}

export function ExampleNotice() {
  return (
    <p className="k-tag k-tag-acc whitespace-normal" data-example-notice="">
      <Term text={"Example content: shown until courses are added"} />
    </p>
  );
}

export function SectionHeader({ title, href }: { title: string; href?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between">
      <h2 className="text-lg font-semibold">{title}</h2>
      {href && (
        <a href={href} className="text-sm text-(--acct) no-underline hover:underline">
          See all
        </a>
      )}
    </div>
  );
}
