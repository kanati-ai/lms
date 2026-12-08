import { desc, eq } from "drizzle-orm";
import { useEffect, useMemo, useState } from "react";
import { data, Form, Link, useFetcher, useNavigation, useRevalidator } from "react-router";
import { CLAUDE_SENT, ClaudeReceivesPopup } from "~/components/claude-receives";
import { PhoneHead, Tag } from "~/components/kanati";
import { Popup, PopupActions } from "~/components/popup";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  HiddenValues,
  onOff,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSwitch,
  SettingsForm,
  SettingTextArea,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { addToClaudeLink, CLAUDE_CONNECTOR_HELP } from "~/config/claude-link";
import { CLAUDE_CONTEXT_LIMIT } from "~/config/model";
import { applyChange, loadSettings } from "~/config/store.server";
import { oauthClient, oauthConsent, user } from "~/db/schema";
import type { FrameHandle } from "~/lib/frame";
import { integrationsTrail } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { CLAUDE_CONNECTION_DAYS, MCP_PATH } from "~/server/auth";
import { endClaudeConnections, usedAt } from "~/server/claude-connect.server";
import { connectionStatus } from "~/server/course-claude.server";
import { servicesContext } from "~/server/services";
import { skillsStatus } from "~/server/skills.server";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/claude";

type Loaded = Awaited<ReturnType<typeof loader>>;

// The top bar carries the page's name and whether connections are on. For administrators the page's one setting,
// the site-wide switch, is a settings form of the next-gen look (docs/features/next-gen-look.md, "A settings
// form"), with its Changes panel; the rest of the page is for every member of staff who can open it.
export const handle: FrameHandle<Loaded> = {
  title: "Connect Claude",
  guides: ["ADM-AIS-HT-02", "ADM-AIS-EX-01"],
  frame: {
    title: "heading",
    sub: (l) => (l ? `Your own Claude app, signed in as you · ${l.on ? "On" : "Off"} for this site` : null),
    // Beside the heading: whether the person looking is connected (their own connection, not the site's).
    actions: (l) => (l ? <MineTag connected={l.mine === "connected"} /> : null),
    // Reached from the Integrations home (decision 47), as "Your own Claude app".
    trail: () => integrationsTrail(),
    panel: (l) => (l?.admin ? changesPanel() : undefined),
    panelStarts: "folded",
  },
};

export function meta() {
  return [{ title: "Connect Claude | Administration" }];
}

/** Connect Claude (docs/features/admin-assistant.md, section 2; decision 0015). */
/** A date as people read it: 9 December 2026. */
const fullDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { user: me } = await requireStaff(services, request, menuPermission("/admin/claude"));
  const settings = await loadSettings(services.db, services.siteName);
  const admin = me.permissions.includes("settings.manage");
  const rows = await services.db
    .select({
      id: oauthConsent.id,
      userId: oauthConsent.userId,
      name: user.name,
      app: oauthClient.name,
      connected: oauthConsent.createdAt,
      // Noted on the approval by the connection address (app/routes/mcp.ts), as access tokens are not stored.
      updated: oauthConsent.updatedAt,
    })
    .from(oauthConsent)
    .innerJoin(user, eq(user.id, oauthConsent.userId))
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(admin ? undefined : eq(oauthConsent.userId, me.id))
    .orderBy(desc(oauthConsent.createdAt));
  const address = `${services.baseURL}${MCP_PATH}`;
  // The person's own connection, not the site's: the page opens saying whether they are connected.
  const mine = (await connectionStatus(services.db, services.siteName, me)).state;
  return {
    on: settings.claude.on,
    // Which copy of the skills Claude is given: Kanati's latest for this version, or the built-in one (rule L14).
    skills: await skillsStatus(services.db, services.appVersion),
    context: settings.claude.context ?? "",
    admin,
    address,
    mine,
    siteName: settings.site.name,
    addToClaude: addToClaudeLink(settings.site.name, address),
    addForOrganisation: addToClaudeLink(settings.site.name, address, "organisation"),
    me: me.id,
    days: CLAUDE_CONNECTION_DAYS,
    connections: rows.map((r) => ({
      id: r.id,
      name: r.name,
      mine: r.userId === me.id,
      app: r.app || "Claude",
      connected: r.connected?.toISOString() ?? null,
      lastUsed: usedAt({ createdAt: r.connected, updatedAt: r.updated })?.toISOString() ?? null,
    })),
  };
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Record<string, string>; lines: Line[] }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "done"; ok: boolean; message: string };

