import type { ReactNode } from "react";
import { Link } from "react-router";
import { HelpHint } from "~/components/help-hint";
import { KIcon, type KIconName, PhoneHead, Tag } from "~/components/kanati";
import { allows, INTEGRATIONS_HOME, menuPermission } from "~/config/admin-menu";
import { lower } from "~/config/labels";
import type { Permission } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { GO_LIVE_PATH as GO_LIVE } from "~/integrations/payments/config";
import {
  type IntegrationAttention,
  type IntegrationStatus,
  integrations,
  integrationsAttention,
} from "~/integrations/registry.server";
import type { FrameHandle } from "~/lib/frame";
import { requireStaff } from "~/server/admin.server";
import { keyHint } from "~/server/ai.server";
import { servicesContext } from "~/server/services";
import { getForwarding, listConnections } from "~/server/xapi/admin.server";
import type { Route } from "./+types/integrations";

/**
 * Settings, Integrations (decision 47): everything the site connects to, as tiles grouped by what each one does,
 * each named in plain words with its known technical term under it, a sentence, how it stands and Manage or Set up.
 *
 * Always here. Learning records and the two ways of using AI are part of every site. The Integrations package's
 * own tiles (organisation sign-in, selling, telling and letting in other systems, hosting costs), anything of theirs that needs
 * the administrator, and what is coming next show only while the hosting's release switch is on (decision 42).
 * Each person sees only the tiles they may open: course designers see their own Claude app.
 */

export const handle: FrameHandle<{ settingsPage?: boolean } | undefined> = {
  title: "Integrations",
  guides: ["ADM-SET-EX-03"],
  frame: {
    title: "heading",
    sub: () => SUB,
    // Settings is offered as the step above only to people who may open it; others see Integrations alone.
    trail: (l) => (l?.settingsPage ? { above: [{ label: "Settings", to: "/admin/settings" }] } : {}),
  },
};

const SUB = "Everything this site connects to";

export function meta() {
  return [{ title: "Integrations | Administration" }];
}

type State = IntegrationStatus["state"];

/** One tile, as the page shows it. */
type Tile = {
  id: string;
  /** The small word over the name: what the tile is for. */
  kind?: string;
  icon: KIconName;
  name: string;
  term: string;
  description: string;
  path: string;
  state: State;
  /** How it stands, as a sentence, beside its tag. */
  status: string;
  setUp: boolean;
};

/** Where each of the package's integrations sits on the page, and its icon, in the order shown. */
const PACKAGE: Record<string, { kind: string; icon: KIconName; order: number }> = {
  sso: { kind: "Sign-in", icon: "lock", order: 1 },
  payments: { kind: "Selling", icon: "bag", order: 2 },
  webhooks: { kind: "Sharing information", icon: "send", order: 3 },
  connections: { kind: "Sharing information", icon: "key", order: 4 },
  hosting: { kind: "Running the site", icon: "reports", order: 5 },
};

