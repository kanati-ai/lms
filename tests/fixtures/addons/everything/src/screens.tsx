import { type ActionResult, type BlockEditProps, defineScreens } from "kanati-lms/add-on";
import { Tag } from "kanati-lms/screens";
import { useState } from "react";
import { Form } from "react-router";

/** The example add-on's screens (tests only), drawn with the product's own shared parts and classes. */

type Figures = {
  greeting: string;
  tone: string;
  showTotals: boolean;
  people: number;
  contacts: number;
  groups: number;
  courses: { id: string; title: string }[];
  enrolments: number;
  completions: number;
  results: number;
  certificates: number;
  events: Record<string, number>;
  words: number;
  files: { name: string; size: number }[];
  note: string;
};

function Said({ result }: { result?: ActionResult }) {
  if (!result) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}>
      {result.message}
    </p>
  );
}

function AdminPage({ data, result }: { data: unknown; result?: ActionResult }) {
  const d = data as Figures;
  const rows: [string, number][] = [
    ["People", d.people],
    ["People with contact details", d.contacts],
    ["Groups", d.groups],
    ["Enrolments", d.enrolments],
    ["Courses finished", d.completions],
    ["Tests handed in", d.results],
    ["Certificates", d.certificates],
    ["Words in published courses", d.words],
    ["Files kept", d.files.length],
  ];
  return (
    <div className="space-y-3.5" data-example-admin="">
      <Said result={result} />
      <section className="k-card p-5" aria-labelledby="example-figures-h">
        <h2 id="example-figures-h" className="k-ct">
          {d.greeting} <Tag tone="accent">{d.tone}</Tag>
        </h2>
        {d.showTotals && (
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
            {rows.map(([label, n]) => (
              <div key={label} className="contents">
                <dt className="text-(--tx2)">{label}</dt>
                <dd data-figure={label}>{n}</dd>
              </div>
            ))}
          </dl>
        )}
        <h3 className="mt-4 text-sm font-semibold">Courses</h3>
        {d.courses.length === 0 ? (
          <p className="k-cs">No courses yet.</p>
        ) : (
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm" data-example-courses="">
            {d.courses.map((c) => (
              <li key={c.id}>{c.title}</li>
            ))}
          </ul>
        )}
        <h3 className="mt-4 text-sm font-semibold">Events it has been told about</h3>
        <ul className="mt-1 space-y-0.5 text-sm" data-example-events="">
          {Object.keys(d.events).length === 0 ? (
            <li className="text-(--tx2)">None yet.</li>
          ) : (
            Object.entries(d.events).map(([name, n]) => (
              <li key={name} data-event={name}>
                {name}: {n}
              </li>
            ))
          )}
        </ul>
      </section>
      <section className="k-card p-5" aria-labelledby="example-do-h">
        <h2 id="example-do-h" className="k-ct">
          Try it
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Form method="post">
            <input type="hidden" name="intent" value="email" />
            <button type="submit" className="k-btn k-btn-alt">
              Email me
            </button>
          </Form>
          <Form method="post" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="intent" value="note" />
            <label htmlFor="example-note" className="text-sm">
              A note to keep
            </label>
            <input id="example-note" name="text" className="k-field" style={{ width: "14rem" }} />
            <button type="submit" className="k-btn k-btn-alt">
              Keep the note
            </button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="nudge" />
            <button type="submit" className="k-btn k-btn-alt">
              Send me the nudge
            </button>
          </Form>
          <Form method="post" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="intent" value="file" />
            <label htmlFor="example-file" className="text-sm">
              Words for a file
            </label>
            <input id="example-file" name="text" className="k-field" style={{ width: "14rem" }} />
            <button type="submit" className="k-btn k-btn-alt">
              Keep as a file
            </button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="break" />
            <button type="submit" className="k-btn k-btn-alt">
              Break on purpose
            </button>
          </Form>
        </div>
      </section>
    </div>
  );
}

function LearnerPage({ data, result }: { data: unknown; result?: ActionResult }) {
  const d = data as { greeting: string; finished: number; visits: number };
  return (
    <div className="space-y-3.5" data-example-learner="">
      <Said result={result} />
      <section className="k-card p-5" aria-labelledby="example-learner-h">
        <h2 id="example-learner-h" className="k-ct">
          {d.greeting}
        </h2>
        <p className="mt-2 text-sm">
          You have finished <b data-finished="">{d.finished}</b> {d.finished === 1 ? "course" : "courses"}.
          Counted here <b data-visits="">{d.visits}</b> {d.visits === 1 ? "time" : "times"}.
        </p>
        <Form method="post" className="mt-3">
          <button type="submit" className="k-btn k-btn-pri">
            Count me
          </button>
        </Form>
      </section>
    </div>
  );
}

function DashboardPanel({ data }: { data: unknown }) {
  const d = data as {
    people: number;
    completions: number;
    events: Record<string, number>;
    showTotals: boolean;
  };
  return (
    <p className="text-sm" data-example-panel="">
      {d.showTotals ? (
        <>
          <b>{d.people}</b> people, <b>{d.completions}</b> courses finished.
        </>
      ) : (
        "Totals are switched off in its settings."
      )}
    </p>
  );
}

