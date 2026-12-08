import * as z from "zod";

/**
 * The setting for checks on uploaded course packages (docs/features/package-checks.md). It is stored under the key
 * `courseKit`, the name it had while the course kit existed (retired 11 November 2026, decision 0025), so sites that
 * saved it keep it. The kit's other fields (look, standard pages, rules) may still be in a stored row; they are
 * ignored when it is read and dropped the next time it is saved.
 */
export const packageChecksSchema = z.object({
  /** When an uploaded package fails its checks: true holds its course back from review and publishing until it is
   * fixed or an administrator records why an exception is accepted; false only shows the findings. */
  blockOnFailure: z.boolean().default(true),
  /**
   * The older xAPI launch, which puts the course's credential in its launch address. The standard asks that no
   * credential is in an address (ASVS 3.1.1), so it is off unless an administrator switches it on, as a recorded
   * exception; cmi5 courses fetch their credential after they open and are always allowed.
   */
  olderXapiLaunch: z.boolean().default(false),
});
export type PackageChecksSettings = z.infer<typeof packageChecksSchema>;

export const defaultPackageChecks = (): PackageChecksSettings => ({
  blockOnFailure: true,
  olderXapiLaunch: false,
});
