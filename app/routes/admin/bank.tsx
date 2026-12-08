import { data, Form, Link, useLocation, useNavigation } from "react-router";
import { CoursesTabs } from "~/components/courses-tabs";
import { input, secondaryButton } from "~/components/forms";
import { KIcon, PhoneHead, Tag } from "~/components/kanati";
import {
  type ListColumn,
  PanelBody,
  PanelFacts,
  PanelHead,
  PanelText,
  SelectTable,
  StandingStrip,
  type StripSegment,
  useOpenWhenChosen,
} from "~/components/list-parts";
import { Popup, PopupActions, usePopupClose } from "~/components/popup";
import { FORMATS, type Format, formatLabel, LATER_FORMATS, questionSummary } from "~/config/questions";
import type { FrameHandle, FramePanel } from "~/lib/frame";
import { oneChosen, rowsRevalidate, withoutSelection } from "~/lib/list-selection";
import { listSort, sortParam, sortRows } from "~/lib/list-sort";
import { bankPath } from "~/lib/trail";
import { requireStaff } from "~/server/admin.server";
import { deleteQuestion, getBank, listQuestions, updateBank } from "~/server/questions.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/bank";

type Loaded = Awaited<ReturnType<typeof loader>>;
type Row = Loaded["questions"][number];

const countLine = (l: Loaded) =>
  `${l.counts.all} ${l.counts.all === 1 ? "question" : "questions"} · ${l.counts.ready} ready · ${l.counts.draft} draft`;

const chosenIn = (l: Loaded, search: URLSearchParams | string) => {
  const id = oneChosen(search);
  return id ? (l.questions.find((x) => x.id === id) ?? null) : null;
};

/**
 * The right panel: the question chosen, or, with none chosen, the bank's own name, description and topics. On a
 * phone a question comes up as a sheet; with none chosen the bank's details follow the list in the page's column.
 */
function bankPanel(l: Loaded, search: URLSearchParams): FramePanel {
  const chosen = chosenIn(l, search);
  const base = `/admin/courses/banks/${l.bank.id}`;
  return {
    label: chosen ? "Question" : "About this bank",
    count: chosen ? 1 : undefined,
    content: <BankPanel d={l} />,
    sheet: chosen ? { state: "open", closeTo: `${base}${withoutSelection(search.toString())}` } : undefined,
  };
}

