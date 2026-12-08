/**
 * What can be imported, and how spreadsheet column headings are matched to fields.
 * Shared by the import screen (in the browser) and the server.
 */
/** People only; people allocated into groups; or groups themselves. */
export type ImportKind = "people" | "members" | "groups";

export const importKinds: { kind: ImportKind; label: string; hint: string }[] = [
  {
    kind: "people",
    label: "People",
    hint: "One row per person. People are matched by email address: existing people are updated, never duplicated, and nobody is deleted.",
  },
  {
    kind: "members",
    label: "People allocated into groups",
    hint: "One row per person, with their group. People are matched by email address and updated, never duplicated or deleted. Groups named in the file are created if they don't exist.",
  },
  {
    kind: "groups",
    label: "Groups",
    hint: "One row per group. Groups are matched by Ref No, then by name: existing groups are updated, others are added. A blank cell leaves that detail as it is.",
  },
];

export const importFields = {
  people: [
    { key: "name", label: "Name", required: true },
    { key: "email", label: "Email", required: true },
    { key: "userType", label: "User type", required: false },
  ],
  members: [
    { key: "name", label: "Name", required: true },
    { key: "email", label: "Email", required: true },
    { key: "userType", label: "User type", required: false },
    { key: "groupName", label: "Group name", required: false },
    { key: "groupRef", label: "Group Ref No", required: false },
  ],
  groups: [
    { key: "name", label: "Group name", required: true },
    { key: "ref", label: "Ref No", required: false },
    { key: "description", label: "Description", required: false },
    { key: "leadEmail", label: "Group lead's email", required: false },
  ],
} as const;

export type PeopleRow = {
  name?: string;
  email?: string;
  userType?: string;
  groupName?: string;
  groupRef?: string;
};
export type GroupsRow = { name?: string; ref?: string; description?: string; leadEmail?: string };

/** The headings in each template. */
export const templateHeadings: Record<ImportKind, string[]> = {
  people: ["Name", "Email", "User type"],
  members: ["Name", "Email", "User type", "Group name", "Group Ref No"],
  groups: ["Group name", "Ref No", "Description", "Group lead's email"],
};

const synonyms: Record<"people" | "groups", Record<string, string[]>> = {
  people: {
    name: [
      "name",
      "full name",
      "fullname",
      "person",
      "learner",
      "learner name",
      "employee",
      "employee name",
      "staff name",
    ],
    email: ["email", "email address", "e-mail", "e-mail address", "work email", "mail"],
    userType: ["user type", "type", "role", "lms role", "access"],
    groupName: [
      "group",
      "group name",
      "company",
      "company name",
      "organisation",
      "organization",
      "employer",
      "member company",
      "member",
      "business",
    ],
    groupRef: [
      "group ref",
      "group ref no",
      "ref",
      "ref no",
      "reference",
      "membership no",
      "membership number",
      "member no",
      "member number",
      "company number",
      "account number",
    ],
  },
  groups: {
    name: [
      "name",
      "group",
      "group name",
      "company",
      "company name",
      "organisation",
      "organization",
      "member",
      "member company",
      "business",
    ],
    ref: [
      "ref",
      "ref no",
      "reference",
      "membership no",
      "membership number",
      "member no",
      "member number",
      "company number",
      "account number",
    ],
    description: ["description", "notes", "region", "about"],
    leadEmail: [
      "lead",
      "lead email",
      "group lead",
      "group lead's email",
      "group lead email",
      "contact email",
      "admin email",
      "primary contact email",
      "main contact email",
    ],
  },
};

const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** For each column heading, the field it most likely holds, or "" for "Don't import". Each field is used once. */
export function suggestMapping(kind: ImportKind, headings: string[]): string[] {
  const used = new Set<string>();
  const allowed = new Set<string>(importFields[kind].map((f) => f.key));
  const table = synonyms[kind === "groups" ? "groups" : "people"];
  return headings.map((h) => {
    const n = normalise(h);
    for (const [field, words] of Object.entries(table)) {
      if (used.has(field) || !allowed.has(field)) continue;
      if (words.some((w) => normalise(w) === n)) {
        used.add(field);
        return field;
      }
    }
    return "";
  });
}

/** Turns the spreadsheet's rows into field values, using the chosen mapping. Cells are trimmed. */
export function applyMapping(mapping: string[], rows: string[][]): Record<string, string>[] {
  return rows.map((cells) => {
    const out: Record<string, string> = {};
    mapping.forEach((field, i) => {
      if (field) out[field] = String(cells[i] ?? "").trim();
    });
    return out;
  });
}

export const MAX_ROWS = 5000;
