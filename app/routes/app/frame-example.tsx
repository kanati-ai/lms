import { Link } from "react-router";
import type { FrameHandle } from "~/lib/frame";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/frame-example";

/**
 * A small page that shows the frame's right panel (docs/features/next-gen-look.md, "The frame"): the page fills the
 * panel through its handle, the panel's button in the top bar folds it away and keeps the count, and what is
 * selected is in the address, so it survives a reload and works before scripts load. Its rows are made up. The
 * browser tests use it (section CT of the test plan); no menu leads to it.
 */

const ROWS = [
  { id: "one", name: "First thing", note: "Chosen when the page opens" },
  { id: "two", name: "Second thing", note: "Choose it and the panel changes" },
  { id: "three", name: "Third thing", note: "The address remembers the choice" },
] as const;

type Data = { chosen: (typeof ROWS)[number]["id"] };

export const handle: FrameHandle<Data | undefined> = {
  title: "Frame example",
  frame: {
    title: "heading",
    sub: () => "The right panel",
    panel: (d) => {
      const row = ROWS.find((r) => r.id === d?.chosen) ?? ROWS[0];
      return {
        label: "Chosen",
        count: ROWS.length,
        content: (
          <div className="px-3 py-3">
            <h3 className="text-(length:--fs-title) font-semibold tracking-tight">{row.name}</h3>
            <p className="mt-0.5 text-(--ink2)">{row.note}</p>
            {/* Tall enough that the panel scrolls by itself, whatever the height of the window. */}
            <ol className="mt-3" data-example-lines="">
              {Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).map((line) => (
                <li key={line} className="flex min-h-[2.75rem] items-center border-t border-(--hair2)">
                  {line}
                </li>
              ))}
            </ol>
          </div>
        ),
      };
    },
  },
};

export function meta() {
  return [{ title: "Frame example" }];
}

export async function loader({ request, context }: Route.LoaderArgs): Promise<Data> {
  await requireUser(context.get(servicesContext), request);
  const asked = new URL(request.url).searchParams.get("item");
  return { chosen: ROWS.find((r) => r.id === asked)?.id ?? "one" };
}

export default function FrameExample({ loaderData }: Route.ComponentProps) {
  return (
    <div className="k-page max-w-[720px]">
      <div className="k-phead">
        <h1>Frame example</h1>
      </div>
      <p className="mb-3 text-(--ink2)">
        Choose a row. What you choose shows in the panel on the right, which folds away with the button at the
        right of the top bar.
      </p>
      <ul className="k-list">
        {ROWS.map((r) => (
          <li key={r.id}>
            <Link
              to={`?item=${r.id}`}
              preventScrollReset
              aria-current={loaderData.chosen === r.id ? "true" : undefined}
              className="k-li"
            >
              <span className="k-lt">{r.name}</span>
              <span className="k-lv">{r.note}</span>
            </Link>
          </li>
        ))}
      </ul>
      {/* Tall enough that the main pane scrolls, whatever the height of the window. */}
      <ol className="mt-4" data-example-lines="">
        {Array.from({ length: 60 }, (_, i) => `Row ${i + 1}`).map((line) => (
          <li key={line} className="flex min-h-[2.75rem] items-center border-t border-(--hair2)">
            {line}
          </li>
        ))}
      </ol>
    </div>
  );
}