// The top bar names the bank as the page's heading, with its counts, Import and Add a question; the right panel
// shows the question chosen in the list.
export const handle: FrameHandle<Loaded> = {
  title: "Question bank",
  guides: ["AUT-CRS-HT-06", "AUT-CRS-HT-07"],
  frame: {
    title: "heading",
    name: (l) => l?.bank.title,
    sub: (l) => (l ? countLine(l) : null),
    actions: (l) => (l ? <BankActions bankId={l.bank.id} /> : null),
    trail: (l) => (l ? { path: bankPath(), name: l.bank.title } : undefined),
    panel: (l, at) => (l ? bankPanel(l, at.search) : undefined),
  },
};

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.bank.title ?? "Question bank"} | Question banks | Administration` }];
}

/** Choosing a question changes only the address's `sel`: every question's details are already here. */
export const shouldRevalidate = rowsRevalidate;

const SORTS = ["summary", "kind", "topic", "status"] as const;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  await requireStaff(services, request, "courses.manage");
  const bank = await getBank(services.db, params.bankId);
  if (!bank) throw data("That question bank could not be found.", { status: 404 });
  const url = new URL(request.url);
  const filters = {
    q: url.searchParams.get("q") ?? "",
    // A topic's name, or "-" for questions with no topic; left out, every topic.
    topic: url.searchParams.get("topic") ?? "",
    status: url.searchParams.get("status") ?? "",
    format: url.searchParams.get("format") ?? "",
  };
  const all = (await listQuestions(services.db, bank.id)).map((r) => {
    const summary = questionSummary(r.content);
    return {
      id: r.id,
      name: summary,
      format: r.format as Format,
      status: r.status,
      topic: r.topic,
      version: r.version,
      summary,
    };
  });
  const topics = [...new Set(all.map((x) => x.topic))].sort().map((t) => ({
    name: t,
    ready: all.filter((x) => x.topic === t && x.status === "ready").length,
    draft: all.filter((x) => x.topic === t && x.status === "draft").length,
  }));
  const q = filters.q.trim().toLowerCase();
  // The strip counts what the search and the other filters leave; its part then narrows the list.
  const left = all.filter(
    (x) =>
      (!filters.topic || x.topic === (filters.topic === "-" ? "" : filters.topic)) &&
      (!filters.format || x.format === filters.format) &&
      (!q || x.summary.toLowerCase().includes(q)),
  );
  const shown = left.filter((x) => !filters.status || x.status === filters.status);
  const raw = url.searchParams.get("sort");
  const sort = listSort(raw, SORTS, { by: "summary", down: false });
  return {
    bank: { id: bank.id, title: bank.title, description: bank.description },
    filters,
    sort,
    counts: {
      all: all.length,
      ready: all.filter((x) => x.status === "ready").length,
      draft: all.filter((x) => x.status === "draft").length,
    },
    standings: {
      ready: left.filter((x) => x.status === "ready").length,
      draft: left.filter((x) => x.status === "draft").length,
    },
    topics,
    questions: raw
      ? sortRows(shown, sort, {
          summary: (x) => x.summary,
          kind: (x) => formatLabel(x.format),
          topic: (x) => x.topic,
          status: (x) => x.status,
        })
      : shown,
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { actor } = await requireStaff(services, request, "courses.manage");
  const form = await request.formData();
  if (form.get("intent") === "delete-question") {
    const r = await deleteQuestion(services.db, actor, params.bankId, String(form.get("id") ?? ""));
    return { message: r.message, error: !r.ok };
  }
  const r = await updateBank(services.db, actor, params.bankId, {
    title: String(form.get("title") ?? ""),
    description: String(form.get("description") ?? ""),
  });
  return { message: r.message, error: !r.ok };
}

/** One kind of question in the Add a question box: its name is the link, with a line about it. */
function AddKind({ to, label, hint }: { to: string; label: string; hint: string }) {
  const close = usePopupClose();
  return (
    <div className="k-opt k-opt-l">
      <div>
        <Link to={to} onClick={close} className="font-semibold">
          {label} <span className="k-hint block font-normal">{hint}</span>
        </Link>
      </div>
    </div>
  );
}

/** Import, and Add a question: the page's one main button, which offers every kind of question there is. */
function BankActions({ bankId }: { bankId: string }) {
  const base = `/admin/courses/banks/${bankId}`;
  return (
    <>
      <Link to={`${base}/import`} className="k-btn k-btn-alt">
        <KIcon name="upload" size={16} />
        Import from a spreadsheet
      </Link>
      <Popup
        label={
          <>
            <KIcon name="plus" size={16} />
            Add a question
          </>
        }
        openerClassName="k-btn k-btn-pri"
        title="Choose the kind of question"
        intro={`Later: ${LATER_FORMATS.join(", ")}.`}
      >
        <div className="k-pick">
          {FORMATS.map((f) => (
            <AddKind
              key={f.format}
              to={`${base}/questions/new?format=${f.format}`}
              label={f.label}
              hint={f.hint}
            />
          ))}
        </div>
        <PopupActions />
      </Popup>
    </>
  );
}

/** The question chosen, with Open and Delete; with none chosen, the bank's name, description and topics. */
function BankPanel({ d }: { d: Loaded }) {
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const x = chosenIn(d, location.search);
  const base = `/admin/courses/banks/${d.bank.id}`;
  if (x)
    return (
      <PanelBody
        foot={
          <Link to={`${base}/questions/${x.id}`} className="k-btn k-btn-pri">
            Open<span className="sr-only"> the question</span>
          </Link>
        }
      >
        <PanelHead title={formatLabel(x.format)} sub={x.topic || "No topic"} />
        <PanelText>{x.summary}</PanelText>
        <PanelFacts
          facts={[
            { name: "Topic", value: x.topic || <span className="k-dim">None</span> },
            { name: "Version", value: String(x.version) },
            {
              name: "Status",
              value: (
                <Tag tone={x.status === "ready" ? "ok" : "plain"}>
                  {x.status === "ready" ? "Ready" : "Draft"}
                </Tag>
              ),
            },
          ]}
        />
        <section aria-label="Actions">
          <h4 className="k-sp-cap">Actions</h4>
          <div className="k-bulk">
            <Form method="post" action={`${base}${withoutSelection(location.search)}`}>
              <input type="hidden" name="intent" value="delete-question" />
              <input type="hidden" name="id" value={x.id} />
              <button type="submit" className="k-bi out" disabled={busy}>
                <KIcon name="x" size={16} />
                Delete<span className="sr-only"> {x.summary}</span>
              </button>
            </Form>
          </div>
        </section>
      </PanelBody>
    );
  return (
    <PanelBody>
      <Form method="post" action={`${base}${location.search}`} aria-labelledby="about-bank-h">
        <h4 id="about-bank-h" className="k-sp-cap">
          About this bank
        </h4>
        <div className="k-sp-form">
          <label htmlFor="b-title" className="k-label">
            Name
          </label>
          <input
            id="b-title"
            name="title"
            defaultValue={d.bank.title}
            required
            maxLength={200}
            className={input}
          />
          <label htmlFor="b-desc" className="k-label">
            Description (optional)
          </label>
          <textarea
            id="b-desc"
            name="description"
            defaultValue={d.bank.description}
            maxLength={2000}
            className={input}
          />
          <div>
            <button type="submit" className={secondaryButton} disabled={busy}>
              Save
            </button>
          </div>
        </div>
      </Form>
      <section aria-labelledby="topics-h">
        <h4 id="topics-h" className="k-sp-cap">
          Topics
        </h4>
        {d.topics.length === 0 ? (
          <p className="mx-3 text-(--ink2)">None yet.</p>
        ) : (
          <ul className="k-sp-rows">
            {d.topics.map((t) => (
              <li key={t.name}>
                <span>
                  {t.name || "No topic"}: {t.ready} ready, {t.draft} draft
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="k-sp-note">Choose a question in the list to see it here.</p>
    </PanelBody>
  );
}

export default function Bank({ loaderData, actionData }: Route.ComponentProps) {
  const d = loaderData;
  const location = useLocation();
  useOpenWhenChosen(chosenIn(d, location.search)?.id);
  const f = d.filters;
  const asked = new URLSearchParams(location.search).get("sort") ?? "";
  const base = `/admin/courses/banks/${d.bank.id}`;
  const extra = (f.topic ? 1 : 0) + (f.format ? 1 : 0);
  const filtered = Boolean(f.q || f.status || extra);
  const segments: StripSegment[] = [
    { key: "ready", label: "Ready", tone: "strong", count: d.standings.ready },
    { key: "draft", label: "Draft", tone: "faint", count: d.standings.draft },
  ];
  const standing = segments.reduce((n, s) => n + s.count, 0);
  const columns: ListColumn<Row>[] = [
    { header: "Question", main: true, sort: "summary", cell: () => null },
    { header: "Kind", sort: "kind", cell: (x) => formatLabel(x.format) },
    { header: "Topic", sort: "topic", cell: (x) => x.topic || <span className="k-dim">No topic</span> },
    { header: "Version", wide: true, num: true, cell: (x) => x.version },
    {
      header: "Status",
      sort: "status",
      keep: true,
      cell: (x) => (
        <Tag tone={x.status === "ready" ? "ok" : "plain"}>{x.status === "ready" ? "Ready" : "Draft"}</Tag>
      ),
    },
  ];
  // What the address goes on holding when the strip or the search asks for the list again.
  const keep = {
    q: f.q,
    topic: f.topic,
    format: f.format,
    sort: asked ? sortParam(d.sort) : "",
  };
  return (
    <div className="k-page k-lp">
      <div className="k-lp-notes">
        {/* Phones have no top bar: the bank's name, its counts and its actions are here instead. */}
        <PhoneHead title={d.bank.title} sub={countLine(d)}>
          <BankActions bankId={d.bank.id} />
        </PhoneHead>
        {d.bank.description && <p className="k-cs max-w-3xl">{d.bank.description}</p>}
        {actionData?.message && (
          <p
            role={actionData.error ? "alert" : "status"}
            className={`k-note ${actionData.error ? "k-note-bad" : "k-note-ok"}`}
          >
            {actionData.message}
          </p>
        )}
      </div>
      {standing > 0 && (
        <StandingStrip
          figure={standing}
          noun={standing === 1 ? "question" : "questions"}
          name="Where every question stands"
          param="status"
          chosen={f.status}
          segments={segments}
          keep={keep}
        />
      )}
      <Form method="get" role="search" aria-label="Find questions" className="k-ltools" preventScrollReset>
        {f.status && <input type="hidden" name="status" value={f.status} />}
        {asked && <input type="hidden" name="sort" value={sortParam(d.sort)} />}
        <label className="k-search">
          <KIcon name="search" size={16} />
          <span className="sr-only">Search questions</span>
          <input id="qf-q" name="q" type="search" defaultValue={f.q} placeholder="Search questions" />
        </label>
        <Popup
          label={
            <>
              <KIcon name="filter" size={16} className="mr-2" />
              Filters{extra ? ` (${extra})` : ""}
            </>
          }
          openerClassName="k-chip"
          title="Filter the questions"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="qf-topic" className="k-label">
                Topic
              </label>
              <select id="qf-topic" name="topic" defaultValue={f.topic} className="k-select">
                <option value="">All topics</option>
                {d.topics.map((t) => (
                  <option key={t.name} value={t.name || "-"}>
                    {t.name || "No topic"}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="qf-format" className="k-label">
                Kind of question
              </label>
              <select id="qf-format" name="format" defaultValue={f.format} className="k-select">
                <option value="">Every kind</option>
                {FORMATS.map((k) => (
                  <option key={k.format} value={k.format}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <PopupActions>
            <button type="submit" className="k-btn k-btn-pri">
              Show
            </button>
          </PopupActions>
        </Popup>
        <span className="flex-1" />
        <CoursesTabs current="banks" />
      </Form>
      <SelectTable
        caption="Questions"
        one="question"
        rows={d.questions}
        total={d.questions.length}
        columns={columns}
        sort={asked ? d.sort : { by: "", down: false }}
        pick={false}
        second={(x) => `${formatLabel(x.format)} · ${x.topic || "no topic"}`}
        empty={
          filtered ? (
            <>
              <span>No questions match.</span>
              <Link to={base} className="k-btn k-btn-alt k-btn-sm">
                Clear the filters
              </Link>
            </>
          ) : (
            "No questions yet. Choose Add a question, or import a spreadsheet."
          )
        }
      />
    </div>
  );
}
