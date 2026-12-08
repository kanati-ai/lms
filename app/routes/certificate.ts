import { userTypeOf } from "~/config/permissions";
import { loadSettings } from "~/config/store.server";
import { certificatePdf, certificateSiteFor, checkUrlFor } from "~/server/certificates.server";
import { getCertificate } from "~/server/learning.server";
import { refusedAsNotFound } from "~/server/security-alerts.server";
import { servicesContext } from "~/server/services";
import { requireUser } from "~/server/session.server";
import type { Route } from "./+types/certificate";

/** A certificate as a PDF, for the learner it belongs to and for staff who manage people or courses. */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const user = await requireUser(services, request);
  const cert = await getCertificate(services.db, params.certId);
  const settings = await loadSettings(services.db, services.siteName);
  const perms = userTypeOf(user.role, settings.userTypes.custom).permissions;
  const staff = perms.includes("people.manage") || perms.includes("courses.manage");
  // Another person's certificate, or none: answered as not found, and recorded as a refused access (ASVS 7.2.2).
  if (!cert || (cert.userId !== user.id && !staff))
    return refusedAsNotFound(
      services,
      request,
      cert ? "another person's certificate" : "a certificate not found",
    );
  const bytes = await certificatePdf(
    cert,
    certificateSiteFor(settings),
    services.storage,
    checkUrlFor(services.baseURL, cert.number),
  );
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="certificate-${cert.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
