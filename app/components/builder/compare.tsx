import { type ReactNode, useState } from "react";
import { BlockView } from "~/components/course-player";
import { type Change, type DiffPart, pageRows, putBack, wordDiff } from "~/config/course-compare";
import { type Block, blockWords, type Item, isTextBlock, kindLabel } from "~/config/course-model";
import { findItem, useBuilder } from "./context";
import { builderUrl, Inspector, Work } from "./frame";
import { BIcon } from "./icons";

/**
 * Versions and Compare (docs/features/course-builder.md, "Versions and Compare"). The versions open from "Version n
 * is live" in the top bar. Compare sets the draft against the live version: the course map marks what changed and
 * dims the rest, the page is shown marked up (words taken out struck through, words put in underlined) or side by
 * side, and the right pane lists each change in plain words with Put it back. On publishing, the list becomes the
 * "What's new" note.
 */

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });
const people = (n: number) => `${n} ${n === 1 ? "person is" : "people are"} on it`;

/** The versions: the draft, the live version and earlier ones, opened from beside the course's state. */
export function VersionsMenu() {
  const b = useBuilder();
  const { data, changes } = b;
  const live = data.course.publishedVersion;
  if (live === null) return null;
  const saved = b.saveStatus.kind === "saved";
  return (
    <details className="b-menuwrap b-vers" data-k-pop>
      <summary className="b-vbtn" id="builder-versions" aria-haspopup="true" title="Versions">
        Version {live} is live
        <span className="sr-only">: versions</span>
        <BIcon name="down" size={16} />
      </summary>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: closes the pop-up after a choice; the choices are buttons and links. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button or link arrives here as a click. */}
      <div
        className="b-menu b-vpop"
        data-versions=""
        onClick={(e) => {
          const menu = e.currentTarget.parentElement;
          if (
            (e.target as HTMLElement).closest("button[type=button], a") &&
            menu instanceof HTMLDetailsElement
          )
            menu.open = false;
        }}
      >
        <div className="b-vrow">
          <div>
            <b>Draft</b>
            <small>
              Now ·{" "}
              {changes.length
                ? `${changes.length} ${changes.length === 1 ? "change" : "changes"} since version ${live}`
                : `the same as version ${live}`}
            </small>
          </div>
          {data.live && (
            <button
              type="button"
              className="k-btn k-btn-alt k-btn-sm"
              onClick={() => b.setComparing(true)}
              disabled={!changes.length}
            >
              Compare with version {live}
            </button>
          )}
        </div>
        {data.versions.map((v) => (
          <div key={v.version} className="b-vrow" data-version={v.version}>
            <div>
              <b>
                Version {v.version}
                {v.version === live && <em>Live</em>}
              </b>
              <small>
                Published {day(v.publishedAt)}
                {v.by ? ` by ${v.by}` : ""}
                {v.version === live
                  ? ` · ${people(v.people)}`
                  : v.notes
                    ? ` · “${v.notes.split("\n")[0]?.replace(/^- /, "")}”`
                    : ""}
              </small>
            </div>
            <a className="k-btn k-btn-alt k-btn-sm" href={`/learn/${data.course.id}?preview=${v.version}`}>
              View<span className="sr-only"> version {v.version}</span>
            </a>
            {v.version !== live && b.data.course.state === "draft" && data.canManage && (
              <b.act.Form method="post">
                <input type="hidden" name="intent" value="restore-version" />
                <input type="hidden" name="version" value={v.version} />
                <button type="submit" className="k-btn k-btn-alt k-btn-sm" disabled={!saved}>
                  Restore as draft<span className="sr-only"> (version {v.version})</span>
                </button>
              </b.act.Form>
            )}
          </div>
        ))}
        <hr />
        <a
          href={`${builderUrl(data.course.id, "publish")}#publish-versions`}
          onClick={(e) => {
            e.preventDefault();
            b.go({ stage: "publish" });
            window.setTimeout(
              () => document.getElementById("publish-versions")?.scrollIntoView({ block: "start" }),
              60,
            );
          }}
        >
          All published versions, in Publish
        </a>
      </div>
    </details>
  );
}

/** Words marked up: taken out struck through, put in underlined, each said for a screen reader too. */
export function Marked({ parts }: { parts: DiffPart[] }) {
  return (
    <>
      {parts.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the runs of one text, in order.
        <span key={i}>
          {i > 0 && " "}
          {p.kind === "same" ? (
            p.text
          ) : p.kind === "del" ? (
            <del>
              <span className="sr-only">[taken out: </span>
              {p.text}
              <span className="sr-only">]</span>
            </del>
          ) : (
            <ins>
              <span className="sr-only">[put in: </span>
              {p.text}
              <span className="sr-only">]</span>
            </ins>
          )}
        </span>
      ))}
    </>
  );
}