function NotesPage({ data }: { data: unknown }) {
  const d = data as { notes: number };
  return (
    <section className="k-card p-5" aria-labelledby="example-notes-h" data-example-notes="">
      <h2 id="example-notes-h" className="k-ct">
        Notes kept
      </h2>
      <p className="mt-2 text-sm">
        <b>{d.notes}</b> {d.notes === 1 ? "note" : "notes"}.
      </p>
    </section>
  );
}

function BadgesPage({ data }: { data: unknown }) {
  const d = data as { badges: { courseId: string; words: string; colour: string }[] };
  return (
    <section className="k-card p-5" aria-labelledby="example-badges-h" data-example-badges="">
      <h2 id="example-badges-h" className="k-ct">
        Your badges
      </h2>
      {d.badges.length === 0 ? (
        <p className="k-cs mt-2">None yet.</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {d.badges.map((b) => (
            <li key={b.courseId} data-badge={b.colour}>
              {b.words}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SecondPanel({ data }: { data: unknown }) {
  const d = data as { courses: number };
  return (
    <p className="text-sm" data-example-second-panel="">
      <b>{d.courses}</b> courses on the site.
    </p>
  );
}

/** A flip card: words on the front, and more on the back, turned by a button. */
function FlipEdit({ data, onChange, disabled, idPrefix }: BlockEditProps) {
  const field = (key: "front" | "back", label: string) => (
    <div className="grid gap-1">
      <label htmlFor={`${idPrefix}-${key}`} className="k-label">
        {label}
      </label>
      <input
        id={`${idPrefix}-${key}`}
        className="k-field"
        value={String(data[key] ?? "")}
        disabled={disabled}
        maxLength={200}
        onChange={(e) => onChange({ ...data, [key]: e.target.value })}
      />
    </div>
  );
  return (
    <div className="grid gap-2" data-flip-edit="">
      {field("front", "Front of the card")}
      {field("back", "Back of the card")}
    </div>
  );
}
function FlipView({ data }: { data: Record<string, unknown> }) {
  const [turned, setTurned] = useState(false);
  return (
    <div className="k-card p-4" data-flip-view="">
      <p className="text-base" aria-live="polite">
        {turned ? String(data.back ?? "") : String(data.front ?? "")}
      </p>
      <button
        type="button"
        className="k-btn k-btn-alt k-btn-sm mt-2"
        aria-pressed={turned}
        onClick={() => setTurned(!turned)}
      >
        Turn the card over
      </button>
    </div>
  );
}

/** How sure are you: a question and five choices, never recorded. */
function RatingEdit({ data, onChange, disabled, idPrefix }: BlockEditProps) {
  return (
    <div className="grid gap-1" data-rating-edit="">
      <label htmlFor={`${idPrefix}-q`} className="k-label">
        What to ask
      </label>
      <input
        id={`${idPrefix}-q`}
        className="k-field"
        value={String(data.question ?? "")}
        disabled={disabled}
        maxLength={200}
        onChange={(e) => onChange({ ...data, question: e.target.value })}
      />
    </div>
  );
}
function RatingView({ data }: { data: Record<string, unknown> }) {
  const [picked, setPicked] = useState(0);
  return (
    <fieldset className="k-card p-4" data-rating-view="">
      <legend className="text-base font-semibold">{String(data.question ?? "How sure are you?")}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            aria-pressed={picked === n}
            onClick={() => setPicked(n)}
          >
            {n}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** A badge design in the Look stage: its words and its colour, with how it will look. */
function BadgeEdit({ data, onChange, disabled, idPrefix }: BlockEditProps) {
  const colours: Record<string, string> = { green: "#1D6B4C", blue: "#1F4FA8", plum: "#7A2E6B" };
  const colour = String(data.colour ?? "green");
  return (
    <div className="grid gap-3" data-badge-edit="">
      <div className="grid gap-1">
        <label htmlFor={`${idPrefix}-words`} className="k-label">
          Words on the badge
        </label>
        <input
          id={`${idPrefix}-words`}
          className="k-field"
          value={String(data.words ?? "")}
          disabled={disabled}
          maxLength={40}
          onChange={(e) => onChange({ ...data, words: e.target.value })}
        />
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${idPrefix}-colour`} className="k-label">
          Colour
        </label>
        <select
          id={`${idPrefix}-colour`}
          className="k-select"
          value={colour}
          disabled={disabled}
          onChange={(e) => onChange({ ...data, colour: e.target.value })}
        >
          <option value="green">Green</option>
          <option value="blue">Blue</option>
          <option value="plum">Plum</option>
        </select>
      </div>
      <p
        className="inline-flex w-fit rounded-full px-4 py-2 text-sm font-semibold text-white"
        style={{ background: colours[colour] ?? colours.green }}
        data-badge-preview=""
      >
        {String(data.words ?? "") || "Your badge"}
      </p>
    </div>
  );
}

export default defineScreens({
  AdminPage,
  AdminPages: { notes: NotesPage },
  LearnerPage,
  LearnerPages: { more: BadgesPage },
  DashboardPanel,
  DashboardPanels: { second: SecondPanel },
  Blocks: {
    flip: { blank: { front: "", back: "" }, Edit: FlipEdit, View: FlipView },
    rating: { blank: { question: "" }, Edit: RatingEdit, View: RatingView },
  },
  Looks: { badge: { Edit: BadgeEdit } },
});
