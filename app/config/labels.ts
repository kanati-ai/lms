import * as z from "zod";

/**
 * Labels (docs/features/admin-completion.md, section 3): an organisation's own words for the site's main
 * terms, such as "Department" for Group. Blank means the standard word. Names people have typed
 * (a group called "Tate Group", a course title) are never changed.
 */

export const TERM_KEYS = ["group", "groupLead", "learner", "course", "certificate", "exam"] as const;
export type TermKey = (typeof TERM_KEYS)[number];

export const STANDARD: Record<TermKey, { one: string; many: string }> = {
  group: { one: "Group", many: "Groups" },
  groupLead: { one: "Group lead", many: "Group leads" },
  learner: { one: "Learner", many: "Learners" },
  course: { one: "Course", many: "Courses" },
  certificate: { one: "Certificate", many: "Certificates" },
  exam: { one: "Exam", many: "Exams" },
};

const word = z.string().trim().max(40, "Keep each word under 40 characters.");
const pair = z.object({ one: word, many: word }).refine((p) => (p.one === "") === (p.many === ""), {
  message: "Give both the word for one and the word for many, or leave both blank.",
});

export const labelsSchema = z.object(
  Object.fromEntries(TERM_KEYS.map((k) => [k, pair])) as Record<TermKey, typeof pair>,
);
export type Labels = z.infer<typeof labelsSchema>;

export const defaultLabels = (): Labels =>
  Object.fromEntries(TERM_KEYS.map((k) => [k, { one: "", many: "" }])) as Labels;

/** Lower case for use inside a sentence, unless the word looks like an abbreviation (CPD, HR). */
export function lower(word: string) {
  return /^[A-Z][a-z]/.test(word) || /^[A-Z]$/.test(word) ? word[0]?.toLowerCase() + word.slice(1) : word;
}

/**
 * The site's words: capitalised for headings and menus (terms.group, terms.groups), and lower case for
 * sentences (terms.lower.group). Used by every screen, email and report that names these things.
 */
export type Terms = Record<TermKey | `${TermKey}s`, string> & {
  lower: Record<TermKey | `${TermKey}s`, string>;
};

export function termsFrom(labels: Partial<Labels> | null | undefined): Terms {
  const out = {} as Record<string, string>;
  for (const k of TERM_KEYS) {
    const own = labels?.[k];
    out[k] = own?.one || STANDARD[k].one;
    out[`${k}s`] = own?.many || STANDARD[k].many;
  }
  const lowered = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, lower(v)]));
  return { ...(out as Terms), lower: lowered as Terms["lower"] };
}

export const STANDARD_TERMS = termsFrom(null);

/** Replaces the standard words in a fixed sentence (menus, headings, buttons): whole words, keeping case. */
export function relabel(text: string, terms: Terms): string {
  if (terms === STANDARD_TERMS) return text;
  let out = text;
  // Longer terms first, so "Group leads" is replaced before "Group".
  const order: (TermKey | `${TermKey}s`)[] = [
    "groupLeads",
    "groupLead",
    "groups",
    "group",
    "learners",
    "learner",
    "courses",
    "course",
    "certificates",
    "certificate",
    "exams",
    "exam",
  ];
  const standard = STANDARD_TERMS;
  // Each match becomes a numbered marker (digits only, so later words cannot match inside it), then the marker
  // becomes the organisation's word: capitalised where the standard word was, lower case where it was.
  order.forEach((k, i) => {
    out = out.replace(new RegExp(`\\b${standard[k]}\\b`, "g"), `\uE000${i}\uE000`);
    out = out.replace(new RegExp(`\\b${standard.lower[k]}\\b`, "g"), `\uE001${i}\uE001`);
  });
  return out
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => terms[order[Number(i)] as TermKey])
    .replace(/\uE001(\d+)\uE001/g, (_, i: string) => terms.lower[order[Number(i)] as TermKey]);
}

/** Which labels changed, in words, for the preview and Change history. */
export function describeLabelsChange(before: Labels, after: Labels): string[] {
  const lines: string[] = [];
  for (const k of TERM_KEYS) {
    const b = before[k];
    const a = after[k];
    if (b.one === a.one && b.many === a.many) continue;
    const show = (p: { one: string; many: string }) => (p.one ? `${p.one} / ${p.many}` : "the standard word");
    lines.push(`${STANDARD[k].one}: ${show(b)} → ${show(a)}`);
  }
  return lines.length ? lines : ["No visible change"];
}