/**
 * The page's settings, as the settings form holds them: the switch ("on" or "") and the organisation's own context,
 * which joins every role's briefing for their Claude (decision 0071).
 */
const FIELDS: SettingFields = {
  on: { label: "Claude connections for this site", words: onOff },
  context: {
    label: "Your organisation's context",
    words: (v) => (v.trim() ? `${v.trim().slice(0, 80)}${v.trim().length > 80 ? "…" : ""}` : "None"),
  },
};

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { user: me, actor, access } = await requireStaff(services, request, menuPermission("/admin/claude"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const admin = me.permissions.includes("settings.manage");
  // "switch" is what the page's one button sent before the switch became a settings form.
  if (intent === "apply" || intent === "preview" || intent === "switch" || intent === "undo") {
    if (!admin)
      return data<Result>(
        { stage: "done", ok: false, message: "Only administrators can switch connections on or off." },
        { status: 403 },
      );
    if (intent === "undo") {
      const r = await undoAnyChange(
        services.db,
        actor,
        access,
        String(form.get("changeId")),
        services.siteName,
      );
      return data<Result>({ stage: "done", ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 });
    }
    const on = form.get("on") === "on" || form.get("on") === "1";
    const before = (await loadSettings(services.db, services.siteName)).claude;
    // A form from before the context was added sends only the switch: the context it did not show is kept.
    const context = form.has("context") ? String(form.get("context") ?? "") : (before.context ?? "");
    const values = { on: on ? "on" : "", context };
    if (intent === "preview") {
      // Sent before the page's scripts loaded: the change to check before saving.
      return data<Result>({
        stage: "preview",
        values,
        lines: describeChanges(FIELDS, { on: before.on ? "on" : "", context: before.context ?? "" }, values),
      });
    }
    const r = await applyChange(
      services.db,
      actor,
      "claude",
      { on, context },
      { siteName: services.siteName },
    );
    if (!r.ok) return data<Result>({ stage: "errors", values, errors: r.errors }, { status: 400 });
    const switched = before.on !== on;
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: !r.changeId
        ? "Nothing had changed, so nothing was saved."
        : !switched
          ? "Saved. Your organisation's context is in every briefing from your colleagues' next request to Claude."
          : on
            ? "Claude connections are on."
            : "Claude connections are off. Existing connections stop working.",
    });
  }
  if (intent === "disconnect") {
    const [consent] = await services.db
      .select()
      .from(oauthConsent)
      .where(eq(oauthConsent.id, String(form.get("id") ?? "")));
    if (!consent)
      return data<Result>({ stage: "done", ok: false, message: "That connection has already ended." });
    if (consent.userId !== me.id && !admin)
      return data<Result>(
        { stage: "done", ok: false, message: "You can only disconnect your own connection." },
        { status: 403 },
      );
    const [named] = await services.db
      .select({ app: oauthClient.name, name: user.name })
      .from(oauthClient)
      .innerJoin(user, eq(user.id, consent.userId ?? ""))
      .where(eq(oauthClient.clientId, consent.clientId));
    // Ending a connection: its approval and every token it holds, so Claude can do nothing more until connected
    // again. Recorded in the audit log.
    await services.db.transaction((tx) =>
      endClaudeConnections(
        tx,
        actor,
        { userIds: [consent.userId ?? ""], clientId: consent.clientId },
        "disconnected",
      ),
    );
    return data<Result>({
      stage: "done",
      ok: true,
      message: `Disconnected ${named?.app || "Claude"}${named ? ` (${named.name})` : ""}. Claude can't do anything more until it's connected again.`,
    });
  }
  return data<Result>(
    { stage: "done", ok: false, message: "That action is not recognised." },
    { status: 400 },
  );
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "at a time not recorded";

