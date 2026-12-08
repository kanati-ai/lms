import type { FrameHandle } from "~/lib/frame";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/frame-example-own-heading";

/**
 * A small page that keeps its own main heading (app/lib/frame.ts, a handle with no `frame.title`): the top bar names
 * the page only once that heading has scrolled away. Every page in the product now gives the bar its title, so this
 * page is what the browser tests use for the rule (AH4, AW12). No menu leads to it.
 */
export const handle: FrameHandle = { title: "Own heading example" };

export function meta() {
  return [{ title: "Own heading example" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireUser(context.get(servicesContext), request);
  return null;
}

export default function FrameExampleOwnHeading() {
  return (
    <div className="k-page max-w-[720px]">
      <h1 className="mb-3 text-(length:--fs-title) font-semibold tracking-tight">Own heading example</h1>
      <p className="mb-3 text-(--ink2)">
        This page keeps its own heading. Scroll down and the top bar names the page once the heading has gone.
      </p>
      {/* Tall enough that the main pane scrolls, whatever the height of the window. */}
      <ol data-example-lines="">
        {Array.from({ length: 60 }, (_, i) => `Row ${i + 1}`).map((line) => (
          <li key={line} className="flex min-h-[2.75rem] items-center border-t border-(--hair2)">
            {line}
          </li>
        ))}
      </ol>
    </div>
  );
}
