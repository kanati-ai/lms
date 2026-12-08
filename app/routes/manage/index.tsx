import { data, Link } from "react-router";
import { IconSquare, KIcon, PhoneHead } from "~/components/kanati";
import { Term } from "~/components/term";
import type { FrameHandle } from "~/lib/frame";
import { groupHome } from "~/server/group-managers.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/index";

export const handle: FrameHandle = { title: "Your groups", frame: { title: "heading" } };

export function meta() {
  return [{ title: "Your groups" }];
}

/** Someone who manages one group goes straight to it; someone who manages several chooses. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const me = await requireUser(services, request);
  const groups = await groupHome(services.db, me.id);
  if (groups.length === 0) throw data("You do not look after any group.", { status: 403 });
  return { groups };
}

export default function ManageIndex({ loaderData }: Route.ComponentProps) {
  return (
    <div className="k-page mx-auto max-w-[960px] space-y-3">
      <PhoneHead title={<Term text={"Your groups"} />} />
      <p className="k-cs">
        <Term text={"You look after these groups. Choose one to see and manage its people."} />
      </p>
      <ul className="k-list [&>li+li]:border-t-[0.5px] [&>li+li]:border-(--sep)">
        {loaderData.groups.map((g) => (
          <li key={g.id}>
            <Link to={`/manage/${g.id}`} className="k-li">
              <IconSquare icon="people" colour="#3A6FD8" big={false} />
              <span className="min-w-0 flex-1">
                <span className="k-n1 block">{g.name}</span>
                {g.ref && <span className="k-n2 block">Ref No {g.ref}</span>}
              </span>
              <KIcon name="chev" size={16} className="text-(--tx2)" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