export default function ConnectClaude({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const busy = useNavigation().state !== "idle";
  const result = actionData as Result | undefined;
  const saved = useMemo(() => ({ on: d.on ? "on" : "", context: d.context }), [d.on, d.context]);
  const draft = useSettingsDraft({
    fields: FIELDS,
    saved,
    start: result?.stage === "preview" || result?.stage === "errors" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeId ? (
            <>
              {result.message} The change is in the <Link to="/admin/history">change history</Link>, where it
              can be undone.
            </>
          ) : (
            result.message
          ),
        }
      : null;

  // How to connect, who is connected and what Claude can do: for every member of staff who can open the page.
  const rest = (
    <>
      <SettingGroup id="use-h" title="Use your Claude app to look things up and prepare changes">
        <SettingNote>
          <p>
            Ask in plain English, for example "who in the Leeds group is overdue on fire safety?" or "enrol
            the new starters on Data Protection, due end of March". Claude can only see and do what you can.
            Every change it prepares waits for you to check and save it here.
          </p>
        </SettingNote>
      </SettingGroup>
      <SettingGroup id="conn-h" title={d.admin ? "Connected" : "Your connections"}>
        {d.connections.length === 0 ? (
          <SettingNote>
            <p>Nobody has connected Claude yet.</p>
          </SettingNote>
        ) : (
          d.connections.map((c) => (
            <SettingRow
              key={c.id}
              label={`${c.name}${c.mine ? " (you)" : ""}`}
              help={`${c.app} · connected ${when(c.connected)} · ${c.lastUsed ? `last used ${when(c.lastUsed)}` : "not used yet"}`}
            >
              {/* Asked first, in the site's own box, naming the app, whose it is and when it was made: a
                  person may have several connections. */}
              <Popup
                label={
                  <>
                    Disconnect
                    <span className="sr-only">
                      {" "}
                      {c.app} ({c.name}), connected {when(c.connected)}
                    </span>
                  </>
                }
                openerClassName="k-btn k-btn-alt"
                disabled={busy}
                title={`Disconnect ${c.app}?`}
                intro={
                  <p>
                    {c.mine ? "Your" : `${c.name}'s`} connection, made {when(c.connected)}, ends straight
                    away. Claude will need to be connected and approved again before it can do anything here.
                  </p>
                }
              >
                <Form method="post">
                  <input type="hidden" name="intent" value="disconnect" />
                  <input type="hidden" name="id" value={c.id} />
                  <PopupActions>
                    <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
                      Disconnect
                    </button>
                  </PopupActions>
                </Form>
              </Popup>
            </SettingRow>
          ))
        )}
      </SettingGroup>
      <SettingGroup id="sent-h" title="What your Claude sends">
        <SettingNote>
          <p>
            Your conversation with Claude stays in your Claude app. The site receives only the work you ask
            Claude to send, checks it on arrival and refuses anything that looks like a conversation or
            carries personal details.
          </p>
          {/* A div: the pop-up's box cannot sit inside a paragraph. */}
          <div className="mt-2 flex flex-wrap gap-x-4">
            <ClaudeReceivesPopup />
            <Link to={CLAUDE_SENT} className="k-lnk inline-block py-1" data-claude-sent-link="">
              What your Claude has sent
            </Link>
          </div>
        </SettingNote>
      </SettingGroup>
      <SettingGroup id="can-h" title="What Claude can do">
        <SettingNote>
          <ul className="space-y-2">
            <li>
              <b>Look up</b>: courses, groups, people, progress and settings.
            </li>
            <li>
              <b>Prepare</b>: enrolments, settings changes, people (adding them, changing their details or
              user type, deactivating and reactivating), groups and who is in them, saved only by you.
            </li>
            <li>
              <b>Help in the course builder</b>: it collects the jobs you hand over, reads the course and its
              source documents, and sends back drafts of the brief, outline, pages, questions, card wording
              and icon for you to keep or discard.
            </li>
            <li>
              <b>Course icons</b>: asked outside a hand-over, it saves a checked icon straight onto a draft
              course, listed in Change history with Undo.
            </li>
            <li>
              <b>Help with a review</b>: for a reviewer or final approver who turns it on for one review, it
              reads that version of the course and the comments on it, and drafts comments for them to keep or
              discard. It cannot read any other course.
            </li>
            <li>
              <b>Never</b>: publish courses or send them for review, change a course's brief, outline, pages,
              questions or wording without you keeping the draft, or delete anything.
            </li>
          </ul>
        </SettingNote>
      </SettingGroup>
    </>
  );

  return (
    <div className="k-page st-page">
      {/* Phones have no top bar: the page's name is here instead. */}
      <PhoneHead title="Connect Claude">
        <MineTag connected={d.mine === "connected"} />
      </PhoneHead>
      <p className="st-lead">
        This page lets people use their own Claude app with this site, each signed in as themselves and paid
        for by their own Claude plan. For Claude built into the site, with one key the organisation pays for,
        see{" "}
        <a href="/admin/ai" className="k-lnk">
          AI
        </a>
        .
      </p>
      {result?.stage === "done" && (
        <p
          role={result.ok ? "status" : "alert"}
          className={`k-note mb-3 ${result.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          {result.message}
        </p>
      )}
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/claude">
          <HiddenValues values={result.values} />
        </ChangesToCheck>
      )}
      {d.on ? (
        <AddSteps d={d} />
      ) : (
        <p className="k-note k-note-warn mb-3" data-claude-off="">
          Claude connections are switched off on this site.
          {d.admin
            ? " Switch them on here first, then connect your Claude app."
            : " Ask an administrator to switch them on."}
        </p>
      )}
      {d.admin ? (
        <SettingsForm
          draft={draft}
          errors={result?.stage === "errors" ? result.errors : undefined}
          result={said}
          undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
          after={rest}
        >
          <SettingGroup id="switch-h" title="Site-wide">
            <SettingRow
              label="Claude's skills"
              help="How this site works, and each role's work, as each person's Claude is told it."
            >
              <span data-skills-copy="">
                {loaderData.skills.kanati
                  ? `Kanati's latest, published ${fullDate(loaderData.skills.published ?? "")}`
                  : `The ones that came with version ${loaderData.skills.version}`}
              </span>
            </SettingRow>
            <SettingRow
              field="on"
              help="Switched off, every connection stops working and nobody can connect their Claude until it is on again."
            >
              <SettingSwitch />
            </SettingRow>
            <SettingNote>
              <ClaudeReceivesPopup />
            </SettingNote>
          </SettingGroup>
          <SettingGroup id="context-h" title="Briefing your colleagues' Claude">
            <SettingRow
              field="context"
              help={`Each person's Claude is briefed on how this site works for their role. Add what is particular to your organisation: your industry, the words you use, your house style and example situations from your work. It joins every briefing; Claude cannot change it. No personal details, at most ${CLAUDE_CONTEXT_LIMIT.toLocaleString("en-GB")} characters.`}
              wide
            >
              <SettingTextArea
                rows={5}
                placeholder="For example: We run care homes. Say 'resident', not 'patient'. Use situations from a night shift."
              />
            </SettingRow>
            <SettingNote>
              <p>
                A connection ends after {d.days} days unused, and when its person is signed out everywhere,
                deactivated or deleted, or their email address or user type changes.
              </p>
            </SettingNote>
          </SettingGroup>
        </SettingsForm>
      ) : (
        rest
      )}
    </div>
  );
}

/** Whether the person looking at the page has their own Claude app connected. */
function MineTag({ connected }: { connected: boolean }) {
  return (
    <Tag tone={connected ? "ok" : "warn"} dot>
      <span data-claude-mine={connected ? "connected" : "not-connected"}>
        {connected ? "Connected" : "Not connected"}
      </span>
    </Tag>
  );
}

/** How often the page asks whether the person's Claude app has connected, and for how long. */
const CHECK_EVERY_MS = 5_000;
const CHECK_FOR_MS = 10 * 60_000;

/**
 * Adding the site to the person's Claude app: the link that opens Claude with the site filled in, the same by hand,
 * and whether the connection has arrived yet (docs/features/admin-assistant.md, section 2).
 */
function AddSteps({ d }: { d: Loaded }) {
  const newTab = <span className="sr-only"> (opens in a new tab)</span>;
  const inClaude = <span className="sr-only"> (opens Claude in a new tab)</span>;
  return (
    <SettingGroup id="add-h" title="Add this site to your Claude app">
      <SettingNote>
        <p>
          <a
            className="k-btn k-btn-pri"
            href={d.addToClaude}
            target="_blank"
            rel="noopener noreferrer"
            data-add-to-claude=""
          >
            Add to Claude{inClaude}
          </a>
        </p>
        <p className="mt-2">
          Claude opens with this site filled in: press Add, then sign in with your email.
        </p>
        <p className="k-em2 mt-1">
          Once added, it works wherever you use Claude with that account: on the web, the desktop app, Cowork,
          the phone apps, and Claude Code when it is signed in with your Claude account.
        </p>
        <details className="mt-3" data-claude-by-hand="">
          <summary className="k-lnk cursor-pointer py-1">Or add it by hand</summary>
          <ol className="mt-2 list-decimal space-y-2 pl-5">
            <li>
              In your Claude app, open <b>Customize</b>, then <b>Connectors</b> (on claude.ai or the Claude
              desktop app). On Team and Enterprise plans an owner adds it first, under{" "}
              <b>Organization settings</b>, <b>Connectors</b>.
            </li>
            <li>
              Press <b>+ Add</b>, then <b>Add custom connector</b>.
            </li>
            <li>
              Give it a name (this site's name, {d.siteName}, say) and paste this address:
              <span className="mt-1 flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-(--fill) px-3 py-2 font-mono text-sm break-all">
                  {d.address}
                </code>
                <CopyAddress text={d.address} />
              </span>
            </li>
            <li>
              Sign in with your email when asked (and your authenticator code, if you use one), then approve
              the connection.
            </li>
          </ol>
          <p className="mt-2">
            <a
              href={CLAUDE_CONNECTOR_HELP}
              target="_blank"
              rel="noopener noreferrer"
              className="k-lnk inline-block py-1"
            >
              Claude's help on adding a custom connector{newTab}
            </a>
          </p>
        </details>
        <p className="mt-3">
          <a
            href={d.addForOrganisation}
            target="_blank"
            rel="noopener noreferrer"
            className="k-lnk inline-block py-1"
          >
            Your organisation uses Claude Team or Enterprise? An owner adds it for everyone{inClaude}
          </a>
        </p>
        <ConnectionWait connected={d.mine === "connected"} />
      </SettingNote>
    </SettingGroup>
  );
}

function CopyAddress({ text }: { text: string }) {
  const [said, setSaid] = useState("");
  return (
    <>
      <button
        type="button"
        className="k-btn k-btn-alt k-btn-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setSaid("Copied");
          } catch {
            setSaid("Your browser would not copy it: select the address and copy it yourself.");
          }
        }}
      >
        Copy<span className="sr-only"> the connection address</span>
      </button>
      <span role="status" className="k-em2">
        {said}
      </span>
    </>
  );
}

