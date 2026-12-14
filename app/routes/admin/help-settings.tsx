import { useMemo, useRef, useState } from "react";
import { data, Link } from "react-router";
import { PhoneHead } from "~/components/kanati";
import {
  ChangesToCheck,
  changesPanel,
  describeChanges,
  onOff,
  SettingDependents,
  type SettingFields,
  SettingGroup,
  SettingNote,
  SettingRow,
  SettingSelect,
  SettingSwitch,
  SettingsForm,
  SettingText,
  useSettingControl,
  useSettingsDraft,
} from "~/components/settings-form";
import { menuPermission } from "~/config/admin-menu";
import { HELP_PLACES, type Help, type HelpPlace, helpSchema, PLACE_LABELS } from "~/config/help";
import { applyChange, loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { useTerms } from "~/lib/terms";
import { requireStaff } from "~/server/admin.server";
import { servicesContext } from "~/server/services";
import { ensureStarterCourses } from "~/server/starter-courses.server";
import { undoAnyChange } from "~/server/user-types.server";
import type { Route } from "./+types/help-settings";

// A settings form of the next-gen look (docs/features/next-gen-look.md, "A settings form"): each common question
// and each support option is a row, changes are listed in the Changes panel before they are saved, and saving goes
// through the configuration model with the change history and undo, as it always has.
export const handle: FrameHandle = {
  title: "Help",
  guides: ["ADM-HLP-HT-01", "ADM-HLP-HT-03", "ADM-HLP-HT-04"],
  frame: { title: "heading", sub: () => "Settings", panel: () => changesPanel(), panelStarts: "folded" },
};

export function meta() {
  return [{ title: "Help | Administration" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, menuPermission("/admin/help"));
  const s = await loadSettings(services.db, services.siteName);
  return { help: s.help, supportEmail: s.site.supportEmail };
}

type Question = Help["questions"][number];

/** The settings other than the questions, in the page's order, with their names on the page and in the changes. */
const NAMES = {
  requestsOn: { label: "Learners can ask for help from any page", inChanges: "Help requests" },
  answeredBy: { label: "Who answers" },
  emailOn: { label: "Show an email address for support", inChanges: "Support email shown" },
  contactEmail: { label: "Support email address" },
  contactNote: { label: "Note", inChanges: "Note under the support email" },
  phoneOn: { label: "Show a phone number", inChanges: "Phone" },
  phone: { label: "Phone number" },
  phoneHours: { label: "Opening hours" },
  chatOn: { label: "Live chat" },
  chatUrl: { label: "Live chat link" },
  forumOn: { label: "Community forum" },
  forumUrl: { label: "Forum link" },
  tourOn: { label: "First-visit tour" },
  planOn: { label: "A plan when starting a course" },
  startersOn: { label: "Getting-started courses" },
  videosOn: { label: "Kanati's videos in Help" },
} as const;
type Name = keyof typeof NAMES;
const SWITCHES: Name[] = [
  "requestsOn",
  "emailOn",
  "phoneOn",
  "chatOn",
  "forumOn",
  "tourOn",
  "planOn",
  "startersOn",
  "videosOn",
];
const ANSWERED_BY = [
  { value: "admins", label: "Administrators" },
  { value: "groupLeads", label: "Each group's lead, with administrators as a fallback" },
];

/** A question is held as one value: its words, its answer and where it shows, together. */
const asValue = (x: Question) => JSON.stringify({ q: x.q, a: x.a, place: x.place });
const fromValue = (v: string): Question => {
  try {
    const x = JSON.parse(v) as Partial<Question>;
    return { q: x.q ?? "", a: x.a ?? "", place: (x.place ?? "") as HelpPlace };
  } catch {
    return { q: "", a: "", place: "" };
  }
};
const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s);
function questionWords(v: string) {
  if (!v) return "Nothing";
  const x = fromValue(v);
  return `${x.q || "(no question)"}: ${short(x.a) || "(no answer)"}${x.place ? ` (${PLACE_LABELS[x.place]})` : ""}`;
}

/** Every setting on the page, in its order: the questions shown, then the support options and the tour. */
function fieldsFor(keys: string[], t: (s: string) => string = (s) => s): SettingFields {
  const answered = (v: string) => ANSWERED_BY.find((o) => o.value === v)?.label ?? v;
  return {
    ...Object.fromEntries(
      keys.map((k, i) => [
        k,
        { label: `Question ${i + 1}`, inChanges: "A common question", words: questionWords },
      ]),
    ),
    ...Object.fromEntries(
      (Object.keys(NAMES) as Name[]).map((k) => {
        const n = NAMES[k];
        const words = SWITCHES.includes(k)
          ? onOff
          : k === "answeredBy"
            ? answered
            : (v: string) => v.trim() || "None";
        return [k, { label: t(n.label), ...("inChanges" in n ? { inChanges: n.inChanges } : {}), words }];
      }),
    ),
  };
}

const questionKey = (i: number) => `question${i}`;

function held(h: Help): Record<string, string> {
  const out: Record<string, string> = {};
  h.questions.forEach((x, i) => {
    out[questionKey(i)] = asValue(x);
  });
  for (const k of Object.keys(NAMES) as Name[]) {
    const v = h[k];
    out[k] = typeof v === "boolean" ? (v ? "on" : "") : String(v);
  }
  return out;
}

/** The form's values, and the page's own key of each question sent, so a mistake shows on its own row. */
function valuesFrom(form: FormData): { help: Help; keys: string[] } {
  const qs = form.getAll("q").map(String);
  const as = form.getAll("a").map(String);
  const places = form.getAll("place").map(String);
  const sentKeys = form.getAll("qkey").map(String);
  const str = (k: string) => String(form.get(k) ?? "").trim();
  // A switch is sent as "on" (or "1", as the page sent it before).
  const on = (k: string) => form.get(k) === "on" || form.get(k) === "1";
  const questions = qs
    .map((q, i) => ({
      key: sentKeys[i] ?? questionKey(i),
      q: q.trim(),
      a: String(as[i] ?? "").trim(),
      place: ((HELP_PLACES as readonly string[]).includes(places[i] ?? "") ? places[i] : "") as HelpPlace,
    }))
    .filter((x) => x.q || x.a);
  return {
    keys: questions.map((x) => x.key),
    help: {
      questions: questions.map(({ q, a, place }) => ({ q, a, place })),
      contactEmail: str("contactEmail"),
      contactNote: str("contactNote"),
      tourOn: on("tourOn"),
      planOn: on("planOn"),
      startersOn: on("startersOn"),
      videosOn: on("videosOn"),
      requestsOn: on("requestsOn"),
      answeredBy: str("answeredBy") === "groupLeads" ? "groupLeads" : "admins",
      emailOn: on("emailOn"),
      phoneOn: on("phoneOn"),
      phone: str("phone"),
      phoneHours: str("phoneHours"),
      chatOn: on("chatOn"),
      chatUrl: str("chatUrl"),
      forumOn: on("forumOn"),
      forumUrl: str("forumUrl"),
    },
  };
}

type Line = { label: string; before: string; after: string };
type Result =
  | { stage: "preview"; values: Help; lines: Line[] }
  | { stage: "errors"; values: Record<string, string>; errors: Record<string, string> }
  | { stage: "saved"; message: string; changeId: string | null }
  | { stage: "done"; ok: boolean; message: string };

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor, access } = await requireStaff(services, request, menuPermission("/admin/help"));
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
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
  const { help: values, keys } = valuesFrom(form);
  const parsed = helpSchema.safeParse(values);
  if (!parsed.success) {
    // Each mistake on the row it is about: a question's on that question's row.
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const [first, at] = issue.path;
      const key =
        first === "questions" && typeof at === "number"
          ? (keys[at] ?? questionKey(at))
          : String(first ?? "_");
      errors[key] ??= issue.message;
    }
    return data<Result>({ stage: "errors", values: held(values), errors }, { status: 400 });
  }
  if (intent === "apply") {
    const r = await applyChange(services.db, actor, "help", parsed.data, { siteName: services.siteName });
    if (!r.ok)
      return data<Result>({ stage: "errors", values: held(values), errors: r.errors }, { status: 400 });
    await ensureStarterCourses(services.db, services.siteName, true, Boolean(services.addons));
    return data<Result>({
      stage: "saved",
      changeId: r.changeId,
      message: r.changeId
        ? "Help saved. Learners see the new help straight away."
        : "Nothing had changed, so nothing was saved.",
    });
  }
  // Sent before the page's scripts loaded: the page shows what will change, to check before saving. Questions
  // cannot be added or removed without scripts, so they are compared one for one.
  const before = (await loadSettings(services.db, services.siteName)).help;
  const n = Math.max(before.questions.length, parsed.data.questions.length);
  const qKeys = Array.from({ length: n }, (_, i) => questionKey(i));
  return data<Result>({
    stage: "preview",
    values: parsed.data,
    lines: describeChanges(fieldsFor(qKeys), held(before), held(parsed.data)),
  });
}

