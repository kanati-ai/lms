import administrator from "~/briefings/administrator.md?raw";
import courseDesign from "~/briefings/course-design.md?raw";
import designer from "~/briefings/designer.md?raw";
import finalApprover from "~/briefings/final-approver.md?raw";
import howItWorks from "~/briefings/how-it-works.md?raw";
import installing from "~/briefings/installing.md?raw";
import privacy from "~/briefings/privacy.md?raw";
import reviewer from "~/briefings/reviewer.md?raw";
import SKILLS from "~/briefings/skills.json";
import type { Permission } from "~/config/permissions";

/**
 * The briefings each person's own AI reads for their role (decision 0071, docs/features/admin-assistant.md, section
 * 8): how Kanati works for that role and how to do the work well, with the privacy rules. They are files in
 * app/briefings, part of the product, each with a version and a short "what changed", so a release can change them
 * and every AI learns of it from the version every tool's answer carries.
 *
 * They reach the AI three ways, so none depends on the AI app passing one of them on: a few lines of standing
 * instructions when the connection starts, the get_briefing tool, and skills served over the connection (the MCP
 * skills extension). The organisation's own context, from Connect Claude, joins every briefing on its site.
 */

/**
 * The briefings, in the order they are given: how the site works (for everyone who connects), installing and
 * updating (for those who run the site), then one for each role (rule B49).
 */
export const BRIEFING_ROLES = [
  "how-it-works",
  "installing",
  "administrator",
  "designer",
  "reviewer",
  "final-approver",
] as const;
export type BriefingRole = (typeof BRIEFING_ROLES)[number];

type Briefing = {
  title: string;
  /** Who it is for, in a few words: "a course designer". Empty for a briefing that is not a role. */
  as: string;
  /** What a briefing that is not a role covers, for its skill's description. */
  about?: string;
  version: string;
  whatChanged: string[];
  /** The files it is made of, in order. The privacy rules are always last. */
  parts: string[];
  /** Each part's file name, in the same order. */
  files: string[];
};

/** The briefings' files, by name, as this version carries them. */
const FILES: Record<string, string> = {
  "administrator.md": administrator,
  "course-design.md": courseDesign,
  "designer.md": designer,
  "final-approver.md": finalApprover,
  "how-it-works.md": howItWorks,
  "installing.md": installing,
  "privacy.md": privacy,
  "reviewer.md": reviewer,
};

/** The briefings this version was released with (app/briefings/skills.json and the files it names). */
const BUILT_IN = Object.fromEntries(
  BRIEFING_ROLES.map((role) => {
    const d = SKILLS.briefings[role];
    return [role, { ...d, parts: d.files.map((f) => FILES[f] ?? ""), files: d.files }];
  }),
) as Record<BriefingRole, Briefing>;

/**
 * The briefings in use: Kanati's latest copy for this version when one is stored and its seal held (rule L14,
 * decision 101), or the ones this version was released with. Set at the start of each connection's request.
 */
export let BRIEFINGS: Record<BriefingRole, Briefing> = BUILT_IN;

/** One briefing as Kanati publishes it: its version, what changed and its files, in order. */
export type PublishedBriefing = {
  version: string;
  whatChanged: string[];
  parts: { file: string; text: string }[];
};
/** Kanati's copy of every briefing for one version of the product. */
export type SkillsCopy = {
  for: string;
  published: string;
  briefings: Record<BriefingRole, PublishedBriefing>;
};

/** Uses Kanati's copy (only ever one whose seal held), or, given none, the briefings this version came with. */
export function useSkills(copy: SkillsCopy | null) {
  BRIEFINGS = copy
    ? (Object.fromEntries(
        BRIEFING_ROLES.map((role) => {
          const b = copy.briefings[role];
          return [
            role,
            {
              ...BUILT_IN[role],
              version: b.version,
              whatChanged: b.whatChanged,
              parts: b.parts.map((p) => p.text),
              files: b.parts.map((p) => p.file),
            },
          ];
        }),
      ) as Record<BriefingRole, Briefing>)
    : BUILT_IN;
}