/** One block as the learner sees it, its words marked up against the live version's where both are words. */
function MarkedBlock({ live, draft }: { live: Block | null; draft: Block | null }) {
  if (draft && live && isTextBlock(draft) && isTextBlock(live) && draft.type === live.type) {
    const parts = wordDiff(blockWords(live), blockWords(draft));
    if (draft.type === "heading")
      return (
        <h2 className="cv-bh">
          <Marked parts={parts} />
        </h2>
      );
    return (
      <div className={draft.type === "callout" ? `cv-rule ${draft.tone ?? "note"}` : "cv-text"}>
        <p>
          <Marked parts={parts} />
        </p>
      </div>
    );
  }
  const shown = draft ?? live;
  return shown ? <BlockView block={shown} /> : null;
}

const what = (live: Block | null, draft: Block | null) =>
  !live
    ? "New in the draft"
    : !draft
      ? "Taken out in the draft"
      : JSON.stringify(live) === JSON.stringify(draft)
        ? ""
        : "Changed";

type Page = Extract<Item, { kind: "page" }>;

/** The page, as the two versions line up: marked up in one column, or side by side. */
function ComparePage({
  live,
  draft,
  view,
  version,
}: {
  live: Page | null;
  draft: Page;
  view: "mark" | "sxs";
  version: number;
}) {
  const rows = pageRows(live, draft);
  const leadParts = wordDiff(live?.lead ?? "", draft.lead ?? "");
  const titleParts = wordDiff(live?.title ?? "", draft.title);
  if (view === "mark")
    return (
      <div className="b-sheet">
        <article className="cv-card b-page b-cmp" data-compare="marked">
          <h2 className="cv-h1">
            <Marked parts={titleParts} />
          </h2>
          {(live?.lead || draft.lead) && (
            <p className="cv-lead">
              <Marked parts={leadParts} />
            </p>
          )}
          <div className="cv-body">
            {rows.map((r) => {
              const w = what(r.live, r.draft);
              return (
                <div
                  key={r.id}
                  className={`b-cblk${w ? " chg" : ""}${r.draft ? "" : " gone"}`}
                  data-compare-block={r.id}
                >
                  {w && <span className="b-what">{w}</span>}
                  <MarkedBlock live={r.live} draft={r.draft} />
                </div>
              );
            })}
          </div>
        </article>
      </div>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: two columns lined up row by row; a table would read the blocks as data.
    <div
      className="b-sxs"
      data-compare="side"
      role="group"
      aria-label={`Version ${version} beside the draft`}
    >
      <div className="b-sxh" aria-hidden="true">
        <span>
          <b>Version {version}</b> · live
        </span>
        <span>
          <b>Draft</b> · as it stands now
        </span>
      </div>
      {(live?.lead || draft.lead || live?.title !== draft.title) && (
        <div
          className={`b-pair${(live?.lead ?? "") !== (draft.lead ?? "") || live?.title !== draft.title ? " chg" : ""}`}
        >
          <div className="b-cell cv-body">
            <span className="sr-only">Version {version}: </span>
            <p className="b-ctitle2">{live?.title ?? ""}</p>
            {live?.lead && <p className="cv-lead">{live.lead}</p>}
          </div>
          <div className="b-cell cv-body">
            <span className="sr-only">Draft: </span>
            <p className="b-ctitle2">{draft.title}</p>
            {draft.lead && <p className="cv-lead">{draft.lead}</p>}
          </div>
        </div>
      )}
      {rows.map((r) => {
        const w = what(r.live, r.draft);
        return (
          <div key={r.id} className={`b-pair${w ? " chg" : ""}`}>
            <div className="b-cell cv-body">
              <span className="sr-only">Version {version}: </span>
              {r.live ? <BlockView block={r.live} /> : <p className="b-gapc">Not in version {version}</p>}
            </div>
            <div className="b-cell cv-body">
              <span className="sr-only">Draft: </span>
              {r.draft ? <BlockView block={r.draft} /> : <p className="b-gapc">Not in the draft</p>}
              {w && <span className="b-what">{w}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Comparing: the changed items on the left, the page in the middle, the changes on the right. */
export function CompareStage() {
  const b = useBuilder();
  const { doc, changes, data } = b;
  const live = data.live;
  const [view, setView] = useState<"mark" | "sxs">("mark");
  if (!live) return null;
  const changedIds = [...new Set(changes.map((c) => c.itemId).filter((x): x is string => Boolean(x)))];
  const shownId = b.itemId && changedIds.includes(b.itemId) ? b.itemId : (changedIds[0] ?? null);
  const at = findItem(doc, shownId);
  const item = at?.item ?? null;
  const liveItem = shownId ? (findItem(live.doc, shownId)?.item ?? null) : null;
  const here = changes.filter((c) => c.itemId && c.itemId === shownId);
  const elsewhere = changes.filter((c) => !c.itemId || c.itemId !== shownId);
  const people = data.versions.find((v) => v.version === live.version)?.people ?? 0;
  const back = (c: Change) => {
    b.update((d) => putBack(d, live.doc, c.id));
    b.setNotice(
      `${c.back === "take" ? "Taken out" : "Put back"}: ${c.title.toLowerCase()}. Undo brings the change again.`,
    );
  };
  const row = (c: Change, showGo: boolean): ReactNode => (
    <li key={c.id} className={`b-card${c.itemId === shownId ? "" : " adv"}`} data-change={c.id}>
      <b>{c.title}</b>
      {c.detail && <p>{c.detail}</p>}
      {!c.itemId || !showGo ? null : <p>{`“${findItem(doc, c.itemId)?.item.title ?? ""}”`}</p>}
      <div className="b-cacts">
        {b.editable && (
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            aria-label={`${c.back === "take" ? "Take it out" : "Put it back"}: ${c.title}`}
            onClick={() => back(c)}
          >
            {c.back === "take" ? "Take it out" : "Put it back"}
          </button>
        )}
        {showGo && c.itemId && findItem(doc, c.itemId) && (
          <button
            type="button"
            className="k-btn k-btn-alt k-btn-sm"
            aria-label={`Show it: ${c.title}`}
            onClick={() => b.go({ item: c.itemId })}
          >
            Show it
          </button>
        )}
      </div>
    </li>
  );
  return (
    <Work
      railLabel="Changed in the draft"
      board
      tools={[
        {
          key: "compare",
          label: `Version ${live.version} with the draft`,
          tools: [
            { key: "mark", label: "Marked up", pressed: view === "mark", onClick: () => setView("mark") },
            { key: "sxs", label: "Side by side", pressed: view === "sxs", onClick: () => setView("sxs") },
            { key: "done", label: "Done", icon: "x", onClick: () => b.setComparing(false) },
          ],
        },
      ]}
      rail={
        <>
          <h2 className="b-rh">Changed in the draft</h2>
          {changedIds.length === 0 && <p className="b-lnote">No page has changed.</p>}
          {changedIds.map((id) => {
            const it = findItem(doc, id)?.item;
            if (!it) return null;
            return (
              <button
                key={id}
                type="button"
                className={`b-ri${id === shownId ? " on" : ""}`}
                aria-current={id === shownId ? "true" : undefined}
                onClick={() => b.go({ item: id })}
              >
                <BIcon name={it.kind} size={16} />
                <span className="b-t">{it.title || kindLabel(it.kind)}</span>
              </button>
            );
          })}
        </>
      }
      panel={
        <Inspector
          title={`${changes.length} ${changes.length === 1 ? "change" : "changes"} since version ${live.version}`}
          sub="Compare"
        >
          <div className="b-pb" data-changes="">
            <p className="b-note">
              Version {live.version} is live. {people} {people === 1 ? "person is" : "people are"} part-way
              through it.
            </p>
            {item && (
              <>
                <h3 className="b-pt">On this {kindLabel(item.kind).toLowerCase()}</h3>
                <ul className="b-cards">{here.map((c) => row(c, false))}</ul>
                {here.length === 0 && <p className="b-note">This matches version {live.version}.</p>}
              </>
            )}
            <h3 className="b-pt">Elsewhere in the course</h3>
            <ul className="b-cards">{elsewhere.map((c) => row(c, true))}</ul>
            {elsewhere.length === 0 && <p className="b-note">Nothing else changed.</p>}
            <p className="b-note" style={{ marginTop: 12 }}>
              This list becomes the “What’s new” note when you publish. You can edit the note before
              publishing.
            </p>
            <button
              type="button"
              className="k-btn k-btn-alt"
              style={{ marginTop: 12 }}
              onClick={() => b.setComparing(false)}
            >
              Done comparing
            </button>
          </div>
        </Inspector>
      }
    >
      <section className="b-board" aria-labelledby="compare-h" data-compare-item={shownId ?? ""}>
        <div className="b-ctop">
          <div className="b-t">
            <h2 id="compare-h">
              {item ? item.title || kindLabel(item.kind) : "Nothing to compare on a page"}
            </h2>
            <span>Version {live.version} compared with the draft</span>
          </div>
        </div>
        {item?.kind === "page" && (liveItem === null || liveItem.kind === "page") ? (
          <ComparePage live={liveItem as Page | null} draft={item} view={view} version={live.version} />
        ) : (
          <div className="b-sheet">
            <div className="cv-card b-page">
              <p className="b-note">
                {item
                  ? liveItem
                    ? `This ${kindLabel(item.kind).toLowerCase()} has changed. See the list of changes since version ${live.version}.`
                    : `This ${kindLabel(item.kind).toLowerCase()} is new in the draft.`
                  : `These changes apply to the whole course. See the list of changes since version ${live.version}.`}
              </p>
            </div>
          </div>
        )}
      </section>
    </Work>
  );
}