export default function HelpSettings({ loaderData, actionData }: Route.ComponentProps) {
  const { help, supportEmail } = loaderData;
  const result = actionData as Result | undefined;
  const { terms, t } = useTerms();
  // The page's own key for each question: the saved ones in order, then any added here since the last save.
  const savedKeys = useMemo(() => help.questions.map((_, i) => questionKey(i)), [help.questions]);
  const [added, setAdded] = useState<string[]>([]);
  const savedNow = JSON.stringify(help);
  const [seen, setSeen] = useState(savedNow);
  if (seen !== savedNow) {
    // Saved or undone: the questions added here are saved ones now, or gone.
    setSeen(savedNow);
    setAdded([]);
  }
  const nextId = useRef(0);
  const saved = useMemo(() => held(help), [help]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` is made afresh each time; it changes with `terms`
  const allFields = useMemo(() => fieldsFor([...savedKeys, ...added], t), [savedKeys, added, terms]);
  const draft = useSettingsDraft({
    fields: allFields,
    saved,
    start: result?.stage === "errors" ? result.values : undefined,
    clearOn: result?.stage === "saved" ? result : null,
  });
  // A question taken away holds nothing; one added and put back is not shown at all.
  const shown = [...savedKeys, ...added].filter((k) => draft.values[k]);
  // Each row is named by where its question now stands, so the rows read Question 1, 2, 3 down the page.
  const fields: SettingFields = { ...allFields };
  shown.forEach((k, i) => {
    const at = fields[k];
    if (at) fields[k] = { ...at, label: `Question ${i + 1}` };
  });
  const said =
    result?.stage === "saved"
      ? {
          ok: true,
          message: result.changeId ? (
            <>
              {result.message} It is in the <Link to="/admin/history">change history</Link>.
            </>
          ) : (
            result.message
          ),
        }
      : result?.stage === "done"
        ? { ok: result.ok, message: result.message }
        : null;

  function add() {
    const k = `new${nextId.current++}`;
    setAdded((list) => [...list, k]);
    draft.set(k, asValue({ q: "", a: "", place: "" }));
  }
  function remove(k: string) {
    if (k in saved) draft.set(k, "");
    else {
      draft.putBack(k);
      setAdded((list) => list.filter((x) => x !== k));
    }
  }

  return (
    <div className="k-page st-page">
      <PhoneHead title="Help" />
      <p className="st-lead">
        What learners see on their Help page and in the Help panel: common questions, the ways they can reach
        you, and the first-visit tour.
      </p>
      {result?.stage === "preview" && (
        <ChangesToCheck lines={result.lines} cancelTo="/admin/help">
          <HiddenHelp help={result.values} />
        </ChangesToCheck>
      )}
      <SettingsForm
        draft={{ ...draft, fields }}
        errors={result?.stage === "errors" ? result.errors : undefined}
        result={said}
        undo={result?.stage === "saved" && result.changeId ? { changeId: result.changeId } : null}
      >
        <SettingGroup title="Common questions">
          {shown.map((k, i) => (
            <SettingRow key={k} field={k} group wide>
              <QuestionEditor n={i + 1} onRemove={() => remove(k)} />
            </SettingRow>
          ))}
          {shown.length === 0 && (
            <SettingNote>
              <p>No questions. Learners see the support options only.</p>
            </SettingNote>
          )}
          {shown.length < 30 && (
            <SettingRow label="Another question" help="Learners see them in this order.">
              <button type="button" className="k-btn k-btn-alt" onClick={add}>
                + Add a question
              </button>
            </SettingRow>
          )}
        </SettingGroup>
        <SettingGroup title="Help requests">
          <SettingNote>
            <p>
              Learners see only the options switched on, on the Help page, in the Help panel and when they
              finish a course.
            </p>
          </SettingNote>
          <SettingRow field="requestsOn" help="The page they were on is attached.">
            <SettingSwitch />
          </SettingRow>
          <SettingDependents show={draft.values.requestsOn === "on"}>
            <SettingRow field="answeredBy">
              <SettingSelect options={ANSWERED_BY} />
            </SettingRow>
          </SettingDependents>
        </SettingGroup>
        <SettingGroup title="Email">
          <SettingRow field="emailOn">
            <SettingSwitch />
          </SettingRow>
          <SettingDependents show={draft.values.emailOn === "on"}>
            <SettingRow
              field="contactEmail"
              help={`Leave blank to use the site's own email${supportEmail ? ` (${supportEmail})` : ""}.`}
            >
              <SettingText placeholder={supportEmail || "help@example.org"} />
            </SettingRow>
            <SettingRow field="contactNote" help="Shown with the address.">
              <SettingText placeholder="We answer within two working days." />
            </SettingRow>
          </SettingDependents>
        </SettingGroup>
        <SettingGroup title="Phone">
          <SettingRow field="phoneOn">
            <SettingSwitch />
          </SettingRow>
          <SettingDependents show={draft.values.phoneOn === "on"}>
            <SettingRow field="phone">
              <SettingText placeholder="0123 456 7890" />
            </SettingRow>
            <SettingRow field="phoneHours">
              <SettingText placeholder="Monday to Friday, 9am to 5pm" />
            </SettingRow>
          </SettingDependents>
        </SettingGroup>
        <SettingGroup title="Live chat and community forum">
          <SettingRow field="chatOn" help="Your organisation's own chat service. It opens in a new window.">
            <SettingSwitch />
          </SettingRow>
          <SettingDependents show={draft.values.chatOn === "on"}>
            <SettingRow field="chatUrl">
              <SettingText placeholder="https://" />
            </SettingRow>
          </SettingDependents>
          <SettingRow field="forumOn">
            <SettingSwitch />
          </SettingRow>
          <SettingDependents show={draft.values.forumOn === "on"}>
            <SettingRow field="forumUrl">
              <SettingText placeholder="https://" />
            </SettingRow>
          </SettingDependents>
          <SettingNote>
            <p>An AI helper for learners is coming later.</p>
          </SettingNote>
        </SettingGroup>
        <SettingGroup title="First visit">
          <SettingRow
            field="tourOn"
            help={t(
              "Offers each person a short tour of each main screen the first time they open it. Help starts the tours either way.",
            )}
          >
            <SettingSwitch />
          </SettingRow>
          <SettingRow
            field="planOn"
            help="Before the first lesson of a course: what it is for, up to three quick questions, and the learner's own plan with the date they will finish."
          >
            <SettingSwitch />
          </SettingRow>
          <SettingRow
            field="startersOn"
            help="One for learners in the catalogue and one for administrators, made from the guides and kept up to date with each release. Off hides them and keeps everyone's progress."
          >
            <SettingSwitch />
          </SettingRow>
          <SettingRow
            field="videosOn"
            help="Short how-to videos from Kanati beside the guides, played from Kanati's video library with no adverts. Nothing is loaded until someone presses play. Off shows none."
          >
            <SettingSwitch />
          </SettingRow>
        </SettingGroup>
      </SettingsForm>
    </div>
  );
}

