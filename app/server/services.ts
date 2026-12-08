import { createContext } from "react-router";
import type { AddonListSource } from "~/server/addons/published.server";
import type { Auth } from "~/server/auth";
import type { Database } from "~/server/db";
import type { EmailSender } from "~/server/email/types";
import type { FeedbackHost } from "~/server/feedback.server";
import type { StatisticsHost } from "~/server/statistics.server";
import type { Storage } from "~/server/storage/types";

/** Everything a route needs from its host, supplied by the entry point (Node.js or Cloudflare). */
export interface AppServices {
  db: Database;
  auth: Auth;
  storage: Storage;
  appVersion: string;
  /** The site's secret, for encrypting sensitive values at rest. */
  secret: string;
  siteName: string;
  /** Sends the LMS's own emails (welcome emails); sign-in emails go through `auth`. */
  email: EmailSender;
  /** The site's public address, for links in emails. */
  baseURL: string;
  /** The separate address SCORM packages run from (decision 0008); absent when not set up. */
  content?: { origin: string; secret: string };
  /**
   * Where the site reads the list of published add-ons (docs/features/published-add-ons.md): Kanati's list unless
   * ADDON_LIST_URL and ADDON_LIST_KEY point it at a test list.
   */
  addonList?: AddonListSource;
  /** Whether the site serves a list of published add-ons from its own file storage (ADDON_LIST_SERVE=on). */
  serveAddonList?: boolean;
  /**
   * A visitor demo (DEMO_MODE=visitors, decision 0030): nothing a visitor does is kept and no email is sent. Set by
   * the site's environment only, so nothing a visitor does can switch it off.
   */
  demoVisitors?: boolean;
  /**
   * Install statistics as the hosting sets them (decision 32): KANATI_STATISTICS=off switches them off, and
   * KANATI_STATISTICS_URL says where reports go. Absent in the tests, which then send nothing.
   */
  statistics?: StatisticsHost;
  /**
   * Send feedback to Kanati as the hosting sets it (decision 35): KANATI_FEEDBACK=off switches it off, and
   * KANATI_FEEDBACK_URL says where it goes. Absent in the tests, which then send nothing.
   */
  feedback?: FeedbackHost;
  /** "hosted" when Kanati's hosted installer built the site (KANATI_INSTALLER), so it updates it too. */
  installedWith?: "hosted";
  /**
   * The key a release sets (RELEASE_CHECK_KEY) so its checks can tell from /health which version the site runs,
   * without the health check showing the version to anyone else (app/server/app-version.ts, releaseMark).
   */
  releaseCheckKey?: string;
  /** The virus scanner the hosting chose for uploads (FILE_SCAN, app/server/file-scan.ts); none unless set. */
  fileScan?: import("./file-scan").FileScanner;
  /**
   * The Integrations package (decision 42): true only when the hosting sets KANATI_INTEGRATIONS=on. Set by the
   * site's environment only, so nothing on the site can switch it. Absent means off.
   */
  integrations?: boolean;
  /**
   * Add-ons and skins (decision 64): true only when the hosting sets KANATI_ADDONS=on. Set by the site's environment
   * only, so nothing on the site can switch it. Absent means off: no add-on runs and the standard look is drawn.
   */
  addons?: boolean;
  /**
   * Review notes (decision 65): true only when the hosting sets KANATI_REVIEW_NOTES=on, as on a test site. Set by the
   * site's environment only, so nothing on the site can switch it. Absent means off: no button is drawn and its
   * address is not found.
   */
  reviewNotes?: boolean;
  /**
   * Long staff sign-ins (decision 66): true only when the hosting sets KANATI_TEST_SIGN_INS=on, as on a test site.
   * Staff then stay signed in for 7 days with no sign-out for inactivity (app/server/test-sign-ins.ts).
   */
  testSignIns?: boolean;
}

export const servicesContext = createContext<AppServices>();
