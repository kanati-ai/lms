import { Form, Link, useNavigation, useSearchParams } from "react-router";
import { KIcon, type KIconName } from "~/components/kanati";
import type { FrameHandle } from "~/lib/frame";
import { markAllRead, notificationsFor } from "~/server/learner-notifications.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/notifications";

const SUB = "The same news as your emails, kept here for 90 days.";

export const handle: FrameHandle = { title: "Notifications", frame: { title: "heading", sub: () => SUB } };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Notifications" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  return { list: await notificationsFor(services.db, user.id), viewOnly: Boolean(user.viewOnly) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  await markAllRead(services.db, user.id);
  return { ok: true };
}

const ago = (iso: string, now = Date.now()) => {
  const mins = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? "an hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
};

/** Each kind of news has its own icon, in quiet ink: what is new is marked by the dot beside it. */
const LOOK: Record<string, KIconName> = {
  enrolled: "learning",
  dueSoon: "clock",
  overdue: "alert",
  stalled: "learning",
  examResult: "record",
  certificate: "record",
  certificateExpiring: "record",
  reviewRequest: "check",
  reviewChanges: "check",
  reviewApproved: "check",
  reviewReminder: "clock",
  reviewWithdrawn: "check",
  reviewQuestions: "messages",
  reviewVerdict: "check",
  reviewSignoff: "check",
  mention: "messages",
};

export default function Notifications({ loaderData }: Route.ComponentProps) {
  const { list, viewOnly } = loaderData;
  const [params] = useSearchParams();
  const unreadOnly = params.get("show") === "unread";
  const unread = list.filter((n) => n.unread).length;
  const shown = unreadOnly ? list.filter((n) => n.unread) : list;
  const busy = useNavigation().state !== "idle";
  return (
    <div className="k-page k-lp">
      <div className="k-phead">
        <h1>Notifications</h1>
        <p className="k-lead">{SUB}</p>
      </div>
      <div className="k-tools justify-between">
        <nav aria-label="Which notifications" className="k-seg k-seg-lg">
          {[
            ["All", ""],
            [`Unread (${unread})`, "?show=unread"],
          ].map(([label, to]) => (
            <Link key={label} to={to || "?"} aria-current={(to === "") === !unreadOnly ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        {unread > 0 && !viewOnly && (
          <Form method="post">
            <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={busy}>
              Mark all as read
            </button>
          </Form>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="k-card k-empty">
          {unreadOnly
            ? "Nothing new."
            : "No notifications yet. New courses, reminders, results and certificates will show here."}
        </p>
      ) : (
        <ul aria-label="Notifications, newest first" className="k-list k-llist">
          {shown.map((n) => {
            return (
              <li key={n.id} className="k-li flex-wrap gap-y-2">
                <span aria-hidden="true" className="k-ldot" data-new={n.unread ? "" : undefined} />
                <span className="k-lr-mark k-lr-sym" aria-hidden="true">
                  <KIcon name={LOOK[n.kind] ?? "bell"} size={16} />
                </span>
                <div className="k-lt basis-48">
                  <p className="k-n1 wrap-anywhere">
                    {n.unread && <span className="sr-only">New: </span>}
                    {n.title}
                  </p>
                  <p className="k-n2">
                    {n.detail} · {ago(n.at)}
                  </p>
                </div>
                <a href={n.link} className="k-pill">
                  {n.action}
                  <span className="sr-only">: {n.title}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