/**
 * One common question: its words, its answer and where it shows in the Help panel, held together as the row's
 * value. Its fields are sent with the form as before (`q`, `a`, `place`), with the page's key for the question.
 */
function QuestionEditor({ n, onRemove }: { n: number; onRemove: () => void }) {
  const c = useSettingControl();
  const x = fromValue(c.value);
  const set = (part: Partial<Question>) => c.set(asValue({ ...x, ...part }));
  return (
    <fieldset aria-labelledby={c.labelId} aria-describedby={c.describedBy} className="grid min-w-0 gap-3">
      <input type="hidden" name="qkey" value={c.name} />
      <label className="grid gap-1">
        <span className="k-label">Question</span>
        <input
          name="q"
          value={x.q}
          maxLength={200}
          className="k-field"
          aria-invalid={c.invalid ? true : undefined}
          onChange={(e) => set({ q: e.target.value })}
        />
      </label>
      <label className="grid gap-1">
        <span className="k-label">Answer</span>
        <textarea
          name="a"
          value={x.a}
          maxLength={2000}
          rows={3}
          className="k-field"
          aria-invalid={c.invalid ? true : undefined}
          onChange={(e) => set({ a: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="grid gap-1">
          <span className="k-label">Show in the Help panel on</span>
          <select
            name="place"
            value={x.place}
            className="k-select"
            onChange={(e) => set({ place: e.target.value as HelpPlace })}
          >
            {HELP_PLACES.map((p) => (
              <option key={p} value={p}>
                {PLACE_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="k-btn k-btn-alt st-risky" onClick={onRemove}>
          Remove question {n}
        </button>
      </div>
    </fieldset>
  );
}

/** The same help again, for the Save of a form that was sent before scripts loaded. */
function HiddenHelp({ help }: { help: Help }) {
  return (
    <>
      {help.questions.map((x, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the questions are sent in this order and never move here
        <span key={i}>
          <input type="hidden" name="q" value={x.q} />
          <input type="hidden" name="a" value={x.a} />
          <input type="hidden" name="place" value={x.place} />
        </span>
      ))}
      {(Object.keys(NAMES) as Name[]).map((k) => {
        const v = help[k];
        if (typeof v === "boolean") return v ? <input key={k} type="hidden" name={k} value="on" /> : null;
        return <input key={k} type="hidden" name={k} value={String(v)} />;
      })}
    </>
  );
}
