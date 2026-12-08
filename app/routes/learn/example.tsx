import { ExampleNotice, ProgressBar } from "~/components/learning";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/example";

// The course player in focus mode: no main menu, an outline with ticks, a centred reading column.
export const handle = { bareLayout: true };

export function meta() {
  return [{ title: "Health and safety essentials" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireUser(context.get(servicesContext), request);
  return null;
}

const outline = [
  { title: "1. Introduction", done: true },
  { title: "2. Your responsibilities", done: true },
  { title: "3. Spotting hazards", done: false, current: true },
  { title: "4. Reporting incidents", done: false },
  { title: "Knowledge check", done: false },
];

export default function ExamplePlayer() {
  return (
    <div className="min-h-screen bg-(--bg) text-(--tx)">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-4 border-b border-(--sep) bg-(--card) px-4">
        <a
          href="/home"
          className="inline-flex h-9 items-center rounded-xl border border-(--fline) px-3 text-sm no-underline"
        >
          ← Back to course
        </a>
        <p className="flex-1 truncate font-semibold">Health and safety essentials</p>
        <div className="hidden w-48 items-center gap-2 sm:flex">
          <span className="text-sm text-(--tx2)">40%</span>
          <ProgressBar value={40} label="Course progress: 40% complete" />
        </div>
      </header>
      <div className="flex">
        <nav
          aria-label="Course outline"
          className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[300px] shrink-0 overflow-y-auto border-r border-(--sep) bg-(--card) p-4 lg:block"
        >
          <ol className="space-y-1">
            {outline.map((o) => (
              <li key={o.title}>
                <span
                  aria-current={o.current ? "step" : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm ${
                    o.current ? "bg-(--accs) font-semibold text-(--acct)" : ""
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                      o.done ? "border-(--ok) bg-[#1F8A4C] text-white" : "border-(--fline)"
                    }`}
                    aria-hidden="true"
                  >
                    {o.done ? "✓" : ""}
                  </span>
                  {o.title}
                  <span className="sr-only">{o.done ? " (complete)" : " (not complete)"}</span>
                </span>
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex-1 px-4 py-8">
          <article className="mx-auto max-w-[760px] space-y-5">
            <ExampleNotice />
            <h1 className="text-2xl font-semibold tracking-tight">3. Spotting hazards</h1>
            <p className="leading-relaxed">
              A hazard is anything that could cause harm. In this section you'll learn to recognise the most
              common hazards at work and what to do when you find one.
            </p>
            <div className="h-56 rounded-2xl bg-(--accs)" aria-hidden="true" />
            <p className="leading-relaxed">
              Look around your workspace before you start. Check walkways, cables, lifting and anything stored
              at height. If something looks unsafe, stop and report it.
            </p>
            <div className="sticky bottom-0 -mx-4 flex justify-between gap-3 border-t border-(--sep) bg-(--bgt) px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0">
              <button
                type="button"
                className="h-11 rounded-xl border border-(--fline) bg-(--card) px-5 font-semibold"
              >
                Previous
              </button>
              <button
                type="button"
                className="h-11 rounded-xl bg-(--action) px-6 font-semibold text-(--action-text)"
              >
                Next
              </button>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
