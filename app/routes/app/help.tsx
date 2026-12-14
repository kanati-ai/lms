import { data, Link, Outlet, useFetcher } from "react-router";
import { useDemoTours } from "~/components/demo-tours";
import { FormStamp } from "~/components/form-stamp";
import { KIcon, Tag } from "~/components/kanati";
import { SupportChannels } from "~/components/support-channels";
import { demoEntry, useVisitorDemo } from "~/components/visitor-demo";
import { channelsOf } from "~/config/help";
import { loadSettings } from "~/config/store.server";
import type { FrameHandle } from "~/lib/frame";
import { formTiming, HELP_REQUEST_MS, STAMP_FIELD, TIMING_MESSAGES } from "~/server/form-timing";
import { guidesFor } from "~/server/guides.server";
import { askForHelp, cleanPlace, myRequests } from "~/server/help-requests.server";
import { markTourSeen } from "~/server/learner-notifications.server";
import { learnerCourse } from "~/server/learning.server";
import { logWarning } from "~/server/log";
import { servicesContext } from "~/server/services";
import { readOnly, requireUser } from "~/server/session.server";
import type { Route } from "./+types/help";

const SUB = "Answers, guides and ways to ask";

export const handle: FrameHandle = { title: "Help", frame: { title: "heading", sub: () => SUB } };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Help" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const s = await loadSettings(services.db, services.siteName);
  return {
    siteName: s.site.name,
    questions: s.help.questions,
    channels: channelsOf(s.help, s.site.supportEmail),
    requests: await myRequests(services.db, user.id),
    // Quick answers are already among Help's questions; the panel lists the step-by-step guides.
    guides: (await guidesFor(services, user))
      .filter((g) => g.kind !== "answer")
      .map((g) => ({ id: g.id, title: g.title, places: g.places })),
    // A Help answer opened from search (docs/features/learner-journey.md, section 2).
    open: Number(new URL(request.url).searchParams.get("open") ?? -1),
    about: await askedAbout(services.db, user.id, new URL(request.url).searchParams),
  };
}

/** What a question is about: the session or page of a course the learner is on, from the link that opened Help. */
type About = { courseId: string; itemId: string; course: string; item: string; full: boolean };

/**
 * The course and page a question is asked from ("Ask for help" on a full session, or on the plan), named only when
 * the learner is on that course, so the link can never show another course's titles.
 */
async function askedAbout(
  db: Parameters<typeof learnerCourse>[0],
  userId: string,
  q: URLSearchParams,
): Promise<About | null> {
  const place = cleanPlace({ courseId: q.get("course"), itemId: q.get("item") });
  if (!place.courseId || !place.itemId) return null;
  const lc = await learnerCourse(db, userId, place.courseId, new Date(), true);
  const item = lc?.doc.modules.flatMap((m) => m.items).find((i) => i.id === place.itemId);
  if (!lc || !item) return null;
  return {
    courseId: place.courseId,
    itemId: place.itemId,
    course: lc.doc.details.title,
    item: item.title,
    full: item.kind === "live",
  };
}

/** The question already begun for a session or a page, which the learner can change before sending. */
function askedWords(a: About): string {
  return a.full
    ? `I would like a place on ${a.item} (${a.course}), or another date.`
    : `I have a question about ${a.item} (${a.course}).`;
}

/** Sends a help request (with the page it came from); remembers a screen tour finished, skipped or declined. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const form = await request.formData();
  if (form.get("intent") === "ask") {
    // From a page the site drew, and at a person's speed (ASVS 11.1.2, app/server/form-timing.ts): one with no stamp
    // of the site's own (a script's), or sent faster than a person could write it, is refused and logged; the person
    // is told to wait a moment and send it again.
    const timing = await formTiming(form.get(STAMP_FIELD), services.secret, HELP_REQUEST_MS);
    if (timing !== "ok") {
      logWarning("form.refused", { form: "help-request", why: timing, person: user.id });
      return data({ ok: false, message: TIMING_MESSAGES[timing], id: null }, { status: 400 });
    }
    const r = await askForHelp(
      services.db,
      user,
      String(form.get("message") ?? ""),
      cleanPlace({
        path: form.get("path"),
        label: form.get("label"),
        courseId: form.get("courseId"),
        itemId: form.get("itemId"),
      }),
      services.siteName,
    );
    return data(
      r.ok
        ? { ok: true, message: "Sent. You will get the reply by email and in your notifications.", id: r.id }
        : { ok: false, message: r.message, id: null },
      { status: r.ok ? 200 : 400 },
    );
  }
  // A screen tour finished, skipped or declined (rule B52): not offered to this person again, on any device. The
  // visitor demo keeps nothing.
  if (form.get("intent") === "tour-seen") {
    const kept = readOnly(user)
      ? true
      : await markTourSeen(services.db, user.id, String(form.get("tour") ?? ""));
    return data({ ok: kept, message: "", id: null }, { status: kept ? 200 : 400 });
  }
  return data({ ok: false, message: "", id: null }, { status: 400 });
}

/** A row that is one link, with its chevron. */
function LinkLi({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="k-li">
      <span className="k-lt">{children}</span>
      <span className="k-chev">
        <KIcon name="chev" size={16} />
      </span>
    </a>
  );
}

