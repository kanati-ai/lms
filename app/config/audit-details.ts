import { fieldLabels, type SettingKey, sectionLabels } from "./model";

/**
 * What an audit log entry was about, and its details, in the words the site's pages use (app/routes/admin/audit.tsx):
 * a settings section by its name on screen, a person by name rather than the code the database keeps for them,
 * and for Claude's connections the app, where approving went back to (or would have, for a refusal) and why a
 * connection ended.
 */

/** Why a Claude connection ended (app/server/claude-connect.server.ts, ConnectionEnd), as a person would say it. */
export const CONNECTION_END_WORDS: Record<string, string> = {
  disconnected: "Disconnected on Connect Claude",
  "signed-out": "The person was signed out everywhere",
  "email-changed": "The person's email address changed",
  deactivated: "The person was deactivated",
  "type-changed": "The person's user type changed",
  deleted: "The person was deleted",
};

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for the database's own code for a record, which means nothing to a person reading the log. */
export const isRecordId = (value: string) => ID.test(value);

/**
 * What the entry was about: a settings section by its name on screen, a person's code replaced by their name (from
 * `names`), or nothing when the person is no longer there.
 */
export function auditTarget(action: string, target: string, names: ReadonlyMap<string, string>): string {
  if ((action === "settings.change" || action === "settings.undo") && isSection(target))
    return sectionLabels[target];
  if (isRecordId(target)) return names.get(target) ?? "";
  return target;
}

const isSection = (key: string): key is SettingKey => Object.hasOwn(sectionLabels, key);

type Fact = { name: string; value: string };

const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** The entry's details worth reading, each with its name; none for an action that keeps nothing more. */
export function auditDetails(action: string, target: string, details: unknown): Fact[] {
  const d = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
  const facts: Fact[] = [];
  const add = (name: string, value: string) => {
    if (value) facts.push({ name, value });
  };
  switch (action) {
    case "claude.connect":
      add("App", text(d.app));
      add("Went back to", text(d.returnsTo));
      break;
    case "claude.refuse":
      add("App", text(d.app));
      add("Would have gone back to", text(d.returnsTo));
      break;
    case "claude.disconnect":
      add("App", text(d.app));
      add("Why it ended", CONNECTION_END_WORDS[text(d.why)] ?? "");
      break;
    case "settings.change":
    case "settings.undo": {
      if (!isSection(target) || !Array.isArray(d.fields)) break;
      const labels = fieldLabels[target] ?? {};
      const names = d.fields.map((f) => labels[text(f)] ?? "").filter(Boolean);
      add("What changed", names.join(", "));
      break;
    }
    case "sign-in-check.too-many-wrong":
      add("Wrong codes", text(d.tries));
      break;
    case "sign-in-check.backup-code":
      add("Backup codes left", text(d.left));
      break;
  }
  return facts;
}
