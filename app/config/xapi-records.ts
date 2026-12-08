/** The Learning records page's filters and verb names, shared by the page and the server (decision 0016). */

const V = {
  launched: "http://adlnet.gov/expapi/verbs/launched",
  initialized: "http://adlnet.gov/expapi/verbs/initialized",
  completed: "http://adlnet.gov/expapi/verbs/completed",
  passed: "http://adlnet.gov/expapi/verbs/passed",
  failed: "http://adlnet.gov/expapi/verbs/failed",
  answered: "http://adlnet.gov/expapi/verbs/answered",
  terminated: "http://adlnet.gov/expapi/verbs/terminated",
  abandoned: "https://w3id.org/xapi/adl/verbs/abandoned",
  satisfied: "https://w3id.org/xapi/adl/verbs/satisfied",
  waived: "https://w3id.org/xapi/adl/verbs/waived",
  voided: "http://adlnet.gov/expapi/verbs/voided",
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export type RecordFilters = {
  person: string;
  activity: string;
  verb: string;
  from: string;
  to: string;
  previews: boolean;
};

export const filtersFromParams = (p: URLSearchParams): RecordFilters => ({
  person: (p.get("person") ?? "").trim().slice(0, 120),
  activity: (p.get("activity") ?? "").trim().slice(0, 500),
  verb: (p.get("verb") ?? "").trim().slice(0, 300),
  from: /^\d{4}-\d{2}-\d{2}$/.test(p.get("from") ?? "") ? (p.get("from") as string) : "",
  to: /^\d{4}-\d{2}-\d{2}$/.test(p.get("to") ?? "") ? (p.get("to") as string) : "",
  previews: p.get("previews") === "on",
});

/** Common verbs, named for people. */
export const VERB_NAMES: Record<string, string> = {
  [V.launched]: "Launched",
  [V.initialized]: "Started",
  [V.completed]: "Completed",
  [V.passed]: "Passed",
  [V.failed]: "Failed",
  [V.answered]: "Answered",
  [V.terminated]: "Closed",
  [V.abandoned]: "Abandoned",
  [V.satisfied]: "Satisfied the course's rule",
  [V.waived]: "Waived",
  [V.voided]: "Voided",
  "http://adlnet.gov/expapi/verbs/experienced": "Experienced",
  "http://adlnet.gov/expapi/verbs/attempted": "Attempted",
  "http://adlnet.gov/expapi/verbs/progressed": "Progressed",
};

export const verbName = (id: string, display?: unknown) =>
  VERB_NAMES[id] ??
  (isObj(display) ? String(display["en-GB"] ?? display["en-US"] ?? Object.values(display)[0] ?? "") : "") ??
  id.split("/").pop() ??
  id;