/** What is planned next: roadmap items, not links (shown with the package). */
const COMING: { icon: KIconName; name: string; term: string; description: string }[] = [
  {
    icon: "catalogue",
    name: "Zapier, Make and n8n",
    term: "No-code automation",
    description: "Connect to hundreds of other apps without writing code.",
  },
  {
    icon: "people",
    name: "Directory sync",
    term: "SCIM",
    description: "People added and removed automatically from your HR system or directory.",
  },
  {
    icon: "record",
    name: "Digital badges",
    term: "Open Badges",
    description: "Certificates learners can share and anyone can check.",
  },
  {
    icon: "window",
    name: "Tools inside courses",
    term: "LTI 1.3",
    description: "Open another learning tool inside a course, with its results coming back.",
  },
  {
    icon: "calendar",
    name: "Calendar feeds",
    term: "Outlook and Google Calendar",
    description: "Due dates and sessions in people's own calendars.",
  },
  {
    icon: "video",
    name: "Meeting links",
    term: "Zoom, Teams and Google Meet",
    description: "Live sessions with their meeting link and attendance taken for you.",
  },
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user: me } = await requireStaff(services, request, menuPermission(INTEGRATIONS_HOME));
  const held = me.permissions;
  const may = (to: string) => allows({ permission: menuPermission(to) }, held);
  const can = (p: Permission) => held.includes(p);
  const settings = await loadSettings(services.db, services.siteName);
  const on = Boolean(services.integrations);

  const tiles: Tile[] = [];
  if (on)
    for (const i of integrations) {
      if (!may(i.path)) continue;
      const status = await i.status(services).catch(
        (): IntegrationStatus => ({
          label: "How this stands could not be read just now. Open it to check, or try again in a minute.",
          tone: "warn",
          state: "needs",
          setUp: true,
        }),
      );
      const place = PACKAGE[i.id] ?? { kind: "Sharing information", icon: "addon" as const, order: 9 };
      tiles.push({
        id: i.id,
        kind: place.kind,
        icon: place.icon,
        name: i.name,
        term: i.term,
        description: i.description,
        path: i.path,
        state: status.state,
        status: status.label,
        setUp: status.setUp,
      });
    }
  tiles.sort((a, b) => (PACKAGE[a.id]?.order ?? 9) - (PACKAGE[b.id]?.order ?? 9));

  // Learning records: other tools sending records to the site's own store, and forwarding to the organisation's.
  if (may("/admin/xapi-connections")) {
    const connections = await listConnections(services.db);
    const forwarding = await getForwarding(services.db);
    const failing =
      forwarding?.on &&
      forwarding.lastErrorAt &&
      (!forwarding.lastOkAt || forwarding.lastErrorAt > forwarding.lastOkAt);
    const working = Boolean(forwarding?.on) || connections.some((c) => !c.revokedAt);
    const tools = connections.filter((c) => !c.revokedAt).length;
    const parts = [
      tools
        ? `${tools === 1 ? "1 other learning tool is" : `${tools} other learning tools are`} connected.`
        : "",
      forwarding?.on ? "A copy of every record goes to your own record store." : "",
    ].filter(Boolean);
    tiles.push({
      id: "learning-records",
      kind: "Sharing information",
      icon: "reports",
      // Named as its page is, and apart from Reports, Learning records, the list of the records themselves.
      name: "Learning record connections",
      term: "xAPI learning record stores",
      description:
        "Send a copy of every learning record to your organisation's own learning record store, or let other learning tools send theirs here.",
      path: "/admin/xapi-connections",
      state: failing ? "needs" : working ? "on" : "off",
      status: failing
        ? "Copies of records aren't reaching your own record store. They are still kept here."
        : parts.length
          ? parts.join(" ")
          : "Not set up yet: records are kept on this site only.",
      setUp: connections.length > 0 || forwarding !== null,
    });
  }

  const ai: Tile[] = [];
  if (may("/admin/ai")) {
    const hint = await keyHint(services.db);
    ai.push({
      id: "ai",
      icon: "spark",
      name: "AI built into this site",
      term: "Claude, with your organisation's key",
      description:
        "One key for the whole site; your organisation pays Anthropic for each request. No feature uses it yet: it will power AI features in these pages as they arrive.",
      path: "/admin/ai",
      state: settings.ai.on && hint ? "on" : "off",
      status:
        settings.ai.on && hint
          ? "On: your organisation's key is saved and switched on."
          : hint
            ? "A key is saved, but it is switched off."
            : "Not set up yet: no key has been added.",
      setUp: Boolean(hint) || settings.ai.on,
    });
  }
  if (may("/admin/claude"))
    ai.push({
      id: "claude",
      icon: "phone",
      name: "Your own Claude app",
      term: "Connect Claude",
      description:
        "Each member of staff asks the Claude app they already use to work with this site, signed in as themselves. Paid for by their own Claude plan, not by the site.",
      path: "/admin/claude",
      state: settings.claude.on ? "on" : "off",
      status: settings.claude.on
        ? "On: staff can connect their own Claude app to this site."
        : "Off: nobody can connect a Claude app to this site yet.",
      setUp: settings.claude.on,
    });

  // What the package's integrations need from this person, as on the dashboard's Actions, and selling that is
  // still in test mode.
  const needs: IntegrationAttention[] = on
    ? await integrationsAttention(on, services.db, can, new Date())
    : [];
  const testMode = tiles.some((t) => t.id === "payments" && t.state === "test");
  return {
    tiles,
    ai,
    needs: needs.map((n) => ({ ...n, text: `${n.count} ${n.count === 1 ? n.one : n.many}` })),
    testMode,
    coming: on && can("settings.manage") ? COMING : [],
    // Settings, above Integrations in the trail, only for people who may open it.
    settingsPage: can("settings.manage"),
  };
}

const TAGS: Record<State, { tone: "ok" | "warn" | "plain"; words: string }> = {
  on: { tone: "ok", words: "On" },
  off: { tone: "plain", words: "Off" },
  test: { tone: "warn", words: "Test mode" },
  needs: { tone: "warn", words: "Action needed" },
};

function TileCard({ t }: { t: Tile }) {
  const head = `tile-${t.id}`;
  const tag = TAGS[t.state];
  return (
    <section
      aria-labelledby={head}
      className="k-ixt rounded-xl border border-(--tedge) bg-(--tile)"
      data-integration={t.id}
    >
      {t.kind && <p className="k-ixk">{t.kind}</p>}
      <div className="k-ixtop">
        <span className="k-ixi" aria-hidden="true">
          <KIcon name={t.icon} size={24} />
        </span>
        <div className="min-w-0">
          <h3 id={head} className="k-ixn">
            {t.name}
          </h3>
          <p className="k-ixs">{t.term}</p>
        </div>
      </div>
      <p className="k-ixd">{t.description}</p>
      <p className="k-cs" data-integration-says="">
        {t.status}
      </p>
      <div className="k-ixf">
        <span data-integration-status="">
          <Tag tone={tag.tone}>{tag.words}</Tag>
        </span>
        <Link to={t.path} className="k-btn k-btn-alt k-btn-sm">
          {t.setUp ? "Manage" : "Set up"}
          {/* Read as one phrase, "Set up your own Claude app"; a name starting "AI" keeps its capitals. */}
          <span className="sr-only"> {lower(t.name)}</span>
        </Link>
      </div>
    </section>
  );
}