/** Asking from Help itself. */
function AskHere({ siteName, about }: { siteName: string; about: About | null }) {
  // On the visitor demo the heading carries the lock, so nobody writes a question before finding out (decision 0030).
  const visitors = useVisitorDemo();
  const fetcher = useFetcher<{ ok: boolean; message: string }>();
  const busy = fetcher.state !== "idle";
  const failed = fetcher.data && !fetcher.data.ok;
  return (
    <section aria-labelledby="ask-h" className="k-pane k-help-ask" id="help-ask">
      <div className="k-help-askhead">
        <span className="k-lr-mark k-lr-sym" aria-hidden="true">
          <KIcon name="help" size={16} />
        </span>
        <div>
          <h2 id="ask-h" className="k-help-askt" {...demoEntry(visitors, "/help")}>
            Ask a question
          </h2>
          <p className="k-help-asks">The people who run {siteName} answer it.</p>
        </div>
      </div>
      {fetcher.data?.ok ? (
        <p role="status" className="k-note k-note-ok mx-4 mb-4">
          {fetcher.data.message}
        </p>
      ) : (
        <fetcher.Form method="post" className="k-help-askform">
          <input type="hidden" name="intent" value="ask" />
          <FormStamp />
          {about ? (
            <>
              <input type="hidden" name="path" value={`/learn/${about.courseId}?at=${about.itemId}`} />
              <input type="hidden" name="label" value={`${about.item} (${about.course})`} />
              <input type="hidden" name="courseId" value={about.courseId} />
              <input type="hidden" name="itemId" value={about.itemId} />
            </>
          ) : (
            <>
              <input type="hidden" name="path" value="/help" />
              <input type="hidden" name="label" value="Help" />
            </>
          )}
          <label htmlFor="help-ask-message" className="k-label">
            Your question
          </label>
          <p id="help-ask-about" className="k-hint" data-help-about={about ? "" : undefined}>
            {about
              ? `About ${about.item} in ${about.course}. The people who answer see which session it is.`
              : "If it is about a course, say which one."}
          </p>
          <textarea
            id="help-ask-message"
            name="message"
            rows={4}
            maxLength={4000}
            required
            aria-describedby={`help-ask-about${failed ? " help-ask-error" : ""}`}
            className="k-field"
            placeholder="For example: the video on page 2 will not play"
            defaultValue={about ? askedWords(about) : undefined}
          />
          {failed && (
            <p id="help-ask-error" role="alert" className="font-semibold text-(--badt)">
              {fetcher.data?.message}
            </p>
          )}
          <div className="k-help-askfoot">
            <button type="submit" className="k-btn k-btn-pri" disabled={busy}>
              {busy ? "Sending…" : "Send"}
            </button>
            <p className="k-help-asknote">
              You get the reply by email and in your notifications. It also shows under Your questions.
            </p>
          </div>
        </fetcher.Form>
      )}
    </section>
  );
}

const asked = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });

