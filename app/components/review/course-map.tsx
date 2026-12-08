import { CvIcon, type CvIconName } from "~/components/course-view/icons";
import { type Item, kindLabel, ownTitle } from "~/config/course-model";
import { moduleMinutes, type Times, type ViewPart } from "~/config/course-view";

const KIND_ICON: Record<Item["kind"], CvIconName> = {
  page: "page",
  video: "video",
  document: "doc",
  scorm: "pack",
  check: "practice",
  exam: "test",
  scenario: "branch",
  example: "practice",
  slides: "doc",
  audio: "sound",
  evidence: "photo",
  live: "date",
  form: "page",
};

/**
 * The course on the review's Overview, as the designer's Design screen draws it (decision 0072, the agreed design:
 * "reviewers see the same screen with fewer controls"): one card for each module, its number in the module's colour,
 * and its items in order, each with its kind and minutes. Choosing an item opens it to read and comment on. An item
 * that changed since the last round, or has open comments, says so on its line. Every item's minutes, and each
 * module's, are the learner's (`itemTimes` and `moduleMinutes`, decision 0081), so the cards agree with the
 * designer's.
 */
export function ReviewMap({
  parts,
  changed,
  commented,
  since,
  onOpen,
  time,
  times,
}: {
  parts: ViewPart[];
  /** Whether a page changed since the round before (never in a first round). */
  changed: (itemId: string) => boolean;
  /** How many open comments a page has. */
  commented: (itemId: string) => number;
  since: number | null;
  onOpen: (itemId: string) => void;
  /** The course's time as learners are told it ("about 45 minutes", from `courseTimeWords`; decision 0083). */
  time: string;
  /** Each item's minutes as learners are told them (`itemTimes`). */
  times: Times;
}) {
  const modules = parts.filter((p) => !p.test).length;
  return (
    <section className="rv-mods" aria-labelledby="review-modules" data-review-map="">
      <div className="rv-modsh">
        <h2 id="review-modules">Modules</h2>
        <small>
          {modules} {modules === 1 ? "module" : "modules"}
          {time ? ` · ${time}` : ""}
        </small>
      </div>
      <div className="rv-mgrid">
        {parts.map((p) => {
          const mins = moduleMinutes(times, p.module.items);
          const name = p.test ? "Exam" : ownTitle(p.module.title) || `Module ${p.number}`;
          return (
            <article
              key={p.module.id}
              className={`rv-mod${p.module.colour ? " rv-modcol" : ""}`}
              data-c={p.module.colour}
              aria-labelledby={`rv-mod-${p.module.id}`}
              data-review-module={p.number}
            >
              <div className="rv-modh">
                <span className="rv-mnum tabular-nums" aria-hidden="true">
                  {p.test ? <CvIcon name="test" size={16} /> : p.number}
                </span>
                <h3 id={`rv-mod-${p.module.id}`}>
                  {!p.test && <span className="sr-only">Module {p.number}: </span>}
                  {name}
                </h3>
                <small className="tabular-nums">
                  {p.pages.length} {p.pages.length === 1 ? "item" : "items"}
                  {mins ? ` · ${mins} min` : ""}
                </small>
              </div>
              <ul>
                {p.pages.map((pg) => {
                  const chg = changed(pg.item.id);
                  const n = commented(pg.item.id);
                  const m = times.get(pg.item.id);
                  return (
                    <li key={pg.item.id}>
                      <button
                        type="button"
                        className="rv-mit"
                        data-map-item={pg.item.id}
                        onClick={() => onOpen(pg.item.id)}
                      >
                        <CvIcon name={KIND_ICON[pg.item.kind]} size={16} />
                        <span className="rv-mitt">
                          <b>{pg.item.title || kindLabel(pg.item.kind)}</b>
                          <small>
                            {kindLabel(pg.item.kind)}
                            {m ? ` · ${m} min` : ""}
                            {chg && since !== null ? ` · changed since round ${since}` : ""}
                            {n ? ` · ${n} open ${n === 1 ? "comment" : "comments"}` : ""}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}