function Group({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  /** A help hint for the group (`<HelpHint>`), beside its heading. */
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} data-integrations-group={id}>
      {hint ? (
        <div className="flex items-center gap-1">
          <h2 id={id} className="k-ixh">
            {title}
          </h2>
          <span className="mt-2">{hint}</span>
        </div>
      ) : (
        <h2 id={id} className="k-ixh">
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

export default function IntegrationsPage({ loaderData }: Route.ComponentProps) {
  const { tiles, ai, needs, testMode, coming } = loaderData;
  return (
    <div className="k-page st-page st-page-wide space-y-3" data-integrations-home="">
      <PhoneHead title="Integrations" sub={SUB} />
      <p className="st-lead">
        Each one is off until you set it up and switch it on. Every change is recorded: settings in the change
        history, where they can be undone, and keys in the audit log.
      </p>
      {testMode && (
        <div
          className="k-note k-note-warn flex flex-wrap items-center justify-between gap-3"
          data-integrations-needs=""
        >
          <p>
            Sell courses is still in test mode, so nobody is charged and no money reaches your Stripe account.
            When you are ready to take real payments, go live: it needs a live key from your Stripe account.
          </p>
          <Link className="k-btn k-btn-alt k-btn-sm" to={GO_LIVE}>
            Go live with Sell courses
          </Link>
        </div>
      )}
      {needs.map((n) => (
        <div
          key={n.id}
          className={`k-note ${n.tone === "red" ? "k-note-bad" : n.tone === "amber" ? "k-note-warn" : ""} flex flex-wrap items-center justify-between gap-3`}
          data-integrations-needs={n.id}
        >
          <p>
            <strong className="font-semibold">{n.text}.</strong> {n.detail}
          </p>
          <Link className="k-btn k-btn-alt k-btn-sm" to={n.href}>
            {n.go}
            <span className="sr-only">: {n.text}</span>
          </Link>
        </div>
      ))}
      {tiles.length > 0 && (
        <Group id="set-up-h" title="Set up on this site" hint={<HelpHint id="integrations.set-up" />}>
          <div className="k-ixg">
            {tiles.map((t) => (
              <TileCard key={t.id} t={t} />
            ))}
          </div>
        </Group>
      )}
      {ai.length > 0 && (
        <Group
          id="ai-h"
          title={ai.length === 2 ? "AI: two different ways to use it" : "AI"}
          hint={<HelpHint id="integrations.ai" />}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {ai.map((t) => (
              <TileCard key={t.id} t={t} />
            ))}
          </div>
          {ai.length === 2 && (
            <section
              aria-labelledby="differ-h"
              className="mt-3 rounded-xl border border-(--tedge) bg-(--tile)"
              data-ai-differ=""
            >
              <div className="k-cb space-y-3">
                <h3 id="differ-h" className="k-ixn">
                  How they differ
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="font-semibold">AI built into this site</p>
                    <p className="k-cs">
                      For AI features in these pages as they arrive; no feature uses it yet. One key; your
                      organisation pays per request. Off until you add a key.
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold">Your own Claude app</p>
                    <p className="k-cs">
                      Used from each person's own Claude app, as themselves. Each person's plan pays. Nothing
                      to pay here.
                    </p>
                  </div>
                </div>
                <p className="k-hint">
                  Either way, AI can only do what the signed-in person may do, and every change it proposes is
                  shown to them before it is saved.
                </p>
              </div>
            </section>
          )}
        </Group>
      )}
      {coming.length > 0 && (
        <Group id="coming-h" title="Coming next">
          <ul className="k-ixg" data-integrations-coming="">
            {coming.map((c) => (
              <li key={c.name} className="k-ixt soon rounded-xl border border-(--tedge) bg-(--tile)">
                <div className="k-ixtop">
                  <span className="k-ixi" aria-hidden="true">
                    <KIcon name={c.icon} size={24} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="k-ixn">{c.name}</h3>
                    <p className="k-ixs">{c.term}</p>
                  </div>
                </div>
                <p className="k-ixd">{c.description}</p>
                <div className="k-ixf">
                  <Tag>Coming</Tag>
                  <span className="k-cs">On the roadmap</span>
                </div>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {tiles.length === 0 && ai.length === 0 && (
        <p className="k-empty">
          There is nothing here you can set up. Integrations are looked after by the people who can change
          this site's settings.
        </p>
      )}
    </div>
  );
}