export default function HelpPage({ loaderData }: Route.ComponentProps) {
  const { questions, channels, requests, open, siteName } = loaderData;
  // On the visitor demo, the demo's own tours take the place of the first-visit tour (decision 0031).
  const demoTours = useDemoTours();
  const others = Boolean(channels.email || channels.phone || channels.chatUrl || channels.forumUrl);
  return (
    <div className="k-page k-lp">
      <div className="k-phead">
        <h1>Help</h1>
        <p className="k-lead">{SUB}</p>
      </div>
      {/* Opened to ask about a course's item (Ask for help), the question form comes first on a narrow screen, so
          nothing to press sits half under the bars when the page opens at it. */}
      <div className="k-lcols k-help" data-asking={loaderData.about ? "" : undefined}>
        <div className="k-stack k-help-left">
          <section aria-labelledby="faq-h" className="k-pane k-help-faq" id="help-faq">
            <div className="k-sech">
              <h2 id="faq-h">Common questions</h2>
              {questions.length > 0 && <span>Most answers are here</span>}
            </div>
            {questions.length === 0 ? (
              <p className="k-pbody k-n2">No questions have been added yet.</p>
            ) : (
              <div className="k-qa">
                {questions.map((x, i) => (
                  <details key={x.q} id={`q-${i}`} open={i === open || undefined}>
                    <summary>
                      {x.q}
                      <span className="k-chev">
                        <KIcon name="chev" size={16} />
                      </span>
                    </summary>
                    <p className="k-ans whitespace-pre-wrap">{x.a}</p>
                  </details>
                ))}
              </div>
            )}
          </section>
          <div className="k-help-more">
            <section aria-labelledby="guides-h" className="k-pane" id="help-guides">
              <div className="k-sech">
                <h2 id="guides-h">Guides</h2>
              </div>
              <ul className="k-list">
                <li>
                  <Link to="/guides" className="k-li">
                    <span className="k-lr-mark k-lr-sym" aria-hidden="true">
                      <KIcon name="guides" size={16} />
                    </span>
                    <span className="k-lt">
                      Open the guides
                      <small>
                        Step-by-step help for everything you can do here, checked against the site as it is
                        now.
                      </small>
                    </span>
                    <span className="k-chev">
                      <KIcon name="chev" size={16} />
                    </span>
                  </Link>
                </li>
              </ul>
            </section>
            <section aria-labelledby="tour-h" className="k-pane" id="help-tour">
              <div className="k-sech">
                <h2 id="tour-h">Take the tour again</h2>
              </div>
              <div className="k-pbody">
                <p className="k-n2 mb-3">
                  {demoTours
                    ? "Short walks round the demo's pages, one step at a time."
                    : "Each main screen has a short tour, one step at a time. Help on a screen starts its tour."}
                </p>
                {demoTours ? (
                  <button
                    type="button"
                    className="k-btn k-btn-alt k-btn-sm"
                    onClick={(e) => demoTours.openList(e.currentTarget)}
                  >
                    Choose a tour
                  </button>
                ) : (
                  <Link to="/home?tour=home" className="k-btn k-btn-alt k-btn-sm">
                    Take the tour of Home
                  </Link>
                )}
              </div>
            </section>
          </div>
          <section aria-labelledby="about-h" className="k-pane" id="help-about">
            <div className="k-sech">
              <h2 id="about-h">About this site</h2>
            </div>
            <ul className="k-list">
              <li>
                <LinkLi href="/accessibility">Accessibility statement</LinkLi>
              </li>
              <li>
                <LinkLi href="/ai">How this site uses AI</LinkLi>
              </li>
            </ul>
            {/* The same words as kanati.ai and the code's README. */}
            <p className="k-help-about">
              Kanati LMS. To be released under the PolyForm Shield licence: free for any organisation to use,
              change and run, for ever. Never to resell, host for others or build into a competing product.{" "}
              <a href="https://kanati.ai/licence/">The licence in plain English</a> ·{" "}
              <a href="https://polyformproject.org/licenses/shield/1.0.0">the full licence</a>
            </p>
          </section>
        </div>
        <div className="k-stack k-help-right">
          {/* Asking first, then their questions, then the more formal ways in. */}
          {channels.requestsOn && <AskHere siteName={siteName} about={loaderData.about} />}
          {requests.length > 0 && (
            <section aria-labelledby="mine-h" className="k-pane" id="help-mine">
              <div className="k-sech">
                <h2 id="mine-h">Your questions</h2>
              </div>
              <ul className="k-list k-help-qs">
                {requests.map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/help/requests/${r.id}`}
                      className="k-li k-help-q"
                      preventScrollReset
                      aria-haspopup="dialog"
                    >
                      <span className="k-lt">
                        <span className="k-help-q1">
                          <strong>{r.question || r.place || "Question"}</strong>
                          <Tag
                            tone={r.status === "answered" ? "ok" : r.status === "closed" ? "plain" : "warn"}
                          >
                            {r.status === "answered"
                              ? "Answered"
                              : r.status === "closed"
                                ? "Closed"
                                : "Waiting for a reply"}
                          </Tag>
                        </span>
                        <small>{[r.place, `asked ${asked(r.askedAt)}`].filter(Boolean).join(" · ")}</small>
                        {r.reply && (
                          <span className="k-help-reply">
                            <b>{r.reply.name || "Reply"}:</b> {r.reply.text}
                          </span>
                        )}
                      </span>
                      <span className="k-chev">
                        <KIcon name="chev" size={16} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(others || !channels.requestsOn) && (
            <section aria-labelledby="other-h" className="k-help-other" id="help-other">
              <h2 id="other-h" className="k-help-othert">
                {channels.requestsOn ? "Other ways to get help" : "Ways to get help"}
              </h2>
              {others ? (
                <SupportChannels c={channels} />
              ) : (
                <p className="k-n2">Ask your organisation's administrator.</p>
              )}
            </section>
          )}
        </div>
      </div>
      {/* One of your questions opens over this page, at its own address. */}
      <Outlet />
    </div>
  );
}