/**
 * "Waiting for your Claude app to connect" until the connection arrives, then "Connected", without a reload: the
 * page asks for its own details every few seconds for ten minutes, only while it is in view.
 */
function ConnectionWait({ connected }: { connected: boolean }) {
  const fetcher = useFetcher<Loaded>();
  const revalidator = useRevalidator();
  const [until, setUntil] = useState(() => Date.now() + CHECK_FOR_MS);
  const [gaveUp, setGaveUp] = useState(false);
  const arrived = connected || fetcher.data?.mine === "connected";
  const load = fetcher.load;

  useEffect(() => {
    if (arrived) return;
    const check = () => {
      if (Date.now() > until) {
        setGaveUp(true);
        return;
      }
      if (document.visibilityState === "visible") void load("/admin/claude");
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [arrived, until, load]);

  // Once it has arrived, the rest of the page (the indicator by the heading, the list of connections) follows.
  const revalidate = revalidator.revalidate;
  useEffect(() => {
    if (arrived && !connected) void revalidate();
  }, [arrived, connected, revalidate]);

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <p
        role="status"
        className="flex items-center gap-2"
        data-claude-wait={arrived ? "connected" : "waiting"}
      >
        {arrived ? (
          <>
            <Tag tone="ok" dot>
              Connected
            </Tag>
            Your Claude app is connected to this site.
          </>
        ) : gaveUp ? (
          "Not connected yet."
        ) : (
          <Tag tone="warn" className="st-wait">
            Waiting for your Claude app to connect
          </Tag>
        )}
      </p>
      {gaveUp && !arrived && (
        <button
          type="button"
          className="k-btn k-btn-alt k-btn-sm"
          onClick={() => {
            setGaveUp(false);
            setUntil(Date.now() + CHECK_FOR_MS);
            void load("/admin/claude");
          }}
        >
          Check again
        </button>
      )}
    </div>
  );
}
