import { data, Form } from "react-router";
import { PlainPage } from "~/components/plain-page";
import { certificateExpired } from "~/config/certificate-expiry";
import { loadSettings } from "~/config/store.server";
import { certificateByNumber } from "~/server/learning.server";
import { servicesContext } from "~/server/services";
import type { Route } from "./+types/check";

/**
 * The public certificate check (docs/features/certificates.md): anyone with a certificate's number, or its QR
 * code, can see that this site issued it, to whom, for what and whether it is still current. No sign-in. Only
 * what is printed on the certificate itself is shown, and search engines are asked not to index it.
 */

export const handle = { bareLayout: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    { title: `Check a certificate | ${loaderData?.siteName ?? "Kanati LMS"}` },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export function headers() {
  return { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" };
}

const day = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const siteName = (await loadSettings(services.db, services.siteName)).site.name;
  const asked = (params.number ?? new URL(request.url).searchParams.get("number") ?? "").trim().slice(0, 40);
  if (!asked) return { siteName, asked, found: null };
  const c = await certificateByNumber(services.db, asked);
  const found = c
    ? {
        number: c.number,
        learnerName: c.learnerName,
        courseTitle: c.courseTitle,
        organisation: c.organisation,
        cpdHours: c.cpdHours,
        completed: day(c.completedAt),
        expires: c.expiresAt ? day(c.expiresAt) : null,
        expired: certificateExpired(c.expiresAt, new Date()),
        // Withdrawn when finishing was taken back (decision 0081): said plainly, with when and why.
        withdrawn: c.withdrawnAt ? { on: day(c.withdrawnAt), why: c.withdrawnReason ?? "" } : null,
      }
    : null;
  return data({ siteName, asked, found }, { status: found ? 200 : 404 });
}

export default function Check({ loaderData: d }: Route.ComponentProps) {
  const f = d.found;
  return (
    <PlainPage
      siteName={d.siteName}
      title="Check a certificate"
      sub="Enter the number printed on a certificate to see whether it is genuine."
    >
      <div className="k-lstack max-w-xl">
        {f ? (
          <section
            aria-labelledby="result-h"
            className="k-so k-check-res"
            data-expired={f.expired ? "" : undefined}
            data-withdrawn={f.withdrawn ? "" : undefined}
          >
            <h2 id="result-h" className={f.expired || f.withdrawn ? "k-late" : undefined}>
              {f.withdrawn
                ? "Withdrawn certificate"
                : f.expired
                  ? "Genuine, but expired"
                  : "Genuine certificate"}
            </h2>
            {f.withdrawn ? (
              <p data-withdrawn-says="">
                {`${d.siteName} issued this certificate and withdrew it on ${f.withdrawn.on}${f.withdrawn.why ? `: ${f.withdrawn.why}` : ""}. It no longer stands. These are its details as issued.`}
              </p>
            ) : (
              <p>{d.siteName} issued this certificate. These are its details as issued.</p>
            )}
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
              <dt className="text-(--ink2)">Awarded to</dt>
              <dd className="font-semibold">{f.learnerName}</dd>
              <dt className="text-(--ink2)">Course</dt>
              <dd className="font-semibold">{f.courseTitle}</dd>
              <dt className="text-(--ink2)">Completed</dt>
              <dd>{f.completed}</dd>
              {f.cpdHours ? (
                <>
                  <dt className="text-(--ink2)">CPD</dt>
                  <dd>
                    {f.cpdHours} hour{f.cpdHours === 1 ? "" : "s"}
                  </dd>
                </>
              ) : null}
              {f.organisation && (
                <>
                  <dt className="text-(--ink2)">Organisation</dt>
                  <dd>{f.organisation}</dd>
                </>
              )}
              {/* The expiry it was issued with is one of its details as issued, withdrawn or not (fault 18). */}
              <dt className="text-(--ink2)">Expiry</dt>
              <dd data-check-expiry="">
                {f.withdrawn
                  ? f.expires
                    ? `Issued to expire ${f.expires}`
                    : "Issued with no expiry"
                  : f.expires
                    ? `${f.expired ? "Expired" : "Expires"} ${f.expires}`
                    : "Does not expire"}
              </dd>
              {f.withdrawn && (
                <>
                  <dt className="text-(--ink2)">Withdrawn</dt>
                  <dd>{f.withdrawn.on}</dd>
                </>
              )}
              <dt className="text-(--ink2)">Number</dt>
              <dd className="font-mono">{f.number}</dd>
            </dl>
          </section>
        ) : (
          d.asked && (
            <p role="alert" className="k-note k-note-bad">
              {d.siteName} has no certificate numbered “{d.asked}”. Check the number on the certificate and
              try again.
            </p>
          )
        )}
        <Form method="get" action="/check" className="k-so k-check-form">
          <label htmlFor="number" className="k-label">
            Certificate number
          </label>
          <p id="number-help" className="k-hint">
            Printed on the certificate, for example ABCD-2345-EFGH.
          </p>
          <input
            id="number"
            name="number"
            aria-describedby="number-help"
            autoComplete="off"
            defaultValue={f ? "" : d.asked}
            className="k-field font-mono"
          />
          <p>
            <button type="submit" className="k-btn k-btn-pri">
              Check
            </button>
          </p>
        </Form>
      </div>
    </PlainPage>
  );
}