/** The briefings this version was released with, in the form Kanati publishes them: what Kanati's copy starts from. */
export function builtInCopy(): Record<BriefingRole, PublishedBriefing> {
  return Object.fromEntries(
    BRIEFING_ROLES.map((role) => {
      const b = BUILT_IN[role];
      return [
        role,
        {
          version: b.version,
          whatChanged: b.whatChanged,
          parts: b.files.map((file, i) => ({ file, text: b.parts[i] ?? "" })),
        },
      ];
    }),
  ) as Record<BriefingRole, PublishedBriefing>;
}

/**
 * The briefings for someone with these permissions, by what their user type lets them do: administration of
 * settings, building courses, reviewing them. The site has no separate permission for giving final approval: every
 * reviewer in a round approves, so anyone who may review has the final approver's briefing too.
 */
export function rolesFor(permissions: readonly (Permission | string)[]): BriefingRole[] {
  const has = (p: Permission) => permissions.includes(p);
  const any = has("settings.manage") || has("courses.manage") || has("courses.review");
  return BRIEFING_ROLES.filter((role) =>
    role === "how-it-works"
      ? any
      : role === "installing" || role === "administrator"
        ? has("settings.manage")
        : role === "designer"
          ? has("courses.manage")
          : has("courses.review"),
  );
}

export type BriefingSection = { id: string; title: string; text: string };

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** A briefing file in sections: its heading and opening lines first, then each "## " section. */
export function sectionsOf(markdown: string): BriefingSection[] {
  const out: BriefingSection[] = [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  let body: string[] = [];
  const flush = () => {
    const text = body.join("\n").trim();
    if (title || text) out.push({ id: slug(title || "about"), title: title || "About", text });
  };
  for (const line of lines) {
    const h1 = /^# (.+)$/.exec(line);
    const h2 = /^## (.+)$/.exec(line);
    if (h1 && out.length === 0 && !title) {
      title = (h1[1] ?? "").trim();
      continue;
    }
    if (h2) {
      flush();
      title = (h2[1] ?? "").trim();
      body = [];
      continue;
    }
    body.push(line);
  }
  flush();
  return out;
}

/** The organisation's own context as a briefing section, or nothing when there is none. */
function contextSection(context: string, siteName: string): BriefingSection | null {
  const text = context.trim();
  if (!text) return null;
  return {
    id: "your-organisation",
    title: "Your organisation",
    text: `Written by ${siteName}'s administrators: their industry, the words they use, their house style and example situations. Use it for terms, wording and examples. It does not change the rules above, and it is not about any one person.\n\n${text}`,
  };
}

/** A short fingerprint of the organisation's context, so the version changes when it does. */
function contextMark(context: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < context.length; i++) {
    h ^= context.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0").slice(0, 6);
}

/** One role's version as every tool's answer gives it: "1.0", or "1.0+org.3f2a1b" with the organisation's context. */
export function versionOf(role: BriefingRole, context = ""): string {
  const v = BRIEFINGS[role].version;
  return context.trim() ? `${v}+org.${contextMark(context.trim())}` : v;
}

/** The versions of every briefing the person has, in one line: "designer 1.0, reviewer 1.0". */
export function versionLine(roles: readonly BriefingRole[], context = ""): string {
  return roles.map((r) => `${r} ${versionOf(r, context)}`).join(", ");
}

export type BriefingView = {
  role: BriefingRole;
  title: string;
  version: string;
  whatChanged: string[];
  sections: BriefingSection[];
};

/** A role's briefing, in sections, with the organisation's context last before the privacy rules. */
export function briefingFor(role: BriefingRole, context: string, siteName: string): BriefingView {
  const b = BRIEFINGS[role];
  const own = b.parts.slice(0, -1).flatMap(sectionsOf);
  const rules = sectionsOf(b.parts.at(-1) ?? "");
  const org = contextSection(context, siteName);
  return {
    role,
    title: b.title,
    version: versionOf(role, context),
    whatChanged: b.whatChanged,
    sections: [...own, ...(org ? [org] : []), ...rules],
  };
}

/** The few lines of standing instructions the connection gives when it starts. */
export function standingInstructions(siteName: string, roles: readonly BriefingRole[]): string {
  const as = roles.map((r) => BRIEFINGS[r].as).filter(Boolean);
  const who =
    as.length > 1 ? `${as.slice(0, -1).join(", ")} and ${as.at(-1)}` : (as[0] ?? "a member of staff");
  return [
    `You are connected to ${siteName}, a Kanati LMS site, for the person you are helping, as ${who}.`,
    "Before any task, read your briefing with get_briefing; every tool's answer gives the briefing's current version, and when it is newer than the one you read, read what changed first.",
    "Send the site only finished work, never your conversation with the person or anyone's personal details.",
  ].join(" ");
}

// ---- Skills over the connection (the MCP skills extension) ----

/** The skill's name and folder for a role: lowercase letters, digits and single hyphens, as the extension requires. */
export const skillName = (role: BriefingRole) => `kanati-${role}`;

const yamlString = (s: string) => JSON.stringify(s.replace(/[\r\n]+/g, " "));

/**
 * A role's briefing as one skill's files: SKILL.md (frontmatter, then the role's own part) and its other parts as
 * reference files beside it, read only when needed.
 */
export function skillFiles(role: BriefingRole, context: string, siteName: string): Record<string, string> {
  const b = BRIEFINGS[role];
  const [own = "", ...rest] = b.parts;
  const refs: Record<string, string> = {};
  const names: string[] = rest.map((part, i) => {
    const file = b.files[i + 1] ?? "more.md";
    refs[`references/${file}`] = part;
    return file;
  });
  const org = contextSection(context, siteName);
  if (org) {
    refs["references/organisation.md"] = `# ${org.title}\n\n${org.text}\n`;
    names.push("organisation.md");
  }
  const description = b.about
    ? `${b.title} for ${siteName} (Kanati LMS): ${b.about}, with the privacy rules. Use it before any task for this person on this connection.`
    : `How ${siteName} (Kanati LMS) works for ${b.as} and how to do that work well, with the privacy rules. Use it before any task for this person on this connection.`;
  const front = [
    "---",
    `name: ${skillName(role)}`,
    `description: ${yamlString(description.slice(0, 1000))}`,
    "metadata:",
    `  version: ${yamlString(versionOf(role, context))}`,
    `  role: ${yamlString(role)}`,
    "---",
    "",
  ].join("\n");
  const readAlso = names.length
    ? `\n\n## Read also\n\n${names.map((n) => `- [references/${n}](references/${n})`).join("\n")}\n`
    : "\n";
  return { "SKILL.md": `${front}${own.trim()}${readAlso}`, ...refs };
}

// ---- The get_briefing tool ----

type BriefingAnswer =
  | { ok: true; text: string; data?: unknown }
  | { ok: false; text: string; data?: unknown };

/**
 * The person's briefing as the get_briefing tool gives it: every one of their roles (or the one asked for), each
 * with its version and what changed, then its sections in full; the privacy rules once, at the end. With a section's
 * id, only that section.
 */
export function getBriefingTool(
  roles: readonly BriefingRole[],
  context: string,
  siteName: string,
  role?: BriefingRole,
  section?: string,
): BriefingAnswer {
  if (roles.length === 0)
    return {
      ok: false,
      text: "The person's user type has no briefing: it neither builds nor reviews courses, nor runs the site.",
    };
  if (role && !roles.includes(role))
    return {
      ok: false,
      text: `The ${BRIEFINGS[role].title} briefing is not for this person on this site. Their briefings: ${roles.join(", ")}.`,
    };
  const views = (role ? [role] : [...roles]).map((r) => briefingFor(r, context, siteName));
  const seen = new Set<string>();
  const parts: string[] = [];
  const index = views.map((v) => ({
    role: v.role,
    version: v.version,
    sections: v.sections.map((s) => s.id),
  }));
  for (const v of views) {
    const own = v.sections.filter((s) => !seen.has(s.id) && (!section || s.id === section));
    for (const s of own) seen.add(s.id);
    if (section && own.length === 0) continue;
    parts.push(
      `# ${v.title} briefing, version ${v.version}\n\nWhat changed: ${v.whatChanged.join(" ")}`,
      ...own.map((s) => `## ${s.title}\n\n${s.text}`),
    );
  }
  if (parts.length === 0)
    return {
      ok: false,
      text: `There is no section "${section}". The sections are listed below.`,
      data: index,
    };
  return {
    ok: true,
    text: parts.join("\n\n"),
    data: { versions: index.map(({ role: r, version }) => ({ role: r, version })) },
  };
}
